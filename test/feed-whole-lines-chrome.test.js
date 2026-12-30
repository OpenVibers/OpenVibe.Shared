'use strict';
// Seen 12-28 on openvibe.live (menu, Feed) at 390 px: the paste card showed three whole lines and the upper half of
// a fourth. A Feed card that shortens its words shows whole lines only. In a real headless Chrome at 390 and 1280 px,
// dark and light, every kind of card is filled with long words, code, Korean and Chinese; then, for every box in the
// Feed that clips its words (a line clamp, or a hidden overflow around wrapping text), each line of text is measured
// against what can be seen of it: a line is either whole or not shown at all, and the last one shown is whole.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { items, row } = require('./helpers/feed-rich-cards');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-whole-lines-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');

const WORDS = {
    long: 'Pneumonoultramicroscopicsilicovolcanoconiosis https://openvibe.codes/p/a-very-long-address-with-no-place-to-break-it '
        + 'Donaudampfschifffahrtsgesellschaftskapitän '.repeat(4),
    code: ['function whole(lines) {', '    const height = lines.length * lineHeight;', '    return height;', '}', '',
        'export const clamp = (n) => Math.max(1, Math.min(n, 3));', '// one more line', '// and the last'].join('\n'),
    ko: '한국어 문장은 카드 안에서 몇 줄로 나뉘어 보이고 마지막 줄도 온전하게 보여야 합니다. '.repeat(5),
    zh: '中文文字在卡片里分成几行显示，最后一行也必须完整地显示出来，不能只露出上半部分。'.repeat(5),
};
const cards = [];
for (const [style, text] of Object.entries(WORDS)) {
    const title = (style === 'code' ? text.split('\n')[1] : text).slice(0, 160);
    for (const item of items) {
        cards.push({ ...item, id: `${item.id}:${style}`, title, text, ...(item.latest_reply ? { latest_reply: { ...item.latest_reply, text } } : {}) });
    }
    // The cards that are lines and runs: activity rows, a site's updates folded into one card, streams that are over,
    // a run of deals.
    const more = [
        row(40, 'member', 'network', `3 new people ${title}`, text), row(41, 'chat', 'chat', title, text),
        row(42, 'event', 'today', `Event: ${title}`, text), row(43, 'quest', 'quest', `Finished a quest: ${title}`, text),
        ...[44, 45, 46].map((n) => row(n, 'update', 'tools', `Tools v1.2.${n}: ${title}`, text)),
        ...[47, 48].map((n) => ({ ...row(n, 'stream', 'live', title, text), actor: { name: title.slice(0, 60) } })),
        row(49, 'deal', 'deals', title, text, { group: { count: 3, views: 9, items: [50, 51, 52].map((n) => ({ id: `f:deals:deal:${n}`, url: `https://openvibe.deals/example/${n}`, title, views: 3 })) } }),
    ];
    for (const item of more) cards.push({ ...item, id: `${item.id}:${style}` });
}

function page(theme) {
    const light = theme === 'light';
    const bg = light ? '#f8f9fb' : '#0d1420', fg = light ? '#20242a' : '#e8ecf3';
    return `<!doctype html><html data-theme-mode="${theme}" data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:,"><style>:root{--text-primary:${fg};--text-secondary:${light ? '#384250' : '#a8b3c4'};--text-muted:${light ? '#4b5563' : '#a0aabc'};--bg-primary:${bg};--bg-card:${bg};--bg-tertiary:${light ? '#e3e7ed' : '#202836'};--accent:#3370c6;color-scheme:${light ? 'light' : 'dark'}}body{margin:0;background:${bg};color:${fg};font:15px/1.5 system-ui}#feed{box-sizing:border-box;padding:8px}
/* Every card drawn as it is on screen: content-visibility skips (and sizes at 320 px) the ones below the fold. */
#feed .ovfd-list>*{content-visibility:visible}</style>
<script>navigator.sendBeacon=()=>true;window.__list=${JSON.stringify(cards).replace(/</g, '\\u003c')};
window.fetch=(url)=>{const u=String(url);const j=u.includes('/feed/examples')?{examples:[]}:u.startsWith('/api/v1/feed?')?{items:window.__list,next_cursor:null}:{};return Promise.resolve({ok:true,json:async()=>j});};</script>
<script src="/ov-home.js"></script></head><body><main id="feed"></main>
<script>OpenVibeHome.feed(document.getElementById('feed'),{frameBase:'/api/v1',siteLines:false});</script></body></html>`;
}
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://local');
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(page(u.searchParams.get('theme') || 'dark')); }
    if (['/ov-home.js', '/ov-home.css', '/shared/ov-home.css'].includes(u.pathname)) {
        const f = path.basename(u.pathname);
        res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'application/javascript' : 'text/css' });
        return res.end(fs.readFileSync(path.join(ROOT, f)));
    }
    res.writeHead(404); res.end();
});

