'use strict';
const serveCss = require('./helpers/serve-css');
// ov-trending.js suggests the page's own titles in a search box; a count beside a title is not part of it (12-11:
// Network's home showed "Latest recordings 4" from <h3><span>Latest recordings</span><em class="now-n">4</em></h3>),
// while a number in the title's own words stays ("Top 10 picks"). Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-page-titles-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><script>window.OV_TRENDING_API = location.origin + '/api/frame';</script></head>
<body><form action="/search"><input id="q" type="search" name="q" placeholder="Search"></form>
<main><h3 class="now-h"><span>Latest recordings</span><em class="now-n">4</em></h3><h2>Top 10 picks</h2><h3>Streams <span>1.2k</span></h3></main>
<script src="/ov-trending.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    if (req.url === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('{"trending":[]}');
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-titles-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 5000 });
        const items = await p.evaluate("OVTrending.pageItems(document.getElementById('q'))");
        assert.deepStrictEqual(items, ['Latest recordings', 'Top 10 picks', 'Streams'], JSON.stringify(items));
        console.log('trending-page-titles-chrome: a count beside a title is left out; a number in its words stays');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
