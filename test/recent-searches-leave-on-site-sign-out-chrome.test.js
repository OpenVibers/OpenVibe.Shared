'use strict';
// The bar's Sign out on a site that signs out its own way (navbar.js onLogout) also removes this browser's recent
// searches (search.js's ov_search_recent; the owner, audit 12-24), in a real headless Chrome: the site's handler runs,
// and the list is gone before it does.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('recent-searches-leave-on-site-sign-out-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const FRAME = { nav: [], groups: [], soon: [], footer: {} };
const page = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body>'
    + '<div id="navbar-mount"></div><script>'
    + 'window.fetch = (input) => Promise.resolve(new URL(String(input), location.href).pathname === "/api/frame" ? new Response(' + JSON.stringify(JSON.stringify(FRAME)) + ') : new Response(null, { status: 404 }));'
    + '</script><script src="/shared/navbar.js"></script><script>'
    + 'OpenVibeNavbar.init({ service: "site", auth: "external", apiBase: location.origin, user: { id: "u1", username: "alex", display_name: "Alex" }, token: "t",'
    + ' presence: false, dock: false, onLogout: () => { window.__out = localStorage.getItem("ov_search_recent"); } });</script>'
    + '<main>Page</main></body></html>';
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x').pathname;
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); }
        res.writeHead(404); return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-site-signout-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('#openvibe-logout-btn')"), 'the bar has Sign out'), { timeout: 8000 });
        // Signing in removes the list (recent-searches-leave-on-sign-in-chrome.test.js); one made since is there before.
        await p.evaluate('localStorage.setItem("ov_search_recent", JSON.stringify(["a private question"]))');
        assert.strictEqual(await p.evaluate("localStorage.getItem('ov_search_recent')"), '["a private question"]', 'the list is there before');
        await p.evaluate("document.querySelector('#openvibe-logout-btn').click()");
        await h.eventually(async () => assert.ok(await p.evaluate("'__out' in window"), 'the site\'s own sign-out ran'), { timeout: 4000 });
        assert.strictEqual(await p.evaluate('window.__out'), null, 'the list was gone when the site\'s sign-out ran');
        assert.strictEqual(await p.evaluate("localStorage.getItem('ov_search_recent')"), null, 'and stays gone');
        console.log('recent-searches-leave-on-site-sign-out-chrome: Sign out on a site with its own sign-out removes this browser\'s recent searches');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