// Every line of text in the Feed, seen through every box around it that clips (a line clamp, a hidden overflow), up to
// the Feed. Lines are grouped by the nearest such box: a line is either all there or not shown, never cut through.
const MEASURE = `(() => {
    const feed = document.getElementById('feed');
    const clips = (el) => getComputedStyle(el).overflowY !== 'visible';
    const inner = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        return { top: r.top + parseFloat(s.borderTopWidth), bottom: r.bottom - parseFloat(s.borderBottomWidth) }; };
    const boxes = new Map();
    const walk = document.createTreeWalker(feed, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        if (!t.data.trim() || getComputedStyle(t.parentElement).visibility !== 'visible') continue;
        let near = null, top = -Infinity, bottom = Infinity;
        for (let a = t.parentElement; a && a !== feed; a = a.parentElement) {
            if (!clips(a)) continue;
            near = near || a;
            const b = inner(a); top = Math.max(top, b.top); bottom = Math.min(bottom, b.bottom);
        }
        if (!near) continue;
        if (!boxes.has(near)) boxes.set(near, []);
        const lines = boxes.get(near);
        const range = document.createRange(); range.selectNodeContents(t);
        for (const r of range.getClientRects()) {
            if (!(r.height > 0 && r.width > 0)) continue;
            const seen = Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top));
            // One line can come as several boxes (a kept space, a fallback font): they are one line.
            const same = lines.find((l) => Math.abs(l.top - r.top) < 2 || Math.abs(l.bottom - r.bottom) < 2);
            if (same) { same.top = Math.min(same.top, r.top); same.bottom = Math.max(same.bottom, r.bottom); same.seen = Math.max(same.seen, seen); }
            else lines.push({ top: r.top, bottom: r.bottom, seen });
        }
    }
    const out = [];
    for (const [el, lines] of boxes) {
        if (!lines.length) continue;
        // A line's box is its font's whole height, a little taller than the line for some fonts (CJK): up to 2.5 px of it
        // past an edge is not ink. More than that, and not all of it, is a line cut through.
        const shown = lines.filter((l) => l.seen > 2.5).sort((x, y) => x.bottom - y.bottom);
        const cut = shown.filter((l) => l.seen < l.bottom - l.top - 2.5);
        const last = shown[shown.length - 1];
        const card = el.closest('[data-feed-id]');
        out.push({ id: card ? card.dataset.feedId : '?', cls: String(el.className || el.tagName), lines: lines.length, shown: shown.length,
            cut: cut.map((l) => Math.round(l.seen) + ' of ' + Math.round(l.bottom - l.top) + ' px'),
            last: last ? Math.round(last.seen) + ' of ' + Math.round(last.bottom - last.top) + ' px' : '' });
    }
    return out;
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-lines-')) });
    const context = await browser.newContext();
    let boxes = 0;
    try {
        for (const theme of ['dark', 'light']) {
            for (const width of [390, 1280]) {
                const p = await h.openPage(browser, context, { width, height: 900 });
                try {
                    await p.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
                    p.on('Fetch.requestPaused', (e) => p.send('Fetch.failRequest', { requestId: e.requestId, errorReason: 'BlockedByClient' }).catch(() => {}));
                    await p.goto(`${base}/?theme=${theme}`, { maxMs: 8000 });
                    await h.eventually(async () => assert.ok(await p.evaluate(`document.querySelectorAll('[data-feed-id]').length >= ${cards.length / 2}`), `${theme} ${width}: the cards come`));
                    await p.evaluate(`document.fonts.ready.then(() => true)`);
                    const found = await p.evaluate(MEASURE);
                    const label = `${theme} ${width} px`;
                    // Every kind of box that shortens words is among those measured.
                    for (const cls of ['ovfd-title', 'ovfd-text', 'ovfd-text is-lede', 'ovfd-text is-paste', 'ovfd-act-more', 'ovfd-up-t', 'ovfd-group-n']) {
                        assert.ok(found.some((m) => m.cls === cls && m.lines > m.shown), `${label}: a ${cls} box shortens its words`);
                    }
                    // The paste: three whole lines, its words still 8 px in from its tinted edge.
                    for (const style of Object.keys(WORDS)) {
                        const paste = found.find((m) => m.id === `f:codes:paste:16:${style}` && m.cls === 'ovfd-text is-paste');
                        assert.ok(paste && paste.shown === 3 && !paste.cut.length, `${label}: the ${style} paste shows three whole lines (${JSON.stringify(paste)})`);
                    }
                    const inset = await p.evaluate(`[...document.querySelectorAll('.ovfd-text.is-paste')].map((el) => {
                        const r = el.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(el);
                        const t = range.getClientRects()[0];
                        return { left: t.left - r.left, top: t.top - r.top, tint: getComputedStyle(el).backgroundClip };
                    })`);
                    assert.ok(inset.length === 4 && inset.every((m) => m.left >= 7.5 && m.top >= 5 && m.tint === 'border-box'), `${label}: a paste keeps its room inside the tint (${JSON.stringify(inset)})`);
                    const cut = found.filter((m) => m.cut.length);
                    assert.deepEqual(cut, [], `${label}: no line of text is cut in half`);
                    assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`), `${label}: no sideways scroll`);
                    boxes += found.length;
                } finally { await p.close(); }
            }
        }
        console.log(`feed-whole-lines-chrome: ${boxes} clipped boxes over ${cards.length} cards, 390 and 1280 px, dark and light: every line whole ok`);
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
