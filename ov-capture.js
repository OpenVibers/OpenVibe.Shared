/*
 * ov-capture.js: OpenVibe's capture core, window.OVCapture. One way to open a camera, a microphone or a screen, take a
 * photo and record a clip, on every OpenVibe site: Live's go-live page, OpenVibe.Cam's recorder and <ov-camera>, and the
 * composer's camera button. Built from parts that can each be replaced, and served by each site from its own copy
 * (/shared/ov-capture.js), so a camera never waits on another site, a content policy or a cache.
 *
 * The owner, 2026-11-12: Live's capture must be "completely customize[able] … implemented in a highly over engineered
 * modular editable way", and then "OpenVibe.cam is actually fine … maybe we should be using that for live … Harmony".
 * Both hold: this file began as Live's own system (OpenVibe.Live #847) and is now the one Live and Cam share. From 11-09
 * to 11-12 nobody could go live because Live loaded Cam's kit from openvibe.cam and the browser refused it; a site's own
 * copy of this file cannot be refused that way.
 *
 * Using it:
 *   OVCapture.open({ mode, facing, lens, mic, resolution, sound }) → a MediaStream. mode: 'camera' (both), 'camera_only',
 *                                                            'mic_only'. Runs the strategies in order, each with its
 *                                                            own time limit; the first that opens wins.
 *     sound: 'room' (default for recordings/streams: echo, noise and gain processing off), 'voice' (calls/dictation:
 *            all three on), or { echoCancellation, noiseSuppression, autoGainControl } booleans; only optional
 *            browser wishes. A chosen setting can follow the person; camera-only never asks for sound.
 *   OVCapture.screen({ audio, frameRate })                  → a MediaStream of a screen, a window or a tab.
 *   OVCapture.photo(stream, { type, quality, mirror })      → a Blob: the camera's picture now.
 *   OVCapture.record(stream, { maxSeconds, mimeType })      → { stop() → Promise<Blob>, cancel(), seconds(), mimeType }.
 *   OVCapture.recordType(stream, mimeType?)                 → the format record() asks for this stream: a sound codec
 *                                                            only while it has a live audio track (Firefox records
 *                                                            nothing when asked for opus without sound). For a page's
 *                                                            own recorder, such as Cam's trim of a soundless clip.
 *   OVCapture.devices()                                     → the browser's cameras and microphones.
 *   OVCapture.meter(stream, onLevel)                        → stop(): the microphone's level, 0 to 1, each frame.
 *   OVCapture.light(source, onLight, { everyMs, holdMs })   → stop(): how much the camera sees (12-12: a phone streamed
 *                                                            five minutes of black, VOD 6908, and nobody was told).
 *                                                            source: a stream or a playing <video>; each everyMs
 *                                                            (1000) onLight({ luma 0–255, p90, state, since }) where
 *                                                            state is OVCapture.lightOf's (4.441.0: black, its brightest
 *                                                            twentieth under 12; dark, average under 20 and brightest
 *                                                            twentieth under 36; else ok), said
 *                                                            only once it has held holdMs (3000); 'light' events too.
 *                                                            Nothing is read while the page is hidden (4.426.0), from
 *                                                            an ended or muted track, or before the first frame; from
 *                                                            a stream it follows the current video track, which a
 *                                                            camera switch swaps (4.435.0).
 *   OVCapture.network()                                     → 'offline' | 'weak' | 'good' | '' (unknown).
 *   OVCapture.can()                                         → { camera, screen, record, secure }: what this browser
 *                                                            allows here, so a page can hide what it cannot do.
 *   OVCapture.stop(stream)
 *   OVCapture.guard(stream, { onReplace, video, everyMs, reopen })
 *                                                         → { stop(), check(), stream }: keeps a camera alive. A phone
 *                                                            takes a page's camera away while it is in another app (the
 *                                                            microphone stays): back in view, a camera whose track ended,
 *                                                            stays muted, or sends no frame to `video` (the page's own
 *                                                            preview) is opened again the way it was opened, and
 *                                                            onReplace(newStream, oldStream) puts it in place (the <video>,
 *                                                            a sender's replaceTrack). everyMs also checks while in view.
 *   OVCapture.explain(error, mode, { instead })             → { title, steps }: what happened and what to tap, for
 *                                                            this browser. `instead` adds a last step of the site's own
 *                                                            (Live: "go live with your screen instead").
 *   OVCapture.settings.load() / .save(partial)              → the person's choices: facing, lens, mic, resolution,
 *                                                            mirror, effects, sound (the 'store' part; this browser first).
 *   OVCapture.settings.sync({ load, save })                 → unsync(): the choices that are the same on every device
 *                                                            (the 'portable' part: facing, resolution, mirror,
 *                                                            effects, sound when chosen) follow the person through a remote store
 *                                                            that accepts those choices. Camera and microphone
 *                                                            ids stay on the device that has them.
 *
 * Changing it:
 *   OVCapture.use(name, impl)   replaces a part and returns the one it replaced, so a wrapper can call through:
 *                               const before = OVCapture.use('constraints', (o) => ({ ...before(o), video: … }));
 *   OVCapture.part(name)        the part now in use. Parts: constraints, getUserMedia, getDisplayMedia, enumerate,
 *                               meter, light, network, still, recorder, mimeTypes, store, portable, explain, timeoutMs.
 *   OVCapture.strategies        the ways to open a camera, in order: .list(), .add(strategy, { before, after }),
 *                               .remove(name), .replace(name, strategy), .reset(). A strategy is
 *                               { name, note?, timeoutMs?, open(options, capture) }.
 *   OVCapture.on(event, fn)     'opening' { strategy, options } · 'opened' { strategy, stream } ·
 *                               'reopened' { stream, was, why } · 'guard-gave-up' { error, why } ·
 *                               'failed' { strategy, error } · 'gave-up' { error } · 'settings' { settings } ·
 *                               'synced' { settings } · 'sync-failed' { error } · 'recording' { seconds } ·
 *                               'recorded' { blob, seconds }. Returns off().
 * Every name and every default is in this file. It fetches nothing; a page that wants the person's settings to follow
 * them passes its own remote store to settings.sync().
 */
