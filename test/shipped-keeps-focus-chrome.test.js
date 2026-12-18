'use strict';
const serveCss = require('./helpers/serve-css');
// A shipped list that fills in late keeps the focused control where it was (4.388.0; UI note #421, Codex's keyboard walk of
// 12-09: Tab reached Services' footer link, then the shipped list above it filled in and pushed the link 361 px below the
// window). In Chrome at 1280 x 900:
//   - focus the footer link, then let the list arrive above it: the link stays where it was on the screen;
//   - nothing focused (a reader): the list arriving does not move the page.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('shipped-keeps-focus-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const entries = Array.from({ length: 8 }, (_, i) => ({ id: `chg_${i}`, service: 'services', kind: 'feature', subject: `Change number ${i + 1}: a line about what shipped`, deployed_at: new Date(Date.now() - (i + 1) * 3600e3).toISOString() }));
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Late list</title></head>
<body style="margin:0;background:#000;color:#fff;font-family:sans-serif">
<main><div style="height:2400px">The page</div>
<div data-ov-shipped="list" data-service="services" data-limit="8" data-more="/updates" hidden></div>
<p style="height:300px">Between</p></main>
<footer><a id="late" href="#x">Free tools</a><div style="height:200px"></div></footer>
<script>const ENTRIES = ${JSON.stringify(entries)};
let go; const gate = new Promise((ok) => { go = ok; }); window.__go = () => go();
window.fetch = (url) => String(url).includes('/api/v1/changelog')
    ? gate.then(() => ({ ok: true, status: 200, json: async () => ({ entries: ENTRIES }) }))
    : Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/shipped.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(f)); } }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const listShown = "(() => { const l = document.querySelector('[data-ov-shipped=list]'); return !!l && !l.hidden && l.getBoundingClientRect().height > 100; })()";

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'shipped-focus-')) });
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const open = async () => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
            await p.goto(`${base}/`, { maxMs: 6000 });
            await h.eventually(async () => assert.ok(await p.evaluate('!!window.OpenVibeShipped'), 'shipped.js is there'));
            return p;
        };

        const kb = await open();
        await kb.evaluate("document.getElementById('late').focus()");
        const before = await kb.evaluate("Math.round(document.getElementById('late').getBoundingClientRect().top)");
        assert.ok(before > 0 && before < 900, `the focused link is in the window (${before})`);
        await kb.evaluate('window.__go()');
        await h.eventually(async () => assert.ok(await kb.evaluate(listShown), 'the list has filled in'));
        const after = await kb.evaluate("Math.round(document.getElementById('late').getBoundingClientRect().top)");
        assert.ok(Math.abs(after - before) <= 2, `the focused link stays where it was (${before} -> ${after})`);

        const reader = await open();
        await reader.evaluate('window.scrollTo(0, 1200)');
        const y = await reader.evaluate('Math.round(scrollY)');
        await reader.evaluate('window.__go()');
        await h.eventually(async () => assert.ok(await reader.evaluate(listShown), 'the list has filled in'));
        assert.strictEqual(await reader.evaluate('Math.round(scrollY)'), y, 'with nothing focused the page does not move');
        console.log('shipped-keeps-focus-chrome: a late shipped list keeps the focused control in place: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
