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
    const media = { currentTime: 0, duration: NaN, volume: 1, muted: false, playbackRate: 1, ended: false, bufferedEnd: 30 };
    const fire = (type) => v.dispatchEvent(new window.Event(type));
    Object.defineProperties(v, {
        paused: { get: () => paused },
        ended: { get: () => media.ended },
        currentTime: { get: () => media.currentTime, set: (x) => { media.currentTime = x; fire('timeupdate'); } },
        duration: { get: () => media.duration },
        volume: { get: () => media.volume, set: (x) => { media.volume = x; fire('volumechange'); } },
        muted: { get: () => media.muted, set: (x) => { media.muted = x; fire('volumechange'); } },
        playbackRate: { get: () => media.playbackRate, set: (x) => { media.playbackRate = x; fire('ratechange'); } },
        buffered: { get: () => ({ length: 1, start: () => 0, end: () => media.bufferedEnd }) },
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

// Playback progress also clears it (a stalled download can leave the card up while
// buffered playback continues and no fresh 'playing' event ever fires).
fv.fire('waiting');
assert.ok(rootV.classList.contains('is-gap'), 'stall shows the gap card again');
v.currentTime = 3;
assert.ok(!rootV.classList.contains('is-gap'), 'advancing playback clears the stale gap card');

// A stalled DOWNLOAD with plenty buffered is not a gap; only starvation is.
fv.fire('stalled');
assert.ok(!rootV.classList.contains('is-gap'), 'stalled with 30s buffered and playing: no reconnecting card');
fv.media.bufferedEnd = 3.5;
fv.fire('stalled');
assert.ok(rootV.classList.contains('is-gap'), 'stalled and actually starved: gap card');
fv.fire('playing');
fv.media.bufferedEnd = 30;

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
    constructor(cfg) { this.cfg = cfg; this.handlers = {}; this.loads = 0; this.sources = 0; this.recovered = 0; this.destroyed = false; FakeHls.last = this; }
    on(ev, fn) { this.handlers[ev] = fn; }
    emit(ev, data) { if (this.handlers[ev]) this.handlers[ev](null, data); }
    loadSource() { this.sources += 1; }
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
// Pre-manifest, a network fatal retries the MANIFEST itself (startLoad alone makes
// no second manifest request on the bundled hls.js).
const sources0 = hls.sources, loads0 = hls.loads;
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR });
await sleep(120);
assert.ok(hls.sources > sources0 && hls.loads === loads0 && !hls.destroyed, 'pre-manifest fatal: loadSource retries the manifest, not startLoad');
hls.emit(FakeHls.Events.MANIFEST_PARSED);
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR });
await sleep(120);
assert.ok(hls.loads > loads0 && !hls.destroyed, 'post-manifest fatal network error reloads instead of dying');
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR });
assert.strictEqual(hls.recovered, 1, 'one media fatal recovers in place');
assert.ok(!hls.destroyed, 'and survives');
hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR });
assert.ok(hls.destroyed, 'a second media fatal destroys (the error card stands)');

// The manifest retry budget is bounded: repeated 404s end terminally surfaced.
const plain2 = document.createElement('video');
fakeMedia(plain2);
const hls2 = P.attachHls(plain2, FakeHls, '/live/gone.m3u8', { gapRetryMs: 10 });
for (let i = 0; i < 5; i++) { hls2.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR }); await sleep(200); }
assert.ok(hls2.destroyed, 'manifest 404s exhaust the budget and destroy');
assert.strictEqual(hls2.sources, 5, 'initial load plus four manifest retries, no more');

// A fragment download does NOT refund the retry budget: only playback does.
const plain3 = document.createElement('video');
fakeMedia(plain3);
const hls3 = P.attachHls(plain3, FakeHls, '/live/undecodable.m3u8', { gapRetryMs: 10 });
hls3.emit(FakeHls.Events.MANIFEST_PARSED);
for (let i = 0; i < 6; i++) {
    hls3.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR });
    hls3.emit(FakeHls.Events.FRAG_LOADED);
    await sleep(200);
}
assert.ok(hls3.destroyed, 'FRAG_LOADED no longer resets: consecutive fatals exhaust and destroy');

// Actual playback refunds the budget.
const plain4 = document.createElement('video');
const f4 = fakeMedia(plain4);
const hls4 = P.attachHls(plain4, FakeHls, '/live/flaky.m3u8', { gapRetryMs: 10 });
hls4.emit(FakeHls.Events.MANIFEST_PARSED);
for (let i = 0; i < 3; i++) { hls4.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR }); await sleep(200); }
plain4.play();
for (let i = 0; i < 3; i++) { hls4.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.NETWORK_ERROR }); await sleep(200); }
assert.ok(!hls4.destroyed, 'playing reset the budget: three more fatals tolerated');
assert.ok(f4, 'fake media wired');

