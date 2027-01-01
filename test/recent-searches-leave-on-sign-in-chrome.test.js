'use strict';
// This browser's recent searches (search.js's ov_search_recent) are a signed-out person's: when someone signs in, the
// bar (navbar.js render) removes them, so they do not show to whoever uses the browser next once that session ends
// without a sign-out (an expired token, a closed tab). Sign-out and account switches already remove them
// (recent-searches-leave-on-sign-out.test.js). In a real headless Chrome:
//   - signed out, the list stays (that person is still here);
//   - a site's sign-in (setUser with a token, auth: 'external') removes it;
//   - a page that loads signed in (back from the sign-in page) removes it;
//   - a person with no token (search.js does not count them as signed in) keeps it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('recent-searches-leave-on-sign-in-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const FRAME = { nav: [], groups: [], soon: [], footer: {} };
const USER = '{ id: "u1", username: "alex", display_name: "Alex" }';
const page = (init) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body>'
    + '<div id="navbar-mount"></div><script>'
    + 'window.fetch = (input) => Promise.resolve(new URL(String(input), location.href).pathname === "/api/frame" ? new Response(' + JSON.stringify(JSON.stringify(FRAME)) + ') : new Response(null, { status: 404 }));'
    + 'localStorage.setItem("ov_search_recent", JSON.stringify(["a private question"]));'
    + '</script><script src="/shared/navbar.js"></script><script>'
    + `OpenVibeNavbar.init({ service: "site", auth: "external", apiBase: location.origin, presence: false, dock: false, ${init} });</script>`
    + '<main>Page</main></body></html>';
const PAGES = { '/out': page('user: null'), '/in': page(`user: ${USER}, token: "t"`), '/notoken': page(`user: ${USER}`) };
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x').pathname;
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); }
        res.writeHead(404); return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGES[u] || PAGES['/out']);
});
const LIST = "localStorage.getItem('ov_search_recent')";
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-signin-searches-'));
    const browser = await h.launch({ tmpDir });
    const base = `http://127.0.0.1:${server.address().port}`;
    const drawn = (p, sel) => h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('${sel}')`), `the bar shows ${sel}`), { timeout: 8000 });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`${base}/out`, { maxMs: 8000 });
        await drawn(p, '.openvibe-navbar-right');
        assert.strictEqual(await p.evaluate(LIST), '["a private question"]', 'signed out, the list stays');

        await p.evaluate(`OpenVibeNavbar.setUser(${USER}, "t")`);
        await drawn(p, '#openvibe-logout-btn');
        assert.strictEqual(await p.evaluate(LIST), null, 'a site\'s sign-in removes this browser\'s signed-out searches');

        const q = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await q.goto(`${base}/in`, { maxMs: 8000 });
        await drawn(q, '#openvibe-logout-btn');
        assert.strictEqual(await q.evaluate(LIST), null, 'a page that loads signed in removes them');

        const r = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await r.goto(`${base}/notoken`, { maxMs: 8000 });
        await drawn(r, '.openvibe-navbar-right');
        assert.strictEqual(await r.evaluate(LIST), '["a private question"]', 'no token, not signed in for search: the list stays');
        console.log('recent-searches-leave-on-sign-in-chrome: signing in (a site\'s own, or a page loading signed in) removes this browser\'s signed-out recent searches; signed out they stay');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
