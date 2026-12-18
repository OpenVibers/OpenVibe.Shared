'use strict';
const serveCss = require('./helpers/serve-css');
// A glimpse fills its row (4.452.0, the owner's home shot 12-16: "this doesnt fill up enough anymore", two cards in a row
// of five). A page of the feed can fold into one or two cards (a site's updates in a row fold into one card), so a glimpse
// reads the next page until it has its cards, at most four pages. In a real headless Chrome:
//   - page one is seven updates from one site (one card); the glimpse of 5 asks for page two and shows 5 cards;
//   - a feed whose every page folds into one card is asked four times, never a fifth.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-glimpse-fills-chrome: skipped'); process.exit(0); }
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const updates = (p) => Array.from({ length: 7 }, (_, i) => ({ id: `f:shared:update:${p}-${i}`, kind: 'update', url: `https://openvibe.network/updates#${p}-${i}`, title: `Update ${p}.${i}`,
    at: at(p * 100 + i), site: 'shared', site_name: 'Shared', media: null }));
const pics = Array.from({ length: 6 }, (_, i) => ({ id: `f:pics:pic:${i}`, kind: 'pic', url: `https://openvibe.pics/p/${i}`, title: `Picture ${i}`,
    at: at(200 + i * 10), site: 'pics', site_name: 'Pics', actor: { name: `P${i}` }, media: null }));
const page = (mode) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="feed"></div><script>
    window.__asked = [];
    const J = (data) => Promise.resolve({ ok: true, json: async () => data });
    window.fetch = (url) => { const u = String(url); window.__asked.push(u);
      if (!u.startsWith('https://openvibe.network/api/frame/feed?')) return Promise.resolve({ ok: false, json: async () => ({}) });
      const n = window.__asked.filter((x) => x.startsWith('https://openvibe.network/api/frame/feed?')).length;
      ${mode === 'fold' ? `return J({ items: ${JSON.stringify(updates(0))}.map((x) => ({ ...x, id: x.id + '-' + n, url: x.url + '-' + n })), next_cursor: 'c' + (n + 1) });`
        : `return J(n === 1 ? { items: ${JSON.stringify(updates(0))}, next_cursor: 'c2' } : { items: ${JSON.stringify(pics)}, next_cursor: 'c3' });`}
    };
    </script><script src="/ov-home.js"></script><script>
    OpenVibeHome.feed(document.getElementById('feed'), { glimpse: 5, siteLines: false, onMore: () => {}, feedMissing: () => {} });
    </script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-home.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'))); }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page(req.url === '/fold' ? 'fold' : 'fill'));
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-fills-')) });
    const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const feedAsks = () => p.evaluate(`window.__asked.filter((x) => x.startsWith('https://openvibe.network/api/frame/feed?')).length`);
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        await p.goto(`${base}/`, { maxMs: 6000 });
        await pause(1500);
        const cards = await p.evaluate(`document.querySelector('#feed .ovfd-list').children.length`);
        assert.strictEqual(cards, 5, `five cards, the second page read: ${cards}`);
        assert.strictEqual(await feedAsks(), 2, 'two pages');
        await p.goto(`${base}/fold`, { maxMs: 6000 });
        await pause(2000);
        assert.strictEqual(await feedAsks(), 4, 'every page folds: four pages, never a fifth');
        assert.ok(await p.evaluate(`!!document.querySelector('#feed .ovfd-glimpse-more')`), 'the way into the feed is there at the end');
        console.log('feed-glimpse-fills-chrome: a glimpse reads on until its row is full, at most four pages');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
