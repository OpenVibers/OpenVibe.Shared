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
// 12-28 (the review of #1333): a stream is its account's and its id's, whatever cards say it. Network's ended "went live"
// (f:live:stream:<id>, kind live or stream) and its "N people watched" (f:live:watched:<id>) open /replay/<id>; a person
// is their subject, never the name they show. Two accounts (made-up subjects) and streams 1..3, 75 minutes apart.
const A = 'usr_00000000000000000000000AAA', B = 'usr_00000000000000000000000BBB';
function cases() {
    const t = Date.parse(streams(1)[0].at);
    const at = (k) => new Date(t - k * 75 * MIN).toISOString();
    const pic = (n) => ({ thumb: `https://openvibe.media/t/first-${n}.jpg` });
    const went = (n, k, extra = {}) => ({ id: `f:live:stream:${n}`, kind: 'live', live_now: false, url: `https://openvibe.live/replay/${n}`, title: `Alex went live: Desk build ${n}`,
        at: at(k), site: 'live', site_name: 'Live', actor: { name: 'Alex' }, subject: A, media: pic(n), counts: {}, ...extra });
    const watched = (n, k, extra = {}) => ({ id: `f:live:watched:${n}`, kind: 'stream', url: `https://openvibe.live/replay/${n}`, title: '3 people watched Alex live',
        at: at(k), site: 'live', site_name: 'Live', actor: { name: 'Alex' }, subject: A, media: pic(n), counts: { watchers: 3 }, ...extra });
    return {
        // C1: a newer ended "went live" and an older "watched" of another stream are two streams, newest first.
        'mixed-unpaired-kind': [went(2, 0), watched(1, 1)],
        'mixed-unpaired-kind-reversed': [watched(2, 0), went(1, 1)],
        // Controls: one stream's two cards are one stream, as Network sends them (an ended "went live" is kind stream there).
        'same-session-live': [watched(3, 0), went(3, 0.5, { url: 'https://openvibe.live/@alex' })],
        'same-session-stream': [watched(3, 0), went(3, 0.5, { kind: 'stream' })],
        // C2: two accounts that show one name are two people; one account under two names is one.
        'same-label-distinct-people': [went(2, 0), went(1, 1, { subject: B })],
        'same-person-different-name': [went(2, 0), went(1, 1, { actor: { name: 'Alexandra' } })],
        // C3: the newest stream has no picture: the site's art, never another stream's picture over its link; its own
        // other card's picture is its picture.
        'missing-picture-session-match': [went(2, 0, { media: null }), watched(1, 1), went(0, 2, { media: null })],
        'same-session-picture': [watched(2, 0, { media: null }), went(2, 0.5, { kind: 'stream' })],
    };
}
// Every case its own feed in one page (one page a width and a theme): each asks /api/case/<name>/feed.
const casesPage = () => {
    const all = cases();
    return page([], `<script>const CASES = ${JSON.stringify(all)};</script>`,
        Object.keys(all).map((name) => `<div class="case" id="case-${name}"></div><script>OpenVibeHome.feed(document.getElementById('case-${name}'), { frameBase: '/api/case/${name}', siteLines: false, views: false, aiHighlight: false });</script>`).join(''));
};
const page = (items, head = '', body = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feed</title><link rel="icon" href="data:,">
<script>localStorage.setItem('ov_display', JSON.stringify({ scheme: 'auto', at: Date.now() }));</script>
<script src="/shared/theme-loader.js"></script>
<style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:15px/1.5 system-ui}#feed{max-width:1200px;margin:12px auto;padding:0 8px}</style>
<script>
    const J = (data, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => data });
    window.fetch = (url) => { const c = /^\\/api\\/case\\/([a-z-]+)\\/feed\\?/.exec(String(url)); if (c) return J({ items: CASES[c[1]], next_cursor: null });
        return String(url).startsWith('/api/v1/feed?') ? J({ items: ${JSON.stringify(items)}, next_cursor: null }) : J({}, false, 404); };
