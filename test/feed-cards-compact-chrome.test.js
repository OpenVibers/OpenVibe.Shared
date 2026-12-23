'use strict';
const serveCss = require('./helpers/serve-css');
// The feed's runs and numbers in a narrow column (4.438.0; the owner's shot of Live's home feed, 12-15: "OpenVibe right
// now" reorganized, "Alex posted 2 videos" compacter, no "…" cuts). In a real headless Chrome, a 280 px feed:
//   - a run of videos is its pictures two a row, each with its length, no large first picture and no rows repeating it;
//     titles all the same are said once; pointing at the second picture points the card's link at the second video;
//   - the day's numbers are one column of rows (heading and words left, number right) and the head shows Report's mark
//     once;
//   - a run of deals is one column with each name on up to two lines, not "Ne…".
//   node test/feed-cards-compact-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-cards-compact-chrome: skipped'); process.exit(0); }
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const SUBJECT = 'usr_01KKT9AC60KM7CRTB3WN1Z8P56';
const alex = { name: 'Alex', handle: 'alex', level: 4, avatar: null };
// The thumbs point at openvibe.media, which the test page does not reach: the reel draws the site's art in their place.
const thumb = (n) => `https://openvibe.media/t/vod-${n}.jpg`;
const items = [
    { id: 'f:live:video:9', kind: 'video', url: 'https://openvibe.video/watch?v=one', title: 'Alex posted 2 videos', at: at(30), site: 'live', site_name: 'Live',
        subject: SUBJECT, actor: alex, media: { thumb: thumb(1), ratio: 1.78, length: 5117 }, counts: { people: 2 },
        group: { count: 2, items: [
            { id: 'a', url: 'https://openvibe.video/watch?v=one', title: 'Recording: Cat', media: { thumb: thumb(1), length: 5117 } },
            { id: 'b', url: 'https://openvibe.video/watch?v=two', title: 'Recording: Cat', media: { thumb: thumb(2), length: 687 } },
        ] } },
    { id: 'r1', kind: 'report', url: 'https://openvibe.report/a', title: 'Bots today: 288k requests, 41% of all requests', at: at(40), site: 'report', site_name: 'Report', actor: null, counts: { people: 288000 } },
    { id: 'r2', kind: 'report', url: 'https://openvibe.report/b', title: 'Most at once today: 31 people online together', at: at(41), site: 'report', site_name: 'Report', actor: null, counts: { people: 31 } },
    { id: 'r3', kind: 'report', url: 'https://openvibe.report/c', title: 'Page views, 30 days: 572k · 59 sites open', at: at(42), site: 'report', site_name: 'Report', actor: null, trend: { direction: 'up', pct: 42 } },
    { id: 'm1', kind: 'member', url: 'https://openvibe.network/stats', title: '3 people joined today', text: '520 people on OpenVibe so far', at: at(45), site: 'network', site_name: 'Network', actor: null, counts: {} },
    { id: 'd1', kind: 'deal', url: 'https://openvibe.deals/x', title: '166 new deals this hour', at: at(50), site: 'deals', site_name: 'Deals', actor: null,
        group: { count: 166, items: [
            { id: 'd-a', url: 'https://openvibe.deals/a', title: 'New Era Chiefs 3067 Pullover Hoodie', price: { amount: 49, currency: 'USD' }, was: 80 },
            { id: 'd-b', url: 'https://openvibe.deals/b', title: 'New Era Warriors Oversize T-Shirt', price: { amount: 20, currency: 'USD' } },
        ] } },
];
const page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="feed" style="width:280px"></div><script>
    window.fetch = (url) => Promise.resolve(String(url).startsWith('https://openvibe.network/api/frame/feed?')
        ? { ok: true, json: async () => ({ items: ${JSON.stringify(items)} }) } : { ok: false, json: async () => ({}) });
    </script><script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script><script>
    OpenVibeHome.feed(document.getElementById('feed'), { glimpse: 8, siteLines: false });
    </script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/shared/ov-home.js' || req.url === '/shared/ov-mark.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', req.url.slice('/shared/'.length)))); }
    if (req.url === '/shared/items.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end('window.OpenVibeItems = { decorate() { return 0; } };'); }
    if (req.url === '/shared/items.css') { res.writeHead(200, { 'Content-Type': 'text/css' }); return res.end(''); }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-compact-')) });
    const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
    const wait = async (expr, tries = 100) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
    try {
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        assert.ok(await wait("!!document.querySelector('.ovfd-reel') && !!document.querySelector('.ovfd-pulse') && !!document.querySelector('.ovfd-group.is-deals')"), 'the run, the numbers and the deals come');
        const got = await p.evaluate(`(() => {
            const card = document.querySelector('.ovfd-reel').closest('.ovfd-card');
            const tiles = [...card.querySelectorAll('.ovfd-reel-i')];
            const before = card.href;
            tiles[1].dispatchEvent(new PointerEvent('pointerenter'));
            const pointed = card.href;
            tiles[1].dispatchEvent(new PointerEvent('pointerleave'));
            const back = card.href;
            const pulse = document.querySelector('.ovfd-pulse');
            const member = document.querySelector('.ovfd-k-member > .ovfd-act');
            const grid = getComputedStyle(pulse.querySelector('.ovfd-pulse-grid')).gridTemplateColumns.split(' ').length;
            const cell = pulse.querySelector('.ovfd-pulse-c');
            const n = cell.querySelector('.ovfd-pulse-n').getBoundingClientRect(), hd = cell.querySelector('.ovfd-pulse-h').getBoundingClientRect();
            const deals = document.querySelector('.ovfd-group.is-deals');
            const dn = getComputedStyle(deals.querySelector('.ovfd-group-n'));
            return {
                tiles: tiles.length, hero: !!card.querySelector('.ovfd-media'), rows: !!card.querySelector('.ovfd-group'),
                lens: tiles.map((t) => (t.querySelector('.ovfd-len') || {}).textContent || ''),
                same: (card.querySelector('.ovfd-reel-same') || {}).textContent || '', tileTitles: card.querySelectorAll('.ovfd-reel-t').length,
                before, pointed, back,
                grid, numberRight: n.left > hd.right - 4, headIcons: pulse.querySelectorAll('.ovfd-who small .ov-icon, .ovfd-who small svg').length,
                dealCols: getComputedStyle(deals).gridTemplateColumns.split(' ').length, dealWrap: dn.whiteSpace, dealLines: dn.webkitLineClamp,
                pulseHref: pulse.getAttribute('href'),
                memberText: member ? member.querySelector('.ovfd-act-mt').textContent : '', memberHref: member ? member.getAttribute('href') : '',
            };
        })()`);
        assert.strictEqual(got.tiles, 2, 'both videos are pictures');
        assert.strictEqual(got.hero, false, 'no large first picture');
        assert.strictEqual(got.rows, false, 'no rows repeating them');
        assert.deepStrictEqual(got.lens, ['1:25:17', '11:27'], 'each with its length');
        assert.strictEqual(got.same, 'Recording: Cat', 'the shared title once');
        assert.strictEqual(got.tileTitles, 0, 'not under each picture');
        assert.ok(/v=one$/.test(got.before) && /v=two$/.test(got.pointed) && /v=one$/.test(got.back), `pointing at the second points the link at it: ${got.before} ${got.pointed} ${got.back}`);
        assert.strictEqual(got.grid, 1, 'the numbers are one column in a narrow card');
        assert.ok(got.numberRight, 'the number sits right of its heading');
        assert.strictEqual(got.headIcons, 0, "the head's line does not repeat Report's mark");
        assert.strictEqual(got.dealCols, 1, 'the deals are one column in a narrow card');
        assert.strictEqual(got.dealWrap, 'normal', 'a deal name wraps');
        assert.strictEqual(String(got.dealLines), '2', 'up to two lines, not cut on one');
        assert.strictEqual(got.pulseHref, 'https://openvibe.report/a', 'the pulse links to the top report');
        assert.ok(got.memberText.includes('Report'), `the text-only member row names Report: ${got.memberText}`);
        assert.strictEqual(got.memberHref, 'https://openvibe.network/stats', 'the member row keeps its own destination');
        await p.evaluate(`(() => {
            const d = document.createElement('div'); d.id = 'fallback-feed'; d.style.width = '280px'; document.body.appendChild(d);
            window.fetch = () => Promise.resolve({ ok: true, json: async () => ({ items: [
                { id: 'fallback-r1', kind: 'report', url: 'javascript:alert(1)', title: 'Bots today: 5 requests', at: new Date().toISOString(), site: 'report', site_name: 'Report', actor: null, counts: { people: 5 } },
                { id: 'fallback-r2', kind: 'report', url: 'not a url', title: 'Most at once today: 2 people', at: new Date().toISOString(), site: 'report', site_name: 'Report', actor: null, counts: { people: 2 } },
            ], next_cursor: null }) });
            OpenVibeHome.feed(d, { frameBase: '/api/v1', glimpse: 8, siteLines: false });
            return 1;
        })()`);
        assert.ok(await wait("!!document.querySelector('#fallback-feed .ovfd-pulse')"), 'the fallback pulse comes');
        assert.strictEqual(await p.evaluate("document.querySelector('#fallback-feed .ovfd-pulse').getAttribute('href')"), 'https://openvibe.report', 'an unsafe pulse url falls back to OpenVibe.Report');
        console.log('feed-cards-compact-chrome: a run of videos as pictures, the numbers as rows, deals one column, in 280 px');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
