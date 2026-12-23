'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's Feed count follows a signed-in person across sites and devices (plan: "sync a signed-in person's Feed badge
// across sites and devices via authoritative seen time"; Network #790 keeps it at GET/PUT /api/v1/me/feed-seen). In a
// real headless Chrome with Network stubbed: a later seen time on the account clears a count this browser would show; an
// older one never brings back what this browser already saw; a look at Feed is saved to the account with the person's
// token and no cookie, at most once in five seconds with the latest look saved when they end; the mark never moves back;
// a reply or a save belongs to the account that made it; the menu opened on the Feed counts as a look, a Feed whose
// changes never loaded does not; a look marks only a Feed drawn in front of the person from changes just read (never a
// kept copy, a query, results or a door over it), and marks the newest change it showed, not the clock; the account's
// time, stamped by Network's clock, leaves the last three minutes' changes counted; a visitor's menu never asks.
// Skipped without Chrome. No sleeps: the page's clock and its long timers are the test's.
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
  window.calls = []; window.remote = null; window.putAnswer = null; window.putHang = false; window.changesFail = false; window.gate = null;
  // The changelog: its one change deployed changeAge ago (or at changeAt); each read is noted with its cache mode, and
  // changesGate holds the answer back.
  window.changeAge = 10000; window.changeAt = null; window.changelogCalls = []; window.changesGate = null;
  // The test's clock: skew moves Date.now ahead; while hold is on, a timer of half a second or more waits for release().
  window.skew = 0; const realNow = Date.now.bind(Date); Date.now = () => realNow() + window.skew;
  window.hold = false; window.held = []; const realSet = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...a) => (window.hold && ms >= 500 ? (window.held.push(() => fn(...a)), -window.held.length) : realSet(fn, ms, ...a));
  window.release = () => { const due = window.held.splice(0); due.forEach((f) => f()); return due.length; };
  window.fetch = async (url, o = {}) => {
    url = String(url);
    if (url.includes('/api/v1/changelog')) {
        window.changelogCalls.push({ cache: o.cache || null });
        if (window.changesGate) await window.changesGate;
        const at = window.changeAt || new Date(Date.now() - window.changeAge).toISOString();
        return window.changesFail ? new Response('{}', { status: 503 }) : new Response(JSON.stringify({ entries: [{ service: 'live', subject: 'A shipped change', deployed_at: at }] }), { status: 200 });
    }
    if (url.includes('/feed-seen')) {
        const hd = o.headers || {};
        window.calls.push({ url, method: o.method || 'GET', auth: hd.Authorization || null, credentials: o.credentials || null });
        const at = (o.method === 'PUT') ? window.putAnswer : window.remote;
        if (window.gate) await window.gate;
        // A save that never answers (putHang): only the caller's own signal ends it, as a real fetch's would.
        if (o.method === 'PUT' && window.putHang) await new Promise((ok, no) => { if (o.signal) o.signal.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))); });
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
// signed: false (a visitor), true (Maya, id 7) or a person { id, token, name }; tab: the tab the opener asks for.
const OPEN = (signed, tab) => {
    const who = signed === true ? { id: 7, token: 'tok', name: 'maya' } : signed || null;
    return `OpenVibeSearch.open({ service: 'chat', scope: { label: 'Chat', page: '/search' }, links: [{ label: 'Rooms', href: '/rooms' }], frame: {}, from: document.body,${tab ? ` tab: '${tab}',` : ''}
    token: ${who ? `'${who.token}'` : 'null'}, user: ${who ? `{ id: ${who.id}, username: '${who.name}', display_name: '${who.name}' }` : 'null'}, dock: null })`;
};
const PUTS = "window.calls.filter((c) => c.method === 'PUT')";
const FEED = "document.querySelector('.ovs-starttabs [data-tab=feed]').click(); true";
const HERE = "document.querySelector('.ovs-starttabs [data-tab=here]').click(); true";
const BADGE = "(document.querySelector('.ovs.is-open .ovs-starttabs [data-tab=feed] .ovs-tabnew') || {}).textContent || ''";
// The Feed's mark: the later of this browser's looks and the account's own time (kept apart, for that account only).
const SEEN = "Math.max(Number(localStorage.getItem('ovs-feed-seen')) || 0, Number((JSON.parse(localStorage.getItem('ovs-feed-seen-account') || 'null') || {}).at) || 0)";
// A turn of the page's own loop, so what a resolved read set off has run (not a sleep: no time passes).
const TURN = 'new Promise((ok) => setTimeout(ok, 0))';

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
            // Seen on another device five seconds ago, ten minutes after the change; this browser last looked long before it.
            const page = await fresh(width, `localStorage.setItem('ovs-feed-seen', '1'); window.changeAge = 600000; window.remote = new Date(Date.now() - 5000).toISOString(); true`);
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
            await page.evaluate(`window.putAnswer = new Date(Date.now() + 60000).toISOString(); ${FEED}`);
            await eventually(async () => assert.deepEqual(await page.evaluate("window.calls.filter((c) => c.method === 'PUT').map((c) => [c.url, c.auth, c.credentials])"), [['https://openvibe.network/api/v1/me/feed-seen', 'Bearer tok', 'omit']], 'one save, the person\'s token, no cookie'));
            const answer = await page.evaluate('Date.parse(window.putAnswer)');
            await eventually(async () => assert.equal(await page.evaluate(SEEN), answer, 'the account\'s seen time is kept'));
            assert.equal(await page.evaluate(BADGE), '', 'and the Feed count is gone');
            // Back and forth at once: no second save inside five seconds (the fetch starts in the click itself, so no wait).
            await page.evaluate(`window.hold = true; ${HERE}; ${FEED}`);
            assert.equal(await page.evaluate(`${PUTS}.length`), 1, 'looks close together are not saved at once');
            // Four seconds after the first save, two more looks: one save when the five seconds end, the latest look's.
            await page.evaluate(`window.skew = 4000; ${HERE}; ${FEED}; ${HERE}; ${FEED}`);
            assert.equal(await page.evaluate(`${PUTS}.length`), 1, 'still one save inside the five seconds');
            assert.ok(await page.evaluate('window.held.length') >= 1, 'a save waits for the end of the five seconds');
            await page.evaluate('window.skew = 5100; window.hold = false; window.release()');
            assert.equal(await page.evaluate(`${PUTS}.length`), 2, 'the look four seconds after the last save is saved when the five seconds end, once for all of them');
            assert.deepEqual(await page.evaluate(`${PUTS}.map((c) => c.auth)`), ['Bearer tok', 'Bearer tok']);
            // The account's time was a minute ahead of this clock: a later look here never takes the mark back.
            assert.equal(await page.evaluate(SEEN), answer, 'the mark stays at the account\'s later time after more looks here');
            await page.evaluate("window.putAnswer = new Date(Date.now() - 3000).toISOString(); window.skew = 11000; " + HERE + '; ' + FEED);
            await eventually(async () => assert.equal(await page.evaluate(`${PUTS}.length`), 3));
            assert.equal(await page.evaluate(SEEN), answer, 'an older answer from the account never moves the mark back either');
            await page.close();
        }

        // Replies and timing belong to the account that asked: a person who signs in meanwhile never takes the other's.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = new Date(Date.now() - 2000).toISOString(); window.gate = new Promise((r) => { window.open7 = r; }); true`);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate('window.calls.length'), 1, 'Maya\'s read is out'));
            await page.evaluate('OpenVibeSearch.close(); window.gate = null; window.remote = null; true');
            await page.evaluate(OPEN({ id: 8, token: 'tok8', name: 'sam' }));
            await eventually(async () => assert.equal(await page.evaluate("window.calls.filter((c) => c.auth === 'Bearer tok8').length"), 1, 'Sam\'s own read'));
            // Sam's own answer has no time; Maya's arrives late with a later one.
            await page.evaluate('window.open7(); true');
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'Sam still sees the change as new'));
            assert.equal(await page.evaluate(SEEN), 1, 'Maya\'s late answer is not kept while Sam is signed in');
            // Maya looks and saves; Sam signs in at once and looks: his look is saved with his token, not lost to her timing.
            await page.evaluate('OpenVibeSearch.close(); true');
            await page.evaluate(OPEN(true));
            await page.evaluate(FEED);
            await page.evaluate('OpenVibeSearch.close(); true');
            await page.evaluate(OPEN({ id: 8, token: 'tok8', name: 'sam' }));
            await page.evaluate(FEED);
            assert.deepEqual(await page.evaluate(`${PUTS}.map((c) => c.auth)`), ['Bearer tok', 'Bearer tok8'], 'each person\'s look is saved with their own token');
            await page.close();
        }

        // The account's time is the account's alone: once Maya has gone, a visitor or Sam on this browser counts from this
        // browser's own looks, never from when Maya looked on another device (Network keeps it visibility: subject).
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.changeAge = 600000; window.remote = new Date(Date.now() - 2000).toISOString(); true`);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '', 'Maya\'s own later time clears her count'));
            await page.evaluate('OpenVibeSearch.close(); true');
            await page.goto(base, { maxMs: 6000 });
            await page.evaluate('window.remote = null; true');
            await page.evaluate(OPEN(false));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'after Maya signed out, a visitor still sees the change as new'));
            await page.evaluate('OpenVibeSearch.close(); true');
            await page.evaluate(OPEN({ id: 8, token: 'tok8', name: 'sam' }));
            await eventually(async () => assert.equal(await page.evaluate("window.calls.filter((c) => c.auth === 'Bearer tok8').length"), 1, 'Sam\'s own read'));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'and so does Sam, who never looked'));
            await page.evaluate('OpenVibeSearch.close(); true');
            await page.evaluate("window.changeAge = 600000; window.remote = new Date(Date.now() - 2000).toISOString(); true");
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '', 'Maya back: her time counts again'));
            await page.close();
        }

        // A save that never answers is given up after a while, so the person's later looks are still saved.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString(); true`);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate('window.calls.length'), 1));
            await page.evaluate(`window.putHang = true; window.hold = true; ${FEED}`);
            assert.equal(await page.evaluate(`${PUTS}.length`), 1, 'the first save is out and does not answer');
            await page.evaluate('window.putHang = false; window.skew = 30000; window.hold = false; window.release(); true');
            await page.evaluate(`${HERE}; ${FEED}`);
            await eventually(async () => assert.equal(await page.evaluate(`${PUTS}.length`), 2, 'a later look is saved although the first save never answered'));
            await page.close();
        }

        // The second way to the Feed: the menu opened on it. The look counts once the changes are there, here and on the account.
        {
            const page = await fresh(1280, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString(); true`);
            await page.evaluate(OPEN(true, 'feed'));
            await eventually(async () => assert.equal(await page.evaluate(`${PUTS}.length`), 1, 'opened on the Feed, the look is saved on the account'));
            await eventually(async () => assert.ok(await page.evaluate(SEEN) > 1, 'and kept in this browser'));
            await page.close();
        }

        // The changes never arrived: nothing was seen, so nothing is marked, by the tab or by opening on the Feed.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString(); window.changesFail = true; true`);
            await page.evaluate(OPEN(true, 'feed'));
            await eventually(async () => assert.equal(await page.evaluate("window.calls.filter((c) => c.method === 'GET').length"), 1));
            await page.evaluate(`${HERE}; ${FEED}`);
            await eventually(async () => assert.equal(await page.evaluate("document.querySelector('.ovs.is-open .ovs-starttabs [data-tab=feed][aria-selected=true]') ? 'feed' : ''"), 'feed'));
            assert.equal(await page.evaluate(SEEN), 1, 'a Feed that could not load marks nothing here');
            assert.equal(await page.evaluate(`${PUTS}.length`), 0, 'nor on the account');
            await page.close();
        }

        // Network stamps a saved look with its own clock, ahead of the changelog that device was shown (kept 60 s there): a
        // change deployed a minute before a look on another device may never have been in front of the person, so it still
        // counts here; one deployed ten minutes before is seen.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.changeAge = 60000; window.remote = new Date(Date.now() - 5000).toISOString(); true`);
            const remoteMs = await page.evaluate('Date.parse(window.remote)');
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate(SEEN), remoteMs, 'the account\'s time is kept'));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'a change from just before a look elsewhere still counts here'));
            await page.close();
        }

        // A kept copy of the changes (the session's, four minutes old) is never what a look marks: pressing Feed reads the
        // changelog again, past every cache, and the mark is the newest change in that read, not the clock.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString();
                sessionStorage.setItem('ov_changes', JSON.stringify({ at: Date.now() - 240000, data: [{ service: 'live', subject: 'An older change', deployed_at: new Date(Date.now() - 600000).toISOString() }] }));
                window.changeAt = new Date(Date.now() - 60000).toISOString(); true`);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate("window.calls.filter((c) => c.method === 'GET').length"), 1));
            assert.equal(await page.evaluate('window.changelogCalls.length'), 0, 'the menu opened on its kept copy');
            await page.evaluate(FEED);
            await eventually(async () => assert.equal(await page.evaluate(`${PUTS}.length`), 1, 'the look is saved once the Feed is drawn from a new read'));
            assert.deepEqual(await page.evaluate('window.changelogCalls'), [{ cache: 'no-store' }], 'the look read the changelog again, past the browser cache');
            assert.equal(await page.evaluate("Number(localStorage.getItem('ovs-feed-seen'))"), await page.evaluate('Date.parse(window.changeAt)'), 'this browser\'s mark is the newest change shown, not the clock');
            await page.close();
        }
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString();
                sessionStorage.setItem('ov_changes', JSON.stringify({ at: Date.now() - 240000, data: [{ service: 'live', subject: 'An older change', deployed_at: new Date(Date.now() - 600000).toISOString() }] }));
                window.changesFail = true; true`);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate("window.calls.filter((c) => c.method === 'GET').length"), 1));
            await page.evaluate(FEED);
            await eventually(async () => assert.equal(await page.evaluate('window.changelogCalls.length'), 1, 'the look asks for the changes again'));
            await page.evaluate(TURN);
            assert.equal(await page.evaluate(SEEN), 1, 'a kept copy whose new read failed marks nothing here');
            assert.equal(await page.evaluate(`${PUTS}.length`), 0, 'nor on the account');
            await page.close();
        }

        // The read made when the menu opened grows old while the menu stays open: a press on Feed a minute later reads again,
        // and when that read fails, nothing is marked.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString(); true`);
            await page.evaluate(OPEN(true));
            await eventually(async () => assert.equal(await page.evaluate('window.changelogCalls.length'), 1));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1'));
            await page.evaluate(`window.skew = 60000; window.changesFail = true; ${FEED}`);
            await eventually(async () => assert.equal(await page.evaluate('window.changelogCalls.length'), 2, 'the press reads the changes again'));
            await page.evaluate(TURN);
            assert.equal(await page.evaluate(SEEN), 1, 'a minute-old read marks nothing when the new one fails');
            assert.equal(await page.evaluate(`${PUTS}.length`), 0, 'nor on the account');
            await page.close();
        }

        // Opened on the Feed with something typed: the list in front of the person is the search, not the Feed.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString(); true`);
            await page.evaluate(OPEN(true, 'feed').replace('from: document.body,', "from: document.body, q: 'cats',"));
            await eventually(async () => assert.equal(await page.evaluate('window.changelogCalls.length'), 1));
            await page.evaluate(TURN);
            assert.equal(await page.evaluate(SEEN), 1, 'a query over the Feed marks nothing here');
            assert.equal(await page.evaluate(`${PUTS}.length`), 0, 'nor on the account');
            await page.close();
        }

        // Opened on the Feed, then a search's results put over it before the changes arrived: nothing is marked.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString(); window.changesGate = new Promise((r) => { window.openChanges = r; }); true`);
            await page.evaluate(OPEN(true, 'feed'));
            await eventually(async () => assert.equal(await page.evaluate('window.changelogCalls.length'), 1));
            await page.evaluate("const i = document.querySelector('.ovs.is-open input'); i.value = 'cats'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); true");
            await eventually(async () => assert.equal(await page.evaluate("document.querySelector('.ovs').classList.contains('ovs-results-on')"), true, 'the results are showing'));
            await page.evaluate('window.changesGate = null; window.openChanges(); true');
            await page.evaluate(TURN);
            assert.equal(await page.evaluate(SEEN), 1, 'results over the Feed mark nothing here');
            assert.equal(await page.evaluate(`${PUTS}.length`), 0, 'nor on the account');
            await page.close();
        }

        // Opened on the Feed with a door (Chats) over it: the Feed is not in front of the person.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = null; window.putAnswer = new Date().toISOString();
                window.OpenVibeDock = { mountInto: () => ({ show() {}, destroy() {} }), filterChats() {} }; true`);
            await page.evaluate(OPEN(true, 'feed').replace('dock: null', 'dock: () => {}, door: \'chats\''));
            await eventually(async () => assert.equal(await page.evaluate("document.querySelector('.ovs').classList.contains('ovs-in-door')"), true, 'the door is showing'));
            await eventually(async () => assert.equal(await page.evaluate('window.changelogCalls.length'), 1));
            await page.evaluate(TURN);
            assert.equal(await page.evaluate(SEEN), 1, 'a door over the Feed marks nothing here');
            assert.equal(await page.evaluate(`${PUTS}.length`), 0, 'nor on the account');
            await page.close();
        }

        // A visitor: the count is this browser's alone and nothing goes to the account API.
        {
            const page = await fresh(390, `localStorage.setItem('ovs-feed-seen', '1'); window.remote = new Date().toISOString(); true`);
            await page.evaluate(OPEN(false));
            await eventually(async () => assert.equal(await page.evaluate(BADGE), '1', 'a visitor keeps this browser\'s count'));
            await page.evaluate("document.querySelector('.ovs-starttabs [data-tab=feed]').click(); true");
            await eventually(async () => assert.equal(await page.evaluate(BADGE), ''));
            assert.deepEqual(await page.evaluate('window.calls'), [], 'signed out, the menu never reads or writes the account\'s seen time');
            await page.close();
        }
        console.log('menu-feed-seen-chrome: the account\'s later Feed seen time clears the count at 390/1280; an older one never does; looks are saved once per five seconds, the latest never lost; the mark never moves back; replies stay with their account; the account\'s time never counts for a visitor or another person after; a save that never answers is given up; opening on the Feed counts, a Feed that failed does not; a look reads the changes again past a kept copy or an old read and marks the newest change shown, a query, results or a door over the Feed mark nothing; the account\'s time leaves the last three minutes counted; visitors stay local');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
