'use strict';
// Real Chromium on a loopback server: the named account waits for the Network cookie-clearing response,
// stays put and retries on failure, and reaches the existing fanout and then the original page as a guest.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('network-signout-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const FRAME = { nav: [{ id: 'chat', name: 'Chat', url: 'https://openvibe.chat/', icon: 'chat', group: 'talk' }], groups: [{ id: 'talk', name: 'Talk' }], soon: [], footer: {} };
const WALLET = '/wallet?tab=history';
const NETWORK = /^(www\.)?openvibe\.network$/;
const has = (cookie, name) => cookie.split(';').some((v) => v.trim() === name + '=fixture');
const page = (signedIn, config = '') => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body>'
    + '<div id="navbar-mount"></div>'
    + '<script>const nativeFetch = window.fetch.bind(window);'
    + 'window.fetch = (input, opts) => { const u = new URL(String(input), location.href);'
    + ' if (u.pathname === "/api/frame") return Promise.resolve(new Response(' + JSON.stringify(JSON.stringify(FRAME)) + '));'
    + ' return u.origin === location.origin ? nativeFetch(input, opts) : Promise.resolve(new Response(null, { status: 404 })); };'
    + (signedIn ? 'localStorage.setItem("ov_token","fixture"); localStorage.setItem("openvibe_accounts","[]");' : '')
    + '</script><script src="/shared/navbar.js"></script>'
    + '<script>OpenVibeNavbar.init({ service: "network", auth: "external", apiBase: location.origin,'
    + (signedIn ? 'user: { id: "u1", username: "alex", display_name: "Alex" }, token: "fixture",' : '')
    + 'presence: false, dock: false' + config + ' });</script>'
    + '<main data-session="' + (signedIn ? 'account' : 'guest') + '">Page</main></body></html>';
