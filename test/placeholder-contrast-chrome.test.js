'use strict';
// 4.467.0 (Codex's light sweeps, 12-18, UI notes #2643–#2650): a field with no placeholder style of its own got Firefox's
// default (54 % of the text colour, about 4.2:1 on Bright's inputs). ov-forms.css gives every placeholder the theme's
// muted text at full strength, at zero specificity, so a site's own placeholder rule still wins.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('placeholder-contrast-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Placeholders</title>
<style>:root{--text-primary:#0a0a0a;--text-muted:#5c5c5c;--bg-input:#f6f6f6}body{background:#fff;color:var(--text-primary)}input,textarea{background:var(--bg-input);color:var(--text-primary)}.site-own::placeholder{color:#b00020}</style>
<link rel="stylesheet" href="/ov-forms.css"></head><body>
<input id="plain" placeholder="A city and state, or a ZIP code"><textarea id="ta" placeholder="Ask the web"></textarea><input id="own" class="site-own" placeholder="Site's own colour"></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (req.url === '/ov-forms.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-forms.css'))); }
    res.writeHead(404); res.end();
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovph-')) });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 390, height: 600 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        const st = JSON.parse(await p.evaluate(`JSON.stringify(['plain', 'ta', 'own'].map((id) => { const cs = getComputedStyle(document.getElementById(id), '::placeholder'); return { color: cs.color, opacity: cs.opacity }; }))`));
        assert.deepStrictEqual(st[0], { color: 'rgb(92, 92, 92)', opacity: '1' }, `an unstyled input's placeholder is the muted text at full strength (${JSON.stringify(st[0])})`);
        assert.deepStrictEqual(st[1], { color: 'rgb(92, 92, 92)', opacity: '1' }, 'and a textarea\'s');
        assert.strictEqual(st[2].color, 'rgb(176, 0, 32)', 'a site\'s own placeholder rule still wins');
        console.log('placeholder-contrast-chrome: muted text at full strength, a site\'s own rule still wins');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
