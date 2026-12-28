'use strict';
// 12-27 (the owner, on "Alex went live 4 times": "two of the same picture side by side", "optimize the feed"): a card of
// one person's streams shows one picture, the newest stream's, the full width of the card, and the other streams as one
// short row of small chips under it (when, how long; four, then "+N"), each opening its own stream. The card gets lower
// than the strip of pictures it replaces. Several people keep their row of pictures and a chip each. Every place that
// draws the Feed (the menu's Feed, openvibe.network/feed, a site's home feed) draws it with OpenVibeHome.feed.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-one-picture-chrome: skipped (no Chrome)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const MIN = 60000;
// n streams of one person (or of several when `people` names them), newest first, 75 minutes apart. Each has its own
// picture file (two streams from one desk look the same, but their addresses differ), every other one a length.
// 75 minutes apart, from 5 minutes ago, or from yesterday 11:00 when that would cross midnight: one day, so no day line
// splits the run whatever the hour of the test (9 streams take 10 hours).
function streams(n, people = ['Alex']) {
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const yesterday = new Date(midnight); yesterday.setDate(yesterday.getDate() - 1); yesterday.setHours(11, 0, 0, 0);
    const now = Date.now() - (5 + 75 * 9) * MIN > midnight.getTime() ? Date.now() : yesterday.getTime() + 5 * MIN;
    return Array.from({ length: n }, (_, i) => ({
        id: `f:live:stream:${i}`, kind: 'stream', url: `https://openvibe.live/replay/${i}`,
        title: `${people[i % people.length]} went live: Desk build ${i}`, at: new Date(now - (5 + i * 75) * MIN).toISOString(),
        site: 'live', site_name: 'Live', actor: { name: people[i % people.length] },
        media: { thumb: `https://openvibe.media/t/desk-${i}.jpg`, ...(i % 2 ? {} : { length: 3723 + i }) }, counts: { watchers: 3 + i },
    }));
}
const page = (items) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feed</title><link rel="icon" href="data:,">
<script>localStorage.setItem('ov_display', JSON.stringify({ scheme: 'auto', at: Date.now() }));</script>
<script src="/shared/theme-loader.js"></script>
<style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:15px/1.5 system-ui}#feed{max-width:1200px;margin:12px auto;padding:0 8px}</style>
<script>
    const J = (data, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => data });
    window.fetch = (url) => String(url).startsWith('/api/v1/feed?') ? J({ items: ${JSON.stringify(items)}, next_cursor: null }) : J({}, false, 404);
</script>
<script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script></head><body><div id="feed"></div>
<script>OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1', siteLines: false, views: false, aiHighlight: false, masonry: 300 });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') {
        const people = (u.searchParams.get('people') || 'Alex').split(',');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(page(streams(Number(u.searchParams.get('n')) || 2, people)));
    }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

