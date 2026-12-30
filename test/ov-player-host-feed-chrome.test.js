'use strict';
// A host's own rewind drives the shared bar, and an in-place live player leaves the picture to its host (what
// OpenVibe.Live #2120 needs before its rewind bar can be the shared one). In real Chrome, on the demo page
// (docs/player-demo.html?preset=live&host=1&feed=1), at 390 (touch) and 1280 (mouse), dark and light:
//   - before the host's recording answers, no bar is drawn; its ranges (ranges(), read on each timeupdate) put the
//     shared bar in the host's overlay on the picture, and its highlights are markers on it;
//   - the hover picture comes from the recording part under the pointer (framesAt), each part from its own zero;
//   - a press, Next moment and LIVE go to the host's seek (LIVE at the live edge), and the link it copies is the host's
//     moment;
// and with the shared row in place on the host's picture (&bar=1, before the host's ranges: the row alone):
//   - a click, a double click and a double tap on the picture are the host's: nothing pauses, skips or goes full
//     screen, and the controls still show; no frame is copied from the picture while it plays;
//   - and a player with no host options (?preset=audio, player.js on the same <video>) still pauses on a click, skips
//     on a double tap and copies its frames.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const files = require('../files');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-player-host-feed-chrome: skipped (no Chrome)'); process.exit(0); }

const SERVED = new Set([...files.BROWSER, ...files.STYLES]);

// Before the demo's own script: a <video> with a picture size that plays without a file, a count of the frames copied
// from it (canvas.toDataURL), and a clipboard the share button can write to.
const STUB = `<script>
(() => {
    const live = /preset=live/.test(location.search);
    const v = document.querySelector('.box video');
    let playing = false, t = 0;
    Object.defineProperty(v, 'paused', { get: () => !playing });
    Object.defineProperty(v, 'ended', { get: () => false });
    Object.defineProperty(v, 'duration', { get: () => (live ? Infinity : 3000) });
    Object.defineProperty(v, 'readyState', { get: () => 4 });
    Object.defineProperty(v, 'videoWidth', { get: () => 640 });
    Object.defineProperty(v, 'videoHeight', { get: () => 360 });
    Object.defineProperty(v, 'currentTime', { get: () => t, set: (x) => { t = +x; for (const e of ['seeking', 'timeupdate', 'seeked']) v.dispatchEvent(new Event(e)); } });
    v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
    v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
    window.__copied = 0;
    const toDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...a) { window.__copied += 1; return toDataURL.apply(this, a); };
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (s) => { window.__clip = s; } } });
})();
</script>`;

const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/docs/player-demo.html') {
        const html = fs.readFileSync(path.join(root, 'docs/player-demo.html'), 'utf8').replace('<script src="../ov-player-core.js">', `${STUB}\n<script src="../ov-player-core.js">`);
        res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html);
    }
    if (p.startsWith('/frames/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456"/></svg>'); }
    const f = p.slice(1);
    if (SERVED.has(f)) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, f))); }
    res.writeHead(404); res.end();
});

async function page(browser, width) {
    const touch = width < 700;
    const p = await h.openPage(browser, await browser.newContext(), { width, height: touch ? 844 : 800 });
    const ev = (js) => p.evaluate(js);
    const mouse = async (type, x, y, clickCount = 1) => p.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount });
    const press = async (x, y) => {
        if (touch) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
            await mouse('mouseMoved', x, y);
            await mouse('mousePressed', x, y);
            await mouse('mouseReleased', x, y);
        }
    };
    // Two quick presses: a double tap on touch, a double click with a mouse.
    const twice = async (x, y) => {
        if (touch) { await press(x, y); await press(x, y); return; }
        await mouse('mouseMoved', x, y);
        await mouse('mousePressed', x, y, 1); await mouse('mouseReleased', x, y, 1);
        await mouse('mousePressed', x, y, 2); await mouse('mouseReleased', x, y, 2);
    };
    // A point on the picture away from the big play button and the row, and what is on top there.
    const onPicture = (fx, fy = 0.3) => ev(`(() => { const r = document.querySelector('video').getBoundingClientRect(), x = r.left + r.width * ${fx}, y = r.top + r.height * ${fy};
        const at = document.elementFromPoint(x, y); return { x, y, video: at === document.querySelector('video'), on: at ? String(at.className || at.tagName) : '' }; })()`);
    const player = () => ev(`(() => { const v = document.querySelector('video'); return { paused: v.paused, t: Math.round(v.currentTime), full: !!document.fullscreenElement }; })()`);
    return { p, ev, touch, press, twice, onPicture, player };
}

