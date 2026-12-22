/*
 * OpenVibe stream player core (4.468.0; plan-streaming-core-1218, the owner 12-18: "highly modular and agnostic of codec
 * or system … reusable shared in a universal way throughout all websites"): one way for every page to play a stream,
 * whatever it is, from the server's streaming.offer@1 list (openvibe-contracts): best first, each offer a tech (webrtc,
 * whep, mse, hls, jsmpeg, mp4, dvr…), a URL, a latency class, codecs and the path that made it.
 *
 *   OVStreamPlayer.register('jsmpeg', { canPlay(offer, env), play(box, offer, ctx) → handle })
 *   const ctl = OVStreamPlayer.play(box, offers, { onTech, onError, prefer: 'latency', startTimeoutMs: 15000 })
 *   ctl.current → { tech, offer, handle }   ctl.capabilities → { seek, volume, clock }   ctl.next()   ctl.stop()
 *
 * A tech says whether it can play an offer on this device (codec support, MSE types, WebRTC, a canvas) and plays it,
 * returning a handle: { stop(), element?, capabilities?: { seek, volume, clock: 'media' | 'canvas' }, on?(event, fn) → unsubscribe? }.
 * A tech should honor ctx.signal while opening, and stop() must release its media and listeners.
 * The player tries the playable offers in order and moves to the next when one fails to start, misses its startup deadline,
 * or reports 'failed';
 * a tech that failed is not tried again in this page for that URL. Seeking is offered only where both the offer says
 * dvr and the tech can seek (a JSMPEG canvas cannot). The player never changes an offer's URL: the server decides who
 * may play what, and a fallback never reaches further than the list it was given.
 * Built in: direct mp4 and hls (native or hls.js). The core does not perform authorization exchanges.
 * Sites register the rest (Live: webrtc, mse, jsmpeg), or an adapter that explicitly supports negotiated delivery.
 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.OVStreamPlayer = root.OVStreamPlayer || api;
})(typeof window !== 'undefined' ? window : null, function (root) {
    'use strict';
    const TECHS = new Map();
    const PATH_COST = new Map([['passthrough', 0], ['remux', 1], ['transcode', 2]]);
    const LATENCY_RANK = new Map([['realtime', 0], ['low', 1], ['standard', 2]]);
    const mounted = new WeakMap();  // only one controller owns a box
    const failedHere = new Set();   // `${tech} ${url}` that failed in this page
    const DEFAULT_START_TIMEOUT_MS = 15_000;
    const MAX_START_TIMEOUT_MS = 60_000;
    // WHEP is a one-shot SDP exchange over fetch: cap the answer read, bound ICE gathering and resource DELETE so a
    // stalled or hostile endpoint cannot hold memory or a request open indefinitely.
    const WHEP_SDP_MAX_BYTES = 256 * 1024;
    const WHEP_ICE_GATHER_TIMEOUT_MS = 3_000;
    const WHEP_DELETE_TIMEOUT_MS = 5_000;

    function register(name, tech) {
        if (!/^[a-z][a-z0-9-]{1,23}$/.test(String(name))) throw new Error('ov-stream-player: bad tech name ' + name);
        if (!tech || typeof tech.play !== 'function') throw new Error('ov-stream-player: a tech needs play()');
        TECHS.set(name, tech);
    }
    const techs = () => [...TECHS.keys()];
    const isLoopback = (name) => name === '127.0.0.1' || name === 'localhost' || name === '[::1]';
    // Follow the HTTPS/WSS contract. A local document may explicitly opt into local HTTP/WS fixtures.
    function okUrl(raw, allowLoopback) {
        if (typeof raw !== 'string' || !/^(https?|wss?):\/\//.test(raw)) return false;
        try {
            const u = new URL(raw);
            if (!u.hostname) return false;
            if (u.protocol === 'https:' || u.protocol === 'wss:') return true;
            return allowLoopback === true && (!root || isLoopback(root.location?.hostname)) && isLoopback(u.hostname);
        } catch { return false; }
    }
    const failureKey = (offer) => offer.tech + ' ' + offer.url;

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
    function pick(offers, { env = deviceEnv(), prefer = 'server', allowLoopback = false } = {}) {
        const list = (Array.isArray(offers) ? offers : []).filter((o) => {
            if (!o || !TECHS.has(o.tech) || !okUrl(o.url, allowLoopback) || failedHere.has(failureKey(o))) return false;
            try { return TECHS.get(o.tech).canPlay ? !!TECHS.get(o.tech).canPlay(o, env) : true; } catch { return false; }
        });
        // Only reorder offers with known costs in the slots already occupied by their latency class.
        // Comparing costs within a class and original index across classes is not a transitive sort.
        const paths = new Map();
        for (const o of list) {
            if (!PATH_COST.has(o.path)) continue;
            if (!paths.has(o.latency_class)) paths.set(o.latency_class, []);
            paths.get(o.latency_class).push(o);
        }
        for (const group of paths.values()) group.sort((a, b) => PATH_COST.get(a.path) - PATH_COST.get(b.path));
        const ranked = list.map((o) => PATH_COST.has(o.path) ? paths.get(o.latency_class).shift() : o);
        if (prefer === 'latency') ranked.sort((a, b) => (LATENCY_RANK.get(a.latency_class) ?? 3) - (LATENCY_RANK.get(b.latency_class) ?? 3));
        return ranked;
    }

    /** Play the best offer, falling back down the list; returns a controller. */
    function play(box, offers, opts = {}) {
        const env = opts.env ?? deviceEnv();
        // Copy before any asynchronous start: later edits to the supplied list cannot change the approved URLs.
        const supplied = Array.isArray(offers) ? offers.map((o) => o && Object.freeze({
            ...o, ...(Array.isArray(o.codecs) ? { codecs: Object.freeze(o.codecs.slice()) } : {}),
        })) : [];
        const queue = pick(supplied, { ...opts, env });
        const emptyCaps = () => ({ seek: false, volume: false, clock: null });
        const ctl = { current: null, capabilities: emptyCaps(), stopped: false };
        const emit = (fn, ...a) => { try { if (typeof fn === 'function') fn(...a); } catch { /* the page's handler */ } };
        const parent = opts.signal;
        const startTimeoutMs = Number.isFinite(opts.startTimeoutMs) && opts.startTimeoutMs > 0
            ? Math.min(MAX_START_TIMEOUT_MS, Math.max(1, opts.startTimeoutMs)) : DEFAULT_START_TIMEOUT_MS;
        const manageBox = !!box && (typeof box === 'object' || typeof box === 'function');
        const cancelled = Symbol('cancelled stream offer');
        const tried = [];
        let cursor = 0, active = null, exhausted = false, transition = 0;
        const owns = (a) => active === a && !ctl.stopped;
        function stopHandle(a, handle) {
            if (!handle || handle === a.disposed) return;
            a.disposed = handle;
            try { handle.stop?.(); } catch { /* tech cleanup */ }
        }
        function retire() {
            const a = active;
            active = null;
            ctl.current = null;
            ctl.capabilities = emptyCaps();
            if (!a) return;
            emit(a.off);
            a.abort.abort();
            stopHandle(a, a.handle);
        }
        function stop() {
            ctl.stopped = true;
            parent?.removeEventListener('abort', stop);
            if (manageBox && mounted.get(box) === ctl) mounted.delete(box);
            retire();
        }
        function fail(a, error) {
            if (!owns(a)) return null;
            failedHere.add(failureKey(a.offer));
            if (error) emit(opts.onError, { code: 'tech_failed', tech: a.offer.tech, message: String(error.message || error) });
            return owns(a) ? next() : null;  // a handler may have already advanced or stopped
        }
        async function next() {
            if (ctl.stopped || exhausted) return null;
            const step = ++transition;
            retire();
            if (ctl.stopped || step !== transition) return null;
            while (cursor < queue.length && failedHere.has(failureKey(queue[cursor]))) cursor += 1;
            if (cursor >= queue.length) {
                exhausted = true;
                parent?.removeEventListener('abort', stop);
                if (manageBox && mounted.get(box) === ctl) mounted.delete(box);
                emit(opts.onError, { code: 'no_playable_offer', tried: tried.slice() });
                return null;
            }
            const index = cursor++;
            const offer = queue[index];
            const a = { offer, abort: new AbortController() };
            active = a;
            tried.push(offer.tech);
            const { signal } = a.abort;
            let cancelWait;
            const stopped = new Promise((resolve) => {
                cancelWait = () => resolve(cancelled);
                signal.addEventListener('abort', cancelWait, { once: true });
            });
            // An old adapter may ignore cancellation. Its result must still be disposed and never published.
            const opening = Promise.resolve().then(() => signal.aborted ? cancelled : TECHS.get(offer.tech).play(box, offer, { env, signal }));
            opening.then((handle) => { if (handle !== cancelled && signal.aborted) stopHandle(a, handle); }, () => {});
            let timer;
            const deadline = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('tech startup timed out')), startTimeoutMs);
            });
            let handle;
            try {
                handle = await Promise.race([opening, stopped, deadline]).finally(() => {
                    clearTimeout(timer);
                    signal.removeEventListener('abort', cancelWait);
                });
            } catch (err) { return fail(a, err); }
            if (handle === cancelled) return null;
            if (!owns(a)) { stopHandle(a, handle); return null; }
            a.handle = handle;
            if (!handle || typeof handle.stop !== 'function') return fail(a, new Error('tech did not return a stoppable handle'));
            if (typeof handle.on === 'function') {
                const onFailed = () => fail(a);
                let remove;
                try {
                    remove = handle.on('failed', onFailed);
                    if (typeof remove !== 'function' && typeof handle.off === 'function') remove = () => handle.off('failed', onFailed);
                } catch (err) { return fail(a, err); }
                if (!owns(a)) { emit(remove); return null; }   // a tech may report failure during subscription
                a.off = remove;
            }
            const caps = handle.capabilities || {};
            ctl.current = { tech: offer.tech, offer, handle };
            ctl.capabilities = { seek: offer.dvr === true && caps.seek === true, volume: caps.volume !== false, clock: caps.clock || 'media' };
            emit(opts.onTech, { tech: offer.tech, offer, capabilities: ctl.capabilities, index, of: queue.length });
            return owns(a) ? ctl.current : null;
        }
        ctl.next = next;
        ctl.stop = stop;
        if (manageBox && !parent?.aborted) {
            const previous = mounted.get(box);
            mounted.set(box, ctl);
            previous?.stop();
        }
        if (ctl.stopped || parent?.aborted) { stop(); ctl.ready = Promise.resolve(null); }
        else {
            parent?.addEventListener('abort', stop, { once: true });
            ctl.ready = next();
        }
        return ctl;
    }

    // ── Built-in techs: the ones every browser has ──
    function videoTech(type) {
        return {
            canPlay: (o, env) => (o.delivery === undefined || o.delivery === 'direct') && /^https?:\/\//.test(o.url)
                && (type === 'hls' ? (env.video('application/vnd.apple.mpegurl') || env.hlsjs) : env.video(o.mime || 'video/mp4')),
            play: (box, o, { signal }) => new Promise((resolve, reject) => {
                const doc = box.ownerDocument;
                const v = doc.createElement('video');
                v.playsInline = true; v.autoplay = true; v.muted = true; v.controls = false;
                let hls = null, hlsError = null, started = false, failed = false, closed = false;
                const listeners = new Set();
                function cleanup() {
                    if (closed) return;
                    closed = true;
                    signal.removeEventListener('abort', cancel);
                    v.removeEventListener('loadeddata', ready);
                    v.removeEventListener('error', fail);
                    listeners.clear();
                    if (hls) {
                        try { if (hlsError) hls.off?.(hlsError, onHlsError); } catch { /* */ }
                        try { hls.destroy(); } catch { /* */ }
                    }
                    v.removeAttribute('src');
                    try { v.load(); } catch { /* */ }
                    v.remove();
                }
                function cancel() {
                    cleanup();
                    if (!started) reject(new Error(type + ' opening cancelled'));
                }
                function fail() {
                    if (closed) return;
                    failed = true;
                    const notify = [...listeners];
                    cleanup();
                    if (!started) reject(new Error(type + ' could not start'));
                    else for (const fn of notify) fn();
                }
                function onHlsError(_event, data) { if (data?.fatal) fail(); }
                function ready() {
                    if (closed || started) return;
                    started = true;
                    resolve({
                        element: v, capabilities: { seek: true, volume: true, clock: 'media' }, stop: cleanup,
                        on(event, fn) {
                            if (event !== 'failed') return;
                            if (failed) fn(); // fatal between loadeddata and the controller attaching
                            else if (!closed) listeners.add(fn);
                            return () => listeners.delete(fn);
                        },
                    });
                }
                if (signal.aborted) { cancel(); return; }
                signal.addEventListener('abort', cancel, { once: true });
                v.addEventListener('loadeddata', ready, { once: true });
                v.addEventListener('error', fail);
                try {
                    box.appendChild(v);
                    const win = doc.defaultView;
                    if (type === 'hls' && !v.canPlayType('application/vnd.apple.mpegurl') && win?.Hls) {
                        hls = new win.Hls({ lowLatencyMode: o.latency_class !== 'standard' });
                        hlsError = win.Hls.Events.ERROR;
                        hls.on(hlsError, onHlsError);
                        hls.loadSource(o.url);
                        if (!closed) hls.attachMedia(v);
                    } else v.src = o.url;
                } catch (err) { if (started) fail(); else { cleanup(); reject(err); } }
            }),
        };
    }
    register('mp4', videoTech('mp4'));
    register('hls', videoTech('hls'));

    // One-shot WHEP needs the gathered ICE candidates in the local description before its single SDP POST.
    function waitForIceGathering(pc, signal) {
        if (!pc || typeof pc.iceGatheringState !== 'string' || pc.iceGatheringState === 'complete'
            || typeof pc.addEventListener !== 'function') return Promise.resolve();
        if (signal && signal.aborted) return Promise.resolve();
        return new Promise((resolve) => {
            let done = false, timer = null, onState = null;
            const finish = () => {
                if (done) return;
                done = true;
                if (timer !== null) { clearTimeout(timer); timer = null; }
                try { if (onState) pc.removeEventListener('icegatheringstatechange', onState); } catch { /* closed */ }
                if (signal) signal.removeEventListener('abort', finish);
                resolve();
            };
            onState = () => { if (pc.iceGatheringState === 'complete') finish(); };
            try {
                pc.addEventListener('icegatheringstatechange', onState);
                if (signal) signal.addEventListener('abort', finish, { once: true });
            } catch { finish(); return; }
            timer = setTimeout(finish, WHEP_ICE_GATHER_TIMEOUT_MS);
            if (timer && typeof timer.unref === 'function') timer.unref();
            onState();
        });
    }

    function cancelResponseBody(res) {
        try {
            const body = res && res.body;
            if (body && typeof body.cancel === 'function') Promise.resolve(body.cancel()).catch(() => {});
        } catch { /* the answer is not used */ }
    }

    async function readBoundedSdp(res, maxBytes) {
        const headers = res && res.headers;
        const lengthHeader = headers && typeof headers.get === 'function' ? headers.get('content-length') : null;
        if (lengthHeader !== null && lengthHeader !== undefined && String(lengthHeader).trim() !== '') {
            const declared = Number(lengthHeader);
            if (Number.isFinite(declared) && declared > maxBytes) {
                cancelResponseBody(res);
                throw new Error('whep SDP answer too large');
            }
        }
        const body = res && res.body;
        if (body && typeof body.getReader === 'function') {
            const reader = body.getReader();
            const chunks = [];
            let total = 0;
            try {
                for (;;) {
                    const part = await reader.read();
                    if (!part || part.done) break;
                    const value = part.value;
                    let bytes;
                    if (value instanceof Uint8Array) bytes = value;
                    else if (typeof value === 'string') bytes = new TextEncoder().encode(value);
                    else if (value && typeof value.byteLength === 'number') {
                        bytes = new Uint8Array(value.buffer || value, value.byteOffset || 0, value.byteLength);
                    } else if (value) bytes = new Uint8Array(value);
                    else continue;
                    total += bytes.byteLength;
                    if (total > maxBytes) {
                        try {
                            const cancelled = reader.cancel();
                            if (cancelled && typeof cancelled.catch === 'function') cancelled.catch(() => {});
                        } catch { /* body already closed */ }
                        throw new Error('whep SDP answer too large');
                    }
                    chunks.push(bytes);
                }
            } finally {
                try { if (typeof reader.releaseLock === 'function') reader.releaseLock(); } catch { /* closed */ }
            }
            const out = new Uint8Array(total);
            let offset = 0;
            for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
            return new TextDecoder().decode(out);
        }
        const text = typeof res.text === 'function' ? await res.text() : '';
        if (typeof text !== 'string') return '';
        if (text.length > maxBytes) throw new Error('whep SDP answer too large');
        if (text.length && new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('whep SDP answer too large');
        return text;
    }

    // Built-in WHEP (WebRTC HTTP Egress Protocol): a direct https offer is answered by one SDP POST to the resource,
    // with the video element attached to the received tracks; DELETE releases the resource when the offer stops.
    function whepTech() {
        return {
            canPlay: (o, env) => (o.delivery === undefined || o.delivery === 'direct') && /^https:\/\//.test(o.url) && !!(env && env.webrtc),
            play: (box, o, { signal }) => new Promise((resolve, reject) => {
                const doc = box && box.ownerDocument;
                const win = doc && doc.defaultView;
                const PC = win && (win.RTCPeerConnection || win.webkitRTCPeerConnection);
                const fetchImpl = win && win.fetch || (root && root.fetch);
                if (!doc || typeof PC !== 'function' || typeof fetchImpl !== 'function') {
                    reject(new Error('whep is unavailable in this page'));
                    return;
                }
                let v = null, pc = null, resourceUrl = null, started = false, failed = false, closed = false, mediaStream = null;
                const listeners = new Set();
                function deleteResource(url) {
                    if (!url) return;
                    let ac = null;
                    try { if (typeof AbortController === 'function') ac = new AbortController(); } catch { /* no abort support */ }
                    let request;
                    try {
                        request = Promise.resolve(fetchImpl(url, {
                            method: 'DELETE', credentials: 'omit',
                            ...(ac ? { signal: ac.signal } : {}),
                        }));
                    } catch { return; }
                    let timer = null;
                    const done = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
                    if (ac) {
                        timer = setTimeout(() => {
                            timer = null;
                            try { ac.abort(); } catch { /* already aborted */ }
                        }, WHEP_DELETE_TIMEOUT_MS);
                        if (timer && typeof timer.unref === 'function') timer.unref();
                    }
                    request.then((res) => { done(); cancelResponseBody(res); }, done);
                }
                function sameOriginLocation(res) {
                    if (!res || !res.ok) return null;
                    const location = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
                    if (!location) return null;
                    try {
                        const offerOrigin = new URL(o.url).origin;
                        const u = new URL(location, o.url);
                        if (u.protocol === 'https:' && u.origin === offerOrigin) return u.href;
                    } catch { /* without a same-origin https Location no resource is DELETEd */ }
                    return null;
                }
                function cleanup(removeResource = true) {
                    if (closed) return;
                    closed = true;
                    signal.removeEventListener('abort', cancel);
                    listeners.clear();
                    if (v) {
                        v.removeEventListener('loadeddata', ready);
                        v.removeEventListener('error', fail);
                        try { v.srcObject = null; } catch { /* */ }
                        v.removeAttribute('src');
                        try { v.load(); } catch { /* */ }
                        v.remove();
                    }
                    try { if (pc) pc.close(); } catch { /* */ }
                    const resource = resourceUrl;
                    resourceUrl = null;
                    if (removeResource && resource) deleteResource(resource);
                }
                function cancel() {
                    cleanup(true);
                    if (!started) reject(new Error('whep opening cancelled'));
                }
                function fail() {
                    if (closed) return;
                    failed = true;
                    const notify = [...listeners];
                    cleanup(true);
                    if (!started) reject(new Error('whep could not start'));
                    else for (const fn of notify) fn();
                }
                function ready() {
                    if (closed || started) return;
                    started = true;
                    resolve({
                        element: v, capabilities: { seek: false, volume: true, clock: 'media' }, stop: () => cleanup(true),
                        on(event, fn) {
                            if (event !== 'failed') return;
                            if (failed) fn();
                            else if (!closed) listeners.add(fn);
                            return () => listeners.delete(fn);
                        },
                    });
                }
                if (signal.aborted) { reject(new Error('whep opening cancelled')); return; }
                signal.addEventListener('abort', cancel, { once: true });
                (async () => {
                    try {
                        v = doc.createElement('video');
                        v.playsInline = true; v.autoplay = true; v.muted = true; v.controls = false;
                        v.addEventListener('loadeddata', ready, { once: true });
                        v.addEventListener('error', fail);
                        box.appendChild(v);
                        pc = new PC({ bundlePolicy: 'max-bundle' });
                        if (typeof pc.addTransceiver === 'function') {
                            pc.addTransceiver('video', { direction: 'recvonly' });
                            pc.addTransceiver('audio', { direction: 'recvonly' });
                        }
                        pc.ontrack = (ev) => {
                            if (closed || !v) return;
                            let stream = ev && ev.streams && ev.streams[0];
                            if (!stream && ev && ev.track && win && typeof win.MediaStream === 'function') {
                                if (!mediaStream) mediaStream = new win.MediaStream();
                                mediaStream.addTrack(ev.track);
                                stream = mediaStream;
                            }
                            if (stream) { try { v.srcObject = stream; } catch { /* */ } }
                        };
                        pc.onconnectionstatechange = () => {
                            const state = pc && pc.connectionState;
                            if (state === 'failed' || state === 'closed') fail();
                        };
                        const offer = await pc.createOffer();
                        if (closed) return;
                        await pc.setLocalDescription(offer);
                        if (closed) return;
                        await waitForIceGathering(pc, signal);
                        if (closed) return;
                        const local = pc.localDescription || offer;
                        const res = await fetchImpl(o.url, {
                            method: 'POST', credentials: 'omit', signal,
                            headers: { Accept: 'application/sdp', 'Content-Type': 'application/sdp' },
                            body: String(local && local.sdp || ''),
                        });
                        if (closed) {
                            // The POST can land after cancellation; Live may already have allocated a resource.
                            const lateLocation = sameOriginLocation(res);
                            if (lateLocation) deleteResource(lateLocation);
                            cancelResponseBody(res);
                            return;
                        }
                        if (!res || !res.ok) throw new Error(`whep answered ${res && res.status}`);
                        resourceUrl = sameOriginLocation(res);
                        const answer = await readBoundedSdp(res, WHEP_SDP_MAX_BYTES);
                        if (closed) return;
                        if (!answer || !/^v=0/.test(answer.trim())) throw new Error('whep returned no SDP answer');
                        await pc.setRemoteDescription({ type: 'answer', sdp: answer });
                    } catch (err) {
                        if (closed) return;
                        if (!started) { cleanup(true); reject(err || new Error('whep could not start')); }
                        else fail();
                    }
                })();
            }),
        };
    }
    register('whep', whepTech());

    return { register, techs, pick, play, deviceEnv, _reset: () => failedHere.clear() };
});
