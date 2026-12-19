'use strict';
// player.js gap hold (continuity, R1218-1642-2): a stall or transient failure after
// playback began reads as "Reconnecting…" over the last frame; the error card is
// deferred behind it (options.gapErrorMs) and only stands when the picture never
// comes back. Fatal HLS errors recover in place (network reload with backoff, one
// media recovery) instead of ending the broadcast in the player.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const src = fs.readFileSync(path.join(__dirname, '..', 'player.js'), 'utf8');
const { window, document } = parseHTML(`<!doctype html><html><body>
  <video id="v" data-ov-player controls preload="metadata" src="/v.mp4"></video>
  <video id="g" controls preload="metadata" src="/g.mp4"></video>
  <video id="h" controls preload="metadata" src="/h.mp4"></video>
</body></html>`);

function fakeMedia(v) {
    let paused = true;
    const media = { currentTime: 0, duration: NaN, volume: 1, muted: false, playbackRate: 1, ended: false };
    const fire = (type) => v.dispatchEvent(new window.Event(type));
    Object.defineProperties(v, {
        paused: { get: () => paused },
        ended: { get: () => media.ended },
        currentTime: { get: () => media.currentTime, set: (x) => { media.currentTime = x; fire('timeupdate'); } },
        duration: { get: () => media.duration },
        volume: { get: () => media.volume, set: (x) => { media.volume = x; fire('volumechange'); } },
        muted: { get: () => media.muted, set: (x) => { media.muted = x; fire('volumechange'); } },
        playbackRate: { get: () => media.playbackRate, set: (x) => { media.playbackRate = x; fire('ratechange'); } },
        buffered: { get: () => ({ length: 1, start: () => 0, end: () => 30 }) },
        textTracks: { value: Object.assign([], { addEventListener() {} }) },
    });
    v.play = () => { paused = false; fire('play'); fire('playing'); return Promise.resolve(); };
    v.pause = () => { paused = true; fire('pause'); };
    return { fire, media };
}

const store = {};
const spoken = [];
class FakeUtterance { constructor(text) { this.text = text; } }
const ctx = {
    window, document, console, Promise, setTimeout, clearTimeout, Date, Math, Number, String, JSON, Object, Array,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    speechSynthesis: { cancel() {}, speak(u) { spoken.push(u.text); } },
    SpeechSynthesisUtterance: FakeUtterance,
    navigator: { onLine: true },
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const P = window.OpenVibePlayer;
assert.ok(P && typeof P.enhance === 'function' && typeof P.attachHls === 'function', 'player booted');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
const v = document.getElementById('v');
const fv = fakeMedia(v);
const rootV = v.parentNode;
const msgV = () => rootV.querySelector('.ov-player-message');

// A stall before anything played is plain buffering, never a gap.
fv.fire('waiting');
assert.ok(rootV.classList.contains('is-waiting') && !rootV.classList.contains('is-gap'), 'waiting before play: spinner only');

// After playback began, a stall holds the last frame behind a calm reconnecting card.
v.play();
fv.fire('waiting');
assert.ok(rootV.classList.contains('is-gap'), 'stall after playing: gap state');
assert.ok(!rootV.classList.contains('is-waiting') && !rootV.classList.contains('is-error'), 'gap replaces spinner and error');
assert.match(msgV().textContent, /Reconnecting/, 'the card says reconnecting');
assert.ok(msgV().querySelectorAll('.ov-player-gap-dot').length === 3, 'three calm dots');
fv.fire('playing');
assert.ok(!rootV.classList.contains('is-gap') && msgV().textContent === '', 'playing clears the gap card');

// A seek buffer is not a gap.
fv.fire('seeking');
fv.fire('waiting');
assert.ok(!rootV.classList.contains('is-gap') && rootV.classList.contains('is-waiting'), 'seeking buffer: spinner, no gap');
fv.fire('seeked');
fv.fire('waiting');
assert.ok(rootV.classList.contains('is-gap'), 'after the seek lands, a stall is a gap again');
fv.fire('playing');

// A transient error after playing defers the error card behind the gap state.
const g = document.getElementById('g');
const fg = fakeMedia(g);
P.enhance(g, { gapErrorMs: 40 });
const rootG = g.parentNode;
g.play();
fg.fire('error');
assert.ok(rootG.classList.contains('is-gap') && !rootG.classList.contains('is-error'), 'error after playing: gap first, no error card yet');
await sleep(140);
assert.ok(rootG.classList.contains('is-error'), 'still not playing after the deferral: the error card stands');
assert.ok(rootG.querySelector('.ov-player-again'), 'the error card keeps Try again');

// An error before anything played is immediate, as before.
const h = document.getElementById('h');
const fh = fakeMedia(h);
P.enhance(h, { gapErrorMs: 40 });
const rootH = h.parentNode;
fh.fire('error');
assert.ok(rootH.classList.contains('is-error') && !rootH.classList.contains('is-gap'), 'error before play: immediate card');

// Fatal HLS errors recover instead of ending the broadcast in the player.
class FakeHls {
    static Events = { ERROR: 'hlsError', MANIFEST_PARSED: 'hlsManifestParsed', FRAG_LOADED: 'hlsFragLoaded', DESTROYING: 'hlsDestroying' };
    static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError', OTHER_ERROR: 'otherError' };
    static isSupported() { return true; }
    constructor(cfg) { this.cfg = cfg; this.handlers = {}; this.loads = 0; this.recovered = 0; this.destroyed = false; FakeHls.last = this; }
    on(ev, fn) { this.handlers[ev] = fn; }
    emit(ev, data) { if (this.handlers[ev]) this.handlers[ev](null, data); }
    loadSource() {}
    attachMedia() {}
    startLoad() { this.loads += 1; }
    stopLoad() {}
    recoverMediaError() { this.recovered += 1; }
    destroy() { this.destroyed = true; this.emit(FakeHls.Events.DESTROYING); }
}
const plain = document.createElement('video');
fakeMedia(plain);
const hls = P.attachHls(plain, FakeHls, '/live/broadcast.m3u8', { gapRetryMs: 30 });
assert.ok(hls, 'HLS attached with the fake');
assert.ok(!('gapRetryMs' in hls.cfg), 'the gap retry knob is consumed here, not leaked into the HLS config');
const loads0 = hls.loads;
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR });
await sleep(90);
assert.ok(hls.loads > loads0 && !hls.destroyed, 'fatal network error reloads instead of dying');
const loads1 = hls.loads;
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR });
await sleep(150);
assert.ok(hls.loads > loads1, 'a second network failure reloads again (backoff)');
hls.emit(FakeHls.Events.MANIFEST_PARSED);
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR });
assert.strictEqual(hls.recovered, 1, 'one media fatal recovers in place');
assert.ok(!hls.destroyed, 'and survives');
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR });
assert.ok(hls.destroyed, 'a second media fatal destroys (the error card stands)');
console.log('player-gap: stall holds a reconnecting card over the last frame; errors defer then stand; HLS fatals recover with backoff');
})().catch((err) => { console.error(err); process.exit(1); });
