'use strict';
// ov-stream-player.js (4.468.0; plan-streaming-core-1218): the core every page plays a stream through. From a
// streaming.offer@1 list it keeps what this device can play with a registered tech, orders it (the server's order, the
// cheaper path at the same latency, the lower latency when asked), falls back down the list when a tech fails, never
// retries a failed tech+URL in the page, offers seek only where the offer has dvr AND the tech can seek, and never
// touches a URL (no wider access than the list).
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const P = require('openvibe-shared/ov-stream-player');
assert.ok(require('openvibe-shared/files').BROWSER.includes('ov-stream-player.js'), 'the player is available as a /shared browser asset');

const env = { webrtc: true, mse: (t) => /avc1/.test(t || ''), video: (t) => t === 'video/mp4', canvas: true, websocket: true, hlsjs: false };
const started = [];
function fake(name, { fail = false, seek = false, clock = 'media' } = {}) {
    const listeners = {};
    P.register(name, {
        canPlay: (o, e) => name !== 'mse' || e.mse(o.mime),
        play: async (box, o) => {
            started.push(name + ' ' + o.url);
            if (fail) throw new Error(name + ' refused');
            return { stop() { started.push('stop ' + name); }, capabilities: { seek, clock }, on: (ev, fn) => { listeners[ev] = fn; }, _fire: (ev) => listeners[ev] && listeners[ev]() };
        },
    });
}
fake('webrtc'); fake('mse'); fake('jsmpeg', { clock: 'canvas' });

const W = 'wss://openvibe.live/x', H = 'https://openvibe.live/';
const offers = [
    { tech: 'webrtc', url: W + '/rtc', latency_class: 'realtime', path: 'passthrough' },
    { tech: 'jsmpeg', url: W + '/js', latency_class: 'low', path: 'transcode' },
    { tech: 'mse', url: H + 'a.flv', latency_class: 'low', path: 'remux', mime: 'video/mp4; codecs="avc1.42E01E"' },
    { tech: 'mse', url: H + 'b.ts', latency_class: 'low', path: 'remux', mime: 'video/mp2t; codecs="hev1"' },
    { tech: 'quic-thing', url: H + 'q', latency_class: 'realtime' },
    { tech: 'mp4', url: 'http://insecure.example/v.mp4', latency_class: 'standard' },
    { tech: 'hls', url: H + 'v.m3u8', latency_class: 'standard', dvr: true },
];

