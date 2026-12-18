'use strict';
const serveCss = require('./helpers/serve-css');
// The Add tray on a computer, from the keyboard (4.387.0; UI notes #369 #370, Codex 12-09 at 1280 in Chat and
// Community: Tab past the tray's last entry left it open with focus on the page body or the brand, and Escape no longer
// reached it). Real key presses in Chrome at 1280:
//   - Enter on Add opens the tray with focus on its first entry;
//   - Tab past the last entry closes it and goes on to the control after the +, never the page body;
//   - Shift+Tab before the first entry closes it onto the +;
//   - Escape inside closes it onto the +.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-add-tray-keys-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<a id="brand" href="/">Brand</a>
<main style="padding:16px"><div id="box"></div><button id="after">After</button></main>
<script src="/ov-composer.js"></script>
<script>OpenVibeComposer.mount(document.getElementById('box'), { preset: 'comment', id: 'k1', onSubmit: async () => true });</script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = req.url.split('?')[0];
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const KEY = { Tab: 9, Enter: 13, Escape: 27 };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'composer-tray-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const press = async (key, shift = false) => {
            const k = { key, code: key, windowsVirtualKeyCode: KEY[key], modifiers: shift ? 8 : 0 };
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        };
        const state = `(() => { const a = document.activeElement; const tray = document.querySelector('#box .ovc-add-inline');
            return { open: !!tray, inTray: !!(tray && tray.contains(a)), body: a === document.body, label: a ? (a.getAttribute('aria-label') || a.title || a.id || a.textContent || '').trim().slice(0, 30) : '' }; })()`;
        const openTray = async () => {
            await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('#box button[aria-label^=\"Add\"]')"), 'the Add button'));
            await p.evaluate("document.querySelector('#box button[aria-label^=\"Add\"]').focus(); 1");
            await press('Enter');
            await h.eventually(async () => { const s = await p.evaluate(state); assert.ok(s.open && s.inTray, `Enter opens the tray with focus inside (${JSON.stringify(s)})`); });
        };

        await openTray();
        const count = await p.evaluate("document.querySelectorAll('#box .ovc-add-inline button').length");
        for (let i = 0; i < count; i++) {
            const s = await p.evaluate(state);
            if (!s.open) break;
            await press('Tab');
        }
        let s = await p.evaluate(state);
        assert.strictEqual(s.open, false, `Tab past the last entry closes the tray (${JSON.stringify(s)})`);
        assert.strictEqual(s.body, false, 'focus is not lost to the page body');
        assert.notStrictEqual(s.label, 'Brand', 'nor thrown to the brand');
        assert.match(s.label, /GIF|Emoji|Reply|After/, `it goes on to the control after the + (${s.label})`);

        await openTray();
        await press('Tab', true);
        s = await p.evaluate(state);
        assert.deepStrictEqual([s.open, s.label.startsWith('Add')], [false, true], `Shift+Tab before the first entry closes it onto the + (${JSON.stringify(s)})`);

        await openTray();
        await press('Tab');
        await press('Escape');
        s = await p.evaluate(state);
        assert.deepStrictEqual([s.open, s.label.startsWith('Add')], [false, true], `Escape inside closes it onto the + (${JSON.stringify(s)})`);
        console.log('composer-add-tray-keys-chrome: the Add tray closes when Tab leaves it, either way, and on Escape; focus never lost: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