// Decode exhaustion reaches the terminal UI: the error card stands and its
// Try again rebuilds the whole HLS attachment.
const h6 = document.createElement('video');
h6.setAttribute('src', '/h6.mp4');
document.body.appendChild(h6);
fakeMedia(h6);
P.enhance(h6);
const rootH6 = h6.parentNode;
const hls6 = P.attachHls(h6, FakeHls, '/live/decode.m3u8', { gapRetryMs: 10 });
hls6.emit(FakeHls.Events.MANIFEST_PARSED);
hls6.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR });
assert.ok(!hls6.destroyed, 'terminal case: first decode fatal recovers in place');
hls6.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR });
assert.ok(hls6.destroyed, 'terminal case: second decode fatal destroys the instance');
assert.ok(rootH6.classList.contains('is-error') && rootH6.querySelector('.ov-player-again'), 'terminal case: Try again stands');
const beforeRebuild = FakeHls.last;
rootH6.querySelector('.ov-player-again').dispatchEvent(new window.Event('click'));
assert.ok(FakeHls.last !== beforeRebuild && !FakeHls.last.destroyed, 'terminal case: Try again rebuilds the attachment');
// emptied after a source change: a real captured frame is held on the poster
// layer; without a capturable frame the placeholder fallback stands (never a
// black box under a CSS flag alone).
const origCreate = document.createElement.bind(document);
const fakeCanvas = { width: 0, height: 0, getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,FAKE' };
document.createElement = (tag) => (String(tag).toLowerCase() === 'canvas' ? fakeCanvas : origCreate(tag));
assert.strictEqual(document.createElement('canvas'), fakeCanvas, 'canvas stub in place');
const h2 = document.createElement('video');
h2.setAttribute('src', '/h2.mp4');
document.body.appendChild(h2);
const fh2 = fakeMedia(h2);
Object.defineProperties(h2, { readyState: { value: 2, configurable: true }, videoWidth: { value: 640 }, videoHeight: { value: 360 } });
P.enhance(h2);
const rootH2 = h2.parentNode;
const posterH2 = rootH2.querySelector('.ov-player-poster');
h2.play();
h2.currentTime = 2;
assert.ok(rootH2.classList.contains('has-frame'), 'frame shown before emptied');
Object.defineProperty(h2, 'readyState', { value: 0, configurable: true });
fh2.fire('emptied');
assert.ok(rootH2.classList.contains('has-frame') && rootH2.classList.contains('has-poster'), 'captured frame held across emptied');
assert.match(posterH2.style.backgroundImage || '', /FAKE/, 'the held frame is the captured picture');
Object.defineProperty(h2, 'readyState', { value: 2, configurable: true });
fh2.fire('loadeddata');
assert.ok(!rootH2.classList.contains('has-poster') && !(posterH2.style.backgroundImage || '').includes('FAKE'), 'new frame releases the held picture');

// Source change drops the captured frame: source B never poses with A's picture.
const h4 = document.createElement('video');
h4.setAttribute('src', '/a.mp4');
document.body.appendChild(h4);
const fh4 = fakeMedia(h4);
Object.defineProperties(h4, { readyState: { value: 2, configurable: true }, videoWidth: { value: 640 }, videoHeight: { value: 360 } });
P.enhance(h4);
const rootH4 = h4.parentNode;
h4.play();
h4.currentTime = 120;
assert.ok(rootH4.classList.contains('has-frame'), 'source A frame shown at 120s');
Object.defineProperty(h4, 'readyState', { value: 0, configurable: true });
fh4.fire('emptied');
fh4.fire('loadstart');
assert.ok(!rootH4.classList.contains('has-frame'), 'source B gap holds the fallback, not A at 120s');
assert.ok(!rootH4.classList.contains('has-poster') && !(rootH4.querySelector('.ov-player-poster').style.backgroundImage || '').includes('FAKE'), 'source B loading: held A poster released, fallback visible while B loads');

// Backward seek drops the later captured frame too.
const h5 = document.createElement('video');
h5.setAttribute('src', '/h5.mp4');
document.body.appendChild(h5);
const fh5 = fakeMedia(h5);
Object.defineProperties(h5, { readyState: { value: 2, configurable: true }, videoWidth: { value: 640 }, videoHeight: { value: 360 } });
P.enhance(h5);
const rootH5 = h5.parentNode;
h5.play();
h5.currentTime = 10;
h5.currentTime = 2;
fh5.fire('seeking');
Object.defineProperty(h5, 'readyState', { value: 0, configurable: true });
fh5.fire('emptied');
assert.ok(!rootH5.classList.contains('has-frame'), 'backward seek: emptied falls back instead of holding the later frame');

document.createElement = origCreate;
const h3 = document.createElement('video');
h3.setAttribute('src', '/h3.mp4');
document.body.appendChild(h3);
const fh3 = fakeMedia(h3);
Object.defineProperties(h3, { readyState: { value: 2, configurable: true }, videoWidth: { value: 640 }, videoHeight: { value: 360 } });
P.enhance(h3);
const rootH3 = h3.parentNode;
h3.play();
assert.ok(rootH3.classList.contains('has-frame'), 'frame shown before uncapturable emptied');
Object.defineProperty(h3, 'readyState', { value: 0, configurable: true });
fh3.fire('emptied');
assert.ok(!rootH3.classList.contains('has-frame'), 'no capturable frame: fallback stands, no black box');

console.log('player-gap: stall holds a reconnecting card over the last frame; errors defer then stand; HLS fatals recover with backoff');
})().catch((err) => { console.error(err); process.exit(1); });
