'use strict';
const serveCss = require('./helpers/serve-css');
// A link to a part of the page stops below the fixed navbar (4.429.0; Codex's UI note #758 on Computer at 328 px:
// opening #start put the Start a computer heading partly under the bar). With the bar mounted, going to #start leaves
// the heading's top below the bar's bottom, at 328 and 1280 px; a site's own scroll-padding-top still wins.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-anchor-clear-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');
const page = (own) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title>
${own ? '<style>html { scroll-padding-top: 200px; }</style>' : ''}</head><body style="margin:0">
<script>const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b) });
  window.fetch = (u) => { const s = String(u); if (s.includes('/api/frame?')) return J({ nav: [], groups: [], soon: [], footer: {} }); return J({}, false, 404); };</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'computer', auth: 'external', apiBase: 'https://openvibe.network', user: null, presence: false, dock: false, links: [] });</script>
<main style="padding-top:64px"><div style="height:1400px">Top of the page</div><section id="start"><h2 style="margin:0">Start a computer</h2><div style="height:1400px"></div></section></main></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(f)); } res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(u === '/own'));
});
const where = `(() => { const bar = document.querySelector('.openvibe-navbar'); const hd = document.querySelector('#start h2');
    return bar && hd ? { bar: Math.round(bar.getBoundingClientRect().bottom), head: Math.round(hd.getBoundingClientRect().top), y: Math.round(scrollY) } : null; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-anchor-')) });
    try {
        for (const width of [328, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 700 });
            await p.goto(`${base}/`, { maxMs: 8000 });
            await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.openvibe-navbar')"), 'the bar is mounted'));
            await p.evaluate("location.hash = 'start'; 1");
            let m;
            await h.eventually(async () => { m = await p.evaluate(where); assert.ok(m && m.y > 1000, `scrolled to #start: ${JSON.stringify(m)}`); });
            assert.ok(m.head >= m.bar, `${width}: the heading's top (${m.head}) is below the bar (${m.bar})`);
        }
        // A site's own scroll padding is kept.
        const own = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 700 });
        await own.goto(`${base}/own`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await own.evaluate("!!document.querySelector('.openvibe-navbar')"), 'mounted'));
        assert.equal(await own.evaluate('getComputedStyle(document.documentElement).scrollPaddingTop'), '200px', "the site's own value wins");
        console.log('navbar-anchor-clear-chrome: #start lands below the bar at 328 and 1280 px; a site\'s own padding wins: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
