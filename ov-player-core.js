/* openvibe-shared/ov-player-core — one player for every site, built from the parts Shared has (plan-one-player §4).
 *
 *   const p = OVPlayer.create(box, { preset: 'recording', controls: { float: true, captions: false }, data: { framesUrl } });
 *   await p.ready;  p.parts;  p.part('timeline');  p.destroy();
 *
 * `box` holds the <video> (or is it). A preset is data: which parts, with which options (OVPlayer.PRESETS):
 *   recording  prefs, player, captions, timeline (vod; hover pictures from data.framesUrl, chapters from data.chapters)
 *   clip       prefs, player, captions, timeline (vod, no chapters)
 *   live       prefs (liveEdge: 1x at the live edge, the kept speed on a rewind), player, timeline (live; only with
 *              data.timeline, the host's ranges and live edge; seek/playhead/mount hand the bar to a host's own picture)
 *   audio      prefs, player, captions
 * `controls` turns a part on (true or its options) or off (false); a name no part has is warned about and left out.
 * Parts: prefs (player-prefs.js: speed, volume and mute follow the person), player (player.js: the bar, keys, touch,
 * PiP, fullscreen), captions (ov-captions.js; only with data.tracks, live cues or a captions track on the media),
 * timeline (ov-timeline.js: the seek bar in place of the player's own, standing from data.durationMs before the media
 * knows its length; ov-seek-preview.js only with data.framesUrl), float (ov-float.js; off unless asked).
 * OVPlayer.use(name, part) adds one; OVPlayer.files(preset, { controls, data }) names the files a create would load.
 * Like player.js it drives only the media element: the host still owns the source, its tech and its data.
 * Only the files a page needs are loaded, beside this file, when create() runs; no page loads this file first.
 * destroy() takes every part away, the listeners they added included, and gives the <video> back as it was.
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined' || root.OVPlayer) return;
    const PARTS_REV = { 'player.js': 'c5efec87294d', 'player.css': '0231bfa67b8a', 'player-prefs.js': '19300ce12109', 'ov-captions.js': 'a90bd29ea25d', 'ov-timeline.js': '8cf34459449f', 'ov-seek-preview.js': '79f58e783366', 'ov-float.js': 'd485c749e443' };
    const at = /^(https?:\/\/[^?#]*\/)/.exec((document.currentScript && document.currentScript.src) || '');
    const BASE = at ? at[1] : '/shared/';
    const warn = (m) => { try { root.console.warn(`OVPlayer: ${m}`); } catch { /* no console */ } };
    const loads = new Map();
    const GLOBALS = { 'player.js': 'OpenVibePlayer', 'player-prefs.js': 'OVPlayerPrefs', 'ov-captions.js': 'OVCaptions', 'ov-timeline.js': 'OpenVibeTimeline', 'ov-seek-preview.js': 'OVSeekPreview', 'ov-float.js': 'OVFloat' };

    /** One file beside this one, once per page; a script whose name the page already has, or a sheet it links, is not asked again. */
    function need(file) {
        const css = file.endsWith('.css');
        const has = (GLOBALS[file] && root[GLOBALS[file]]) || css && [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => { try { return new URL(l.href).pathname.endsWith('/' + file); } catch { return false; } });
        if (has) return Promise.resolve();
        if (!loads.has(file)) {
            loads.set(file, new Promise((ok, no) => {
                const n = document.createElement(css ? 'link' : 'script');
                const url = BASE + file + (PARTS_REV[file] ? `?v=${PARTS_REV[file]}` : '');
                if (css) { n.rel = 'stylesheet'; n.href = url; } else { n.src = url; n.async = false; }
                n.onload = () => ok();
                n.onerror = () => { loads.delete(file); no(new Error(`${file} did not load`)); };
                (document.head || document.documentElement).appendChild(n);
            }));
        }
        return loads.get(file);
    }

    /** Runs fn and keeps every listener it adds, so a part with no teardown of its own can still be taken away. */
    function ledger(fn) {
        const P = root.EventTarget.prototype, add = P.addEventListener, kept = [];
        P.addEventListener = function (type, f, o) { kept.push([this, type, f, o]); return add.call(this, type, f, o); };
        try { return { value: fn(), off: () => { for (const [t, type, f, o] of kept.splice(0)) t.removeEventListener(type, f, o); } }; }
        finally { P.addEventListener = add; }
    }
    const on = (t, type, f) => { t.addEventListener(type, f); return () => t.removeEventListener(type, f); };

    const PARTS = new Map();
    function use(name, part) { PARTS.set(String(name), part); return root.OVPlayer; }

    // Speed, volume and mute follow the person (player-prefs.js: per setting, the newest choice wins). Only a value the
    // person chose is put on the media, once every part is on (player.js puts back its own per-site volume while it
    // enhances), and a value is written back only when the media moved from what was last seen on it and from the kept
    // one: putting a value back is not a new choice (#927: the speed was stamped anew on every page open, so an older
    // device's speed beat a newer one). A choice made on another tab or device arrives through on() and is put on the
    // media the same way. A page that mutes its video (muted, autoplay) keeps that mute, and it is not kept as the person's.
    // The speed is watched from the start (player.js sets none of its own): one picked while the later parts load is the
    // person's newest choice, kept and left on the media. Volume and mute are watched once every part is on.
    const SOUND = { rate: 'playbackRate', volume: 'volume', mute: 'muted' };
    // liveEdge (the live preset): the kept speed plays on a rewind only. At the live edge the picture plays 1x (HLS runs
    // into the edge and stalls); a speed picked there is kept for the next rewind. Leaving the edge is a seek, reaching
    // it a seek or playing into it (ctx.edge, from the timeline part; without one a live player is always at the edge).
    use('prefs', { files: ['player-prefs.js'], mount(ctx, o) {
        const p = root.OVPlayerPrefs, m = ctx.media, offs = [], seen = {};
        const edge = () => !!o.liveEdge && ctx.edge;
        let gone = false;
        const kept = (k) => (k === 'mute' ? !!p.get(k) : +p.get(k));
        const same = (k, v) => (k === 'volume' ? Math.abs(v - kept(k)) < 0.005 : k === 'rate' ? Math.round(v * 4) / 4 === kept(k) : !!v === kept(k));
        const pageMuted = () => m.hasAttribute('muted') || m.autoplay;
        const look = (k) => { seen[k] = m[SOUND[k]]; };
        const put = (k) => {
            const chosen = typeof p._state !== 'function' || k in p._state().at;
            if (k === 'rate' && edge()) { if (m.playbackRate !== 1) m.playbackRate = 1; }
            else if (chosen && !(k === 'mute' && pageMuted()) && !same(k, m[SOUND[k]])) m[SOUND[k]] = kept(k);
            // A rewind may change the source, and a load puts defaultPlaybackRate back on the media.
            if (k === 'rate' && o.liveEdge) m.defaultPlaybackRate = m.playbackRate;
            look(k);
        };
        const write = (k) => {
            const v = m[SOUND[k]];
            if (v === seen[k]) return;
            look(k);
            if (k === 'rate' && edge() && v !== 1.1) { if (v !== 1 && !same(k, v)) p.set(k, v); put(k); return; }
            if (same(k, v) || (k === 'rate' && v === 1.1) || (k === 'mute' && v && pageMuted())) return;   // 1.1: live catch-up
            p.set(k, k === 'mute' ? !!v : v);
        };
        if (o.liveEdge) {
            const f = () => { if (!gone) put('rate'); };
            ctx.edges.push(f);
            // Catch-up's end gives the speed back: the kept one on a rewind, 1x at the edge (never stored as a choice).
            ctx.rate = () => { if (gone) return; if (m.playbackRate === 1.1) m.playbackRate = 1; put('rate'); };
            offs.push(() => { ctx.edges = ctx.edges.filter((x) => x !== f); ctx.rate = null; });
        }
        put('rate');
        offs.push(on(m, 'ratechange', () => write('rate')));
        ctx.after(() => {
            if (gone) return;
            write('rate');   // a speed picked while the later parts loaded, its event not yet out, is kept before put
            Object.keys(SOUND).forEach(put);
            offs.push(on(m, 'volumechange', () => { write('volume'); write('mute'); }),
                p.on((k) => { if (SOUND[k] && !gone) put(k); }));
        });
        return () => { gone = true; offs.splice(0).forEach((off) => off()); };
    } });

    use('player', { files: ['player.css', 'player.js'],
        // player.js enhances every video[data-ov-player] when it loads: the mark waits until this part has enhanced it.
        prepare(ctx) { if (!root.OpenVibePlayer && ctx.media.hasAttribute('data-ov-player')) { ctx.mark = true; ctx.media.removeAttribute('data-ov-player'); } },
        mount(ctx, o) {
            const m = ctx.media, controls = m.hasAttribute('controls'), ours = !m.__ovPlayer;
            const l = ledger(() => root.OpenVibePlayer.enhance(m, o));
            if (ctx.mark) m.setAttribute('data-ov-player', '');
            const wrap = m.closest('.ov-player');
            ctx.player = wrap;
            return { api: l.value, destroy() {
                l.off();
                if (!ours || !wrap || !wrap.parentNode) return;
                wrap.parentNode.insertBefore(m, wrap);
                wrap.remove();
                delete m.__ovPlayer;
                m.classList.remove('ov-player-video');
                if (controls) m.setAttribute('controls', '');
            } };
        } });

    // Captions load only when there is something to caption: tracks in data or options, live cues, or a captions or
    // subtitles track on the media (a <track> is one at once). player.js's own CC still serves a track that comes later.
    const captionable = (ctx, o) => !!(o.live || [].concat(o.tracks || ctx.data.tracks || []).length ||
        (ctx.media && [...(ctx.media.textTracks || [])].some((t) => t.kind === 'captions' || t.kind === 'subtitles')));
    use('captions', { files: ['player-prefs.js', 'ov-captions.js'], when: captionable, mount(ctx, o) {
        const c = root.OVCaptions.attach(ctx.player || ctx.box, { video: ctx.media, ...(ctx.data.tracks ? { tracks: ctx.data.tracks } : {}), ...o });
        return c && { api: c, destroy: () => c.destroy() };
    } });

    // The hover pictures' reader only with data.framesUrl; a live bar only with data.timeline (it draws the host's ranges;
    // without them the player's own bar stays and the timeline's files are not asked for).
    // A host whose picture is not one <video> with one zero (Live's DVR: WebRTC, HLS, JSMpeg, a rewind into an earlier
    // part's own file) passes seek(atMs, how): every seek goes to it and the media is never bound; playhead() (ms on the
    // bar's clock) is read on each timeupdate, and api.setPosition(ms) takes one any time. mount: the element the bar
    // goes in (the host's overlay on the picture) instead of the player's scrubber's place.
    use('timeline', { files: (ctx) => (ctx.data.framesUrl ? ['ov-seek-preview.js', 'ov-timeline.js'] : ['ov-timeline.js']),
        when: (ctx, o) => o.mode === 'vod' || !!ctx.data.timeline, mount(ctx, o) {
        const m = ctx.media, d = ctx.data, live = o.mode !== 'vod';
        const { chapters, seek: hostSeek, playhead, mount: into, ...opts } = o;
        const hosted = typeof hostSeek === 'function';
        const host = document.createElement('div');
        host.className = 'ovp-timeline';
        const scrub = ctx.player && ctx.player.querySelector('.ov-player-bar > .ov-player-scrub');
        const keep = into && scrub ? document.createComment('ovp-scrub') : null;
        // The media's length, or data.durationMs while the media has said none (preload=none, a long fragmented MP4).
        const ms = () => { const own = m.duration * 1000; return own > 0 && own < Infinity ? own : +d.durationMs > 0 ? +d.durationMs : NaN; };
        const vod = () => ({ start: 0, ranges: [{ from: 0, to: ms() }], liveEdge: ms(), windowEnd: ms(), ...(chapters !== false && d.chapters ? { chapters: d.chapters } : {}) });
        let tl = null, detach = null, gone = false, want = null, was = NaN;
        const offs = [];
        const atLive = (at) => live && tl.segments().liveEdge - at <= 1000;   // the bar's own LIVE rule
        // The host's place moves the bar and says whether it is at the live edge, either way (a host may start behind it, or
        // rewind with its own buttons). A scrub is never moved; nor is a seek the host has not done yet: a place on the
        // other side of the edge from it, within 10 s of where the host was before, is the old one and is not taken.
        const setAt = (at) => {
            if (!tl || !Number.isFinite(at) || host.querySelector('.is-scrubbing')) return;
            if (want != null && atLive(at) !== atLive(want) && Math.abs(at - was) <= 10000) return;
            want = null; was = at; tl.setPosition(at);
            if (live) ctx.setEdge(atLive(tl.position()));
        };
        const fromHost = () => { if (typeof playhead === 'function') setAt(+playhead()); };
        const place = () => {
            if (gone || host.parentNode) return;
            if (into) { into.appendChild(host); if (scrub) scrub.replaceWith(keep); } else (scrub ? scrub.replaceWith(host) : (ctx.player || m).after(host));
        };
        const start = () => {
            if (gone || (!live && !(ms() > 0 && Number.isFinite(ms())))) return;
            if (tl) { if (!d.timeline) tl.setTimeline(vod()); return; }
            tl = root.OpenVibeTimeline.create(host, { ...opts, timeline: d.timeline || vod(), framesUrl: d.framesUrl, onSeek(at, how) {
                if (live) ctx.setEdge(atLive(at));   // before the host or the media moves, so the speed is right for it
                if (hosted) { want = at; hostSeek(at, how); }
                if (typeof o.onSeek === 'function') o.onSeek(at, how);
            }, onAction(a, atMs, x) {
                if (a === 'catchup') { if (x) m.playbackRate = 1.1; else if (ctx.rate) { if (live) ctx.setEdge(atLive(atMs)); ctx.rate(); } else m.playbackRate = 1; }
                if (a === 'golive' && !live) tl.seek(ms(), 'button');
                if (typeof o.onAction === 'function') o.onAction(a, atMs, x);
            } });
            if (hosted) offs.push(on(m, 'timeupdate', fromHost), on(m, 'seeked', fromHost));
            else {
                detach = tl.bindVideo(m, { startMs: Number.isFinite(d.startMs) ? d.startMs : live ? d.timeline.start : 0 });
                if (live) offs.push(on(m, 'timeupdate', () => ctx.setEdge(atLive(tl.position()))));
            }
            // The bar's kept place (broadcastId, or options.position) is played from again; otherwise it shows the media's.
            if (!live) {
                const at = tl.position(), now = hosted ? (typeof playhead === 'function' ? +playhead() : at) : (m.currentTime || 0) * 1000;
                if (at > now + 1000 && at < ms() - 2000) tl.seek(at, 'resume'); else tl.setPosition(now);
            } else if (hosted) fromHost();
            // The bar takes the scrubber's place once its sheet applies; a sheet that never comes leaves the scrubber.
            const css = document.getElementById('ovt-timeline-css');
            if (css && !css.sheet) offs.push(on(css, 'load', place)); else place();
        };
        offs.push(on(m, 'loadedmetadata', start), on(m, 'durationchange', start));
        start();
        return { api: { get timeline() { return tl; }, setPosition: (at) => setAt(+at) }, destroy() {
            gone = true;
            offs.splice(0).forEach((off) => off());
            if (detach) detach();
            if (tl) tl.destroy();
            if (host.parentNode) { if (scrub && !into) host.replaceWith(scrub); else host.remove(); }
            if (keep && keep.parentNode) keep.replaceWith(scrub);
        } };
    } });

    use('float', { files: ['ov-float.js'], mount(ctx, o) {
        const f = root.OVFloat.attach(ctx.player || ctx.media, { frame: ctx.box, key: 'ov-player', ...o });
        return { api: f, destroy: () => f.destroy() };
    } });

    const PRESETS = Object.freeze({
        recording: { prefs: {}, player: {}, captions: {}, timeline: { mode: 'vod' } },
        clip: { prefs: {}, player: {}, captions: {}, timeline: { mode: 'vod', chapters: false } },
        live: { prefs: { liveEdge: true }, player: {}, timeline: {} },
        audio: { prefs: {}, player: { label: 'Sound player' }, captions: {} },
    });

    /** The parts a preset and its controls ask for, in mount order, with their options. */
    function plan(preset, controls) {
        const want = {};
        for (const [k, v] of Object.entries(PRESETS[preset] || {})) want[k] = { ...v };
        for (const [k, v] of Object.entries(controls || {})) {
            if (!PARTS.has(k)) { warn(`no control is called "${k}"; it is left out`); continue; }
            if (v === false || v == null) delete want[k];
            else want[k] = { ...(want[k] || {}), ...(v === true ? {} : v) };
        }
        return [...PARTS.keys()].filter((k) => want[k]).map((k) => [k, want[k]]);
    }

    const filesOf = (part, ctx, o) => (typeof part.files === 'function' ? part.files(ctx, o) : part.files || []);
    /** The files create() would ask for (beside this one) for a preset, its controls and its data, a <video> with no tracks. */
    function files(preset, { controls, data } = {}) {
        const ctx = { data: data || {}, media: null };
        const out = [];
        for (const [name, o] of plan(PRESETS[preset] ? preset : 'recording', controls)) {
            const part = PARTS.get(name);
            if (!part.when || part.when(ctx, o)) for (const f of filesOf(part, ctx, o)) if (!out.includes(f)) out.push(f);
        }
        return out;
    }

    function create(box, opts = {}) {
        let preset = opts.preset || 'recording';
        if (!PRESETS[preset]) { warn(`no preset is called "${preset}"; using recording`); preset = 'recording'; }
        const media = box && (box.matches('video, audio') ? box : box.querySelector('video, audio'));
        if (!media) throw new TypeError('OVPlayer.create(box): the box holds no <video> or <audio>');
        const afters = [];
        const ctx = { box: media === box ? box.parentNode : box, media, data: opts.data || {}, preset, player: null, after: (f) => afters.push(f),
            // A live player starts at the live edge; the timeline part says when a seek leaves it or the playhead reaches it.
            edge: true, edges: [], setEdge(at) { if (ctx.edge === !!at) return; ctx.edge = !!at; ctx.edges.slice().forEach((f) => f(ctx.edge)); } };
        const mounted = new Map();
        let gone = false;
        const handle = {
            preset, media, parts: [],
            part: (name) => (mounted.has(name) ? mounted.get(name).api : null),
            destroy() {
                gone = true;
                for (const [, m] of [...mounted].reverse()) { try { m.destroy(); } catch (e) { warn(e.message); } }
                mounted.clear();
                handle.parts.length = 0;
            },
        };
        const wanted = plan(preset, opts.controls);
        for (const [name] of wanted) if (PARTS.get(name).prepare) PARTS.get(name).prepare(ctx);
        handle.ready = (async () => {
            for (const [name, o] of wanted) {
                const part = PARTS.get(name);
                try {
                    if (part.when && !part.when(ctx, o)) continue;
                    for (const f of filesOf(part, ctx, o)) await need(f);
                    if (gone) break;
                    const r = part.mount(ctx, o);
                    if (r) { mounted.set(name, typeof r === 'function' ? { destroy: r } : r); handle.parts.push(name); }
                } catch (e) { warn(`${name} is left out: ${e.message}`); }
            }
            if (ctx.mark && !media.hasAttribute('data-ov-player')) media.setAttribute('data-ov-player', '');
            if (!gone) for (const f of afters.splice(0)) { try { f(); } catch (e) { warn(e.message); } }
            return handle;
        })();
        return handle;
    }

    const api = { create, use, plan, files, PRESETS, parts: () => [...PARTS.keys()] };
    root.OVPlayer = api;
})(typeof window !== 'undefined' ? window : globalThis);
