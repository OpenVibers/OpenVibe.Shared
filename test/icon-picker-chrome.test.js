'use strict';
const serveCss = require('./helpers/serve-css');
// The icon picker (4.366.0; the owner, 2026-12-05: "a modular system for icons so people can set icons for stuff"). In a
// real headless Chrome: an input[data-ov-icon-picker] becomes a button showing its icon; pressing it opens a searchable
// grid of every glyph; typing filters; a pick writes the name and fires change; Esc closes. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('icon-picker-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (/^\/(ov-glyphs|ov-icon-picker)\.js$/.test(u)) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><body style="background:#0b1220;color:#e6edf7;font-family:sans-serif;padding:20px">
<form><input id="f" name="icon" data-ov-icon-picker value=""></form>
<script src="/ov-glyphs.js"></script><script src="/ov-icon-picker.js"></script>
<script>window.changes = 0; document.getElementById('f').addEventListener('change', () => window.changes++);</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'icon-picker-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1100, height: 800 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = (expr) => eventually(async () => { const v = await page.evaluate(expr); assert.ok(v); return v; }).catch(() => false);
        assert.ok(await until(`!!document.querySelector('.ovip-btn')`), 'the field became a button');
        assert.ok(await page.evaluate(`document.getElementById('f').type === 'hidden'`), 'the field is kept for the form');
        await page.evaluate(`document.querySelector('.ovip-btn').click(); 1`);
        assert.ok(await until(`document.querySelectorAll('.ovip-grid button').length > 50`), 'the grid lists the glyphs');
        await page.evaluate(`(() => { const i = document.querySelector('.ovip input'); i.value = 'robot'; i.dispatchEvent(new Event('input')); return 1; })()`);
        assert.ok(await until(`[...document.querySelectorAll('.ovip-grid button')].every((b) => (b.title || '').includes('robot'))`), 'typing filters');
        await page.evaluate(`document.querySelector('.ovip-grid button[title="robot"]').click(); 1`);
        assert.equal(await page.evaluate(`document.getElementById('f').value`), 'robot', 'the pick is the field value');
        assert.equal(await page.evaluate('window.changes'), 1, 'change fired');
        assert.ok(await page.evaluate(`!document.querySelector('.ovip') && document.querySelector('.ovip-name').textContent === 'robot'`), 'closed; the button shows the pick');
        await page.evaluate(`document.querySelector('.ovip-btn').click(); 1`);
        await until(`!!document.querySelector('.ovip')`);
        await page.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1`);
        assert.ok(await until(`!document.querySelector('.ovip')`), 'Esc closes');
        console.log('icon-picker-chrome: the field becomes a button, the grid lists every glyph, typing filters, a pick sets the value and fires change, Esc closes: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
