'use strict';
// A page at rest costs (almost) nothing at the bottom of the screen (heroes-hold-still, 12-28). In a real headless Chrome:
//
//   bottom.js, at 390 and 1280 px: a channel page whose clock ticks inside <main> every second (openvibe.live/@NAME, 12-28:
//   bottom.js let the body's padding go and wrote it again after every text change, 192 restyles of the chat's <b> each
//   time). Over 5 s the page restyles at most a few times a second, bottom.js writes no padding and no --ovb- value, and it
//   still does its job: the last line clears the bar after the page grows, the bar grows, the page is swapped and the bar
//   goes away.
//
//   kit.gone (the not-found page), at 390 and 1280 px: the ring and the mark move as the card opens, then nothing runs and
//   4 s cost no restyles; a pointer on the card turns the ring and lifts the mark (transitions), and they glide back when
//   it leaves; only transform and opacity animate; motion Off keeps them still.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('bottom-rests-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const LINE = '<p><b>ada</b> <span class="chat-ev-meta">12:04</span> a line of chat that says something about the stream</p>';
const CHANNEL = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A channel</title><link rel="icon" href="data:,">
<link id="ovb-styles" rel="stylesheet" href="/shared/bottom.css"><link id="openvibe-appbar-styles" rel="stylesheet" href="/shared/appbar.css">
<style>body{margin:0;background:#0b1120;color:#e6edf7;font:15px system-ui}main{display:block;padding:16px}p{margin:0 0 12px}.chat-ev-meta{color:#9aa7bd}#end{margin:0;min-height:44px}</style>
<script src="/shared/bottom.js"></script><script src="/shared/appbar.js"></script></head>
<body><main><h1>A channel</h1><p>Live for <time id="clock">0</time> s</p><div id="chat">${LINE.repeat(60)}</div><p id="end">The last line of the page.</p></main>
<script>
OpenVibeAppBar.render({ config: { appBar: [{ label: 'Home', icon: 'fa-house', href: '/' }, { label: 'Chat', icon: 'fa-comment', href: '/chat' }, { label: 'Settings', icon: 'fa-gear', href: '/settings' }] },
  links: [], navIcon: () => '<span aria-hidden="true">●</span>', escapeAttr: String, escapeHtml: String, flatLinks: (x) => x });
let n = 0; setInterval(() => { document.getElementById('clock').textContent = String(++n); }, 1000);
</script></body></html>`;
const GONE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/shared/kit.css"><style>body{margin:0;background:#0b1120;color:#e6edf7;font:15px system-ui}</style></head>
<body><main>${kit.gone({ status: 404, title: 'Paste not found', text: 'It may have been deleted.', actions: [{ href: '/new', label: 'New paste' }, { href: '/', label: 'Home' }] })}</main></body></html>`;

// fixed-scrollport-earlier-child-growth (review of f07b3c9a, 12-28): <main> is the page's own fixed-height scrollport and
// keeps its size while what is in it grows; the first of 30 lines grows, not the last. And its twin: a scrolling shell
// around <main> (not itself a landmark) that gets a new last child of its own.
const FIXED_HEAD = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>A scrolling main</title><link rel="icon" href="data:,">
<link id="ovb-styles" rel="stylesheet" href="/shared/bottom.css"><link id="openvibe-appbar-styles" rel="stylesheet" href="/shared/appbar.css">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#0b1120;color:#e6edf7;font:15px system-ui}.port{box-sizing:border-box;height:100vh;overflow-y:auto;padding:0 16px}p{margin:0 0 4px;line-height:20px}</style>
<script src="/shared/bottom.js"></script><script src="/shared/appbar.js"></script></head><body>`;
const FIXED_BAR = `<script>OpenVibeAppBar.render({ config: { appBar: [{ label: 'Home', icon: 'fa-house', href: '/' }, { label: 'Chat', icon: 'fa-comment', href: '/chat' }] },
  links: [], navIcon: () => '<span aria-hidden="true">●</span>', escapeAttr: String, escapeHtml: String, flatLinks: (x) => x });</script></body></html>`;
const DUMMIES = Array.from({ length: 30 }, (_, i) => `<p id="c${i}">line ${i}</p>`).join('');
const FIXED = `${FIXED_HEAD}<main class="port">${DUMMIES}</main>${FIXED_BAR}`;
const SHELL = `${FIXED_HEAD}<div class="port" id="shell"><main>${DUMMIES}</main></div>${FIXED_BAR}`;

const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'js' ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    const pages = { '/channel': CHANNEL, '/gone': GONE, '/fixed': FIXED, '/shell': SHELL };
    if (pages[u]) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(pages[u]); }
    res.writeHead(404); res.end();
});

// Every padding and --ovb- value bottom.js writes (or lets go), counted from now on.
const COUNT_WRITES = `(() => {
    const P = CSSStyleDeclaration.prototype, set = P.setProperty, del = P.removeProperty;
    window.__ovbWrites = [];
    const note = (k, v) => { if (/^(--ovb-|padding-bottom|scroll-padding-bottom)/.test(String(k))) window.__ovbWrites.push(k + '=' + v); };
    P.setProperty = function (k, v, pr) { note(k, v); return set.call(this, k, v, pr); };
    P.removeProperty = function (k) { note(k, '(gone)'); return del.call(this, k); };
    return true;
})()`;
const STATE = `(() => {
    const end = document.querySelector('#end').getBoundingClientRect(), bar = document.querySelector('.ovnav-appbar');
    const b = bar && bar.getBoundingClientRect(), vis = bar && getComputedStyle(bar);
    return { end: end.bottom, barTop: b ? b.top : innerHeight, barHeight: b ? b.height : 0,
        barVisible: !!bar && vis.display !== 'none' && vis.visibility === 'visible' && b.height > 0,
        bodyPad: parseFloat(getComputedStyle(document.body).paddingBottom) || 0, wide: document.documentElement.scrollWidth > innerWidth };
})()`;
const RUNNING = `document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName || a.transitionProperty || 'waapi').sort().join(',')`;
const PROPS = `[...new Set(document.getAnimations().flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)))))].sort().join(',')`;
const POSE = `[getComputedStyle(document.querySelector('.ovk-gone-ring'), '::before').transform, getComputedStyle(document.querySelector('.ovk-gone-mark > .ovk-i')).transform].join(' | ')`;
const frames = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))';

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-bottom-rests-'));
    const browser = await h.launch({ tmpDir });
    const cost = async (p, ms) => { const a = await p.metrics(); await wait(ms); const b = await p.metrics(); return { recalcs: b.RecalcStyleCount - a.RecalcStyleCount, layouts: b.LayoutCount - a.LayoutCount }; };
    const report = [];
    try {
        for (const [width, height] of [[390, 844], [1280, 860]]) {
            const label = `${width}px`, phone = width < 700;
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width, height });
            try {
                // The channel: a clock ticks in <main>; nothing else changes.
                await p.goto(`${base}/channel`, { maxMs: 8000 });
                await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.ovnav-appbar')"), `${label}: the bar is drawn`));
                await h.eventually(async () => { const v = await p.evaluate(STATE); assert.equal(v.barVisible, phone, `${label}: the bar shows on a phone only`); }, { timeout: 4000 });
                await wait(1500);
                await p.evaluate(COUNT_WRITES);
                const clock = await cost(p, 5000);
                const writes = await p.evaluate('window.__ovbWrites');
                const ticks = await p.evaluate("Number(document.getElementById('clock').textContent)");
                report.push(`${label} clock: ${clock.recalcs} restyles, ${clock.layouts} layouts, ${writes.length} writes in 5 s`);
                assert.ok(ticks >= 5, `${label}: the clock ticked (${ticks})`);
                assert.deepEqual(writes, [], `${label}: a ticking clock in <main> makes bottom.js write nothing`);
                assert.ok(clock.recalcs <= 10, `${label}: 5 s of a ticking clock cost at most 2 restyles a second (${clock.recalcs})`);
                assert.ok(clock.layouts <= 10, `${label}: and at most 2 layouts a second (${clock.layouts})`);

                // What it is for still holds: the last line clears the bar.
                const clear = async (why) => h.eventually(async () => {
                    await p.evaluate('document.scrollingElement.scrollTop = 1e7; true');
                    const v = await p.evaluate(STATE);
                    assert.ok(!v.wide, `${label} ${why}: no sideways scroll`);
                    if (!phone) { assert.equal(v.bodyPad, 0, `${label} ${why}: no bar, no room taken: ${JSON.stringify(v)}`); return; }
                    assert.ok(v.end <= v.barTop + 1, `${label} ${why}: the last line clears the bar: ${JSON.stringify(v)}`);
                    assert.ok(v.bodyPad <= v.barHeight + 2, `${label} ${why}: never more room than the bar takes: ${JSON.stringify(v)}`);
                }, { timeout: 4000 });
                await clear('at rest');
                await p.evaluate(`document.getElementById('chat').insertAdjacentHTML('beforeend', ${JSON.stringify(LINE.repeat(20))}); true`);
                await p.evaluate(frames);
                await clear('after the chat grew');
                // A page whose own end grows within a min-height: the slack takes the new lines, the room below shrinks.
                await p.evaluate("document.body.style.minHeight = (document.body.scrollHeight + 200) + 'px'; true");
                await clear('in a taller body');
                await p.evaluate(`document.getElementById('chat').insertAdjacentHTML('beforeend', ${JSON.stringify(LINE.repeat(8))}); true`);
                await clear('after the chat grew into the slack');
                await p.evaluate("document.body.style.minHeight = ''; true");
                await clear('back to its own height');
                if (phone) {
                    await p.evaluate("document.querySelector('.ovnav-appbar').style.height = '82px'; true");
                    await clear('after the bar grew');
                }
                // A move to another page (Boost keeps <main> and swaps what is in it).
                await p.evaluate(`(() => { const m = document.querySelector('main'); const t = document.createElement('template');
                    t.innerHTML = '<h1>Another page</h1><div id="chat">' + ${JSON.stringify(LINE.repeat(40))} + '</div><p id="end">The other page ends here.</p>'; m.replaceChildren(...t.content.childNodes); return true; })()`);
                await clear('after a move to another page');
                // The page gets short (a deep change): the room it no longer needs goes, nothing is left to scroll.
                await p.evaluate(`document.getElementById('chat').innerHTML = ${JSON.stringify(LINE)}; true`);
                await clear('after the page got short');
                await h.eventually(async () => assert.ok(await p.evaluate('document.scrollingElement.scrollHeight <= innerHeight + 1'), `${label}: a short page does not scroll`), { timeout: 3000 });
                await p.evaluate(`document.getElementById('chat').innerHTML = ${JSON.stringify(LINE.repeat(40))}; true`);
                await clear('after it grew again');
                if (phone) {
                    await p.evaluate("document.body.classList.add('ov-panel-open'); true");
                    await h.eventually(async () => assert.equal((await p.evaluate(STATE)).bodyPad, 0, `${label}: the bar away, the room goes`), { timeout: 3000 });
                    await p.evaluate("document.body.classList.remove('ov-panel-open'); true");
                    await clear('the bar back');
                }

                // The not-found page.
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(`${base}/gone`, { maxMs: 8000, quietMs: 100, minMs: 50 });
                assert.match(await p.evaluate(RUNNING), /ovk-gone-turn/, `${label}: the ring turns as the card opens`);
                assert.equal(await p.evaluate(PROPS), 'opacity,transform', `${label}: only transform and opacity animate`);
                await h.eventually(async () => assert.equal(await p.evaluate(RUNNING), '', `${label}: then nothing runs`), { timeout: 6000, every: 200 });
                assert.equal(await p.evaluate(POSE), 'none | none', `${label}: the ring and the mark rest in their own pose`);
                const gone = await cost(p, 4000);
                report.push(`${label} not-found: ${gone.recalcs} restyles, ${gone.layouts} layouts in 4 s at rest`);
                assert.equal(await p.evaluate(RUNNING), '', `${label}: at rest nothing animates (4 s later)`);
                assert.ok(gone.recalcs <= 4 && gone.layouts <= 2, `${label}: at rest the page costs nothing (${gone.recalcs} restyles, ${gone.layouts} layouts in 4 s)`);
                const at = await p.evaluate("(() => { const r = document.querySelector('.ovk-gone-mark').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
                await h.eventually(async () => assert.match(await p.evaluate(RUNNING), /transform/, `${label}: a pointer on the card turns the ring at once`), { timeout: 1000 });
                await h.eventually(async () => assert.equal(await p.evaluate(RUNNING), '', `${label}: and it comes to rest while the pointer stays`), { timeout: 5000, every: 200 });
                assert.notEqual(await p.evaluate(POSE), 'none | none', `${label}: turned and lifted while someone is there`);
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
                await h.eventually(async () => assert.equal(await p.evaluate(`${RUNNING} + ':' + ${POSE}`), ':none | none', `${label}: they glide back when the pointer leaves`), { timeout: 5000, every: 200 });
                await p.evaluate("document.documentElement.setAttribute('data-ov-motion', 'off'); true");
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
                // Not a guessed sleep: the pointer is on the card (its :hover rules apply) and two frames have been drawn since,
                // so a transition the hover would start has started; with motion Off none has.
                await h.eventually(async () => assert.ok(await p.evaluate("document.querySelector('.ovk-gone-card').matches(':hover')"), `${label}: the pointer is on the card again`), { timeout: 2000 });
                await p.evaluate(frames);
                assert.equal(await p.evaluate(`${RUNNING} + ':' + ${POSE}`), ':none | none', `${label}: Off keeps them still`);
            } finally { await p.close(); await ctx.dispose(); }
        }
        // fixed-scrollport-earlier-child-growth: a phone, the bar on screen, the page's own scrollport a fixed height.
        {
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width: 390, height: 844 });
            const PORT = `(() => { const port = document.querySelector('.port'), last = port.lastElementChild;
                port.scrollTop = 1e7; const bar = document.querySelector('.ovnav-appbar').getBoundingClientRect();
                return { end: last.getBoundingClientRect().bottom, barTop: bar.top, barHeight: bar.height, pad: parseFloat(getComputedStyle(port).paddingBottom) || 0,
                    scrolls: port.scrollHeight > port.clientHeight + 1 }; })()`;
            const clears = (why) => h.eventually(async () => {
                const v = await p.evaluate(PORT);
                assert.ok(v.scrolls, `fixed scrollport ${why}: it scrolls now: ${JSON.stringify(v)}`);
                assert.ok(v.end <= v.barTop + 1, `fixed scrollport ${why}: the last line clears the bar: ${JSON.stringify(v)}`);
                assert.ok(v.pad > 0 && v.pad <= v.barHeight + 2, `fixed scrollport ${why}: the room is the bar's, no more: ${JSON.stringify(v)}`);
            }, { timeout: 3000 });
            const atRest = async (url) => {
                await p.goto(`${base}${url}`, { maxMs: 8000 });
                await h.eventually(async () => { const v = await p.evaluate(PORT); assert.ok(v.barHeight > 0 && !v.scrolls && v.end <= v.barTop, `${url}: 30 lines fit above the bar: ${JSON.stringify(v)}`); }, { timeout: 4000 });
                await p.evaluate(frames);
                await p.evaluate(COUNT_WRITES);
            };
            try {
                // The first line grows (its text, not an element): no line is added, <main> keeps its size, the end moves down.
                await atRest('/fixed');
                await p.evaluate("document.getElementById('c0').textContent = 'a line that grew '.repeat(200); true");
                await clears('after its first child grew');
                const grown = (await p.evaluate('window.__ovbWrites')).length;
                assert.ok(grown > 0, 'fixed scrollport: the growth was measured and written');
                // Then it rests: a size that does not move the end writes nothing more.
                await p.evaluate("document.getElementById('c0').style.color = '#fff'; true");
                await p.evaluate(frames); await p.evaluate(frames);
                assert.equal((await p.evaluate('window.__ovbWrites')).length, grown, 'fixed scrollport: a restyle that moves nothing writes nothing');
                // A child in the middle grows: still seen.
                await p.evaluate("document.getElementById('c15').insertAdjacentHTML('beforeend', '<span style=\"display:block;height:400px\"></span>'); true");
                await clears('after a middle child grew');

                // The twin: a scrolling shell (not a landmark) around <main> gets a new child after <main>.
                await atRest('/shell');
                await p.evaluate("document.getElementById('shell').insertAdjacentHTML('beforeend', '<p style=\"height:600px\">after main</p><p>the very end</p>'); true");
                await clears('after the shell got a new last child');
                report.push('390px fixed scrollport: an early, a middle and a shell child grew; the last line clears the bar');
            } finally { await p.close(); await ctx.dispose(); }
        }
        for (const r of report) console.log(`bottom-rests-chrome ${r}`);
        console.log('bottom-rests-chrome: a ticking clock costs the bottom nothing, the bars still clear the end, and the not-found page rests');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
