'use strict';
// Built-in WHEP tech of ov-stream-player.js (plan-streaming-core-1218): a direct https WHEP offer is negotiated with
// one SDP POST to the resource, the received tracks attach to a video, the answer becomes the remote description,
// stop() closes the peer connection/removes the video and sends DELETE to the resource Location. Unauthorized
// exchanges, insecure URLs and devices without WebRTC are refused, and a failed WHEP offer falls back down the list.
const assert = require('assert');
const P = require('openvibe-shared/ov-stream-player');

function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; }
const pause = () => new Promise((r) => setImmediate(r));

function rig({ status = 201, location = 'https://live.example/whep/agent/ags_1/res_1', answer = 'v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n', failOffer = false } = {}) {
    const calls = [], pcs = [], videos = [], streams = [];
    class FakePC {
        constructor(opts) { this.opts = opts; this.closed = false; this.localDescription = null; this.remoteDescription = null; this.transceivers = []; pcs.push(this); }
        addTransceiver(kind, opts) { this.transceivers.push({ kind, opts }); }
        async createOffer() { if (failOffer) throw new Error('no offer'); return { type: 'offer', sdp: 'v=0\r\no=- 1 0 IN IP4 0.0.0.0\r\n' }; }
        async setLocalDescription(desc) { this.localDescription = desc; }
        async setRemoteDescription(desc) { this.remoteDescription = desc; }
        close() { this.closed = true; if (this.onconnectionstatechange) this.onconnectionstatechange(); }
    }
    class FakeStream {
        constructor() { this.tracks = []; streams.push(this); }
        addTrack(t) { this.tracks.push(t); }
    }
    const fetchImpl = async (url, opts = {}) => {
        calls.push({ url, opts });
        if (opts.method === 'DELETE') return { ok: true, status: 204 };
        assert.strictEqual(opts.method, 'POST');
        assert.strictEqual(opts.headers['Content-Type'], 'application/sdp');
        assert.strictEqual(opts.headers.Accept, 'application/sdp');
        assert.strictEqual(opts.credentials, 'omit');
        assert.match(opts.body, /^v=0/);
        return {
            ok: status >= 200 && status < 300, status,
            headers: { get: (k) => k.toLowerCase() === 'location' ? location : null },
            text: async () => answer,
        };
    };
    const doc = {
        defaultView: { RTCPeerConnection: FakePC, MediaStream: FakeStream, fetch: fetchImpl },
        createElement(tag) {
            assert.strictEqual(tag, 'video');
            const listeners = new Map();
            const v = {
                listeners, removed: false, srcObject: null, attributes: new Map(),
                addEventListener(name, fn) { listeners.set(name, fn); },
                removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name); },
                setAttribute(name, val) { this.attributes.set(name, val); },
                removeAttribute(name) { this.attributes.delete(name); },
                load() {}, remove() { this.removed = true; },
                emit(name, ev) { const fn = listeners.get(name); if (fn) fn(ev); },
            };
            videos.push(v); return v;
        },
    };
    const box = { ownerDocument: doc, appendChild(v) { box.child = v; } };
    return { box, calls, pcs, videos, streams, doc };
}

