'use strict';
const serveCss = require('./helpers/serve-css');
// An ended stream's card says its chat (12-12, the owner's phone on an ended "Alex went live" card: "live chat data + add
// chat replay"). Network points an ended stream's card at /replay/<id> (the recording, where the chat replays beside it)
// and sends its chat's numbers (counts.chats, counts.chatters); the card's row has a chat cell with the count that opens
// that replay. A stream without chat numbers has no such cell. In headless Chrome at 390 and 1280 px in Paper and Vibe.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-feed-stream-chat-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// Every item is timed from yesterday's noon (local, as the page's day lines are), never from now: a day line ends a run
// of ended streams, so Bo (70 min) and Cy (80 min) fold only on one day; from now, a run at 01:10-01:20 split them at
// midnight and the folded card never came (main was red at 177f89bb, run at 01:10 UTC).
const NOON = (() => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(12, 0, 0, 0); return d.getTime(); })();
const at = (m) => new Date(NOON - m * 60000).toISOString();
const up = (i, site = 'design', media = {}) => ({ id: `f:${site}:release:${i}`, kind: 'update', url: `https://openvibe.${site}/changes/4.4${i}.0`, title: `Every site, 4.4${i}.0: Change number ${i}`,
    text: 'What changed.', at: at(i), site, site_name: site.charAt(0).toUpperCase() + site.slice(1), actor: null, media, counts: { views: 10 + i } });
const AT = at;
const POST = (n, min) => ({ id: `f:community:post:${n}`, kind: 'post', url: `https://openvibe.community/p/${n}`, title: `A post ${n}`, text: 'words', at: AT(min), site: 'community', site_name: 'Community', actor: { name: 'Cleo', avatar: null }, media: null, counts: { views: 3 } });
const STREAM = (id, name, min, counts) => ({ id: `f:live:stream:${id}`, kind: 'stream', live_now: false, url: `https://openvibe.live/replay/${id}`, title: `${name} went live: a stream`, text: '', at: AT(min), site: 'live', site_name: 'Live', actor: { name, avatar: null }, media: null, counts });
const ITEMS = [
    STREAM(9, 'Alex', 30, { views: 4, chats: 83, chatters: 6 }), POST(1, 40),
    STREAM(8, 'Ada', 50, { views: 2 }), POST(2, 60),
    STREAM(7, 'Bo', 70, { views: 1, chats: 12, chatters: 3 }), STREAM(6, 'Cy', 80, { views: 1 }), POST(3, 90),
    STREAM(5, 'Eli', 100, { views: 15, watchers: 26, chats: 1234567, chatters: 54, likes: 20, comments: 10 }),
];
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Home</title><link rel="icon" href="data:,">
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u);
    if (s.startsWith('https://openvibe.network/api/frame/feed?')) return J({ items: ${JSON.stringify(ITEMS)}, next_cursor: null });
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/theme-loader.js"></script><script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} OpenVibeNavbar.init({ service: 'site', user: null, token: null, links: [{ label: 'Rooms', href: '/rooms' }], countViews: false, notifications: false }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-up-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    try {
        const themes = BUILTIN_THEMES.filter(({ id }) => id === 'paper' || id === 'vibe');
        assert.deepEqual(themes.map(({ id }) => id).sort(), ['paper', 'vibe'], 'both review themes are available');
        for (const width of [390, 1280]) {
            for (const { id, mode, variables } of themes) {
                const label = width + 'px ' + id;
                const context = await browser.newContext();
                const p = await h.openPage(browser, context, { width, height: 844, block: ['*openvibe.media*', '*jsdelivr*'] });
                try {
                    await p.goto(`${base}/?ov-try=${id}`, { maxMs: 6000 });
                    const applied = await p.evaluate(`[
                        document.documentElement.getAttribute('data-ov-trying'),
                        document.documentElement.dataset.themeMode,
                        getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim(),
                    ]`);
                    assert.deepEqual(applied, [id, mode, variables['--bg-primary']], label + ' applies the theme');
                    assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
                    await p.evaluate(`document.getElementById('openvibe-burger').click(), true`);
                    assert.ok(await until(p, `!!document.querySelector('.ovs.is-open [data-tab="feed"]')`), 'the menu opened');
                    await p.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
                    assert.ok(await until(p, `!!document.querySelector('.ovfd-list .ovfd-lives') && document.querySelectorAll('.ovfd-list .ovfd-post').length >= 4`), 'the cards');
                    const cells = await p.evaluate(`[...document.querySelectorAll('.ovfd-list .ovfd-post.ovfd-k-stream')].map((post) => { const a = post.querySelector('.ovfd-act-chat'); return { title: post.textContent.includes('Alex') ? 'Alex' : 'Ada', chat: a && { href: a.getAttribute('href'), n: a.textContent.trim(), label: a.getAttribute('aria-label'), inRow: !!a.closest('.ovfd-acts') } }; })`);
                    const alex = cells.find((c) => c.title === 'Alex'), ada = cells.find((c) => c.title === 'Ada');
                    assert.ok(alex && ada, `two stream cards of their own (${JSON.stringify(cells)})`);
                    // Two in a row fold into one card; each person's pill says their chat, and opens their replay.
                    const pills = await p.evaluate(`[...document.querySelectorAll('.ovfd-lives .ovfd-pill')].map((a) => [a.querySelector('b').textContent, (a.querySelector('span') || {}).textContent || '', a.getAttribute('href')])`);
                    assert.deepStrictEqual(pills, [['Bo', '12 chats', 'https://openvibe.live/replay/7'], ['Cy', '', 'https://openvibe.live/replay/6']], 'the folded card\'s pills');
                    assert.deepStrictEqual(alex.chat, { href: 'https://openvibe.live/replay/9', n: '83', label: '83 chat messages from 6 people: the chat replay', inRow: true }, 'its chat, opening its replay');
                    assert.strictEqual(ada.chat, null, 'no chat numbers, no chat cell');
                    const replay = await p.evaluate(`(() => {
                        const cell = document.querySelector('.ovfd-act-chat[href="https://openvibe.live/replay/5"]');
                        const range = document.createRange();
                        range.selectNode(cell.lastChild);
                        const text = range.getBoundingClientRect();
                        const box = cell.getBoundingClientRect();
                        const icon = cell.firstElementChild.getBoundingClientRect();
                        const menu = cell.closest('.ovs').getBoundingClientRect();
                        return { count: cell.textContent.trim(), label: cell.getAttribute('aria-label'),
                            menuFits: menu.left >= 0 && menu.right <= innerWidth,
                            iconVisible: icon.width > 0 && icon.height > 0,
                            fits: text.left >= icon.right && icon.left >= box.left && text.right <= box.right };
                    })()`);
                    assert.equal(replay.count, '1.2M', 'million-scale chat count uses a compact label');
                    assert.equal(replay.label, '1,234,567 chat messages from 54 people: the chat replay');
                    assert.ok(replay.iconVisible, label + ' gives the replay icon a nonzero box');
                    assert.ok(replay.fits, label + ' fits the icon and count inside their action cell');
                    assert.ok(replay.menuFits, label + ' fits the menu inside the viewport');
                    assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), label + ' has no sideways scroll');
                    console.log('  ok  ' + label + ' shows ended stream chat and replay');
                } finally {
                    await p.close();
                    await context.dispose();
                }
            }
        }
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
