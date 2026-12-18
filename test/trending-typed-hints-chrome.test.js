'use strict';
const serveCss = require('./helpers/serve-css');
// A box's own typed hints are its list, never the network's trending searches (4.451.0, UI note #1254: open.shoes'
// "Search shoes" box rotated "Nike NSW Air Max Loose Tee" while the page gave it "Air Max 90|Samba|Pegasus|New Balance
// 990"). In a real headless Chrome, on a box shaped like showcase.js's hero search (data-ov-typed), with a trending feed
// that offers the tee: the suggestion line shows only the hints.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-typed-hints-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const HINTS = ['Air Max 90', 'Samba', 'Pegasus', 'New Balance 990'];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Open.Shoes</title><link rel="icon" href="data:,">
<style>body{margin:0;font:16px/1.4 sans-serif;padding:40px 16px}input{box-sizing:border-box;font:inherit;height:48px;border:1px solid #888;border-radius:14px;padding:0 14px;width:340px}</style>
<script>window.OV_TRENDING_API = location.origin + '/api/frame';</script></head>
<body><main><h1>Every shoe, the right price</h1><form role="search" action="/shoes" onsubmit="event.preventDefault()"><label for="sc-room-q">Search shoes</label>
<input id="sc-room-q" type="search" name="q" placeholder="Search a shoe, a brand or a model" autocomplete="off" data-ov-typed="${HINTS.join('|')}"></form></main>
<script src="/ov-trending.js"></script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    if (u.pathname === '/api/frame/trending') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ trending: [{ query: 'Nike NSW Air Max Loose Tee' }, { query: 'crew socks' }] })); }
    if (u.pathname === '/api/frame/searched') { res.writeHead(204); return res.end(); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-typed-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p.goto(`${base}/`);
        const seen = new Set();
        for (let i = 0; i < 14; i++) {
            const t = await p.evaluate(`(() => { const g = [...document.querySelectorAll('.ovt-ghost')].find((x) => !x.hidden); return g ? g.textContent.trim() : ''; })()`);
            if (t) seen.add(t);
            await pause(400);
        }
        const lines = [...seen];
        assert.ok(lines.length > 0, 'the box shows a suggestion line');
        assert.ok(lines.every((t) => HINTS.some((x) => t.includes(x))), `only the page's hints: ${JSON.stringify(lines)}`);
        assert.ok(!lines.some((t) => /Tee|socks/i.test(t)), 'never the trending searches');
        console.log(`trending-typed-hints-chrome: ok (${lines.join(' / ')})`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
