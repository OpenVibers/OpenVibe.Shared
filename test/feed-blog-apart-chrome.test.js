'use strict';
const serveCss = require('./helpers/serve-css');
// Ask 46 (the owner, 12-19): blog posts in the feed are set apart from the other cards: a wider card of their own with the
// cover, the title and two lines, and the posts after it come in under it instead of a flat list. In real Chrome:
//   - a blog post is its own card (ovfd-blog), two columns of a grid that has them, one column (never wider) on a phone,
//     also when the page narrows after it was drawn; its cover, its title, its opening words in two lines;
//   - a blog post with no cover is still that card (the site's art), not an update line;
//   - blog posts back to back on one day are one card: the newest set apart, the next as rows under it that come in as
//     they come into view, and only then; what is between them, or another day, keeps them apart;
//   - the page keeps its time order and drops nothing;
//   - the rows move by html[data-ov-motion]: a rise, a plain fade when Calm, nothing when Off; 44 px to tap.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-blog-apart-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
// One local day for "today" whatever the clock says (a run near midnight would split it with a day line).
const now = Date.now();
const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
const anchor = now - midnight.getTime() > 3 * 3600e3 ? now : midnight.getTime() - 3600e3;
const at = (m) => new Date(anchor - m * 60e3).toISOString();
const blog = (n, m, extra = {}) => ({ id: `f:blog:post:${n}`, kind: 'update', url: `https://openvibe.blog/@alex/post-${n}`, title: `Post ${n}: what changed in the feed this week and why`,
    text: 'One list for every site now. This opening goes on for a while, so that on a phone it would take four or five lines if nothing stopped it there.',
    at: at(m), site: 'blog', site_name: 'Blog', actor: { name: `writer${n}`, avatar: null }, media: { thumb: `https://pic.invalid/cover-${n}.png`, ratio: 1.91 }, counts: { views: 3 }, ...extra });
const post = (n, m) => ({ id: `f:community:post:${n}`, kind: 'post', url: `https://openvibe.community/t/${n}`, title: `Post number ${n}`, text: 'Short.', at: at(m),
    site: 'community', site_name: 'Community', actor: { name: `p${n}`, avatar: null }, counts: { views: 1 } });
