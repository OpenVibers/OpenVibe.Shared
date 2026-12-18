/*
 * OpenVibe stream player core (4.468.0; plan-streaming-core-1218, the owner 12-18: "highly modular and agnostic of codec
 * or system … reusable shared in a universal way throughout all websites"): one way for every page to play a stream,
 * whatever it is, from the server's streaming.offer@1 list (openvibe-contracts): best first, each offer a tech (webrtc,
 * whep, mse, hls, jsmpeg, mp4, dvr…), a URL, a latency class, codecs and the path that made it.
 *
 *   OVStreamPlayer.register('jsmpeg', { canPlay(offer, env), play(box, offer, ctx) → handle })
 *   const ctl = OVStreamPlayer.play(box, offers, { onTech, onError, prefer: 'latency' })
 *   ctl.current → { tech, offer, handle }   ctl.capabilities → { seek, volume, clock }   ctl.next()   ctl.stop()
 *
 * A tech says whether it can play an offer on this device (codec support, MSE types, WebRTC, a canvas) and plays it,
 * returning a handle: { stop(), element?, capabilities?: { seek, volume, clock: 'media' | 'canvas' }, on?(event, fn) }.
 * The player tries the playable offers in order and moves to the next when one fails to start or reports 'failed';
 * a tech that failed is not tried again in this page for that URL. Seeking is offered only where both the offer says
 * dvr and the tech can seek (a JSMPEG canvas cannot). The player never changes an offer's URL: the server decides who
 * may play what, and a fallback never reaches further than the list it was given.
 * Built in: mp4 and hls (native, or hls.js when the page has it). Sites register the rest (Live: webrtc, mse, jsmpeg).
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.OVStreamPlayer = root.OVStreamPlayer || api;
})(typeof window !== 'undefined' ? window : null, function (root) {
    'use strict';
    const TECHS = new Map();
    const PATH_COST = { passthrough: 0, remux: 1, transcode: 2 };
    const LATENCY_RANK = { realtime: 0, low: 1, standard: 2 };
    const failedHere = new Set();   // `${tech} ${url}` that failed in this page

    function register(name, tech) {
        if (!/^[a-z][a-z0-9-]{1,23}$/.test(String(name))) throw new Error('ov-stream-player: bad tech name ' + name);
        if (!tech || typeof tech.play !== 'function') throw new Error('ov-stream-player: a tech needs play()');
        TECHS.set(name, tech);
    }
    const techs = () => [...TECHS.keys()];
    // https/wss only (streaming.offer@1), plus this machine's own loopback for development and tests.
    const okUrl = (u) => typeof u === 'string' && (/^(https|wss):\/\//.test(u) || /^(http|ws):\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u));

    /** What this device can do, once (a page can pass its own for tests or a known device). */
    function deviceEnv(win = root) {
        const doc = win && win.document;
        const probe = doc && doc.createElement ? doc.createElement('video') : null;
        const MS = win && (win.ManagedMediaSource || win.MediaSource);
        return {
            webrtc: !!(win && win.RTCPeerConnection),
            mse: (type) => !!(MS && MS.isTypeSupported && type && MS.isTypeSupported(type)),
            video: (type) => !!(probe && probe.canPlayType && probe.canPlayType(type)),
            canvas: !!(doc && doc.createElement && doc.createElement('canvas').getContext),
            websocket: !!(win && win.WebSocket),
            hlsjs: !!(win && win.Hls && win.Hls.isSupported && win.Hls.isSupported()),
        };
    }

    /**
     * The offers this device can play, best first: the server's order, then (when asked) the lower latency, then the
     * cheaper path at the same latency. Offers without a registered tech, with an unsafe URL, or that failed here, go.
     */
    function pick(offers, { env = deviceEnv(), prefer = 'server' } = {}) {
        const list = (Array.isArray(offers) ? offers : []).map((o, i) => ({ o, i })).filter(({ o }) => {
            if (!o || !TECHS.has(o.tech) || !okUrl(o.url)) return false;
            if (failedHere.has(o.tech + ' ' + o.url)) return false;
            try { return TECHS.get(o.tech).canPlay ? !!TECHS.get(o.tech).canPlay(o, env) : true; } catch { return false; }
        });
        list.sort((a, b) => {
            if (prefer === 'latency') {
                const d = (LATENCY_RANK[a.o.latency_class] ?? 3) - (LATENCY_RANK[b.o.latency_class] ?? 3);
                if (d) return d;
            }
            if (a.o.latency_class === b.o.latency_class) {
                const c = (PATH_COST[a.o.path] ?? 0) - (PATH_COST[b.o.path] ?? 0);
                if (c) return c;
            }
            return a.i - b.i;
        });
        return list.map(({ o }) => o);
    }

    /** Play the best offer, falling back down the list; returns a controller. */
    function play(box, offers, opts = {}) {
        const queue = pick(offers, opts);
        const ctl = { current: null, capabilities: { seek: false, volume: false, clock: null }, stopped: false };
        const emit = (fn, ...a) => { try { if (typeof fn === 'function') fn(...a); } catch { /* the page's handler */ } };
        let i = -1;
        const stopCurrent = () => { const c = ctl.current; ctl.current = null; if (c && c.handle && c.handle.stop) { try { c.handle.stop(); } catch { /* */ } } };
        async function next(reason) {
            stopCurrent();
            if (reason && queue[i]) failedHere.add(queue[i].tech + ' ' + queue[i].url);
            i += 1;
            if (ctl.stopped) return null;
            if (i >= queue.length) { emit(opts.onError, { code: 'no_playable_offer', tried: queue.map((o) => o.tech) }); return null; }
            const offer = queue[i];
            const tech = TECHS.get(offer.tech);
            let handle;
            try { handle = await tech.play(box, offer, { env: opts.env, signal: opts.signal }); }
            catch (err) { emit(opts.onError, { code: 'tech_failed', tech: offer.tech, message: String(err && err.message || err) }); return next('failed'); }
            if (ctl.stopped) { try { handle && handle.stop && handle.stop(); } catch { /* */ } return null; }
            const caps = (handle && handle.capabilities) || {};
            ctl.current = { tech: offer.tech, offer, handle };
            ctl.capabilities = { seek: !!(offer.dvr && caps.seek), volume: caps.volume !== false, clock: caps.clock || 'media' };
            if (handle && typeof handle.on === 'function') handle.on('failed', () => { if (ctl.current && ctl.current.handle === handle) next('failed'); });
            emit(opts.onTech, { tech: offer.tech, offer, capabilities: ctl.capabilities, index: i, of: queue.length });
            return ctl.current;
        }
        ctl.next = () => next('skipped');
        ctl.stop = () => { ctl.stopped = true; stopCurrent(); };
        ctl.ready = next(null);
        return ctl;
    }

    // ── Built-in techs: the ones every browser has ──
    function videoTech(type) {
        return {
            canPlay: (o, env) => type === 'hls' ? (env.video('application/vnd.apple.mpegurl') || env.hlsjs) : env.video(o.mime || 'video/mp4'),
            play: (box, o) => new Promise((resolve, reject) => {
                const doc = box.ownerDocument;
                const v = doc.createElement('video');
                v.playsInline = true; v.autoplay = true; v.muted = true; v.controls = false;
                let hls = null;
                const fail = () => { cleanup(); reject(new Error(type + ' could not start')); };
                const ok = () => { v.removeEventListener('error', fail); resolve({ element: v, capabilities: { seek: true, volume: true, clock: 'media' }, stop: cleanup, on: (ev, fn) => { if (ev === 'failed') v.addEventListener('error', fn); } }); };
                function cleanup() { try { if (hls) hls.destroy(); } catch { /* */ } v.removeAttribute('src'); try { v.load(); } catch { /* */ } v.remove(); }
                v.addEventListener('loadeddata', ok, { once: true });
                v.addEventListener('error', fail, { once: true });
                box.appendChild(v);
                const win = doc.defaultView;
                if (type === 'hls' && !v.canPlayType('application/vnd.apple.mpegurl') && win && win.Hls) {
                    hls = new win.Hls({ lowLatencyMode: o.latency_class !== 'standard' });
                    hls.on(win.Hls.Events.ERROR, (_e, d) => { if (d && d.fatal) fail(); });
                    hls.loadSource(o.url); hls.attachMedia(v);
                } else v.src = o.url;
            }),
        };
    }
    register('mp4', videoTech('mp4'));
    register('hls', videoTech('hls'));

    return { register, techs, pick, play, deviceEnv, _reset: () => failedHere.clear() };
});
