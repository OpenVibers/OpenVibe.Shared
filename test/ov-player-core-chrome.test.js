'use strict';
// One player for every site (plan-one-player §4, the owner 12-27: the seek picture "never seem to work properly on live
// or video or etc"). The control-parity test the plan asks for, in real Chrome, on the demo page itself
// (docs/player-demo.html) with a Media timeline that answers ready: for each preset at 390 (touch) and 1280 (mouse),
// dark and light, with a caption track where the preset has captions (and a recording without one),
//   - the parts the preset names are on, and only the files they need were loaded;
//   - every control is there, a 44 px target on touch, not covered, and does what it says when pressed for real
//     (play and pause, mute, speed kept in OVPlayerPrefs at 1280, captions choices, fullscreen, seek to where it was pressed);
//   - the hover picture shows (the timeline answered ready), lies inside the player, and nothing covers it;
//   - no sideways scroll;
//   - destroy() gives the <video> back with none of the player's listeners left, and a second create works the same.
// Plus: an unknown control is warned about and left out, and controls turn parts on and off.
// And a live host that keeps its own picture (OpenVibe.Live #2106: ?preset=live&host=1), at 390 and 1280: the bar sits in
// the host's overlay on the video, each press on it goes to the host (which plays an earlier part or the recording from
// its own zero) and the bar takes its place from the host; the kept speed plays on a rewind and 1x at the live edge.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const files = require('../files');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-player-core-chrome: skipped (no Chrome)'); process.exit(0); }

const SERVED = new Set([...files.BROWSER, ...files.STYLES]);
const HOUR = 3600000;
const FRAMES = { status: 'ready', max_distance_ms: 60000, recent: [], sheets: [{ url: '/frames/s0.svg', from_ms: 0, to_ms: HOUR, cols: 10, rows: 10, tile_w: 160, tile_h: 90,
    tiles: Array.from({ length: 100 }, (_, i) => ({ index: i, at_ms: i * 36000 })) }] };

// Before the demo's own script: a <video> that plays without a file, and a count of the listeners on it, the window
// and the document (so destroy() can be held to taking its own away).
const STUB = `<script>
(() => {
    const live = /preset=live/.test(location.search);
    const v = document.querySelector('.box video');
    let playing = false, t = 0;
    Object.defineProperty(v, 'paused', { get: () => !playing });
    Object.defineProperty(v, 'ended', { get: () => false });
    Object.defineProperty(v, 'duration', { get: () => (live ? Infinity : 3000) });
    Object.defineProperty(v, 'readyState', { get: () => 4 });
    Object.defineProperty(v, 'currentTime', { get: () => t, set: (x) => { t = +x; for (const e of ['seeking', 'timeupdate', 'seeked']) v.dispatchEvent(new Event(e)); } });
    v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
    v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
    const P = EventTarget.prototype, add = P.addEventListener, rem = P.removeEventListener, kept = [];
    const cap = (o) => !!(o === true || (o && o.capture));
    const find = (t, ty, f, o) => kept.findIndex((k) => k[0] === t && k[1] === ty && k[2] === f && k[3] === cap(o));
    P.addEventListener = function (ty, f, o) { if (f && find(this, ty, f, o) < 0) kept.push([this, ty, f, cap(o)]); return add.call(this, ty, f, o); };
    P.removeEventListener = function (ty, f, o) { const i = find(this, ty, f, o); if (i >= 0) kept.splice(i, 1); return rem.call(this, ty, f, o); };
    window.__listeners = () => ({ video: kept.filter((k) => k[0] === v).length, window: kept.filter((k) => k[0] === window).length, document: kept.filter((k) => k[0] === document).length });
    window.__warned = [];
    const warn = console.warn; console.warn = (...a) => { window.__warned.push(a.join(' ')); warn.apply(console, a); };
})();
</script>`;

