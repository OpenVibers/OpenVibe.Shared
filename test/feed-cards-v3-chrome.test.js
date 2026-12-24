'use strict';
const serveCss = require('./helpers/serve-css');
// The feed, polished (4.456.0; the owner's shot of Live's "On OpenVibe now", 12-16). In real Chrome, with navbar.js:
//   - "instead of this tiny icon use the actual branding from the site it came from, short or long name format depending
//     on space": a card's site is its brand (the mark and Community: Ask 44, 12-19, the mark says OpenVibe already); a
//     site's own card says its brand as its name, without a second mark beside its face;
//   - "ideally everything in feed has that": a run (deals) has the row too: views, reply, like and share of what it shows
//     first;
//   - "add a like / rating feature": the heart rates the item in its Community thread (resolve, then the section reaction
//     `item`: 1, again 0), moves at once with a burst, and goes back when Community refuses;
//   - "add earliest thumbnail available from that stream itself, have it update if empty at first": an ended stream is a
//     picture card with its first frame, the site's art while that is not there, marked Replay;
//   - "a better grid layout": o.masonry packs the cards in columns, each spanning the rows its height needs.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-cards-v3-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const items = [
    { id: 'f:community:post:1', kind: 'post', url: 'https://openvibe.community/t/1', title: 'Free invite codes', text: 'Ten uses left, first come first served.', at: at(3),
        site: 'community', site_name: 'Community', actor: { name: 'Bo', avatar: null }, counts: { views: 4, likes: 2, comments: 1 } },
    { id: 'f:live:stream:5', kind: 'stream', url: 'https://openvibe.live/replay/5', title: 'Alex went live: Cooking with the cat', at: at(20), site: 'live', site_name: 'Live',
        actor: { name: 'Alex', avatar: null }, media: { thumb: 'https://first-frame.invalid/first-5.jpg' }, counts: { views: 3, watchers: 5 } },
    { id: 'g:deals-run-1', kind: 'deal', url: 'https://openvibe.deals/', title: '120 new deals this hour', at: at(30), site: 'deals', site_name: 'Deals', label: 'Deals',
        counts: { views: 9 }, group: { items: [
            { id: 'f:deals:deal:11', kind: 'deal', url: 'https://openvibe.deals/d/11', title: 'Trail shoes', at: at(30), site: 'deals', site_name: 'Deals' },
            { id: 'f:deals:deal:12', kind: 'deal', url: 'https://openvibe.deals/d/12', title: 'A warm hat', at: at(31), site: 'deals', site_name: 'Deals' },
        ] } },
    { id: 'f:live:video:7', kind: 'video', url: 'https://openvibe.live/vod/7', title: 'Recording: yo', at: at(40), site: 'live', site_name: 'Live',
        actor: { name: 'Alex', avatar: null }, media: { thumb: 'https://first-frame.invalid/vod-7.jpg', length: 4068 }, counts: { views: 2, watchers: 5 } },
    { id: 'f:wiki:page:8', kind: 'post', url: 'https://openvibe.community/t/8', title: 'A short one', at: at(50), site: 'community', site_name: 'Community',
        actor: { name: 'Cy', avatar: null }, counts: { views: 1 } },
];
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feed</title><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--accent:#2dd4bf;--accent-light:#5eead4}body{margin:0;background:#0b1220;color:#c3c8d4;font:15px/1.5 system-ui}#feed{width:1200px;margin:20px}</style>
<script>
    window.__asked = [];
    window.__refuse = false;
    const J = (data, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => data });
    window.fetch = (url, init = {}) => { const u = String(url);
        if (u.startsWith('/api/v1/feed?')) return J({ items: ${JSON.stringify(items)}, next_cursor: null });
        if (u === '/api/v1/comments/resolve') { window.__asked.push(['resolve', JSON.parse(init.body || '{}'), (init.headers || {}).Authorization || '']); return J({ created: false, thread: { id: 'cth_abc' } }); }
        if (u === '/api/v1/comments/threads/cth_abc/section-reactions') { window.__asked.push(['react', JSON.parse(init.body || '{}')]); return window.__refuse ? J({}, false, 403) : J({ section_id: 'item', value: 1, upvotes: 3, downvotes: 0 }); }
        return J({}, false, 404);
    };