// The host keeps its own row and takes the shared bar in its overlay on the picture (controls: { player: false }).
async function checkHost(browser, base, width, mode) {
    const label = `the host's rewind at ${width}, ${mode}`;
    const { p, ev, touch, press } = await page(browser, width);
    const host = () => ev(`(() => { const t = window.demoPlayer.part('timeline').timeline, s = t.segments(), last = window.demoHost.seeks[window.demoHost.seeks.length - 1] || [];
        return { part: window.demoHost.part, seeks: window.demoHost.seeks.length, along: (t.position() - s.start) / (s.liveEdge - s.start), how: last[1] || null,
            lastAlong: last.length ? (last[0] - s.start) / (s.liveEdge - s.start) : null, at: t.position() }; })()`);
    const box = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null;
        const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { left: r.left, width: r.width, h: r.height, x: r.left + r.width / 2, y: r.top + r.height / 2, top: !!at && (at === e || e.contains(at)), on: at ? String(at.className || at.tagName) : '' }; })()`);
    // A control on the bar: there, not covered, 44 px on touch; then pressed for real.
    const control = async (sel, what) => {
        const c = await h.eventually(async () => {
            const r = await box(sel);
            assert.ok(r && r.width > 0, `${label}: ${what} is there (${sel})`);
            assert.ok(r.top, `${label}: nothing covers ${what} (${r.on} is on top)`);
            return r;
        });
        if (touch) assert.ok(c.h >= 44 - 0.5 && c.width >= 44 - 0.5, `${label}: ${what} is a 44 px target on touch (${c.width}×${c.h})`);
        await press(c.x, c.y);
    };
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=live&host=1&feed=1&wait=1`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        assert.deepStrictEqual(await ev('window.demoPlayer.ready.then((x) => x.parts.slice())'), ['prefs', 'timeline'], `${label}: the parts are on, with no ranges yet`);
        assert.ok(await ev(`!document.querySelector('.ovtl') && !document.querySelector('.overlay').children.length`), `${label}: before the host's recording answers, no bar is drawn`);

        // The host's ranges arrive: the next timeupdate reads them, and its highlight is a marker on the bar.
        await ev(`(() => { window.demoHost.answer(); const v = document.querySelector('video'); v.currentTime = v.currentTime; return v.play(); })()`);
        await h.eventually(async () => {
            const r = await ev(`(() => { const t = document.querySelector('.overlay > .ovp-timeline .ovtl-track'); if (!t) return null; const b = t.getBoundingClientRect(), v = document.querySelector('video').getBoundingClientRect();
                return b.width > 0 && b.top >= v.top - 0.5 && b.bottom <= v.bottom + 0.5; })()`);
            assert.ok(r, `${label}: the host's ranges put the shared bar in its overlay, on the picture`);
        }, { timeout: 8000 });
        await h.eventually(async () => assert.deepStrictEqual(await ev(`[...document.querySelectorAll('.ovtl-marker')].map((m) => [m.dataset.kind, m.title])`), [['highlight', 'Big play']], `${label}: the host's highlight is a marker`));
        assert.deepStrictEqual(await ev(`document.querySelectorAll('.ovtl-seg.is-range').length`), 2, `${label}: both recording parts are on the bar`);

        // The hover picture of the part under the pointer, then the press: to the host, which plays that part.
        for (const [frac, part] of [[0.25, 'earlier'], [0.75, 'recording']]) {
            const bar = await box('.ovtl-track');
            const x = bar.left + bar.width * frac;
            if (touch) {
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x - 4, y: bar.y }] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: bar.y }] });
            } else await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: bar.y });
            await h.eventually(async () => {
                const pic = await ev(`(() => { const p = document.querySelector('.ovtl-preview'), t = p.querySelector('.ovtl-thumb'); return { shown: p.classList.contains('is-show'), url: t.style.backgroundImage, y: parseFloat(t.style.backgroundPositionY) || 0 }; })()`);
                assert.ok(pic.shown && pic.url.includes(`/frames/${part}.svg`), `${label}: over the ${part} part, its own picture (${JSON.stringify(pic)})`);
                // A quarter of the way into a part is its tile 50 (row 5 of 10): each part's pictures from its own zero.
                assert.ok(pic.y < 0, `${label}: the ${part} picture is the tile at its own moment, not its first (${pic.y})`);
            });
            if (touch) await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            else { await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: bar.y, button: 'left', clickCount: 1 }); await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: bar.y, button: 'left', clickCount: 1 }); }
            await h.eventually(async () => {
                const s = await host();
                assert.ok(s.part === part && Math.abs(s.lastAlong - frac) < 0.04 && Math.abs(s.along - frac) < 0.04, `${label}: the press went to the host's seek, the ${part} part (${JSON.stringify(s)})`);
            });
        }

        // Next moment steps to the highlight, through the host.
        await ev(`window.demoPlayer.part('timeline').timeline.seek(window.demoHost.timeline.start + 0.2 * (window.demoHost.timeline.liveEdge - window.demoHost.timeline.start))`);
        await control('.ovtl-btn[aria-label="Next moment"]', 'Next moment');
        await h.eventually(async () => { const s = await host(); assert.ok(Math.abs(s.lastAlong - 0.4) < 0.001 && s.part === 'earlier', `${label}: Next moment goes to the host's highlight (${JSON.stringify(s)})`); });

        // Copy link to this moment: the host's moment, in the page's own address.
        const at = (await host()).at;
        await control('.ovtl-btn[aria-label="Share at this moment"]', 'Copy link');
        const link = await h.eventually(async () => {
            const l = await ev(`({ clip: window.__clip || '', shared: window.demoHost.shared.slice(-1)[0] || null, said: document.querySelector('.ovtl-btn[aria-label="Share at this moment"] .ovtl-btn-t').textContent })`);
            assert.ok(l.shared && l.clip === l.shared[1], `${label}: the link is copied and the host hears it (${JSON.stringify(l)})`);
            return l;
        });
        assert.strictEqual(link.said, 'Link copied', `${label}: and says so`);
        assert.ok(Math.abs(Date.parse(new URL(link.clip).searchParams.get('t')) - at) < 1000, `${label}: the link is the host's moment (${link.clip})`);

        // LIVE: to the host, as a seek to its live picture.
        await control('.ovtl-btn.is-golive', 'LIVE');
        await h.eventually(async () => { const s = await host(); assert.deepStrictEqual([s.part, s.how, s.lastAlong], ['live', 'button', 1], `${label}: LIVE goes to the host's seek, at the live edge (${JSON.stringify(s)})`); });

        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

