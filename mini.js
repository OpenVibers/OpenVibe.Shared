/*
 * openvibe-shared/mini.js — the video that comes with you (the owner, 2026-11-10, on the browser's floating
 * picture-in-picture window over a watch page: "should … actually [be] like YouTube where it moves that video. Now you
 * go to the search again or the index … the homepage").
 *
 * A watch page says its video may come along:
 *
 *   <video data-ov-player data-ov-mini data-ov-mini-title="…" data-ov-mini-by="…" [data-ov-mini-page="/watch?v=…"]
 *          [data-ov-mini-to="/"] [data-ov-mini-src="https://…/file.mp4"] [data-ov-mini-hls="https://…/index.m3u8"] src="…">
 *
 * The shared player's picture-in-picture button then calls OpenVibeMini.carry(video): what is playing is written down
 * (the page, the file, the title, who made it, the poster, the second, the speed, the volume, whether it was playing)
 * and the person goes to the site's front page. Every page of the site that finds the record draws the floating card
 * through openvibe-shared/ov-float.js and the one shared chrome, openvibe-shared/ov-float-ui.js: drag, tuck, corner,
 * remembered place, the VOD's time chip, sound, back to its page and close. A tap or Space on the video plays and
 * pauses it. (A site turns this on by loading this file on its pages, deferred: it starts itself and does nothing
 * without a record.) The page the video came from takes the second back and the card is not drawn there. Starting
 * another video on a page closes it: one sound at a time.
 * It plays what the page plays: the streaming playlist (data-ov-mini-hls) where the browser plays one by itself, in the
 * same cross-origin mode as the page, and the plain file otherwise; a playlist that fails gives way to the file at the
 * same second. A file that cannot be played either is said, with the way back.
 *
 * The record is this tab's own (sessionStorage): it never leaves the site, so a private file's signed address is safe
 * in it. Across sites it will travel another way (plan, ask 265).
 *
 *   OpenVibeMini.carry(video, { to })   → true when the video was taken along
 *   OpenVibeMini.open(record)           draw the small player for a record
 *   OpenVibeMini.resume()               what a page does on load (this file does it by itself)
 *   OpenVibeMini.close()                stop and forget
 *   OpenVibeMini.record()               what is written down, or null
 */
