'use strict';
const serveCss = require('./helpers/serve-css');
// A closed <details> costs nothing until it opens (12-30). The browser skips its insides (content-visibility: hidden on
// ::details-content); the navbar's pass that makes scrolling boxes reachable by keyboard read every element in them,
// which made the browser style them all (Coupons' home: its closed list of the 61 OpenVibe sites). In real Chrome at
// 390 px (touch) and 1280 px (mouse): the pass reads nothing inside a closed <details> (the shared site list, sc.onenet,
// in one), reads one a page draws closed, and reads each as it opens: by a tap, a click, Enter, an #anchor or a script (as
// find in page does). One opened under a <details> still closed waits for that one too. Every link stays in the HTML,
// the opened list is drawn in its first frame, the page does not move as the boxes are marked, and nothing scrolls sideways. Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const showcase = require('../showcase');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('closed-details-scan: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const long = 'const x = 1; '.repeat(80);
const box = (id) => `<pre id="${id}" class="box">${long}</pre>`;
// Counts each read of size or style the page's scripts make inside a closed <details> (not of the <details> itself or its
// summary, nor in the one the page draws while closed).
const COUNT = `<script>(function () {
    window.__inside = 0; window.__who = [];
    var note = function () { window.__inside++; if (window.__who.length < 3) window.__who.push(String(new Error().stack).split('\\n').slice(2, 4).join(' <').replace(/\\s+/g, ' ')); };
    var shut = function (el) { var d = el && el.closest && el.closest('details:not([open])'); return !!d && d !== el && !d.classList.contains('drawn') && !el.closest('summary'); };
    var gcs = window.getComputedStyle;
    window.getComputedStyle = function (el, p) { if (shut(el)) note(); return gcs.call(this, el, p); };
    ['scrollWidth', 'scrollHeight', 'clientWidth', 'clientHeight'].forEach(function (k) {
        var d = Object.getOwnPropertyDescriptor(Element.prototype, k);
        Object.defineProperty(Element.prototype, k, { configurable: true, get: function () { if (shut(this)) note(); return d.get.call(this); } });
    });
    // The idle callbacks queued while window.__hold's <details> toggles are held here and run by __pump(n), each slice
    // given n element reads' worth of idle time: a gap between two slices the test can act in. Every other passes through.
    var ric = window.requestIdleCallback, q = [], cap = false;
    window.requestIdleCallback = function (fn, o) { if (!cap) return ric.call(window, fn, o); q.push(fn); return 0; };
    document.addEventListener('toggle', function (e) { if (window.__hold && e.target === window.__hold) cap = true; }, true);
    window.__holdOn = function (el) { window.__hold = el; el.addEventListener('toggle', function () { cap = false; }); };
    window.__queued = function () { return q.length; };
    window.__pump = function (n) { var fn = q.shift(), left = n; cap = true; try { fn({ didTimeout: false, timeRemaining: function () { return left-- > 0 ? 5 : 0; } }); } finally { cap = false; } };
})();</script>`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Closed details</title><link rel="icon" href="data:,">
${COUNT}<link rel="stylesheet" href="/shared/showcase.css"><script src="/shared/navbar.js" defer></script>
<style>body{margin:0;font:16px system-ui} main{padding:0 12px} .box{max-width:100%;overflow:auto} summary{min-height:44px;display:flex;align-items:center} .drawn::details-content{content-visibility:visible}</style></head>
<body><div id="navbar-mount"></div><main>
${box('out')}
<details id="net"><summary>Part of OpenVibe</summary>${showcase.network({ service: 'coupons' })}${box('in-net')}</details>
<details id="drawn" class="drawn"><summary>Drawn while closed</summary>${box('in-drawn')}</details>
<details id="keyd"><summary>By keyboard</summary>${box('in-key')}</details>
<details id="hashd"><summary>By a link</summary>${box('in-hash')}</details>
<details id="scriptd"><summary>By a script</summary>${box('in-script')}</details>
<details id="sumd"><summary><span id="in-sum" class="box" style="white-space:pre">${long}</span></summary>${box('in-sumd')}</details>
<details id="outer"><summary>Outer</summary><div><details id="inner"><summary>Inner</summary>${box('in-inner')}</details><details id="inner2"><summary>Inner 2</summary>${box('in-inner2')}</details></div></details>
<details id="s1"><summary>Then 1</summary>${box('in-s1')}</details>
<details id="s2"><summary>Then 2</summary>${box('in-s2')}</details>
</main>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, links: [{ label: 'Home', href: '/' }] }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