const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/docs/player-demo.html') {
        const html = fs.readFileSync(path.join(root, 'docs/player-demo.html'), 'utf8').replace('<script src="../ov-player-core.js">', `${STUB}\n<script src="../ov-player-core.js">`);
        res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html);
    }
    if (p === '/v1/timelines/med_demo') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ frames: FRAMES, ranges: [{ from_ms: 0, to_ms: HOUR }] })); }
    if (p.startsWith('/frames/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456"/></svg>'); }
    const f = p.slice(1);
    if (SERVED.has(f)) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, f))); }
    res.writeHead(404); res.end();
});

const PARTS = { recording: ['prefs', 'player', 'captions', 'timeline'], clip: ['prefs', 'player', 'captions', 'timeline'], live: ['prefs', 'player', 'timeline'], audio: ['prefs', 'player', 'captions'] };
const FILES = { prefs: ['player-prefs.js'], player: ['player.css', 'player.js'], captions: ['ov-captions.js'], timeline: ['ov-seek-preview.js', 'ov-timeline.js'] };

async function check(browser, base, preset, width, mode, captions) {
    const label = `${preset} at ${width}, ${mode}${captions ? ', with captions' : ''}`;
    const touch = width < 700;
    const p = await h.openPage(browser, await browser.newContext(), { width, height: touch ? 844 : 800 });
    const ev = (js) => p.evaluate(js);
    const centre = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2, at = document.elementFromPoint(x, y);
        return { x, y, w: r.width, h: r.height, shown: !e.hidden && r.width > 0 && getComputedStyle(e).visibility !== 'hidden', top: !!at && (at === e || e.contains(at)), on: at ? String(at.className || at.tagName) : '' }; })()`);
    const press = async (x, y) => {
        if (touch) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        }
    };
    // A control: there, big enough, not covered, then pressed for real.
    const control = async (sel, what) => {
        const c = await h.eventually(async () => {
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
            const at = await centre('.ov-player');
            if (!touch) await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
            const r = await centre(sel);
            assert.ok(r && r.shown, `${label}: ${what} is there (${sel})`);
            assert.ok(r.top, `${label}: nothing covers ${what} (${r.on} is on top)`);
            return r;
        });
        if (touch) assert.ok(c.w >= 44 - 0.5 && c.h >= 44 - 0.5, `${label}: ${what} is a 44 px target on touch (${c.w}×${c.h})`);
        await press(c.x, c.y);
        return c;
    };
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=${preset}&frames=/v1/timelines/med_demo${captions ? '&captions=1' : ''}`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        const parts = await ev('window.demoPlayer.ready.then((x) => x.parts.slice())');
        assert.deepStrictEqual(parts, PARTS[preset].filter((n) => captions || n !== 'captions'), `${label}: the preset's parts are on`);
        const loaded = await ev(`[...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((n) => new URL(n.src || n.href).pathname.slice(1)).filter((f) => f !== 'ov-player-core.js')`);
        const want = [...new Set(parts.flatMap((n) => FILES[n]))].sort();
        assert.deepStrictEqual([...new Set(loaded.filter((f) => !/^ov-(timeline|captions)\.css$/.test(f)))].sort(), want, `${label}: only the files the preset needs (${loaded.join(', ')})`);

        if (!captions) assert.ok(await ev(`!document.querySelector('.ovc-cc') && (!document.querySelector('.ov-player-cc') || document.querySelector('.ov-player-cc').hidden)`), `${label}: no CC button on a video with no captions`);

        const timeline = parts.includes('timeline');
        if (timeline) {
            await h.eventually(async () => assert.ok(await ev(`!!document.querySelector('.ov-player-bar > .ovp-timeline .ovtl-track') && !document.querySelector('.ov-player-scrub') && parseFloat(getComputedStyle(document.querySelector('.ovtl-track')).height) > 0`),
                `${label}: the seek bar with pictures takes the scrubber's place`), { timeout: 8000 });
            await h.eventually(async () => assert.strictEqual(await ev('window.demoPlayer.part("timeline").timeline.preview()'), 'ready', `${label}: the timeline answered`), { timeout: 8000 });
            // The hover picture: shown (the timeline is ready), inside the player, nothing over it.
            const tr = await centre('.ovtl-track');
            const r0 = await ev(`(() => { const r = document.querySelector('.ovtl-track').getBoundingClientRect(); return { left: r.left, width: r.width }; })()`);
            const hx = r0.left + r0.width / 2;
            if (touch) {
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hx - 4, y: tr.y }] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: hx, y: tr.y }] });
            } else await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hx, y: tr.y });
            const m = await h.eventually(async () => {
                const got = await ev(`(() => { const pv = document.querySelector('.ovtl-preview'), th = pv.querySelector('.ovtl-thumb'), r = pv.getBoundingClientRect(), b = document.querySelector('.ov-player').getBoundingClientRect();
                    pv.style.pointerEvents = 'auto'; const over = new Set();
                    for (let i = 1; i < 8; i++) for (let j = 1; j < 6; j++) { const e = document.elementFromPoint(r.left + r.width * i / 8, r.top + r.height * j / 6); if (e && !pv.contains(e)) over.add(String(e.className || e.tagName)); }
                    pv.style.pointerEvents = '';
                    return { shown: pv.classList.contains('is-show'), picture: !th.classList.contains('is-empty') && /url\\(/.test(th.style.backgroundImage), over: [...over],
                        inside: r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5 && r.left >= b.left - 0.5 && r.right <= b.right + 0.5 }; })()`);
                assert.ok(got.shown && got.picture, `${label}: the hover shows a picture (${JSON.stringify(got)})`);
                return got;
            });
            assert.ok(m.inside, `${label}: the picture lies inside the player`);
            assert.deepStrictEqual(m.over, [], `${label}: nothing covers the picture`);
            if (touch) await p.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
            else await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
        }

        // A quick tap (a trackpad's press and release come within one frame, 12-28: it sought nothing): the video goes there too.
        if (timeline) {
            const quick = await ev(`(() => { const t = document.querySelector('.ovtl-track'), r = t.getBoundingClientRect(), v = document.querySelector('video');
                const at = { bubbles: true, cancelable: true, pointerId: 77, pointerType: '${touch ? 'touch' : 'mouse'}', button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
                t.dispatchEvent(new PointerEvent('pointerdown', at)); t.dispatchEvent(new PointerEvent('pointerup', { ...at, clientX: r.left + r.width * 0.6 }));
                const got = v.currentTime; return { got, scrubbing: !!document.querySelector('.is-scrubbing') }; })()`);
            const span = preset === 'live' ? 3600 : 3000;
            assert.ok(Math.abs(quick.got - span * 0.6) < span * 0.04 && !quick.scrubbing, `${label}: a quick tap seeks to where it was let go (${JSON.stringify(quick)} of ${span})`);
        }

        // Seek: pressed a quarter along, the video goes there.
        const bar = timeline ? '.ovtl-track' : '.ov-player-scrub';
        const sb = await ev(`(() => { const r = document.querySelector('${bar}').getBoundingClientRect(); return { x: r.left + r.width / 4, y: r.top + r.height / 2 }; })()`);
        await h.eventually(async () => {
            await press(sb.x, sb.y);
            const t = await ev('document.querySelector("video").currentTime');
            const span = preset === 'live' ? 3600 : 3000;
            assert.ok(Math.abs(t - span / 4) < span * 0.04, `${label}: seek lands a quarter along (${t} s of ${span})`);
        });

        await control('.ov-player-play', 'Play');
        await h.eventually(async () => assert.ok(await ev('!document.querySelector("video").paused'), `${label}: Play plays`));
        await control('.ov-player-play', 'Pause');
        await h.eventually(async () => assert.ok(await ev('document.querySelector("video").paused'), `${label}: Pause pauses`));
        await control('.ov-player-mute', 'Mute');
        await h.eventually(async () => assert.ok(await ev('document.querySelector("video").muted'), `${label}: Mute mutes`));
        // Speed: player.css keeps it (and PiP) off a phone's bar (520 px and under), as it does today.
        if (touch) assert.strictEqual(await ev(`getComputedStyle(document.querySelector('.ov-player-speed')).display`), 'none', `${label}: no Speed on a phone's bar, as today`);
        else {
            await control('.ov-player-speed', 'Speed');
            await h.eventually(async () => assert.deepStrictEqual(await ev('[document.querySelector("video").playbackRate, OVPlayerPrefs.get("rate")]'), [1.25, 1.25], `${label}: Speed changes the speed, and it is kept`));
        }
        if (parts.includes('captions')) {
            const cc = (await ev(`(() => { const b = document.querySelector('.ov-player-cc'); return b && !b.hidden; })()`)) ? '.ov-player-cc' : '.ovc-cc';
            await control(cc, 'Captions');
            await h.eventually(async () => assert.ok(await ev('!document.querySelector(".ovc-menu").hidden'), `${label}: Captions opens the caption choices`));
            await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
        }
        if (await ev(`!document.querySelector('.ov-player-full').hidden`)) {
            await control('.ov-player-full', 'Fullscreen');
            await h.eventually(async () => assert.ok(await ev(`document.fullscreenElement === document.querySelector('.ov-player')`), `${label}: Fullscreen fills the screen`));
            await ev('document.exitFullscreen()');
            await h.eventually(async () => assert.ok(await ev('!document.fullscreenElement'), `${label}: and leaves it`));
        }
        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);

        // destroy(): everything taken away, listeners included; a second player on the same video does the same.
        const cycle = () => ev(`(async () => { window.demoPlayer.destroy(); const v = document.querySelector('video');
            return { listeners: window.__listeners(), back: v.parentNode === document.querySelector('.box') && !document.querySelector('.ov-player, .ovp-timeline, .ovc') && !v.__ovPlayer && !v.classList.contains('ov-player-video') }; })()`);
        const first = await cycle();
        assert.ok(first.back, `${label}: destroy gives the video back as it was`);
        assert.strictEqual(first.listeners.video, 0, `${label}: no listener is left on the video`);
        const again = await ev(`window.demoPlayer = OVPlayer.create(document.querySelector('.box'), window.demoOptions); window.demoPlayer.ready.then((x) => x.parts.slice())`);
        assert.deepStrictEqual(again, parts, `${label}: a second create on the same video mounts the same parts`);
        const second = await cycle();
        assert.ok(second.back, `${label}: and its destroy gives it back too`);
        assert.deepStrictEqual(second.listeners, first.listeners, `${label}: a create and destroy leaves no listener behind on the video, the window or the document`);

        if (preset === 'recording' && width === 1280) {
            const plan = await ev(`OVPlayer.plan('recording', { nope: true, float: true, captions: false }).map((x) => x[0])`);
            assert.deepStrictEqual(plan, ['prefs', 'player', 'timeline', 'float'], 'controls turn parts on and off');
            assert.ok((await ev('window.__warned')).some((w) => /no control is called "nope"/.test(w)), 'an unknown control is warned about and left out');
        }
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

