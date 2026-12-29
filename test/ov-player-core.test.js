'use strict';
// OVPlayer.create's parts, with the real player-prefs.js, player.js and ov-timeline.js in a linkedom page and a <video>
// whose media behaviour is faked. Its events wait in a queue until the test lets them out (flush), the way a browser
// fires them a task after the change, so a part that writes back what it just put on the media is caught:
//   - prefs: the speed, volume and mute the person chose are put on the media; putting them back is not a new choice
//     (OpenVibe.MediaHub #927: the old part stamped the saved speed again on every open, and a newer speed from another
//     device lost to it); a change the person makes is kept, one from another player is put on the media, and a page's
//     own mute (autoplay) is neither undone nor kept as the person's;
//   - timeline: the bar stands from data.durationMs before the video knows its length, plays from the bar's kept place,
//     and a seek made before the length is known is done once it is (OpenVibe.Media #983's two workarounds);
//   - files: only what a page needs is asked for (no captions without tracks, no hover-picture reader without
//     data.framesUrl, no live bar without the host's ranges), and the bytes each preset costs before the first press stay
//     inside their budgets in scripts/size-budgets.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');
const { brotli } = require('../scripts/size-report');
const { minifyFile } = require('../minify');
const { PLAYER_PRESETS } = require('../scripts/size-budgets');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SCRIPTS = ['player-prefs.js', 'player.js', 'ov-timeline.js', 'ov-player-core.js'].map((f) => [f, read(f)]);

