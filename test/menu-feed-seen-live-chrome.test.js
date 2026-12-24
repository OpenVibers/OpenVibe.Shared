'use strict';
// A menu that is already open clears its Feed count when the person looks at the Feed on another device, in a real
// headless Chrome at 390 and 1280 px. Network publishes the look as network.feed.seen on the person's own channel;
// the bell's live stream passes it on as the document event openvibe-feed-seen { seen_at } (notification-live.test.js
// checks that part). Here the menu (search.js) hears it: a later time than this browser's is kept, the Feed tab's count
// and the calm dot on the menu button redraw at once, a change after that look still counts, and an older look or one
// a day ahead of this clock changes nothing.
const serveCss = require('./helpers/serve-css');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { eventually } = h;   // a check retries until the page is there (5 s ceiling), never a fixed sleep
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-feed-seen-live-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat</title><link rel="icon" href="data:,"></head>
<body style="margin:0;min-height:100vh"><button id="openvibe-burger" type="button">Menu</button>
<script>window.T0 = Number(localStorage.getItem('t0')) || Date.now(); if (!localStorage.getItem('t0')) { localStorage.setItem('t0', String(T0)); localStorage.setItem('ovs-feed-seen', '1'); }
window.fetch = async (url) => location.search.includes('down') && String(url).includes('/api/v1/changelog') ? new Response('{}', { status: 503 })
    : String(url).includes('/api/v1/changelog')
    ? new Response(JSON.stringify({ entries: [
        { service: 'live', subject: 'An earlier change', deployed_at: new Date(T0 - 60000).toISOString() },
        { service: 'chat', subject: 'A later change', deployed_at: new Date(T0 - 10000).toISOString() } ] }), { status: 200 })
    : location.search.includes('live') && String(url).includes('/api/frame/pulse') ? new Response(JSON.stringify({ live: [{ service: 'live', title: 'On air' }], live_now: 1 }), { status: 200 })
    : new Response('{}', { status: 404 });
window.OpenVibeNotifications = { unread: () => 0, renderMenuNotifications(host, count) { count(0); return { showAll() {} }; } };
window.OpenVibeDock = { mountInto(host) { return { show() {}, destroy() { host.textContent = ''; } }; } };
window.look = (ms) => document.dispatchEvent(new CustomEvent('openvibe-feed-seen', { detail: { seen_at: new Date(ms).toISOString() } }));</script>
<script src="/search.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const f = path.join(root, u.slice(1));
    if (/^\/[a-z-]+\.js$/.test(u) && fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end();
});
const OPEN = `OpenVibeSearch.open({ service: 'chat', scope: { label: 'Chat', page: '/search' }, links: [{ label: 'Rooms', href: '/rooms' }], frame: {}, token: 't', from: document.body,
    user: { id: 7, username: 'maya', display_name: 'Maya' }, dock: () => {} })`;
