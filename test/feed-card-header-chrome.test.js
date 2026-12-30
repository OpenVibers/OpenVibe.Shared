'use strict';
const serveCss = require('./helpers/serve-css');
// Ask 44 (the owner, 12-19, on openvibe.network/feed): "every card names the site and the title in ONE order everywhere,
// app names without the OpenVibe. prefix where the mark already says it, and air between the header and the icons"
// (OpenVibe.Design rules one-feed-card-header and heading-icon-gap). In real Chrome, with navbar.js, at 390 and 1280 px,
// dark and light, over a card of every kind the feed draws (a person's, a site's own, a run, a line row, a group):
//   - the title first, then a line that starts with the site's chip, then the time, then the rest. Before: a quest, a
//     member, a chat or an update row said what happened, then the site, with the time apart at the end; a wiki page, an
//     event and a went-live row named no site; a job or a post said "Jobs" or "Post" before its time; the Rundown "about
//     Alex" before its time;
//   - a chip with the OV mark says the short name (Live), the whole name as its tooltip; a chip with no mark (beside the
//     site's own face) keeps OpenVibe.Deals. Before: OpenVibe.Live beside the mark wherever the card was wide;
//   - 12 px between a card's face or tile and its words (it was 11 on cards, 12 on rows);
//   - no sideways scroll.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-card-header-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
// The feed draws a day line where the local day changes, and a day line ends a run of go-lives or updates, so every
// item sits in one local day whatever the clock says: in the half hour after midnight they are dated just before it
// (12-29: CI at 00:22 UTC put the two go-lives either side of midnight and they never folded).
const NOW = (() => {
    const now = Date.now(), d = new Date(now);
    const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return now - midnight < 30 * 60e3 ? midnight - 60e3 : now;
})();
const at = (m) => new Date(NOW - m * 60e3).toISOString();
const pic = (n) => ({ thumb: `https://first-frame.invalid/${n}.jpg` });
const person = (name) => ({ name, avatar: null, level: 2 });
const items = [
    { id: 'f:live:stream:1', kind: 'live', live_now: true, url: 'https://openvibe.live/bo', title: 'Bo went live: Late night build', at: at(1), site: 'live', site_name: 'Live', actor: person('Bo'), media: pic('live-1'), counts: { viewers: 3 } },
    { id: 'f:community:post:2', kind: 'post', url: 'https://openvibe.community/t/2', title: 'Free invite codes', text: 'Ten left.', at: at(2), site: 'community', site_name: 'Community', actor: person('Cy'), counts: { views: 4 } },
    { id: 'f:community:post:3', kind: 'post', url: 'https://openvibe.community/t/3', title: 'Go live from a browser tab', text: 'No app needed.', at: at(3), site: 'community', site_name: 'Community', label: 'Community', counts: { views: 2 } },
    { id: 'f:live:video:4', kind: 'video', url: 'https://openvibe.video/v/4', title: 'Recording: Night owl mode', at: at(4), site: 'video', site_name: 'Video', actor: person('Di'), media: { ...pic('vod-4'), length: 1800 }, counts: { views: 1 } },
    { id: 'f:live:stream:41', kind: 'stream', url: 'https://openvibe.live/replay/41', title: 'Mo went live: Cooking with the cat', at: at(4.5), site: 'live', site_name: 'Live', actor: person('Mo'), media: pic('first-41'), counts: { views: 3 } },
    { id: 'f:quest:quest:5', kind: 'quest', url: 'https://openvibe.quest/', title: 'Finished a quest: Regular Broadcaster', at: at(5), site: 'quest', site_name: 'Quest', actor: person('Ed'), counts: { views: 0 } },
    { id: 'f:live:clip:6', kind: 'clip', url: 'https://openvibe.video/c/6', title: 'The minute it worked', at: at(6), site: 'video', site_name: 'Video', actor: person('Fa'), media: { ...pic('clip-6'), length: 40 }, counts: { views: 2 } },
    { id: 'g:deals-run-7', kind: 'deal', url: 'https://openvibe.deals/', title: '12 new deals this hour', at: at(7), site: 'deals', site_name: 'Deals', label: 'Deals', counts: { views: 9 }, group: { items: [
        { id: 'f:deals:deal:71', kind: 'deal', url: 'https://openvibe.deals/d/71', title: 'Trail shoes', at: at(7), site: 'deals', site_name: 'Deals' },
        { id: 'f:deals:deal:72', kind: 'deal', url: 'https://openvibe.deals/d/72', title: 'A warm hat', at: at(8), site: 'deals', site_name: 'Deals' },
    ] } },
    { id: 'f:report:report:8', kind: 'report', url: 'https://openvibe.report/', title: 'OpenVibe right now', text: 'people online together', at: at(9), site: 'report', site_name: 'Report', label: 'Report', counts: { people: 26 } },
    { id: 'f:work:job:9', kind: 'work', url: 'https://openvibe.work/jobs/9', title: 'Technical Consultant', text: 'Remote.', at: at(10), site: 'work', site_name: 'Work', label: 'Work', counts: { views: 0 } },
    { id: 'f:tools:update:10', kind: 'update', url: 'https://read.openvibe.tools/', title: 'Read: a cleaner page', text: 'Faster.', at: at(11), site: 'tools', site_name: 'Tools', counts: { views: 0 } },
    { id: 'f:live:rundown:11', kind: 'rundown', url: 'https://openvibe.live/rundown/11', title: 'Rundown: Robot audio testing', at: at(12), site: 'live', site_name: 'Live', actor: person('Gu'), media: pic('rd-11'), counts: { views: 1 } },
    { id: 'f:community:paste:12', kind: 'paste', url: 'https://openvibe.community/p/12', title: 'A night of blind drawing', at: at(13), site: 'community', site_name: 'Community', label: 'Community' },
    { id: 'f:network:member:13', kind: 'member', url: 'https://openvibe.network/stats', title: '7 people joined today', text: '7 people joined today', at: at(14), site: 'network', site_name: 'Network' },
    { id: 'f:chat:room:14', kind: 'chat', url: 'https://openvibe.chat/r/general', title: 'A busy hour in #general', at: at(15), site: 'chat', site_name: 'Chat' },
    { id: 'f:wiki:page:15', kind: 'wiki', url: 'https://openvibe.wiki/w/openvibe/link', title: 'OpenVibe.Link', at: at(16), site: 'wiki', site_name: 'Wiki', actor: person('Ha') },
    { id: 'f:today:event:16', kind: 'event', url: 'https://openvibe.today/', title: '12 new events this hour', at: at(17), site: 'today', site_name: 'Today' },
    { id: 'f:network:pic:17', kind: 'pic', url: 'https://openvibe.network/@io', title: 'Io added a profile picture', at: at(18), site: 'network', site_name: 'Network', actor: person('Io'), media: pic('pic-17') },
    { id: 'f:meme:meme:18', kind: 'meme', url: 'https://openvibe.meme/m/18', title: 'Power is a weapon', at: at(19), site: 'meme', site_name: 'Meme', label: 'Meme', media: pic('meme-18') },
    { id: 'f:games:game:19', kind: 'game', url: 'https://openvibe.games/g/19', title: 'Unlocked First Visit', at: at(20), site: 'games', site_name: 'Games', actor: person('Jo') },
    { id: 'f:space:space:20', kind: 'space', url: 'https://openvibe.space/s/20', title: 'Jo made a space', at: at(21), site: 'space', site_name: 'Space', actor: person('Jo') },
    // Back-to-back go-lives that are over fold into one card of faces.
    { id: 'f:live:stream:21', kind: 'stream', url: 'https://openvibe.live/replay/21', title: 'Ka went live', at: at(22), site: 'live', site_name: 'Live', actor: person('Ka') },
    { id: 'f:live:stream:22', kind: 'stream', url: 'https://openvibe.live/replay/22', title: 'Lu went live', at: at(23), site: 'live', site_name: 'Live', actor: person('Lu') },
    // A site's updates in a row fold into one card of rows.
    ...[1, 2, 3].map((n) => ({ id: `f:design:update:3${n}`, kind: 'update', url: `https://openvibe.design/changes/${n}`, title: `Change ${n}`, at: at(24 + n), site: 'design', site_name: 'Design' })),
];
const KINDS = ['live', 'post', 'video', 'quest', 'clip', 'deal', 'report', 'work', 'update', 'rundown', 'paste', 'member', 'chat', 'wiki', 'event', 'pic', 'meme', 'game', 'space', 'stream'];
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Feed</title><link rel="icon" href="data:,">
<script>localStorage.setItem('ov_display', JSON.stringify({ scheme: 'auto', at: Date.now() }));</script>
<script src="/shared/theme-loader.js"></script>
<style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:15px/1.5 system-ui}#feed{max-width:1200px;margin:12px auto;padding:0 8px}</style>
<script>
    const J = (data, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => data });
    window.fetch = (url) => String(url).startsWith('/api/v1/feed?') ? J({ items: ${JSON.stringify(items)}, next_cursor: null }) : J({}, false, 404);
