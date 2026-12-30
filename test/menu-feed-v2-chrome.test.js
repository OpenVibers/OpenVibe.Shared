'use strict';
const serveCss = require('./helpers/serve-css');
// Feed v2 in the menu (owner, 11-09: "a real feed… you scroll through easy content… a filter system… clean"), in a real
// headless Chrome against a stand-in for Community's /api/v1/feed: chips on top, cards by kind, a chip refetches with its
// kind, the next page loads as the end comes near, the end says so, the Feed tab drops its old sections when the feed
// answers, and what people wrote is text. (Without the API the wall stands: menu-home-screen-chrome.test.js.)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-feed-v2-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const SITES = ['live', 'chat', 'community', 'video', 'pics', 'download', 'design', 'games', 'space', 'codes', 'news', 'tools', 'bot', 'fun']
    .map((id, i) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), url: `https://openvibe.${id}/`, icon: id, group: i < 10 ? 'play' : 'more' }))
    .concat([{ id: 'ai', name: 'AI', url: 'https://openvibe.exchange/', icon: 'ai', group: 'build' }, { id: 'run', name: 'Run', url: 'https://openvibe.run/', icon: 'run', group: 'build' }]);
const FRAME = { nav: SITES, groups: [{ id: 'play', name: 'Play' }, { id: 'more', name: 'More' }, { id: 'build', name: 'Build' }], soon: [], footer: {} };
const CATALOG = { families: [], tools: Array.from({ length: 30 }, (_, i) => ({ name: `Tool ${i + 1}`, icon: ['pdf', 'image', 'qr', 'audio'][i % 4], url: `https://openvibe.tools/t${i + 1}`, tagline: 'a tool' })) };
const PULSE = { items: [
    { title: 'ada went live: Coding at night', url: 'https://openvibe.live/ada', occurred_at: new Date(Date.now() - 60e3).toISOString(), ref: { service: 'live' } },
    { title: 'bo went live: Morning stream', url: 'https://openvibe.live/bo', occurred_at: new Date(Date.now() - 120e3).toISOString(), ref: { service: 'live' } },
    { title: 'A new clip: the jump', url: 'https://openvibe.video/c/1', occurred_at: new Date(Date.now() - 3600e3).toISOString(), ref: { service: 'video' } },
    { title: '<img src=x onerror="window.pwned=1"> a post', url: 'https://openvibe.community/p/1', occurred_at: new Date(Date.now() - 7200e3).toISOString(), ref: { service: 'community' } },
], next_cursor: 'c2' };
const TODAY = { people: { today: 1204, series: [800, 900, 1000, 1204] }, streams: { today: 37, series: [20, 30, 37] }, posts: { today: 210 }, videos: { today: 12 } };