const items = [
    post(1, 2),
    blog(1, 10),
    blog(2, 20),
    blog(3, 30, { media: null }),
    { id: 'f:live:video:7', kind: 'video', url: 'https://openvibe.live/vod/7', title: 'Recording: yo', at: at(40), site: 'live', site_name: 'Live',
        actor: { name: 'Alex', avatar: null }, media: { thumb: 'https://pic.invalid/vod-7.png' }, counts: { views: 2 } },
    blog(4, 50),
    post(2, 60),
    blog(5, 3 * 1440, { media: null }),
    post(3, 3 * 1440 + 10),
];
// Lots of cards first on the phone, so the run starts out of view.
const filler = Array.from({ length: 14 }, (_, i) => post(100 + i, 1 + i / 20));
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const page = (motion, masonry, long) => `<!doctype html><html lang="en" data-ov-motion="${motion}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feed</title><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--accent:#2dd4bf}body{margin:0;background:#0b1220;color:#c3c8d4;font:15px/1.5 system-ui}#feed{margin:12px}</style>
<script>const J=(d,ok=true,s=200)=>Promise.resolve({ok,status:s,json:async()=>d});
window.fetch=(u)=>{u=String(u);if(u.startsWith('/api/v1/feed?'))return J({items:${JSON.stringify(long ? [...filler, ...items] : items)},next_cursor:null});return J({},false,404);};</script>
<script src="/shared/navbar.js"></script></head><body><div id="navbar-mount"></div><div id="feed"></div>
<script>OpenVibeNavbar.init({ service: 'live', user: null, links: [], countViews: false, notifications: false, wallet: false, messages: false });</script>
<script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script>
<script>OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1', siteLines: false, aiHighlight: false${masonry ? ', masonry: 300' : ''} });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.get('motion') || 'full', u.searchParams.get('m') === '1', u.searchParams.get('long') === '1')); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-blog-')) });
    const open = async (query, width) => {
        const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
        await p.send('Fetch.enable', { patterns: [{ urlPattern: 'https://pic.invalid/*' }] });
        p.on('Fetch.requestPaused', (e) => p.send('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/png' }], body: PNG }).catch(() => {}));
        await p.goto(`http://127.0.0.1:${server.address().port}/?${query}`, { maxMs: 6000 });
        for (let n = 0; n < 100 && !(await p.evaluate(`!!document.querySelector('.ovfd-caught')`)); n++) await new Promise((ok) => setTimeout(ok, 50));
        await new Promise((ok) => setTimeout(ok, 300));
        return p;
    };
    const json = async (p, expr) => JSON.parse(await p.evaluate(`JSON.stringify(${expr})`));
    try {
        // 1. A wide page with a grid.
        let p = await open('m=1', 1280);
        const wide = await json(p, `(() => {
            const list = document.querySelector('.ovfd-list');
            const cards = [...list.children].filter((c) => !c.matches('.ovfd-day, .ovfd-section'));
            const blogs = cards.filter((c) => c.classList.contains('ovfd-blog'));
            const plain = cards.find((c) => c.querySelector('a.ovfd-card[href*="community"]'));
            const first = blogs[0];
            const a = first && first.querySelector(':scope > a.ovfd-card');
            const lede = a && a.querySelector('.ovfd-text.is-lede');
            const lh = lede ? parseFloat(getComputedStyle(lede).lineHeight) : 0;
            // Every item's link, in the order the page draws them.
            const hrefs = cards.flatMap((c) => [...c.querySelectorAll(':scope > a.ovfd-card, :scope > a.ovfd-act, :scope > a.ovfd-update, .ovfd-blog-row')].map((x) => x.href));
            return {
                blogs: blogs.map((c) => c.querySelector(':scope > a.ovfd-card').href),
                rows: blogs.map((c) => [...c.querySelectorAll('.ovfd-blog-more a.ovfd-blog-row')].map((x) => x.href)),
                ratio: first && plain ? first.getBoundingClientRect().width / plain.getBoundingClientRect().width : 0,
                cover: !!(a && a.querySelector('.ovfd-media img[src^="https://pic.invalid/cover-1"]')),
                title: a && (a.querySelector('.ovfd-title') || {}).textContent,
                ledeLines: lede ? Math.round(lede.getBoundingClientRect().height / lh) : 0,
                art: blogs.map((c) => !!c.querySelector(':scope > a.ovfd-card .ovfd-media .ovfd-art')),
                media: blogs.map((c) => !!c.querySelector(':scope > a.ovfd-card .ovfd-media')),
                hrefs,
                // The cover against the post a person sees (Ask 52's edge rule) and against the words beside it.
                fit: (() => { const m = a && a.querySelector(':scope > .ovfd-media'); const t = a && a.querySelector('.ovfd-title'); if (!m || !t) return null;
                    const pr = first.getBoundingClientRect(), mr = m.getBoundingClientRect(), tr = t.getBoundingClientRect();
                    return { l: Math.round(mr.left - pr.left), w: Math.round(mr.width), pw: Math.round(pr.width), gap: Math.round(tr.left - mr.right), side: tr.top < mr.bottom }; })(),
                sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
            };
        })()`);
        assert.deepStrictEqual(wide.blogs, ['https://openvibe.blog/@alex/post-1', 'https://openvibe.blog/@alex/post-4', 'https://openvibe.blog/@alex/post-5'],
            `each blog post leads a card of its own; one after another on a day is one card, another card or another day keeps them apart: ${wide.blogs}`);
        assert.deepStrictEqual(wide.rows, [['https://openvibe.blog/@alex/post-2', 'https://openvibe.blog/@alex/post-3'], [], []], 'the next posts that day are rows under the first');
        assert.ok(wide.ratio > 1.8, `a wider card: two columns of the grid (${wide.ratio.toFixed(2)}x a post)`);
        assert.ok(wide.cover, 'with its cover');
        assert.strictEqual(wide.title, 'Post 1: what changed in the feed this week and why', 'its title');
        assert.strictEqual(wide.ledeLines, 2, `and two lines of its words (${wide.ledeLines})`);
        assert.deepStrictEqual(wide.art, [false, false, false], 'a cover where present, no decorative empty hero when absent (never an update line)');
        assert.equal(wide.media[2],false,'the blog without a cover has no media frame');
        const order = [...items].sort((x, y) => Date.parse(y.at) - Date.parse(x.at)).map((x) => x.url);
        assert.deepStrictEqual(wide.hrefs, order, 'every item, in time order, none dropped');
        assert.ok(wide.sw <= wide.cw, `no sideways scroll at 1280 (${wide.sw} > ${wide.cw})`);
        // Main's rule (Ask 52): a card's picture reaches its card's edge. Where the blog card is wide its cover sits beside its
        // words, so it reaches the card's left edge and keeps its gap to the words; it never runs under them.
        assert.ok(wide.fit && wide.fit.side, `the cover is beside the words where the card is wide (${JSON.stringify(wide.fit)})`);
        assert.ok(Math.abs(wide.fit.l) <= 1, `the cover starts at the card's left edge (${wide.fit.l} px in)`);
        assert.ok(wide.fit.gap >= 14, `and keeps its gap to the words (${wide.fit.gap} px)`);

        // The page narrows to a phone after it was drawn: the blog card goes back to the one column.
        await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
        await new Promise((ok) => setTimeout(ok, 400));
        const narrowed = await json(p, `(() => { const list = document.querySelector('.ovfd-list'); const b = document.querySelector('.ovfd-blog');
            const m = b.querySelector(':scope > a.ovfd-card > .ovfd-media'); const br = b.getBoundingClientRect(), mr = m.getBoundingClientRect();
            return { cols: getComputedStyle(list).gridTemplateColumns.split(' ').length, w: Math.round(b.getBoundingClientRect().width), lw: Math.round(list.getBoundingClientRect().width),
                ml: Math.round(mr.left - br.left), mw: Math.round(mr.width),
                sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; })()`);
        assert.strictEqual(narrowed.cols, 1, `one column on a phone (${narrowed.cols})`);
        assert.ok(narrowed.w <= narrowed.lw, `the blog card is the column, not wider (${narrowed.w} > ${narrowed.lw})`);
        assert.ok(narrowed.sw <= narrowed.cw, `no sideways scroll after narrowing (${narrowed.sw} > ${narrowed.cw})`);
        assert.ok(Math.abs(narrowed.ml) <= 1 && Math.abs(narrowed.mw - narrowed.w) <= 1, `on one column the cover is the card's whole width, edge to edge (${narrowed.ml} px in, ${narrowed.mw} of ${narrowed.w} px)`);
        await p.close();

        // 2. A phone, the run below the fold: its rows wait until they come into view, then come in.
        p = await open('long=1', 390);
        const before = await json(p, `(() => { const ol = document.querySelector('.ovfd-blog-more'); const li = ol.querySelector('li');
            return { wait: ol.classList.contains('is-wait'), top: Math.round(ol.getBoundingClientRect().top), vh: innerHeight, state: getComputedStyle(li).animationPlayState, name: getComputedStyle(li).animationName }; })()`);
        assert.ok(before.top > before.vh, `the run starts out of view (${before.top})`);
        assert.deepStrictEqual([before.wait, before.state, before.name], [true, 'paused', 'ovfd-blog-in'], 'its rows wait to come in');
        await p.evaluate(`document.querySelector('.ovfd-blog-more').scrollIntoView({ block: 'center' }), true`);
        await new Promise((ok) => setTimeout(ok, 900));
        const after = await json(p, `(() => { const ol = document.querySelector('.ovfd-blog-more'); const rows = [...ol.querySelectorAll('a.ovfd-blog-row')];
            return { wait: ol.classList.contains('is-wait'), op: rows.map((r) => getComputedStyle(r.parentElement).opacity), hs: rows.map((r) => Math.round(r.getBoundingClientRect().height)),
                sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; })()`);
        assert.strictEqual(after.wait, false, 'in view, they come in');
        assert.deepStrictEqual(after.op, ['1', '1'], 'and are there');
        assert.ok(after.hs.every((x) => x >= 44), `44 px to tap (${after.hs})`);
        assert.ok(after.sw <= after.cw, `no sideways scroll at 390 (${after.sw} > ${after.cw})`);
        await p.close();

        // 3. Motion follows html[data-ov-motion]: Calm fades without moving, Off draws them still.
        for (const [motion, name] of [['reduced', 'ovfd-blog-fade'], ['off', 'none']]) {
            p = await open(`motion=${motion}`, 390);
            const got = await p.evaluate(`getComputedStyle(document.querySelector('.ovfd-blog-more > li')).animationName`);
            assert.strictEqual(got, name, `${motion}: ${got}`);
            await p.close();
        }
        console.log('feed-blog-apart-chrome: a blog post is a wider card with its cover, title and two lines; the next posts come in under it; time order kept');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
