'use strict';
// The seek bar's hover picture is never covered or cut off (openvibe.video, 2026-12-28, before the first play: the big
// Play button lay over the picture at 1280 and over its time at 390, and on a 390 px phone the player's top cut the
// picture off). In real Chrome, the shared player with ov-timeline in its bar (as openvibe.video, clip pages and embeds
// mount it) at 320, 390 and 1280, and Media's own page layout (the bar just after the player) at 390:
//   - at both ends of the bar and in the middle, the preview lies inside the player;
//   - nothing in the player is over it (a hit test over its whole box finds only the preview);
//   - while it shows, the big Play button steps back; when it goes, the button is back and a press on it plays;
//   - a press on the picture while it shows still plays (mouse);
//   - on touch it ends at least 24 px above the finger;
//   - a sprite tile still fills the picture's box when the picture is smaller;
//   - two player/bar pairs side by side in one parent (Media's layout, twice): a preview steps back only its own
//     player's Play button, the other stays shown and pressable, in light and dark.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-timeline-preview-fit-chrome: skipped (no Chrome)'); process.exit(0); }

const D = 50 * 60000;   // a 50 minute recording
const FILES = { '/player.js': 'application/javascript', '/player.css': 'text/css', '/ov-timeline.js': 'application/javascript', '/ov-timeline.css': 'text/css' };

const stub = `<script>
const v = document.querySelector('video');
let playing = false;
Object.defineProperty(v, 'paused', { get: () => !playing });
Object.defineProperty(v, 'ended', { get: () => false });
v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
window.__frames = { status: 'ready', max_distance_ms: 60000, sheets: [{ url: '/frames/s0.svg', from_ms: 0, to_ms: ${D}, cols: 10, rows: 10, tile_w: 160, tile_h: 90,
    tiles: Array.from({ length: 100 }, (_, i) => ({ index: i, at_ms: i * 30000 })) }], recent: [] };
window.__opts = () => ({ mode: 'vod', timeline: { start: 0, ranges: [{ from: 0, to: ${D} }], liveEdge: ${D}, windowEnd: ${D}, frames: window.__frames } });
</script>`;

// openvibe.video's watch page: the timeline replaces the player's scrubber inside its bar (video-timeline.js and
// video.css, reduced to what places it), in the page's column.
const inBar = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css"><style>
body { margin: 0; background: #0b1120; font-family: sans-serif; }
.col { max-width: 860px; margin: 0 auto; }
.col video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }
.ovv-timelinebar .ovtl-trackwrap { padding: 0 2px; }
.ovv-timelinebar .ovtl-times, .ovv-timelinebar .ovtl-controls { display: none; }
.ovv-status { min-height: 1.25rem; }
.ovv-timelinebar .ovtl-preview { z-index: 31; pointer-events: none; }
</style></head><body><div class="col">
<video data-ov-player playsinline preload="none"></video></div>
${stub}
<script src="/player.js"></script><script src="/ov-timeline.js"></script>
<script>
(function mount() {
    const scrub = document.querySelector('.ov-player-bar > .ov-player-scrub');
    if (!scrub || !window.OpenVibeTimeline) return setTimeout(mount, 30);
    const host = document.createElement('div'); host.className = 'ovv-timelinebar';
    window.tl = OpenVibeTimeline.create(host, window.__opts());
    const status = document.createElement('div'); status.className = 'ovv-status'; host.prepend(status);
    scrub.replaceWith(host);
})();
</script></body></html>`;

// Media's own watch page: the bar after the player, inside the same clipped box.
const after = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css"><style>
body { margin: 0; background: #0b1120; font-family: sans-serif; }
.player { position: relative; background: #000; border-radius: 12px; overflow: hidden; }
.player video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }
.player .ovv-timelinebar { padding: 2px 12px 10px; }
.player .ovv-timelinebar .ovtl-trackwrap { padding-top: 40px; }
</style></head><body>
<div class="player"><video data-ov-player playsinline preload="none"></video><div class="ovv-timelinebar"></div></div>
${stub}
<script src="/player.js"></script><script src="/ov-timeline.js"></script>
<script>
(function mount() {
    if (!document.querySelector('.ov-player') || !window.OpenVibeTimeline) return setTimeout(mount, 30);
    window.tl = OpenVibeTimeline.create(document.querySelector('.ovv-timelinebar'), window.__opts());
})();
</script></body></html>`;