function world({ video = '<video preload="none"></video>', store = {}, account = null, extra = {} } = {}) {
    const { window, document } = parseHTML(`<!doctype html><html><head><link rel="stylesheet" href="https://x.test/shared/player.css"></head>
        <body><div class="box">${video}</div></body></html>`);
    const ls = { ...store };
    const localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
    const v = document.querySelector('video, canvas');
    const queue = [];
    const later = (type, el = v) => queue.push([el, type]);
    // A <video> whose media behaviour is faked (any number of them: a host may put a new one in).
    const fake = (el) => {
        const media = { currentTime: 0, duration: NaN, volume: 1, muted: el.hasAttribute('muted'), playbackRate: 1, readyState: 0, plays: 0 };
        const prop = (k, events, set = (x) => { media[k] = x; }) => ({ get: () => media[k], set: (x) => { if (media[k] !== x) { set(x); events.forEach((e) => later(e, el)); } } });
        Object.defineProperties(el, {
            paused: { get: () => true }, ended: { get: () => false },
            duration: { get: () => media.duration }, readyState: { get: () => media.readyState },
            buffered: { get: () => ({ length: 0, start: () => 0, end: () => 0 }) },
            textTracks: { value: Object.assign([...el.querySelectorAll('track')].map((t) => ({ kind: t.getAttribute('kind') || 'subtitles', mode: 'disabled' })), { addEventListener() {}, removeEventListener() {} }) },
            volume: prop('volume', ['volumechange']), muted: prop('muted', ['volumechange']), playbackRate: prop('playbackRate', ['ratechange']),
            // Before the media knows its length, a seek has nowhere to go: the browser keeps the playhead at 0.
            currentTime: prop('currentTime', ['seeking', 'timeupdate', 'seeked'], (x) => { if (media.readyState >= 1) media.currentTime = x; }),
        });
        el.play = () => { media.plays += 1; return Promise.resolve(); };
        el.pause = () => {};
        return media;
    };
    const media = v.localName === 'video' ? fake(v) : null;
    const frames = [];   // animation frames run only when the test says so
    const frame = () => frames.splice(0).forEach((f) => f && f(0));
    const flush = () => { while (queue.length) { const [el, type] = queue.shift(); el.dispatchEvent(new window.Event(type)); } };
    const metadata = (seconds) => { media.duration = seconds; media.readyState = 1; later('durationchange'); later('loadedmetadata'); flush(); };

    // Signed in, the account's copy of the choices arrives when the test says so; what is sent back is kept.
    let answer;
    const held = new Promise((ok) => { answer = ok; });
    const sent = [];
    const signedIn = {};
    if (account) {
        signedIn.OpenVibeNavbar = { token: () => 'tok' };
        signedIn.fetch = async (url, o = {}) => {
            if (o.method === 'PUT') { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({}) }; }
            await held;
            return { ok: true, json: async () => ({ player: account }) };
        };
    }
    // Each page its own window: linkedom's is shared by every page this process parses.
    const events = new window.EventTarget();
    const warned = [];
    const ctx = { document, Promise, setTimeout, clearTimeout, Date, Math, Number, String, JSON, Object, Array, URL,
        console: { ...console, warn: (m) => warned.push(String(m)) }, localStorage,
        requestAnimationFrame: (f) => frames.push(f), cancelAnimationFrame: (n) => { frames[n - 1] = null; }, navigator: {}, getComputedStyle: () => ({ opacity: '1' }),
        CustomEvent: window.CustomEvent, Event: window.Event, EventTarget: window.EventTarget, HTMLElement: window.HTMLElement,
        addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
        dispatchEvent: events.dispatchEvent.bind(events), ...signedIn, ...extra };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const [f, src] of SCRIPTS) vm.runInContext(src, ctx, { filename: f });
    // A file the player asks for loads: a script runs (it is one of ours, beside the core), then its load event comes.
    const head = document.head, append = head.appendChild.bind(head);
    head.appendChild = (n) => {
        append(n);
        const src = n.getAttribute('src');
        Promise.resolve().then(() => {
            if (src) { const f = src.replace(/^.*\//, '').replace(/\?.*$/, ''); vm.runInContext(read(f), ctx, { filename: f }); }
            if (typeof n.onload === 'function') n.onload();
            else n.dispatchEvent(new window.Event('load'));
        });
        return n;
    };
    const P = ctx.OVPlayerPrefs;
    const changed = (key) => new Promise((ok) => { const off = P.on((k) => { if (k === key) { off(); ok(); } }); });
    return { window: ctx, warned, document, v, media, fake, flush, frame, metadata, P, at: () => P._state().at, ls, sent, answer, changed,
        create: (opts) => ctx.OVPlayer.create(document.querySelector('.box'), opts),
        asked: () => [...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((n) => n.getAttribute('src') || n.getAttribute('href')) };
}
let finished = false;
process.on('exit', (code) => { if (!code && !finished) { console.error('ov-player-core: the test stopped before its end (a player that never got ready?)'); process.exitCode = 1; } });
const saved = (v, at) => ({ ov_player_prefs: JSON.stringify({ v, at }) });

(async () => {
    // ── prefs: an older speed put back on open is not stamped as the newest; the account's newer one wins ──
    {
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }), account: { v: { rate: 2 }, at: { rate: 200 } } });
        const h = await w.create({ preset: 'clip' }).ready;
        w.flush();
        assert.ok(h.parts.includes('prefs'));
        assert.strictEqual(w.v.playbackRate, 1.5, 'the saved speed is on the video');
        assert.strictEqual(w.at().rate, 100, 'putting the saved speed back is not a new choice (no new stamp)');
        const came = w.changed('rate');
        w.answer();
        await came;
        w.flush();
        assert.strictEqual(w.P.get('rate'), 2, "the account's newer speed wins");
        assert.strictEqual(w.at().rate, 200, "and keeps the other device's stamp");
        assert.strictEqual(w.v.playbackRate, 2, 'and is put on the video');
        w.v.playbackRate = 1.1;   // live catch-up, never kept
        w.flush();
        assert.strictEqual(w.P.get('rate'), 2, 'the catch-up speed is not kept');
        w.v.playbackRate = 1.25;
        w.flush();
        assert.strictEqual(w.P.get('rate'), 1.25, 'a speed the person picks is kept');
        assert.ok(w.at().rate > 200, 'and stamped as the newest');
    }

    // ── prefs: pick-speed-before-ready — a speed the person picks while the later parts still load is kept, not put back ──
    for (const early of [false, true]) {   // its ratechange still queued when ready comes, or let out before
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const writes = [];
        const set = w.P.set;
        w.P.set = (k, v) => { if (k === 'rate') writes.push(v); return set(k, v); };
        // The hover pictures' reader is the one file not on the page: it loads when the test lets it.
        const head = w.document.head, append = head.appendChild;
        const held = [];
        let asked;
        const waiting = new Promise((ok) => { asked = ok; });
        head.appendChild = (n) => { held.push(n); asked(); return n; };
        const p = w.create({ preset: 'recording', data: { framesUrl: '/v1/timelines/x' } });
        await waiting;
        w.flush();
        assert.strictEqual(w.v.playbackRate, 1.5, 'the saved speed is on the video as soon as prefs is on');
        assert.strictEqual(w.at().rate, 100, 'and it is not stamped anew');
        w.v.playbackRate = 1.75;   // the person picks a speed while the timeline's files load
        if (early) w.flush();
        head.appendChild = append;
        held.splice(0).forEach((n) => head.appendChild(n));
        await p.ready;
        w.flush();
        assert.strictEqual(w.v.playbackRate, 1.75, `early=${early}: the speed picked before ready stays on the video`);
        assert.strictEqual(w.P.get('rate'), 1.75, `early=${early}: and is kept as the choice`);
        assert.ok(w.at().rate > 100, `early=${early}: stamped as the newest`);
        assert.deepStrictEqual(writes, [1.75], `early=${early}: written once`);
        w.v.playbackRate = 2;
        w.flush();
        assert.deepStrictEqual(writes, [1.75, 2], `early=${early}: a speed picked after ready is written once more`);
        assert.strictEqual(w.v.playbackRate, 2);
    }
    {
        // Destroyed while the later parts load: the speed is no longer watched.
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const head = w.document.head, append = head.appendChild;
        const held = [];
        let asked;
        const waiting = new Promise((ok) => { asked = ok; });
        head.appendChild = (n) => { held.push(n); asked(); return n; };
        const p = w.create({ preset: 'recording', data: { framesUrl: '/v1/timelines/x' } });
        await waiting;
        p.destroy();
        w.v.playbackRate = 1.75;
        w.flush();
        head.appendChild = append;
        held.splice(0).forEach((n) => head.appendChild(n));
        await p.ready;
        w.flush();
        assert.deepStrictEqual([w.P.get('rate'), w.at().rate], [1.5, 100], 'a player destroyed before ready keeps no speed');
    }

    // ── prefs: volume and mute follow the person, over player.js's own per-site volume ──
    {
        const w = world({ store: { ...saved({ volume: 0.4, mute: true }, { volume: 100, mute: 100 }), 'ov-player-volume': JSON.stringify({ volume: 0.9, muted: false }) } });
        await w.create({ preset: 'recording' }).ready;
        w.flush();
        assert.strictEqual(w.v.volume, 0.4, 'the volume the person chose is on the video');
        assert.strictEqual(w.v.muted, true, 'and so is the mute');
        assert.deepStrictEqual([w.at().volume, w.at().mute], [100, 100], 'putting them back writes nothing');
        w.v.volume = 0.7;
        w.v.muted = false;
        w.flush();
        assert.deepStrictEqual([w.P.get('volume'), w.P.get('mute')], [0.7, false], 'a change the person makes is kept');
        assert.ok(w.at().volume > 100 && w.at().mute > 100, 'and stamped');
        w.P.set('volume', 0.2);   // another player, another tab, or the account
        w.flush();
        assert.strictEqual(w.v.volume, 0.2, 'a choice made elsewhere is put on the video');
    }
    {
        // Nothing chosen yet: player.js's per-site volume stands (the default 1 is not forced over it).
        const w = world({ store: { 'ov-player-volume': JSON.stringify({ volume: 0.9, muted: false }) } });
        await w.create({ preset: 'recording' }).ready;
        w.flush();
        assert.strictEqual(w.v.volume, 0.9, 'no choice made: the video keeps its volume');
        assert.deepStrictEqual(Object.keys(w.at()), [], 'and nothing is written');
    }
    {
        // A page that mutes its video (autoplay) keeps the mute, and that mute is not the person's.
        const w = world({ video: '<video autoplay muted playsinline></video>', store: saved({ mute: false }, { mute: 100 }) });
        await w.create({ preset: 'clip' }).ready;
        w.flush();
        assert.strictEqual(w.v.muted, true, "the page's mute stays");
        assert.deepStrictEqual([w.P.get('mute'), w.at().mute], [false, 100], 'and is not kept as the choice');
        w.v.muted = false;
        w.flush();
        w.v.muted = true;
        w.flush();
        assert.deepStrictEqual([w.P.get('mute'), w.at().mute], [false, 100], 'a muted page writes no mute');
    }
    {
        // destroy(): the part stops listening.
        const w = world({ store: saved({ volume: 0.4 }, { volume: 100 }) });
        const p = w.create({ preset: 'clip' });
        await p.ready;
        w.flush();
        p.destroy();
        w.v.volume = 0.8;
        w.flush();
        assert.strictEqual(w.P.get('volume'), 0.4, 'a destroyed player keeps nothing');
    }

    // ── timeline: data.durationMs, the kept place, and a seek before the length is known ──
    {
        const w = world({ store: { 'ovt-pos:obj_1': '30000' } });
        const h = await w.create({ preset: 'recording', controls: { timeline: { broadcastId: 'obj_1' } }, data: { durationMs: 60000 } }).ready;
        w.flush();
        const tl = h.part('timeline').timeline;
        assert.ok(tl, 'the bar stands from data.durationMs before the video has said its length');
        assert.strictEqual(tl.segments().liveEdge, 60000, 'with the length the page gave');
        assert.strictEqual(tl.position(), 30000, "the bar keeps its saved place when it binds (not the video's 0)");
        assert.strictEqual(w.v.currentTime, 0, 'nothing is sought yet: the video has no length');
        w.v.dispatchEvent(new w.window.Event('timeupdate'));
        assert.strictEqual(tl.position(), 30000, "a timeupdate at 0 does not pull the bar back while the seek waits");
        w.metadata(61);
        assert.strictEqual(w.v.currentTime, 30, 'once the length is known, the kept place is played from');
        assert.strictEqual(tl.segments().liveEdge, 61000, "and the bar takes the video's own length");
        tl.seek(45000);
        assert.strictEqual(w.v.currentTime, 45, 'a seek once the length is known goes at once');
        // A quick click on the bar: pressed and let go before a frame paints where it pressed (Chrome at 1280 px).
        const track = w.document.querySelector('.ovtl-track');
        track.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 28, right: 400, bottom: 28 });
        const point = (type) => { const e = new w.window.Event(type, { bubbles: true, cancelable: true }); Object.assign(e, { clientX: 100, clientY: 14, button: 0, pointerType: 'mouse', pointerId: 1 }); track.dispatchEvent(e); };
        point('pointerdown');
        point('pointerup');
        assert.strictEqual(w.v.currentTime, 15.25, 'a quick click seeks to where it pressed, a quarter along');
        w.frame();
    }
    {
        // No kept place, no length from the page: the bar waits for the video's own, then shows its time.
        const w = world();
        const h = await w.create({ preset: 'recording' }).ready;
        assert.strictEqual(h.part('timeline').timeline, null, 'no length yet: no bar yet');
        w.metadata(120);
        const tl = h.part('timeline').timeline;
        assert.ok(tl && tl.position() === 0, 'with the length, the bar stands at the start');
    }

    // ── prefs, live preset: the kept speed plays on a rewind only; the live edge plays 1x (OpenVibe.Live #2106) ──
    const tick = () => new Promise((ok) => setTimeout(ok, 0));
    const HOUR = 3600000, TL = { start: 0, ranges: [{ from: 0, to: HOUR }], liveEdge: HOUR };
    {
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const h = await w.create({ preset: 'live' }).ready;
        w.flush();
        assert.deepStrictEqual([...h.parts], ['prefs', 'player'], 'live without ranges: no bar, always at the live edge');
        assert.strictEqual(w.v.playbackRate, 1, 'the live picture plays 1x, not the kept 1.5x');
        assert.deepStrictEqual([w.P.get('rate'), w.at().rate], [1.5, 100], 'the kept speed stays kept, not stamped');
        w.v.playbackRate = 1.25;   // picked at the live edge
        w.flush();
        assert.strictEqual(w.P.get('rate'), 1.25, 'a speed picked at the live edge is kept for the next rewind');
        assert.strictEqual(w.v.playbackRate, 1, 'and the live picture goes on at 1x');
    }

    // ── timeline, host mode: each seek goes to the host, the position comes from the host, the bar sits in its overlay ──
    for (const player of [true, false]) {
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const overlay = w.document.createElement('div');
        w.document.querySelector('.box').append(overlay);
        const seeks = [];
        let at = HOUR;
        const p = w.create({ preset: 'live', data: { timeline: TL }, controls: { player, timeline: { mount: overlay, seek: (ms, how) => seeks.push([ms, how]), playhead: () => at } } });
        const h = await p.ready;
        await tick();
        w.flush();
        const part = h.part('timeline'), tl = part.timeline;
        const scrub = player && w.document.querySelector('.ov-player-scrub');
        assert.ok(overlay.querySelector('.ovp-timeline .ovtl-track'), `player=${player}: the bar is in the host's overlay`);
        assert.ok(!w.document.querySelector('.ov-player-bar .ov-player-scrub'), `player=${player}: and no second seek bar is left in the player`);
        assert.strictEqual(w.v.playbackRate, 1, `player=${player}: at the live edge, 1x`);
        tl.seek(15 * 60000);
        w.flush();
        assert.deepStrictEqual(seeks, [[15 * 60000, 'api']], `player=${player}: the seek went to the host`);
        assert.strictEqual(w.v.currentTime, 0, `player=${player}: and the bar never set the video's time itself`);
        assert.deepStrictEqual([w.v.playbackRate, w.v.defaultPlaybackRate], [1.5, 1.5], `player=${player}: a rewind plays the kept speed, also after the host loads another source`);
        at = 20 * 60000;
        w.v.dispatchEvent(new w.window.Event('timeupdate'));
        assert.strictEqual(tl.position(), at, `player=${player}: the playhead comes from the host`);
        part.setPosition(21 * 60000);
        assert.strictEqual(tl.position(), 21 * 60000, `player=${player}: or is given by it`);
        w.document.querySelector('.ovtl-btn.is-golive').dispatchEvent(new w.window.Event('click'));
        w.flush();
        assert.deepStrictEqual(seeks[seeks.length - 1], [HOUR, 'button'], `player=${player}: Go live goes to the host`);
        assert.deepStrictEqual([w.v.playbackRate, w.P.get('rate')], [1, 1.5], `player=${player}: back at the live edge 1x, the kept speed kept`);
        tl.seek(30 * 60000);
        w.flush();
        assert.strictEqual(w.v.playbackRate, 1.5, `player=${player}: rewound again`);
        const catchUp = w.document.querySelector('.ovtl-btn[aria-pressed]');
        catchUp.dispatchEvent(new w.window.Event('click'));
        w.flush();
        assert.strictEqual(w.v.playbackRate, 1.1, `player=${player}: catch-up plays 1.1x`);
        catchUp.dispatchEvent(new w.window.Event('click'));
        w.flush();
        assert.deepStrictEqual([w.v.playbackRate, w.P.get('rate')], [1.5, 1.5], `player=${player}: catch-up off gives the kept speed back, and keeps no 1x`);
        at = HOUR - 500;   // a rewind played (or caught up) into the live edge
        w.v.dispatchEvent(new w.window.Event('timeupdate'));
        w.flush();
        assert.strictEqual(w.v.playbackRate, 1, `player=${player}: playing into the live edge goes back to 1x`);
        p.destroy();
        assert.strictEqual(overlay.children.length, 0, `player=${player}: destroy takes the bar out of the overlay`);
        if (scrub) assert.ok(scrub.parentNode && scrub.parentNode.classList.contains('ov-player-bar'), "and puts the player's own scrubber back");
    }

    // ── host-rewind-position-controls-rate: the host's place says whether it is at the live edge, either way ──
    for (const how of ['playhead', 'setPosition']) {
        // A host that starts behind the live edge (Live's DVR opened on a rewind): the kept speed, not 1x.
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const seeks = [];
        let at = 30 * 60000;
        const p = w.create({ preset: 'live', data: { timeline: TL }, controls: { player: false, timeline: { seek: (ms, why) => seeks.push([ms, why]), playhead: () => at } } });
        const h = await p.ready;
        await tick();
        w.flush();
        const part = h.part('timeline'), tl = part.timeline;
        const report = (ms) => { at = ms; if (how === 'playhead') w.v.dispatchEvent(new w.window.Event('timeupdate')); else part.setPosition(ms); w.flush(); };
        assert.strictEqual(tl.position(), 30 * 60000, `${how}: the bar starts where the host is`);
        assert.deepStrictEqual([w.v.playbackRate, w.P.get('rate')], [1.5, 1.5], `${how}: a host that starts behind the live edge plays the kept speed`);
        report(HOUR);
        assert.strictEqual(w.v.playbackRate, 1, `${how}: the host at the live edge: 1x`);
        report(HOUR - 20 * 60000);   // the host rewound with its own buttons, after starting at the edge
        assert.deepStrictEqual([w.v.playbackRate, w.P.get('rate')], [1.5, 1.5], `${how}: a rewind the host made itself plays the kept speed`);
        // A seek on its way: the host's old place does not undo it, its new one is taken.
        w.document.querySelector('.ovtl-btn.is-golive').dispatchEvent(new w.window.Event('click'));
        w.flush();
        assert.deepStrictEqual([seeks[seeks.length - 1], w.v.playbackRate], [[HOUR, 'button'], 1], `${how}: Go live goes to the host, 1x`);
        report(HOUR - 20 * 60000 + 250);
        assert.deepStrictEqual([w.v.playbackRate, tl.position()], [1, HOUR], `${how}: the host's old place, before it went live, neither moves the bar nor gives the kept speed`);
        report(HOUR - 200);
        assert.deepStrictEqual([w.v.playbackRate, tl.position()], [1, HOUR - 200], `${how}: the host's live place is taken`);
        tl.seek(15 * 60000);
        w.flush();
        assert.strictEqual(w.v.playbackRate, 1.5, `${how}: rewound by the bar, the kept speed`);
        report(HOUR);
        assert.deepStrictEqual([w.v.playbackRate, tl.position()], [1.5, 15 * 60000], `${how}: the host's old live place does not undo the rewind`);
        report(15 * 60000 + 100);
        assert.deepStrictEqual([w.v.playbackRate, tl.position()], [1.5, 15 * 60000 + 100], `${how}: the host's rewound place is taken`);
        tl.seek(HOUR);
        w.flush();
        report(15 * 60000 + 30000);   // the host could not go live and plays on from where it was
        assert.deepStrictEqual([w.v.playbackRate, tl.position()], [1.5, 15 * 60000 + 30000], `${how}: a host that stayed behind is believed once it has moved on`);
        // A scrub in hand is not moved by the host, and the speed waits for where it lets go.
        tl.seek(HOUR);
        w.flush();
        report(HOUR);
        w.document.querySelector('.ovp-timeline .ovtl').classList.add('is-scrubbing');
        report(10 * 60000);
        assert.deepStrictEqual([w.v.playbackRate, tl.position()], [1, HOUR], `${how}: during a scrub the host moves neither the bar nor the speed`);
        p.destroy();
    }
    {
        // The bar bound to the video itself: a place behind the edge the video went to on its own (not by the bar) too.
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const h = await w.create({ preset: 'live', data: { timeline: TL, startMs: 0 } }).ready;
        await tick();
        w.metadata(Infinity);
        w.v.currentTime = 3600;
        w.flush();
        assert.deepStrictEqual([h.part('timeline').timeline.position(), w.v.playbackRate], [HOUR, 1], 'bound: at the live edge, 1x');
        w.v.currentTime = 1800;
        w.flush();
        assert.deepStrictEqual([h.part('timeline').timeline.position(), w.v.playbackRate, w.P.get('rate')], [HOUR / 2, 1.5, 1.5], 'bound: the video behind the live edge plays the kept speed');
    }

    // ── the host feeds the bar (OpenVibe.Live's rewind): ranges() read on each timeupdate, where a new object redraws and
    // the same one costs nothing; setTimeline; its highlights as markers; LIVE goes to the host's seek ──
    {
        const w = world();
        const seeks = [];
        let model = null, at = HOUR / 2;
        const h = await w.create({ preset: 'live', controls: { player: false, timeline: { seek: (ms, how) => seeks.push([ms, how]), playhead: () => at, ranges: () => model } } }).ready;
        await tick();
        w.flush();
        const part = h.part('timeline');
        assert.deepStrictEqual([[...h.parts], !!part.timeline, !!w.document.querySelector('.ovtl')], [['prefs', 'timeline'], false, false], 'no ranges yet: the part is on and draws nothing');
        model = { start: 0, ranges: [{ from: 0, to: HOUR / 2 }], liveEdge: HOUR / 2, markers: [{ at: HOUR / 4, label: 'Big play', kind: 'highlight' }] };
        w.v.dispatchEvent(new w.window.Event('timeupdate'));
        await tick();   // the bar goes up once its sheet has loaded
        const tl = part.timeline;
        assert.ok(tl && w.document.querySelector('.ovp-timeline .ovtl-track'), "the host's ranges, read on the next timeupdate, put the bar up");
        assert.deepStrictEqual([tl.segments().liveEdge, tl.position()], [HOUR / 2, HOUR / 2], 'its live edge and its place are the host\'s');
        const marks = () => [...w.document.querySelectorAll('.ovtl-marker')].map((m) => `${m.dataset.kind}:${m.title}`);
        assert.deepStrictEqual(marks(), ['highlight:Big play'], "the host's highlights are markers on the bar");
        const seg = tl.segments();
        w.v.dispatchEvent(new w.window.Event('timeupdate'));
        assert.strictEqual(tl.segments(), seg, 'the same ranges object again: the bar is not drawn again');
        model = { start: 0, ranges: [{ from: 0, to: HOUR }], liveEdge: HOUR, markers: [{ at: HOUR / 2, label: 'Goal', kind: 'highlight' }, { at: HOUR * 0.75, label: 'Save', kind: 'highlight' }] };
        at = HOUR;
        w.v.dispatchEvent(new w.window.Event('timeupdate'));
        assert.deepStrictEqual([tl.segments().liveEdge, tl.position(), marks()], [HOUR, HOUR, ['highlight:Goal', 'highlight:Save']], 'a new one: the bar grows to the new live edge, with the new highlights');
        part.setTimeline({ start: 0, ranges: [{ from: 0, to: HOUR * 1.5 }], liveEdge: HOUR * 1.5 });
        assert.deepStrictEqual([tl.segments().liveEdge, marks().length], [HOUR * 1.5, 0], 'setTimeline gives the ranges too');
        tl.seek(10 * 60000);
        w.document.querySelector('.ovtl-btn.is-golive').dispatchEvent(new w.window.Event('click'));
        assert.deepStrictEqual(seeks, [[10 * 60000, 'api'], [HOUR * 1.5, 'button']], "every seek goes to the host's, LIVE too, at the live edge");
        h.destroy();
        assert.ok(!w.document.querySelector('.ovtl'), 'destroy takes the fed bar away');
    }

    // ── in place: the shared player on a host's own picture (OpenVibe.Live ask 57): unwrapped, the host's buttons in the
    // row in its order, Fullscreen on the host's stage, and on a live picture no seek keys and no stall guard ──
    const key = (w, target, k) => {
        const e = new w.window.Event('keydown', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'key', { value: k });
        target.dispatchEvent(e);
        return e.defaultPrevented;
    };
    const click = (w, el) => el.dispatchEvent(new w.window.Event('click', { bubbles: true }));
    {
        const intervals = [];
        const w = world({ extra: { setInterval: (f, ms) => intervals.push(ms), clearInterval() {} } });
        const box = w.document.querySelector('.box'), stage = w.document.createElement('section');
        box.parentNode.insertBefore(stage, box);
        stage.appendChild(box);
        let full = null;
        stage.requestFullscreen = () => { full = stage; return Promise.resolve(); };
        const stats = w.document.createElement('button'), clip = w.document.createElement('button'), chat = w.document.createElement('button');
        const h = await w.create({ preset: 'live', controls: { player: { inPlace: true, buttons: [stats, clip, chat], fullscreen: stage, live: true } } }).ready;
        const p = h.part('player');
        assert.strictEqual(w.v.parentNode, box, 'in place: the video stays where the host put it');
        assert.ok(!w.v.closest('.ov-player'), 'in place: unwrapped');
        assert.ok(p.root.parentNode === box && p.root.classList.contains('is-in-place'), 'in place: the controls are a layer in its box');
        assert.strictEqual(w.v.getAttribute('preload'), 'none', 'in place: the host keeps its own loading');
        const row = [...p.root.querySelector('.ov-player-row').children].map((n) => n.className.replace('ov-player-btn ', ''));
        assert.ok(row.indexOf('ov-player-time') < row.indexOf('ov-player-slot') && row.indexOf('ov-player-slot') < row.indexOf('ov-player-full'), `in place: the host's buttons stand after the time, before Fullscreen (${row})`);
        assert.deepStrictEqual([...p.slot.children], [stats, clip, chat], "in place: in the host's order");
        click(w, p.root.querySelector('.ov-player-full'));
        assert.strictEqual(full, stage, "in place: Fullscreen fills the host's stage, not the player");
        const bar = p.root.querySelector('.ov-player-play');
        for (const k of ['j', 'l', '0', '5', 'ArrowLeft', 'ArrowRight']) assert.strictEqual(key(w, bar, k), false, `live: ${k} is not a seek on a live picture, and is left to the host`);
        assert.strictEqual(key(w, bar, 'm'), true, 'live: the other keys still work');
        w.v.dispatchEvent(new w.window.Event('play'));
        assert.deepStrictEqual(intervals, [], 'live: no stall guard on a live picture');
        h.destroy();
        assert.ok(w.v.parentNode === box && !w.document.querySelector('.ov-player') && !w.v.__ovPlayer, 'in place: destroy takes the layer away and leaves the video');
    }

    // ── canvas: JSMpeg's picture; play, pause, volume and mute go to the host's functions ──
    {
        const calls = [];
        const canvas = { play: () => calls.push(['play']), pause: () => calls.push(['pause']), volume: (v) => calls.push(['volume', v]), mute: (m) => calls.push(['mute', m]) };
        const w = world({ video: '<canvas width="640" height="360"></canvas>', store: saved({ volume: 0.5 }, { volume: 100 }) });
        assert.deepStrictEqual([...w.window.OVPlayer.files('live', { canvas })], ['ov-player-canvas.js', 'player-prefs.js', 'player.css', 'player.js'], 'canvas: its file comes with the canvas, and only then');
        assert.deepStrictEqual([...w.window.OVPlayer.files('live', { controls: { player: { inPlace: true } } })], ['player-prefs.js', 'player.css', 'player.js', 'ov-player-row.css', 'ov-player-row.js'],
            'in place: the row that fits the live timeline comes with inPlace, and only then');
        const h = await w.create({ preset: 'live', canvas, controls: { player: { inPlace: true, live: true } } }).ready;
        await tick();
        const c = w.v, p = h.part('player');
        assert.deepStrictEqual([h.media, p.video, [...h.parts]], [c, c, ['prefs', 'player']], 'canvas: the canvas is the media');
        assert.ok(calls.some(([f, v]) => f === 'volume' && v === 0.5) && c.volume === 0.5, `canvas: the kept volume goes to the host (${JSON.stringify(calls)})`);
        calls.length = 0;
        click(w, p.root.querySelector('.ov-player-mute'));
        click(w, p.root.querySelector('.ov-player-play'));
        click(w, p.root.querySelector('.ov-player-play'));
        const slider = p.root.querySelector('.ov-player-volume-slider');
        slider.value = '0.3';
        slider.dispatchEvent(new w.window.Event('input'));
        await tick();
        assert.deepStrictEqual(calls.slice(0, 3), [['mute', true], ['pause'], ['play']], `canvas: mute, pause and play go to the host (${JSON.stringify(calls)})`);
        assert.ok(calls.some(([f, v]) => f === 'volume' && Math.abs(v - 0.3) < 1e-9), 'canvas: and the volume');
        assert.strictEqual(w.P.get('volume'), 0.3, 'canvas: the volume picked is kept like any other');
        assert.ok(p.root.querySelector('.ov-player-pip').hidden && p.root.querySelector('.ov-player-speed').hidden, 'canvas: no picture in picture and no speed of its own');
        h.destroy();
        assert.ok(!('__ovStand' in c) && !('volume' in c) && !('play' in c), 'canvas: destroy gives the canvas back as it was');
    }

    // ── in-place-fullscreen-holds-picture: in place with no fullscreen of the host's, the button, F and (on a picture
    //    that is not live) a double click fill the element that holds the picture and the controls, never the controls
    //    alone (a screen with no picture). On a live picture a double click on it is the host's. ──
    {
        const w = world();
        const box = w.document.querySelector('.box');
        const filled = [];
        box.requestFullscreen = () => { filled.push('box'); return Promise.resolve(); };
        const h = await w.create({ preset: 'live', controls: { player: { inPlace: true, live: true } } }).ready;
        const p = h.part('player');
        p.root.requestFullscreen = () => { filled.push('controls'); return Promise.resolve(); };
        const full = p.root.querySelector('.ov-player-full');
        assert.ok(!full.hidden, 'in-place fullscreen: the button stands');
        click(w, full);
        key(w, p.root.querySelector('.ov-player-play'), 'f');
        w.v.dispatchEvent(new w.window.Event('dblclick'));
        assert.deepStrictEqual(filled, ['box', 'box'], `in-place fullscreen: button and F fill the picture's box, a double click on a live picture is the host's (${filled})`);
        Object.defineProperty(w.document, 'fullscreenElement', { value: box, configurable: true });
        w.document.dispatchEvent(new w.window.Event('fullscreenchange'));
        assert.strictEqual(full.getAttribute('aria-label'), 'Exit fullscreen (f)', 'in-place fullscreen: the button knows the box is full screen');
        delete w.document.fullscreenElement;
        h.destroy();
        const own = await w.create({ preset: 'live', controls: { player: { inPlace: true } } }).ready;
        w.v.dispatchEvent(new w.window.Event('dblclick'));
        assert.deepStrictEqual(filled, ['box', 'box', 'box'], `in-place fullscreen, not live: a double click fills the picture's box too (${filled})`);
        own.destroy();
    }

    // ── set-media-refuses-owned: an element another player drives is refused before anything on it changes (its sound
    //    stays its own, and this player keeps driving its own picture) ──
    {
        const w = world();
        const h = await w.create({ preset: 'live', controls: { player: { inPlace: true, live: true } } }).ready;
        await tick();
        w.v.volume = 0.2;
        w.v.muted = true;
        w.flush();
        const other = w.document.createElement('div'), theirs = w.document.createElement('video');
        w.fake(theirs);
        other.appendChild(theirs);
        w.document.body.appendChild(other);
        const them = w.window.OpenVibePlayer.enhance(theirs);
        theirs.volume = 0.9;
        w.flush();
        h.setMedia(theirs);
        w.flush();
        assert.deepStrictEqual([theirs.volume, theirs.muted, theirs.__ovPlayer === them], [0.9, false, true], "set media: another player's video keeps its sound and its player");
        assert.ok(h.media === w.v && h.part('player').video === w.v && w.v.__ovPlayer === h.part('player'), 'set media: this player still drives its own picture');
        h.destroy();
    }

    // ── canvas-destroy-before-ready: a canvas player destroyed before it is ready leaves the canvas undressed, so the
    //    next player's hooks are the ones Play calls (with the canvas file loaded already, and loaded by create) ──
    for (const preloaded of [true, false]) {
        const w = world({ video: '<canvas width="640" height="360"></canvas>' });
        if (preloaded) vm.runInContext(read('ov-player-canvas.js'), w.window, { filename: 'ov-player-canvas.js' });
        const calls = [];
        const hooks = (who) => ({ paused: true, play: () => calls.push(who), pause() {}, volume() {}, mute() {} });
        const first = w.create({ preset: 'live', canvas: hooks('first'), controls: { player: { inPlace: true, live: true } } });
        first.destroy();
        await first.ready;
        await tick();
        assert.ok(!('__ovStand' in w.v) && !('play' in w.v), `canvas destroyed before ready (${preloaded ? 'file loaded' : 'file loading'}): the canvas is the host's again`);
        const h = await w.create({ preset: 'live', canvas: hooks('second'), controls: { player: { inPlace: true, live: true } } }).ready;
        click(w, h.part('player').root.querySelector('.ov-player-play'));
        assert.deepStrictEqual(calls, ['second'], `canvas destroyed before ready (${preloaded ? 'file loaded' : 'file loading'}): Play calls the new host, not the old one`);
        h.destroy();
    }

    // ── canvas-play-refused: a host's play that throws (or rejects) leaves the canvas paused with Play on the bar, no
    //    playing; one that answers later plays ──
    for (const how of ['throws', 'rejects', 'resolves']) {
        const w = world({ video: '<canvas width="640" height="360"></canvas>' });
        const play = { throws: () => { throw new Error('no socket'); }, rejects: () => Promise.reject(new Error('no socket')), resolves: () => Promise.resolve() }[how];
        const h = await w.create({ preset: 'live', canvas: { paused: true, play, pause() {}, volume() {}, mute() {} }, controls: { player: { inPlace: true, live: true } } }).ready;
        const c = w.v, seen = [];
        for (const t of ['play', 'playing', 'pause']) c.addEventListener(t, () => seen.push(t));
        let refused = null;
        await c.play().catch((e) => { refused = e; });
        await tick();
        const btn = h.part('player').root.querySelector('.ov-player-play');
        if (how === 'resolves') assert.deepStrictEqual([c.paused, refused, seen, btn.getAttribute('aria-label')], [false, null, ['play', 'playing'], 'Pause (k)'], 'canvas play resolves: it plays');
        else {
            assert.deepStrictEqual([c.paused, !!refused, seen.includes('playing'), btn.getAttribute('aria-label')], [true, true, false, 'Play (k)'], `canvas play ${how}: paused, refused, never playing, Play on the bar (${seen})`);
            click(w, btn);
            await tick();
            assert.strictEqual(btn.getAttribute('aria-label'), 'Play (k)', `canvas play ${how}: the bar's Play is refused the same way`);
        }
        h.destroy();
    }

    // ── swap mid-play: the host replaces its <video> (a new method, a reconnect); every part follows the new one ──
    {
        const w = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        w.window.OVCaptions = { attach: (box, o) => { const c = { video: o.video, setVideo(n) { c.video = n; }, destroy() {} }; return c; } };
        let media = w.v;
        const seeks = [];
        const p = w.create({ preset: 'live', data: { timeline: TL }, controls: { captions: { live: true }, player: { inPlace: true, live: true },
            timeline: { seek: (ms) => seeks.push(ms), playhead: () => 30 * 60000 + media.currentTime * 1000 } } });
        const h = await p.ready;
        await tick();
        w.flush();
        w.metadata(Infinity);
        w.v.volume = 0.4;
        w.v.muted = true;
        w.flush();
        const bar = h.part('player').root, cap = h.part('captions'), tl = h.part('timeline').timeline, kept = w.P.get('volume');
        const next = w.document.createElement('video');
        const m2 = w.fake(next);
        m2.readyState = 1;
        w.v.parentNode.replaceChild(next, w.v);
        media = next;
        p.setMedia(next);
        w.flush();
        assert.deepStrictEqual([next.volume, next.muted, next.playbackRate], [0.4, true, w.v.playbackRate], 'swap: the new video has the volume, the mute and the speed');
        assert.deepStrictEqual([w.P.get('volume'), w.P.get('rate')], [kept, 1.5], 'swap: carrying them over is not a new choice');
        assert.ok(h.media === next && h.part('player').video === next && next.__ovPlayer === h.part('player') && !w.v.__ovPlayer, 'swap: the player drives the new video');
        assert.ok(h.part('player').root === bar && bar.isConnected && h.part('captions') === cap && cap.video === next, 'swap: the same bar and the same captions follow it');
        assert.strictEqual(bar.querySelector('.ov-player-mute').getAttribute('aria-label'), 'Unmute (m)', 'swap: the bar shows the new video muted');
        next.currentTime = 90;
        w.flush();
        assert.strictEqual(tl.position(), 30 * 60000 + 90000, "swap: the bar reads the host's place from the new video");
        assert.deepStrictEqual([next.playbackRate, w.P.get('rate')], [1.5, 1.5], 'swap: behind the live edge the new video plays the kept speed');
        w.v.volume = 0.1;
        w.v.playbackRate = 2;
        w.flush();
        assert.deepStrictEqual([w.P.get('volume'), w.P.get('rate'), bar.querySelector('.ov-player-mute').getAttribute('aria-label')], [kept, 1.5, 'Unmute (m)'], 'swap: the old video moves nothing any more');
        next.volume = 0.7;
        w.flush();
        assert.strictEqual(w.P.get('volume'), 0.7, 'swap: a volume picked on the new video is kept');
        click(w, bar.querySelector('.ov-player-play'));
        assert.strictEqual(m2.plays, 1, 'swap: Play plays the new video');
        p.destroy();
        assert.ok(!next.__ovPlayer && !w.document.querySelector('.ov-player'), 'swap: destroy takes the player off the new video');
    }

    // ── live-cue-survives-reconnect-clock-reset: a live line pushed at 18 s for 4 s keeps its end when the host's new
    //    element starts its clock again (0 s); one at the same clock (18 s) or ahead (19 s) keeps it too, one past its
    //    end (23 s) clears it. The real ov-captions.js. ──
    for (const [clock, kept] of [[0, true], [18, true], [19, true], [23, false]]) {
        const w = world();
        const p = w.create({ preset: 'live', controls: { captions: { live: true }, player: { inPlace: true, live: true } } });
        const h = await p.ready;
        await tick();
        w.metadata(Infinity);
        w.v.currentTime = 18;
        w.flush();
        const cap = h.part('captions');
        const line = () => { w.frame(); const c = cap.element.querySelector('.ovc-card.is-cur'); return c ? c.textContent : ''; };
        cap.push({ text: 'hello', durMs: 4000 });
        assert.strictEqual(line(), 'hello', `clock reset ${clock}s: the line is on screen before the reconnect`);
        const next = w.document.createElement('video');
        const m2 = w.fake(next);
        m2.readyState = 1;
        m2.currentTime = clock;
        w.v.parentNode.replaceChild(next, w.v);
        p.setMedia(next);
        w.flush();
        assert.strictEqual(line(), kept ? 'hello' : '', `clock reset ${clock}s: the line ${kept ? 'stays until its own end' : 'past its end is gone'}`);
        if (clock === 0) {
            next.currentTime = 3.9;
            w.flush();
            assert.strictEqual(line(), 'hello', 'clock reset 0s: still on screen just before its end');
            next.currentTime = 4.1;
            w.flush();
            assert.strictEqual(line(), '', 'clock reset 0s: gone at its original end, not 4 s after the reconnect');
            cap.push({ text: 'again', durMs: 4000 });
            next.currentTime = 7;
            assert.strictEqual(line(), 'again', 'clock reset 0s: a line pushed after the reconnect runs on the same clock');
            next.currentTime = 8.2;
            assert.strictEqual(line(), '', 'clock reset 0s: and ends 4 s after it was pushed');
        }
        p.destroy();
    }

    // ── canvas-live-cue-expires: a <canvas> picture has no clock (its currentTime stays 0), so a live line pushed on it
    //    runs on the time since the captions started: pushed at 0 s for 4 s, it is on screen at 3.9 s and gone at 4.1 s and
    //    7 s; a new canvas put in at 2 s keeps that end. The control: a video whose own clock runs (the page's clock still)
    //    ends its line on the video's time. The real ov-captions.js. ──
    for (const kind of ['canvas', 'video']) {
        let wall = 0;
        const w = world({ video: kind === 'canvas' ? '<canvas width="640" height="360"></canvas>' : '<video preload="none"></video>', extra: { performance: { now: () => wall } } });
        const canvas = kind === 'canvas' ? { play() {}, pause() {}, volume() {}, mute() {} } : undefined;
        const p = w.create({ preset: 'live', canvas, controls: { captions: { live: true }, player: { inPlace: true, live: true } } });
        const h = await p.ready;
        await tick();
        if (kind === 'video') { w.metadata(Infinity); w.flush(); }
        const cap = h.part('captions');
        assert.ok(cap, `${kind}: live captions are on`);
        const line = () => { w.frame(); const c = cap.element.querySelector('.ovc-card.is-cur'); return c ? c.textContent : ''; };
        const at = (s) => { if (kind === 'canvas') wall = s * 1000; else { h.media.currentTime = s; w.flush(); } };
        cap.push({ text: 'hello', durMs: 4000 });
        assert.strictEqual(line(), 'hello', `${kind}: the line is on screen when pushed`);
        if (kind === 'canvas') {
            at(2);
            const next = w.document.createElement('canvas');
            w.v.parentNode.replaceChild(next, w.v);
            p.setMedia(next);
            assert.strictEqual(line(), 'hello', 'canvas: a new canvas keeps the line on screen');
        }
        at(3.9);
        assert.strictEqual(line(), 'hello', `${kind}: still on screen just before its end`);
        at(4.1);
        assert.strictEqual(line(), '', `${kind}: gone at its end (4 s)`);
        at(7);
        assert.strictEqual(line(), '', `${kind}: and still gone later`);
        cap.push({ text: 'again', durMs: 4000 });
        at(10.9);
        assert.strictEqual(line(), 'again', `${kind}: a later line runs on the same clock`);
        at(11.1);
        assert.strictEqual(line(), '', `${kind}: and ends 4 s after it was pushed`);
        p.destroy();
    }

    // ── defaults: every preset does what it did before these options ──
    {
        const w = world();
        assert.deepStrictEqual(JSON.parse(JSON.stringify(w.window.OVPlayer.PRESETS)), {
            recording: { prefs: {}, player: { narrow: 520 }, captions: {}, timeline: { mode: 'vod' } },
            clip: { prefs: {}, player: { narrow: 520 }, captions: {}, timeline: { mode: 'vod', chapters: false } },
            live: { prefs: { liveEdge: true }, player: {}, timeline: {} },
            audio: { prefs: {}, player: { label: 'Sound player' }, captions: {} },
        }, 'the presets are as before; live alone gains liveEdge, recording and clip the one row on a phone-wide picture');
        for (const preset of ['recording', 'clip', 'audio']) {
            const x = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
            await x.create({ preset }).ready;
            x.flush();
            assert.strictEqual(x.v.playbackRate, 1.5, `${preset}: the kept speed is on the media, as before`);
            assert.strictEqual(x.v.defaultPlaybackRate, undefined, `${preset}: and nothing else of the media is touched`);
        }
        const r = world();
        const h = await r.create({ preset: 'recording', data: { durationMs: 60000 } }).ready;
        r.metadata(60);
        h.part('timeline').timeline.seek(30000);
        assert.strictEqual(r.v.currentTime, 30, 'recording: the bar still seeks the video itself');
        const l = world({ store: saved({ rate: 1.5 }, { rate: 100 }) });
        const lh = await l.create({ preset: 'live', data: { timeline: TL, startMs: 0 }, controls: { prefs: { liveEdge: false } } }).ready;
        l.metadata(Infinity);
        l.flush();
        assert.strictEqual(l.v.playbackRate, 1.5, 'live with liveEdge off: the kept speed, as before');
        lh.part('timeline').timeline.seek(15 * 60000);
        assert.strictEqual(l.v.currentTime, 900, 'live without a host seek: the bar seeks the video, as before');
        // The player wraps the video, has no host buttons, fills itself in full screen, seeks on J and 5 and guards stalls.
        for (const preset of ['recording', 'clip', 'live', 'audio']) {
            const intervals = [];
            const x = world({ extra: { setInterval: (f, ms) => intervals.push(ms), clearInterval() {} } });
            const xh = await x.create({ preset }).ready;
            const pl = xh.part('player');
            x.metadata(100);
            let full = null;
            pl.root.requestFullscreen = () => { full = pl.root; return Promise.resolve(); };
            click(x, pl.root.querySelector('.ov-player-full'));
            x.v.dispatchEvent(new x.window.Event('play'));
            assert.deepStrictEqual([x.v.parentNode === pl.root, pl.root.classList.contains('is-in-place'), pl.slot.children.length, full === pl.root, key(x, pl.root, 'j'), key(x, pl.root, '5'), intervals, pl.root.querySelector('.ov-player-speed').hidden],
                [true, false, 0, true, true, true, [500], false], `${preset}: the player wraps the video, fills itself, seeks on J and 5, guards stalls and shows its speed, as before`);
            assert.ok(!x.asked().some((u) => /ov-player-canvas/.test(u)), `${preset}: and loads no canvas file`);
        }
    }

    // ── files: only what the page needs ──
    {
        const w = world();
        const F = (...a) => [...w.window.OVPlayer.files(...a)];   // an array from the page's realm, as one of ours
        const base = ['player-prefs.js', 'player.css', 'player.js'];
        assert.deepStrictEqual(F('recording'), [...base, 'ov-timeline.js'], 'a recording without tracks or pictures: no captions, no picture reader');
        assert.deepStrictEqual(F('recording', { data: { framesUrl: '/v1/timelines/x' } }), [...base, 'ov-seek-preview.js', 'ov-timeline.js'], 'the picture reader comes with data.framesUrl');
        assert.deepStrictEqual(F('clip', { data: { tracks: [{ lang: 'en', cues: [] }] } }), [...base, 'ov-captions.js', 'ov-timeline.js'], 'captions come with tracks');
        assert.deepStrictEqual(F('audio', { controls: { captions: { live: true } } }), [...base, 'ov-captions.js'], 'or with live cues');
        assert.deepStrictEqual(F('live'), base, "a live player without the host's ranges keeps the player's own bar");
        assert.deepStrictEqual(F('live', { data: { timeline: { start: 0, ranges: [] } } }), [...base, 'ov-timeline.js']);
        assert.deepStrictEqual(F('live', { controls: { timeline: { ranges: () => null } } }), [...base, 'ov-timeline.js'], 'or with a host that feeds its ranges');
        const h = await w.create({ preset: 'live' }).ready;
        assert.deepStrictEqual([...h.parts], ['prefs', 'player'], 'live without ranges: prefs and player');
        assert.ok(!w.asked().some((u) => /ov-(captions|timeline|seek-preview)/.test(u)), `and nothing else is asked for (${w.asked()})`);
    }
    {
        // A <track> on the video is something to caption.
        const w = world({ video: '<video><track kind="captions" src="/c.vtt" srclang="en"></video>' });
        w.window.OVCaptions = { attach: () => ({ destroy() {} }) };
        const h = await w.create({ preset: 'clip' }).ready;
        assert.ok(h.parts.includes('captions'), 'a captions <track> mounts the captions part');
        const n = world();
        const none = await n.create({ preset: 'clip' }).ready;
        assert.ok(!none.parts.includes('captions') && !n.asked().some((u) => /ov-captions/.test(u)), 'no track: no captions part and no captions file');
    }

    // ── bytes before the first press, as the server sends them (minified, brotli 11), per preset ──
    {
        const SHEETS = { 'ov-timeline.js': 'ov-timeline.css', 'ov-captions.js': 'ov-captions.css' };   // each script links its own
        const size = new Map();
        const bytes = async (list) => {
            let n = 0;
            for (const f of ['ov-player-core.js', ...list, ...list.map((x) => SHEETS[x]).filter(Boolean)]) {
                if (!size.has(f)) size.set(f, brotli(await minifyFile(f, fs.readFileSync(path.join(ROOT, f)))));
                n += size.get(f);
            }
            return n;
        };
        const F = world().window.OVPlayer.files;
        const rows = [];
        for (const [preset, budget] of Object.entries(PLAYER_PRESETS)) {
            const n = await bytes(F(preset));
            rows.push(`${preset} ${n}/${budget}`);
            assert.ok(n <= budget, `${preset}: ${n} bytes before the first press, over its budget of ${budget} (scripts/size-budgets.js)`);
        }
        console.log(`ov-player-core: bytes before the first press (brotli of what is served / budget): ${rows.join(', ')}`);
    }
    finished = true;
    console.log('ov-player-core: speed, volume and mute kept without restamping, live plays 1x at the edge and the kept speed on a rewind, a host bar hands seeks to the host, the player sits on a host\'s picture in place (its buttons, its stage in full screen, no seek keys live, a canvas\'s sound to the host) and follows a new element mid-play, the bar from data.durationMs at its kept place, seeks wait for the length, and only the files a page needs');
})().catch((e) => { console.error(e); process.exit(1); });