const page = (signed) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Home</title><link rel="icon" href="data:,">
<script>
  window.__calls = [];
  window.__beacons = [];
  navigator.sendBeacon = (u, b) => { b.text().then((t) => window.__beacons.push({ u: String(u), t })); return true; };
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u); window.__calls.push({ u: s, m: (o && o.method) || 'GET', body: o && o.body, auth: o && o.headers && (o.headers.Authorization || o.headers.authorization) || '' });
    if (s.startsWith('https://openvibe.network/api/frame?')) return J(${JSON.stringify(FRAME)});
    if (s.startsWith('https://openvibe.network/api/catalog.json')) return J(${JSON.stringify(CATALOG)});
    if (s.startsWith('https://openvibe.network/api/v1/frame/today')) return J(${JSON.stringify(TODAY)});
    if (s.startsWith('https://openvibe.network/api/v1/changelog')) return J({ entries: [
      { service: 'live', subject: 'Go live from a phone: the Dock no longer covers the button (#711)', deployed_at: new Date(Date.now() - 3600e3).toISOString(), major: true },
      { service: 'live', subject: 'openvibe-shared v4.158.0 (was v4.157.0) (#712)', deployed_at: new Date(Date.now() - 600e3).toISOString() },
      { service: 'video', subject: 'Clips play from where you left off.', deployed_at: new Date(Date.now() - 7200e3).toISOString() } ] });
    if (s.startsWith('https://openvibe.network/api/history')) return J({ items: [{ title: 'A stream', url: 'https://openvibe.live/ada', service: 'live', updated_at: new Date().toISOString() }, { title: 'A pic', url: 'https://openvibe.pics/1', service: 'pics', updated_at: new Date(Date.now() - 1000).toISOString() }], services: [{ service: 'live', count: 5 }, { service: 'pics', count: 2 }] });
    if (s.startsWith('https://openvibe.network/api/v1/me/home-screen')) return (o && o.method === 'PUT') ? J({ ok: true }) : J({}, false, 404);
    if (s.startsWith('https://openvibe.network/api/frame/feed')) { window.__feedCalls = (window.__feedCalls || []).concat([s]); const u = new URL(s); const kind = u.searchParams.get('kind') || ''; const page = u.searchParams.get('cursor') ? 2 : 1;
      const mk = (i, k) => ({ id: 'f:video:' + k + ':' + i + '-' + page, kind: k, live_now: k === 'live', url: 'https://openvibe.video/c/' + i, title: (k === 'post' ? '<b>bold</b> ' : '') + k + ' ' + i + ' page ' + page, text: 'words', at: new Date(Date.now() - i * 60000).toISOString(), site: k === 'pic' ? 'pics' : 'video', site_name: 'Video', actor: { name: 'ada' }, media: k === 'post' || k === 'update' ? {} : { thumb: 'https://openvibe.media/t/x.webp', ratio: 1.7778, length: '0:30' }, counts: { views: 1200, likes: 3 } });
      if (kind === 'event') { const at = (h) => new Date(Date.now() - h * 3600e3).toISOString(); const y = new Date(Date.now() - 86400e3); y.setHours(12, 0, 0, 0);
        return J({ items: [
          { id: 'r', kind: 'report', url: 'https://openvibe.report/network', title: 'Peak today: 1,204 people online at 9 PM', text: 'Online peak across the network', at: at(0.03), site: 'report', site_name: 'Report', actor: null, subject: null, media: null, counts: { people: 1204 }, trend: { direction: 'up', pct: 12, previous: 1075 }, label: 'System' },
          { id: 'j', kind: 'work', url: 'https://openvibe.work/jobs', title: '14 new jobs this hour', text: 'Remote: GIS engineer, and more', at: at(0.04), site: 'work', site_name: 'Work', actor: null, subject: null, media: null, counts: { people: 14 }, group: { count: 14, items: [{ id: 'j1', url: 'https://openvibe.work/j/1', title: 'GIS engineer', media: null }, { id: 'j2', url: 'https://openvibe.work/j/2', title: 'Product manager', media: { thumb: 'https://openvibe.media/t/j2.jpg' } }, { id: 'j3', url: 'https://openvibe.work/j/3', title: 'Infra lead', media: null }, { id: 'j4', url: 'https://openvibe.work/j/4', title: 'Designer', media: null }] } },
          { id: 'v', kind: 'poll', url: 'https://openvibe.community/forum/status/poll', title: 'Which feed kind do you open first?', text: 'A poll', at: at(0.05), site: 'community', site_name: 'Community', actor: { name: 'Alex', avatar: null }, subject: 'usr_01JQ8Z6K6M0V8Y2Q3R4S5T6V7W', media: null, counts: { people: 41 } },
          { id: 'rd', kind: 'rundown', url: 'https://openvibe.live/rundown/e/3005', title: 'Rundown: The Case Against Smooth Apologies', text: 'What the episode was about.', at: at(0.06), site: 'live', site_name: 'Live', actor: { name: 'Maticus', avatar: null }, subject: 'usr_01JQ8Z6K6M0V8Y2Q3R4S5T6V7W', media: null, counts: {} },
          { id: 'm', kind: 'member', url: 'https://openvibe.network/stats', title: '3 people joined today', text: '520 people on OpenVibe so far', at: at(0.01), site: 'network', site_name: 'Network', actor: null, media: null, counts: {} },
          { id: 'c', kind: 'chat', url: 'https://openvibe.chat/rooms/general', title: '#general: 15 messages this hour', text: '', at: at(0.02), site: 'chat', site_name: 'Chat', actor: null, media: null, counts: {} },
          { id: 'q', kind: 'quest', url: 'https://openvibe.quest/', title: 'Finished a quest: First Post', text: '', at: y.toISOString(), site: 'quest', site_name: 'Quest', actor: { name: 'Josh', avatar: null }, media: null, counts: {} },
          { id: 'e', kind: 'event', url: 'https://openvibe.today/e/1', title: 'Event: Launch party', text: 'Starts 2026-11-12 18:00 UTC · Bring snacks', starts_at: '2026-11-12T18:00:00.000Z', at: y.toISOString(), site: 'today', site_name: 'Today', actor: null, media: null, counts: {} },
          { id: 'w', kind: 'wiki', url: 'https://openvibe.wiki/openvibe/japanese-old-guy', title: 'Wiki: openvibe / japanese-old-guy', text: '', at: y.toISOString(), site: 'wiki', site_name: 'Wiki', actor: { name: '2fat', avatar: '' }, media: null, counts: {} },
        ], next_cursor: null }); }
      const kinds = kind ? [kind] : ['live', 'clip', 'pic', 'post', 'update'];
      const pageOut = J({ items: Array.from({ length: 12 }, (_, i) => mk(i, kinds[i % kinds.length])), next_cursor: page === 1 ? 'c2' : null });
      return page === 1 && window.__slowFirst ? new Promise((r) => setTimeout(() => r(pageOut), window.__slowFirst)) : pageOut; }
    if (s === 'https://openvibe.network/api/frame/comments/resolve') { window.__resolved = JSON.parse(o.body).ref; return J({ created: false, thread: { id: 'cth_AbCdEfGhIjKlMnOpQrStUv', access_id: 'cth_AbCdEfGhIjKlMnOpQrStUv', comment_count: 2, visibility: 'public' } }); }   // Network's own shape
    if (s.startsWith('https://openvibe.network/api/frame/comments/threads/cth_AbCdEfGhIjKlMnOpQrStUv')) return J({ thread: { id: 'cth_AbCdEfGhIjKlMnOpQrStUv', comment_count: 2, forum_url: '/forum/pastes/item-7' },
      comments: [{ id: 1, display_name: 'Ada', message: '<img src=x onerror="window.pwned=1"> so good', created_at: new Date(Date.now() - 60e3).toISOString(), upvotes: 3, my_vote: 0, replies: [{ id: 2, display_name: 'Bo', message: 'agreed', created_at: new Date().toISOString(), upvotes: 0 }] }], next_cursor: null });
    if (s.startsWith('https://openvibe.network/api/frame/wall')) return J(Object.assign({}, ${JSON.stringify(PULSE)}, s.includes('after=c2') ? { items: [{ title: 'An older post', url: 'https://openvibe.community/p/0', occurred_at: new Date(Date.now() - 86400e3).toISOString(), ref: { service: 'community' } }], next_cursor: null } : {}, ${signed ? "{ viewer: { can_post: true } }" : '{}'}));
    if (s.startsWith('https://openvibe.actor/api/v1/me/actor')) return J({ id: 'act_1', name: 'Juniper', enabled: true, status: 'working', now: { current_step: 'Reading job posts' }, asks: [] });
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} OpenVibeNavbar.init({ service: 'site', user: ${signed ? "{ id: 'u1', username: 'ada', display_name: 'Ada' }" : 'null'}, token: ${signed ? "'tok-1'" : 'null'}, links: [{ label: 'Rooms', href: '/rooms' }], countViews: false, notifications: false }); });</script>
</body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.has('signed')));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844, block: ['*openvibe.tools*', '*jsdelivr*', '*openvibe.media*'] });
        await p.goto(`${base}/`, { maxMs: 6000 });
        assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
        await p.evaluate(`document.getElementById('openvibe-burger').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open [data-tab="feed"]')`), 'the menu opened');
        // What happened to the menu, for a failure's message: on macOS CI the menu has been found closed after Escape
        // closed only the comment sheet, and the next page never came (11-14 … 11-16). Every event that can close it
        // (popstate, focus, resize, page hide) and the moment it lost is-open, with times.
        await p.evaluate(`(() => { const t0 = performance.now(); window.__menuEv = []; const at = () => Math.round(performance.now() - t0);
            ['popstate', 'blur', 'focus', 'resize', 'pagehide', 'visibilitychange', 'hashchange'].forEach((n) => window.addEventListener(n, () => window.__menuEv.push(n + '@' + at()), true));
            document.addEventListener('keydown', (e) => window.__menuEv.push('key:' + e.key + (e.defaultPrevented ? ':prevented' : '') + '@' + at()));
            const o = document.querySelector('.ovs');
            new MutationObserver(() => window.__menuEv.push((o.classList.contains('is-open') ? 'open' : 'closed') + '@' + at() + (history.state ? ':' + JSON.stringify(history.state) : ''))).observe(o, { attributes: true, attributeFilter: ['class'] });
            return true; })()`);
        const menuEvents = async () => p.evaluate(`JSON.stringify({ ev: (window.__menuEv || []).slice(-24), open: !!document.querySelector('.ovs.is-open'), url: location.pathname + location.hash, len: history.length })`);
        await p.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
        assert.ok(await until(p, `document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length >= 12`), 'the feed painted');
        // 4.250.0: the cards a person saw count as views: after a second half on screen, one beacon to the Network.
        assert.ok(await until(p, `window.__beacons.some((b) => b.u === 'https://openvibe.network/api/v1/feed/views')`, 9000), 'the seen cards go to the Network as views');
        const beacon = await p.evaluate(`JSON.parse(window.__beacons.find((b) => b.u.endsWith('/api/v1/feed/views')).t)`);
        assert.ok(beacon.ids.length >= 1 && beacon.ids.length <= 20 && beacon.ids.every((id) => /^f:video:/.test(id)) && new Set(beacon.ids).size === beacon.ids.length, `card ids, each once (${beacon.ids})`);
        assert.ok(/^[A-Za-z0-9_-]{8,64}$/.test(beacon.session), 'with the page session');
        // 4.259.0 (the owner, 11-15: "why is there no view count on everything on the feed?"): every card that has a known
        // view count shows it (a live card shows who watched), and a card the person saw says one more in place. A card
        // with no known count shows none (checked on the Rundown below); a known zero waits for the first look (see
        // feed-recording-metrics-chrome.test.js).
        const views = await p.evaluate(`(() => { const cards = [...document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post')];
            const counted = [...document.querySelectorAll('.ovfd-views[data-bumped]')];
            return { cards: cards.length, bare: cards.filter((c) => !c.querySelector('.ovfd-views, [aria-label$="watched"]')).map((c) => c.className), bumped: counted.length,
                bumpOk: counted.every((v) => v.getAttribute('aria-label') === Number(v.dataset.n).toLocaleString('en-US') + ' views') }; })()`);
        assert.deepStrictEqual(views.bare, [], `every card with a known count shows its views (${views.cards} cards, all counted 1,200 here)`);
        // 12-12 (the owner's phone: "use full width", "move views x comment share here"): a post's views, replies and share
        // are one row under the card, its full width, and the views are said once.
        const rows = await p.evaluate(`[...document.querySelectorAll('.ovfd-list > .ovfd-post')].slice(0, 6).map((post) => {
            const card = post.firstElementChild.getBoundingClientRect(); const acts = post.querySelector(':scope > .ovfd-acts');
            const r = acts && acts.getBoundingClientRect(); const box = post.getBoundingClientRect();
            return { views: post.querySelectorAll('.ovfd-views').length, under: !!r && r.top >= card.bottom - 1, wide: !!r && r.width >= box.width * 0.85,
                cells: acts ? acts.querySelectorAll('.ovfd-act-b').length : 0 }; })`);
        assert.ok(rows.length >= 3, `posts to check (${rows.length})`);
        rows.forEach((r, i) => {
            assert.strictEqual(r.views, 1, `post ${i}: its views once`);
            assert.ok(r.under && r.wide, `post ${i}: the row is under the card, its full width (${JSON.stringify(r)})`);
            assert.ok(r.cells >= 3, `post ${i}: views, reply and share`);
        });
        assert.ok(views.bumped >= 1 && views.bumpOk, `a seen card says one more view (${views.bumped})`);
        // 4.250.0 (§AA.21): Comment opens the thread in a sheet over the menu, never a new page; what people wrote is text.
        await p.evaluate("document.querySelector('.ovfd-post .ovfd-acts a.ovfd-act-b').click(), true");
        assert.ok(await until(p, "document.querySelectorAll('.ovfd-sheet .ovfd-cm').length === 2"), 'the comments and their reply, in a sheet');
        const sheet = await p.evaluate(`({ url: location.pathname, ref: window.__resolved, text: document.querySelector('.ovfd-sheet .ovfd-cm-t').textContent, pwned: !!window.pwned,
            forum: document.querySelector('.ovfd-sheet-h a').href, reply: document.querySelector('.ovfd-sheet textarea').disabled, wide: document.documentElement.scrollWidth })`);
        assert.strictEqual(sheet.url, '/', 'no new page');
        assert.ok(sheet.ref && sheet.ref.service === 'video' && /^post|clip|pic|live|update$/.test(sheet.ref.type), `the card's own ref (${JSON.stringify(sheet.ref)})`);
        assert.ok(/^<img/.test(sheet.text) && !sheet.pwned, 'what people wrote is text');
        assert.strictEqual(sheet.forum, 'https://openvibe.community/forum/pastes/item-7', 'and the forum post is one press away');
        assert.strictEqual(sheet.reply, true, 'signed out: the box says sign in');
        assert.ok(sheet.wide <= 390, 'nothing off the screen');
        assert.ok(await until(p, "getComputedStyle(document.querySelector('.ovfd-sheet')).transform === 'none'"), 'the comments sheet settles in place');
        // 12-29: the sheet hangs on <body>, outside the feed, and its icons were black shapes on every site (close, open, send).
        const icons = await p.evaluate(`[...document.querySelectorAll('.ovfd-sheet-wrap svg.ovfd-gl')].filter((s) => s.getBoundingClientRect().width).map((s) => { const cs = getComputedStyle(s), b = s.closest('button, a').getBoundingClientRect(), r = s.getBoundingClientRect();
            return { of: s.closest('button, a').getAttribute('aria-label') || s.closest('button, a').className, fill: cs.fill, lines: cs.stroke !== 'none' && cs.stroke === cs.color && parseFloat(cs.strokeWidth) >= 2, w: Math.round(r.width), box: Math.round(b.width) }; })`);
        assert.ok(icons.length >= 3, `the sheet has its icons: ${JSON.stringify(icons)}`);
        icons.forEach((x) => assert.ok(x.fill === 'none' && x.lines && x.w >= 12 && x.w <= 24, `drawn in lines of the button's own colour: ${JSON.stringify(x)}`));
        assert.ok(icons.filter((x) => /close/i.test(x.of)).every((x) => x.box >= 44), `Close keeps its 44 px beside a long title: ${JSON.stringify(icons)}`);
        const docked = await p.evaluate(`(() => { const r = document.querySelector('.ovfd-sheet').getBoundingClientRect(); const w = document.querySelector('.ovfd-sheet-wrap'); const wr = w.getBoundingClientRect(); const cs = getComputedStyle(w);
            return { bottom: Math.round(r.bottom), vh: innerHeight, left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth, topLayer: w.matches(':popover-open'),
                wrap: { top: Math.round(wr.top), bottom: Math.round(wr.bottom), h: Math.round(wr.height), pos: cs.position, display: cs.display, align: cs.alignItems, inset: cs.inset, margin: cs.margin, width: cs.width, height: cs.height, overflow: cs.overflow },
                sheet: { top: Math.round(r.top), h: Math.round(r.height), pos: getComputedStyle(document.querySelector('.ovfd-sheet')).position, transform: getComputedStyle(document.querySelector('.ovfd-sheet')).transform } }; })()`);
        assert.ok(Math.abs(docked.bottom - docked.vh) <= 1, `the comments sheet docks at the bottom on a phone (${JSON.stringify(docked)})`);
        assert.ok(docked.left >= 0 && docked.right <= docked.vw, `the comments sheet stays on screen (${JSON.stringify(docked)})`);
        assert.strictEqual(docked.topLayer, true, 'the comments wrapper is in the top layer');
        await p.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })), true");
        assert.ok(await until(p, "!document.querySelector('.ovfd-sheet-wrap')"), 'Escape closes it');
        assert.ok(await p.evaluate("!!document.querySelector('.ovs.is-open')"), `and the menu stays (${await menuEvents()})`);
        await p.evaluate("document.querySelector('.ovfd-post .ovfd-acts a.ovfd-act-b').click(), true");
        assert.ok(await until(p, "document.querySelectorAll('.ovfd-sheet .ovfd-cm').length === 2"), 'comments reopen for the outside-click check');
        await wait(300);
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 4, y: 4, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 4, y: 4, button: 'left', clickCount: 1 });
        assert.ok(await until(p, "!document.querySelector('.ovfd-sheet-wrap')"), 'clicking the scrim closes the comments sheet');
        assert.ok(await p.evaluate("!!document.querySelector('.ovs.is-open')"), 'outside dismissal leaves the menu open');
        const first = await p.evaluate(`({ chips: [...document.querySelectorAll('.ovfd-chip')].map((b) => b.textContent), selected: (document.querySelector('.ovfd-chip[aria-selected=true]') || {}).textContent,
            kinds: [...new Set([...document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a')].map((a) => a.className))], live: !!document.querySelector('.ovfd-livechip'), media: document.querySelectorAll('.ovfd-media img').length,
            bolds: document.querySelectorAll('.ovfd-list b b').length, posts: [...document.querySelectorAll('.ovfd-k-post .ovfd-title')].map((b) => b.textContent)[0],
            sections: [...document.querySelectorAll('.ovs-group')].map((g) => g.textContent.trim()).filter(Boolean), scroll: document.documentElement.scrollWidth })`);
        assert.deepStrictEqual(first.chips, ['For you', 'Live', 'Videos', 'Clips', 'Pics', 'Posts', 'Rundown', 'Memes', 'Games', 'Chat', 'Events', 'Jobs', 'Deals', 'Stats', 'Wiki', 'Quests', 'Updates'], 'signed out: no Following chip');
        assert.strictEqual(first.selected, 'For you');
        assert.ok(first.kinds.some((c) => /\bovfd-k-live\b/.test(c)) && first.kinds.some((c) => /\bovfd-act\b/.test(c) && /\bovfd-k-update\b/.test(c)) && first.kinds.some((c) => /\bovfd-k-pic\b/.test(c)), `cards by kind (${first.kinds})`);
        assert.ok(first.live, 'a channel live now says LIVE (live_now)');
        assert.ok(first.media >= 6, 'media cards show their picture');
        assert.strictEqual(first.bolds, 0, 'what people wrote is text');
        assert.ok(/^<b>bold<\/b> post/.test(first.posts), 'the markup shows as words');
        assert.ok(!first.sections.some((t) => /New to you|Next from|What's new/.test(t)), `the Feed tab is the stream when the feed answers (${first.sections})`);
        assert.ok(first.scroll <= 390, 'no sideways scroll');
        // Scrolled to the end, and kept there while the next page comes (a slow macOS runner missed a single scroll's
        // intersection: #542 and #544 on 11-14), as a person keeps scrolling.
        // 4.266.0: the end is brought into view by whatever scrolls (the list or the page), as a person's scroll does.
        assert.ok(await until(p, `(() => { const l = document.querySelector('.ovs-list'); l.scrollTop = l.scrollHeight; const m = document.querySelector('.ovfd-more'); if (m) m.scrollIntoView({ block: 'end' });
            return document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length >= 24; })()`, 30000),
            `the next page loads as the end comes near (${await p.evaluate(`JSON.stringify({ cards: document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length, more: !!document.querySelector('.ovfd-more'), caught: !!document.querySelector('.ovfd-caught'), calls: (window.__feedCalls || []).slice(-4) })`)} ${await menuEvents()})`);   // 30 s: macOS CI missed 12 s on 11-16 (4.287.0)
        assert.ok(await until(p, `!!document.querySelector('.ovfd-caught')`), 'the end says so');
        await p.evaluate(`[...document.querySelectorAll('.ovfd-chip')].find((b) => b.textContent === 'Clips').click(), true`);
        assert.ok(await until(p, `(window.__feedCalls || []).some((u) => u.includes('kind=clip'))`), 'the chip asks for its kind');
        // Only clips, from their first page on. The list may already be asking for the next one (the end is near on a
        // short list: correct, and it raced an exact count of 12 on every runner).
        assert.ok(await until(p, `[...document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a')].every((a) => a.className === 'ovfd-card ovfd-k-clip') && document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length >= 12`), 'only clips, from the first page');
        assert.ok(await p.evaluate(`!/[?&]cursor=/.test((window.__feedCalls || []).find((u) => u.includes('kind=clip')) || '')`), 'the first clip page asks from the top');
        await p.evaluate(`[...document.querySelectorAll('.ovfd-chip')].find((b) => b.textContent === 'Events').click(), true`);
        assert.ok(await until(p, `document.querySelectorAll('.ovfd-act').length === 5`), 'every activity kind is one row');
        const acts = await p.evaluate(`({ titles: [...document.querySelectorAll('.ovfd-act-txt > b')].map((b) => b.textContent), days: [...document.querySelectorAll('.ovfd-day')].map((d) => d.textContent),
            plus: (document.querySelector('.ovfd-tile-num b') || {}).textContent, date: (document.querySelector('.ovfd-tile-date') || {}).textContent || '', eventMore: (document.querySelector('.ovfd-k-event .ovfd-act-more') || {}).textContent || '', badge: !!document.querySelector('.ovfd-badge svg'),
            selfImages: [...document.querySelectorAll('.ovfd-list img')].filter((i) => (!i.getAttribute('src') && !i.dataset.ovfdSrc) || i.src === location.href).length })`);
        assert.deepStrictEqual(acts.titles, ['3 people joined today', '#general is busy', 'First Post', 'Launch party', 'Japanese old guy'], `rows say what happened (${acts.titles})`);
        assert.deepStrictEqual(acts.days, ['Today', 'Yesterday'], 'a day line where the day changes');
        assert.strictEqual(acts.plus, '+3', 'people joined: the count on the tile');
        assert.ok(/^Nov1[12]$/.test(acts.date), `an event with a start: the date tile (${acts.date})`);
        // 4.341.0: an event with a description says its start in the reader's time and keeps the rest (no UTC line).
        assert.ok(/^Starts .+ · Bring snacks$/.test(acts.eventMore) && !/UTC|2026-11-12/.test(acts.eventMore), `an event's start in the reader's time, then its words (${acts.eventMore})`);
        assert.ok(acts.badge, 'a quest: the trophy on the face');
        assert.strictEqual(acts.selfImages, 0, 'no picture means no image (an empty address drew the page itself)');
        // 4.226.0, the one feed's new kinds (feed.item@1): a report is its number with its trend; a folded run lists its
        // first three; what counts.people means is said; the Rundown is about its actor (its subject is an id).
        const kinds = await p.evaluate(`(() => { const q = (s) => document.querySelector(s);
            return { stat: (q('.ovfd-k-report .ovfd-stat-n') || {}).textContent, trend: (q('.ovfd-k-report .ovfd-trend') || {}).textContent, was: (q('.ovfd-k-report .ovfd-stat-was') || {}).textContent,
                up: !!q('.ovfd-k-report .ovfd-trend.is-up'), group: [...document.querySelectorAll('.ovfd-k-work .ovfd-group-i')].map((r) => r.textContent), more: (q('.ovfd-k-work .ovfd-group-more') || {}).textContent,
                groupImgs: document.querySelectorAll('.ovfd-k-work .ovfd-group-i img').length, jobs: (q('.ovfd-k-work .ovfd-counts > span') || {}).textContent, voted: (q('.ovfd-k-poll .ovfd-counts > span') || {}).textContent,
                about: (q('.ovfd-k-rundown .ovfd-who small') || {}).textContent || '' }; })()`);
        assert.deepStrictEqual([kinds.stat, kinds.trend, kinds.was, kinds.up], ['1,204', '▲ 12%', 'was 1,075', true], 'a report: its number, which way it moved, and from what');
        // A card whose counts are unknown (the Rundown here sends counts {}) shows no views cell and no zero; its row stays.
        const unknown = await p.evaluate(`(() => { const post = document.querySelector('.ovfd-k-rundown').closest('.ovfd-post');
            return { metrics: post.querySelectorAll('.ovfd-views, .ovfd-act-metric').length, row: !!post.querySelector(':scope > .ovfd-acts') }; })()`);
        assert.deepStrictEqual(unknown, { metrics: 0, row: true }, 'an unknown count is omitted, never shown as 0');
        assert.deepStrictEqual(kinds.group, ['GIS engineer', 'Product manager', 'Infra lead'], 'a folded run: its first three');
        assert.deepStrictEqual([kinds.more, kinds.groupImgs], ['and 11 more', 1], 'and how many more; a picture where there is one');
        assert.strictEqual(kinds.jobs, '14 jobs', 'what the count means for jobs');
        assert.strictEqual(kinds.voted, '41 voted', 'and for a poll');
        assert.match(kinds.about, /about Maticus/, `the Rundown is about its actor (${kinds.about})`);
        if (process.env.OV_CAPTURE_FEED) { await p.evaluate(`document.querySelector('.ovfd-k-report').scrollIntoView({ block: 'start' }), true`); await new Promise((r) => setTimeout(r, 400)); const shot = await p.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(process.env.OV_CAPTURE_FEED, Buffer.from(shot.data, 'base64')); }
        // 4.266.0: a first page that leaves the end in view loads the next one with no scrolling at all (an observer
        // speaks only on a change; the end never moved, so the next page never came).
        {
            // Rich cards reserve their actual picture space and carry the excerpt. Give the tall-page fixture enough room for all twelve before testing pagination without scroll.
            const tall = await h.openPage(browser, await browser.newContext(), { width: 390, height: 6000, block: ['*openvibe.tools*', '*jsdelivr*', '*openvibe.media*'] });
            await tall.goto(`${base}/`, { maxMs: 6000 });
            assert.ok(await until(tall, `!!document.getElementById('openvibe-burger')`), 'the navbar is up (tall)');
            await tall.evaluate(`document.getElementById('openvibe-burger').click(), true`);
            assert.ok(await until(tall, `!!document.querySelector('.ovs.is-open [data-tab="feed"]')`), 'the menu opened (tall)');
            // The first page answers slowly: the observer's first word comes while it loads (and is ignored then).
            await tall.evaluate(`window.__slowFirst = 1200, document.querySelector('.ovs [data-tab="feed"]').click(), true`);
            assert.ok(await until(tall, `document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length >= 24`, 12000), `the end in view at once: the next page comes with no scroll (${await tall.evaluate(`JSON.stringify({cards:document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length, viewport:innerHeight, end:document.querySelector('.ovfd-more')?.getBoundingClientRect().top})`)})`);
        }
        {
            const wide = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800, block: ['*openvibe.tools*', '*jsdelivr*', '*openvibe.media*'] });
            await wide.goto(`${base}/`, { maxMs: 6000 });
            assert.ok(await until(wide, `!!document.getElementById('openvibe-burger')`), 'the navbar is up (wide)');
            await wide.evaluate(`document.getElementById('openvibe-burger').click(), true`);
            assert.ok(await until(wide, `!!document.querySelector('.ovs.is-open [data-tab="feed"]')`), 'the menu opened (wide)');
            await wide.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
            assert.ok(await until(wide, `document.querySelectorAll('.ovfd-list > a, .ovfd-list > .ovfd-post > a').length >= 12`), 'the feed painted (wide)');
            await wide.evaluate("document.querySelector('.ovfd-post .ovfd-acts a.ovfd-act-b').click(), true");
            assert.ok(await until(wide, "document.querySelectorAll('.ovfd-sheet .ovfd-cm').length === 2"), 'comments open on a wide screen');
            assert.ok(await until(wide, "getComputedStyle(document.querySelector('.ovfd-sheet')).transform === 'none'"), 'the comments sheet settles in place (wide)');
            const centred = await wide.evaluate(`(() => { const r = document.querySelector('.ovfd-sheet').getBoundingClientRect(); return { cy: (r.top + r.bottom) / 2, vh: innerHeight / 2, left: Math.round(r.left), right: Math.round(r.right), vw: innerWidth }; })()`);
            assert.ok(Math.abs(centred.cy - centred.vh) <= 2, `the comments sheet is centred on a wide screen (${JSON.stringify(centred)})`);
            assert.ok(centred.left >= 0 && centred.right <= centred.vw, 'the comments sheet fits the wide viewport');
        }
        console.log('menu-feed-v2-chrome: chips, cards by kind, text only, the next page, caught up, a chip by kind, the stream alone, activity rows and day lines ok');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