// In place on a live picture (controls: { player: { inPlace, live } }): the picture's presses are the host's.
async function checkPicture(browser, base, width, mode) {
    const label = `the host's picture at ${width}, ${mode}`;
    const { p, ev, touch, press, twice, onPicture, player } = await page(browser, width);
    try {
        // Before the host's recording answers: the shared row alone (with the live bar too it covers a phone's picture).
        await p.goto(`${base}/docs/player-demo.html?preset=live&host=1&bar=1&feed=1&wait=1`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        await ev('window.demoPlayer.ready.then(() => true)');
        await ev(`document.querySelector('video').play().then(() => true)`);
        const before = await player();
        assert.strictEqual(before.paused, false, `${label}: the host's video plays`);
        await ev(`document.querySelector('.ov-player').classList.add('is-idle')`);
        // In the middle, above the big button, where player.js's own double tap plays or pauses once the controls show.
        const spot = await onPicture(0.5, 0.15);
        assert.ok(spot.video, `${label}: the point pressed is the picture (${spot.on} is on top)`);
        await press(spot.x, spot.y);
        await h.eventually(async () => assert.ok(await ev(`!document.querySelector('.ov-player').classList.contains('is-idle')`), `${label}: a press on the picture still shows the controls`));
        await new Promise((ok) => setTimeout(ok, 400));
        const shown = await onPicture(0.5, 0.15);   // the controls now show: still the picture there
        assert.ok(shown.video, `${label}: with the controls shown, the point pressed is still the picture (${shown.on} is on top)`);
        await ev(`(() => { window.__ups = 0; document.querySelector('video').addEventListener('pointerup', () => { window.__ups += 1; }); })()`);
        await twice(shown.x, shown.y);
        await new Promise((ok) => setTimeout(ok, 400));
        assert.strictEqual(await ev('window.__ups'), 2, `${label}: both presses reached the picture`);
        assert.deepStrictEqual(await player(), before, `${label}: a ${touch ? 'tap and a double tap' : 'click and a double click'} on the picture are the host's (nothing paused, skipped or filled the screen)`);

        // No frame is copied from the picture while it plays: an in-place player never shows a poster of its own.
        const copied = await ev(`(async () => { window.__copied = 0; const v = document.querySelector('video'); for (let i = 1; i <= 5; i++) { v.currentTime = v.currentTime + 1.5; await new Promise((ok) => setTimeout(ok, 20)); } v.pause(); return window.__copied; })()`);
        assert.strictEqual(copied, 0, `${label}: no frame is copied every second`);
        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

// Without the host's options nothing changes (Media and Video): the picture's presses and the copied frame are the player's.
async function checkRecording(browser, base, width, mode) {
    const label = `a player with no host options at ${width}, ${mode}`;
    const { p, ev, touch, press, twice, onPicture, player } = await page(browser, width);
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=audio`, { maxMs: 8000 });   // player.js on the same <video>, no timeline over it
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        await ev('window.demoPlayer.ready.then(() => true)');
        await ev(`document.querySelector('video').play().then(() => true)`);
        const copied = await ev(`(async () => { window.__copied = 0; const v = document.querySelector('video'); for (let i = 1; i <= 3; i++) { v.currentTime = v.currentTime + 1.5; await new Promise((ok) => setTimeout(ok, 20)); } return window.__copied; })()`);
        assert.ok(copied > 0, `${label}: the player still keeps a frame to hold over a gap (${copied})`);
        const spot = await onPicture(touch ? 0.85 : 0.15);
        assert.ok(spot.video, `${label}: the point pressed is the picture (${spot.on} is on top)`);
        if (touch) {
            const t0 = (await player()).t;
            await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
            await press(spot.x, spot.y);   // the tap that shows the controls starts no double tap
            await new Promise((ok) => setTimeout(ok, 400));
            await twice(spot.x, spot.y);
            await h.eventually(async () => assert.strictEqual((await player()).t, t0 + 10, `${label}: a double tap on the right still skips 10 s`));
        } else {
            await press(spot.x, spot.y);
            await h.eventually(async () => assert.strictEqual((await player()).paused, true, `${label}: a click on the picture still pauses`));
        }
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovplayer-feed-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        await checkHost(browser, base, 390, 'dark');
        await checkHost(browser, base, 1280, 'light');
        await checkPicture(browser, base, 390, 'light');
        await checkPicture(browser, base, 1280, 'dark');
        await checkRecording(browser, base, 390, 'light');
        await checkRecording(browser, base, 1280, 'dark');
        console.log("ov-player-host-feed-chrome: at 390 and 1280 the host's ranges, highlights and per-part pictures feed the shared bar, every press and LIVE go to its seek, the link is its moment, the picture's presses are its own and no frame is copied; a player with no host options is as before");
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
