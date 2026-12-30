'use strict';
// A moment with no picture shows the time, its words and the chapter it is in (emptyPicture 'time', or no picture source).
// In a short player (a float, a small embed: 90 to 120 px tall) that card did not fit 24 px above a finger, and its
// smallest size (is-tight) still kept the chapter line, so it came down to 17 px above the finger at 100 px and 7 px at
// 90 px, where the time alone fits at 24 px and more, as it did before the chapter line. The smallest size is the time
// alone: every frame of a finger's preview ends 24 px above it and inside the player. With room (a 220 px player) the
// chapter line still shows.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-timeline-preview-text-short-chrome: skipped (no Chrome)'); process.exit(0); }

const D = 50 * 60000;   // a 50 minute recording, chapters at 0 and 20 min
const page = (height, middle) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/ov-timeline.css"><style>
body { margin: 0; background: #0b1120; font-family: sans-serif; }
.player { position: relative; overflow: hidden; width: 360px; height: ${height}px; margin: 200px auto 0; background: #000; }
.bar { position: absolute; left: 0; right: 0; bottom: 6px; }
.bar .ovtl-times, .bar .ovtl-controls { display: none; }
</style></head><body><div class="player"><div class="bar"></div></div>
<script src="/ov-timeline.js"></script>
<script>
window.tl = OpenVibeTimeline.create(document.querySelector('.bar'), { mode: 'vod', timeline: { start: 0, ranges: [{ from: 0, to: ${D} }],
    liveEdge: ${D}, windowEnd: ${D}, chapters: [{ at: 0, title: 'Hello' }, { at: ${D * 0.4}, title: ${JSON.stringify(middle)} }] } });
window.__track = () => { const r = document.querySelector('.ovtl-track').getBoundingClientRect(); return { left: r.left, width: r.width, y: r.top + r.height / 2 }; };
window.__frames = (n) => new Promise((ok) => {
    const out = [];
    const step = () => {
        const p = document.querySelector('.ovtl-preview'), r = p.getBoundingClientRect(), b = document.querySelector('.player').getBoundingClientRect();
        const c = p.querySelector('.ovtl-preview-c');
        out.push({ shown: p.classList.contains('is-show'), top: r.top, bottom: r.bottom, ptop: b.top, cls: p.className, chapter: c ? c.textContent : '', sub: c && c.previousElementSibling ? c.previousElementSibling.textContent : '', chapterH: c ? c.offsetHeight : 0 });
        if (out.length >= n) ok(out); else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
});
</script></body></html>`;

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/ov-timeline.js' || u.pathname === '/ov-timeline.css') {
        res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1))));
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(+u.searchParams.get('h') || 220, u.searchParams.get('c') || 'The middle part'));
});

async function touchCard(browser, base, height, middle) {
    const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
    try {
        await p.goto(`${base}/?h=${height}${middle ? `&c=${encodeURIComponent(middle)}` : ''}`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate(`!!window.tl && !!document.querySelector('#ovt-timeline-css').sheet && document.querySelector('.ovtl-track').getBoundingClientRect().width > 0`), `${height} px: the bar is there`), { timeout: 8000 });
        const t = await p.evaluate('window.__track()');
        const x = t.left + t.width * 0.7;   // 35 min: in "The middle part", no marker near
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: t.y }] });
        await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 1, y: t.y }] });
        const frames = (await p.evaluate('window.__frames(14)')).filter((f) => f.shown);
        assert.ok(frames.length >= 10, `${height} px: the preview shows (${frames.length} frames)`);
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], `${height} px: no page errors`);
        return { frames, fingerY: t.y };
    } finally {
        await p.close();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovtlshort-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        for (const height of [90, 100, 110, 120]) {
            const { frames, fingerY } = await touchCard(browser, base, height);
            for (const f of frames) {
                assert.ok(f.bottom <= fingerY - 24 + 0.5, `${height} px player: the preview ends 24 px above the finger (bottom ${f.bottom}, finger ${fingerY}, ${f.cls})`);
                assert.ok(f.top >= f.ptop - 0.5, `${height} px player: the preview stays in the player (top ${f.top}, player ${f.ptop})`);
            }
            const last = frames[frames.length - 1];
            assert.ok(/\bis-tight\b/.test(last.cls) && last.chapterH === 0, `${height} px player: at its smallest the card is the time alone (${last.cls}, chapter line ${last.chapterH} px)`);
        }
        // With room, the chapter the moment is in is still named on its own line.
        const { frames } = await touchCard(browser, base, 220);
        const last = frames[frames.length - 1];
        assert.ok(last.chapter === 'The middle part' && last.chapterH > 0 && !/\bis-tight\b/.test(last.cls), `220 px player: the chapter line shows (${JSON.stringify(last)})`);
        // numeric-chapter-at-220px: a chapter titled '0' is not hidden because '35:09 of 50:00' happens to hold a 0; only
        // the same name on the second line (a chapter marker under the pointer) leaves the chapter line out.
        const numeric = (await touchCard(browser, base, 220, '0')).frames;
        const n = numeric[numeric.length - 1];
        assert.ok(n.chapter === '0' && n.chapterH > 0 && / of 50:00$/.test(n.sub), `220 px player, chapter '0': the chapter line shows beside '${n.sub}' (${JSON.stringify(n)})`);
        console.log('ov-timeline-preview-text-short-chrome: in a 90 to 120 px player the card without a picture drops its chapter line at its smallest and ends 24 px above the finger, in the player; with room the chapter shows, a numeric one too');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