(async () => {
    // pick: unknown techs, unsafe URLs, unsupported MSE types and techs the device lacks go; same latency → cheaper path.
    const picked = P.pick(offers, { env }).map((o) => o.tech + ' ' + o.url.split('/').pop());
    assert.deepStrictEqual(picked, ['webrtc rtc', 'mse a.flv', 'jsmpeg js'], `playable, cheaper path first at the same latency (${picked})`);
    assert.ok(!P.pick(offers, { env }).some((o) => o.tech === 'hls'), 'hls needs native support or hls.js');
    assert.deepStrictEqual(P.pick(offers, { env: { ...env, hlsjs: true } }).map((o) => o.tech).pop(), 'hls', 'with hls.js, hls is playable');
    assert.deepStrictEqual(P.pick([{ tech: 'jsmpeg', url: W + '/js', latency_class: 'low' }, { tech: 'webrtc', url: W + '/rtc', latency_class: 'realtime' }], { env, prefer: 'latency' }).map((o) => o.tech), ['webrtc', 'jsmpeg'], 'prefer latency puts realtime first');

    // play: the first works; its capabilities say no seek (no dvr on the offer).
    let techSeen = [];
    const box = {};
    const c1 = P.play(box, offers, { env, onTech: (t) => techSeen.push(t.tech) });
    await c1.ready;
    assert.strictEqual(c1.current.tech, 'webrtc');
    assert.deepStrictEqual(c1.capabilities, { seek: false, volume: true, clock: 'media' });
    // a running tech reports failure: the next offer takes over, and the old one is stopped.
    c1.current.handle._fire('failed');
    await new Promise((r) => setTimeout(r, 0));
    assert.strictEqual(c1.current.tech, 'mse', 'falls back to the next playable offer');
    assert.ok(started.includes('stop webrtc'), 'the failed tech was stopped');
    assert.deepStrictEqual(techSeen, ['webrtc', 'mse']);
    c1.stop();
    // the failed webrtc URL is not tried again in this page.
    assert.ok(!P.pick(offers, { env }).some((o) => o.tech === 'webrtc'), 'a tech+URL that failed here is skipped');
    P._reset();

    // a tech that throws on start: the next one plays; all failing: one error naming what was tried.
    fake('webrtc', { fail: true });
    const errs = [];
    const c2 = P.play(box, offers.slice(0, 2), { env, onError: (e) => errs.push(e.code) });
    await c2.ready;
    assert.strictEqual(c2.current.tech, 'jsmpeg');
    assert.deepStrictEqual(c2.capabilities.clock, 'canvas');
    c2.stop();
    P._reset();
    const c3 = P.play(box, offers.slice(0, 1), { env, onError: (e) => errs.push(e.tried ? e.code + ':' + e.tried.join(',') : e.code) });
    await c3.ready;
    assert.strictEqual(c3.current, null);
    assert.deepStrictEqual(errs, ['tech_failed', 'tech_failed', 'no_playable_offer:webrtc']);
    P._reset();

    // seek only where the offer has dvr AND the tech can seek.
    fake('seekable', { seek: true });
    const c4 = P.play(box, [{ tech: 'seekable', url: H + 'd.m3u8', latency_class: 'standard', dvr: true }], { env });
    await c4.ready;
    assert.strictEqual(c4.capabilities.seek, true);
    const c5 = P.play(box, [{ tech: 'jsmpeg', url: W + '/js2', latency_class: 'low', dvr: true }], { env });
    await c5.ready;
    assert.strictEqual(c5.capabilities.seek, false, 'a JSMPEG canvas never offers seek, even with dvr on the offer');

    // the player never rewrites a URL.
    const seenUrls = started.filter((s) => / (wss|https):/.test(s)).map((s) => s.split(' ')[1]);
    assert.ok(seenUrls.every((u) => offers.some((o) => o.url === u) || /d\.m3u8|js2/.test(u)), 'only the offered URLs are opened');
    assert.throws(() => P.register('Bad Name', { play() {} }));
    assert.deepStrictEqual(P.techs().slice(0, 2), ['mp4', 'hls'], 'mp4 and hls are built in');
    // Equal-latency cost comparisons must work even when the server interleaves latency classes.
    const baseOffer = (n, extra = {}) => ({ tech: 'fixture', url: H + n, latency_class: 'standard', path: 'passthrough', dvr: true, ...extra });
    const names = (rows) => rows.map(({ url }) => new URL(url).pathname.slice(1));
    const fixture = (play) => P.register('fixture', { play });
    const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
    const dropped = [];
    const handle = (name) => ({ stop() { dropped.push(name); }, capabilities: { seek: true } });
    fixture(() => handle('sort'));
    const mixed = [baseOffer('expensive', { path: 'transcode' }), baseOffer('middle', { latency_class: 'realtime' }), baseOffer('cheap', { path: 'remux' })];
    assert.deepStrictEqual(names(P.pick(mixed)), ['cheap', 'middle', 'expensive']);
    assert.deepStrictEqual(names(P.pick(mixed, { prefer: 'latency' })), ['middle', 'cheap', 'expensive']);
    const local = baseOffer('local', { url: 'http://127.0.0.1:9/fixture' });
    assert.deepStrictEqual(P.pick([local]), [], 'plain HTTP loopback is not a public offer');
    assert.deepStrictEqual(P.pick([local], { allowLoopback: true }), [local], 'explicit local development is allowed');
    assert.deepStrictEqual(P.pick([baseOffer('insecure', { url: 'http://media.test/fixture' })], { allowLoopback: true }), []);
    assert.deepStrictEqual(P.pick([baseOffer('wss-media', { tech: 'mp4', url: W })], { env }), []);

    // An authorized exchange endpoint is not media bytes. Only a deliberate adapter may accept one.
    const modes = ['mp4', 'hls'].flatMap(tech => [undefined, 'direct', 'authorized_exchange', 'future-negotiation']
        .map(delivery => baseOffer(tech + '/' + (delivery ?? 'default'), { tech, ...(delivery === undefined ? {} : { delivery }) })));
    const exchangeEnv = { ...env, video: () => true, hlsjs: true };
    assert.deepStrictEqual(names(P.pick(modes, { env: exchangeEnv })), ['mp4/default', 'mp4/direct', 'hls/default', 'hls/direct']);
    const negotiated = baseOffer('negotiate', { tech: 'negotiated', delivery: 'authorized_exchange' });
    P.register('negotiated', { canPlay: o => o.delivery === 'authorized_exchange', play: () => handle('negotiated') });
    assert.deepStrictEqual(P.pick([negotiated], { env: exchangeEnv }), [negotiated], 'an explicit registered adapter can negotiate');

    // Delayed opening 1 cannot publish or leak a handle after a later explicit next() wins.
    const slow = deferred(), firstSignal = [];
    const supplied = [baseOffer('slow'), baseOffer('new?sig=x%2fY&path=%3A')];
    const newUrl = supplied[1].url, chosen = [];
    fixture((_box, o, { signal }) => {
        if (o.url.endsWith('/slow')) { firstSignal.push(signal); return slow.promise; }
        assert.strictEqual(o.url, newUrl, "don't rewrite a URL or read it again from a caller-mutated offer");
        return handle('new');
    });
    const own = P.play({}, supplied, { onTech: ({ offer }) => chosen.push(offer.url) });
    await Promise.resolve();
    supplied[1].url = H + 'changed-after-play';
    await own.next();
    assert.strictEqual(firstSignal[0].aborted, true);
    assert.strictEqual(await own.ready, null, 'the abandoned opening resolves on cancellation even if the old tech ignores abort');
    slow.resolve(handle('slow'));
    await new Promise((r) => setImmediate(r));
    assert.deepStrictEqual(chosen, [newUrl]);
    assert.deepStrictEqual(dropped, ['slow'], 'late stale handle stopped once');
    own.stop();
    assert.deepStrictEqual(dropped, ['slow', 'new']);
    assert.deepStrictEqual(own.capabilities, { seek: false, volume: false, clock: null });

    const slowFailure = deferred(), lateErrors = [];
    fixture((_box, o) => o.url.endsWith('/late-failure') ? slowFailure.promise : handle('okay'));
    const active = P.play({}, [baseOffer('late-failure'), baseOffer('healthy')], { onError: (e) => lateErrors.push(e) });
    await Promise.resolve();
    await active.next();
    slowFailure.reject(new Error('delayed failure'));
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(active.current.offer.url, H + 'healthy');
    assert.strictEqual(P.pick([baseOffer('healthy')]).length, 1, 'stale rejection did not poison healthy URL');
    assert.deepStrictEqual(lateErrors, []);
    active.stop();

    const attempts = [];
    fixture((_box, o) => { attempts.push(o.url); if (o.url.endsWith('/duplicate')) throw new Error('failure'); return handle('fallback'); });
    const duplicate = baseOffer('duplicate'), fall = baseOffer('valid');
    const dup = P.play({}, [duplicate, duplicate, fall]);
    await dup.ready;
    assert.deepStrictEqual(attempts, [duplicate.url, fall.url], 'do not reopen a failed tech+URL from the preselected queue');
    dup.stop();

    const sharedBox = {}, disposal = [], signals = [];
    let fire, stale;
    fixture((_box, o, { signal }) => {
        signals.push(signal);
        return {
            stop() { disposal.push('stop ' + o.url); },
            on(_event, fn) { fire = fn; return () => disposal.push('off ' + o.url); },
        };
    });
    const oldCtl = P.play(sharedBox, [baseOffer('incumbent')]);
    await oldCtl.ready;
    stale = fire;
    const parent = new AbortController();
    const newCtl = P.play(sharedBox, [baseOffer('replacement')], { signal: parent.signal });
    await newCtl.ready;
    stale();
    assert.strictEqual(oldCtl.stopped, true);
    assert.strictEqual(newCtl.current.offer.url, H + 'replacement');
    parent.abort();
    assert.ok(signals.every(s => s.aborted));
    assert.deepStrictEqual(disposal, ['off ' + H + 'incumbent', 'stop ' + H + 'incumbent', 'off ' + H + 'replacement', 'stop ' + H + 'replacement']);

    // Move the real controller's clock ourselves. An adapter that ignores abort must not block
    // automatic fallback, mark another offer failed, or publish a handle when it finally responds.
    const timers = new Map(), clearCalls = [];
    let timerId = 0;
    const mod = { exports: {} };
    vm.runInNewContext(fs.readFileSync(require.resolve('openvibe-shared/ov-stream-player'), 'utf8'), {
        module: mod, URL, AbortController,
        setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; },
        clearTimeout: (id) => { clearCalls.push(id); timers.delete(id); },
    });
    const clockPlayer = mod.exports, late = deferred();
    const recorded = [], stoppedByClock = [], clockFailures = [];
    const held = baseOffer('clock-hold'), healthy = baseOffer('clock-healthy');
    clockPlayer.register('fixture', { play(_box, offer, { signal }) {
        recorded.push(offer.url);
        if (offer.url === held.url) {
            signal.addEventListener('abort', () => recorded.push('abort'), { once: true });
            return late.promise;
        }
        return { stop() { stoppedByClock.push('healthy'); }, capabilities: { seek: true } };
    } });
    const timed = clockPlayer.play({}, [held, held, healthy], { startTimeoutMs: 70, onError: (error) => clockFailures.push(error) });
    await Promise.resolve();
    assert.deepStrictEqual(recorded, [held.url]);
    assert.equal(timers.get(1).ms, 70);
    timers.get(1).fn();
    assert.equal((await timed.ready).offer.url, healthy.url, 'ready resolves to the automatic fallback');
    assert.deepStrictEqual(recorded, [held.url, 'abort', healthy.url], 'abort before fallback; do not reopen the failed pair');
    assert.deepStrictEqual(clearCalls, [1, 2], 'both opening timers are cleaned up');
    assert.equal(timers.size, 0, 'ready media has no startup timer');
    assert.deepStrictEqual(clockFailures.map((error) => [error.code, error.message]), [['tech_failed', 'tech startup timed out']]);
    assert.equal(clockPlayer.pick([held, healthy]).length, 1, 'only the hung offer is suppressed');
    late.resolve({ stop() { stoppedByClock.push('late'); } });
    await new Promise((r) => setImmediate(r));
    assert.equal(timed.current.offer.url, healthy.url, 'late completion cannot win');
    assert.deepStrictEqual(stoppedByClock, ['late'], 'discard the late handle exactly once');
    timed.stop();
    assert.deepStrictEqual(stoppedByClock, ['late', 'healthy']);

    clockPlayer._reset();
    const newWait = deferred();
    clockPlayer.register('fixture', { play() { return newWait.promise; } });
    const cancelled = clockPlayer.play({}, [held, healthy], { startTimeoutMs: Infinity, onError: (error) => clockFailures.push(error) });
    await Promise.resolve();
    const staleTimer = timers.get(3);
    assert.equal(staleTimer.ms, 15_000, 'invalid overrides retain the finite production default');
    cancelled.stop();
    staleTimer.fn(); // Simulate a timer callback already queued when the cancellation happened.
    assert.equal(await cancelled.ready, null);
    assert.equal(timers.size, 0);
    assert.equal(clockFailures.length, 1, 'cancel does not report failure or attempt fallback');
    assert.equal(clockPlayer.pick([held, healthy]).length, 2, 'cancel did not poison the offer');
    const clamped = clockPlayer.play({}, [held], { startTimeoutMs: Number.MAX_VALUE });
    assert.equal(timers.get(4).ms, 60_000, 'large finite overrides cannot disable the deadline');
    clamped.stop();
    await clamped.ready;
    assert.deepStrictEqual(clearCalls, [1, 2, 3, 4]);

    // A normal runtime hls.js fatal, unlike the native video errors, arrives on the Hls instance.
    const media = { events: new Map(), canPlayType: () => '', load() {}, removeAttribute() {}, removed: false, remove() { this.removed = true; },
        addEventListener(name, fn) { this.events.set(name, fn); }, removeEventListener(name, fn) { if (this.events.get(name) === fn) this.events.delete(name); } };
    const hlsEvents = new Map(), hlsOpened = [];
    let destroys = 0;
    class Hls {
        static Events = { ERROR: 'error' };
        on(name, fn) { hlsEvents.set(name, fn); }
        off(name, fn) { if (hlsEvents.get(name) === fn) hlsEvents.delete(name); }
        loadSource(url) { hlsOpened.push(url); }
        attachMedia(v) { v.events.get('loadeddata')(); }
        destroy() { destroys++; }
    }
    fixture((_box, o) => { hlsOpened.push(o.url); return handle('after-hls'); });
    const hls = P.play({ ownerDocument: { defaultView: { Hls }, createElement: () => media }, appendChild() {} },
        [baseOffer('runtime.m3u8', { tech: 'hls' }), baseOffer('after-hls')], { env: { ...env, hlsjs: true } });
    await hls.ready;
    assert.strictEqual(hls.current.tech, 'hls');
    hlsEvents.get('error')('error', { fatal: true });
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(hls.current.offer.url, H + 'after-hls');
    assert.deepStrictEqual(hlsOpened, [H + 'runtime.m3u8', H + 'after-hls']);
    assert.equal(destroys, 1);
    assert.equal(hlsEvents.size, 0);
    assert.equal(media.events.size, 0);
    assert.equal(media.removed, true);
    hls.stop();

    console.log('stream-player-core: selection, seek, and deterministic timeout fallback; cancels the old offer once without poisoning healthy or cancelled offers');
})().catch((e) => { console.error(e); process.exit(1); });
