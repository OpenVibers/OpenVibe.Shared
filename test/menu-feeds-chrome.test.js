'use strict';
const serveCss = require('./helpers/serve-css');
// Your feeds in the OpenVibe menu (4.132.0; the owner, 11-07: "integrate OpenVibe.Today and OpenVibe.News … the user
// should be able to configure which data feed streams are shown"). With the Frame's cards (each site's
// /.well-known/openvibe-menu.json): the first two show by default; "Choose your feeds (N)" lists every card with a tick
// and arrows; ticking one shows it, an arrow reorders, at most four, and the choice is kept on this device. A real
// headless Chrome; skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-feeds-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const card = (site, id, title, n) => ({ id, site, title, kind: 'rows', items: Array.from({ length: n }, (_, i) => ({ title: `${title} ${i + 1}`, url: `https://openvibe.${site === 'media-hub' ? 'video' : site}/x/${i}`, meta: `${i + 1} things`, ...(site === 'media-hub' && i < 2 ? { image: { src: `https://openvibe.video/t/${i}.jpg` } } : {}) })) });
const FRAME = { nav: [{ id: 'live', name: 'Live', url: 'https://openvibe.live/', icon: 'live', group: 'watch' }], groups: [{ id: 'watch', name: 'Watch' }], soon: [], footer: {},
    cards: [card('media-hub', 'trending', 'Trending', 3), card('games', 'new-worlds', 'New worlds', 2), card('news', 'top', 'Top stories', 4), card('today', 'today', 'Today', 2), card('bad', 'empty', 'Nothing', 0)] };
const PAGE_IN = (saved) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feeds</title><link rel="icon" href="data:,">
<script>
  const realFetch = window.fetch; window.__puts = [];
  window.fetch = (u, o) => { u = String(u);
    if (u.startsWith('https://openvibe.network/api/frame?')) return Promise.resolve({ ok: true, json: async () => (${JSON.stringify(FRAME)}) });
    if (u === 'https://openvibe.network/api/v1/me/menu-feeds') { if (o && o.method === 'PUT') { window.__puts.push(JSON.parse(o.body)); return Promise.resolve({ ok: true, json: async () => ({}) }); } return Promise.resolve({ ok: true, json: async () => (${JSON.stringify(saved)}) }); }
    if (u.startsWith('https://')) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    return realFetch(u, o); };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', auth: 'external', token: 'tok', user: { id: 7, username: 'maya' }, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, dock: false, wallet: false, messages: false, presence: false }); });</script>
