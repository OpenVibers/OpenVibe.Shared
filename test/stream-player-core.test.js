'use strict';
// ov-stream-player.js (4.468.0; plan-streaming-core-1218): the core every page plays a stream through. From a
// streaming.offer@1 list it keeps what this device can play with a registered tech, orders it (the server's order, the
// cheaper path at the same latency, the lower latency when asked), falls back down the list when a tech fails, never
// retries a failed tech+URL in the page, offers seek only where the offer has dvr AND the tech can seek, and never
// touches a URL (no wider access than the list).
const assert = require('assert');
const P = require('../ov-stream-player.js');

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
    console.log('stream-player-core: playable offers best first, fallback on failure, no retry of a failed URL, seek only with dvr and a seeking tech');
})().catch((e) => { console.error(e); process.exit(1); });
