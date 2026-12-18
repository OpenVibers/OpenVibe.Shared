'use strict';
// The menu opens at its home by the orb when a page's own button opens it (4.464.0, the owner, 12-17: "when you click a
// button on the page or somewhere else that opens the feed in your menu it opens on the wrong side and is weird"). A
// page element on the far left (data-ov-menu="feed") used to drop the menu from under itself; the bar's own buttons
// still drop it from where they are. Real headless Chrome at 1280 px.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { eventually } = h;
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-opens-home-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Live</title><link rel="icon" href="data:,"></head>
<body style="margin:0;min-height:100vh;background:#0b1120"><div id="navbar-mount"></div>
<main><a id="page-feed" data-ov-menu="feed" href="#ov-menu=feed" style="position:absolute;left:24px;top:240px;padding:12px;color:#fff">Open the feed</a></main>
<script>window.fetch = async () => new Response('{}', { status: 404 });</script>
<script src="/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'live', brandName: 'OpenVibe.Live', links: [{ label: 'Home', href: '/' }] });</script></body></html>`;
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const f = path.join(ROOT, u.slice(1));
    if (/^\/[a-z0-9.-]+\.(js|css|woff2)$/.test(u) && fs.existsSync(f)) { res.writeHead(200, { 'content-type': /css$/.test(u) ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-menu-home-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const width = 1280;
        const p = await h.openPage(browser, context, { width, height: 800 });
        await p.goto(`${base}/`, { maxMs: 8000 });
        await eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(".openvibe-navbar") && !!window.OpenVibeNavbar')));
        await p.evaluate('document.getElementById("page-feed").click()');
        await eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(".ovs.is-open .ovs-panel")'), 'the menu opened'));
        const r = await p.evaluate(`(() => { const b = document.querySelector('.ovs-panel').getBoundingClientRect(); return { left: Math.round(b.left), right: Math.round(b.right), mid: Math.round(b.left + b.width / 2) }; })()`);
        assert.ok(r.mid > width / 2, `the menu opens at its home by the orb on the right, not under the page's button on the left (${JSON.stringify(r)})`);
        assert.ok(r.right <= width && r.left >= 0, `and wholly on the screen (${JSON.stringify(r)})`);
        console.log('menu-opens-home-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