</body></html>`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feeds</title><link rel="icon" href="data:,">
<script>
  const realFetch = window.fetch;
  window.fetch = (u, o) => (String(u).startsWith('https://openvibe.network/api/frame?') ? Promise.resolve({ ok: true, json: async () => (${JSON.stringify(FRAME)}) }) : String(u).startsWith('https://openvibe.network') ? Promise.resolve({ ok: false, status: 404, json: async () => ({}) }) : realFetch(u, o));
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (u.pathname === '/in') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE_IN({ on: ['news:top', 'today:today'] })); }
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});
const SHOWN = `[...document.querySelectorAll('.ovs-list .ovs-group[data-sec^="net:"]')].map((g) => g.firstChild.textContent)`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feeds-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, block: ['*openvibe.tools*', '*openvibe.media*', '*openvibe.video*', '*jsdelivr*'] });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 5000 });
        await until(p, `!!localStorage.getItem('ov_frame_v2')`);
        await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open .ovs-group')`), 'the menu opened');
        // 4.149.0 (the owner: tabs at the top, a Feed tab, remember the last one): this site's tab first, then Feed and You.
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ovs-starttabs .ovs-tab')].map((t) => t.getAttribute('data-tab') + ':' + t.getAttribute('aria-selected'))`), ['here:true', 'feed:false', 'you:false'], 'three tabs, this site first'));
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), [], 'the feeds are the Feed tab\'s, not this site\'s'));
        await p.evaluate(`document.querySelector('.ovs-starttabs [data-tab="feed"]').click(), true`);
        await wait(150);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), ['Trending', 'New worlds', 'Top stories', 'Today'], 'by default, every feed (owner, 11-09)'));
        // 4.139.0: a row with a picture has no site icon beside it; in its group a row without one carries the icon in a
        // picture-sized tile, so the titles line up. A group with no pictures keeps plain icons.
        const looks = await p.evaluate(`[...document.querySelectorAll('.ovs-list .ovs-group[data-sec^="net:"]')].map((g) => [...document.querySelectorAll('.ovs-list li.ovs-item')].filter((li) => li.getAttribute('data-sec') === g.getAttribute('data-sec')).map((li) => { const a = li.firstElementChild; const first = a && a.firstElementChild; return first ? (first.tagName === 'IMG' ? 'img' : first.classList.contains('ovs-thumb--ico') ? 'tile' : first.classList.contains('ovs-ic') ? 'icon' : first.className) : '?'; }))`);
        assert.deepStrictEqual(looks.slice(0, 2), [['img', 'img', 'tile'], ['icon', 'icon']], 'pictures replace icons; titles line up');
        const fold = await p.evaluate(`(document.querySelector('[data-ovs-fold="feeds"]') || {}).textContent`);
        assert.strictEqual(fold, 'Choose your feeds (4 of 4)', 'every card with entries can be chosen; the empty one is not offered');

        await p.evaluate(`document.querySelector('[data-ovs-fold="feeds"]').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs-feeds')`), 'the chooser opens in the menu');
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ovs-feed b')].map((b) => b.textContent)`), ['Trending', 'New worlds', 'Top stories', 'Today']));
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('[data-ovs-feed]')].map((x) => x.checked)`), [true, true, true, true]));
        // Turn two off: the rest show.
        await p.evaluate(`document.querySelector('[data-ovs-feed="news:top"]').click(), true`);
        await wait(80);
        await p.evaluate(`document.querySelector('[data-ovs-feed="today:today"]').click(), true`);
        await wait(100);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), ['Trending', 'New worlds'], 'a feed turned off goes'));

        // Tick Today: it shows, after the two.
        await p.evaluate(`document.querySelector('[data-ovs-feed="today:today"]').click(), true`);
        await wait(100);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), ['Trending', 'New worlds', 'Today']));
        // Move Today up twice: first.
        await p.evaluate(`document.querySelector('[data-ovs-feed-move="up|today:today"]').click(), true`);
        await wait(60);
        await p.evaluate(`document.querySelector('[data-ovs-feed-move="up|today:today"]').click(), true`);
        await wait(100);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), ['Today', 'Trending', 'New worlds'], 'the arrows order them'));
        await eventually(async () => assert.strictEqual(await p.evaluate(`document.activeElement && document.activeElement.getAttribute('data-ovs-feed-move')`), 'up|today:today', 'focus stays on the arrow'));
        // Untick Trending; tick Top stories: four at most.
        await p.evaluate(`document.querySelector('[data-ovs-feed="media-hub:trending"]').click(), true`);
        await wait(60);
        await p.evaluate(`document.querySelector('[data-ovs-feed="news:top"]').click(), true`);
        await wait(100);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), ['Today', 'New worlds', 'Top stories']));
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(`JSON.parse(localStorage.getItem('ovs-feeds'))`), { on: ['today:today', 'games:new-worlds', 'news:top'] }, 'kept on this device'));
        const box = await p.evaluate(`document.documentElement.scrollWidth`);
        assert.ok(box <= 390, `nothing runs off a phone (${box})`);

        // Reopened later: the menu opens on this site's tab (4.189.0: no tab is remembered), and the Feed keeps its order.
        await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true`);
        await wait(200);
        await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open .ovs-group')`));
        await wait(150);
        await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('.ovs-starttabs [aria-selected="true"]').getAttribute('data-tab')`), 'here', 'it reopens on this site\'s tab, whatever was open last'));
        await p.evaluate(`document.querySelector('.ovs-starttabs [data-tab="feed"]').click(), true`);
        await wait(250);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate(SHOWN), ['Today', 'New worlds', 'Top stories'], 'your feeds, in your order'));
        // Signed in on a new device: the person's saved feeds come from Network, and a change is saved back.
        const ctx2 = await browser.newContext();
        const q = await h.openPage(browser, ctx2, { width: 390, block: ['*openvibe.tools*', '*openvibe.media*', '*openvibe.video*', '*jsdelivr*'] });
        await q.goto(`http://127.0.0.1:${server.address().port}/in`, { maxMs: 5000 });
        await until(q, `!!localStorage.getItem('ov_frame_v2')`);
        await q.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })), true`);
        assert.ok(await until(q, `!!document.querySelector('.ovs.is-open .ovs-group')`), 'the menu opened (signed in)');
        await q.evaluate(`document.querySelector('.ovs-starttabs [data-tab="feed"]').click(), true`);
        assert.ok(await until(q, `JSON.stringify(${SHOWN}) === JSON.stringify(['Top stories', 'Today'])`), 'the feeds saved on Network show on a new device');
        await q.evaluate(`document.querySelector('[data-ovs-fold="feeds"]').click(), true`);
        await until(q, `!!document.querySelector('.ovs-feeds')`);
        await q.evaluate(`document.querySelector('[data-ovs-feed="games:new-worlds"]').click(), true`);
        assert.ok(await until(q, `window.__puts.length > 0`, 4000), 'the change is saved to Network');
        await eventually(async () => assert.deepStrictEqual(await q.evaluate(`window.__puts[window.__puts.length - 1]`), { on: ['news:top', 'today:today', 'games:new-worlds'] }));
        await q.close();
        console.log('menu-feeds-chrome: every feed by default, every card choosable, tick, reorder, four at most, kept on this device and on Network for a signed-in person');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
