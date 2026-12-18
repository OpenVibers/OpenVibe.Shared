'use strict';
const serveCss = require('./helpers/serve-css');
// The phone app bar steps aside while a text field has the focus (the keyboard is up), by html.ov-typing (4.347.0). It was
// html.ov-has-appbar:has(:is(input…, textarea, select, [contenteditable]):focus): every restyle of html re-read the
// whole page for a focused field, ~65 ms of a Live channel's load unthrottled (11-28 selector stats). A real Chrome:
// focus a field and the bar goes (--ovnav-appbar-h 0); leave it and the bar comes back; a checkbox does not count; a
// field removed while it has the focus (no focusout) is let go at the next press.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('appbar-typing-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Typing</title><link rel="icon" href="data:,">
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });</script>
<style>body { margin: 0; background: #0b0f17; color: #e6edf7; font: 15px system-ui; } main { padding: 16px; display: grid; gap: 12px; }</style>
<script src="/shared/navbar.js"></script></head><body>
<div id="navbar-mount"></div>
<main><input id="text" type="text" aria-label="Say"><input id="check" type="checkbox" aria-label="Pick"><textarea id="area" aria-label="Note"></textarea><button id="away">Away</button></main>
<script>OpenVibeNavbar.init({ service: 'site', user: null, appBar: true, countViews: false, notifications: false, wallet: false, messages: false,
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

const STATE = `JSON.stringify({ typing: document.documentElement.classList.contains('ov-typing'), h: getComputedStyle(document.documentElement).getPropertyValue('--ovnav-appbar-h').trim(),
    bar: !!document.querySelector('.ovnav-appbar') && getComputedStyle(document.querySelector('.ovnav-appbar')).visibility })`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-typing-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await wait(1500);   // the app bar script arrives and draws
        const rest = JSON.parse(await p.evaluate(STATE));
        assert.ok(rest.bar === 'visible' && !rest.typing && rest.h !== '0px', `at rest the bar shows: ${JSON.stringify(rest)}`);

        await p.evaluate("(document.getElementById('text').focus(), 1)");
        await eventually(async () => {
            const typing = JSON.parse(await p.evaluate(STATE));
            assert.deepStrictEqual([typing.typing, typing.h], [true, '0px'], `a focused text field: html.ov-typing and no room for the bar (${JSON.stringify(typing)})`);
            assert.strictEqual(typing.bar, 'hidden', 'the bar steps aside');
        });

        await p.evaluate("(document.getElementById('area').focus(), 1)");
        assert.strictEqual(JSON.parse(await p.evaluate(STATE)).typing, true, 'field to field: still typing');
        await p.evaluate("(document.getElementById('check').focus(), 1)");
        assert.strictEqual(JSON.parse(await p.evaluate(STATE)).typing, false, 'a checkbox is not typing');
        await p.evaluate("(document.getElementById('text').focus(), document.getElementById('text').blur(), 1)");
        await eventually(async () => {
            const left = JSON.parse(await p.evaluate(STATE));
            assert.ok(!left.typing && left.h !== '0px' && left.bar === 'visible', `leaving the field brings the bar back: ${JSON.stringify(left)}`);
        });

        // Removed while focused: no focusout; the next press lets it go.
        await p.evaluate("(document.getElementById('area').focus(), document.getElementById('area').remove(), 1)");
        await p.evaluate("(document.getElementById('away').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), 1)");
        assert.strictEqual(JSON.parse(await p.evaluate(STATE)).typing, false, 'a field removed while focused is let go at the next press');
        console.log('appbar-typing-chrome: html.ov-typing follows the focused text field; the bar steps aside and comes back');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
