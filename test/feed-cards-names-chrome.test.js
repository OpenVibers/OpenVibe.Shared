'use strict';
const serveCss = require('./helpers/serve-css');
// The feed's people and streams (4.438.0; the owner's shot of Live's home feed, 12-15): "add name effects to everything in
// feed across all websites and also the feed seen within the navbar menu, same universal … shared system"; "no need for
// the lowercase '@alex' under … have it use/read their display name formatting"; "icon is too tiny … using lil OV logo
// icon … went OV Live"; "put time separate from the streamed text"; "avoid '...' truncation"; "2 people what?".
// In a real headless Chrome, a page that never loaded items.js and passes no o.sibling (as Live's home does):
//   - items.js and items.css come from beside ov-home.js, once, and decorate the names that carry a subject;
//   - a card's head is the name as set (its @handle the tooltip), then the site and the time: no "@alex" line, no stray "·";
//   - a stream reads "Alex went live" with the OV mark, its time apart, and nothing cut with "…";
//   - a video's people say "watched".
//   node test/feed-cards-names-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-cards-names-chrome: skipped'); process.exit(0); }
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const SUBJECT = 'usr_01KKT9AC60KM7CRTB3WN1Z8P56';
const alex = { name: 'Alex', handle: 'alex', level: 4, avatar: null };
const items = [
    { id: 'f:live:video:1', kind: 'video', url: 'https://openvibe.live/vod/1', title: 'Recording: Rip', at: at(12), site: 'live', site_name: 'Live',
        subject: SUBJECT, actor: alex, media: null, counts: { views: 2, people: 2 } },
    { id: 'f:live:stream:2', kind: 'stream', url: 'https://openvibe.live/@alex', title: 'A very long stream title about cooking dinner with the cat watching from the counter', at: at(14), site: 'live', site_name: 'Live',
        subject: SUBJECT, actor: alex, media: null, counts: { views: 2 } },
];
const page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="feed" style="width:280px"></div><script>
    window.fetch = (url) => Promise.resolve(String(url).startsWith('https://openvibe.network/api/frame/feed?')
        ? { ok: true, json: async () => ({ items: ${JSON.stringify(items)} }) } : { ok: false, json: async () => ({}) });
    </script><script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script><script>
    OpenVibeHome.feed(document.getElementById('feed'), { glimpse: 4, siteLines: false });
    </script>`;
let itemsAsked = 0, cssAsked = 0;
const server = http.createServer((req, res) => {
    if (req.url === '/shared/ov-home.js' || req.url === '/shared/ov-mark.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', req.url.slice(8)))); }
    if (req.url === '/shared/items.js') {
        itemsAsked++;
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        return res.end("window.OpenVibeItems = { decorate(n) { n.querySelectorAll('[data-ov-subject]').forEach((el) => el.classList.add('was-dressed')); return 1; } };");
    }
    if (req.url === '/shared/items.css') { cssAsked++; res.writeHead(200, { 'Content-Type': 'text/css' }); return res.end(''); }
    if (serveCss(req, res)) return;
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-names-')) });
    const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
    const wait = async (expr, tries = 100) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
    try {
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        assert.ok(await wait("document.querySelectorAll('.ovfd-list > *').length >= 2"), 'the cards come');
        assert.ok(await wait("!!document.querySelector('.ovfd-name.was-dressed')"), 'items.js came from beside ov-home.js and dressed the names');
        assert.strictEqual(itemsAsked, 1, 'once');
        assert.strictEqual(cssAsked, 1, 'with items.css');
        const got = await p.evaluate(`(() => {
            const card = document.querySelector('.ovfd-k-video');
            const name = card.querySelector('.ovfd-name');
            const meta = card.querySelector('.ovfd-who small');
            // 4.456.0: a stream is a picture card (its first frame, or the site's art until there is one), not a line.
            const stream = document.querySelector('.ovfd-card.ovfd-k-stream');
            const title = stream.querySelector('.ovfd-title');
            const cs = getComputedStyle(title);
            const shown = (el) => [...el.childNodes].map((n) => n.nodeType === 3 ? n.textContent : (getComputedStyle(n).display === 'none' ? '' : n.innerText)).join('').replace(/\\s+/g, ' ').trim();
            return {
                name: name.textContent, tip: name.title, subject: name.getAttribute('data-ov-subject'),
                meta: shown(meta), handleLine: /@alex/.test(meta.textContent),
                title: title.textContent, art: !!stream.querySelector('.ovfd-media.is-empty .ovfd-art'),
                streamMeta: shown(stream.querySelector('.ovfd-who small')), cut: cs.textOverflow === 'ellipsis' || cs.whiteSpace === 'nowrap',
                row: [...stream.closest('.ovfd-post').querySelectorAll('.ovfd-acts > *')].map((b) => b.classList.contains('ovfd-like') ? 'like' : b.classList.contains('ovfd-reply') ? 'reply' : b.classList.contains('ovfd-views') ? 'views' : b.getAttribute('aria-label')),
                people: (card.querySelector('.ovfd-counts [aria-label]') || {}).getAttribute ? card.querySelector('.ovfd-counts [aria-label]').getAttribute('aria-label') : '',
            };
        })()`);
        assert.strictEqual(got.name, 'Alex', 'the name as set');
        assert.strictEqual(got.tip, '@alex', 'the @handle is its tooltip');
        assert.strictEqual(got.subject, SUBJECT);
        assert.strictEqual(got.handleLine, false, 'no second line with the @handle');
        assert.ok(/^(?:Live|OpenVibe\.Live)?\s*(?:· )?\d+ min ago$/.test(got.meta), `the head's line is the site and when, with no stray separator: "${got.meta}"`);
        assert.strictEqual(got.title, items[1].title, 'the stream is a card with its title (no "went live" line)');
        assert.ok(got.art, "with the site's art where its first frame is not there yet");
        assert.ok(/\d+ min ago$/.test(got.streamMeta), `and its site and time: "${got.streamMeta}"`);
        assert.deepStrictEqual(got.row, ['views', 'reply', 'like', 'Share'], 'views, reply, like and share under it');
        assert.strictEqual(got.cut, false, 'nothing cut with an ellipsis');
        assert.strictEqual(got.people, '2 watched', 'a video says what its people did');
        console.log('feed-cards-names-chrome: dressed names from beside ov-home.js, no @handle line, a stream card, watched');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
