'use strict';
/**
 * Review #918's five scroll defects, in a real headless Chrome at 390px:
 *  (1) one loader — a pending navbar/manual ov-scroll script is never duplicated by kit-web, and the
 *      scroll asset is requested without kit-web's revision stamped on it;
 *  (2) Live's non-scrolling rail wrapper (overflow visible) gains no in-flow buttons and never grows,
 *      and a plain block scroller's buttons are sticky and take back their own size (no growth);
 *  (3) scan() enhances the scope element itself (direct root), and an opt-out-only page never fetches
 *      ov-scroll at all;
 *  (4) the invisible Jump-to-end button is visibility:hidden and unfocusable, and a pointer press on a
 *      strip arrow never focuses the aria-hidden button;
 *  (5) sibling revisions ride along in navbar.js (asserted structurally, not here).
 * Round 3 adds: a classed opt-out never fetches; a strip generated after enhance still loads (the
 * watcher); a slow pending load scans the live document after an SPA swap detached the captured
 * scope; block buttons stay visible mid-scroll; detach restores the inline position; the pointer
 * press is proven non-vacuous (coarse-pointer override, and the press must page the strip).
 * Round 4 adds: the late-strip watch outlives the root it was armed on (an SPA swaps out a root
 * enhanced while empty, then draws its first strip), and detach leaves an inline position it did
 * not set alone.
 * Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-scroll-loader-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CHIP = '<span style="flex:none;display:inline-block;padding:10px 24px;border:1px solid #888;border-radius:20px">Filter</span>';
const HEAD = '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Scroll loader</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css">';
const PENDING = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>.row{display:flex;gap:8px;overflow-x:auto;width:300px}</style></head><body>
<div class="row ov-scroll-x" id="s">${CHIP.repeat(6)}</div>
<script>var sc=document.createElement('script');sc.id='ov-scroll-loader';sc.src='/ov-scroll.js';sc.async=true;document.head.appendChild(sc);</script>
<script src="/kit-web.js"></script></body></html>`;
const OPTOUT = `<!doctype html><html lang="en"><head>${HEAD}</head><body>
<div data-ov-scroll="off" style="width:300px;overflow:auto"><pre>${'x '.repeat(120)}</pre></div>
<script src="/kit-web.js"></script></body></html>`;
const DIRECT = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>.row{display:flex;gap:8px;overflow-x:auto;width:300px}</style></head><body>
<div class="row ov-scroll-x" id="s">${CHIP.repeat(6)}</div>
<script src="/ov-scroll.js"></script></body></html>`;
const WRAPPER = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>.ov-rail{display:block}.inner{display:flex;overflow-x:auto;width:300px}</style></head><body>
<div class="ov-rail" id="w"><div class="inner">${CHIP.repeat(6)}</div></div>
<script src="/ov-scroll.js"></script></body></html>`;
const BLOCK = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>#b{overflow-x:auto;width:300px;white-space:nowrap}span{display:inline-block;padding:10px 24px;border:1px solid #888;border-radius:20px}</style></head><body>
<div id="b" data-ov-scroll="strip">${'<span>Filter</span>'.repeat(6)}</div>
<script src="/ov-scroll.js"></script></body></html>`;
const ENDBTN = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>#e{height:120px;overflow-y:auto}</style></head><body>
<div id="e" data-ov-scroll="overlay end">${'<p>line</p>'.repeat(40)}</div>
<script src="/ov-scroll.js"></script></body></html>`;
const POINTER = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>.row{display:flex;gap:8px;overflow-x:auto;width:300px}</style></head><body>
<div class="row ov-scroll-x" id="s">${CHIP.repeat(6)}</div>
<script src="/kit-web.js"></script></body></html>`;

const OPTOUTCLASSED = `<!doctype html><html lang="en"><head>${HEAD}</head><body>
<div class="ov-scroll-x" data-ov-scroll="off" id="s" style="display:flex;gap:8px;overflow-x:auto;width:300px">${CHIP.repeat(6)}</div>
<script src="/kit-web.js"></script></body></html>`;
const LATE = `<!doctype html><html lang="en"><head>${HEAD}</head><body>
<script src="/kit-web.js"></script></body></html>`;
const PENDINGLATE = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>.row{display:flex;gap:8px;overflow-x:auto;width:300px}</style></head><body>
<div id="wrap"><div class="row ov-scroll-x" id="s">${CHIP.repeat(6)}</div></div>
<script>var sc=document.createElement('script');sc.id='ov-scroll-loader';sc.src='/slow-ov-scroll.js';sc.async=true;document.head.appendChild(sc);</script>
<script src="/kit-web.js"></script>
<script>OpenVibeKitWeb.enhance(document.getElementById('wrap'));</script>
<script>setTimeout(() => { document.getElementById('wrap').outerHTML = '<div class="row ov-scroll-x" id="s2">${CHIP.repeat(6)}</div>'; }, 800);</script>
</body></html>`;
// 390px touch emulation reports (pointer: coarse), which hides the arrows (ovs-touch): override the
// query before navigation so a press is a real press, not a tap on empty box (review #918 r3).
const FINE_POINTER_STUB = '(() => { const o = window.matchMedia.bind(window); window.matchMedia = (q) => { if (q.includes("coarse") || q.includes("hover: none")) return { matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }; const m = o(q); return { matches: m.matches, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }; }; })();';

// The page enhances an empty root while it parses (before kit-web's own DOMContentLoaded pass), then an
// SPA swaps that root out and draws its first strip (review #918 (2)).
const SPAWATCH = `<!doctype html><html lang="en" data-ov-motion="off"><head>${HEAD}<style>.row{display:flex;gap:8px;overflow-x:auto;width:300px}</style></head><body>
<div id="app"><div id="v1"></div></div>
<script src="/kit-web.js"></script>
<script>OpenVibeKitWeb.enhance(document.getElementById('v1'));</script>
</body></html>`;

const PAGES = { '/spawatch': SPAWATCH,  '/pending': PENDING, '/optout': OPTOUT, '/direct': DIRECT, '/wrapper': WRAPPER, '/block': BLOCK, '/endbtn': ENDBTN, '/pointer': POINTER, '/optoutclassed': OPTOUTCLASSED, '/late': LATE, '/pendinglate': PENDINGLATE };
let scrollHits = 0;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (PAGES[u.pathname]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGES[u.pathname]); }
    if (u.pathname === '/slow-ov-scroll.js') { scrollHits++; return setTimeout(() => { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(fs.readFileSync(path.join(ROOT, 'ov-scroll.js'))); }, 5000); }
    if (u.pathname === '/ov-scroll.js') scrollHits++;
    const file = { '/kit.css': 'text/css', '/kit-web.js': 'text/javascript', '/ov-scroll.js': 'text/javascript', '/ov-scroll.css': 'text/css' }[u.pathname];
    if (file) { res.writeHead(200, { 'content-type': file }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kit-scroll-loader-')) });
    try {
        // (1) A pending loader is the one load: kit-web must not inject a second ov-scroll script, and
        // the strip still enhances from that single load.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/pending`);
            await until(p, `document.querySelector('#s.ovs-strip')`);
            await pause(300);
            const state = await p.evaluate(`({
                loaders: document.querySelectorAll('script[src*="ov-scroll.js"]').length,
                canNext: document.getElementById('s').classList.contains('ovs-can-next'),
            })`);
            assert.strictEqual(state.loaders, 1, JSON.stringify(state));
            assert.strictEqual(state.canNext, true, 'the strip enhanced from the single pending load');
            await p.close();
        }
        // (3) Opt-out-only page: ov-scroll is never fetched.
        {
            scrollHits = 0;
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/optout`);
            await pause(700);
            const scripts = await p.evaluate(`document.querySelectorAll('script[src*="ov-scroll.js"]').length`);
            assert.strictEqual(scripts, 0);
            assert.strictEqual(scrollHits, 0, 'opt-out-only pages must not fetch ov-scroll');
            await p.close();
        }
        // (3) Direct root: scan(el) enhances el itself.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/direct`);
            const handle = await p.evaluate(`(() => { const el = document.getElementById('s'); OpenVibeScroll.scan(el, { strips: true }); return !!OpenVibeScroll.handleOf(el); })()`);
            assert.strictEqual(handle, true, 'scan(el) attaches el itself, not only its descendants');
            await p.close();
        }
        // (2) Live's rail wrapper: overflow visible, cannot scroll sideways — no buttons, no growth.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/wrapper`);
            await pause(400);
            const before = await p.evaluate(`document.getElementById('w').getBoundingClientRect().height`);
            const state = await p.evaluate(`(() => { const w = document.getElementById('w'); OpenVibeScroll.scan(document, { strips: true });
                return { h: w.getBoundingClientRect().height, btns: w.querySelectorAll('.ovs-btn').length }; })()`);
            assert.strictEqual(state.btns, 0, 'a non-scrolling wrapper gets no strip buttons');
            assert.ok(Math.abs(state.h - before) < 1, `wrapper grew ${before} -> ${state.h} in flow`);
            await p.close();
        }
        // (2) Plain block scroller: sticky buttons, height unchanged, still visible mid-scroll (r3).
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.send('Page.addScriptToEvaluateOnNewDocument', { source: FINE_POINTER_STUB });
            await p.goto(`${base}/block`);
            await until(p, `document.querySelector('#b .ovs-btn')`);
            const state = await p.evaluate(`(() => { const b = document.getElementById('b'); const btn = b.querySelector('.ovs-next');
                return { h: b.getBoundingClientRect().height, pos: getComputedStyle(btn).position }; })()`);
            assert.strictEqual(state.pos, 'sticky', JSON.stringify(state));
            assert.ok(state.h <= 60, `block strip grew to ${state.h}px`);
            await p.evaluate(`document.getElementById('b').scrollLeft = 120`);
            await pause(250);
            const vis = await p.evaluate(`(() => { const b = document.getElementById('b'); const br = b.getBoundingClientRect();
                const nr = b.querySelector('.ovs-next').getBoundingClientRect(); const pr = b.querySelector('.ovs-prev').getBoundingClientRect();
                return { nextIn: nr.width > 0 && nr.left >= br.left - 1 && nr.right <= br.right + 1, prevIn: pr.width > 0 && pr.left >= br.left - 1 && pr.right <= br.right + 1 }; })()`);
            assert.ok(vis.nextIn && vis.prevIn, `block buttons scrolled away mid-scroll: ${JSON.stringify(vis)}`);
            await p.close();
        }
        // (4) Jump-to-end: invisible and unfocusable at the top; visible once away from the end.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/endbtn`);
            await until(p, `document.querySelector('#e .ovs-end')`);
            // At the very bottom the button is away (hidden + unfocusable); mid-list it shows.
            await p.evaluate(`(() => { const e = document.getElementById('e'); e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event('scroll')); })()`);
            await until(p, `!document.getElementById('e').classList.contains('ovs-away')`);
            await pause(300);
            const hidden = await p.evaluate(`(() => { const b = document.querySelector('#e .ovs-end'); b.focus();
                return { vis: getComputedStyle(b).visibility, focused: document.activeElement === b }; })()`);
            assert.strictEqual(hidden.vis, 'hidden', JSON.stringify(hidden));
            assert.strictEqual(hidden.focused, false, 'an invisible Jump-to-end must not be tabbable/focusable');
            await p.evaluate(`(() => { const e = document.getElementById('e'); e.scrollTop = 300; e.dispatchEvent(new Event('scroll')); })()`);
            await until(p, `document.getElementById('e').classList.contains('ovs-away')`);
            const shown = await p.evaluate(`getComputedStyle(document.querySelector('#e .ovs-end')).visibility`);
            assert.strictEqual(shown, 'visible');
            await p.close();
        }
        // (4) A real pointer press on a strip arrow never focuses the aria-hidden button — proven
        // non-vacuous: coarse-pointer override before navigation, a visible box, and the press pages.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.send('Page.addScriptToEvaluateOnNewDocument', { source: FINE_POINTER_STUB });
            await p.goto(`${base}/pointer`);
            await until(p, `document.getElementById('s').classList.contains('ovs-can-next')`);
            const pre = await p.evaluate(`(() => { const b = document.querySelector('#s .ovs-next'); const r = b.getBoundingClientRect();
                return { display: getComputedStyle(b).display, w: r.width }; })()`);
            assert.notStrictEqual(pre.display, 'none', `arrow hidden under the press (vacuous test): ${JSON.stringify(pre)}`);
            assert.ok(pre.w > 0, 'arrow has no box to press');
            const box = await p.evaluate(`(() => { const r = document.querySelector('#s .ovs-next').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
            const focused = await p.evaluate(`document.activeElement && document.activeElement.className`);
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
            assert.ok(!String(focused).includes('ovs-btn'), `pointer press focused the arrow button (${focused})`);
            await pause(300);
            const moved = await p.evaluate(`document.getElementById('s').scrollLeft`);
            assert.ok(moved > 0, `the press never reached the arrow (scrollLeft ${moved})`);
            await p.close();
        }
        // (r3) A classed strip that opted out never triggers the fetch.
        {
            scrollHits = 0;
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/optoutclassed`);
            await pause(700);
            assert.strictEqual(scrollHits, 0, 'a classed opt-out must not fetch ov-scroll');
            const enhanced = await p.evaluate(`document.querySelectorAll('.ovs-strip').length`);
            assert.strictEqual(enhanced, 0);
            await p.close();
        }
        // (r3) No scroller at enhance time: a strip generated later still loads and enhances (the watcher).
        {
            scrollHits = 0;
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/late`);
            await pause(400);
            assert.strictEqual(scrollHits, 0, 'nothing to load yet');
            await p.evaluate(`(() => { const d = document.createElement('div'); d.className = 'ov-scroll-x'; d.id = 'late-strip';
                d.style.cssText = 'display:flex;gap:8px;overflow-x:auto;width:300px'; d.innerHTML = ${JSON.stringify(CHIP.repeat(6))}; document.body.appendChild(d); })()`);
            await until(p, `document.getElementById('late-strip') && document.getElementById('late-strip').classList.contains('ovs-strip')`);
            assert.ok(scrollHits >= 1, 'the late strip fetched ov-scroll');
            await p.close();
        }
        // (r3) A slow pending load lands after an SPA swap detached the captured enhance root: the
        // scan must use the live document, so the fresh strip (not the detached one) enhances.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/pendinglate`);
            await until(p, `document.getElementById('s2') && document.getElementById('s2').classList.contains('ovs-strip')`, 12000);
            const state = await p.evaluate(`({ canNext: document.getElementById('s2').classList.contains('ovs-can-next'), loaders: document.querySelectorAll('script[src*="ov-scroll.js"]').length })`);
            assert.strictEqual(state.canNext, true, 'the replacement strip enhanced from the slow single load');
            assert.strictEqual(state.loaders, 1, 'still one load');
            await p.close();
        }
        // (r4) The watch is armed on an empty root that an SPA then swaps out: the first strip it draws
        // still loads ov-scroll (once) and enhances — the watch never sat on the dead root.
        {
            scrollHits = 0;
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/spawatch`);
            await until(p, `document.readyState === 'complete'`);
            assert.strictEqual(scrollHits, 0, 'nothing to load yet');
            await p.evaluate(`(() => { const app = document.getElementById('app'); app.innerHTML = '<div id="v2"></div>';
                const d = document.createElement('div'); d.className = 'row ov-scroll-x'; d.id = 'spa-strip'; d.innerHTML = ${JSON.stringify(CHIP.repeat(6))};
                document.getElementById('v2').appendChild(d); })()`);
            await until(p, `document.getElementById('spa-strip').classList.contains('ovs-can-next')`);
            const loads = await p.evaluate(`document.querySelectorAll('script[src*="ov-scroll.js"]').length`);
            assert.strictEqual(loads, 1, 'one load for the late strip');
            await p.close();
        }
        // (r3) Detach restores the inline position overlay attach set; (r4) and leaves one it did not set.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/endbtn`);
            await until(p, `document.querySelector('#e .ovs-end')`);
            const pos = await p.evaluate(`(() => { const e = document.getElementById('e'); const before = e.style.position;
                OpenVibeScroll.detach(e); return { before, after: e.style.position }; })()`);
            assert.strictEqual(pos.before, 'relative', JSON.stringify(pos));
            assert.strictEqual(pos.after, '', 'detach must clear the inline position it set');
            const own = await p.evaluate(`(() => { const d = document.createElement('div'); d.setAttribute('data-ov-scroll', 'strip');
                d.style.cssText = 'position:static;display:flex;overflow-x:auto;width:200px'; d.innerHTML = ${JSON.stringify(CHIP.repeat(6))};
                document.body.appendChild(d); OpenVibeScroll.attach(d); OpenVibeScroll.detach(d); return d.style.position; })()`);
            assert.strictEqual(own, 'static', 'detach must leave a page\'s own inline position alone');
            await p.close();
        }
        console.log('kit-scroll-loader-chrome: one loader (incl. slow pending after swap), no wrapper growth, direct-root scan, classed/data opt-out no-fetch, late strip watched (also after an SPA swaps the armed root), sticky block buttons visible mid-scroll, detach restores only the position it set, unfocusable end button, pointer-safe (non-vacuous) arrows');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