(async () => {
    assert.ok(P.techs().includes('whep'), 'whep is built in beside mp4 and hls');
    const offer = (over = {}) => ({ tech: 'whep', url: 'https://live.example/whep/agent/ags_1', latency_class: 'realtime', path: 'passthrough', audience: 'public', authorization: 'anonymous', ...over });
    const env = { webrtc: true, mse: () => false, video: () => false, canvas: false, websocket: false, hlsjs: false };

    // Direct public/https WebRTC offers are playable; authorized exchanges, http and non-WebRTC devices are not.
    assert.strictEqual(P.pick([offer()], { env }).length, 1);
    assert.strictEqual(P.pick([offer({ delivery: 'authorized_exchange' })], { env }).length, 0, 'authorized exchange needs a deliberate adapter');
    assert.strictEqual(P.pick([offer({ url: 'http://live.example/whep' })], { env }).length, 0, 'WHEP must be https');
    assert.strictEqual(P.pick([offer()], { env: { ...env, webrtc: false } }).length, 0, 'requires RTCPeerConnection');

    // A successful WHEP play POSTs the local offer, attaches tracks to the video and resolves on loadeddata.
    {
        const r = rig();
        const ctl = P.play(r.box, [offer()], { env, startTimeoutMs: 1000 });
        await pause();
        assert.strictEqual(r.calls.length, 1);
        assert.strictEqual(r.calls[0].url, 'https://live.example/whep/agent/ags_1');
        assert.strictEqual(r.pcs.length, 1);
        assert.deepStrictEqual(r.pcs[0].transceivers.map((t) => [t.kind, t.opts.direction]), [['video', 'recvonly'], ['audio', 'recvonly']]);
        const stream = { id: 'remote' };
        r.pcs[0].ontrack({ streams: [stream], track: { id: 't1' } });
        assert.strictEqual(r.videos[0].srcObject, stream);
        r.videos[0].emit('loadeddata');
        const cur = await ctl.ready;
        assert.strictEqual(cur.tech, 'whep');
        assert.deepStrictEqual(ctl.capabilities, { seek: false, volume: true, clock: 'media' });
        assert.deepStrictEqual(r.pcs[0].remoteDescription, { type: 'answer', sdp: 'v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\n' });
        ctl.stop();
        assert.strictEqual(r.pcs[0].closed, true);
        assert.strictEqual(r.videos[0].removed, true);
        await pause();
        const del = r.calls.find((c) => c.opts.method === 'DELETE');
        assert.ok(del && del.url === 'https://live.example/whep/agent/ags_1/res_1', 'stop DELETEs the Location resource');
        assert.strictEqual(del.opts.credentials, 'omit');
    }

    // ontrack without a stream creates a MediaStream and adds the track; relative Location resolves against the offer.
    {
        const r = rig({ location: '/whep/agent/ags_1/res_2' });
        const ctl = P.play(r.box, [offer()], { env, startTimeoutMs: 1000 });
        await pause();
        r.pcs[0].ontrack({ streams: [], track: { id: 't2' } });
        assert.strictEqual(r.streams.length, 1);
        assert.deepStrictEqual(r.streams[0].tracks, [{ id: 't2' }]);
        assert.strictEqual(r.videos[0].srcObject, r.streams[0]);
        r.videos[0].emit('loadeddata');
        await ctl.ready;
        ctl.stop(); await pause();
        assert.ok(r.calls.some((c) => c.opts.method === 'DELETE' && c.url === 'https://live.example/whep/agent/ags_1/res_2'));
    }

    // A cross-origin Location is ignored: stop() never sends DELETE to another host.
    {
        const r = rig({ location: 'https://evil.example/whep/agent/ags_1/res_3' });
        const ctl = P.play(r.box, [offer()], { env, startTimeoutMs: 1000 });
        await pause();
        r.videos[0].emit('loadeddata');
        await ctl.ready;
        ctl.stop(); await pause();
        assert.ok(!r.calls.some((c) => c.opts.method === 'DELETE'), 'a cross-origin Location is never DELETEd');
        assert.ok(!r.calls.some((c) => String(c.url).includes('evil.example')), 'the other host is never contacted');
    }

    // A failed POST rejects this offer, cleans up and falls back to the next playable offer.
    {
        const r = rig({ status: 503 });
        let falls = 0;
        P.register('whep-fallback', { play: () => { falls++; return { stop() {}, capabilities: { seek: false, clock: 'media' } }; } });
        const errs = [];
        const ctl = P.play(r.box, [offer({ url: 'https://live.example/whep/agent/ags_fail' }), offer({ tech: 'whep-fallback', url: 'https://live.example/fallback' })], { env, startTimeoutMs: 1000, onError: (e) => errs.push(e.code) });
        const cur = await ctl.ready;
        assert.strictEqual(cur.tech, 'whep-fallback');
        assert.strictEqual(falls, 1);
        assert.strictEqual(r.pcs[0].closed, true, 'the failed peer connection was closed');
        assert.ok(r.videos[0].removed, 'the failed video was removed');
        assert.deepStrictEqual(errs, ['tech_failed']);
        ctl.stop();
    }

    // An aborted opening cancels the fetch and never publishes a handle.
    {
        const r = rig();
        const held = deferred();
        const originalFetch = r.doc.defaultView.fetch;
        r.doc.defaultView.fetch = (url, opts) => {
            r.calls.push({ url, opts });
            if (opts.signal && opts.signal.aborted) return Promise.reject(new Error('aborted'));
            return held.promise;
        };
        const ac = new AbortController();
        const ctl = P.play(r.box, [offer()], { env, signal: ac.signal, startTimeoutMs: 1000 });
        await pause();
        assert.ok(r.pcs[0]);
        ac.abort();
        const first = await ctl.ready;
        assert.strictEqual(first, null);
        assert.strictEqual(r.pcs[0].closed, true);
        assert.ok(r.videos[0].removed);
        held.resolve({ ok: true, status: 200, headers: { get: () => null }, text: async () => 'v=0\r\n' });
        r.doc.defaultView.fetch = originalFetch;
        await pause();
    }

    assert.strictEqual(P.pick([offer()], { env }).length, 1, 'the other healthy offer URL is unaffected');
    console.log('stream-player-whep: direct HTTPS WHEP negotiation, track attach, Location DELETE, fallback and cancellation');
})().catch((e) => { console.error(e); process.exit(1); });