// Two independent pairs in one parent, each player followed by its own bar (Media's layout, twice).
const pairs = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css"><style>
body { margin: 0; background: #0b1120; font-family: sans-serif; }
.player { position: relative; background: #000; }
.player video { display: block; width: 100%; aspect-ratio: 16 / 9; background: #000; }
.player .ovv-timelinebar { padding: 2px 12px 10px; }
.player .ovv-timelinebar .ovtl-trackwrap { padding-top: 40px; }
</style></head><body>
<div class="player"><video data-ov-player playsinline preload="none"></video><div class="ovv-timelinebar"></div>
<video data-ov-player playsinline preload="none"></video><div class="ovv-timelinebar"></div></div>
<script>
document.querySelectorAll('video').forEach((v) => {
    let playing = false;
    Object.defineProperty(v, 'paused', { get: () => !playing });
    Object.defineProperty(v, 'ended', { get: () => false });
    v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
    v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
});
window.__frames = { status: 'ready', max_distance_ms: 60000, sheets: [], recent: [] };
window.__opts = () => ({ mode: 'vod', timeline: { start: 0, ranges: [{ from: 0, to: ${D} }], liveEdge: ${D}, windowEnd: ${D}, frames: window.__frames } });
</script>
<script src="/player.js"></script><script src="/ov-timeline.js"></script>
<script>
(function mount() {
    if (document.querySelectorAll('.ov-player').length < 2 || !window.OpenVibeTimeline) return setTimeout(mount, 30);
    window.tls = [...document.querySelectorAll('.ovv-timelinebar')].map((bar) => OpenVibeTimeline.create(bar, window.__opts()));
    window.tl = window.tls[1];
})();
</script></body></html>`;

// explicit-picture-wins-late-fallback: two bars with framesUrl and an ordinary timeline with no picture. OVSeekPreview is
// a stand-in whose answer the test delivers when it chooses (late, after the host gave its own pictures to bar 0).
const late = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/ov-timeline.css"><style>body { margin: 0; padding: 160px 16px 0; background: #0b1120; } .bar { margin-bottom: 160px; }</style></head><body>
<div class="bar"></div><div class="bar"></div>
<script>
window.__answers = [];
window.OVSeekPreview = { load(url, o) { window.__answers.push(o); return { state: () => 'loading', stop() {} }; } };
const sheet = (name) => ({ status: 'ready', max_distance_ms: 60000, sheets: [{ url: '/frames/' + name + '.svg', from_ms: 0, to_ms: ${D}, cols: 10, rows: 10, tile_w: 160, tile_h: 90,
    tiles: Array.from({ length: 100 }, (_, i) => ({ index: i, at_ms: i * 30000 })) }], recent: [] });
window.__plain = () => ({ start: 0, ranges: [{ from: 0, to: ${D} }], liveEdge: ${D}, windowEnd: ${D} });
window.__fresh = () => ({ ...window.__plain(), frames: sheet('fresh') });
window.__late = () => ({ state: 'ready', frames: sheet('late'), thumbs: null });
window.__picture = (i) => {
    const t = document.querySelectorAll('.ovtl-track')[i]; const r = t.getBoundingClientRect();
    const o = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: 'mouse', pointerId: 7, bubbles: true };
    t.dispatchEvent(new PointerEvent('pointerleave', o));
    t.dispatchEvent(new PointerEvent('pointermove', o));
    // The hover paints on the next animation frame; read it after that frame, not after a guessed sleep.
    return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
        const m = /frames\\/(\\w+)\\.svg/.exec(document.querySelectorAll('.ovtl-thumb')[i].style.backgroundImage);
        ok(m ? m[1] : 'none');
    })));
};
</script>
<script src="/ov-timeline.js"></script>
<script>window.tls = [...document.querySelectorAll('.bar')].map((bar) => OpenVibeTimeline.create(bar, { mode: 'vod', framesUrl: 'https://media.test/v1/timelines/t', timeline: window.__plain() }));</script>
</body></html>`;

// Runs in the page: points at a share of the bar with a mouse or a finger and measures the preview.
const probe = `window.__point = (share, type) => {
    const t = document.querySelector('.ovtl-track'); const r = t.getBoundingClientRect();
    const x = r.left + Math.max(1, Math.min(r.width - 1, r.width * share)), y = r.top + r.height / 2;
    const o = { clientX: x, clientY: y, pointerType: type, pointerId: 7, buttons: type === 'touch' ? 1 : 0, bubbles: true };
    if (type === 'touch') t.dispatchEvent(new PointerEvent('pointerdown', o));
    t.dispatchEvent(new PointerEvent('pointermove', o));
    return y;
};
window.__leave = (type) => {
    const t = document.querySelector('.ovtl-track');
    t.dispatchEvent(new PointerEvent(type === 'touch' ? 'pointercancel' : 'pointerleave', { pointerType: type, pointerId: 7, bubbles: true }));
};
window.__measure = () => {
    const p = document.querySelector('.ovtl-preview');
    const box = (document.querySelector('.player') || document.querySelector('.ov-player')).getBoundingClientRect();
    const r = p.getBoundingClientRect();
    // Hit test the preview's whole box with the preview made hittable: anything over it would answer instead.
    p.style.pointerEvents = 'auto';
    const over = new Set();
    for (let i = 1; i < 12; i++) for (let j = 1; j < 8; j++) {
        const x = r.left + (r.width * i) / 12, y = r.top + (r.height * j) / 8;
        const e = document.elementFromPoint(x, y);
        if (e && !p.contains(e)) over.add(e.className && e.className.baseVal !== undefined ? e.className.baseVal : String(e.className || e.tagName));
    }
    p.style.pointerEvents = '';
    const th = p.querySelector('.ovtl-thumb');
    const big = document.querySelector('.ov-player-big');
    return { shown: p.classList.contains('is-show'), r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
        box: { left: box.left, top: box.top, right: box.right, bottom: box.bottom }, over: [...over],
        thumbW: th.clientWidth, thumbH: th.offsetHeight, bgSize: th.style.backgroundSize, empty: th.classList.contains('is-empty'),
        bigOpacity: getComputedStyle(big).opacity, cls: p.className };
};`;

const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (FILES[p]) { res.writeHead(200, { 'content-type': FILES[p] }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p.startsWith('/frames/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456"/></svg>'); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(p === '/after' ? after : p === '/pairs' ? pairs : p === '/late' ? late : inBar);
});

async function check(browser, base, route, width, height) {
    const label = `${route} at ${width}`;
    const type = width < 700 ? 'touch' : 'mouse';
    const p = await h.openPage(browser, await browser.newContext(), { width, height });
    try {
        await p.goto(`${base}${route}`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate(`!!window.tl && !!document.querySelector('.ovtl-track') && parseFloat(getComputedStyle(document.querySelector('.ovtl-track')).height) > 0`), `${label}: the bar is there`), { timeout: 8000 });
        await p.evaluate(probe);
        assert.ok(await p.evaluate(`document.querySelector('.ov-player').classList.contains('is-start')`), `${label}: paused before the first play`);
        for (const share of [0.005, 0.5, 0.995]) {
            const fingerY = await p.evaluate(`window.__point(${share}, '${type}')`);
            const at = `${label}, ${Math.round(share * 1000) / 10} % along`;
            // Until the preview has settled (its fade and the Play button's step back), not after a guessed sleep.
            const m = await h.eventually(async () => {
                const m = await p.evaluate('window.__measure()');
                assert.ok(m.shown, `${at}: the preview shows`);
                assert.ok(m.r.top >= m.box.top - 0.5 && m.r.bottom <= m.box.bottom + 0.5 && m.r.left >= m.box.left - 0.5 && m.r.right <= m.box.right + 0.5,
                    `${at}: the preview lies inside the player (preview ${JSON.stringify(m.r)}, player ${JSON.stringify(m.box)}, ${m.cls})`);
                assert.deepStrictEqual(m.over, [], `${at}: nothing lies over the preview (${m.over.join(', ')})`);
                assert.strictEqual(m.bigOpacity, '0', `${at}: the big Play button steps back while the preview shows`);
                if (type === 'touch') assert.ok(m.r.bottom <= fingerY - 24 + 0.5, `${at}: the preview stands above the finger (bottom ${m.r.bottom}, finger ${fingerY})`);
                if (!m.empty && m.thumbW) assert.strictEqual(parseFloat(m.bgSize), m.thumbW * 10, `${at}: the sprite tile fills the picture's box (${m.bgSize}, ${m.thumbW} px)`);
                assert.ok(m.thumbH === 0 || m.thumbH >= 30, `${at}: a picture, when shown, is at least 30 px high (${m.thumbH})`);
                return m;
            });
            if (share === 0.5 && type === 'mouse') {
                // A press on the picture while the preview shows still plays.
                const hit = await p.evaluate(`(() => { const b = document.querySelector('.ov-player').getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
                    e.dispatchEvent(new PointerEvent('pointerup', { pointerType: 'mouse', bubbles: true })); return { cls: String(e.className || e.tagName), playing: !document.querySelector('video').paused }; })()`);
                assert.ok(hit.playing, `${at}: a press on the picture plays (it hit ${hit.cls})`);
                await p.evaluate(`document.querySelector('video').pause(); document.querySelector('.ov-player').classList.add('is-start')`);
            }
            await p.evaluate(`window.__leave('${type}')`);
        }
        await h.eventually(async () => {
            const back = await p.evaluate(`(() => { const b = document.querySelector('.ov-player-big'); const r = b.getBoundingClientRect();
                return { opacity: getComputedStyle(b).opacity, top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b || b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)),
                    shown: document.querySelector('.ovtl-preview').classList.contains('is-show') }; })()`);
            assert.ok(!back.shown && back.opacity === '1' && back.top, `${label}: the big Play button returns when the preview goes (${JSON.stringify(back)})`);
        });
        await p.evaluate(`document.querySelector('.ov-player-big').click()`);
        assert.ok(await p.evaluate(`!document.querySelector('video').paused`), `${label}: the big Play button still plays`);
        const errors = p.state.errors.filter((e) => e.source === 'exception');
        assert.deepStrictEqual(errors, [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

// independent-player-pairs: a preview on one pair's bar steps back only that pair's Play button.
async function checkPairs(browser, base, width, height, mode) {
    const label = `/pairs at ${width}, ${mode}`;
    const p = await h.openPage(browser, await browser.newContext(), { width, height });
    try {
        await p.goto(`${base}/pairs`, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate(`!!window.tls && document.querySelectorAll('.ovtl-track').length === 2 && parseFloat(getComputedStyle(document.querySelectorAll('.ovtl-track')[1]).height) > 0`), `${label}: the bar is there`), { timeout: 8000 });
        await p.evaluate(`document.documentElement.setAttribute('data-theme-mode', '${mode}')`);
        const state = () => p.evaluate(`[...document.querySelectorAll('.ov-player-big')].map((b) => { const cs = getComputedStyle(b); return { opacity: cs.opacity, events: cs.pointerEvents }; })`);
        const point = (i) => p.evaluate(`(() => { const t = document.querySelectorAll('.ovtl-track')[${i}]; const r = t.getBoundingClientRect();
            t.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: 'mouse', pointerId: 7, bubbles: true })); })()`);
        const leave = (i) => p.evaluate(`document.querySelectorAll('.ovtl-track')[${i}].dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse', pointerId: 7, bubbles: true }))`);
        const shown = { opacity: '1', events: 'auto' }, back = { opacity: '0', events: 'none' };
        assert.ok(await p.evaluate(`[...document.querySelectorAll('.ov-player')].every((e) => e.classList.contains('is-start'))`), `${label}: both paused before the first play`);
        assert.deepStrictEqual(await state(), [shown, shown], `${label}: both Play buttons shown before any preview`);
        for (const [i, want] of [[1, [shown, back]], [0, [back, shown]]]) {
            await point(i);
            await h.eventually(async () => {
                assert.ok(await p.evaluate(`document.querySelectorAll('.ovtl-preview')[${i}].classList.contains('is-show')`), `${label}: preview ${i + 1} shows`);
                assert.deepStrictEqual(await state(), want, `${label}, preview on pair ${i + 1}: only its own Play button steps back`);
            });
            if (i === 1) {
                await p.evaluate(`document.querySelectorAll('.ov-player-big')[0].click()`);
                assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('video')].map((v) => !v.paused)`), [true, false], `${label}: the first Play button still plays its own player`);
                await p.evaluate(`document.querySelectorAll('video')[0].pause(); document.querySelectorAll('.ov-player')[0].classList.add('is-start')`);
            }
            await leave(i);
            await h.eventually(async () => assert.deepStrictEqual(await state(), [shown, shown], `${label}: both Play buttons back after preview ${i + 1} goes`));
        }
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

// explicit-picture-wins-late-fallback: a picture the host gives in the timeline stays, though OVSeekPreview answers after
// it and the host refreshes; the opposite, a bar whose timeline names no picture, takes the late answer and keeps it.
async function checkLate(browser, base) {
    const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
    try {
        await p.goto(`${base}/late`, { maxMs: 8000 });
        await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__answers.length'), 2, 'both bars asked OVSeekPreview'), { timeout: 8000 });
        const seen = [];
        await p.evaluate('window.tls[0].setTimeline(window.__fresh())');
        seen.push(await p.evaluate('window.__picture(0)'));
        await p.evaluate('window.__answers[0].onChange(window.__late())');
        seen.push(await p.evaluate('window.__picture(0)'));
        await p.evaluate('window.tls[0].setTimeline(window.__fresh())');
        seen.push(await p.evaluate('window.__picture(0)'));
        assert.deepStrictEqual(seen, ['fresh', 'fresh', 'fresh'], 'explicit-picture-wins-late-fallback: the timeline\'s own picture is never replaced by a late fallback');
        const other = [await p.evaluate('window.__picture(1)')];
        await p.evaluate('window.__answers[1].onChange(window.__late())');
        other.push(await p.evaluate('window.__picture(1)'));
        await p.evaluate('window.tls[1].setTimeline(window.__plain())');
        other.push(await p.evaluate('window.__picture(1)'));
        assert.deepStrictEqual(other, ['none', 'late', 'late'], 'no explicit source: the fallback is taken and survives a refresh with no picture');
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], '/late: no page errors');
    } finally {
        await p.close();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovtlfit-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        await checkLate(browser, base);
        await check(browser, base, '/', 320, 640);
        await check(browser, base, '/', 390, 844);
        await check(browser, base, '/', 1280, 800);
        await check(browser, base, '/after', 390, 844);
        for (const mode of ['dark', 'light']) {
            await checkPairs(browser, base, 390, 844, mode);
            await checkPairs(browser, base, 1280, 800, mode);
        }
        console.log('ov-timeline-preview-fit-chrome: the preview lies inside the player and nothing covers it at 320, 390 and 1280 (in the bar and after it), above the finger, Play steps back and returns, only its own player\'s in two pairs side by side; the timeline\'s own picture wins over a late fallback');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
