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
// And the shared bar on that host's picture (OpenVibe.Live ask 57, ?preset=live&host=1&bar=1, then &canvas=1), at 390 and
// 1280: the <video> stays where the host put it, unwrapped, and a host move of it (the mini player) leaves the bar; the
// host's buttons stand in the row in its order, each a 44 px target on touch that reaches the host; Fullscreen fills the
// host's stage with its chat; J/L, 0-9 and the arrows do not seek a live picture; a canvas's play, volume and mute go to
// the host's functions; and a <video> swapped mid-play (a reconnect) keeps the same bar, never taken out, with the volume,
// the mute, the captions and the focus it had, while the old element is left with no listener.
// And the bar over a phone-wide picture (checkRow, checkStrip): with the live timeline in the row in place, at 320, 390 and
// 1280, mouse and touch, the timeline's buttons and the player's share one row, every control lies whole on the picture
// and on no other, each is 44 px high on touch, what does not fit is behind More (pressed for real, and its buttons still
// do what they say), and a press in the middle of the picture and 60 px above the track is the host's; and in a
// recording, a press on the strip above the track, and where the hover picture floats, reaches the picture.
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
    const fake = window.__fake = (v) => {
        let playing = false, t = 0;
        Object.defineProperty(v, 'paused', { get: () => !playing });
        Object.defineProperty(v, 'ended', { get: () => false });
        Object.defineProperty(v, 'duration', { get: () => (live ? Infinity : 3000) });
        Object.defineProperty(v, 'readyState', { get: () => 4 });
        Object.defineProperty(v, 'currentTime', { get: () => t, set: (x) => { t = +x; for (const e of ['seeking', 'timeupdate', 'seeked']) v.dispatchEvent(new Event(e)); } });
        v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
        v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
        return v;
    };
    fake(v);
    const P = EventTarget.prototype, add = P.addEventListener, rem = P.removeEventListener, kept = [];
    const cap = (o) => !!(o === true || (o && o.capture));
    const find = (t, ty, f, o) => kept.findIndex((k) => k[0] === t && k[1] === ty && k[2] === f && k[3] === cap(o));
    P.addEventListener = function (ty, f, o) { if (f && find(this, ty, f, o) < 0) kept.push([this, ty, f, cap(o)]); return add.call(this, ty, f, o); };
    P.removeEventListener = function (ty, f, o) { const i = find(this, ty, f, o); if (i >= 0) kept.splice(i, 1); return rem.call(this, ty, f, o); };
    window.__on = (el) => kept.filter((k) => k[0] === el).length;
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

