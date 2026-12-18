'use strict';
// 4.469.0 (the owner, 12-18: "idk how to sign out of network, the gui is confusing and bad"): on openvibe.network the
// bar's Sign out only cleared the page and reloaded, and the httpOnly session cookie signed the person straight back in.
// In real Chrome, with openvibe.network mapped to a local server: the account menu names the account ("Sign out of
// @alex"), and pressing it goes to Network's sign-out page (/sso/fanout?action=logout) with this page as next, which
// ends that session and every site's in the browser. On any other host without a logoutUrl nothing changes (a reload).
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('network-signout-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const FRAME = { nav: [{ id: 'chat', name: 'Chat', url: 'https://openvibe.chat/', icon: 'chat', group: 'talk' }], groups: [{ id: 'talk', name: 'Talk' }], soon: [], footer: {} };
const page = (apiBase) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body>
<div id="navbar-mount"></div>
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b) });
  window.fetch = (u) => { const s = String(u); if (s.includes('/api/frame?')) return J(${JSON.stringify(FRAME)}); return J({}, false, 404); };
</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'network', auth: 'external', apiBase: ${JSON.stringify(apiBase)}, user: { id: 'u1', username: 'alex', display_name: 'Alex' }, token: 't', presence: false, dock: false });</script>
<main style="padding:20px">Page</main></body></html>`;
const hits = [];
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    hits.push(req.headers.host.split(':')[0] + req.url);
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); }
        res.writeHead(404); return res.end();
    }
    if (u === '/sso/fanout') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><title>Signing out</title><p id="fanout">Signing you out everywhere</p>'); }
    const host = req.headers.host.split(':')[0];
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(host === 'openvibe.network' ? 'https://openvibe.network' : `http://${req.headers.host}`));
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-nsignout-')), args: [`--host-resolver-rules=MAP openvibe.network 127.0.0.1:${port}`] });
    async function signOut(origin, pathAndQuery) {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`${origin}${pathAndQuery}`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.getElementById('openvibe-avatar-btn')"), 'the bar has the account picture'), { timeout: 8000 });
        await p.evaluate("document.getElementById('openvibe-avatar-btn').click(), true");
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.ovs.is-open .ovh-acct')"), 'You opens with the account button'), { timeout: 8000 });
        await p.evaluate("document.querySelector('.ovs.is-open .ovh-acct').click(), true");
        let label = '';
        await h.eventually(async () => { label = await p.evaluate("(() => { const i = [...document.querySelectorAll('.ovh-acct-menu:not([hidden]) .ovh-acct-i')].pop(); return i ? i.textContent : ''; })()"); assert.ok(label); }, { timeout: 4000 });
        await p.evaluate("[...document.querySelectorAll('.ovh-acct-menu:not([hidden]) .ovh-acct-i')].pop().click(), true");
        return { p, label };
    }
    try {
        const { p, label } = await signOut(`http://openvibe.network:${port}`, '/wallet?tab=history');
        assert.strictEqual(label, 'Sign out of @alex', 'the menu says whose account it signs out of');
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.getElementById('fanout')"), 'Network\'s sign-out page opened'), { timeout: 8000 });
        const at = new URL(await p.evaluate('location.href'));
        assert.strictEqual(at.pathname, '/sso/fanout');
        assert.strictEqual(at.searchParams.get('action'), 'logout');
        assert.strictEqual(at.searchParams.get('next'), '/wallet?tab=history', 'it comes back to the same page');
        assert.ok(hits.some((x) => x.startsWith('openvibe.network/sso/fanout?action=logout')), 'the request went to openvibe.network');

        // Another host with apiBase on itself and no logoutUrl: unchanged (clears the page and reloads, no fanout).
        const before = hits.length;
        const other = await signOut(`http://127.0.0.1:${port}`, '/');
        await h.eventually(async () => assert.ok(hits.slice(before).filter((x) => x === '127.0.0.1/').length >= 2, 'the other site reloaded'), { timeout: 8000 });
        assert.ok(!hits.slice(before).some((x) => x.includes('/sso/fanout')), 'no fanout off Network');
        assert.strictEqual(await other.p.evaluate("localStorage.getItem('ov_sso_hint')"), 'guest', 'the sign-out still sticks on the page');
        console.log('network-signout-chrome: Sign out names the account; on openvibe.network it ends the session through /sso/fanout and comes back; other hosts unchanged');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