</script>
<script src="/shared/navbar.js"></script></head><body><div id="navbar-mount"></div><div id="feed"></div>
<script>OpenVibeNavbar.init({ service: 'network', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });</script>
<script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script>
<script>OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1', siteLines: false, masonry: 300 });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

// Each card's header line, read as the reader sees it: the site's chip, the time, the words, in the order they show.
// A card far below the screen is not drawn until it comes near (content-visibility: auto), and its innerText is empty
// until then; so each card is brought onto the screen and read once Chrome draws its contents (a frame or two).
const READ = `(async () => {
    const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
    const frame = () => new Promise((ok) => requestAnimationFrame(() => ok()));
    const cards = [...document.querySelectorAll('.ovfd-list > *')].filter((x) => !x.matches('.ovfd-day, .ovfd-sec, .ovfd-section'));
    const sideways = document.documentElement.scrollWidth - innerWidth;
    const read = [];
    for (const card of cards) {
        card.scrollIntoView({ block: 'center' });
        const inside = card.firstElementChild || card;
        for (let n = 0; n < 60 && !inside.checkVisibility({ contentVisibilityAuto: true }); n++) await frame();
        await frame();
        read.push(readCard(card));
    }
    return JSON.stringify({ theme: document.documentElement.getAttribute('data-theme-mode'), sideways, cards: read });
    function readCard(card) {
        const kind = card.matches('.ovfd-aiwork, :has(> .ovfd-aiwork)') ? 'aiwork' : card.querySelector('.ovfd-lives') ? 'lives' : card.querySelector('.ovfd-ups, .ovfd-updates') ? 'updates'
            : ((card.className.match(/ovfd-k-([a-z]+)/) || [])[1] || ((card.querySelector('[class*="ovfd-k-"]') || {}).className || '').match(/ovfd-k-([a-z]+)/)?.[1] || card.className);
        const line = [...card.querySelectorAll('small')].find((s) => s.querySelector('.ov-site-chip, .ovfd-brand'));
        const order = [];
        const put = (t) => { if (order[order.length - 1] !== t) order.push(t); };
        if (line) {
            const walk = (n) => {
                if (n.nodeType === 3) { if (/[\\p{L}\\p{N}]/u.test(n.textContent) && n.parentElement && shown(n.parentElement)) put('words'); return; }
                if (n.nodeType !== 1 || !shown(n) || n.matches('.ovfd-act-views, .ovfd-views, .ovfd-lvl')) return;
                if (n.matches('.ov-site-chip, .ovfd-brand')) { put('site'); return; }
                if (n.matches('time.ovh-ago')) { put('time'); return; }
                n.childNodes.forEach(walk);
            };
            line.childNodes.forEach(walk);
        }
        const chip = line && line.querySelector('.ov-site-chip');
        const face = card.querySelector('.ovfd-head, .ovfd-act');
        let gap = null;
        if (face) {
            const a = face.firstElementChild, b = face.matches('.ovfd-act') ? face.querySelector('.ovfd-act-txt') : face.children[1];
            if (a && b) gap = Math.round(b.getBoundingClientRect().left - a.getBoundingClientRect().right);
        }
        return { kind, order, gap, chip: chip ? { text: chip.innerText.replace(/\\s+/g, ''), title: chip.title, mark: !!chip.querySelector('.ov-mark') } : null };
    }
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-head-')) });
    try {
        for (const mode of ['dark', 'light']) for (const width of [390, 1280]) {
            const where = `${width} px ${mode}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 1200 });
            const errors = [];
            p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
            await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: mode }] });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
            let ready = false;
            for (let n = 0; n < 120 && !ready; n++) { ready = await p.evaluate(`document.querySelectorAll('.ovfd-list > *').length >= 20`); if (!ready) await new Promise((ok) => setTimeout(ok, 50)); }
            assert.ok(ready, `${where}: the cards come`);
            await new Promise((ok) => setTimeout(ok, 300));
            const got = JSON.parse(await p.evaluate(READ));
            assert.strictEqual(got.theme, mode, `${where}: the page is ${mode}`);
            assert.ok(got.sideways <= 0, `${where}: no sideways scroll (${got.sideways} px)`);
            const kinds = new Set(got.cards.map((c) => c.kind));
            for (const k of KINDS) assert.ok(kinds.has(k), `${where}: a ${k} card is drawn (${[...kinds]})`);
            assert.ok(kinds.has('lives') && kinds.has('updates'), `${where}: and the folded go-lives and updates (${[...kinds]})`);
            assert.ok(got.cards.length >= 23, `${where}: ${got.cards.length} cards`);
            for (const c of got.cards) {
                const say = `${where}, ${c.kind}: ${JSON.stringify(c)}`;
                // One order: the site's chip first on the line under the title, then the time, then the rest.
                assert.strictEqual(c.order[0], 'site', `every card names its site first under its title: ${say}`);
                if (c.order.includes('time')) assert.strictEqual(c.order[1], 'time', `then the time: ${say}`);
                // The mark says OpenVibe: beside it the short name; without it, the whole name.
                if (c.chip && c.chip.mark) {
                    assert.ok(c.chip.text && !/OpenVibe\./.test(c.chip.text), `beside the mark, no "OpenVibe." again: ${say}`);
                    assert.ok(/OpenVibe\./.test(c.chip.title), `the whole name is its tooltip: ${say}`);
                } else if (c.chip) assert.ok(/^OpenVibe\./.test(c.chip.text), `a chip without the mark says the whole name: ${say}`);
                // Air: 12 px between a face or tile and its words.
                if (c.gap !== null && c.kind !== 'aiwork' && c.kind !== 'lives') assert.strictEqual(c.gap, 12, `12 px between the icon and the words: ${say}`);
            }
            assert.ok(got.cards.filter((c) => c.chip && c.chip.mark).length >= 8, `${where}: chips with the mark are checked`);
            assert.ok(got.cards.filter((c) => c.chip && !c.chip.mark).length >= 4, `${where}: chips without it are checked`);
            assert.deepStrictEqual(errors, [], `${where}: no page errors`);
            await p.close();
        }
        console.log('feed-card-header-chrome: one header order, short names beside the mark and 12 px of air, on every kind at 390/1280, dark and light');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
