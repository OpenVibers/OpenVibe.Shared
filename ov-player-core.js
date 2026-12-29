/* openvibe-shared/ov-player-core — one player for every site, built from the parts Shared has (plan-one-player §4).
 *
 *   const p = OVPlayer.create(box, { preset: 'recording', controls: { float: true, captions: false }, data: { framesUrl } });
 *   await p.ready;  p.parts;  p.part('timeline');  p.destroy();
 *
 * `box` holds the <video> (or is it). A preset is data: which parts, with which options (OVPlayer.PRESETS):
 *   recording  prefs, player, captions, timeline (vod; hover pictures from data.framesUrl, chapters from data.chapters)
 *   clip       prefs, player, captions, timeline (vod, no chapters)
 *   live       prefs, player, timeline (live; only with data.timeline, the host's ranges and live edge)
 *   audio      prefs, player, captions
 * `controls` turns a part on (true or its options) or off (false); a name no part has is warned about and left out.
 * Parts: prefs (player-prefs.js: the speed follows the person), player (player.js: the bar, keys, touch, PiP,
 * fullscreen), captions (ov-captions.js), timeline (ov-timeline.js with ov-seek-preview.js: the seek bar with its
 * pictures, in place of the player's own), float (ov-float.js; off unless asked). OVPlayer.use(name, part) adds one.
 * Like player.js it drives only the media element: the host still owns the source, its tech and its data.
 * Only the files a preset needs are loaded, beside this file, when create() runs; no page loads this file first.
 * destroy() takes every part away, the listeners they added included, and gives the <video> back as it was.
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined' || root.OVPlayer) return;
    const PARTS_REV = { 'player.js': 'c5efec87294d', 'player.css': '0231bfa67b8a', 'player-prefs.js': '19300ce12109', 'ov-captions.js': 'a90bd29ea25d', 'ov-timeline.js': 'ad9f683fe3e9', 'ov-seek-preview.js': '79f58e783366', 'ov-float.js': 'd485c749e443' };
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

    use('prefs', { files: ['player-prefs.js'], mount(ctx) {
        const p = root.OVPlayerPrefs, m = ctx.media, rate = +p.get('rate');
        if (rate > 0 && m.playbackRate !== rate) m.playbackRate = rate;
        return on(m, 'ratechange', () => { if (m.playbackRate !== 1.1) p.set('rate', m.playbackRate); });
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

    use('captions', { files: ['player-prefs.js', 'ov-captions.js'], mount(ctx, o) {
        const c = root.OVCaptions.attach(ctx.player || ctx.box, { video: ctx.media, ...(ctx.data.tracks ? { tracks: ctx.data.tracks } : {}), ...o });
        return c && { api: c, destroy: () => c.destroy() };
    } });

    use('timeline', { files: ['ov-seek-preview.js', 'ov-timeline.js'], mount(ctx, o) {
        const m = ctx.media, d = ctx.data, live = o.mode !== 'vod';
        if (live && !d.timeline) return null;   // a live bar draws the host's ranges; without them the player's own stays
        const { chapters, ...opts } = o;
        const host = document.createElement('div');
        host.className = 'ovp-timeline';
        const scrub = ctx.player && ctx.player.querySelector('.ov-player-bar > .ov-player-scrub');
        const ms = () => m.duration * 1000;
        const vod = () => ({ start: 0, ranges: [{ from: 0, to: ms() }], liveEdge: ms(), windowEnd: ms(), ...(chapters !== false && d.chapters ? { chapters: d.chapters } : {}) });
        let tl = null, detach = null, gone = false;
        const offs = [];
        const place = () => { if (!gone && !host.parentNode) (scrub ? scrub.replaceWith(host) : (ctx.player || m).after(host)); };
        const start = () => {
            if (gone || (!live && !(ms() > 0 && Number.isFinite(ms())))) return;
            if (tl) { if (!d.timeline) tl.setTimeline(vod()); return; }
            tl = root.OpenVibeTimeline.create(host, { ...opts, timeline: d.timeline || vod(), framesUrl: d.framesUrl, onAction(a, atMs, x) {
                if (a === 'catchup') m.playbackRate = x ? 1.1 : 1;
                if (a === 'golive' && !live) tl.seek(ms(), 'button');
                if (typeof o.onAction === 'function') o.onAction(a, atMs, x);
            } });
            detach = tl.bindVideo(m, { startMs: Number.isFinite(d.startMs) ? d.startMs : live ? d.timeline.start : 0 });
            if (!live) tl.setPosition((m.currentTime || 0) * 1000);
            // The bar takes the scrubber's place once its sheet applies; a sheet that never comes leaves the scrubber.
            const css = document.getElementById('ovt-timeline-css');
            if (css && !css.sheet) offs.push(on(css, 'load', place)); else place();
        };
        offs.push(on(m, 'loadedmetadata', start), on(m, 'durationchange', start));
        start();
        return { api: { get timeline() { return tl; } }, destroy() {
            gone = true;
            offs.splice(0).forEach((off) => off());
            if (detach) detach();
            if (tl) tl.destroy();
            if (host.parentNode) { if (scrub) host.replaceWith(scrub); else host.remove(); }
        } };
    } });

    use('float', { files: ['ov-float.js'], mount(ctx, o) {
        const f = root.OVFloat.attach(ctx.player || ctx.media, { frame: ctx.box, key: 'ov-player', ...o });
        return { api: f, destroy: () => f.destroy() };
    } });

    const PRESETS = Object.freeze({
        recording: { prefs: {}, player: {}, captions: {}, timeline: { mode: 'vod' } },
        clip: { prefs: {}, player: {}, captions: {}, timeline: { mode: 'vod', chapters: false } },
        live: { prefs: {}, player: {}, timeline: {} },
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

    function create(box, opts = {}) {
        let preset = opts.preset || 'recording';
        if (!PRESETS[preset]) { warn(`no preset is called "${preset}"; using recording`); preset = 'recording'; }
        const media = box && (box.matches('video, audio') ? box : box.querySelector('video, audio'));
        if (!media) throw new TypeError('OVPlayer.create(box): the box holds no <video> or <audio>');
        const ctx = { box: media === box ? box.parentNode : box, media, data: opts.data || {}, preset, player: null };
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
                    for (const f of part.files || []) await need(f);
                    if (gone) break;
                    const r = part.mount(ctx, o);
                    if (r) { mounted.set(name, typeof r === 'function' ? { destroy: r } : r); handle.parts.push(name); }
                } catch (e) { warn(`${name} is left out: ${e.message}`); }
            }
            if (ctx.mark && !media.hasAttribute('data-ov-player')) media.setAttribute('data-ov-player', '');
            return handle;
        })();
        return handle;
    }

    const api = { create, use, plan, PRESETS, parts: () => [...PARTS.keys()] };
    root.OVPlayer = api;
})(typeof window !== 'undefined' ? window : globalThis);
