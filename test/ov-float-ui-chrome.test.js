'use strict';
// The one look of every floating player (ov-float-ui.js; the owner, 12-21: "Why so different", and a card that said LIVE
// over "Alex is offline"). In real headless Chrome, the files served the way every site serves them (files.js, the
// /shared/<file> mount), ov-float-ui.js loaded BEFORE ov-float.js, on a box that OVFloat moves:
//   - the move engine still loads (OVFloat.attach), the box stays position: fixed, and its resize grip still takes the press;
//   - the header (title, the state chip, close) and the row (sound, chat, open) are there with their names, 44 px each;
//   - the chip follows the state it is given (LIVE, OFFLINE, a VOD's time, nothing), LIVE at 4.5:1 or better;
//   - on touch, a press on a button while the controls are hidden only shows them: that press does nothing, the next tap
//     works at once, and Enter on a button works right after a rejected tap;
//   - a small card (200 x 112) keeps every visible button at 44 px inside the card;
//   - with a mouse, leaving the card does not hide controls the keyboard is in.
// (the review of #966: the files 404'd through the real mount, UI-first order stopped the move engine, mounting broke
// fixed positioning and covered the grip, small cards squeezed the buttons, a rejected press ate the next tap and Enter,
// and the LIVE label was 3.9:1.) Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const h = require('../browser-harness');
const shared = require('../files');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-float-ui-chrome: skipped (no Chrome)'); process.exit(0); }

