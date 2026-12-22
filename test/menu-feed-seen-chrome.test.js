'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's Feed count follows a signed-in person across sites and devices (plan: "sync a signed-in person's Feed badge
// across sites and devices via authoritative seen time"; Network #790 keeps it at GET/PUT /api/v1/me/feed-seen). In a
// real headless Chrome with Network stubbed: a later seen time on the account clears a count this browser would show; an
// older one never brings back what this browser already saw; a look at Feed is saved to the account with the person's
// token and no cookie; a visitor's menu never asks. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { eventually } = h;
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-feed-seen-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat</title><link rel="icon" href="data:,"></head>
<body style="margin:0;min-height:100vh"><script>
  window.calls = []; window.remote = null; window.putAnswer = null;
  window.fetch = async (url, o = {}) => {
    url = String(url);
    if (url.includes('/api/v1/changelog')) return new Response(JSON.stringify({ entries: [{ service: 'live', subject: 'A shipped change', deployed_at: new Date(Date.now() - 10000).toISOString() }] }), { status: 200 });
    if (url.includes('/feed-seen')) {
        const hd = o.headers || {};
        window.calls.push({ url, method: o.method || 'GET', auth: hd.Authorization || null, credentials: o.credentials || null });
        const at = (o.method === 'PUT') ? window.putAnswer : window.remote;
        return new Response(JSON.stringify({ seen_at: at }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
</script><script src="/search.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const f = path.join(root, u.slice(1));
    if (/^\/[a-z-]+\.js$/.test(u) && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end();
});
const OPEN = (signed) => `OpenVibeSearch.open({ service: 'chat', scope: { label: 'Chat', page: '/search' }, links: [{ label: 'Rooms', href: '/rooms' }], frame: {}, from: document.body,
    token: ${signed ? "'tok'" : 'null'}, user: ${signed ? "{ id: 7, username: 'maya', display_name: 'Maya' }" : 'null'}, dock: null })`;
const BADGE = "(document.querySelector('.ovs.is-open .ovs-starttabs [data-tab=feed] .ovs-tabnew') || {}).textContent || ''";
const SEEN = "Number(localStorage.getItem('ovs-feed-seen'))";

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feedseen-'));
    const browser = await h.launch({ tmpDir });
    const base = `http://127.0.0.1:${server.address().port}/`;
    const fresh = async (width, setup) => {
        const page = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
        await page.goto(base, { maxMs: 6000 });
        await page.evaluate(setup);
        return page;
    };
    try {
        for (const width of [390, 1280]) {
            // Seen on another device five seconds ago, after the change; this browser last looked long before it.
            const page = await fresh(width, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = new Date(Date.now() - 5000).toISOString(); true`);
            const remoteMs = await page.evaluate('Date.parse(window.remote)');
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate(SEEN), remoteMs, `${width}px: the account's later seen time is kept in this browser`));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '', `${width}px: what was seen on another device is not counted as new`));
            await eventually(async () => assert.equal(await page.evaluate("!!document.querySelector('.ovs-feed-dot:not([hidden])')"), false, `${width}px: no calm dot either`));
            const got = await page.evaluate('window.calls');
            assert.deepEqual(got.map((c) => [c.url, c.method, c.auth, c.credentials]), [['https://openvibe.network/api/v1/me/feed-seen', 'GET', 'Bearer tok', 'omit']], `${width}px: one read, the person's token, no cookie`);
            assert.ok(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${width}px: nothing runs off the side`);
            await page.close();
        }

        // The account's time is older than this browser's: this browser's look stands, and the new change still counts.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', String(Date.now() - 30000)); window.remote = new Date(Date.now() - 120000).toISOString(); true`);
            const before = await page.evaluate(SEEN);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate('window.calls.length'), 1, 'the account is asked'));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'the change after this browser\'s look still counts'));
            assert.equal(await page.evaluate(SEEN), before, 'an older account time never replaces a later look here');

            // Looking at Feed saves the look on the account, and the account's answer is kept.
            await page.evaluate(`window.putAnswer = new Date(Date.now() + 60000).toISOString(); document.querySelector('.ovs-starttabs [data-tab=feed]').click(); true`);
            await eventually(async () => assert.deepEqual(await page.evaluate("window.calls.filter((c) => c.method === 'PUT').map((c) => [c.url, c.auth, c.credentials])"), [['https://openvibe.network/api/v1/me/feed-seen', 'Bearer tok', 'omit']], 'one save, the person\'s token, no cookie'));
            const answer = await page.evaluate('Date.parse(window.putAnswer)');
            await eventually(async () => assert.equal(await page.evaluate(SEEN), answer, 'the account\'s seen time is kept'));
            assert.equal(await page.evaluate(BADGE), '', 'and the Feed count is gone');
            // Back and forth at once: no second save inside five seconds.
            await page.evaluate("document.querySelector('.ovs-starttabs [data-tab=here]').click(); document.querySelector('.ovs-starttabs [data-tab=feed]').click(); true");
            await new Promise((r) => setTimeout(r, 300));
            assert.equal(await page.evaluate("window.calls.filter((c) => c.method === 'PUT').length"), 1, 'looks close together are saved once');
            await page.close();
        }

        // A visitor: the count is this browser's alone and nothing goes to the account API.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = new Date().toISOString(); true`);
            await page.evaluate(OPEN(false));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'a visitor keeps this browser\'s count'));
            await page.evaluate("document.querySelector('.ovs-starttabs [data-tab=feed]').click(); true");
            await eventually(async () => assert.equal(await page.evaluate(BADGE), ''));
            await new Promise((r) => setTimeout(r, 300));
            assert.deepEqual(await page.evaluate('window.calls'), [], 'signed out, the menu never reads or writes the account\'s seen time');
            await page.close();
        }
        console.log('menu-feed-seen-chrome: the account\'s later Feed seen time clears the count at 390/1280; an older one never does; a look is saved once with the token; visitors stay local');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
