'use strict';
const serveCss = require('./helpers/serve-css');
// A site served from an address the navbar does not know (localhost, a preview, a test) is named for its service
// (4.348.0): the blog reads OpenVibe.Blog, not OpenVibe.Network (the owner, 11-29: "why does it show Network in the
// navbar rather than the correct website"). A service with no one-word id still falls back to the network.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-brand-offnetwork-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = (service) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Brand</title><link rel="icon" href="data:,">
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });</script>
<script src="/shared/navbar.js"></script></head><body><div id="navbar-mount"></div>
<script>OpenVibeNavbar.init({ service: ${JSON.stringify(service)}, user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/p/')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(decodeURIComponent(u.pathname.slice(3)))); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-brand-'));
    const browser = await h.launch({ tmpDir });
    try {
        const named = async (service) => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 600 });
            await p.goto(`http://127.0.0.1:${server.address().port}/p/${service}`, { maxMs: 6000 });
            return JSON.parse(await p.evaluate('JSON.stringify(OpenVibeNavbar.brand().site)'));
        };
        const got = { blog: await named('blog'), wiki: await named('wiki'), live: await named('live'), 'media-hub': await named('media-hub') };
        assert.deepStrictEqual(got, { blog: 'OpenVibe.Blog', wiki: 'OpenVibe.Wiki', live: 'OpenVibe.Live', 'media-hub': 'OpenVibe.Network' });
        console.log('navbar-brand-offnetwork-chrome: off the network, a site is named for its service (Blog, Wiki, Live), not Network');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