</script>${head}
<script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script></head><body><div id="feed"></div>
${body || `<script>OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1', siteLines: false, views: false, aiHighlight: false, masonry: 300 });</script>`}
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/' && u.searchParams.get('cases')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(casesPage());
    }
    if (u.pathname === '/') {
        const people = (u.searchParams.get('people') || 'Alex').split(',');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(page(streams(Number(u.searchParams.get('n')) || 2, people)));
    }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

const readIn = (sel) => `(() => {
    const root = document.querySelector(${JSON.stringify(sel)});
    const card = root.querySelector('.ovfd-lives');
    const box = (el) => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: r.left, right: r.right, width: r.width, height: r.height }; };
    const src = (img) => (img.dataset.ovfdSrc || img.getAttribute('src') || '').split('?')[0];   // the file, not the size asked
    if (!card) return JSON.stringify({ card: null, posts: root.querySelectorAll('.ovfd-post').length, imgs: [...root.querySelectorAll('.ovfd-list img')].map(src) });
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
const READ = readIn('#feed');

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
            // The review's cases (12-28), each its own feed in one page.
            const R = 'https://openvibe.live/replay/', P = 'https://openvibe.media/t/first-';
            const cp = await h.openPage(browser, await browser.newContext(), { width, height: 1000, block: ['*openvibe.media*'] });
            await cp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
            await cp.goto(base + '?cases=1', { maxMs: 8000 });
            assert.ok(await until(cp, `[...document.querySelectorAll('.case')].every((x) => x.querySelector('.ovfd-lives'))`), `${width} px ${mode}: every case draws its card`);
            const drawn = {};
            for (const name of Object.keys(cases())) drawn[name] = JSON.parse(await cp.evaluate(readIn(`#case-${name}`)));
            await cp.close();
            const oneCard = (name, { title, img, hero, chips }) => {
                const got = drawn[name], where = `${width} px ${mode} ${name}`;
                assert.ok(got.card && got.hero, `${where}: one person's card with one picture (${JSON.stringify(got)})`);
                assert.strictEqual(got.title, title, `${where}: the heading counts each stream once`);
                assert.deepStrictEqual(got.imgs, img ? [P + img] : [], `${where}: the picture is the newest stream's own, or the site's art`);
                assert.strictEqual(got.hero.href, R + hero, `${where}: the picture opens the newest stream`);
                assert.deepStrictEqual(got.chips.map((c) => c.href), chips.map((n) => R + n), `${where}: a chip for each other stream, newest first`);
                assert.strictEqual(got.strip, 0, `${where}: no row of pictures`);
                // One stream alone shows its whole picture (12-28: the strip cut a face in half); several stay low.
                const ratio = got.hero.width / got.hero.height;
                assert.ok(chips.length ? ratio > 3.9 : Math.abs(ratio - 16 / 9) < 0.05, `${where}: ${chips.length ? 'a low picture over the chips' : 'the whole picture'} (${ratio.toFixed(2)})`);
            };
            oneCard('mixed-unpaired-kind', { title: 'Alex went live twice', img: '2.jpg', hero: 2, chips: [1] });
            oneCard('mixed-unpaired-kind-reversed', { title: 'Alex went live twice', img: '2.jpg', hero: 2, chips: [1] });
            oneCard('same-session-live', { title: 'Alex went live', img: '3.jpg', hero: 3, chips: [] });
            oneCard('same-session-stream', { title: 'Alex went live', img: '3.jpg', hero: 3, chips: [] });
            oneCard('same-person-different-name', { title: 'Alex went live twice', img: '2.jpg', hero: 2, chips: [1] });
            oneCard('missing-picture-session-match', { title: 'Alex went live 3 times', img: '', hero: 2, chips: [1, 0] });
            oneCard('same-session-picture', { title: 'Alex went live', img: '2.jpg', hero: 2, chips: [] });
            const alike = drawn['same-label-distinct-people'];
            assert.ok(alike.card && !alike.hero && !alike.chips.length, `${width} px ${mode}: two people who show one name are two people (${JSON.stringify(alike)})`);
            assert.deepStrictEqual(alike.imgs, [P + '2.jpg', P + '1.jpg'], `${width} px ${mode}: each one's picture`);
            assert.deepStrictEqual(alike.pills, ['Alex', 'Alex'], `${width} px ${mode}: and a chip each`);
        }
        console.log('feed-one-picture-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