</script>
<script src="/shared/navbar.js"></script></head><body><div id="navbar-mount"></div><div id="feed"></div>
<script>OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });</script>
<script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script>
<script>OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1', glimpse: 8, siteLines: false, masonry: 300, token: 'tok_test', user: { id: 1, username: 'me' } });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-v3-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 1400 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const wait = async (expr, tries = 100) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
        assert.ok(await wait(`document.querySelectorAll('.ovfd-list > *').length >= 5`), 'the cards come');
        await new Promise((ok) => setTimeout(ok, 400));

        // 1. Branding.
        const brand = JSON.parse(await p.evaluate(`JSON.stringify((() => {
            const post = document.querySelector('[data-feed-id="f:community:post:1"]') || document.querySelector('.ovfd-k-post');
            const chip = post.querySelector('.ovfd-who small .ov-site-chip.is-badge');
            const shown = (el) => el && getComputedStyle(el).display !== 'none';
            const deal = document.querySelector('.ovfd-k-deal');
            const title = deal && deal.querySelector('.ovfd-who small .ov-site-chip');
            const line = deal && deal.querySelector('.ovfd-who small');
            const order = line ? [...line.querySelectorAll('.ov-site-chip, time.ovh-ago, .ovfd-line')].map((x) => x.matches('time') ? 'time' : x.matches('.ovfd-line') ? 'line' : 'site') : [];
            const t = line && line.querySelector('time.ovh-ago');
            return { chip: !!chip, name: chip && chip.innerText.replace(/\\s+/g, ''), tip: chip && chip.title,
                names: chip && [...chip.querySelectorAll('.ovsc-name')].filter(shown).length, mark: !!(chip && chip.querySelector('.ov-mark')),
                siteTitle: title && title.textContent.replace(/\\s+/g, ''), siteTitleMark: !!(title && title.querySelector('.ov-mark')),
                head: deal && deal.querySelector('.ovfd-who > b') && deal.querySelector('.ovfd-who > b').textContent, twice: deal ? [...deal.querySelectorAll('.ovfd-title')].length : -1,
                order, timeTip: !!(t && t.getAttribute('data-ov-tip') && t.dateTime) };
        })())`));
        assert.ok(brand.chip, "a person's card says its site as the site's brand");
        // Ask 44 (the owner, 12-19: "app names without the OpenVibe. prefix where the mark already says it"): beside the
        // mark the short name, at any width; the whole name is its tooltip.
        assert.deepStrictEqual([brand.name, brand.tip], ['Community', 'OpenVibe.Community'], 'the short name beside the mark, the whole one as its tooltip');
        assert.strictEqual(brand.names, 1, 'one name shows');
        assert.ok(brand.mark, "with the site's mark");
        // 4.47x (the owner, 12-19: "OpenVibe.Deals is the first text … it should probably be the second text and should be
        // consistent"): a site's own card says what it is first, then its site, then the time (live, with the whole moment
        // as its tooltip), then the site's live line; the headline is not said twice.
        assert.strictEqual(brand.head, '120 new deals this hour', `a site's own card leads with its headline: ${brand.head}`);
        assert.strictEqual(brand.twice, 0, 'and does not repeat it under the head');
        assert.ok(/^OpenVibe\.DealsDeals$/.test(brand.siteTitle || ''), `its second line starts with the site's brand: ${brand.siteTitle}`);
        assert.strictEqual(brand.siteTitleMark, false, 'without a second mark beside its face');
        assert.deepStrictEqual(brand.order.filter((x, i, a) => a.indexOf(x) === i).slice(0, 2), ['site', 'time'], `the site, then the time: ${brand.order}`);
        assert.ok(brand.timeTip, 'the time is a <time> with the whole moment as its tooltip');
        // ("Make timestamp update live"): the page keeps every card's time true; coming back to the tab refreshes them at once.
        const ticked = await p.evaluate(`(() => { const t = document.querySelector('.ovfd-k-deal time.ovh-ago'); t.dateTime = new Date(Date.now() - 5 * 60e3 - 5e3).toISOString();
            document.dispatchEvent(new Event('visibilitychange')); return t.textContent; })()`);
        assert.strictEqual(ticked, '5 min ago', `a card's time moves on by itself: ${ticked}`);

        // 2. The row under every card, a run's included.
        const rows = JSON.parse(await p.evaluate(`JSON.stringify([...document.querySelectorAll('.ovfd-list > *')].map((card) => {
            const acts = card.querySelector(':scope > .ovfd-acts');
            return { kind: (card.className.match(/ovfd-k-([a-z]+)/) || [])[1] || '', cells: acts ? [...acts.children].map((b) => b.classList.contains('ovfd-like') ? 'like' : b.classList.contains('ovfd-reply') ? 'reply' : b.classList.contains('ovfd-views') ? 'views' : b.classList.contains('ovfd-act-views') ? 'watched' : (b.getAttribute('aria-label') || '')) : null };
        }))`));
        assert.ok(rows.every((r) => Array.isArray(r.cells) && r.cells.includes('Share')), `every card has the row with share: ${JSON.stringify(rows)}`);
        const run = rows.find((r) => r.kind === 'deal');
        assert.deepStrictEqual(run.cells, ['views', 'reply', 'like', 'Share'], 'a run of deals: its views, and the reply and heart of its first deal');

        // 3. The heart.
        const likeOf = `document.querySelector('[data-feed-id="f:community:post:1"] .ovfd-like') || document.querySelector('.ovfd-k-post .ovfd-like')`;
        const before = JSON.parse(await p.evaluate(`JSON.stringify((() => { const b = ${likeOf}; return { pressed: b.getAttribute('aria-pressed'), n: b.textContent.trim() }; })())`));
        assert.deepStrictEqual(before, { pressed: 'false', n: '2' }, 'not liked yet, with the likes it came with');
        await p.evaluate(`(${likeOf}).click(), true`);
        assert.ok(await wait(`!!document.querySelector('.ovfd-like .ovfd-spark')`, 20), 'a burst of little hearts');
        assert.ok(await wait(`window.__asked.filter((x) => x[0] === 'react').length === 1`), 'the rating goes to Community');
        const liked = JSON.parse(await p.evaluate(`JSON.stringify((() => { const b = ${likeOf}; return { pressed: b.getAttribute('aria-pressed'), n: b.textContent.trim(), asked: window.__asked }; })())`));
        assert.deepStrictEqual([liked.pressed, liked.n], ['true', '3'], 'liked, one more');
        assert.deepStrictEqual(liked.asked[0], ['resolve', { ref: { service: 'community', type: 'post', id: '1' } }, 'Bearer tok_test'], "the item's own thread, as the person");
        assert.deepStrictEqual(liked.asked[1], ['react', { section_id: 'item', value: 1 }], 'the item rated up');
        await p.evaluate(`(${likeOf}).click(), true`);
        assert.ok(await wait(`window.__asked.filter((x) => x[0] === 'react').length === 2 && (${likeOf}).getAttribute('aria-pressed') === 'false'`), 'a second press takes it back');
        assert.deepStrictEqual(JSON.parse(await p.evaluate('JSON.stringify(window.__asked[3])')), ['react', { section_id: 'item', value: 0 }]);
        await p.evaluate('window.__refuse = true, true');
        await p.evaluate(`(${likeOf}).click(), true`);
        assert.ok(await wait(`window.__asked.filter((x) => x[0] === 'react').length === 3 && (${likeOf}).getAttribute('aria-pressed') === 'false' && (${likeOf}).textContent.trim() === '2'`),
            'refused: it goes back');

        // 4. An ended stream is a picture card.
        const stream = JSON.parse(await p.evaluate(`JSON.stringify((() => {
            const c = document.querySelector('.ovfd-card.ovfd-k-stream');
            const box = c && c.querySelector('.ovfd-media');
            return { card: !!c, img: box && (box.querySelector('img') || {}).src || '', replay: !!(box && box.querySelector('.ovfd-ended')),
                art: !!(box && box.querySelector('.ovfd-art')), title: (c.querySelector('.ovfd-title') || {}).textContent, h: box ? Math.round(box.getBoundingClientRect().height) : 0 };
        })())`));
        assert.ok(stream.card, 'a card, not a line');
        assert.strictEqual(stream.img, 'https://first-frame.invalid/first-5.jpg', 'its first frame');
        assert.ok(stream.replay, 'marked Replay');
        assert.ok(await wait(`!!document.querySelector('.ovfd-card.ovfd-k-stream .ovfd-media.is-empty .ovfd-art')`), "the site's art while the frame is not there");
        assert.strictEqual(stream.title, 'Cooking with the cat', 'its title without "went live"');
        assert.ok(stream.h > 100, `a picture's height (${stream.h})`);

        // 5. The grid.
        const grid = JSON.parse(await p.evaluate(`JSON.stringify((() => {
            const list = document.querySelector('.ovfd-list');
            const cards = [...list.children];
            const boxes = cards.map((c) => { const r = c.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), b: Math.round(r.bottom), span: c.style.gridRowEnd }; });
            const cols = [...new Set(boxes.map((b) => b.l))].length;
            let overlap = false;
            boxes.forEach((a, i) => boxes.forEach((b, j) => { if (i < j && a.l === b.l && a.t < b.b && b.t < a.b) overlap = true; }));
            return { masonry: list.classList.contains('is-masonry'), display: getComputedStyle(list).display, cols, spans: boxes.every((b) => /^span \\d+$/.test(b.span)), overlap,
                topRow: boxes.filter((b) => Math.abs(b.t - boxes[0].t) < 2).length };
        })())`));
        assert.ok(grid.masonry && grid.display === 'grid', 'a grid');
        assert.ok(grid.cols >= 3, `columns by the room (${grid.cols})`);
        assert.ok(grid.spans, 'each card spans the rows its height needs');
        assert.strictEqual(grid.overlap, false, 'no card over another');
        assert.ok(grid.topRow >= 3, 'the newest along the top');
        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('feed-cards-v3-chrome: brands, a row under every card, the heart, a stream picture card, a packed grid');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