(function (root) {
    'use strict';
    const VERSION = 6;   // 5 (12-22): recordType(); 6 (12-26): room/voice sound preferences
    if (!root || (root.OVCapture && Number(root.OVCapture.version) >= VERSION)) return;
    const nav = () => root.navigator || {};
    const doc = () => root.document || null;

    const soundFields = ['echoCancellation', 'noiseSuppression', 'autoGainControl'];
    const soundChoice = sound => sound === 'voice' ? 'voice'
        : sound && typeof sound === 'object' && !Array.isArray(sound)
            ? Object.fromEntries(soundFields.map(k => [k, sound[k] === true])) : 'room';
    const soundWishes = sound => {
        const choice = soundChoice(sound);
        return Object.fromEntries(soundFields.map(k => [k, { ideal: choice === 'voice' || (typeof choice === 'object' && choice[k]) }]));
    };
    // An unchosen default is effective only when opening; don't send an extra field to a legacy settings adapter.
    const chosenSound = o => { if (o.sound !== undefined) o.sound = soundChoice(o.sound); return o; };

    // ── Parts: each one plain, each one replaceable with use(). ─────────────────────────────────────────────────────
    const parts = {
        /** What to ask the browser for, from the options (facing, lens, mic, resolution, sound). */
        constraints(o = {}) {
            const height = Number(o.resolution) || 720;
            const video = o.video === false ? false : {
                facingMode: { ideal: o.facing || 'user' },
                ...(o.lens && o.lens !== 'main' && o.lens !== 'default' ? { deviceId: { ideal: o.lens } } : {}),
                width: { ideal: Math.round(height * 16 / 9) }, height: { ideal: height },
            };
            const audio = o.audio === false ? false : {
                ...(o.mic && o.mic !== 'default' ? { deviceId: { ideal: o.mic } } : {}),
                ...soundWishes(o.sound),
            };
            return { video, audio };
        },
        getUserMedia: (constraints) => nav().mediaDevices.getUserMedia(constraints),
        getDisplayMedia: (constraints) => nav().mediaDevices.getDisplayMedia(constraints),
        enumerate: () => nav().mediaDevices.enumerateDevices(),
        /** The picture's mean brightness (0–255) from a 32 × 18 copy of the frame; null while there is no frame. */
        luma(video, canvas) {
            const st = parts.lumaStats(video, canvas);
            return st ? st.mean : null;
        },
        /** The same copy as { mean, p90, p95 } (0–255): its average and how bright its brightest tenth and twentieth are. */
        lumaStats(video, canvas) {
            if (!video || !video.videoWidth || !canvas) return null;
            // 4.435.0: a video that has its size but no frame yet (readyState under HAVE_CURRENT_DATA) draws nothing,
            // and nothing reads as black.
            if (typeof video.readyState === 'number' && video.readyState < 2) return null;
            const g = canvas.getContext('2d', { willReadFrequently: true });
            if (!g) return null;
            try { g.drawImage(video, 0, 0, canvas.width, canvas.height); } catch { return null; }
            let px; try { px = g.getImageData(0, 0, canvas.width, canvas.height).data; } catch { return null; }
            const v = [];
            for (let i = 0; i < px.length; i += 4) v.push(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
            if (!v.length) return null;
            const mean = v.reduce((a, b) => a + b, 0) / v.length;
            v.sort((a, b) => a - b);
            const at = (q) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
            return { mean, p90: at(0.9), p95: at(0.95) };
        },
        /**
         * Black, dark or ok (4.441.0; the owner on Live's Go Live: "dark detector is too sensitive and imprecise": a dim room
         * with his face and a lit wall plainly visible averaged under 28 and was called very dark). What is lit decides,
         * not the average alone: black when the brightest twentieth is still under 12 (a covered lens), dark when the
         * average is under 20 and the brightest twentieth under 36 (nothing lit, not even a face). A plain number is an
         * average only.
         */
        lightOf(v) {
            const st = typeof v === 'number' ? { mean: v, p90: null, p95: null } : (v || {});
            if (!Number.isFinite(st.mean)) return 'ok';
            if (st.p95 != null ? st.p95 < 12 : st.mean < 6) return 'black';
            if (st.mean < 20 && (st.p95 == null || st.p95 < 36)) return 'dark';
            return 'ok';
        },
        light(source, onLight, o = {}) {
            const d = doc();
            if (!d || !source || typeof d.createElement !== 'function') return () => {};
            const everyMs = Math.max(250, Number(o.everyMs) || 1000), holdMs = Math.max(0, o.holdMs == null ? 3000 : Number(o.holdMs) || 0);
            const fromStream = typeof source.getVideoTracks === 'function';
            let video = fromStream ? null : source;
            let own = null, track = null;
            // 4.435.0 (12-14, Live: "the stream's black when it isn't" after a camera flip): a camera switch swaps the
            // track inside the same stream and stops the old one, so a copy bound once kept reading a stopped track, and
            // a frame it never drew read as black. Each reading looks at the stream's current track and follows it.
            const bind = (t) => {
                track = t;
                if (!own) { own = d.createElement('video'); own.muted = true; own.playsInline = true; }
                own.srcObject = new root.MediaStream([t]);
                try { const pl = own.play(); if (pl && pl.catch) pl.catch(() => {}); } catch { /* it plays once it can */ }
                video = own;
            };
            if (fromStream) {
                const first = source.getVideoTracks()[0];
                if (!first) return () => {};
                bind(first);
            }
            const canvas = d.createElement('canvas'); canvas.width = 32; canvas.height = 18;
            let said = '', seen = '', seenAt = 0;
            const tick = () => {
                // 4.426.0: a hidden page may stop painting the frames this reads (a studio tab behind another one), and a
                // frame it never drew reads as black: no reading while hidden, and the hold starts again on return
                // (12-13, Live: viewers were told "only black" over the owner's picture).
                if (d.hidden) { seen = ''; return; }
                // 4.435.0: the track it reads now; a new one starts the hold again, and an ended or muted one sends no
                // frames to judge.
                let cur = track;
                if (fromStream) {
                    cur = source.getVideoTracks()[0] || null;
                    if (cur && cur !== track) { bind(cur); seen = ''; return; }
                } else {
                    const so = video.srcObject;
                    cur = so && typeof so.getVideoTracks === 'function' ? so.getVideoTracks()[0] || null : null;
                }
                if (fromStream && !cur) { seen = ''; return; }
                if (cur && (cur.readyState !== 'live' || cur.muted)) { seen = ''; return; }
                const st = parts.lumaStats(video, canvas);
                if (st == null) return;
                const luma = st.mean;
                const state = parts.lightOf(st);
                const now = Date.now();
                if (state !== seen) { seen = state; seenAt = now; }
                if (state !== said && now - seenAt >= holdMs) { said = state; }
                if (said) { const detail = { luma: Math.round(luma * 10) / 10, p90: Math.round(st.p90), state: said, since: seenAt }; onLight(detail); emit('light', detail); }
            };
            const timer = root.setInterval(tick, everyMs);
            tick();
            return () => { root.clearInterval(timer); if (own) { try { own.srcObject = null; } catch { /* */ } } };
        },
        meter(stream, onLevel) {
            const AC = root.AudioContext || root.webkitAudioContext;
            if (!AC || !stream || !stream.getAudioTracks().length) return () => {};
            const ctx = new AC(), analyser = ctx.createAnalyser(), data = new Uint8Array(512);
            let frame = 0, closed = false;
            analyser.fftSize = 512;
            ctx.createMediaStreamSource(stream).connect(analyser);
            if (ctx.state === 'suspended') {
                ctx.resume().catch(() => {});
                const d = doc();
                if (d) d.addEventListener('pointerdown', () => { ctx.resume().catch(() => {}); }, { once: true, capture: true });
            }
            const tick = () => {
                if (closed) return;
                analyser.getByteTimeDomainData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
                onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
                frame = root.requestAnimationFrame(tick);
            };
            frame = root.requestAnimationFrame(tick);
            return () => { closed = true; root.cancelAnimationFrame(frame); ctx.close().catch(() => {}); };
        },
        network() {
            const n = nav();
            if (n.onLine === false) return 'offline';
            const c = n.connection || n.mozConnection || n.webkitConnection;
            if (!c || !(c.effectiveType || c.downlink)) return '';
            return /(^|-)(2g|3g)$/.test(c.effectiveType || '') || (c.downlink && c.downlink < 2.5) ? 'weak' : 'good';
        },
        /** The camera's picture now, as a Blob: the video track drawn once into a canvas. */
        async still(stream, o = {}) {
            const d = doc();
            const track = stream && stream.getVideoTracks()[0];
            if (!d || !track) throw Object.assign(new Error('No camera picture to take'), { name: 'NotFoundError' });
            const video = d.createElement('video');
            video.muted = true; video.playsInline = true; video.srcObject = new root.MediaStream([track]);
            await video.play().catch(() => {});
            if (!video.videoWidth) await new Promise((r) => { video.addEventListener('loadeddata', r, { once: true }); root.setTimeout(r, 1500); });
            const w = video.videoWidth || 1280, h = video.videoHeight || 720;
            const canvas = d.createElement('canvas');
            canvas.width = w; canvas.height = h;
            const g = canvas.getContext('2d');
            if (o.mirror) { g.translate(w, 0); g.scale(-1, 1); }
            g.drawImage(video, 0, 0, w, h);
            video.srcObject = null;
            return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made'))), o.type || 'image/jpeg', o.quality || 0.92));
        },
        /** A MediaRecorder for the stream. */
        recorder: (stream, options) => new root.MediaRecorder(stream, options),
        pump: (stream) => framePump(stream),
        /** The recording formats to try, best first; the first this browser supports is used. */
        mimeTypes: {
            video: ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
            audio: ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'],
        },
        /** Where the person's choices live on this device. Device ids are this browser's own, so this store is local. */
        store: {
            key: 'ov_capture_settings',
            load() { try { return JSON.parse(root.localStorage.getItem(this.key) || 'null') || {}; } catch { return {}; } },
            save(settings) { try { root.localStorage.setItem(this.key, JSON.stringify(settings)); } catch { /* private mode */ } },
        },
        /** The choices that mean the same on any device, so they may follow the person (settings.sync). */
        portable: ['facing', 'resolution', 'mirror', 'effects', 'sound'],
        explain: null,   // set below (explainFailure): the plain words for a failure, by browser
        timeoutMs: 10000,
    };

    // ── Events ──────────────────────────────────────────────────────────────────────────────────────────────────
    const listeners = new Map();
    function on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(fn);
        return () => listeners.get(event).delete(fn);
    }
    function emit(event, detail) {
        (listeners.get(event) || []).forEach((fn) => { try { fn(detail); } catch (e) { console.warn('[capture] listener', event, e); } });
    }

    // ── Strategies: the ways to open a camera, tried in order. ──────────────────────────────────────────────────────
    const wants = (o) => ({ video: o.mode !== 'mic_only' && o.video !== false, audio: o.mode !== 'camera_only' && o.audio !== false });
    const merge = (...streams) => {
        const out = new root.MediaStream();
        streams.filter(Boolean).forEach((s) => s.getTracks().forEach((t) => out.addTrack(t)));
        return out;
    };
    const defaults = [
        {
            name: 'preferred',
            note: 'Camera and microphone together, as chosen (facing, lens, microphone, resolution, sound).',
            open: (o, c) => c.part('getUserMedia')(c.part('constraints')({ ...o, ...wants(o) })),
        },
        {
            name: 'separately',
            note: 'The camera, then the microphone, each on its own (some Android phones refuse both at once).',
            async open(o, c) {
                const w = wants(o), gum = c.part('getUserMedia'), cons = c.part('constraints');
                let video = null, audio = null, last = null;
                if (w.video) { try { video = await gum({ video: cons(o).video, audio: false }); } catch (e) { last = e; } }
                if (w.audio) { try { audio = await gum({ video: false, audio: cons(o).audio }); } catch (e) { last = e; } }
                if (!video && !audio) throw last || new root.DOMException('No camera or microphone', 'NotFoundError');
                return merge(video, audio);
            },
        },
        {
            name: 'basic',
            note: 'Any camera and microphone; keep only the optional room or voice wishes.',
            open(o, c) {
                const w = wants(o);
                return c.part('getUserMedia')({ ...w, audio: w.audio && soundWishes(o.sound) });
            },
        },
    ];
    let order = defaults.slice();
    const strategies = {
        list: () => order.map((s) => ({ name: s.name, note: s.note || '' })),
        add(strategy, at = {}) {
            if (!strategy || !strategy.name || typeof strategy.open !== 'function') throw new TypeError('a strategy is { name, open(options, capture) }');
            order = order.filter((s) => s.name !== strategy.name);
            const i = at.before ? order.findIndex((s) => s.name === at.before) : at.after ? order.findIndex((s) => s.name === at.after) + 1 : -1;
            if (i < 0 || i > order.length) order.push(strategy); else order.splice(i, 0, strategy);
        },
        remove(name) { order = order.filter((s) => s.name !== name); },
        replace(name, strategy) { order = order.map((s) => (s.name === name ? { ...strategy, name } : s)); },
        reset() { order = defaults.slice(); },
    };

    // A refusal says the most about what to do, so it wins over "not found" when several strategies failed differently.
    const WEIGHT = { NotAllowedError: 6, PermissionDeniedError: 6, SecurityError: 5, NotReadableError: 4, TrackStartError: 4, AbortError: 3, OverconstrainedError: 2, NotFoundError: 1, DevicesNotFoundError: 1, TimeoutError: 1 };
    const heavier = (a, b) => (!a ? b : (WEIGHT[b && b.name] || 0) > (WEIGHT[a.name] || 0) ? b : a);
    const refused = (e) => !!e && (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError' || e.name === 'SecurityError');
    function within(promise, ms, name) {
        let timer;
        return Promise.race([promise, new Promise((_, reject) => { timer = root.setTimeout(() => reject(new root.DOMException(`${name} took longer than ${ms} ms`, 'TimeoutError')), ms); })])
            .finally(() => root.clearTimeout(timer));
    }
    const noApi = (what) => Object.assign(new Error(`This browser has no ${what} here`), { name: 'NoApi' });

    const openedWith = new WeakMap();   // stream → the options it was opened with (guard reopens it the same way)
    async function open(options = {}) {
        const md = nav().mediaDevices;
        if (!md || !md.getUserMedia) throw noApi('camera');
        const o = { ...capture.settings.load(), ...options };
        o.sound = soundChoice(o.sound);
        let worst = null;
        for (const s of order) {
            emit('opening', { strategy: s.name, options: o });
            try {
                const stream = await within(Promise.resolve(s.open(o, capture)), Number(s.timeoutMs || parts.timeoutMs), s.name);
                const w = wants(o);
                // A strategy that opened less than was asked for has not opened it: say so and stop the tracks.
                if ((w.video && !stream.getVideoTracks().length) || (w.audio && !stream.getAudioTracks().length)) {
                    stream.getTracks().forEach((t) => t.stop());
                    throw new root.DOMException('The requested device was not available', 'NotFoundError');
                }
                emit('opened', { strategy: s.name, stream });
                try { openedWith.set(stream, o); } catch { /* not an object */ }
                return stream;
            } catch (error) {
                worst = heavier(worst, error);
                emit('failed', { strategy: s.name, error });
                // A refusal is the person's answer: asking again in another way would only ask again.
                if (refused(error)) break;
            }
        }
        emit('gave-up', { error: worst });
        throw worst || new Error('The camera did not open');
    }

    async function screen(options = {}) {
        const md = nav().mediaDevices;
        if (!md || !md.getDisplayMedia) throw noApi('screen sharing');
        const constraints = { video: { frameRate: { ideal: Number(options.frameRate) || 30 } }, audio: options.audio !== false };
        emit('opening', { strategy: 'screen', options });
        try {
            const stream = await parts.getDisplayMedia(constraints);
            emit('opened', { strategy: 'screen', stream });
            return stream;
        } catch (error) {
            emit('failed', { strategy: 'screen', error });
            emit('gave-up', { error });
            throw error;
        }
    }

    // ── Recording ─────────────────────────────────────────────────────────────────────────────────────────────
    /**
     * A video format without its sound codec, for a stream with no sound ("video/webm;codecs=vp8,opus" becomes
     * "video/webm;codecs=vp8"). Firefox shares a screen or a window with no sound track, and its recorder, asked for
     * vp8 with opus, writes nothing and never sends 'stop' (12-21, Firefox 162 sharing a screen: 0 bytes with
     * "vp8,opus", a playable clip with "vp8"): the "No video was recorded" QA kept seeing on openvibe.video/record.
     */
    function soundless(type) {
        const m = /^([^;]+);\s*codecs="?([^"]*)"?\s*$/i.exec(type);
        if (!m) return type;
        const kept = m[2].split(',').map((c) => c.trim()).filter((c) => c && !/^(opus|vorbis|mp4a|aac|flac|pcm)/i.test(c));
        return kept.length ? `${m[1]};codecs=${kept.join(',')}` : m[1];
    }
    /**
     * Whether a stream still carries sound: an audio track that has not ended. A microphone unplugged, taken by another
     * app or stopped mid-recording leaves an ended track behind, and an ended track sends no sound either (the review
     * of #999: an ended mic still asked for opus, the soundless case above).
     */
    function liveSound(stream) {
        try { return stream.getAudioTracks().some((t) => t && t.readyState !== 'ended'); } catch { return false; }
    }
    /** The format record() asks for this stream: its sound codec only while it has live sound (12-22). */
    function recordType(stream, wanted) {
        const kind = stream.getVideoTracks().length ? 'video' : 'audio';
        return pickMime(kind, wanted, liveSound(stream));
    }
    function pickMime(kind, wanted, sound = true) {
        const MR = root.MediaRecorder;
        const list = (wanted ? [wanted] : (parts.mimeTypes[kind] || [])).map((t) => (kind === 'video' && !sound ? soundless(t) : t));
        if (!MR || typeof MR.isTypeSupported !== 'function') return '';
        return list.find((t) => { try { return MR.isTypeSupported(t); } catch { return false; } }) || '';
    }
    /**
     * Firefox records nothing from a still shared tab or window (12-11, Codex on openvibe.video/record: 0:49 and 0:22 of a
     * quiet tab came back "No video was recorded"): its display track sends a frame only when something on it changes,
     * and its recorder writes no data without frames. A shared screen there is drawn onto a canvas at a steady rate and
     * the canvas is recorded (with the stream's sound); anywhere else, or for a camera, the stream itself. Replaceable as
     * the part 'pump' ({ stream, stop } or null).
     */
    function framePump(stream) {
        const doc = root.document;
        const v = stream.getVideoTracks()[0];
        if (!v || !doc || typeof doc.createElement !== 'function' || !/Firefox/.test(nav().userAgent || '')) return null;
        const set = typeof v.getSettings === 'function' ? v.getSettings() || {} : {};
        if (!set.displaySurface && !/screen|window|monitor|tab/i.test(String(v.label || ''))) return null;
        const canvas = doc.createElement('canvas');
        if (!canvas || typeof canvas.captureStream !== 'function') return null;
        const video = doc.createElement('video');
        video.muted = true; video.playsInline = true; video.srcObject = new root.MediaStream([v]);
        try { const pl = video.play(); if (pl && pl.catch) pl.catch(() => {}); } catch { /* it plays once it can */ }
        canvas.width = Number(set.width) || 1280; canvas.height = Number(set.height) || 720;
        const g = canvas.getContext('2d');
        const out = canvas.captureStream(30);
        const draw = () => {
            if (video.videoWidth && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
            if (video.videoWidth) g.drawImage(video, 0, 0, canvas.width, canvas.height);
            else { g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height); }
        };
        draw();
        const tick = root.setInterval(draw, 1000 / 30);
        stream.getAudioTracks().forEach((t) => out.addTrack(t));
        return {
            stream: out,
            stop() { root.clearInterval(tick); out.getVideoTracks().forEach((t) => { try { t.stop(); } catch { /* */ } }); try { video.srcObject = null; } catch { /* */ } },
        };
    }

    function record(stream, o = {}) {
        if (!root.MediaRecorder) throw noApi('recorder');
        const kind = stream.getVideoTracks().length ? 'video' : 'audio';
        const pump = kind === 'video' ? parts.pump(stream) : null;
        const source = pump ? pump.stream : stream;
        const mimeType = pickMime(kind, o.mimeType, liveSound(source));
        const rec = parts.recorder(source, mimeType ? { mimeType } : undefined);
        const chunks = [];
        const max = Math.max(1, Number(o.maxSeconds) || 60);
        const started = Date.now();
        let ticker = 0, limit = 0, guard = 0, done = null, cancelled = false, settled = false, stoppedAt = 0, settleNow = () => {};
        const seconds = () => Math.min(max, Math.round(((stoppedAt || Date.now()) - started) / 100) / 10);
        const finished = new Promise((resolve, reject) => {
            const settle = () => {
                if (settled) return;
                settled = true;
                root.clearInterval(ticker); root.clearTimeout(limit); root.clearTimeout(guard);
                if (pump) pump.stop();
                if (cancelled) { resolve(null); return; }
                const blob = new root.Blob(chunks, { type: (mimeType || rec.mimeType || `${kind}/webm`).split(';')[0] });
                emit('recorded', { blob, seconds: seconds() });
                resolve(blob);
            };
            rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
            rec.onerror = (e) => { if (settled) return; settled = true; root.clearInterval(ticker); root.clearTimeout(limit); root.clearTimeout(guard); if (pump) pump.stop(); reject((e && e.error) || new Error('The recording failed')); };
            rec.onstop = settle;
            // Firefox may never send 'stop' when the source sent no new frame for a while (a still tab or window shared:
            // 12-11, Stop froze at 0:20 on openvibe.video/record). Four seconds after a stop, what was recorded is the clip.
            settleNow = settle;
        });
        const askStop = () => {
            if (stoppedAt) return;
            stoppedAt = Date.now();
            if (rec.state !== 'inactive') {
                try { rec.requestData(); } catch (e) { /* not recording */ }
                try { rec.stop(); } catch (e) { /* already stopping */ }
            }
            if (!settled) guard = root.setTimeout(() => settleNow(), 4000);
        };
        rec.start(1000);
        ticker = root.setInterval(() => emit('recording', { seconds: seconds() }), 500);
        limit = root.setTimeout(askStop, max * 1000);
        return {
            mimeType: mimeType || rec.mimeType || '',
            seconds,
            stop() { if (!done) { done = finished; askStop(); } return done; },
            cancel() { cancelled = true; askStop(); },
        };
    }

    // ── Plain words for a failure, by browser. ───────────────────────────────────────────────────────────────
    function explainFailure(err, mode, extra = {}) {
        const n = nav(), ua = n.userAgent || '';
        const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && n.maxTouchPoints > 1);
        const mac = /Macintosh/.test(ua) && !ios;
        const android = /Android/.test(ua);
        const firefox = /Firefox|FxiOS/.test(ua);
        const safari = /Safari/.test(ua) && !/Chrome|CriOS|Chromium|Edg|FxiOS/.test(ua);
        const inApp = /FBAN|FBAV|Instagram|Line\/|Twitter|Discord|TikTok|musical_ly|Snapchat|GSA\//.test(ua) || /; wv\)/.test(ua);
        const what = mode === 'mic_only' ? 'microphone' : mode === 'camera_only' ? 'camera' : mode === 'screen' ? 'screen' : 'camera and microphone';
        const both = mode === 'camera_only' ? '' : ' and Microphone';
        const name = err && err.name;
        const instead = extra && extra.instead ? [extra.instead] : [];
        if (name === 'NoApi' || (inApp && name !== 'NotReadableError')) {
            return { title: `This browser can't use your ${mode === 'screen' ? 'screen' : 'camera'} here`, steps: inApp
                ? ['You opened this inside another app (like Discord, Instagram or TikTok). Those can\'t share a camera.', `Tap the ⋮ or ⋯ menu and choose "Open in ${ios ? 'Safari' : 'Chrome'}" (or "Open in browser").`, 'Sign in there if asked, then try again.']
                : mode === 'screen' && (ios || android) ? ['Phones can\'t share their screen from a browser. Use a computer, or your camera instead.', ...instead]
                    : ['Open this page in Chrome, Safari, Edge or Firefox, then try again.', ...instead] };
        }
        if (mode === 'screen' && refused(err)) {
            return { title: 'Screen sharing was stopped', steps: mac
                ? ['Try again and pick a screen, a window or a tab.', 'Nothing to pick? Open System Settings, then Privacy & Security, then Screen Recording, turn on your browser, then reopen it.']
                : ['Try again and pick a screen, a window or a tab, then press Share.'] };
        }
        if (refused(err)) {
            const steps = ios && safari ? ['Tap "aA" (or the page icon) at the left of the address bar.', 'Tap Website Settings.', `Set Camera${both} to Allow.`]
                : ios ? ['Open the iPhone Settings app, find this browser, and turn on Camera and Microphone.', 'Come back here.']
                : android && !firefox ? ['Tap the icon at the left of the address bar (a lock or two sliders).', 'Tap Permissions (or Site settings).', `Set Camera${both} to Allow.`]
                : firefox ? ['Click the camera icon with a line through it, at the left of the address bar.', 'Remove "Blocked temporarily" (the ×).']
                : safari ? ['Open Safari\'s menu, then Settings for this website.', `Set Camera${both} to Allow.`]
                : ['Click the camera icon at the right end of the address bar (or the lock at the left).', `Choose "Always allow" for the ${what}, then Done.`];
            return { title: `Your browser said no to the ${what}`, steps: [...steps, 'Then press Try again.'] };
        }
        if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
            return { title: 'Another app is using your camera', steps: ['Close apps that use the camera, like Zoom, FaceTime, WhatsApp, Instagram or the Camera app (and other tabs with a call).', 'Then press Try again.'] };
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            return { title: `No ${what} found`, steps: [mode === 'mic_only' ? 'Plug in a microphone or headset, then press Try again.' : 'Plug in a camera (or open its privacy cover), then press Try again.', ...instead] };
        }
        if (name === 'OverconstrainedError') {
            return { title: 'That camera can\'t start with these settings', steps: ['Press Try again: it starts with simpler settings.', 'Still stuck? Pick another camera in the camera settings.'] };
        }
        if (name === 'TimeoutError') {
            return { title: 'Your browser didn\'t answer', steps: ['Look for the browser\'s question at the top of the screen and tap Allow.', 'Nothing there? Press Try again.'] };
        }
        return { title: `The ${mode === 'screen' ? 'screen sharing' : 'camera'} didn't start`, steps: ['Press Try again.', 'Still stuck? Reload this page, or try Chrome or Safari.'] };
    }
    parts.explain = explainFailure;

    // ── Settings: this device first; the portable ones may follow the person. ──────────────────────────────────────
    const DEFAULTS = { facing: 'user', lens: 'main', mic: 'default', resolution: '720', mirror: true, effects: 'none' };
    const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && o[k] !== undefined).map((k) => [k, o[k]]));
    let remote = null;
    const settings = {
        load: () => chosenSound({ ...DEFAULTS, ...parts.store.load() }),
        save(partial) {
            const next = chosenSound({ ...settings.load(), ...(partial || {}) });
            parts.store.save(next);
            emit('settings', { settings: next });
            const r = remote;
            const portable = pick(partial || {}, parts.portable);
            if (r && Object.keys(portable).length) {
                Promise.resolve().then(() => r.save(pick(next, parts.portable))).catch((error) => emit('sync-failed', { error }));
            }
            return next;
        },
        /** Follow the person: take the remote store's portable choices now, and send each later change to it. */
        sync(store) {
            if (!store || typeof store.load !== 'function' || typeof store.save !== 'function') throw new TypeError('settings.sync takes { load(), save(settings) }');
            remote = store;
            const mine = store;
            Promise.resolve().then(() => store.load()).then((theirs) => {
                if (remote !== mine || !theirs || typeof theirs !== 'object') return;
                const next = chosenSound({ ...settings.load(), ...pick(theirs, parts.portable) });
                parts.store.save(next);
                emit('settings', { settings: next });
                emit('synced', { settings: next });
            }).catch((error) => emit('sync-failed', { error }));
            return () => { if (remote === mine) remote = null; };
        },
    };

    // ── Keeping a camera alive ──────────────────────────────────────────────
    /**
     * 12-11 (the owner live from a phone: "freezes on first frame anytime I try and go live", "the camera just freezes
     * randomly … it needs to be a modular, multi-purpose shared system … for all this camera-related shit"). Android
     * stops a page's camera while it is in another app and keeps the microphone; back in the page the track has ended,
     * stays muted, or simply sends no more frames, and every camera surface (going live, its preview, Cam's recorder,
     * a still) showed a frozen picture. One keep-alive for all of them.
     */
    function guard(stream, o = {}) {
        let current = stream;
        let busy = null;
        let failures = 0;
        let stopped = false;
        let muteTimer = null;
        let every = null;
        const offs = [];
        const d = doc();
        const videoTrack = () => (current && current.getVideoTracks ? current.getVideoTracks()[0] : null);

        // A frame within ms on the page's preview: true, false, or null when it cannot tell (no preview, hidden).
        const framesFlowing = (ms) => {
            const v = typeof o.video === 'function' ? o.video() : o.video;
            if (!v || typeof v.requestVideoFrameCallback !== 'function' || !v.srcObject || (d && d.visibilityState === 'hidden')) return Promise.resolve(null);
            if (v.paused && typeof v.play === 'function') { try { v.play().catch(() => {}); } catch { /* */ } }
            return new Promise((resolve) => {
                let done = false;
                const finish = (x) => { if (!done) { done = true; resolve(x); } };
                try { v.requestVideoFrameCallback(() => finish(true)); } catch { finish(null); }
                root.setTimeout(() => finish(false), ms);
            });
        };

        async function reopen(why) {
            const was = current;
            const opts = { ...(openedWith.get(was) || {}), ...(o.options || {}) };
            // The microphone usually survives (a phone keeps it in another app) and a page may be mixing it: then only
            // the camera is opened again, and the new stream holds the camera alone.
            const micLive = (() => { try { return was.getAudioTracks().some((t) => t.readyState === 'live'); } catch { return false; } })();
            if (micLive && opts.mode !== 'mic_only') opts.mode = 'camera_only';
            const fresh = o.reopen ? await o.reopen(opts, was) : await open(opts);
            if (stopped) { capture.stop(fresh); return; }
            current = fresh;
            watchTrack();
            try { if (o.onReplace) await o.onReplace(fresh, was); } finally {
                // The old camera's video goes; its microphone stays when the page kept it (a live mix may still use it).
                try { was.getVideoTracks().forEach((t) => t.stop()); } catch { /* */ }
            }
            emit('reopened', { stream: fresh, was, why });
        }

        async function check(why = 'check') {
            if (stopped || busy) return busy;
            if (d && d.visibilityState === 'hidden') return null;
            busy = (async () => {
                const t = videoTrack();
                if (!t || t.enabled === false) return;          // no camera, or one turned off on purpose
                let stale = t.readyState === 'ended' ? 'ended' : null;
                if (!stale && t.muted) stale = 'muted';
                if (!stale && (await framesFlowing(Number(o.checkMs) || 1500)) === false) stale = 'no frames';
                if (!stale) { failures = 0; return; }
                try { await reopen(`${why}: ${stale}`); failures = 0; } catch (error) {
                    failures++;
                    if (failures >= 3) { emit('guard-gave-up', { error, why }); stop(); }
                }
            })().finally(() => { busy = null; });
            return busy;
        }

        function watchTrack() {
            const t = videoTrack();
            if (!t || typeof t.addEventListener !== 'function') return;
            const onEnded = () => { check('ended'); };
            const onMute = () => {
                root.clearTimeout(muteTimer);
                // A mute that lasts, in view: the camera was taken. A short one (a dropped frame or two) is not.
                muteTimer = root.setTimeout(() => { if (t.muted) check('muted'); }, 1500);
            };
            const onUnmute = () => root.clearTimeout(muteTimer);
            t.addEventListener('ended', onEnded);
            t.addEventListener('mute', onMute);
            t.addEventListener('unmute', onUnmute);
            offs.push(() => { t.removeEventListener('ended', onEnded); t.removeEventListener('mute', onMute); t.removeEventListener('unmute', onUnmute); });
        }

        const onVisible = () => {
            if (!d || d.visibilityState !== 'visible') return;
            // A moment for the browser to hand the camera back before judging it.
            root.setTimeout(() => { check('back in view'); }, 400);
        };
        if (d && typeof d.addEventListener === 'function') {
            d.addEventListener('visibilitychange', onVisible);
            offs.push(() => d.removeEventListener('visibilitychange', onVisible));
        }
        watchTrack();
        if (Number(o.everyMs) > 0) every = root.setInterval(() => { check('watch'); }, Math.max(2000, Number(o.everyMs)));

        function stop() {
            stopped = true;
            root.clearTimeout(muteTimer);
            if (every) root.clearInterval(every);
            while (offs.length) { try { offs.pop()(); } catch { /* */ } }
        }
        return { stop, check, get stream() { return current; } };
    }

    // ── The API ─────────────────────────────────────────────────────────────────────────────────────────────────
    const capture = {
        version: VERSION,
        part(name) {
            if (!(name in parts)) throw new RangeError(`no capture part "${name}"; the parts are ${Object.keys(parts).join(', ')}`);
            return parts[name];
        },
        use(name, impl) {
            const before = capture.part(name);
            parts[name] = impl;
            return before;
        },
        parts: () => Object.keys(parts),
        strategies,
        on,
        open,
        screen,
        photo: (stream, o = {}) => parts.still(stream, { mirror: false, ...o }),
        record,
        recordType,
        devices: () => parts.enumerate(),
        meter: (stream, onLevel) => parts.meter(stream, onLevel),
        light: (source, onLight, o) => parts.light(source, onLight, o),
        lightOf: (v) => parts.lightOf(v),
        network: () => parts.network(),
        can() {
            const md = nav().mediaDevices || {};
            return { camera: typeof md.getUserMedia === 'function', screen: typeof md.getDisplayMedia === 'function', record: typeof root.MediaRecorder === 'function', secure: root.isSecureContext !== false };
        },
        stop: (stream) => { try { stream && stream.getTracks().forEach((t) => t.stop()); } catch { /* already stopped */ } },
        guard,
        explain: (error, mode, extra) => parts.explain(error, mode, extra),
        settings,
    };
    root.OVCapture = capture;
    if (typeof module === 'object' && module && module.exports) module.exports = capture;
})(typeof window !== 'undefined' ? window : globalThis);