(function (root) {
    'use strict';
    const REV = { 'mini.css': 'eac2de9c6003', 'ov-float.js': 'd485c749e443', 'ov-float-ui.js': '048fdf2cab5c' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    const BASE = (/^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF) || [null, '/shared/'])[1];
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        l.href = BASE + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }
    function scriptLink(file, globalName) {
        return new Promise((resolve) => {
            if (root[globalName]) { resolve(); return; }
            const id = 'ov-lib-' + file.replace(/[^a-z0-9]+/gi, '-');
            const have = document.getElementById(id);
            if (have) {
                const timer = root.setInterval(() => { if (root[globalName]) { root.clearInterval(timer); resolve(); } }, 20);
                root.setTimeout(() => { root.clearInterval(timer); resolve(); }, 3000);
                return;
            }
            const s = document.createElement('script');
            s.id = id; s.async = true; s.src = BASE + file + (REV[file] ? '?v=' + REV[file] : '');
            s.addEventListener('load', () => resolve(), { once: true });
            s.addEventListener('error', () => { s.remove(); resolve(); }, { once: true });
            (document.head || document.documentElement).appendChild(s);
        });
    }
    function whenLoaded(link, resolve) {
        if (!link || link.sheet) { resolve(); return; }
        let done = false;
        const go = () => { if (done) return; done = true; resolve(); };
        link.addEventListener('load', go, { once: true });
        link.addEventListener('error', go, { once: true });
        root.setTimeout(go, 500);
    }

    if (typeof document === 'undefined' || root.OpenVibeMini) return;
    const KEY = 'ov-mini';
    const OLD = 6 * 3600 * 1000;      // a record older than this is forgotten: nobody is still watching it
    let el = null, video = null, frame = null, float = null, chrome = null, saved = 0, generation = 0;
    let live = false;                 // true once the record's second, speed and state have been given to the element
    let cleanup = [];

    const store = () => { try { return root.sessionStorage; } catch { return null; } };
    const record = () => { try { const r = JSON.parse(store().getItem(KEY) || 'null'); return r && r.src && r.page ? r : null; } catch { return null; } };
    const save = (r) => { try { store().setItem(KEY, JSON.stringify(r)); } catch { /* a full or closed store: the video just does not come along */ } };
    const forget = () => { try { store().removeItem(KEY); } catch { /* nothing to forget */ } };
    const samePage = (page) => {
        try { const a = new URL(page, root.location.href); const b = root.location; const strip = (s) => s.replace(/([?&])t=[^&]*&?/, '$1').replace(/[?&]$/, ''); return a.origin === b.origin && a.pathname === b.pathname && strip(a.search) === strip(b.search); } catch { return false; }
    };
    const clock = (s) => { const n = Math.max(0, Math.floor(s || 0)); const h = Math.floor(n / 3600); const m = Math.floor((n % 3600) / 60); return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(n % 60).padStart(2, '0'); };
    const ICON = {
        sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9.5l5 5M22 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    };

    function style() { return cssLink('ov-mini-style', 'mini.css', REV['mini.css']); }

    function note(r) {
        // Not before the element has taken the record's second: its first events (a volume set, a duration known) would
        // write second 0 and "paused" over what came along.
        if (!video || !live) return;
        r.t = video.currentTime || 0;
        r.playing = !video.paused && !video.ended;
        r.vol = video.volume; r.muted = video.muted; r.rate = video.playbackRate;
        if (isFinite(video.duration)) r.dur = video.duration;
        r.at = Date.now();
        save(r);
    }

    /** Draw the small player for a record and go on from its second. */
    function open(r) {
        if (!r || !r.src) return null;
        close(true);
        const gen = ++generation;
        live = false;
        const miniStyle = style();
        const back = () => { const u = new URL(r.page, root.location.href); return u.pathname + u.search + u.hash; };
        frame = document.createElement('div');
        frame.className = 'ovmini-frame';
        document.body.appendChild(frame);
        el = document.createElement('aside');
        el.className = 'ovmini';
        el.tabIndex = 0;
        el.innerHTML = '<video playsinline preload="auto"></video>';
        video = el.querySelector('video');
        if (r.poster) video.poster = r.poster;
        frame.appendChild(el);
        const titleOf = () => r.title || 'Video';
        let fallback = null;
        const soundToggle = () => {
            if (!video) return;
            video.muted = !video.muted; r.muted = video.muted;
            if (!video.muted) r.wantSound = false;
            paint(); note(r);
        };
        const paintFallback = () => {
            if (!fallback || !video) return;
            const broken = el.classList.contains('is-broken');
            if (fallback.mutedDrawn !== video.muted) {
                fallback.mutedDrawn = video.muted;
                fallback.sound.innerHTML = video.muted ? ICON.muted : ICON.sound;
            }
            const soundLabel = video.muted ? 'Turn the sound on' : 'Mute';
            fallback.sound.setAttribute('aria-label', soundLabel); fallback.sound.title = soundLabel;
            const openLabel = broken ? 'Open its page to keep watching' : 'Open the full page';
            fallback.open.setAttribute('aria-label', openLabel); fallback.open.title = openLabel;
        };
        const paint = () => {
            if (!el || !video) return;
            const broken = el.classList.contains('is-broken');
            const title = broken ? 'Open its page to keep watching' : titleOf();
            if (chrome) chrome.update({ title: title, state: broken ? '' : 'vod', time: broken ? '' : clock(video.currentTime), muted: video.muted });
            paintFallback();
            el.setAttribute('aria-label', broken ? 'This video cannot play here; open its page to keep watching.'
                : `Still playing: ${titleOf()}${r.by ? ' by ' + r.by : ''}. Press Space to ${video.paused ? 'play' : 'pause'}.`);
            el.title = r.by ? `${titleOf()} · ${r.by}` : titleOf();
        };
        const buildChrome = () => {
            if (!el || typeof root.OVFloatUI !== 'function') return false;
            if (chrome) { try { chrome.destroy(); } catch { /* gone */ } chrome = null; }
            const broken = el.classList.contains('is-broken');
            chrome = root.OVFloatUI(el, {
                title: broken ? 'Open its page to keep watching' : titleOf(),
                state: broken ? '' : 'vod',
                time: broken ? '' : clock(video.currentTime),
                // A broken card drops its dead sound action so Open stays a whole target on the 150 px card.
                sound: broken ? undefined : { muted: video.muted, onToggle: soundToggle },
                open: { href: back() }, close: { onClose: () => close() },
            });
            return true;
        };
        const buildFallback = () => {
            if (!el || !video || fallback) return;
            const bar = document.createElement('div');
            bar.className = 'ovmini-fallback';
            const button = (key, label, icon) => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'ovmini-fallback-btn'; b.dataset.ovMiniFallback = key;
                b.setAttribute('aria-label', label); b.title = label; b.innerHTML = icon;
                return b;
            };
            const sound = button('sound', 'Turn the sound on', ICON.muted);
            const open = button('open', 'Open the full page', ICON.open);
            const closeBtn = button('close', 'Close', ICON.close);
            bar.append(sound, open, closeBtn);
            el.append(bar);
            fallback = { bar, sound, open, close: closeBtn, mutedDrawn: null };
            const onSound = (e) => { e.preventDefault(); e.stopPropagation(); soundToggle(); };
            const onOpen = (e) => { e.preventDefault(); e.stopPropagation(); note(r); root.location.href = back(); };
            const onClose = (e) => { e.preventDefault(); e.stopPropagation(); close(); };
            sound.addEventListener('click', onSound);
            open.addEventListener('click', onOpen);
            closeBtn.addEventListener('click', onClose);
            cleanup.push(() => {
                sound.removeEventListener('click', onSound);
                open.removeEventListener('click', onOpen);
                closeBtn.removeEventListener('click', onClose);
            });
            paint();
        };
        const toggle = () => {
            if (!video || !el || el.classList.contains('is-broken')) return;
            if (video.paused) video.play().catch(() => {}); else video.pause();
        };
        // A tap/click on the picture (not on a control, and not the end of a drag) plays or pauses.
        let down = null, moved = false, swallow = false;
        const onDown = (e) => {
            if (e.button > 0 || (e.target.closest && e.target.closest('button, a, .ov-float-resize, [data-ov-float-resize], [data-ov-float-tab]'))) { down = null; return; }
            down = { id: e.pointerId, x: e.clientX, y: e.clientY }; moved = false;
        };
        const onMove = (e) => { if (down && e.pointerId === down.id && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) moved = true; };
        const onUp = (e) => { if (down && down.id === e.pointerId && moved) swallow = true; down = null; };
        const onClick = (e) => {
            if (swallow) { swallow = false; return; }
            if (e.target.closest && e.target.closest('button, a, .ov-float-resize, [data-ov-float-resize], [data-ov-float-tab]')) return;
            toggle();
        };
        const onKey = (e) => {
            if (e.target !== el || (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar')) return;
            e.preventDefault(); e.stopPropagation(); toggle();
        };
        el.addEventListener('pointerdown', onDown, true);
        el.addEventListener('pointermove', onMove, true);
        el.addEventListener('pointerup', onUp, true);
        el.addEventListener('pointercancel', () => { down = null; moved = false; }, true);
        el.addEventListener('click', onClick);
        el.addEventListener('keydown', onKey);
        cleanup.push(() => {
            el && el.removeEventListener('pointerdown', onDown, true);
            el && el.removeEventListener('pointermove', onMove, true);
            el && el.removeEventListener('pointerup', onUp, true);
            el && el.removeEventListener('click', onClick);
            el && el.removeEventListener('keydown', onKey);
        });

        video.addEventListener('timeupdate', () => { paint(); if (Date.now() - saved > 1000) { saved = Date.now(); note(r); } });
        ['play', 'pause', 'ended', 'volumechange', 'ratechange', 'durationchange'].forEach((t) => video.addEventListener(t, () => { paint(); note(r); }));
        // A file that cannot be played here: say so, keep the way back, and do not follow the person to the next page.
        video.addEventListener('error', () => {
            if (!video || !el) return;
            // The playlist failed: the file, from the same second, once.
            if (onPlaylist && r.src) { onPlaylist = false; if (live && video.currentTime > 0) r.t = video.currentTime; live = false; arm(); source(); return; }
            live = false; forget();
            if (!el.classList.contains('is-broken')) {
                el.classList.add('is-broken');
                if (chrome && typeof root.OVFloatUI === 'function') buildChrome();
            }
            paint();
        });
        const arm = () => video.addEventListener('loadedmetadata', () => {
            try { if (r.t > 0 && (!isFinite(video.duration) || r.t < video.duration - 0.25)) video.currentTime = r.t; } catch { /* not seekable yet: it starts where it can */ }
            video.playbackRate = r.rate || 1;
            const was = r.playing;
            live = true;
            if (!was) { paint(); return; }
            // With its sound where the browser lets a new page make sound; else silent, with the way to turn it on.
            video.play().catch(() => { r.wantSound = !r.muted; video.muted = true; return video.play(); }).catch(() => {}).then(paint);
        }, { once: true });
        // What the page plays: its playlist where the browser plays one by itself (a signed playlist is served without
        // CORS, as on the page), else the file.
        let onPlaylist = !!(r.hls && video.canPlayType && video.canPlayType('application/vnd.apple.mpegurl'));
        const source = () => {
            if (onPlaylist) { if (!/[?&]sig=/.test(r.hls)) video.crossOrigin = 'anonymous'; video.src = r.hls; }
            else { video.removeAttribute('crossorigin'); video.src = r.src; }
        };
        video.volume = typeof r.vol === 'number' ? r.vol : 1;
        video.muted = !!r.muted;
        arm(); source();
        if (root.OpenVibeBottom) root.OpenVibeBottom.refresh();
        const leave = () => note(r);
        const other = (e) => { if (e.target !== video && e.target && e.target.matches && e.target.matches('video[data-ov-player], audio[data-ov-player]')) close(); };
        root.addEventListener('pagehide', leave);
        document.addEventListener('play', other, true);
        cleanup.push(() => { root.removeEventListener('pagehide', leave); document.removeEventListener('play', other, true); });
        paint();
        Promise.all([
            scriptLink('ov-float.js', 'OVFloat'), scriptLink('ov-float-ui.js', 'OVFloatUI'),
            new Promise((resolve) => whenLoaded(miniStyle, resolve)),
        ]).then(() => {
            if (gen !== generation || !el || !video || !frame) return;
            const hasUI = typeof root.OVFloatUI === 'function';
            const hasFloat = !!(root.OVFloat && typeof root.OVFloat.attach === 'function');
            if (hasUI) buildChrome(); else buildFallback();
            if (hasFloat) {
                const rect = frame.getBoundingClientRect();
                const phone = root.matchMedia && root.matchMedia('(max-width: 640px)').matches;
                const widthPx = phone ? Math.min(280, Math.max(180, rect.width - 16)) : 340;
                const w = Math.min(1, Math.max(0.08, widthPx / Math.max(1, rect.width || widthPx)));
                float = root.OVFloat.attach(el, {
                    frame: frame, key: KEY + '-place', store: null, aspect: 16 / 9, minPx: 150,
                    defaults: { x: 0, y: 1, w: w, mode: 'dock' },
                    doubleTap: false,
                });
            }
            paint();
        }).catch(() => {
            if (gen !== generation || !el || !video) return;
            buildFallback();
            paint();
        });
        return el;
    }

    /** Stop and forget. `quiet` keeps the record (a redraw). */
    function close(quiet) {
        if (!el) { if (!quiet) forget(); return; }
        generation += 1;
        const node = el, f = frame, v = video, fl = float, ch = chrome;
        for (const fn of cleanup) { try { fn(); } catch { /* gone */ } }
        cleanup = [];
        el = null; video = null; frame = null; float = null; chrome = null; live = false;
        if (ch) ch.destroy();
        if (fl) fl.destroy();
        if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* already gone */ } }
        if (!quiet) forget();
        const off = () => { node.remove(); if (f) f.remove(); if (root.OpenVibeBottom) root.OpenVibeBottom.refresh(); };
        if (quiet || document.documentElement.getAttribute('data-ov-motion') === 'off') off();
        else { node.classList.add('is-leaving'); root.setTimeout(off, 180); }
    }

    /** Take a page's video along: write down what is playing and go to the site's front page (or `to`). */
    function carry(v, o = {}) {
        if (!v || !v.getAttribute) return false;
        const d = v.dataset || {};
        let src = d.ovMiniSrc || v.getAttribute('src') || '';
        if (!src || /^blob:/.test(src)) src = /^blob:/.test(v.currentSrc || '') ? '' : (v.currentSrc || '');
        if (!src) return false;
        save({
            page: d.ovMiniPage || (root.location.pathname + root.location.search), src: new URL(src, root.location.href).href, hls: d.ovMiniHls ? new URL(d.ovMiniHls, root.location.href).href : '',
            title: d.ovMiniTitle || document.title, by: d.ovMiniBy || '', poster: v.poster || '',
            t: v.currentTime || 0, dur: isFinite(v.duration) ? v.duration : 0, rate: v.playbackRate || 1, vol: v.volume, muted: v.muted,
            playing: !v.paused && !v.ended, at: Date.now(),
        });
        if (!record()) return false;          // no store in this browser: the browser's own window is still there
        try { v.pause(); } catch { /* it stops with the page */ }
        root.location.assign(o.to || d.ovMiniTo || '/');
        return true;
    }

    /** On a page's load: the video's own page takes its second back; any other page of the site goes on playing it. */
    function resume() {
        const r = record();
        if (!r) return null;
        if (Date.now() - (r.at || 0) > OLD) { forget(); return null; }
        if (samePage(r.page)) {
            forget();
            const v = document.querySelector('video[data-ov-mini]');
            if (v) {
                const go = () => { try { v.currentTime = r.t || 0; } catch { /* it starts at the beginning */ } if (r.playing) v.play().catch(() => {}); };
                if (v.readyState >= 1) go(); else v.addEventListener('loadedmetadata', go, { once: true });
            }
            return null;
        }
        return open(r);
    }

    root.OpenVibeMini = { carry, open, resume, close, record };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', resume, { once: true }); else resume();
}(typeof window !== 'undefined' ? window : globalThis));
