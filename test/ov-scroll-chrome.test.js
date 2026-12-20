'use strict';
const serveCss = require('./helpers/serve-css');
// OpenVibe's scrollbars (4.454.0; the owner, 12-16: "custom shared … scrollbars with anims and effects and cross
// platform/browser support that float on top and dont disturb shit … built in nav scroll buttons for horizontal or
// vertical scrolls or mobile device support … sdk/api enabled"). In real Chrome:
//   - a strip (data-ov-scroll="strip"): ‹ › float over its ends without moving its items; › at the start, both in the
//     middle, ‹ at the end; a press pages by most of a screen; 'ovscroll:end' when it reaches its end;
//   - an overlay list (data-ov-scroll="overlay end"): no native bar taking width, a thumb sized to the view that moves
//     with the scroll and drags it, the first row where it was, "Jump to the end" while away from the end;
//   - nothing attaches without data-ov-scroll; detach puts the element back as it was;
//   - the navbar themes every scrollbar (thin, the theme's colours) and loads ov-scroll.js where a page asks.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
const navbar = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
const navbarCss = fs.readFileSync(path.join(ROOT, 'navbar.css'), 'utf8');
assert.ok(navbarCss.includes('* { scrollbar-width: thin; }') && /html \{ scrollbar-color: color-mix\(in srgb, var\(--text-primary/.test(navbarCss), 'every scrollbar thin, in the theme');
assert.ok(/::-webkit-scrollbar-thumb:hover \{ background: color-mix\(in srgb, var\(--accent/.test(navbarCss), 'the thumb takes the accent under the pointer (Safari)');
assert.ok(/sc\.src = siblingV\('ov-scroll\.js'\)/.test(navbar) && /document\.querySelector\('\[data-ov-scroll\]'\)/.test(navbar), 'loaded where a page asks');
assert.ok(require('../files').isBrowserFile('ov-scroll.js'), 'sites serve it');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-scroll-chrome: source checks passed; browser part skipped (no Chrome)'); process.exit(0); }

const chips = Array.from({ length: 24 }, (_, i) => `<span class="chip">Chip ${i + 1}</span>`).join('');
const rows = Array.from({ length: 60 }, (_, i) => `<div class="row">Row ${i + 1}</div>`).join('');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--accent:#2dd4bf;--bg-card:#151923}body{margin:0;padding:20px;background:#0b1220;color:#f0f2f6;font:15px system-ui}
#strip,#plain{display:flex;gap:8px;width:360px;overflow-x:auto;padding:6px 0}.chip{flex:none;padding:8px 14px;border-radius:999px;background:#1e293b;white-space:nowrap}
#list,#thinlist,#hiddenlist,#apiplain{display:flex;flex-direction:column;gap:6px;width:320px;height:240px;overflow:auto;margin-top:20px}.row{flex:none;padding:8px;background:#111827}</style>
<div id="strip" data-ov-scroll="strip">${chips}</div><div id="plain" class="ov-scroll-x">${chips}</div><div id="list" data-ov-scroll="overlay end">${rows}</div><div id="thinlist" data-ov-scroll="thin">${rows}</div><div id="hiddenlist" data-ov-scroll="hidden">${rows}</div><div id="apiplain">${rows}</div>
<script>window.__ev = [];document.getElementById('strip').addEventListener('ovscroll:end', () => window.__ev.push('end'));
window.__before = { chip: document.querySelector('#strip .chip').getBoundingClientRect().left, row: document.querySelector('#list .row').getBoundingClientRect().top - document.getElementById('list').getBoundingClientRect().top, thinRow: document.querySelector('#thinlist .row').getBoundingClientRect().top - document.getElementById('thinlist').getBoundingClientRect().top };</script>
<script src="/ov-scroll.js"></script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-scroll.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-scroll.js'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-scroll-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await pause(300);
        const s0 = await p.evaluate(`(() => { const s = document.getElementById('strip'), op = (sel) => getComputedStyle(s.querySelector(sel)).opacity;
            return { prev: op('.ovs-prev'), next: op('.ovs-next'), chip: Math.round(s.querySelector('.chip').getBoundingClientRect().left - window.__before.chip),
                plain: !!document.querySelector('#plain .ovs-btn'), handle: !!OpenVibeScroll.handleOf(s) }; })()`);
        assert.deepStrictEqual(s0, { prev: '0', next: '1', chip: 0, plain: false, handle: true }, `a strip at its start: ${JSON.stringify(s0)}`);
        await p.evaluate(`document.querySelector('#strip .ovs-next').click()`);
        await pause(700);
        const s1 = await p.evaluate(`(() => { const s = document.getElementById('strip'); return { x: Math.round(s.scrollLeft), w: s.clientWidth, prev: getComputedStyle(s.querySelector('.ovs-prev')).opacity }; })()`);
        assert.ok(s1.x >= s1.w * 0.6, `a press pages by most of a screen (${s1.x} of ${s1.w})`);
        assert.strictEqual(s1.prev, '1', '‹ in the middle');
        await p.evaluate(`(() => { const s = document.getElementById('strip'); s.scrollLeft = s.scrollWidth; })()`);
        await pause(300);
        const s2 = await p.evaluate(`({ next: getComputedStyle(document.querySelector('#strip .ovs-next')).opacity, ev: window.__ev.slice() })`);
        assert.deepStrictEqual(s2, { next: '0', ev: ['end'] }, `the end: ${JSON.stringify(s2)}`);

        const l0 = await p.evaluate(`(() => { const l = document.getElementById('list'), t = l.querySelector('.ovs-thumb'), tr = l.querySelector('.ovs-track');
            return { gutter: l.offsetWidth - l.clientWidth, thumb: Math.round(t.getBoundingClientRect().height), track: Math.round(tr.getBoundingClientRect().height),
                row: Math.round(l.querySelector('.row').getBoundingClientRect().top - l.getBoundingClientRect().top - window.__before.row), y: t.style.transform, away: l.classList.contains('ovs-away') }; })()`);
        assert.strictEqual(l0.gutter, 0, 'no native bar taking width');
        assert.ok(l0.thumb >= 28 && l0.thumb < l0.track, `a thumb sized to the view (${l0.thumb} of ${l0.track})`);
        assert.strictEqual(l0.row, 0, `the first row where it was (${l0.row})`);
        assert.ok(l0.away, 'Jump to the end while away from the end');
        await p.evaluate(`document.getElementById('list').scrollTop = 600`);
        await pause(200);
        const l1 = await p.evaluate(`(() => { const l = document.getElementById('list'); return { y: parseFloat((l.querySelector('.ovs-thumb').style.transform.match(/translateY\\(([-\\d.]+)px/) || [0, 0])[1]), moving: l.classList.contains('ovs-moving') }; })()`);
        assert.ok(l1.y > 10 && l1.moving, `the thumb follows and shows while it moves: ${JSON.stringify(l1)}`);
        // Drag the thumb down: the list follows.
        const box = await p.evaluate(`(() => { const r = document.querySelector('#list .ovs-thumb').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        const before = await p.evaluate(`document.getElementById('list').scrollTop`);
        const mouse = (type, y, extra) => p.send('Input.dispatchMouseEvent', Object.assign({ type, x: box.x, y, button: 'left' }, extra || {}));
        await mouse('mouseMoved', box.y); await mouse('mousePressed', box.y, { clickCount: 1, buttons: 1 });
        await mouse('mouseMoved', box.y + 20, { buttons: 1 }); await mouse('mouseMoved', box.y + 40, { buttons: 1 }); await mouse('mouseMoved', box.y + 60, { buttons: 1 });
        await mouse('mouseReleased', box.y + 60, { clickCount: 1 });
        await pause(150);
        assert.ok((await p.evaluate(`document.getElementById('list').scrollTop`)) > before + 60, 'dragging the thumb scrolls the list');
        await p.evaluate(`document.querySelector('#list .ovs-end').click()`);
        await pause(800);
        const l2 = await p.evaluate(`(() => { const l = document.getElementById('list'); return { end: l.scrollTop >= l.scrollHeight - l.clientHeight - 2, away: l.classList.contains('ovs-away'), top: Math.round(l.scrollTop), max: l.scrollHeight - l.clientHeight }; })()`);
        assert.deepStrictEqual({ end: l2.end, away: l2.away }, { end: true, away: false }, `Jump to the end goes there and steps aside: ${JSON.stringify(l2)}`);
        await p.evaluate(`OpenVibeScroll.detach(document.getElementById('list'))`);
        const l3 = await p.evaluate(`({ parts: document.querySelectorAll('#list .ovs-rail, #list .ovs-end').length, cls: document.getElementById('list').className })`);
        assert.deepStrictEqual(l3, { parts: 0, cls: '' }, 'detach puts it back');
        // thin / hidden (chat-overhaul section 4: data-ov-scroll="overlay|thin|hidden"): the native bar themed thin,
        // or no bar at all - never strip buttons, never an inserted child, the first row unmoved.
        const m0 = await p.evaluate(`(() => { const t = document.getElementById('thinlist'), hd = document.getElementById('hiddenlist');
            const info = (el) => { const h = OpenVibeScroll.handleOf(el); return { mode: h ? h.mode : null, thin: el.classList.contains('ovs-thin'), hidden: el.classList.contains('ovs-hidden'), kids: el.querySelectorAll('.ovs-btn, .ovs-rail').length, bar: getComputedStyle(el).scrollbarWidth }; };
            return { thin: info(t), hidden: info(hd), thinRow: Math.round(t.querySelector('.row').getBoundingClientRect().top - t.getBoundingClientRect().top - window.__before.thinRow) }; })()`);
        assert.deepStrictEqual(m0, { thin: { mode: 'thin', thin: true, hidden: false, kids: 0, bar: 'thin' }, hidden: { mode: 'hidden', thin: false, hidden: true, kids: 0, bar: 'none' }, thinRow: 0 }, `thin and hidden keep the list plain, styled only: ${JSON.stringify(m0)}`);
        const m1 = await p.evaluate(`(() => { const el = document.getElementById('apiplain');
            const h = OpenVibeScroll.attach(el, { mode: 'hidden' }); const mode = h ? h.mode : null; const cls = el.className; h && h.detach();
            const bad = OpenVibeScroll.attach(el, { mode: 'banana' });
            return { mode, cls, afterDetach: el.className, bad: bad === null, badCls: el.className }; })()`);
        assert.deepStrictEqual(m1, { mode: 'hidden', cls: 'ovs-hidden', afterDetach: '', bad: true, badCls: '' }, `attach by mode, and an unknown mode stays a plain scroller: ${JSON.stringify(m1)}`);
        await p.evaluate(`OpenVibeScroll.detach(document.getElementById('thinlist'))`);
        assert.strictEqual(await p.evaluate(`document.getElementById('thinlist').className`), '', 'detach takes thin back off');
        assert.deepStrictEqual(errors, []);
        console.log('ov-scroll-chrome: strips page with floating buttons, lists get an overlay thumb that drags and a way to the end; nothing moves');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