const COUNT = "document.querySelector('.ovs.is-open .ovs-starttabs [data-tab=feed] .ovs-tabnew')?.textContent || ''";
const DOT = "!!document.querySelector('#openvibe-burger .ovs-feed-dot:not([hidden])')";
const SEEN = "Number(localStorage.getItem('ovs-feed-seen'))";
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-seen-live-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            await page.evaluate(OPEN);
            await eventually(async () => assert.equal(await page.evaluate(COUNT), '2', `${width}px: the open menu counts both changes as new`));
            assert.equal(await page.evaluate(DOT), true, `${width}px: and the menu button wears the dot`);

            // A look on another device 30 s ago: the change before it is no longer new, the one after it still is.
            await page.evaluate('look(T0 - 30000)');
            await eventually(async () => assert.equal(await page.evaluate(COUNT), '1', `${width}px: a change after the other look still counts`));
            assert.equal(await page.evaluate(SEEN), await page.evaluate('T0 - 30000'), `${width}px: the account's later look is kept in this browser`);

            // An older look changes nothing.
            await page.evaluate('look(T0 - 45000)');
            assert.equal(await page.evaluate(SEEN), await page.evaluate('T0 - 30000'), `${width}px: an older look never moves the mark back`);
            assert.equal(await page.evaluate(COUNT), '1', `${width}px: nor the count`);

            // A look just now: the open menu clears its count and the dot at once, with no reopen.
            await page.evaluate('look(Date.now())');
            await eventually(async () => assert.equal(await page.evaluate(COUNT), '', `${width}px: the Feed count clears live`));
            assert.equal(await page.evaluate(DOT), false, `${width}px: and so does the dot`);
            assert.equal(await page.evaluate("localStorage.getItem('ovs-feed-count')"), '0', `${width}px: other tabs hear the new count`);
            assert.equal(await page.evaluate("!!document.querySelector('.ovs.is-open')"), true, `${width}px: the menu stays open`);

            // A time a day ahead of this clock is not believed.
            const before = await page.evaluate(SEEN);
            await page.evaluate('look(Date.now() + 2 * 864e5)');
            assert.equal(await page.evaluate(SEEN), before, `${width}px: a look from the far future is ignored`);
            assert.equal(await page.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, `${width}px: no sideways scroll`);
            await page.close();

            // Two tabs of one site, one stream each: the tab that hears the look first may be one whose menu never
            // loaded the changes. It must not tell the open menu in the other tab that nothing is new.
            const ctx2 = await browser.newContext();
            const a = await h.openPage(browser, ctx2, { width, height: 800 });
            await a.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            await a.evaluate(OPEN);
            await eventually(async () => assert.equal(await a.evaluate(COUNT), '2', `${width}px: the open menu in the first tab counts both changes`));
            const t0 = await a.evaluate('T0');
            const b = await h.openPage(browser, ctx2, { width, height: 800 });
            await b.goto(`http://127.0.0.1:${server.address().port}/?b`, { maxMs: 6000 });
            await b.evaluate(`look(${t0 - 30000})`);
            await eventually(async () => assert.equal(await a.evaluate(COUNT), '1', `${width}px: a tab without the changes leaves the other tab's later change counted`));
            await eventually(async () => assert.equal(await a.evaluate("localStorage.getItem('ovs-feed-count')"), '1', `${width}px: and the stored count says so`));
            assert.equal(await a.evaluate(DOT), true, `${width}px: and the dot stays`);
            await b.close();
            // The same, when that tab cannot read the changelog (503): the open menu works the count out itself.
            const c = await h.openPage(browser, ctx2, { width, height: 800 });
            await c.goto(`http://127.0.0.1:${server.address().port}/?b&down`, { maxMs: 6000 });
            await c.evaluate(`look(${t0 - 20000})`);
            await eventually(async () => assert.equal(await a.evaluate(SEEN), t0 - 20000, `${width}px: the look reached the first tab`));
            await eventually(async () => assert.equal(await a.evaluate(COUNT), '1', `${width}px: a tab whose changelog read failed never clears the other tab's count`));
            assert.equal(await a.evaluate("localStorage.getItem('ovs-feed-count')"), '1', `${width}px: nor the stored count`);
            await eventually(async () => assert.equal(await c.evaluate(DOT), true, `${width}px: and that tab's dot follows the other tab's count`));
            await c.close(); await a.close();

            // A tab that never read the changes, wearing the dot an open menu told it, after that menu's tab is gone: a
            // past look whose changelog read failed elsewhere leaves its dot, since one change is still new.
            const ctx3 = await browser.newContext();
            const m = await h.openPage(browser, ctx3, { width, height: 800 });
            await m.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            const d = await h.openPage(browser, ctx3, { width, height: 800 });
            await d.goto(`http://127.0.0.1:${server.address().port}/?d`, { maxMs: 6000 });
            await m.evaluate(OPEN);
            await eventually(async () => assert.equal(await d.evaluate(DOT), true, `${width}px: the other tab wears the open menu's dot`));
            const t3 = await m.evaluate('T0');
            await m.close();
            const e = await h.openPage(browser, ctx3, { width, height: 800 });
            await e.goto(`http://127.0.0.1:${server.address().port}/?b&down`, { maxMs: 6000 });
            await e.evaluate(`look(${t3 - 30000})`);
            await eventually(async () => assert.equal(await d.evaluate(SEEN), t3 - 30000, `${width}px: the look reached the tab without the changes`));
            assert.equal(await d.evaluate(DOT), true, `${width}px: a tab without the changes never reads a failed count as none`);
            await e.close(); await d.close();

            // While something is live the Feed tab wears the live dot and no count (paintTabs); a look keeps it so.
            const lv = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await lv.goto(`http://127.0.0.1:${server.address().port}/?live`, { maxMs: 6000 });
            await lv.evaluate(OPEN);
            const LIVE = "!!document.querySelector('.ovs.is-open [data-tab=feed] .ovs-tabdot')";
            await eventually(async () => assert.equal(await lv.evaluate(LIVE), true, `${width}px: the Feed tab wears the live dot`));
            assert.equal(await lv.evaluate(COUNT), '', `${width}px: and no count`);
            await lv.evaluate('look(T0 - 30000)');
            await eventually(async () => assert.equal(await lv.evaluate(SEEN), await lv.evaluate('T0 - 30000'), `${width}px: the look is kept`));
            assert.equal(await lv.evaluate(COUNT), '', `${width}px: a look draws no count beside the live dot`);
            assert.equal(await lv.evaluate(DOT), true, `${width}px: the menu button keeps its dot for the change still new`);
            await lv.close();
        }
        console.log('menu-feed-seen-live-chrome: a look on another device clears the open menu\'s Feed count at 390 and 1280 px');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