const page = (w, hgt) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#0b0f19;height:1600px"><div id="box" style="right:12px;bottom:12px;width:${w}px;height:${hgt}px;background:#000;border-radius:14px;overflow:hidden"></div>
<script src="/shared/ov-float-ui.js"></script><script src="/shared/ov-float.js"></script>
<script>
window.calls = [];
const box = document.getElementById('box');
box.style.position = 'fixed';
window.mover = window.OVFloat && OVFloat.attach ? OVFloat.attach(box, { key: 'test-ovfu', aspect: null }) : null;
if (window.mover) window.mover.sizeTo(${w});   // the engine's own default is a quarter of the window
window.ui = OVFloatUI(box, {
  title: 'alex', state: 'live',
  sound: { muted: true, onToggle: () => calls.push('sound') },
  chat: { pressed: false, onToggle: () => calls.push('chat') },
  open: { href: '/back' },
  close: { onClose: () => calls.push('close') },
});
</script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([^/]+)$/.exec(u.pathname);
    if (m) {   // the real mount: only what files.js lists, from where it says
        if (!shared.isBrowserFile(m[1])) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(shared.path(m[1])));
    }
    const small = u.pathname === '/small';
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(small ? page(200, 112) : page(320, 180));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lum = (rgb) => {
    const c = rgb.match(/\d+/g).slice(0, 3).map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-float-ui-')) });
    try {
        // ── touch, 390 px ──
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(base + '/');
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.ovfu') && getComputedStyle(document.querySelector('.ovfu')).position === 'absolute'"), 'its stylesheet loads through the real mount'));
        const engine = await p.evaluate("({ attach: !!(window.OVFloat && OVFloat.attach), mover: !!window.mover, pos: getComputedStyle(box).position })");
        assert.deepStrictEqual(engine, { attach: true, mover: true, pos: 'fixed' }, 'loaded first, it leaves the move engine working and the box fixed');

        const look = await p.evaluate(`(() => {
            const q = (s) => document.querySelector(s);
            const btns = [...document.querySelectorAll('.ovfu-btn')].map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label'), Math.round(r.width), Math.round(r.height)]; });
            return { title: q('.ovfu-title').textContent, chip: q('.ovfu-chip').textContent, label: q('#box').getAttribute('aria-label'), btns };
        })()`);
        assert.deepStrictEqual(look, {
            title: 'alex', chip: 'LIVE', label: 'alex, live, floating',
            btns: [['Close', 44, 44], ['Turn the sound on', 44, 44], ['Chat', 44, 44], ['Open the full page', 44, 44]],
        }, 'one header and one row, each button a named 44 px target');
        const contrast = await p.evaluate("(() => { const c = getComputedStyle(document.querySelector('.ovfu-chip')); return [c.backgroundColor, c.color]; })()");
        const ratio = (Math.max(lum(contrast[0]), lum(contrast[1])) + 0.05) / (Math.min(lum(contrast[0]), lum(contrast[1])) + 0.05);
        assert.ok(ratio >= 4.5, `the LIVE label reads at 4.5:1 or better (${ratio.toFixed(2)}:1)`);

        // the resize grip at the corner still takes the press (the layer takes none)
        const grip = await p.evaluate(`(() => { const g = document.querySelector('#box .ov-float-resize'); if (!g) return 'no grip';
            const r = g.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return at === g || g.contains(at) ? 'grip' : (at && at.className) || String(at); })()`);
        assert.strictEqual(grip, 'grip', 'the box\'s resize grip is not covered');

        const chip = () => p.evaluate("(() => { const c = document.querySelector('.ovfu-chip'); return [c.textContent, getComputedStyle(c).display === 'none'] })()");
        await p.evaluate("ui.update({ state: 'offline' })");
        assert.deepStrictEqual(await chip(), ['OFFLINE', false], 'offline says so (never LIVE over an offline picture)');
        await p.evaluate("ui.update({ state: 'vod', time: '1:02' })");
        assert.deepStrictEqual(await chip(), ['1:02', false], 'a VOD shows its time');
        await p.evaluate("ui.update({ state: '' })");
        assert.deepStrictEqual(await chip(), ['', true], 'no state, no chip');

        const center = async (sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        const tap = async (pt) => {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const opacity = () => p.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        assert.strictEqual(await opacity(), '0', 'hidden at rest');
        const x = await center('[data-ovfu="close"]');
        await tap(x);
        await h.eventually(async () => assert.strictEqual(await opacity(), '1', 'the tap shows the controls'));
        const afterFirst = await p.evaluate('calls');
        assert.deepStrictEqual(afterFirst, [], 'a tap on the hidden Close does not close');
        await wait(320);   // past the fade-in, and well inside the old 350 ms after the release
        await tap(await center('[data-ovfu="sound"]'));
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound'], 'the next tap works at once'));
        await p.evaluate('ui.update({ muted: false })');
        const label = await p.evaluate("document.querySelector('[data-ovfu=\"sound\"]').getAttribute('aria-label')");
        assert.strictEqual(label, 'Mute', 'its name follows the sound');

        // Enter right after a rejected tap: hide, tap the hidden Chat (rejected), then Enter on Chat
        await p.evaluate('ui.hide()');
        await h.eventually(async () => assert.strictEqual(await opacity(), '0', 'hidden again'));
        await tap(await center('[data-ovfu="chat"]'));
        await p.evaluate("document.querySelector('[data-ovfu=\"chat\"]').focus()");
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound', 'chat'], 'Enter works right after a rejected tap'));

        // ── a small card keeps 44 px targets inside it ──
        await p.goto(base + '/small');
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.ovfu') && getComputedStyle(document.querySelector('.ovfu')).position === 'absolute'"), 'the small card loads'));
        const small = await p.evaluate(`(() => { const b = document.querySelector('#box').getBoundingClientRect();
            return [...document.querySelectorAll('.ovfu-btn')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => { const r = x.getBoundingClientRect();
                return [x.dataset.ovfu, Math.round(r.width), Math.round(r.height), r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5]; }); })()`);
        assert.ok(small.length >= 2 && small.every(([, w, hh, inside]) => w === 44 && hh === 44 && inside), `a small card keeps 44 px buttons inside it: ${JSON.stringify(small)}`);

        // ── a mouse, 1280 px: leaving does not hide controls the keyboard is in ──
        const d = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await d.goto(base + '/');
        await h.eventually(async () => assert.ok(await d.evaluate("!!window.ui && !!document.querySelector('.ovfu') && getComputedStyle(document.querySelector('.ovfu')).position === 'absolute'"), 'desktop loads'));
        const r = await d.evaluate("(() => { const b = document.querySelector('#box').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
        await d.evaluate("document.querySelector('[data-ovfu=\"close\"]').focus()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 20, y: 20 });
        await wait(900);   // past the 600 ms the mouse leaving would take
        const kept = await d.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        assert.strictEqual(kept, '1', 'the mouse leaving does not hide controls the keyboard is in');
        console.log('ov-float-ui-chrome: real mount, move engine and grip kept; one look; hidden controls take only their own press; small cards keep 44 px');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.stack ? e.stack.split('\n').slice(0, 14).join(' | ') : e); process.exit(1); });
