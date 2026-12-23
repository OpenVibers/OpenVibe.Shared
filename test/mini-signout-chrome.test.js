'use strict';
const serveCss = require('./helpers/serve-css');
// A sign-out clears a video that went on to another OpenVibe site (mini.js, plan 216, next), in a real headless Chrome
// with two sites mapped to one local server. The record of a carried video is the other site's own (sessionStorage), so
// a sign-out reaches it only as the sign-in marker the sign-out pass sets there (ov_sso_hint=guest). Signed in on
// OpenVibe.Video and OpenVibe.Live, a video goes on to OpenVibe.Live; the person signs out (a pass through both sites'
// sign-out pages, as Network's fanout does); then OpenVibe.Live draws no small player and has forgotten it, and Back to
// OpenVibe.Video does not bring back the copy it kept for Back. A page kept in memory stops its small player. Without a
// sign-out, signed in or a guest, the video stays; a different account signed in forgets it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('mini-signout-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const file = (res, name, type) => { res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }); res.end(fs.readFileSync(path.join(root, name))); };
const page0 = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test</title><body style="margin:0;min-height:900px">${body}`;
let port = 0;
const safe = (next) => { try { const u = new URL(next); return /^openvibe\.(video|live)$/.test(u.hostname) ? u.href : '/'; } catch { return '/'; } };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = String(req.headers.host || '').split(':')[0];
    if (u.pathname === '/mini.js' || u.pathname === '/link-names.js') return file(res, u.pathname.slice(1), 'application/javascript');
    if (u.pathname === '/clip.webm') return file(res, 'test/fixtures/ov-sync-clock.webm', 'video/webm');
    // A site's sign-in sets its marker (the name is the account's, as sso-client keeps it).
    if (u.pathname === '/signin') {
        res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': `ov_sso_hint=${encodeURIComponent('account:' + (u.searchParams.get('as') || 'kim'))}; Path=/` });
        return res.end(page0('<p>Signed in</p>'));
    }
    // OpenVibe.Live's own sign-in (establishNetworkSession): the marker says just 'account', with no name, and ov_token
    // is the Network's token (sub: the account); then on to `next`, as a sign-in hand-off lands on the link.
    if (u.pathname === '/signin-live') {
        const as = u.searchParams.get('as') || 'kim';
        const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
        const token = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ sub: `id-${as}`, username: as, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`;
        const next = u.searchParams.get('next');
        res.writeHead(next ? 302 : 200, { 'content-type': 'text/html', 'set-cookie': ['ov_sso_hint=account; Path=/', `ov_token=${token}; Path=/`], ...(next ? { location: safe(next) } : {}) });
        return res.end(page0('<p>Signed in</p>'));
    }
    if (u.pathname === '/blank') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page0('<p>A page without the small player</p>')); }
    // A site's page in the sign-out pass, as OpenVibe.Live's GET /api/auth/logout: the marker says guest, then on.
    if (u.pathname === '/logout') {
        res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': ['ov_sso_hint=guest; Path=/', 'ov_token=; Path=/; Max-Age=0'], 'cache-control': 'no-store' });
        return res.end(`<!doctype html><script>try { localStorage.setItem('ov_sso_hint', 'guest'); } catch (e) {} location.replace(${JSON.stringify(safe(u.searchParams.get('next')))});</script>`);
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    const mini = '<script src="/link-names.js"></script><script src="/mini.js" data-across="openvibe.video openvibe.live"></script>';
    const other = host === 'openvibe.video' ? 'openvibe.live' : 'openvibe.video';
    const links = `<p><a id="go" href="http://${other}:${port}/">To the other site</a></p>`;
    if (u.pathname === '/watch') return res.end(page0(`<div style="width:640px"><video id="v" data-ov-player data-ov-mini data-ov-mini-public data-ov-mini-title="The harbour at night" data-ov-mini-by="Kim" muted playsinline preload="auto" src="/clip.webm"></video></div>${links}${mini}`));
    return res.end(page0(`<h1>${host} front page</h1>${links}${mini}`));
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    port = server.address().port;
    const V = `http://openvibe.video:${port}`, L = `http://openvibe.live:${port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-mini-signout-'));
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP openvibe.video 127.0.0.1, MAP openvibe.live 127.0.0.1'] });
    try {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        for (const width of [390, 1280]) {
            const at0 = `${width}px`;
            const fresh = async () => h.openPage(browser, await browser.newContext(), { width, height: 800 });
            let pg = await fresh();
            const on = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { let v = false; try { v = await pg.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
            const MV = `document.querySelector('.ovmini video')`;
            const settled = async (host, expr) => { assert.ok(await on(`location.host === '${host}:${port}' && document.readyState === 'complete' && !!window.OpenVibeMini`), `${at0}: ${host} has loaded`); return pg.evaluate(expr); };
            const nothing = `({ mini: !!document.querySelector('.ovmini'), rec: OpenVibeMini.record() })`;
            const none = { mini: false, rec: null };
            const signIn = async (as) => { for (const s of [V, L]) await pg.goto(`${s}/signin?as=${as}`, { maxMs: 6000 }); };
            // A video on OpenVibe.Video, taken along to its front page, then on to OpenVibe.Live by a plain click.
            const across = async () => {
                await pg.goto(`${V}/watch`, { maxMs: 6000 });
                assert.ok(await on(`document.getElementById('v').readyState >= 1`), `${at0}: the watch page has its video`);
                await pg.evaluate(`(() => { const v = document.getElementById('v'); v.currentTime = 1.2; return v.play().catch(() => {}); })()`);
                assert.ok(await on(`document.getElementById('v').currentTime >= 1.2`), `${at0}: it plays`);
                assert.ok(await pg.evaluate(`OpenVibeMini.carry(document.getElementById('v'))`));
                assert.ok(await on(`location.pathname === '/' && !!${MV} && ${MV}.readyState >= 2 && !${MV}.paused`), `${at0}: the small player on OpenVibe.Video`);
                await pg.evaluate(`document.getElementById('go').click()`);
                assert.ok(await on(`location.host === 'openvibe.live:${port}' && !!${MV} && ${MV}.readyState >= 2`), `${at0}: the small player went on to OpenVibe.Live`);
            };
            // The sign-out pass: each site's sign-out page in turn, in this tab, ending on OpenVibe.Live's front page.
            const signOut = () => pg.goto(`${V}/logout?next=${encodeURIComponent(`${L}/logout?next=${encodeURIComponent(`${L}/`)}`)}`, { maxMs: 6000 });

            // Signed in on both: a sign-out elsewhere clears what came along.
            await signIn('kim');
            await across();
            assert.equal(await pg.evaluate(`OpenVibeMini.record().who`), 'account:kim', `${at0}: the record says who was signed in`);
            await signOut();
            assert.deepEqual(await settled('openvibe.live', nothing), none, `${at0}: after the sign-out pass, OpenVibe.Live draws nothing and has forgotten it`);
            // Back: OpenVibe.Live's page where it arrived (the sign-out pages replaced each other), then OpenVibe.Video's.
            await pg.evaluate('history.back()');
            assert.deepEqual(await settled('openvibe.live', nothing), none, `${at0}: Back on OpenVibe.Live: still nothing`);
            await pg.evaluate('history.back()');
            assert.deepEqual(await settled('openvibe.video', nothing), none, `${at0}: Back to OpenVibe.Video does not bring back its copy`);
            await pg.close();

            // A page kept in memory over a sign-out: its small player stops.
            pg = await fresh();
            await signIn('kim');
            await across();
            await pg.evaluate(`(() => { document.cookie = 'ov_sso_hint=guest; path=/'; dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); })()`);
            assert.ok(await on(`!document.querySelector('.ovmini:not(.is-leaving)') && OpenVibeMini.record() === null`), `${at0}: kept in memory, it stops and is forgotten`);
            await pg.close();

            // No sign-out: signed in, the video stays on a reload; another account signed in since forgets it.
            pg = await fresh();
            await signIn('kim');
            await across();
            await pg.evaluate('window.__before = 1');
            await pg.send('Page.reload', {});
            assert.ok(await on(`!window.__before && document.readyState === 'complete' && !!${MV} && OpenVibeMini.record() && OpenVibeMini.record().from === 'openvibe.video'`), `${at0}: still signed in, it stays`);
            await pg.goto(`${L}/signin?as=sam`, { maxMs: 6000 });
            await pg.goto(`${L}/`, { maxMs: 6000 });
            assert.deepEqual(await settled('openvibe.live', nothing), none, `${at0}: another account forgets it`);
            await pg.close();

            // OpenVibe.Live's own markers ('account', no name; the account is in ov_token). Signed in, it stays on a reload.
            // Then the sign-out pass ends on a page without the small player, and another account signs in on
            // OpenVibe.Live by a hand-off that lands on its front page: the first page there with the small player already
            // says 'account' again, and it must not show the first account's video.
            pg = await fresh();
            for (const s of [V, L]) await pg.goto(`${s}/signin-live?as=kim`, { maxMs: 6000 });
            await across();
            assert.equal(await pg.evaluate(`OpenVibeMini.record().who`), 'account', `${at0}: OpenVibe.Live's marker names nobody`);
            await pg.evaluate('window.__before = 1');
            await pg.send('Page.reload', {});
            assert.ok(await on(`!window.__before && document.readyState === 'complete' && !!${MV} && OpenVibeMini.record() && OpenVibeMini.record().from === 'openvibe.video'`), `${at0}: the same account, it stays`);
            await pg.goto(`${V}/logout?next=${encodeURIComponent(`${L}/logout?next=${encodeURIComponent(`${V}/blank`)}`)}`, { maxMs: 6000 });
            assert.ok(await on(`location.host === 'openvibe.video:${port}' && location.pathname === '/blank'`), `${at0}: the sign-out pass ended on a page without it`);
            await pg.goto(`${L}/signin-live?as=sam&next=${encodeURIComponent(`${L}/`)}`, { maxMs: 6000 });
            assert.deepEqual(await settled('openvibe.live', nothing), none, `${at0}: another account behind the same unnamed marker forgets it`);
            await pg.close();

            // A record the previous release wrote (it says nobody, not even a guest) while signed in: the sign-out pass
            // ends it too, though the first page after it with the small player is a later visit.
            pg = await fresh();
            await signIn('kim');
            await across();
            // On a page of OpenVibe.Live without the small player (a drawn one writes its own record back as it goes).
            await pg.goto(`${L}/blank`, { maxMs: 6000 });
            assert.ok(await pg.evaluate(`(() => { const r = JSON.parse(sessionStorage.getItem('ov-mini') || 'null'); if (!r || r.who !== 'account:kim') return false; delete r.who; delete r.acct; sessionStorage.setItem('ov-mini', JSON.stringify(r)); return true; })()`), `${at0}: a record as the previous release wrote it`);
            await pg.goto(`${V}/logout?next=${encodeURIComponent(`${L}/logout?next=${encodeURIComponent(`${V}/blank`)}`)}`, { maxMs: 6000 });
            assert.ok(await on(`location.host === 'openvibe.video:${port}' && location.pathname === '/blank'`), `${at0}: the sign-out pass ended on a page without it`);
            await pg.goto(`${L}/`, { maxMs: 6000 });
            assert.deepEqual(await settled('openvibe.live', nothing), none, `${at0}: the previous release's record does not outlast the sign-out`);
            await pg.close();

            // A guest's video stays, also once a sign-out has said guest.
            pg = await fresh();
            await across();
            assert.equal(await pg.evaluate(`OpenVibeMini.record().who`), '', `${at0}: a guest's record names nobody`);
            await signOut();
            assert.ok(await on(`location.host === 'openvibe.live:${port}' && !!${MV} && OpenVibeMini.record() && OpenVibeMini.record().from === 'openvibe.video'`), `${at0}: a guest's video stays`);
            await pg.close();
        }
        console.log('mini-signout-chrome: at 390 and 1280 px, a sign-out pass clears a video carried to another site and the copy kept for Back; a page kept in memory stops it; signed in it stays, another account forgets it (also behind OpenVibe.Live\'s unnamed marker), the previous release\'s record goes with the sign-out, a guest keeps it');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
