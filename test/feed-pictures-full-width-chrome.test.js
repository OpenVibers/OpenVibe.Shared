'use strict';
const serveCss = require('./helpers/serve-css');
// Ask 52 (the owner, 12-19): a picture in the feed fills the whole width of its card, edge to edge, with no bars of card
// at its sides, portrait pictures included, and it does not jump when it loads (its place is kept by aspect-ratio).
// In a real headless Chrome at 390, 768 and 1280 px, over 36 cards of every kind and shape:
//   - each card's picture is as wide as the card you see (the post around it) and starts at its left edge;
//   - the picture inside covers the whole frame (no bars inside it either, portrait or panorama);
//   - the frame has its height before the picture arrives, and the same height after;
//   - the page never scrolls sideways.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-pictures-full-width-chrome: skipped'); process.exit(0); }
const SHAPES = { land: [1280, 720], square: [800, 800], portrait: [720, 1280], tall: [900, 1200], pano: [1800, 600], wide: [1200, 630] };
const KINDS = ['video', 'clip', 'pic', 'meme', 'post', 'update', 'live', 'stream', 'deal', 'rundown', 'article', 'game'];
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const items = [];
for (let i = 0; i < 36; i++) {
    const kind = KINDS[i % KINDS.length];
    const shape = Object.keys(SHAPES)[i % 6];
    const [w, ht] = SHAPES[shape];
    // A third of them say no ratio, so the card guesses one and the picture is cropped into it.
    items.push({ id: `f:video:${kind}:${i}`, kind, live_now: kind === 'live', url: `https://openvibe.video/watch?v=${i}`, title: `${kind} ${shape}`,
        text: 'A few words.', at: at(i + 1), site: 'video', site_name: 'Video', actor: { name: `Ada ${i}` },
        media: { thumb: `https://pics.test/${shape}.svg?n=${i}`, ...(i % 3 ? { ratio: w / ht } : {}) }, counts: { views: 2 } });
}
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-home.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'))); }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="feed"></div><script>
    navigator.sendBeacon = () => true;
    const J = (data, ok = true) => Promise.resolve({ ok, json: async () => data });
    window.fetch = (url) => { const u = String(url);
      if (u.includes('/feed/examples')) return J({ examples: [] });
      if (u.startsWith('/api/v1/feed?')) return J({ items: ${JSON.stringify(items)}, next_cursor: null });
      return J({}, false);
    };
    </script><script src="/ov-home.js"></script><script>
    OpenVibeHome.feed(document.getElementById('feed'), { frameBase: '/api/v1' });
    </script>`);
});
// Each card's picture, measured against the card a person sees (the post around it, or the card alone).
const MEASURE = `[...document.querySelectorAll('.ovfd-card > .ovfd-media')].map((b) => {
    const card = (b.closest('.ovfd-post') || b.closest('.ovfd-card')).getBoundingClientRect();
    const r = b.getBoundingClientRect();
    const img = b.querySelector('img');
    const i = img && img.getBoundingClientRect();
    return { id: b.closest('[data-feed-id]') ? b.closest('[data-feed-id]').dataset.feedId : '?', cardL: card.left, cardW: card.width, l: r.left, w: r.width, h: r.height,
        imgW: i ? i.width : 0, imgH: i ? i.height : 0, fit: img ? getComputedStyle(img).objectFit : '', nw: img ? img.naturalWidth : 0, nh: img ? img.naturalHeight : 0 };
})`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-full-')) });
    const context = await browser.newContext();
    try {
        for (const width of [390, 768, 1280]) {
            const page = await h.openPage(browser, context, { width, height: 900 });
            // The pictures come from https://pics.test, held back until the empty frames are measured.
            const held = [];
            let open = false;
            const give = (p) => {
                const [w, ht] = SHAPES[path.basename(new URL(p.request.url).pathname, '.svg')];
                const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ht}"><rect width="100%" height="100%" fill="#c33"/></svg>`;
                return page.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'image/svg+xml' }], body: Buffer.from(svg).toString('base64') }).catch(() => {});
            };
            page.on('Fetch.requestPaused', (p) => { if (open) give(p); else held.push(p); });
            await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://pics.test/*' }] });
            const wait = async (expr, tries = 120) => { for (let n = 0; n < tries; n++) { if (await page.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
            try {
                await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
                assert.ok(await wait(`document.querySelectorAll('.ovfd-card > .ovfd-media').length >= 30`), `${width}: 30 or more cards with a picture`);
                const before = await page.evaluate(MEASURE);
                assert.ok(before.every((m) => m.nw === 0), `${width}: no picture has arrived yet`);
                open = true;
                held.splice(0).forEach(give);
                // Down the page and back, so every lazy picture is asked for and drawn.
                await page.evaluate(`(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 500) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } scrollTo(0, 0); })()`);
                assert.ok(await wait(`[...document.querySelectorAll('.ovfd-card > .ovfd-media img')].every((i) => i.complete && i.naturalWidth > 0)`), `${width}: every picture loads`);
                const after = await page.evaluate(MEASURE);
                assert.strictEqual(after.length, before.length, `${width}: the same cards`);
                for (const [n, m] of after.entries()) {
                    const was = before[n];
                    assert.ok(Math.abs(m.w - m.cardW) <= 1, `${width}: ${m.id}'s picture is as wide as its card (${m.w} of ${m.cardW} px)`);
                    assert.ok(Math.abs(m.l - m.cardL) <= 1, `${width}: ${m.id}'s picture starts at its card's left edge (${m.l - m.cardL} px in)`);
                    assert.ok(Math.abs(m.imgW - m.w) <= 1 && Math.abs(m.imgH - m.h) <= 1 && m.fit === 'cover', `${width}: ${m.id}'s picture covers its frame (${m.imgW}x${m.imgH} in ${m.w}x${m.h}, ${m.fit})`);
                    assert.ok(was.id === m.id && Math.abs(was.h - m.h) <= 1 && was.h > 100, `${width}: ${m.id} keeps its place while it loads (${was.h} -> ${m.h} px)`);
                }
                assert.ok(after.some((m) => m.nh > m.nw), `${width}: portrait pictures are among them`);
                assert.ok(await page.evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`), `${width}: no sideways scroll`);
            } finally { await page.close(); }
        }
        console.log('feed-pictures-full-width-chrome: 36 cards at 390, 768 and 1280 px, every picture edge to edge, none jumps ok');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
