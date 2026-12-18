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
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-search-tucked-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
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
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-tuck-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    // 4.411.0: a tucked box folds to no height under the doors (and leaves the tab order), rather than display: none.
    const barShown = `(() => { const b = document.querySelector('.ovs .ovs-bar'); return !!b && b.getClientRects().length > 0 && b.getBoundingClientRect().height > 1 && getComputedStyle(b).visibility !== 'hidden'; })()`;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844, block: ['*openvibe.tools*', '*jsdelivr*', '*openvibe.media*'] });
        await p.goto(`${base}/?signed`, { maxMs: 6000 });
        assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
        await p.evaluate(`document.getElementById('openvibe-burger').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open')`), 'the menu opened');
        assert.ok(await p.evaluate(barShown), 'the box shows on the site tab');
        // 12-11, the owner: the Feed has no box at the top, a search button among its suggestions instead.
        await p.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovfd-examples .ovfd-searchbtn')`), 'the Feed shows a search button');
        assert.ok(await until(p, `document.querySelector('.ovs').classList.contains('ovs-bar-tucked')`), 'and the box is tucked');
        assert.ok(await until(p, `!(${barShown})`), 'so it takes no room');
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovfd-examples').firstElementChild.className`), 'ovfd-searchbtn', 'first among the suggestions');
        await p.evaluate(`document.querySelector('.ovfd-searchbtn').click(), true`);
        assert.ok(await until(p, barShown), 'the button brings the box');
        assert.ok(await p.evaluate(`document.querySelector('.ovs .ovs-bar').classList.contains('is-revealed')`), 'with its animation');
        assert.ok(await p.evaluate(`document.activeElement === document.querySelector('.ovs input')`), 'ready to type');
        // Back to the site tab: the box is simply there.
        await p.evaluate(`document.querySelector('.ovs [data-tab="here"]') && document.querySelector('.ovs [data-tab="here"]').click(), true`);
        await wait(200);
        if (await p.evaluate(`!!document.querySelector('.ovs [data-tab="here"]')`)) assert.ok(await p.evaluate(barShown), 'the site tab keeps its box');
        // 4.405.0, the owner: "Delete the search at the top when you're in this chat tab": Chat is OpenVibe.Chat's own app.
        await p.evaluate(`document.querySelector('.ovs [data-tab="chats"]').click(), true`);
        assert.ok(await until(p, `document.querySelector('.ovs').classList.contains('ovs-bar-tucked')`), 'the Chat door has no box at the top');
        assert.ok(await until(p, `!(${barShown})`), 'and the box folds away');
        // 4.419.0 (the owner's shot of the Feed tab, 12-12: "make it not focus on search when you first open the tab thats
        // annoying and pops up keyboard on mobile"): a tab click leaves the box alone at every width, mouse or touch, so no
        // keyboard comes up and no recent searches unfold; the box waits for a tap or a key.
        const inputFocused = `document.activeElement === document.querySelector('.ovs input')`;
        const recentShown = `(() => { const r = document.querySelector('.ovs .ovs-recent'); return !!r && !r.hidden && r.getClientRects().length > 0; })()`;
        for (const [width, height] of [[390, 844], [1280, 900]]) {
            const d = await h.openPage(browser, await browser.newContext(), { width, height, block: ['*openvibe.tools*', '*jsdelivr*', '*openvibe.media*'] });
            await d.goto(`${base}/?signed`, { maxMs: 6000 });
            assert.ok(await until(d, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
            await d.evaluate(`document.getElementById('openvibe-burger').click(), true`);
            assert.ok(await until(d, `!!document.querySelector('.ovs.is-open')`), 'the menu opened');
            for (const tabKey of ['feed', 'here', 'feed']) {
                const has = await d.evaluate(`!!document.querySelector('.ovs [data-tab="${tabKey}"]')`);
                if (!has) continue;
                await d.evaluate(`document.querySelector('.ovs [data-tab="${tabKey}"]').click(), true`);
                assert.ok(await until(d, `document.querySelector('.ovs [data-tab="${tabKey}"]').getAttribute('aria-selected') === 'true'`, 2000), `${width} px, the ${tabKey} tab is open`);
                assert.strictEqual(await d.evaluate(inputFocused), false, `${width} px, the ${tabKey} tab: the box is not focused`);
                assert.strictEqual(await d.evaluate(recentShown), false, `${width} px, the ${tabKey} tab: no recent searches unfold`);
            }
        }
        console.log('menu-search-tucked-chrome: the Feed tucks the box behind a search button that brings it, with its animation; the Chat door has none; a tab click never focuses the box (phone or desktop)');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
