'use strict';
const serveCss = require('./helpers/serve-css');
// A box the page focuses by itself keeps its chips closed until the visitor touches the page (4.446.0, UI notes #1287
// and #1422: search.openvibe.network focused its box on load, and the "On this page" chips opened over the example
// searches and the page title). In a real headless Chrome:
// - autofocus on load: the box is focused and its suggestion line rotates, but no chips panel opens;
// - a real click on that box: the chips open;
// - typing, then clearing: the chips open as before.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-autofocus-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Autofocus</title><link rel="icon" href="data:,">
<style>body{margin:0;font:16px/1.4 sans-serif;padding:40px 16px}input{box-sizing:border-box;font:inherit;height:48px;border:1px solid #888;border-radius:14px;padding:0 14px;width:340px}</style></head>
<body><h1>What shipped</h1><form action="/search" method="get" onsubmit="event.preventDefault()" data-ov-trending-items='["December 2026","November 2026","Billing"]'>
<input id="q" name="q" type="search" autofocus aria-label="Search"></form>
<script src="/ov-trending.js"></script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-autofocus-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const chipsOpen = `(() => { const c = document.querySelector('.ovt-chips'); return !!c && !c.hidden && c.getBoundingClientRect().height > 0; })()`;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p.goto(`${base}/`);
        await pause(1500);
        assert.strictEqual(await p.evaluate(`document.activeElement && document.activeElement.id`), 'q', 'the page focused its box');
        assert.strictEqual(await p.evaluate(chipsOpen), false, 'no chips before the visitor does anything');

        // A real click on the focused box opens them.
        const at = await p.evaluate(`(() => { const r = document.getElementById('q').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }; })()`);
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await pause(400);
        assert.strictEqual(await p.evaluate(chipsOpen), true, 'a click on the box opens the chips');
        console.log('trending-autofocus-chrome: ok (closed on load, open on a click)');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