async function checkHost(browser, base, width, mode) {
    const label = `live host at ${width}, ${mode}`;
    const touch = width < 700;
    const p = await h.openPage(browser, await browser.newContext(), { width, height: touch ? 844 : 800 });
    const ev = (js) => p.evaluate(js);
    const press = async (x, y) => {
        if (touch) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        }
    };
    const where = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), v = document.querySelector('video'); if (!e) return null;
        const r = e.getBoundingClientRect(), b = v.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { left: r.left, width: r.width, h: r.height, y: r.top + r.height / 2, x: r.left + r.width / 2, top: !!at && (at === e || e.contains(at)), on: at ? String(at.className || at.tagName) : '',
            onVideo: r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5 && r.left >= b.left - 0.5 && r.right <= b.right + 0.5 }; })()`);
    const state = () => ev(`(() => { const v = document.querySelector('video'), t = window.demoPlayer.part('timeline').timeline, s = t.segments();
        return { rate: v.playbackRate, kept: OVPlayerPrefs.get('rate'), t: v.currentTime, part: window.demoHost.part, seeks: window.demoHost.seeks.length,
            along: (t.position() - s.start) / (s.liveEdge - s.start), at: t.position() }; })()`);
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=live&host=1`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        assert.deepStrictEqual(await ev('window.demoPlayer.ready.then((x) => x.parts.slice())'), ['prefs', 'timeline'], `${label}: prefs and the bar, the host's own picture`);
        assert.ok(await ev(`document.querySelector('video').parentNode === document.querySelector('.box') && !document.querySelector('.ov-player')`), `${label}: the <video> stays where the host put it`);
        const bar = await h.eventually(async () => {
            const r = await where('.overlay > .ovp-timeline .ovtl-track');
            assert.ok(r && r.width > 0 && r.h > 0, `${label}: the bar is in the host's overlay`);
            assert.ok(r.onVideo, `${label}: on the video, not below it`);
            assert.ok(r.top, `${label}: nothing covers the bar (${r.on} is on top)`);
            return r;
        }, { timeout: 8000 });
        assert.deepStrictEqual(await ev(`(() => { const t = document.querySelector('.overlay .ovtl-track'); return [t.getAttribute('role'), t.getAttribute('aria-label')]; })()`), ['slider', 'Seek'], `${label}: a screen reader hears the bar as the slider "Seek"`);
        await ev(`OVPlayerPrefs.set('rate', 1.5)`);   // kept from a recording, or another tab
        assert.deepStrictEqual(await ev('[document.querySelector("video").playbackRate, OVPlayerPrefs.get("rate")]'), [1, 1.5], `${label}: at the live edge the picture plays 1x`);

        // A quarter along: the earlier part, from its own zero; three quarters: the recording, from its own.
        for (const [frac, part] of [[0.25, 'earlier'], [0.75, 'recording']]) {
            await press(bar.left + bar.width * frac, bar.y);
            const s = await h.eventually(async () => {
                const got = await state();
                assert.ok(Math.abs(got.along - frac) < 0.04 && got.part === part, `${label}: the press went to the host, ${part} (${JSON.stringify(got)})`);
                return got;
            });
            assert.ok(Math.abs(s.t - 900) < 3600 * 0.04, `${label}: the host plays the ${part} from its own zero (${s.t} s)`);
            assert.deepStrictEqual([s.rate, s.kept], [1.5, 1.5], `${label}: a rewind plays the kept speed`);
        }
        const before = await state();
        await ev(`document.querySelector('video').currentTime += 60`);
        assert.ok(Math.abs((await state()).at - before.at - 60000) < 1, `${label}: the bar takes its place from the host`);

        const live = await where('.ovtl-btn.is-golive');
        assert.ok(live && live.top && live.onVideo, `${label}: Live is on the video and not covered (${live && live.on})`);
        if (touch) assert.ok(live.h >= 44 - 0.5, `${label}: Live is a 44 px target on touch (${live.h})`);
        await press(live.x, live.y);
        await h.eventually(async () => {
            const s = await state();
            assert.deepStrictEqual([s.part, s.rate, s.kept], ['live', 1, 1.5], `${label}: Live goes to the host, back to 1x, the speed still kept`);
        });
        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
        const after = await ev(`(() => { window.demoPlayer.destroy(); return { left: document.querySelector('.overlay').children.length, listeners: window.__listeners().video }; })()`);
        assert.deepStrictEqual(after, { left: 0, listeners: 0 }, `${label}: destroy empties the overlay and leaves no listener on the video`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovplayer-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        let i = 0;
        for (const preset of Object.keys(PARTS)) {
            // Captions load only for a video that has some: each preset with a captions part runs with a track, and
            // recording once more without one (no captions part, no captions file, no CC button).
            for (const width of [390, 1280]) await check(browser, base, preset, width, i++ % 2 ? 'light' : 'dark', PARTS[preset].includes('captions'));
            i++;
        }
        await check(browser, base, 'recording', 390, 'light', false);
        await checkHost(browser, base, 390, 'dark');
        await checkHost(browser, base, 1280, 'light');
        console.log('ov-player-core-chrome: recording, clip, live and audio at 390 and 1280, dark and light: every control there and doing what it says, the hover picture shown and uncovered, destroy leaves nothing behind; a live host keeps its picture, gets every seek and plays 1x at the edge');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