const READ = `(() => {
    const card = document.querySelector('.ovfd-lives');
    const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: r.left, right: r.right, width: r.width, height: r.height }; };
    const src = (img) => (img.dataset.ovfdSrc || img.getAttribute('src') || '').split('?')[0];   // the file, not the size asked
    if (!card) return JSON.stringify({ card: null, posts: document.querySelectorAll('.ovfd-post').length, imgs: [...document.querySelectorAll('.ovfd-list img')].map(src) });
    const cs = getComputedStyle(card);
    const inner = card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const hero = card.querySelector('.ovfd-lives-hero');
    const chips = [...card.querySelectorAll('.ovfd-lives-chip')];
    const more = card.querySelector('.ovfd-lives-more');
    return JSON.stringify({
        theme: document.documentElement.getAttribute('data-theme-mode'), coarse: matchMedia('(pointer:coarse)').matches,
        sideways: document.documentElement.scrollWidth - innerWidth,
        card: box(card), inner,
        title: card.querySelector('.ovfd-who b').textContent,
        imgs: [...card.querySelectorAll('img')].map(src),
        hero: hero && { ...box(hero), href: hero.getAttribute('href'), tag: hero.tagName },
        // What a finger 5 px above and below the drawn chip lands on.
        chips: chips.map((a) => { const r = a.getBoundingClientRect(), x = r.left + r.width / 2, at = (y) => document.elementFromPoint(x, y)?.closest('a');
            return { ...box(a), href: a.getAttribute('href'), text: a.innerText.replace(/\\s+/g, ' ').trim(), reach: at(r.top - 5) === a && at(r.bottom + 5) === a }; }),
        more: more && { ...box(more), text: more.textContent, label: more.getAttribute('aria-label') },
        pills: [...card.querySelectorAll('.ovfd-pill:not(.ovfd-lives-chip):not(.ovfd-lives-more)')].map((a) => a.querySelector('b') && a.querySelector('b').textContent),
        strip: card.querySelectorAll('.ovfd-lives-pics .ovfd-media').length,
    });
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-one-')) });
    const base = `http://127.0.0.1:${server.address().port}/`;
    const until = async (p, expr) => { for (let i = 0; i < 120; i++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
    try {
        for (const mode of ['dark', 'light']) for (const width of [390, 1280]) {
            const open = async (query) => {
                const p = await h.openPage(browser, await browser.newContext(), { width, height: 1000, block: ['*openvibe.media*'] });
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
                await p.goto(base + query, { maxMs: 8000 });
                assert.ok(await until(p, `document.querySelectorAll('.ovfd-list .ovfd-card, .ovfd-list .ovfd-post').length > 0`), `${width} px ${mode} ${query}: the feed draws`);
                await new Promise((ok) => setTimeout(ok, 250));
                const got = JSON.parse(await p.evaluate(READ));
                await p.close();
                return got;
            };
            for (const n of [2, 4, 9]) {
                const where = `${width} px ${mode}, one person ${n} streams`;
                const got = await open(`?n=${n}`);
                const all = streams(n);
                assert.ok(got.card, `${where}: the streams fold into one card`);
                assert.strictEqual(got.theme, mode, `${where}: the page is ${mode}`);
                assert.ok(got.sideways <= 0, `${where}: no sideways scroll (${got.sideways} px)`);
                assert.strictEqual(got.title, n === 2 ? 'Alex went live twice' : `Alex went live ${n} times`, `${where}: the heading`);
                // One picture: the newest stream's, the whole width of the card, opening that stream.
                assert.deepStrictEqual(got.imgs, [all[0].media.thumb], `${where}: one picture, the newest stream's (${JSON.stringify(got.imgs)})`);
                assert.ok(got.hero && got.hero.tag === 'A' && got.hero.href === all[0].url, `${where}: the picture opens the newest stream (${JSON.stringify(got.hero)})`);
                assert.ok(got.hero.width >= got.inner - 1 && got.hero.left >= got.card.left - 0.5 && got.hero.right <= got.card.right + 0.5, `${where}: the picture fills the card's width (${got.hero.width} of ${got.inner})`);
                assert.strictEqual(got.strip, 0, `${where}: no row of pictures`);
                assert.deepStrictEqual(got.pills, [], `${where}: no chip with the name the heading already says`);
                // The others: newest first, at most four, then "+N"; each its own stream, when and how long.
                const others = all.slice(1);
                assert.deepStrictEqual(got.chips.map((c) => c.href), others.slice(0, 4).map((x) => x.url), `${where}: a chip for each other stream, newest first, at most four`);
                got.chips.forEach((c, i) => {
                    const x = others[i];
                    assert.ok(/\bago\b|yesterday/.test(c.text), `${where}: chip ${i} says when (${c.text})`);
                    if (x.media.length) assert.ok(c.text.includes(`1:02:0${(x.media.length - 3720)}`), `${where}: chip ${i} says how long (${c.text})`);
                    assert.ok(c.height >= 32 && c.height <= 34, `${where}: chip ${i} is small (${c.height})`);
                    if (got.coarse) assert.ok(c.reach, `${where}: chip ${i} is a 44 px target to a finger`);
                    assert.ok(c.left >= got.card.left && c.right <= got.card.right + 0.5, `${where}: chip ${i} stays in the card`);
                });
                if (n > 5) assert.ok(got.more && got.more.text === `+${n - 5}` && got.more.label === `${n - 5} more`, `${where}: "+${n - 5}" after four (${JSON.stringify(got.more)})`);
                else assert.strictEqual(got.more, null, `${where}: no "+N" for ${n - 1} others`);
                const row = [...got.chips, ...(got.more ? [got.more] : [])];
                assert.strictEqual(new Set(row.map((c) => c.top)).size, 1, `${where}: the chips are one row (${row.map((c) => c.top)})`);
                assert.ok(row.every((c) => c.top >= got.hero.top + got.hero.height), `${where}: the chips stand under the picture`);
                // Lower, not higher: the picture and the chips take less height than two 16:9 pictures side by side and
                // the chip with the name under them (what "Alex went live twice" drew).
                assert.ok(got.hero.height <= got.hero.width / 4 + 1, `${where}: the picture is a quarter as high as wide (${got.hero.height} for ${got.hero.width})`);
                const before = (got.inner - 6) / 2 * 9 / 16 + 36;   // the two pictures' row and the chip with the name
                assert.ok(got.hero.height + Math.max(...row.map((c) => c.height)) < before, `${where}: the card is lower than two pictures side by side`);
            }
            // One stream is the stream's own card; several people keep their row of pictures and a chip each.
            const one = await open('?n=1');
            assert.strictEqual(one.card, null, `${width} px ${mode}: one stream is its own card`);
            const two = await open('?n=4&people=Ka,Lu');
            assert.ok(two.card && two.strip >= 2 && !two.hero && !two.chips.length, `${width} px ${mode}: two people keep their row of pictures (${JSON.stringify(two)})`);
            assert.deepStrictEqual(two.pills, ['Ka', 'Lu'], `${width} px ${mode}: and a chip each`);
        }
        console.log('feed-one-picture-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