async function checkInPlace(browser, base, width, mode, canvas) {
    const label = `shared bar in place${canvas ? ' on a canvas' : ''} at ${width}, ${mode}`;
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
    const pic = canvas ? 'canvas' : 'video';
    // A control on the picture: there, inside the picture, not covered, 44 px on touch; then pressed for real. One that
    // did not fit the row is in the More menu: More is pressed first.
    const control = async (sel, what) => {
        if (await ev(`!!document.querySelector('.ov-player-more-menu[hidden] ${sel}')`)) await control('.ov-player-more', 'More');
        const c = await h.eventually(async () => {
            if (!touch) await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width / 2, y: 200 });
            else await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
            const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}), b = document.querySelector('.box').getBoundingClientRect(); if (!e) return null;
                const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, shown: !e.hidden && r.width > 0, top: !!at && (at === e || e.contains(at)), on: at ? String(at.className || at.tagName) : '',
                    onPicture: r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5 && r.left >= b.left - 0.5 && r.right <= b.right + 0.5 }; })()`);
            assert.ok(r && r.shown, `${label}: ${what} is there (${sel})`);
            assert.ok(r.onPicture, `${label}: ${what} is on the picture`);
            assert.ok(r.top, `${label}: nothing covers ${what} (${r.on} is on top)`);
            return r;
        });
        if (touch) assert.ok(c.w >= 44 - 0.5 && c.h >= 44 - 0.5, `${label}: ${what} is a 44 px target on touch (${c.w}×${c.h})`);
        await press(c.x, c.y);
        return c;
    };
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=live&host=1&bar=1${canvas ? '&canvas=1' : ''}`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        const parts = await ev('window.demoPlayer.ready.then((x) => x.parts.slice())');
        assert.deepStrictEqual(parts, canvas ? ['prefs', 'player', 'captions'] : ['prefs', 'player', 'captions', 'timeline'], `${label}: the parts are on`);
        // In place: the picture is where the host put it, unwrapped; the controls are a layer over it.
        assert.deepStrictEqual(await ev(`(() => { const m = document.querySelector('${pic}'); return [m.parentNode.className, !!m.closest('.ov-player'), document.querySelector('.ov-player').parentNode.className, m === window.demoPlayer.media]; })()`),
            ['box', false, 'box', true], `${label}: the ${pic} stays in the host's box, unwrapped, and the controls sit beside it`);
        if (canvas) assert.ok(await ev(`[...document.querySelectorAll('script[src]')].some((s) => /ov-player-canvas\.js/.test(s.src))`), `${label}: the canvas file is loaded`);
        else assert.ok(!(await ev(`[...document.querySelectorAll('script[src]')].some((s) => /ov-player-canvas\.js/.test(s.src))`)), `${label}: no canvas file for a <video>`);
        if (!canvas) await h.eventually(async () => assert.ok(await ev(`!!document.querySelector('.ov-player-bar > .ovp-timeline .ovtl-track')`), `${label}: the live bar takes the scrubber's place in the shared row`), { timeout: 8000 });

        // The host's buttons: in the row, in its order, after Play and before Fullscreen, and those that do not fit (from
        // the last) in the More menu, in the same order; each reaches the host.
        const names = (sel) => ev(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((b) => !b.hidden && getComputedStyle(b).display !== 'none').map((b) => b.className.replace(/^ov-player-btn /, '').split(' ')[0])`);
        const order = await names('.ov-player-row button'), folded = await names('.ov-player-more-menu button');
        const at = (n) => order.indexOf(n), mine = (list) => list.filter((n) => n.startsWith('demo-'));
        assert.deepStrictEqual([...mine(order), ...mine(folded)], ['demo-stats', 'demo-clip', 'demo-chat'], `${label}: the host's buttons keep its order (row: ${order.join(', ')}; More: ${folded.join(', ')})`);
        assert.ok(mine(order).every((n) => at('ov-player-play') < at(n) && at(n) < at('ov-player-full')), `${label}: the host's buttons in the row stand after Play and before Fullscreen (${order.join(', ')})`);
        for (const name of ['stats', 'clip', 'chat']) await control(`.demo-${name}`, `the host's ${name} button`);
        await h.eventually(async () => assert.deepStrictEqual(await ev('window.demoHost.pressed'), ['stats', 'clip', 'chat'], `${label}: each press reaches the host`));
        assert.ok(await ev(`(() => { const r = document.querySelector('.ov-player').getBoundingClientRect(); return [...document.querySelectorAll('.ov-player-row > *, .ov-player-slot > *')].every((e) => { const b = e.getBoundingClientRect(); return !b.width || (b.left >= r.left - 0.5 && b.right <= r.right + 0.5); }); })()`), `${label}: the whole row fits on the picture`);

        // Play, mute: to the media, or for a canvas to the host's functions.
        await control('.ov-player-play', 'Play');
        if (canvas) {
            await h.eventually(async () => assert.ok((await ev('window.demoHost.calls')).some((c) => c[0] === 'pause'), `${label}: Pause goes to the host`));
            await control('.ov-player-play', 'Play');
            await h.eventually(async () => assert.ok((await ev('window.demoHost.calls')).some((c) => c[0] === 'play'), `${label}: Play goes to the host`));
            await control('.ov-player-mute', 'Mute');
            await h.eventually(async () => assert.ok((await ev('window.demoHost.calls')).some((c) => c[0] === 'mute' && c[1] === true), `${label}: Mute goes to the host`));
            if (await ev(`getComputedStyle(document.querySelector('.ov-player-volume-slider')).display !== 'none'`)) {
                await ev(`(() => { const s = document.querySelector('.ov-player-volume-slider'); s.value = '0.3'; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
                await h.eventually(async () => assert.ok((await ev('window.demoHost.calls')).some((c) => c[0] === 'volume' && Math.abs(c[1] - 0.3) < 0.01), `${label}: the volume goes to the host`));
            }
        } else await h.eventually(async () => assert.ok(await ev('!document.querySelector("video").paused'), `${label}: Play plays the host's video`));

        // No seek keys on a live picture: J, L, 0-9 and the arrows are not taken (the host's own keys get the arrows).
        const keys = await ev(`(() => { const b = document.querySelector('.ov-player-play'); b.focus(); const m = window.demoPlayer.media, t0 = m.currentTime;
            const out = {}; for (const k of ['j', 'l', '5', '0', 'ArrowLeft', 'ArrowRight']) out[k] = b.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
            return { out, moved: Math.abs(m.currentTime - t0) > (${canvas ? 1 : 0}) }; })()`);
        assert.deepStrictEqual(keys, { out: { j: true, l: true, 5: true, 0: true, ArrowLeft: true, ArrowRight: true }, moved: false }, `${label}: no seek key is taken on a live picture`);

        // Fullscreen fills the host's stage, its chat beside the picture.
        await control('.ov-player-full', 'Fullscreen');
        await h.eventually(async () => assert.ok(await ev(`document.fullscreenElement === document.querySelector('.stage')`), `${label}: Fullscreen fills the stage with its chat`));
        await h.eventually(async () => assert.strictEqual(await ev(`document.querySelector('.ov-player-full').getAttribute('aria-label')`), 'Exit fullscreen (f)', `${label}: and says how to leave it`));
        await ev('document.exitFullscreen()');
        await h.eventually(async () => assert.ok(await ev('!document.fullscreenElement'), `${label}: and leaves it`));

        if (!canvas) {
            // The host moves its picture (the mini player): the bar stays on the stage and still drives it.
            const moved = await ev(`(() => { const v = document.querySelector('video'), mini = document.createElement('div'); mini.className = 'mini'; document.body.append(mini); mini.append(v);
                v.pause(); document.querySelector('.ov-player-play').click(); const r = { bar: document.querySelector('.ov-player').parentNode.className, playing: !v.paused }; document.querySelector('.box').prepend(v); mini.remove(); return r; })()`);
            assert.deepStrictEqual(moved, { bar: 'box', playing: true }, `${label}: a host move of the video leaves the bar on the stage, still driving it`);

            // A reconnect mid-play: the host puts a new <video> in; the same bar follows it.
            const swap = await ev(`(async () => {
                const old = document.querySelector('video'), bar = document.querySelector('.ov-player'), mute = document.querySelector('.ov-player-mute');
                if (old.paused) await old.play();
                old.volume = 0.4; old.muted = true;
                window.demoPlayer.part('captions').push({ text: 'Still here', durMs: 600000 });
                mute.focus();
                const out = []; const mo = new MutationObserver((rs) => rs.forEach((r) => r.removedNodes.forEach((n) => { if (n.nodeType === 1 && (n === bar || n.contains(document.querySelector('.ov-player-bar')))) out.push(n.className); })));
                mo.observe(document.body, { childList: true, subtree: true });
                const next = window.__fake(document.createElement('video'));
                next.playsInline = true;
                await next.play();
                const idle = bar.classList.contains('is-idle');
                old.replaceWith(next);
                window.demoPlayer.setMedia(next);
                await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
                mo.disconnect();
                document.querySelector('.ov-player-play').click();
                return { same: document.querySelector('.ov-player') === bar, removed: out, idle: bar.classList.contains('is-idle') === idle, focus: document.activeElement === mute,
                    volume: next.volume, muted: next.muted, media: window.demoPlayer.media === next, paused: next.paused, oldLeft: window.__on(old),
                    caption: (document.querySelector('.ovc-lines') || {}).textContent || '', label: mute.getAttribute('aria-label') };
            })()`);
            assert.deepStrictEqual(swap, { same: true, removed: [], idle: true, focus: true, volume: 0.4, muted: true, media: true, paused: true, oldLeft: 0, caption: 'Still here', label: 'Unmute (m)' },
                `${label}: after a swap mid-play the same bar (never taken out, not shown or hidden by it) drives the new video with its volume, mute, captions and focus, and the old one is left with no listener`);
        }
        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
        const after = await ev(`(() => { const m = window.demoPlayer.media; window.demoPlayer.destroy(); return { left: !!document.querySelector('.ov-player, .ovc'), at: m.parentNode.className, stood: '__ovStand' in m, listeners: window.__on(m) }; })()`);
        assert.deepStrictEqual(after, { left: false, at: 'box', stood: false, listeners: 0 }, `${label}: destroy takes the layer away and leaves the picture as the host had it`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

// The bar over a phone-wide picture: the shared row in place with the live timeline in it (?preset=live&host=1&bar=1).
async function checkRow(browser, base, width, touch, mode) {
    const label = `the one row in place at ${width}, ${touch ? 'touch' : 'mouse'}, ${mode}`;
    const p = await h.openPage(browser, await browser.newContext(), { width, height: width < 700 ? 844 : 800 });
    const ev = (js) => p.evaluate(js);
    await p.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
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
    // Every control that shows, as plain numbers: where it is, what it is, and what is on top at its centre.
    const shown = (scope) => ev(`(() => { const v = document.querySelector('video').getBoundingClientRect();
        const list = [...document.querySelectorAll(${JSON.stringify(scope)})].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })
            .map((e) => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return { name: e.getAttribute('aria-label') || e.className, cls: String(e.className), l: r.left, t: r.top, r: r.right, b: r.bottom, track: e.classList.contains('ovtl-track'), top: !!at && (at === e || e.contains(at)), on: at ? String(at.className || at.tagName) : '' }; });
        return { pic: { l: v.left, t: v.top, r: v.right, b: v.bottom }, list }; })()`);
    const fits = (pic, list, where) => {
        for (const c of list) {
            assert.ok(c.l >= pic.l - 0.5 && c.r <= pic.r + 0.5 && c.t >= pic.t - 0.5 && c.b <= pic.b + 0.5, `${label}: ${c.name} lies whole on the picture${where} (${JSON.stringify(c)}, picture ${JSON.stringify(pic)})`);
            assert.ok(c.top, `${label}: nothing covers ${c.name}${where} (${c.on} is on top)`);
            if (touch && !c.track) assert.ok(c.b - c.t >= 44 - 0.5, `${label}: ${c.name} is 44 px high on touch${where} (${c.b - c.t})`);
        }
        for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) {
            assert.ok(Math.min(a.r, b.r) - Math.max(a.l, b.l) <= 0.5 || Math.min(a.b, b.b) - Math.max(a.t, b.t) <= 0.5, `${label}: ${a.name} and ${b.name} do not lie on each other${where}`);
        }
    };
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=live&host=1&bar=1`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        assert.strictEqual(await ev(`matchMedia('(pointer: coarse)').matches`), touch, `${label}: the page has a ${touch ? 'touch screen' : 'mouse'}`);
        await ev('window.demoPlayer.ready.then(() => true)');
        await h.eventually(async () => assert.ok(await ev(`!!document.querySelector('.ov-player.is-one-row > .ov-player-bar > .ovp-timeline .ovtl-track')`), `${label}: the live bar is in the row`), { timeout: 8000 });
        await ev(`document.querySelector('video').play().then(() => true)`);
        if (!touch) await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width / 2, y: 300 });
        await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);

        // One row under the track: the timeline's buttons and the player's, every control whole, none on another.
        const row = await h.eventually(async () => {
            const r = await shown('.ov-player-bar button:not(.ov-player-more-menu *), .ov-player-volume-slider, .ovtl-track');
            fits(r.pic, r.list, '');
            return r;
        });
        const buttons = row.list.filter((c) => !c.track), track = row.list.find((c) => c.track);
        const play = buttons.find((c) => /ov-player-play/.test(c.cls));
        assert.ok(buttons.every((c) => Math.abs((c.t + c.b) / 2 - (play.t + play.b) / 2) <= 3), `${label}: the timeline's buttons and the player's share one row (${buttons.map((c) => `${c.name}@${Math.round(c.t)}`).join(', ')})`);
        for (const [cls, name] of [['ov-player-play', 'Play'], ['ov-player-mute', 'Mute'], ['is-golive', 'Go live'], ['ov-player-full', 'Fullscreen']]) assert.ok(buttons.some((c) => c.cls.split(' ').includes(cls)), `${label}: ${name} is in the row`);
        assert.ok(track.b <= play.t + 0.5, `${label}: the track is above the row`);
        const bar = await ev(`(() => { const t = document.querySelector('.ovtl-track').getBoundingClientRect(), w = document.querySelector('.ovtl-trackwrap').getBoundingClientRect(); return t.top - w.top; })()`);
        assert.ok(bar <= 0.5, `${label}: no strip is kept above the track (${bar} px)`);

        // A press in the middle of the picture and 60 px above the track is the host's: the picture gets it, nothing pauses.
        const spots = await ev(`(() => { const v = document.querySelector('video'), r = v.getBoundingClientRect(), t = document.querySelector('.ovtl-track').getBoundingClientRect();
            window.__ups = 0; v.addEventListener('pointerup', () => { window.__ups += 1; });
            return [[r.left + r.width / 2, r.top + r.height / 2], [r.left + r.width / 2, t.top - 60]].map(([x, y]) => { const at = document.elementFromPoint(x, y); return { x, y, inside: y >= r.top, video: at === v, on: at ? String(at.className || at.tagName) : '' }; }); })()`);
        for (const [i, s] of spots.entries()) {
            const where = i ? '60 px above the track' : 'the middle of the picture';
            assert.ok(s.inside && s.video, `${label}: ${where} is the picture (${s.on} is on top)`);
            await press(s.x, s.y);
        }
        await h.eventually(async () => assert.strictEqual(await ev('window.__ups'), 2, `${label}: both presses reached the host's picture`));
        assert.strictEqual(await ev(`document.querySelector('video').paused`), false, `${label}: and nothing paused it`);

        // What does not fit is behind More: its menu lies on the picture, its buttons whole, and still do what they say.
        const folded = await ev(`[...document.querySelectorAll('.ov-player-more-menu button')].map((b) => b.getAttribute('aria-label'))`);
        if (width < 700) assert.ok(folded.includes('Share at this moment') && folded.includes('Stream stats'), `${label}: what does not fit is in More (${folded.join(', ')})`);
        if (folded.length) {
            await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
            const more = row.list.find((c) => /ov-player-more/.test(c.cls));
            assert.ok(more, `${label}: More is in the row`);
            await press((more.l + more.r) / 2, (more.t + more.b) / 2);
            const menu = await h.eventually(async () => {
                const m = await shown('.ov-player-more-menu:not([hidden]) button');
                assert.strictEqual(m.list.length, folded.length, `${label}: More opens its menu`);
                fits(m.pic, m.list, ' in More');
                return m;
            });
            const back = menu.list.find((c) => c.name === 'Back 10 seconds') || menu.list.find((c) => c.name === 'Share at this moment');
            const seeks = await ev('window.demoHost.seeks.length');
            await press((back.l + back.r) / 2, (back.t + back.b) / 2);
            if (back.name === 'Back 10 seconds') await h.eventually(async () => assert.strictEqual(await ev('window.demoHost.seeks.length'), seeks + 1, `${label}: Back 10 seconds in More goes to the host's seek`));
            await h.eventually(async () => assert.ok(await ev(`document.querySelector('.ov-player-more-menu').hidden && document.querySelector('.ov-player-more').getAttribute('aria-expanded') === 'false'`), `${label}: a press in More closes it`));
            // Open again, then the controls fade (idle): the menu goes with them and does not come back open.
            await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
            await press((more.l + more.r) / 2, (more.t + more.b) / 2);
            await h.eventually(async () => assert.ok(await ev(`!document.querySelector('.ov-player-more-menu').hidden`), `${label}: More opens its menu again`));
            await ev(`document.querySelector('.ov-player').classList.add('is-idle')`);
            await h.eventually(async () => assert.ok(await ev(`document.querySelector('.ov-player-more-menu').hidden`), `${label}: the controls fading close the menu`));
        } else assert.ok(!row.list.some((c) => /ov-player-more/.test(c.cls)), `${label}: with nothing left over there is no More`);
        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

// A recording (Media, Video): the seek bar keeps a strip above its track for the hover picture; a press there, and where
// the hover picture floats, reaches the picture (the track and the buttons still take theirs).
async function checkStrip(browser, base, width, mode) {
    const touch = width < 700;
    const label = `the strip above a recording's track at ${width}, ${mode}`;
    const p = await h.openPage(browser, await browser.newContext(), { width, height: touch ? 844 : 800 });
    const ev = (js) => p.evaluate(js);
    try {
        await p.goto(`${base}/docs/player-demo.html?preset=recording`, { maxMs: 8000 });
        await ev(`document.documentElement.style.colorScheme = '${mode}'`);
        await ev('window.demoPlayer.ready.then(() => true)');
        await h.eventually(async () => assert.ok(await ev(`!!document.querySelector('.ov-player-bar > .ovp-timeline .ovtl-track')`), `${label}: the seek bar is in the player's bar`), { timeout: 8000 });
        await ev(`(async () => { await document.querySelector('video').play(); window.__ups = 0; document.querySelector('video').addEventListener('pointerup', () => { window.__ups += 1; }); return true; })()`);
        const t = await ev(`(() => { const r = document.querySelector('.ovtl-track').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top }; })()`);
        if (touch) {
            await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: t.x - 4, y: t.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: t.x, y: t.y }] });
        } else await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: t.x, y: t.y });
        // The hover picture (a drag on touch) floats above the track and takes no press: the picture is under it.
        const card = await h.eventually(async () => {
            const c = await ev(`(() => { const p = document.querySelector('.ovtl-preview'), r = p.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return { shown: p.classList.contains('is-show'), bottom: r.bottom, video: at === document.querySelector('video'), on: at ? String(at.className || at.tagName) : '' }; })()`);
            assert.ok(c.shown, `${label}: the hover picture shows`);
            return c;
        });
        assert.ok(card.bottom <= t.top + 0.5, `${label}: the hover picture floats above the track`);
        assert.ok(card.video, `${label}: the hover picture takes no press: the picture is under it (${card.on} is on top)`);
        if (touch) await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
        // A press on the strip, between the top of the picture and the track.
        const spot = await ev(`(() => { const v = document.querySelector('video'), r = v.getBoundingClientRect(), x = r.left + r.width / 2, y = Math.max(r.top + 4, ${t.top} - 30), at = document.elementFromPoint(x, y);
            return { x, y, video: at === v, on: at ? String(at.className || at.tagName) : '' }; })()`);
        assert.ok(spot.video, `${label}: the strip above the track is the picture's (${spot.on} is on top)`);
        const ups = await ev('window.__ups');
        if (touch) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: spot.x, y: spot.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await h.eventually(async () => assert.strictEqual(await ev('window.__ups'), ups + 1, `${label}: a tap on the strip reaches the picture`));
        } else {
            for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: spot.x, y: spot.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
            await h.eventually(async () => assert.ok(await ev(`document.querySelector('video').paused`), `${label}: a click on the strip is the picture's: it pauses`));
        }
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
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
        for (const canvas of [false, true]) {
            await checkInPlace(browser, base, 390, canvas ? 'light' : 'dark', canvas);
            await checkInPlace(browser, base, 1280, canvas ? 'dark' : 'light', canvas);
        }
        for (const [width, touch, mode] of [[320, true, 'dark'], [390, true, 'light'], [390, false, 'dark'], [1280, false, 'light'], [1280, true, 'dark']]) await checkRow(browser, base, width, touch, mode);
        await checkStrip(browser, base, 390, 'light');
        await checkStrip(browser, base, 1280, 'dark');
        console.log('ov-player-core-chrome: recording, clip, live and audio at 390 and 1280, dark and light: every control there and doing what it says, the hover picture shown and uncovered, destroy leaves nothing behind; a live host keeps its picture, gets every seek and plays 1x at the edge; the shared bar sits on that picture unwrapped, with the host\'s buttons, its stage in full screen, no seek keys, a canvas\'s sound to the host, and a swap mid-play that keeps the bar, the sound, the captions and the focus; with the live bar in it, one row that fits the picture at 320, 390 and 1280 (the rest behind More) and leaves the middle and the strip above the track to the picture');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