const hits = [], logout = [];
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://' + req.headers.host);
    const host = url.hostname, u = url.pathname, cookie = req.headers.cookie || '';
    if (!NETWORK.test(host) && host !== '127.0.0.1') { res.writeHead(404); return res.end(); }
    const hit = { host, url: u + url.search, method: req.method, token: has(cookie, 'ov_token'), sso: has(cookie, 'ov_sso') };
    hits.push(hit);
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) {
            res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' });
            return res.end(fs.readFileSync(f));
        }
        res.writeHead(404); return res.end();
    }
    res.setHeader('Cache-Control', 'no-store');
    if (u === '/seed' && NETWORK.test(host)) {
        // Same shape as the Network-owned session, without Secure on this loopback HTTP server.
        res.setHeader('Set-Cookie', ['ov_token=fixture; Path=/; SameSite=Lax', 'ov_sso=fixture; Path=/; HttpOnly; SameSite=Lax']);
        res.writeHead(302, { Location: url.searchParams.get('next') || WALLET });
        return res.end();
    }
    if (u === '/api/auth/logout' && req.method === 'POST' && NETWORK.test(host)) {
        // The test, not a timer, controls when the real browser receives the response headers.
        hit.reply = (how) => {
            if (how === 'offline') {
                res.writeHead(200, { 'content-type': 'application/json', 'content-length': 32 });
                // Lose the connection after beginning the response, not before Chrome may retry the transport.
                res.write('{"ok":', () => res.destroy());
                return;
            }
            if (how === 'ok') {
                res.setHeader('Set-Cookie', ['ov_token=; Path=/; Max-Age=0; SameSite=Lax', 'ov_sso=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax']);
                res.setHeader('Set-Login', 'logged-out');
            }
            res.writeHead(how === '503' ? 503 : 200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: how === 'ok' }));
        };
        logout.push(hit);
        return;
    }
    if (u === '/sso/fanout') {
        // The next hop returns exactly the same local page, without mutating either cookie itself.
        res.writeHead(302, { Location: url.searchParams.get('next') || '/' }); return res.end();
    }
    if (u === '/site-signout') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<p id="site-logout">Site sign-out</p>'); }
    if (u !== '/wallet' && u !== '/') { res.writeHead(404); return res.end(); }
    const signedIn = NETWORK.test(host) ? hit.token || hit.sso : true;
    const config = url.searchParams.has('override') ? ', onLogout: () => { document.body.dataset.siteLogout = "called"; }'
        : url.searchParams.has('custom') ? ', logoutUrl: "/site-signout?next={path}"' : '';
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(signedIn, config));
});
// The HTTP fixture answers both named origins itself; it never proxies any request outward.
server.on('connect', (_req, socket) => socket.destroy());

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-nsignout-'));
    const browser = await h.launch({
        tmpDir,
        args: ['--proxy-server=http://127.0.0.1:' + port],
    });
    const q = (s) => 'document.querySelector(' + JSON.stringify(s) + ')';
    const pick = '.ovh-acct-menu:not([hidden]) .ovh-acct-i.is-danger';
    async function press(p, selector) { await p.evaluate(q(selector) + '.click()'); }
    async function signOut(origin, route, width = 390) {
        const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
        await p.goto(origin + route, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate('!!' + q('#openvibe-avatar-btn')), 'the bar has the account picture'), { timeout: 8000 });
        await press(p, '#openvibe-avatar-btn');
        await h.eventually(async () => assert.ok(await p.evaluate('!!' + q('.ovs.is-open .ovh-acct')), 'the account menu loads'), { timeout: 8000 });
        await press(p, '.ovs.is-open .ovh-acct');
        await h.eventually(async () => assert.equal(await p.evaluate(q(pick) + '?.textContent'), 'Sign out of @alex'), { timeout: 4000 });
        await press(p, pick);
        return p;
    }
    const progress = '#ovnav-network-signout[open] [role=status]';
    const retry = '#ovnav-network-signout[open] button:first-of-type';
    async function waitForFailure(p, kind) {
        await h.eventually(async () => {
            assert.equal(await p.evaluate(q(progress) + '?.textContent'), 'Could not confirm sign-out. Try again.', kind);
            assert.equal(await p.evaluate(q(retry) + ' === document.activeElement'), true, 'retry receives focus');
            assert.equal(await p.evaluate('(() => {const r = ' + q(retry) + '.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth;})()'), true, 'retry is visible inside the viewport');
        });
        assert.equal(await p.evaluate('location.pathname + location.search'), WALLET, 'failure does not navigate away');
        assert.equal(await p.evaluate(q('main') + '.dataset.session'), 'account', 'failure does not repaint the person as signed out');
        assert.equal(await p.evaluate('localStorage.getItem("ov_token")'), 'fixture', 'do not discard local auth without confirmation');
        assert.ok(!hits.some((r) => r.host === 'openvibe.network' && r.url.startsWith('/sso/fanout')), 'does not fan out on failure');
    }
    async function verifyGuest(p, host) {
        await h.eventually(async () => {
            assert.equal(await p.evaluate(q('main') + '?.dataset.session'), 'guest', 'arrived as a guest');
            assert.equal(await p.evaluate(q('#openvibe-login-btn') + ' !== null && !' + q('#openvibe-avatar-btn')), true, 'guest bar does not bounce');
        }, { timeout: 8000 });
        assert.equal(await p.evaluate('location.pathname + location.search'), WALLET, 'returns to the original path and query');
        assert.equal(await p.evaluate('localStorage.getItem("ov_sso_hint")'), 'guest');
        assert.equal(await p.evaluate('localStorage.getItem("ov_token")'), null);
        const fanout = hits.find((r) => r.host === host && r.url.startsWith('/sso/fanout'));
        assert.ok(fanout, 'went to existing fanout');
        const fanoutUrl = new URL(fanout.url, 'http://' + host);
        assert.strictEqual(fanoutUrl.searchParams.get('action'), 'logout');
        assert.strictEqual(fanoutUrl.searchParams.get('next'), WALLET);
        const returned = hits.filter((r) => r.host === host && r.url === WALLET).pop();
        assert.deepStrictEqual([fanout.token, fanout.sso, returned.token, returned.sso], [false, false, false, false], 'both cookies cleared before fanout and return');
    }
    try {
        const base = 'http://openvibe.network:' + port;
        const p = await signOut(base, '/seed');
        await h.eventually(async () => assert.equal(logout.length, 1), { timeout: 4000 });
        assert.deepStrictEqual([logout[0].method, logout[0].token, logout[0].sso], ['POST', true, true], 'same-origin logout receives both original cookies');
        assert.equal(await p.evaluate(q(progress) + '?.textContent'), 'Signing out of Network…');
        await press(p, '#openvibe-logout-btn'); // A raw repeat event cannot open a second request either.
        assert.equal(logout.length, 1, 'only one logout may be in flight');
        assert.equal(await p.evaluate('location.pathname + location.search'), WALLET, 'the delayed response has not navigated');
        assert.ok(!hits.some((r) => r.url.startsWith('/sso/fanout')), 'does not enter fanout before acknowledgement');

        logout[0].reply('503');
        await waitForFailure(p, 'HTTP failure renders recovery');
        await press(p, retry);
        await h.eventually(async () => assert.equal(logout.length, 2));
        logout[1].reply('offline');
        await waitForFailure(p, 'lost connection renders recovery');
        await press(p, retry);
        await h.eventually(async () => assert.equal(logout.length, 3));
        logout[2].reply('unconfirmed');
        await waitForFailure(p, 'an unconfirmed HTTP 200 does not end the session');
        await press(p, retry);
        await h.eventually(async () => assert.equal(logout.length, 4));
        logout[3].reply('ok');
        await verifyGuest(p, 'openvibe.network');

        const www = await signOut('http://www.openvibe.network:' + port, '/seed', 1280);
        await h.eventually(async () => assert.equal(logout.length, 5));
        assert.equal(logout[4].host, 'www.openvibe.network', 'www also posts only to its own origin');
        await h.eventually(async () => assert.equal(await www.evaluate(q(progress) + '?.textContent'), 'Could not confirm sign-out. Try again.', 'deadline restores useful retry UI'), { timeout: 10000 });
        assert.equal(await www.evaluate('location.pathname + location.search'), WALLET);
        assert.ok(!hits.some((r) => r.host === 'www.openvibe.network' && r.url.startsWith('/sso/fanout')));
        await press(www, retry);
        await h.eventually(async () => assert.equal(logout.length, 6));
        logout[5].reply('ok');
        await verifyGuest(www, 'www.openvibe.network');

        const override = await signOut(base, '/seed?next=%2Fwallet%3Foverride%3D1');
        await h.eventually(async () => assert.equal(await override.evaluate('document.body.dataset.siteLogout'), 'called'));
        const custom = await signOut(base, '/seed?next=%2Fwallet%3Fcustom%3D1');
        await h.eventually(async () => assert.equal(await custom.evaluate('!!' + q('#site-logout')), true));
        const before = hits.length;
        const other = await signOut('http://127.0.0.1:' + port, '/');
        await h.eventually(async () => assert.ok(hits.slice(before).filter((r) => r.host === '127.0.0.1' && r.url === '/').length >= 2, 'unrelated host still reloads'));
        assert.ok(!hits.slice(before).some((r) => r.url.startsWith('/sso/fanout')));
        assert.strictEqual(await other.evaluate('localStorage.getItem("ov_sso_hint")'), 'guest');
        assert.equal(logout.length, 6, 'site overrides and unrelated hosts did not call Network sign-out');
        console.log('network-signout-chrome: apex and www wait for confirmed cookie clearing; failure, connection loss, timeout and retry; original page guest; site overrides unchanged');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
