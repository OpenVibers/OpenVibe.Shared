'use strict';
const serveCss = require('./helpers/serve-css');
// Send at phone size with the app bar (4.423.0, 12-13: Send did nothing on Chat's Vibe and Actor's chat; Codex's traces
// send-events-1213 and send-moves-1213). A box sits just above the bar; typing puts the bar aside (html.ov-typing,
// --ovnav-appbar-h 0) and the box drops to the bottom. Pressing Send moved the focus off the field, the bar came back at
// once and the box rose 58 px under the pointer: the release and the click landed on the page, so nothing was sent.
// A real mouse press and release on Send now sends, and the bar comes back after the press.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('appbar-send-press-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Send</title><link rel="icon" href="data:,">
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });</script>
<style>body { margin: 0; background: #0b0f17; color: #e6edf7; font: 15px system-ui; }
.box { position: fixed; left: 0; right: 0; bottom: var(--ovnav-appbar-h, 0px); display: flex; gap: 8px; padding: 10px; background: #121826; }
.box textarea { flex: 1; height: 40px; } .box button { width: 44px; height: 44px; }</style>
<script src="/shared/navbar.js"></script></head><body>
<div id="navbar-mount"></div>
<main style="padding:16px">A chat</main>
<form class="box" id="f"><textarea id="t" aria-label="Message"></textarea><button id="send" type="submit" aria-label="Send">→</button></form>
<script>window.__sent = 0; document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); window.__sent++; });
OpenVibeNavbar.init({ service: 'site', user: null, appBar: true, countViews: false, notifications: false, wallet: false, messages: false,
    links: [{ label: 'Home', href: '/', icon: 'fa-house' }, { label: 'Watch', href: '/watch', icon: 'fa-play' }, { label: 'Clips', href: '/clips', icon: 'fa-film' }] });</script>
</body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-send-press-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate("document.documentElement.classList.contains('ov-has-appbar')"), 'the app bar is up'));
        await p.evaluate("(document.getElementById('t').focus(), document.getElementById('t').value = 'hello', 1)");
        await h.eventually(async () => assert.ok(await p.evaluate("document.documentElement.classList.contains('ov-typing')"), 'typing: the bar steps aside'));
        const at = JSON.parse(await p.evaluate("JSON.stringify((() => { const r = document.getElementById('send').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })())"));
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await wait(80);   // a person's press: the focus has left the field and the page has had a frame
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__sent'), 1, 'a real press and release on Send sends'));
        await h.eventually(async () => assert.ok(!(await p.evaluate("document.documentElement.classList.contains('ov-typing')")), 'after the press the bar comes back'));
        console.log('appbar-send-press-chrome: Send sends from a box above the bar; the bar comes back after the press');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
