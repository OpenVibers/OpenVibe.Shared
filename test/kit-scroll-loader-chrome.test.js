'use strict';
/**
 * Review #918's five scroll defects, in a real headless Chrome at 390px:
 *  (1) one loader — a pending navbar/manual ov-scroll script is never duplicated by kit-web, and the
 *      scroll asset is requested without kit-web's revision stamped on it;
 *  (2) Live's non-scrolling rail wrapper (overflow visible) gains no in-flow buttons and never grows,
 *      and a plain block scroller's buttons float instead of taking layout space;
 *  (3) scan() enhances the scope element itself (direct root), and an opt-out-only page never fetches
 *      ov-scroll at all;
 *  (4) the invisible Jump-to-end button is visibility:hidden and unfocusable, and a pointer press on a
 *      strip arrow never focuses the aria-hidden button;
 *  (5) sibling revisions ride along in navbar.js (asserted structurally, not here).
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

const PAGES = { '/pending': PENDING, '/optout': OPTOUT, '/direct': DIRECT, '/wrapper': WRAPPER, '/block': BLOCK, '/endbtn': ENDBTN, '/pointer': POINTER };
let scrollHits = 0;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (PAGES[u.pathname]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGES[u.pathname]); }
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
        // (2) Plain block scroller: buttons float (absolute), height unchanged.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/block`);
            await until(p, `document.querySelector('#b .ovs-btn')`);
            const state = await p.evaluate(`(() => { const b = document.getElementById('b'); const btn = b.querySelector('.ovs-next');
                return { h: b.getBoundingClientRect().height, pos: getComputedStyle(btn).position }; })()`);
            assert.strictEqual(state.pos, 'absolute', JSON.stringify(state));
            assert.ok(state.h <= 60, `block strip grew to ${state.h}px`);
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
        // (4) A real pointer press on a strip arrow never focuses the aria-hidden button.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 500 });
            await p.goto(`${base}/pointer`);
            await until(p, `document.getElementById('s').classList.contains('ovs-can-next')`);
            const box = await p.evaluate(`(() => { const r = document.querySelector('#s .ovs-next').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
            const focused = await p.evaluate(`document.activeElement && document.activeElement.className`);
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
            assert.ok(!String(focused).includes('ovs-btn'), `pointer press focused the arrow button (${focused})`);
            await p.close();
        }
        console.log('kit-scroll-loader-chrome: one loader, no wrapper growth, direct-root scan, opt-out no-fetch, unfocusable end button, pointer-safe arrows');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
