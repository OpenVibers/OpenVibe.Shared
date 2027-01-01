'use strict';
// ov-timeline hover previews from the frames index (M24, frames-json-format-1217) in real Chrome:
// a hover paints the nearest sheet tile for the time; a moment in the gap shows the quiet glyph;
// a paused hover gets the 640 px still at the resolved frame; near the live edge a recent frame
// wins; touch scrubbing previews above the thumb; and sheets load once per area (no storm).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-timeline-frames-chrome: skipped (no Chrome)'); process.exit(0); }

const NOW = Date.now();
const MIN = 60000;
const START = NOW - 47 * MIN;
const LIVE = START + 42 * MIN;
const END = START + 44 * MIN;

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:140px 14px 20px;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="a"></div><video id="v" muted></video>
<script src="/ov-timeline.js"></script>
<script>
window.__paused = false;
const video = document.getElementById('v');
Object.defineProperty(video, 'paused', { get: () => window.__paused });
const tiles = (fromMin, count) => Array.from({ length: count }, (_, i) => ({ index: i, at_ms: (fromMin * 60000) + i * 30000 }));
window.tl = OpenVibeTimeline.create(document.getElementById('a'), {
    timeline: {
        start: ${START},
        ranges: [
            { from: ${START}, to: ${START} + 18 * ${MIN}, source: 'disk' },
            { from: ${START} + 21 * ${MIN}, to: ${LIVE}, source: 'ram' },
        ],
        liveEdge: ${LIVE}, windowEnd: ${END},
        markers: [{ at: ${START} + 30 * ${MIN}, label: 'Clip: the comeback', kind: 'clip' }],
        frames: {
            status: 'ready',
            max_distance_ms: 45000,
            sheets: [
                { url: '/frames/s0.webp', from_ms: 0, to_ms: 18 * ${MIN}, cols: 12, rows: 3, tile_w: 160, tile_h: 90, tiles: tiles(0, 36) },
                { url: '/frames/s1.webp', from_ms: 21 * ${MIN}, to_ms: 42 * ${MIN}, cols: 12, rows: 4, tile_w: 160, tile_h: 90, tiles: tiles(21, 42) },
            ],
            recent: [{ at_ms: 2514000, url: '/frames/recent.webp' }],
            frame_url_template: '/frames/image?at_ms={at_ms}',
        },
    },
    position: ${LIVE} - 2 * ${MIN},
    snapMs: 5000,
});
tl.bindVideo(video, { startMs: ${START} });
window.__hover = (elapsedMs, type) => {
    const t = document.querySelector('.ovtl-track'); const r = t.getBoundingClientRect();
    const x = r.left + r.width * (elapsedMs / (44 * 60000));
    t.dispatchEvent(new PointerEvent(type === 'down' ? 'pointerdown' : 'pointermove', { clientX: x, clientY: r.top + 10, pointerType: type || 'mouse', bubbles: true }));
};
window.__scrub = (elapsedMs) => {
    const t = document.querySelector('.ovtl-track'); const r = t.getBoundingClientRect();
    const x = r.left + r.width * (elapsedMs / (44 * 60000));
    const y = r.top + 10;
    t.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, pointerType: 'touch', buttons: 1, bubbles: true }));
    t.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'touch', buttons: 1, bubbles: true }));
};
window.__thumb = () => {
    const th = document.querySelector('.ovtl-thumb');
    return { bg: th.style.backgroundImage, size: th.style.backgroundSize, posX: th.style.backgroundPositionX, posY: th.style.backgroundPositionY, empty: th.classList.contains('is-empty'), shown: document.querySelector('.ovtl-preview').classList.contains('is-show') };
};
</script>`;

const hits = {};
const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    hits[p] = (hits[p] || 0) + 1;
    if (p === '/ov-timeline.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-timeline.js'))); }
    if (p === '/ov-timeline.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(root, 'ov-timeline.css'))); }
    if (p.startsWith('/frames/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="270"><rect width="1920" height="270" fill="#345"/></svg>'); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovtlf-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const until = async (expr) => { const end = Date.now() + 30000; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await wait(40); } return false; };
        // A hover paints in the timeline's next animation frame: it is waited for (two frames drawn), not a time.
        const hover = (at, type) => p.evaluate(`window.__hover(${at}, '${type}'); new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))`);
        // A picture the browser asked for has arrived once the page has its timing entry (the server counted it before).
        const landed = (file) => until(`performance.getEntriesByType('resource').some((e) => new URL(e.name).pathname === ${JSON.stringify(file)} && e.responseEnd > 0)`);
        assert.ok(await until(`!!window.tl`), 'the timeline mounts');

        // Hover at elapsed 5 min while playing: the s0 tile at 300000 (index 10 of 12 cols).
        await hover(5 * MIN, 'mouse');
        let t = await p.evaluate(`window.__thumb()`);
        assert.ok(t.shown && !t.empty, 'the preview shows a frame, not the glyph');
        assert.ok(t.bg.includes('/frames/s0.webp'), `the sheet tile paints (bg=${t.bg})`);
        const sizeW = parseFloat(t.size), posX = parseFloat(t.posX);
        assert.ok(Math.abs(-posX / sizeW - 10 / 12) < 0.02, `the painted cell is tile 10 (${posX}/${sizeW})`);
        assert.ok(!hits['/frames/image'], 'no 640 px request while playing');

        // More hovers in the same sheet area (and one in the neighbour) load each sheet once.
        assert.ok(await landed('/frames/s0.webp'), 'the first hover loads its sheet');
        const s0AfterFirst = hits['/frames/s0.webp'] || 0;
        for (const e of [6 * MIN, 7 * MIN, 5 * MIN + 10000, 25 * MIN]) {
            await hover(e, 'mouse');
        }
        assert.ok(await landed('/frames/s1.webp'), 'the neighbour sheet arrives');
        await p.settle({ minMs: 0, quietMs: 300, maxMs: 30000 });   // and nothing more is on its way
        assert.ok((hits['/frames/s0.webp'] || 0) <= s0AfterFirst + 1, `s0 loaded once (${s0AfterFirst} -> ${hits['/frames/s0.webp']})`);
        assert.ok((hits['/frames/s1.webp'] || 0) >= 1 && (hits['/frames/s1.webp'] || 0) <= 2, `s1 preloaded once (${hits['/frames/s1.webp']})`);

        // A moment in the gap (19.5 min) shows the time on the quiet glyph, no frame.
        await hover(19.5 * MIN, 'mouse');
        t = await p.evaluate(`window.__thumb()`);
        assert.ok(t.empty && t.shown, 'the gap shows the glyph with the time');

        // Paused: the 640 px still at the resolved frame (hover 310000 -> tile 300000).
        await p.evaluate('window.__paused = true');
        await hover(310000, 'mouse');
        t = await p.evaluate(`window.__thumb()`);
        assert.ok(t.bg.includes('/frames/image?at_ms=300000'), `the paused still is the 640 px frame (${t.bg})`);
        assert.strictEqual(t.size, 'cover', 'the still covers the preview box');

        // Near the live edge while playing: the recent frame beats the sheet tile.
        await p.evaluate('window.__paused = false');
        await hover(2512000, 'mouse');
        t = await p.evaluate(`window.__thumb()`);
        assert.ok(t.bg.includes('/frames/recent.webp'), `the recent frame paints near the edge (${t.bg})`);

        // Touch scrub: pointer down + move shows the preview above the thumb.
        await p.evaluate(`window.__scrub(${30 * MIN}); new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))`);
        t = await p.evaluate(`window.__thumb()`);
        assert.ok(t.shown && !t.empty && t.bg.includes('/frames/s1.webp'), `touch scrub previews the tile (${t.bg})`);

        console.log('ov-timeline-frames-chrome: sheet tiles, gap glyph, paused 640px still, recent frame, touch scrub, one load per sheet');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
