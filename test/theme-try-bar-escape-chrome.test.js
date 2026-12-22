'use strict';
// Plan 53 (UX-04): the "Trying <theme>" bar on a phone, opened again from its edge tab, has a keyboard and a touch way
// back. Before, Escape did nothing, and once the tuck time had passed with focus on Use it, the bar stayed open over the
// page for good after Tab or a tap took focus away. In real Chrome at 390 px: the tuck leaves the page's own focus
// alone; Escape tucks the open bar and puts focus on the tab; Shift+Tab out of it, or a tap on the page, tucks it again
// with focus where the person put it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('theme-try-bar-escape-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script>window.__ovTryTuckMs = 400;</script><script src="/theme-loader.js"></script>
<style>html,body{margin:0;background:#0b0f17;color:#e8ecf3;font:15px system-ui}#feed{padding:16px 16px 120px}
#composer{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 12px;background:#101622}
#composer input{flex:1;min-width:0;height:44px}#composer button{width:44px;height:44px}</style></head>
<body><main id="feed"><p id="first">A line of the conversation.</p>${'<p>Another line.</p>'.repeat(20)}</main>
<form id="composer"><input id="msg" placeholder="Message"><button id="send" type="button">Send</button></form></body></html>`;
const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(404); res.end();
});
const KEY = { Tab: 9, Enter: 13, Escape: 27 };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const state = `(() => { const b = document.getElementById('ov-try-bar'); const a = document.activeElement;
    return b && { tucked: b.hasAttribute('data-tucked'), focus: a && (a === document.body ? 'BODY' : a.id || a.getAttribute('aria-label') || a.textContent), width: document.documentElement.scrollWidth }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'try-esc-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        const press = async (key, shift = false) => {
            const k = { key, code: key, windowsVirtualKeyCode: KEY[key], modifiers: shift ? 8 : 0 };
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        };
        const tap = async (sel) => {
            const [x, y] = await p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const tucks = async (focus, why) => h.eventually(async () => {
            const s = await p.evaluate(state);
            assert.ok(s && s.tucked, `${why}: the bar tucks (${JSON.stringify(s)})`);
            assert.strictEqual(s.focus, focus, `${why}: focus is on ${focus}`);
        }, { timeout: 3000 });
        const chip = '#ov-try-bar button[aria-label^="Trying"]';
        await p.goto(`http://127.0.0.1:${server.address().port}/?ov-try=abyss`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate(state), 'the bar is shown'), { timeout: 6000 });
        await p.evaluate("document.getElementById('msg').focus(); 1");
        await tucks('msg', 'typing in the page');
        // Keyboard: Enter on the tab opens it on Use it; it stays open past the tuck time while focus is in it.
        await p.evaluate(`document.querySelector(${JSON.stringify(chip)}).focus(); 1`);
        await press('Enter');
        await sleep(700);
        const s = await p.evaluate(state);
        assert.ok(!s.tucked && s.focus === 'Use it', `open with focus on Use it (${JSON.stringify(s)})`);
        await press('Escape');
        await tucks('Trying Abyss: open to use it or stop', 'Escape');
        // Shift+Tab out of the open bar, after the tuck time, back to the page's Send.
        await press('Enter');
        await sleep(700);
        await press('Tab', true);
        await tucks('send', 'Shift+Tab out');
        // Touch: a tap on the tab opens it, a tap on the page after the tuck time tucks it again.
        await tap(chip);
        await h.eventually(async () => assert.strictEqual((await p.evaluate(state)).tucked, false, 'a tap opens it'), { timeout: 2000 });
        await sleep(700);
        await tap('#first');
        await tucks('BODY', 'a tap on the page');
        assert.strictEqual((await p.evaluate(state)).width, 390, 'no sideways scroll');
        console.log('theme-try-bar-escape-chrome: Escape, Shift+Tab and a tap on the page tuck the open bar, focus left where the person put it: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
