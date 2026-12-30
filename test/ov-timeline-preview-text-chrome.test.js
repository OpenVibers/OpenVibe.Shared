'use strict';
// The rewind bar's preview above a pointer is never an empty box and never under a finger (found while OpenVibe.Live's
// player was proven on the shared bar, Live #2150). In real Chrome, with real mouse and touch input, on a player-sized
// box with the bar laid over the bottom of the picture (as Live and openvibe.video mount it):
//   - /none: a host that gives no picture source shows the time and the chapter the moment is in, with no box;
//   - /box: emptyPicture: 'box' keeps the quiet glyph box, as before;
//   - /pic: a host's thumbAt picture, then the host sees it fail and calls tl.repaintPreview(): the picture goes at once,
//     the pointer still; nothing changes on its own (no timer), and with nothing open repaintPreview() draws nothing;
//   - every frame of the preview's way in, on touch it ends at least 24 px above the finger, and it never leaves the
//     window or the player: 360 and 390 px upright and sideways, and 1280; a mouse at 390 and 1280.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-timeline-preview-text-chrome: skipped (no Chrome)'); process.exit(0); }

const D = 50 * 60000;   // a 50 minute recording, chapters at 0 and 20 min
const OPTS = {
    none: '{}',
    box: "{ emptyPicture: 'box' }",
    pic: "{ emptyPicture: 'time', thumbAt: () => (window.__ok ? { url: '/frames/a.svg', cover: true } : null) }",
};
const page = (kind) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/ov-timeline.css"><style>
body { margin: 0; background: #0b1120; font-family: sans-serif; }
.player { position: relative; overflow: hidden; width: min(100vw, calc(100vh * 16 / 9)); aspect-ratio: 16 / 9; margin: 0 auto; background: #000; }
.bar { position: absolute; left: 0; right: 0; bottom: 6px; }
.bar .ovtl-trackwrap { padding: 0 2px; }
.bar .ovtl-times, .bar .ovtl-controls { display: none; }
</style></head><body><div class="player"><div class="bar"></div></div>
<script src="/ov-timeline.js"></script>
<script>
window.__ok = true;
window.tl = OpenVibeTimeline.create(document.querySelector('.bar'), Object.assign({ mode: 'vod', timeline: { start: 0, ranges: [{ from: 0, to: ${D} }],
    liveEdge: ${D}, windowEnd: ${D}, chapters: [{ at: 0, title: 'Hello' }, { at: ${D * 0.4}, title: 'The middle part' }] } }, ${OPTS[kind]}));
// Every frame for a while: where the preview is and what it shows.
window.__frames = (n) => new Promise((ok) => {
    const out = [];
    const step = () => {
        const p = document.querySelector('.ovtl-preview'), r = p.getBoundingClientRect(), b = document.querySelector('.player').getBoundingClientRect();
        const th = p.querySelector('.ovtl-thumb');
        out.push({ shown: p.classList.contains('is-show'), r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, b: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
            win: { w: document.documentElement.clientWidth, h: innerHeight }, thumbH: th.offsetHeight, empty: th.classList.contains('is-empty'), bg: th.style.backgroundImage,
            chapter: (p.querySelector('.ovtl-preview-c') || {}).textContent || '', title: p.querySelector('.ovtl-preview-t b').textContent, sub: p.querySelector('.ovtl-preview-t b + span').textContent, h: r.height, cls: p.className });
        if (out.length >= n) ok(out); else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
});
window.__track = () => { const r = document.querySelector('.ovtl-track').getBoundingClientRect(); return { left: r.left, width: r.width, y: r.top + r.height / 2 }; };
</script></body></html>`;

const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/ov-timeline.js' || p === '/ov-timeline.css') {
        res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(root, p.slice(1))));
    }
    if (p.startsWith('/frames/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456"/></svg>'); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(p.slice(1) in OPTS ? p.slice(1) : 'none'));
});

const near = 0.5;   // px of layout rounding
function placed(f, label, fingerY) {
    assert.ok(f.r.left >= -near && f.r.top >= -near && f.r.right <= f.win.w + near && f.r.bottom <= f.win.h + near, `${label}: the preview stays in the window (${JSON.stringify(f.r)}, ${f.win.w}x${f.win.h})`);
    assert.ok(f.r.left >= f.b.left - near && f.r.top >= f.b.top - near && f.r.right <= f.b.right + near, `${label}: the preview stays in the player (${JSON.stringify(f.r)}, ${JSON.stringify(f.b)})`);
    if (fingerY != null) assert.ok(f.r.bottom <= fingerY - 24 + near, `${label}: the preview ends 24 px above the finger (bottom ${f.r.bottom}, finger ${fingerY}, ${f.cls})`);
}

async function check(browser, base, kind, width, height, type) {
    const label = `/${kind} at ${width}x${height}, ${type}`;
    const p = await h.openPage(browser, await browser.newContext(), { width, height });
    try {
        if (type === 'touch' && width >= 700) await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await p.goto(`${base}/${kind}`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate(`!!window.tl && document.querySelector('.ovtl-track').getBoundingClientRect().width > 0 && !!document.querySelector('#ovt-timeline-css').sheet`), `${label}: the bar is there`), { timeout: 8000 });
        const t = await p.evaluate('window.__track()');
        for (const share of [0.01, 0.5, 0.99]) {
            const x = t.left + t.width * share, y = t.y, at = `${label}, ${share * 100} % along`;
            if (type === 'touch') {
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 1, y }] });
            } else await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
            // Each frame from the first: the card's way in counts as much as where it ends.
            const frames = await p.evaluate('window.__frames(14)');
            const seen = frames.filter((f) => f.shown);
            assert.ok(seen.length >= 10, `${at}: the preview shows (${seen.length} of ${frames.length} frames)`);
            for (const f of seen) placed(f, at, type === 'touch' ? y : null);
            const f = seen[seen.length - 1];
            if (kind === 'none') {
                assert.strictEqual(f.thumbH, 0, `${at}: no picture source, no empty box (${f.cls})`);
                assert.ok(f.h <= 90, `${at}: the time alone is a small card (${f.h} px)`);
                // Named once: on its own line, or in the words when a finger snapped to the chapter's start.
                const want = share < 0.4 ? 'Hello' : 'The middle part';
                assert.ok(f.chapter === want || (f.chapter === '' && f.sub === want), `${at}: the chapter the moment is in is named (${JSON.stringify([f.sub, f.chapter])})`);
            } else if (kind === 'box') {
                assert.ok(f.empty && f.thumbH >= 30, `${at}: emptyPicture 'box' keeps the glyph box (${f.thumbH} px, ${f.cls})`);
                assert.strictEqual(f.chapter, '', `${at}: with the box, the words are as before`);
            } else {
                assert.ok(!f.empty && /frames\/a\.svg/.test(f.bg) && f.thumbH >= 30, `${at}: the host's picture shows (${f.bg}, ${f.thumbH} px)`);
                if (share === 0.5) {
                    // The picture fails: nothing changes on its own …
                    await p.evaluate('window.__ok = false');
                    const still = (await p.evaluate('window.__frames(4)')).pop();
                    assert.ok(/frames\/a\.svg/.test(still.bg) && still.thumbH >= 30, `${at}: no timer redraws the preview`);
                    // … until the host has it drawn again, the pointer where it was.
                    assert.strictEqual(await p.evaluate('window.tl.repaintPreview()'), true, `${at}: repaintPreview draws the open preview`);
                    const gone = await p.evaluate('window.__frames(12)');
                    for (const g of gone) placed(g, `${at}, drawn again`, type === 'touch' ? y : null);
                    const g = gone[gone.length - 1];
                    assert.ok(g.shown && g.thumbH === 0 && !g.bg, `${at}: the failed picture is gone, no empty box (${g.bg}, ${g.thumbH} px, ${g.cls})`);
                    assert.strictEqual(g.title, f.title, `${at}: the same moment is shown`);
                    await p.evaluate('window.__ok = true');
                }
            }
            if (type === 'touch') await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            else await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
            await h.eventually(async () => assert.ok(!(await p.evaluate(`document.querySelector('.ovtl-preview').classList.contains('is-show')`)), `${at}: the preview goes`));
        }
        assert.strictEqual(await p.evaluate('window.tl.repaintPreview()'), false, `${label}: with no preview open, repaintPreview draws nothing`);
        assert.ok(!(await p.evaluate(`document.querySelector('.ovtl-preview').classList.contains('is-show')`)), `${label}: and the preview stays closed`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovtltext-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        for (const kind of Object.keys(OPTS)) {
            for (const [w, hh] of [[360, 640], [390, 844], [640, 360], [844, 390], [1280, 800]]) await check(browser, base, kind, w, hh, 'touch');
            for (const [w, hh] of [[390, 844], [1280, 800]]) await check(browser, base, kind, w, hh, 'mouse');
        }
        console.log('ov-timeline-preview-text-chrome: no picture shows the time and its chapter with no box (the box when asked), a failed picture goes on repaintPreview() with no timer, and every frame of a finger\'s preview is 24 px above it and in the window at 360 and 390 upright and sideways and 1280; a mouse at 390 and 1280');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