// eventually() waits for a check that throws; these wait for a condition in the page.
const until = (p, expr, timeout = 5000) => h.eventually(async () => { if (!(await p.evaluate(expr))) throw new Error(`still not: ${expr}`); }, { timeout });
const marked = (id) => `document.getElementById('${id}').getAttribute('tabindex') === '0'`;
const center = (sel) => `(() => { const s = document.querySelector('${sel}'); s.scrollIntoView({ block: 'center' }); const r = s.getBoundingClientRect(); return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-closed-details-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 844, block: ['*openvibe.network*', '*openvibe.tools*', '*jsdelivr*'] });
            await p.goto(`${base}/`, { maxMs: 5000 });
            // The bar runs the pass once the page settles (idle, at most 3 s); then once more by hand, in one go.
            await until(p, marked('out'), 8000);
            assert.strictEqual(await p.evaluate('OpenVibeNavbar.focusScrollers()'), 0, `${width}: a second pass finds nothing new`);
            const at = await p.evaluate(`({ inside: window.__inside, who: window.__who, net: ${marked('in-net')}, drawn: ${marked('in-drawn')}, sum: ${marked('in-sum')}, sumd: ${marked('in-sumd')}, links: document.querySelectorAll('#net a.sc-onenet-site').length,
                found: window.find('OpenVibe.Tools') || window.find('Tools'), wide: document.scrollingElement.scrollWidth - innerWidth })`);
            assert.strictEqual(at.inside, 0, `${width}: nothing inside a closed <details> is read (read ${at.inside} times: ${at.who.join(' | ')})`);
            assert.strictEqual(at.net, false, `${width}: a box in a closed <details> waits for it to open`);
            assert.strictEqual(at.drawn, true, `${width}: a box a page draws while its <details> is closed is made reachable`);
            // Its <summary> is drawn while it is closed: a box there is made reachable now, as before (the rest still waits).
            assert.strictEqual(at.sum, true, `${width}: a box in the <summary> of a closed <details> is made reachable`);
            assert.strictEqual(at.sumd, false, `${width}: a box past that <summary> waits for it to open`);
            assert.ok(at.links >= 50, `${width}: every site of the list stays a link in the HTML (${at.links})`);
            assert.ok(at.found, `${width}: find in page finds a site in the closed list`);
            assert.ok(at.wide <= 0, `${width}: nothing scrolls sideways (${at.wide} px)`);

            // A tap on a phone, a click with a mouse: the list is drawn in the first frame after it opens.
            const pt = await p.evaluate(center('#net > summary'));
            if (width < 700) {
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            } else {
                for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
            }
            const first = await p.evaluate(`new Promise((ok) => requestAnimationFrame(() => { const d = document.getElementById('net'); const c = d.querySelector('.sc-onenet-site').getBoundingClientRect(); ok({ open: d.open, w: c.width, h: c.height }); }))`);
            assert.ok(first.open, `${width}: the ${width < 700 ? 'tap' : 'click'} opens it`);
            assert.ok(first.w > 0 && first.h > 0, `${width}: its first card is drawn in the first frame (${first.w}x${first.h})`);
            const before = await p.evaluate(`JSON.stringify(['net', 'in-net', 'drawn'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)))`);
            await until(p, marked('in-net'), 5000);
            assert.strictEqual(await p.evaluate(`JSON.stringify(['net', 'in-net', 'drawn'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)))`), before, `${width}: nothing moves as its boxes are made reachable`);

            // Enter on its summary.
            await p.evaluate(`(document.querySelector('#keyd > summary').scrollIntoView({ block: 'center' }), document.querySelector('#keyd > summary').focus())`);
            for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
            await until(p, marked('in-key'), 5000);
            // A link to an #anchor inside it (the browser opens it), and a script (as find in page does).
            await p.evaluate(`location.hash = '#in-hash'`);
            await until(p, marked('in-hash'), 5000);
            await p.evaluate(`document.getElementById('scriptd').open = true`);
            await until(p, marked('in-script'), 5000);
            assert.ok(await p.evaluate(`document.scrollingElement.scrollWidth <= innerWidth`), `${width}: nothing scrolls sideways once opened`);

            // nested-open-under-closed-outer: a <details> opened by a script inside one still closed. Its insides stay
            // skipped by the browser, so nothing there is read or marked until the outer one opens. A later <details>
            // opened by script, scanned after it in the same idle queue, says the pass for the inner one has run.
            const N = 'nested-open-under-closed-outer';
            const reads = await p.evaluate('window.__inside');
            await p.evaluate(`document.getElementById('inner').open = true; document.getElementById('s1').open = true`);
            await until(p, marked('in-s1'), 5000);
            assert.strictEqual(await p.evaluate('OpenVibeNavbar.focusScrollers()'), 0, `${N} ${width}: the pass in one go finds nothing under the closed outer one either`);
            let st = await p.evaluate(`({ inside: window.__inside, who: window.__who, inner: ${marked('in-inner')}, t: document.getElementById('in-inner').hasAttribute('tabindex') })`);
            assert.strictEqual(st.inside - reads, 0, `${N} ${width}: nothing under the closed outer one is read (${st.inside - reads}: ${st.who.join(' | ')})`);
            assert.strictEqual(st.t, false, `${N} ${width}: its box has no tabindex while the outer one is closed`);
            // The outer one opens: the inner box is marked; what was marked outside and the one drawn while closed stay so.
            await p.evaluate(`document.getElementById('outer').open = true`);
            await until(p, marked('in-inner'), 5000);
            assert.deepStrictEqual(await p.evaluate(`[${marked('out')}, ${marked('in-drawn')}, ${marked('in-net')}, ${marked('in-inner2')}]`), [true, true, true, false], `${N} ${width}: outside and drawn-closed boxes stay marked, a still-closed inner one waits`);
            // Changed while it waited: the second inner one opens and the outer one closes in the same task. When the idle
            // pass for the inner one runs, its outer one is closed again: nothing is read or marked.
            const reads2 = await p.evaluate('window.__inside');
            await p.evaluate(`document.getElementById('inner2').open = true; document.getElementById('outer').open = false; document.getElementById('s2').open = true`);
            await until(p, marked('in-s2'), 5000);
            st = await p.evaluate(`({ inside: window.__inside, who: window.__who, t: document.getElementById('in-inner2').hasAttribute('tabindex') })`);
            assert.strictEqual(st.inside - reads2, 0, `${N} ${width}: an outer one closed again before the pass is not read (${st.inside - reads2}: ${st.who.join(' | ')})`);
            assert.strictEqual(st.t, false, `${N} ${width}: nor marked`);
            await p.evaluate(`document.getElementById('outer').open = true`);
            await until(p, marked('in-inner2'), 5000);
            // Closed in the gap between two idle slices: the outer one opens, its pass reads up to the first inner box, and
            // the outer one closes before the next slice. The rest is not read, and what was found is not marked.
            await p.evaluate(`(() => { const o = document.getElementById('outer'); o.open = false; for (const id of ['in-inner', 'in-inner2']) { const b = document.getElementById(id); b.removeAttribute('tabindex'); b.removeAttribute('data-ov-scroll-focus'); } window.__holdOn(o); })()`);
            await until(p, `!document.getElementById('outer').open`);
            const reads3 = await p.evaluate('window.__inside');
            await p.evaluate(`document.getElementById('outer').open = true`);
            await until(p, 'window.__queued() === 1');
            await p.evaluate('window.__pump(0)');
            assert.strictEqual(await p.evaluate('window.__queued()'), 1, `${N} ${width}: the opening queues its pass`);
            // outer, summary, div, inner, summary, #in-inner: six reads, then the slice's time is up.
            await p.evaluate('window.__pump(6)');
            assert.strictEqual(await p.evaluate('window.__queued()'), 1, `${N} ${width}: the pass stops after its first slice`);
            await p.evaluate(`document.getElementById('outer').open = false`);
            await p.evaluate('window.__pump(100)');
            st = await p.evaluate(`({ q: window.__queued(), inside: window.__inside, who: window.__who, t: ['in-inner', 'in-inner2'].map((id) => document.getElementById(id).hasAttribute('tabindex')) })`);
            assert.strictEqual(st.q, 0, `${N} ${width}: the pass ends`);
            assert.strictEqual(st.inside - reads3, 0, `${N} ${width}: nothing is read after the outer one closed between slices (${st.inside - reads3}: ${st.who.join(' | ')})`);
            assert.deepStrictEqual(st.t, [false, false], `${N} ${width}: nothing under it is marked once it closed between slices`);
            await p.close();
            await browser.send('Target.disposeBrowserContext', { browserContextId: context.id }).catch(() => {});
        }
        console.log('closed-details-scan: all passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
