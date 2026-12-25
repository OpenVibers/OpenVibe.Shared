/*
 * OpenVibe player: one look for every <video> across the network (owner, 2026-10-20: "override the default style of
 * video players across all our sites and vods … for a more unified look").
 *
 *   <link rel="stylesheet" href="/shared/player.css">
 *   <video data-ov-player controls src="…" poster="…" preload="none" playsinline></video>
 *   <script src="/shared/player.js" defer></script>
 *
 * Progressive: without this script the browser's own controls stay. With it, each video[data-ov-player] is wrapped
 * in .ov-player and gets the network's controls: a scrubber (buffered, played, the time under the pointer), play,
 * volume, time, audio description, captions, speed, picture-in-picture and fullscreen, hidden while playing and idle.
 * Keys while the player has focus: Space/K play, J/L ±10 s, ←/→ ±5 s, ↑/↓ volume, M mute, F fullscreen, C captions,
 * D audio description, 0–9 jump to that tenth. On touch a tap shows the controls and a double tap on either side seeks
 * ±10 s.
 *
 * Audio description (X1, 2026-11-01): a <track kind="descriptions"> gets an AD button that turns it on, remembered
 * per person in localStorage like the volume, with the same keyboard access (D) and a spoken screen-reader label. The
 * player shows the active cue and speaks it through the browser's speech synthesis, so a sighted viewer reads it and a
 * blind one hears it. A video without a descriptions track never shows the button.
 *
 * Sound: a video playing muted (autoplay) shows "Tap for sound"; the first tap on it unmutes, and so do the media
 * volume keys where a browser passes them to the page (desktop keyboards, TVs; phones keep their hardware buttons to
 * themselves, so no page can see those). Lock screens and headsets get play/pause/seek through the Media Session API.
 * On a touch screen the volume slider shows, finger-sized, wherever the page can set the volume (Android; an iPhone
 * leaves volume to its own buttons, so it keeps the mute button alone). A video with no sound track says so ("No sound
 * in this video", a dimmed speaker) instead of offering a mute button that seems broken.
 *
 * Loading looks like it is already there (owner, 2026-10-25): data-ov-color paints the average colour at once,
 * data-ov-thumb (a tiny inline image) shows blurred, the poster sharpens over it, and the first frame fades in.
 * data-ov-ambient adds a soft glow of the picture around the player (YouTube's ambient mode: a low-resolution sample
 * every 0.7 s, blurred and crossfaded; off for reduced motion and data saver).
 *
 * It only drives the media element (play, currentTime, volume, …) and listens to its events, so a page's own script
 * (HLS attachment, chapters, next-up, view counts) keeps working on the same element. OpenVibePlayer.enhance(video)
 * for a video added later; enhance() is idempotent.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined' || window.OpenVibePlayer) return;
    const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
    const CREDENTIALS_REV = { 'credentials.js': 'a3c8cf4fc2d4' };

    const SVG = (d) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="${d}"/></svg>`;
    // Material Icons Round (Apache-2.0): one filled, rounded set, so every control reads at the same weight.
    const ICON = {
        play: SVG('M8 6.82v10.36c0 .79.87 1.27 1.54.84l8.14-5.18a1 1 0 0 0 0-1.69L9.54 5.98A.998.998 0 0 0 8 6.82z'),
        pause: SVG('M8 19c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2s-2 .9-2 2v10c0 1.1.9 2 2 2zm6-12v10c0 1.1.9 2 2 2s2-.9 2-2V7c0-1.1-.9-2-2-2s-2 .9-2 2z'),
        replay: SVG('M12 5V2.21c0-.45-.54-.67-.85-.35l-3.8 3.79c-.2.2-.2.51 0 .71l3.79 3.79c.32.31.86.09.86-.36V7c3.73 0 6.68 3.42 5.86 7.29-.47 2.27-2.31 4.1-4.57 4.57-3.57.75-6.75-1.7-7.23-5.01a1 1 0 0 0-.98-.85c-.6 0-1.08.53-1 1.13.62 4.39 4.8 7.64 9.53 6.72 3.12-.61 5.63-3.12 6.24-6.24C20.84 9.48 16.94 5 12 5z'),
        volume: SVG('M3 10v4c0 .55.45 1 1 1h3l3.29 3.29c.63.63 1.71.18 1.71-.71V6.41c0-.89-1.08-1.34-1.71-.71L7 9H4c-.55 0-1 .45-1 1zm13.5 2A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 4.45v.2c0 .38.25.71.6.85C17.18 6.53 19 9.06 19 12s-1.82 5.47-4.4 6.5c-.36.14-.6.47-.6.85v.2c0 .63.63 1.07 1.21.85C18.6 19.11 21 15.84 21 12s-2.4-7.11-5.79-8.4c-.58-.23-1.21.22-1.21.85z'),
        low: SVG('M16.5 12A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM5 10v4c0 .55.45 1 1 1h3l3.29 3.29c.63.63 1.71.18 1.71-.71V6.41c0-.89-1.08-1.34-1.71-.71L9 9H6c-.55 0-1 .45-1 1z'),
        muted: SVG('M3.63 3.63a.996.996 0 0 0 0 1.41L7.29 8.7 7 9H4c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1h3l3.29 3.29c.63.63 1.71.18 1.71-.71v-4.17l4.18 4.18c-.49.37-1.02.68-1.6.91-.36.15-.58.53-.58.92 0 .72.73 1.18 1.39.91.8-.33 1.55-.77 2.22-1.31l1.34 1.34a.996.996 0 1 0 1.41-1.41L5.05 3.63c-.39-.39-1.02-.39-1.42 0zM19 12c0 .82-.15 1.61-.41 2.34l1.53 1.53c.56-1.17.88-2.48.88-3.87 0-3.83-2.4-7.11-5.78-8.4-.59-.23-1.22.23-1.22.86v.19c0 .38.25.71.61.85C17.18 6.54 19 9.06 19 12zm-8.71-6.29-.17.17L12 7.76V6.41c0-.89-1.08-1.33-1.71-.7zM16.5 12A4.5 4.5 0 0 0 14 7.97v1.79l2.48 2.48c.01-.08.02-.16.02-.24z'),
        cc: SVG('M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 6.5a.5.5 0 0 1-.5.5h-.5a.5.5 0 0 1-.5-.5h-2v3h2a.5.5 0 0 1 .5-.5h.5a.5.5 0 0 1 .5.5v.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v.5zm7 0a.5.5 0 0 1-.5.5h-.5a.5.5 0 0 1-.5-.5h-2v3h2a.5.5 0 0 1 .5-.5h.5a.5.5 0 0 1 .5.5v.5a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v.5z'),
        pip: SVG('M18 11h-6c-.55 0-1 .45-1 1v4c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-4c0-.55-.45-1-1-1zm5 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-3 .02H4c-.55 0-1-.45-1-1V5.97c0-.55.45-1 1-1h16c.55 0 1 .45 1 1v12.05c0 .55-.45 1-1 1z'),
        full: SVG('M6 14c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1h3c.55 0 1-.45 1-1s-.45-1-1-1H7v-2c0-.55-.45-1-1-1zm0-4c.55 0 1-.45 1-1V7h2c.55 0 1-.45 1-1s-.45-1-1-1H6c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1zm11 7h-2c-.55 0-1 .45-1 1s.45 1 1 1h3c.55 0 1-.45 1-1v-3c0-.55-.45-1-1-1s-1 .45-1 1v2zM14 6c0 .55.45 1 1 1h2v2c0 .55.45 1 1 1s1-.45 1-1V6c0-.55-.45-1-1-1h-3c-.55 0-1 .45-1 1z'),
        exit: SVG('M6 16h2v2c0 .55.45 1 1 1s1-.45 1-1v-3c0-.55-.45-1-1-1H6c-.55 0-1 .45-1 1s.45 1 1 1zm2-8H6c-.55 0-1 .45-1 1s.45 1 1 1h3c.55 0 1-.45 1-1V6c0-.55-.45-1-1-1s-1 .45-1 1v2zm7 11c.55 0 1-.45 1-1v-2h2c.55 0 1-.45 1-1s-.45-1-1-1h-3c-.55 0-1 .45-1 1v3c0 .55.45 1 1 1zm1-11V6c0-.55-.45-1-1-1s-1 .45-1 1v3c0 .55.45 1 1 1h3c.55 0 1-.45 1-1s-.45-1-1-1h-2z'),
        fwd: SVG('M18 13c0 3.31-2.69 6-6 6s-6-2.69-6-6 2.69-6 6-6v4l5-5-5-5v4c-4.42 0-8 3.58-8 8s3.58 8 8 8 8-3.58 8-8h-2z'),
        back: SVG('M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z'),
    };
    const SPEEDS = [1, 1.25, 1.5, 2, 0.5, 0.75];
    const VOLUME_KEY = 'ov-player-volume';
    const DESCRIPTIONS_KEY = 'ov-player-descriptions';
    const CAPTION_LANG_KEY = 'ov-player-caption-lang';


    /** Where to step a stalled video to: forward by `step` inside the buffered range it is in (keeping 0.3 s of buffer),
     *  or to the start of the next range when it sits in a gap just before one. Null when there is nothing to step to. */
    function stallTarget(buffered, t, step) {
        if (!buffered) return null;
        for (let k = 0; k < buffered.length; k++) {
            const a = buffered.start(k), b = buffered.end(k);
            if (a <= t + 0.05 && b > t) return b - t > step + 0.3 ? t + step : null;
            if (a > t && a - t < 10) return a + 0.05;
        }
        return null;
    }

    /** The stalled-video guard (4.466.0): when the video should be moving, is not, and the buffer runs on past it, step
     *  over the spot, a little further each time (0.25, 1, 2, 4, 8 s), then leave it to the browser. Its own steps never
     *  count as progress (the dot's review, 12-18: they reset the budget, 14 seeks in a fixture); a seek someone else
     *  makes starts a fresh budget; it never steps past the end of a #t=a,b clip or of the video. */
    const STALL_STEPS = [0.25, 1, 2, 4, 8];
    function stallGuard(video, now = () => Date.now()) {
        let at = -1, since = 0, nudges = 0, target = -1, ours = false;
        const sourceOf = () => String(video.currentSrc || video.src || '');
        let source = sourceOf();
        const restart = () => { at = -1; since = 0; nudges = 0; target = -1; ours = false; };
        const syncSource = () => {
            const next = sourceOf();
            // currentSrc can briefly be empty at 'emptied'. Only a different URL gets a new recovery budget.
            if (next && next !== source) { source = next; restart(); }
        };
        const endOf = () => {
            const fragment = source.split('#', 2)[1] || '';
            const m = /(?:^|&)t=[^,&]*,([\d.]+)/.exec(fragment);
            const clip = m ? parseFloat(m[1]) : Infinity;
            return Math.min(Number.isFinite(clip) ? clip : Infinity, Number.isFinite(video.duration) ? video.duration : Infinity);
        };
        return {
            /** A 'seeking' event: ours is expected; anyone else's (a person on the bar, a chapter link) starts over. */
            seeking() { syncSource(); if (ours) { ours = false; return; } restart(); },
            reset() { syncSource(); at = -1; since = 0; },
            tick() {
                syncSource();
                if (video.paused || video.ended || video.seeking) { at = -1; since = 0; return false; }
                ours = false;
                const t = video.currentTime;
                if (t !== at) {
                    // Progress is playback past the last step, never the step itself.
                    if (at >= 0 && t > at && (target < 0 || t > target + 0.5)) { nudges = 0; target = -1; }
                    at = t; since = now();
                    return false;
                }
                if (!since || now() - since < 2500 || nudges >= STALL_STEPS.length) return false;
                const to = stallTarget(video.buffered, t, STALL_STEPS[nudges]);
                if (to == null || to >= endOf() - 0.1) return false;
                nudges += 1; since = now(); target = to; ours = true;
                try { video.currentTime = to; } catch { ours = false; }
                return true;
            },
        };
    }

    function fmt(s) {
        if (!Number.isFinite(s) || s < 0) s = 0;
        s = Math.floor(s);
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
    }
    function stored() {
        try { const v = JSON.parse(localStorage.getItem(VOLUME_KEY) || 'null'); return v && Number.isFinite(v.volume) ? v : null; } catch { return null; }
    }
    function store(video) {
        try { localStorage.setItem(VOLUME_KEY, JSON.stringify({ volume: video.volume, muted: video.muted })); } catch { /* private window */ }
    }
    function descriptionsStored() {
        try { return localStorage.getItem(DESCRIPTIONS_KEY) === 'on'; } catch { return false; }
    }
    function storeDescriptions(on) {
        try { localStorage.setItem(DESCRIPTIONS_KEY, on ? 'on' : 'off'); } catch { /* private window */ }
    }
    // The saved choice is Off, a { lang, label } of strings, or a plain name (a track without language or label, and the
    // legacy value). Anything else (empty, '{}', wrong types, other JSON) is no choice: the tracks keep their defaults
    // rather than captions being turned on for a value nobody chose (AI-MEDIA-01).
    function captionLangStored() {
        try {
            const stored = localStorage.getItem(CAPTION_LANG_KEY);
            // Every check reads the trimmed value: text padded with spaces is still JSON (or Off), never a plain name.
            const raw = typeof stored === 'string' ? stored.trim() : '';
            if (!raw) return null;
            if (raw === 'off') return { off: true };
            if (raw[0] === '{') {
                const v = JSON.parse(raw);
                if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
                if (v.off === true) return { off: true };
                const lang = typeof v.lang === 'string' ? v.lang.trim() : '', label = typeof v.label === 'string' ? v.label.trim() : '';
                if ((v.lang != null && typeof v.lang !== 'string') || (v.label != null && typeof v.label !== 'string') || (!lang && !label)) return null;
                return { lang, label };
            }
            if (/^[["]|^(?:null|undefined|true|false|-?\d+(?:\.\d+)?)$/.test(raw)) return null;
            return { lang: raw }; // a plain name
        } catch { return null; }
    }
    function storeCaptionLang(v) {
        try { localStorage.setItem(CAPTION_LANG_KEY, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* private window */ }
        storeCaptionPrefs(v);
    }
    // The one set of player choices (OVPlayerPrefs, player-prefs.js) when the page has loaded it: captions on/off and
    // the language are stored there too, so a signed-in viewer's choice follows them to the other sites, as the Live
    // overlay's already does (AI-MEDIA-01). This file never loads it: without it, the per-site key above is the only store.
    const playerPrefs = () => { const p = window.OVPlayerPrefs; return p && typeof p.get === 'function' && typeof p.set === 'function' ? p : null; };
    function storeCaptionPrefs(v) {
        const P = playerPrefs();
        if (!P) return;
        try {
            if (v === 'off') { P.set('captions', false); return; }
            const lang = v && typeof v === 'object' && typeof v.lang === 'string' ? v.lang.toLowerCase() : '';
            // A track with no usable language code (a label only) clears the synced language: the label stays in the
            // per-site key, which the read below falls back to.
            if (!lang || P.set('captionLang', lang) !== lang) P.set('captionLang', 'auto');
            P.set('captions', true);
        } catch { /* the per-site key still holds the choice */ }
    }
    /** The saved caption choice: a captions/captionLang the viewer set through OVPlayerPrefs (on any site) beats this
     *  site's older per-site copy; with neither set there, or no OVPlayerPrefs, the per-site key decides as before. */
    function captionChoiceStored() {
        const legacy = captionLangStored();
        const P = playerPrefs();
        if (!P) return legacy;
        try {
            const set = P._state ? P._state().v : null;
            if (!set || !('captions' in set || 'captionLang' in set)) return legacy;
            const caps = P.get('captions');
            if (caps === false) return { off: true };
            // An On the viewer set there (not the default) is kept even when no track has its language, or it names
            // none ('auto'): an older per-site Off must not leave this player dark (`on` → the nearest track).
            const on = 'captions' in set && caps === true;
            const lang = P.get('captionLang');
            if (typeof lang === 'string' && lang && lang !== 'auto') {
                const label = legacy && !legacy.off && typeof legacy.lang === 'string' && legacy.lang.toLowerCase() === lang ? legacy.label : '';
                return { lang, label: label || '', on };
            }
            if (legacy && !legacy.off) return on ? { ...legacy, on } : legacy;
            return on ? { on } : null;
        } catch { return legacy; }
    }
    function captionLangName(lang) {
        if (typeof lang !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(lang)) return lang || '';
        try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) || lang; } catch { return lang; }
    }
    function captionLabel(track) {
        if (track.label) return track.label;
        const named = captionLangName(track.language);
        return named || track.language || 'Captions';
    }
    function el(tag, cls, attrs) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
        return e;
    }
    function button(cls, label, icon) {
        const b = el('button', `ov-player-btn ${cls}`, { type: 'button', 'aria-label': label, title: label });
        b.innerHTML = icon;
        return b;
    }
    /** Whether this browser lets a page set a media element's volume (an iPhone's Safari does not: only muted). */
    function volumeSettable(video) {
        const was = video.volume;
        try {
            video.volume = was > 0.5 ? was - 0.1 : was + 0.1;
            const ok = Math.abs(video.volume - was) > 0.01;
            video.volume = was;
            return ok;
        } catch { return false; }
    }
    // Content Credentials checks run separately from playback and report poster hash checks.
    let credentialsApi = null;
    const loadCredentials = () => {
        if (credentialsApi) return credentialsApi;
        credentialsApi = (async () => {
            try {
                if (!SCRIPT_SRC) return null;
                const url = new URL('credentials.js', SCRIPT_SRC);
                url.searchParams.set('v', CREDENTIALS_REV['credentials.js']);
                await import(url.href);
                return window.OpenVibeCredentials || null;
            } catch { return null; }
        })();
        return credentialsApi;
    };
    const MAX_POSTER_BYTES = 4_000_000;
    const POSTER_CHECK_TIMEOUT_MS = 3500;
    async function readPoster(url, mediaOriginal) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), POSTER_CHECK_TIMEOUT_MS);
        try {
            const response = await fetch(url.href, {
                mode: mediaOriginal ? 'cors' : 'same-origin',
                credentials: mediaOriginal ? 'omit' : 'same-origin', redirect: 'error',
                cache: 'force-cache', signal: controller.signal,
            });
            if (!response.ok || !response.body || Number(response.headers.get('content-length')) > MAX_POSTER_BYTES) return null;
            const reader = response.body.getReader();
            const chunks = [];
            let size = 0;
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    size += value.byteLength;
                    if (size > MAX_POSTER_BYTES) return null;
                    chunks.push(value);
                }
            } finally {
                reader.releaseLock();
            }

            const bytes = new Uint8Array(size);
            let offset = 0;
            for (const chunk of chunks) {
                bytes.set(chunk, offset);
                offset += chunk.byteLength;
            }
            return bytes;
        } finally {
            clearTimeout(timer);
            controller.abort();
        }
    }
    async function posterCredentials(video, poster, thumb, isCurrent) {
        try {
            const url = new URL(poster, document.baseURI || SCRIPT_SRC || undefined);
            if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
            const mediaOriginal = url.origin !== window.location.origin;
            if (mediaOriginal) {
                // Video's watch surfaces opt into their paired Media sizes with data-ovv-video.
                // Only a matching pair naming a stored recording or clip JPEG authorizes the original.
                if (window.location.origin !== 'https://openvibe.video' || !video.hasAttribute('data-ovv-video') ||
                    url.origin !== 'https://openvibe.media' || url.hash || url.search !== '?w=1280&fmt=webp' ||
                    !/^\/t\/(?:vod|clip)-\d+-\d+(?:-[a-f0-9]{6})?\.jpg$/.test(url.pathname) ||
                    thumb !== `${url.origin}${url.pathname}?w=32&fmt=webp`) return null;
                url.search = '';
            }
            const api = await loadCredentials();
            if (!api || typeof fetch !== 'function' || !isCurrent()) return null;
            const bytes = await readPoster(url, mediaOriginal);
            if (!bytes || !isCurrent()) return null;
            const result = await api.verifyCredentials(bytes);
            return { status: result.status, mediaOriginal };
        } catch { return null; } // A failed lookup leaves the playback controls available.
    }
    const captionTracks = (video) => Array.from(video.textTracks || []).filter((t) => t.kind === 'captions' || t.kind === 'subtitles');
    const captionTrack = (video) => {
        const tracks = captionTracks(video);
        return tracks.find((t) => t.mode === 'showing') || tracks[0] || null;
    };
    const descriptionTrack = (video) => Array.from(video.textTracks || []).find((t) => t.kind === 'descriptions') || null;
    const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

    /** Can this browser speak a description aloud? (Speech synthesis is optional; the cue text still shows without it.) */
    function canSpeak() {
        return typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
    }
    /** Say one description cue at a time: a new cue replaces the old one instead of queueing behind it. */
    function speakDescription(text) {
        if (!text || !canSpeak()) return;
        try {
            speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(String(text).replace(/\s+/g, ' ').trim());
            u.lang = 'en';
            u.rate = 1;
            speechSynthesis.speak(u);
        } catch { /* a browser that refuses speech (no voices, autoplay rule) still shows the text */ }
    }
    function stopDescriptionSpeech() {
        if (!canSpeak()) return;
        try { speechSynthesis.cancel(); } catch { /* nothing queued */ }
    }

    // The media volume keys, where the browser passes them to the page (UI Events key names, and the older ones).
    const VOLUME_KEYS = /^(AudioVolume(Up|Down|Mute)|Volume(Up|Down|Mute))$/;
    let current = null;   // the player last played or touched: the one the page-wide keys drive
    function volumeKey(api, k) {
        const v = api.video;
        if (/Mute$/.test(k)) api.toggleMute();
        else if (/Up$/.test(k)) { if (v.muted) api.unmute(); else api.setVolume(v.volume + 0.1); }
        else api.setVolume(v.volume - 0.1);
    }
    document.addEventListener('keydown', (e) => {
        if (!current || !VOLUME_KEYS.test(e.key) || current.root.contains(e.target)) return;
        const t = e.target && e.target.tagName;
        if (t === 'INPUT' || t === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
        volumeKey(current, e.key);
    });

    /** An image, asked for with CORS so its pixels can be read; without CORS it still loads, only unread. */
    function loadImage(src, done) {
        if (typeof Image !== 'function') return;
        const img = new Image();
        img.decoding = 'async';
        img.crossOrigin = 'anonymous';
        img.onload = () => done(img);
        img.onerror = () => { if (!img.crossOrigin) return; img.crossOrigin = null; img.removeAttribute('crossorigin'); img.src = src; };
        img.src = src;
    }

    /** The average colour of a loaded image (a preview or a poster), when the browser lets the page read it. */
    function averageColor(img, done) {
        try {
            const c = document.createElement('canvas'); c.width = 8; c.height = 8;
            const g = c.getContext('2d');
            g.drawImage(img, 0, 0, 8, 8);
            const d = g.getImageData(0, 0, 8, 8).data;
            let r = 0, gr = 0, b = 0;
            for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; b += d[i + 2]; }
            const n = d.length / 4;
            done(`rgb(${Math.round(r / n)}, ${Math.round(gr / n)}, ${Math.round(b / n)})`);
        } catch { /* a poster from another origin without CORS: the default stays */ }
    }

    /**
     * The ambient glow: two small canvases behind the player, painted from the video every 0.7 s while it plays and is
     * on screen, blurred and crossfaded by player.css. A cross-origin video taints a canvas, which can still be shown.
     */
    function glow(root, video) {
        const reduce = document.documentElement.getAttribute('data-ov-motion') === 'off';   // a slow colour fade moves nothing: Calm keeps it
        const saver = dataSaver(typeof navigator !== 'undefined' && navigator.connection);
        const probe = document.createElement('canvas');
        if (reduce || saver || typeof probe.getContext !== 'function' || !probe.getContext('2d')) return null;
        const wrap = el('div', 'ov-player-ambient', { 'aria-hidden': 'true' });
        const a = el('canvas'), b = el('canvas');
        [a, b].forEach((c) => { c.width = 32; c.height = 18; });
        wrap.append(a, b);
        root.parentNode.insertBefore(wrap, root);
        root.parentNode.classList.add('ov-player-host');
        let front = a, timer = 0, visible = true;
        const paint = (src) => {
            const back = front === a ? b : a;
            try { back.getContext('2d').drawImage(src, 0, 0, back.width, back.height); } catch { return; }
            back.classList.add('is-front'); front.classList.remove('is-front'); front = back;
        };
        if (typeof IntersectionObserver === 'function') new IntersectionObserver((es) => { visible = es[0].isIntersecting; }).observe(root);
        return {
            still(img) { paint(img); wrap.classList.add('is-on'); },
            start() { clearInterval(timer); wrap.classList.add('is-on'); timer = setInterval(() => { if (visible && !document.hidden && video.readyState >= 2) paint(video); }, 700); },
            stop() { clearInterval(timer); },
        };
    }

    /** Lock screen, headset and notification controls (Media Session) for the player that is playing. */
    function session(api, options) {
        const ms = typeof navigator !== 'undefined' && navigator.mediaSession;
        if (!ms) return;
        try {
            const v = api.video;
            const art = v.getAttribute('poster');
            if (typeof MediaMetadata === 'function') ms.metadata = new MediaMetadata({ title: options.title || v.getAttribute('data-ov-title') || v.getAttribute('aria-label') || document.title, artist: options.artist || v.getAttribute('data-ov-artist') || '', artwork: art ? [{ src: art }] : [] });
            ms.setActionHandler('play', () => api.toggle());
            ms.setActionHandler('pause', () => api.toggle());
            ms.setActionHandler('seekbackward', () => api.skip(-10));
            ms.setActionHandler('seekforward', () => api.skip(10));
            ms.setActionHandler('seekto', (d) => { if (d && Number.isFinite(d.seekTime)) api.seek(d.seekTime); });
        } catch { /* an action this browser does not know */ }
    }

    // Startup policy is shared with pages that own their HLS attachment. Unknown connections use the fast policy.
    const nav = typeof navigator === 'undefined' ? {} : navigator;
    let battery = null;
    if (nav.getBattery) Promise.resolve().then(() => nav.getBattery()).then((b) => { battery = b; }).catch(() => {});
    // The person's Data choice (html[data-ov-data], theme-loader.js; plan 215): Saver acts as Save-Data, Full ignores it.
    function dataSaver(connection) {
        const pick = typeof document !== 'undefined' && document.documentElement ? document.documentElement.getAttribute('data-ov-data') : '';
        return pick === 'saver' || (pick !== 'full' && !!(connection && connection.saveData));
    }
    function playbackPolicy(connection = nav.connection || {}, power = battery) {
        const slow = dataSaver(connection) || /^(slow-)?2g$/.test(connection.effectiveType || '');
        const limited = slow || connection.effectiveType === '3g';
        const lowBattery = !!power && !power.charging && power.level <= 0.2;
        return {
            preload: slow ? 'none' : limited ? 'metadata' : 'auto',
            warm: !limited && !lowBattery,
            hls: { startLevel: 0, maxBufferLength: lowBattery ? 15 : limited ? 30 : 60,
                maxMaxBufferLength: lowBattery ? 30 : limited ? 60 : 120,
                backBufferLength: lowBattery || slow ? 0 : limited ? 15 : 30 },
        };
    }
    /** Attach using the page's Hls constructor; native HLS keeps the same connection-aware preload. */
    function attachHls(video, Hls, url, options = {}) {
        const policy = playbackPolicy();
        video.preload = policy.preload;
        if (!Hls || !Hls.isSupported()) {
            if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url;
            return null;
        }
        const { gapRetryMs = 1500, ...hlsOptions } = options;
        const hls = new Hls({ ...hlsOptions, ...policy.hls, autoStartLoad: policy.preload === 'auto' });
        // The stream this video plays: hls.js gives the <video> a new blob: URL on every attach and recovery, so the
        // caption choice tells videos apart by this instead (the same stream is the same video).
        video._ovHlsSource = url;
        let loading = policy.preload === 'auto';
        const start = () => { if (!loading) { loading = true; hls.startLoad(); } };
        const update = () => {
            video.preload = playbackPolicy().preload;
            Object.assign(hls.config, playbackPolicy().hls);
            if (video.paused && video.preload !== 'auto' && loading) { hls.stopLoad(); loading = false; }
        };
        video.addEventListener('play', start);
        if (nav.connection && nav.connection.addEventListener) nav.connection.addEventListener('change', update);
        // getBattery is optional and async; register only while this attachment is alive.
        let disposed = false, power = null;
        if (nav.getBattery) Promise.resolve().then(() => nav.getBattery()).then((b) => {
            if (disposed) return;
            power = battery = b; update();
            b.addEventListener('levelchange', update); b.addEventListener('chargingchange', update);
        }).catch(() => {});
        // Fatal-error recovery (continuity): a dropped part or network change must not
        // end the broadcast in the player. Before the manifest parses, startLoad()
        // alone never re-requests it, so the manifest itself is retried via
        // loadSource; after that, network fatals reload with backoff and one media
        // fatal recovers in place. Budgets are CONSECUTIVE failures: only actual
        // playback ('playing') refunds them -- a fragment that downloads but never
        // decodes must not reset the budget forever. Exhaustion destroys and
        // surfaces through the error card, whose retry rebuilds this attachment.
        const MAX_MANIFEST_RETRIES = 4, MAX_NET_RETRIES = 5;
        let manifestRetries = 0, netRetries = 0, mediaRetries = 0, netTimer = null, manifestParsed = false;
        const backoff = (n) => Math.min(8000, gapRetryMs * Math.pow(2, Math.min(3, n)));
        const terminal = () => {
            hls.destroy();
            try { video.dispatchEvent(new window.Event('error')); } catch { /* no enhance card watching */ }
        };
        hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (!data || !data.fatal || disposed) return;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                if (netTimer) return;
                if (!manifestParsed) {
                    if (manifestRetries++ >= MAX_MANIFEST_RETRIES) { terminal(); return; }
                    netTimer = setTimeout(() => { netTimer = null; if (!disposed) hls.loadSource(url); }, backoff(manifestRetries - 1));
                } else {
                    if (netRetries++ >= MAX_NET_RETRIES) { terminal(); return; }
                    netTimer = setTimeout(() => { netTimer = null; if (!disposed) hls.startLoad(); }, backoff(netRetries - 1));
                }
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries++ < 1) {
                hls.recoverMediaError();
            } else {
                terminal();
            }
        });
        hls.on(Hls.Events.MANIFEST_PARSED, () => { manifestParsed = true; });
        const resetRetries = () => { manifestRetries = 0; netRetries = 0; mediaRetries = 0; };
        video.addEventListener('playing', resetRetries);
        // The error card's retry rebuilds the whole attachment: a destroyed
        // instance cannot be revived by loadSource alone.
        video._ovHlsRetry = () => {
            try { hls.destroy(); } catch { /* already gone */ }
            attachHls(video, Hls, url, options);
        };
        hls.on(Hls.Events.DESTROYING, () => {
            if (video._ovHlsSource === url) video._ovHlsSource = null;
            disposed = true; if (netTimer) { clearTimeout(netTimer); netTimer = null; } video.removeEventListener('play', start); video.removeEventListener('playing', resetRetries);
            if (nav.connection && nav.connection.removeEventListener) nav.connection.removeEventListener('change', update);
            if (power) { power.removeEventListener('levelchange', update); power.removeEventListener('chargingchange', update); }
        });
        hls.loadSource(url); hls.attachMedia(video);
        if (!video.paused) start();
        return hls;
    }
    // Warm only explicit public HLS card sources, at most 20 per minute and 2 MiB per card. No whole-file prefetch.
    const warmed = new Map();
    async function warmHls(url, signal) {
        if (!playbackPolicy().warm || typeof fetch !== 'function') return false;
        const now = Date.now();
        for (const [key, at] of warmed) if (now - at >= 60000) warmed.delete(key);
        const safe = (value, base) => {
            const u = new URL(value, base || undefined);
            if (!/^https?:$/.test(u.protocol) || u.username || u.password || /(?:sig|token|key|exp|signature)/i.test(u.search)) throw new Error('Only public playlists are warmed');
            return u.href;
        };
        let source;
        try { source = safe(url, document.baseURI); } catch { return false; }
        if (warmed.has(source) || warmed.size >= 20) return false;
        warmed.set(source, now);
        let remaining = 2 * 1024 * 1024;
        const read = async (u, manifest = false) => {
            const response = await fetch(u, { signal, credentials: 'same-origin', cache: 'force-cache' });
            if (!response.ok || !response.body) throw new Error('Not cacheable');
            const reader = response.body.getReader(), chunks = [];
            let size = 0;
            try {
                for (;;) {
                    const { done, value } = await reader.read(); if (done) break;
                    size += value.byteLength; remaining -= value.byteLength;
                    if (remaining < 0 || (manifest && size > 65536)) throw new Error('Warm budget');
                    if (manifest) chunks.push(value);
                }
            } finally { await reader.cancel().catch(() => {}); }
            if (!manifest) return '';
            const bytes = new Uint8Array(size); let offset = 0;
            for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
            return new TextDecoder().decode(bytes);
        };
        try {
            let body = await read(source, true);
            if (!body.startsWith('#EXTM3U') || /#EXT-X-(?:KEY|SESSION-KEY):|BYTERANGE[=:]/.test(body)) return false;
            if (body.includes('#EXT-X-STREAM-INF:')) {
                const lines = body.split(/\r?\n/), variants = [];
                lines.forEach((line, i) => {
                    if (line.startsWith('#EXT-X-STREAM-INF:') && lines[i + 1] && !lines[i + 1].startsWith('#'))
                        variants.push({ bandwidth: Number((line.match(/(?:^|,)BANDWIDTH=(\d+)/) || line.match(/:BANDWIDTH=(\d+)/) || [])[1]) || Infinity, uri: lines[i + 1] });
                });
                variants.sort((a, b) => a.bandwidth - b.bandwidth);
                if (!variants.length) return false;
                source = safe(variants[0].uri, source); body = await read(source, true);
            }
            // Live playlists, encrypted media and byte-range playlists need their player's own loader.
            if (!body.includes('#EXT-X-ENDLIST') || /#EXT-X-(?:KEY|SESSION-KEY):|BYTERANGE[=:]/.test(body)) return false;
            const init = body.match(/#EXT-X-MAP:URI="([^"]+)"/);
            const segment = body.split(/\r?\n/).find((line) => line && !line.startsWith('#'));
            if (init) await read(safe(init[1], source));
            if (segment) await read(safe(segment, source));
            return !!segment;
        } catch { return false; }
    }
    function warmCards(scope = document) {
        scope.querySelectorAll('[data-ov-player-hls]').forEach((card) => {
            if (card.__ovWarm) return; card.__ovWarm = true;
            let controller = null, timer = null;
            const cancel = () => { clearTimeout(timer); if (controller) controller.abort(); };
            const begin = () => {
                cancel();
                if (!playbackPolicy().warm || typeof AbortController !== 'function') return;
                controller = new AbortController();
                timer = setTimeout(() => warmHls(card.getAttribute('data-ov-player-hls'), controller.signal), 120);
            };
            card.addEventListener('pointerenter', begin); card.addEventListener('focusin', begin);
            card.addEventListener('pointerleave', cancel); card.addEventListener('focusout', cancel);
        });
    }

    function enhance(video, options = {}) {
        if (!video || video.__ovPlayer) return video && video.__ovPlayer;
        video.preload = playbackPolicy().preload;
        const idleMs = options.idleMs || 2500;
        const root = el('div', 'ov-player is-paused is-start', { tabindex: '0', role: 'region', 'aria-label': options.label || video.getAttribute('aria-label') || 'Video player' });
        video.parentNode.insertBefore(root, video);
        root.appendChild(video);
        video.controls = false;
        video.removeAttribute('controls');
        video.classList.add('ov-player-video');
        // Loading: the average colour now, a tiny blurred preview, then the poster, then the first frame.
        const color = video.getAttribute('data-ov-color');
        if (/^#[0-9a-f]{3,8}$/i.test(color || '')) root.style.setProperty('--ovp-bg', color);
        const thumb = video.getAttribute('data-ov-thumb');
        const placeholder = el('div', 'ov-player-placeholder', { 'aria-hidden': 'true' });
        if (/^(data:image\/|https:\/\/)/.test(thumb || '')) {
            placeholder.style.backgroundImage = `url("${thumb.replace(/"/g, '%22')}")`;
            root.classList.add('has-thumb');
            // No colour given: the preview's average, which arrives first (a few hundred bytes).
            if (!/^#[0-9a-f]{3,8}$/i.test(color || '')) loadImage(thumb, (img) => averageColor(img, (c) => root.style.setProperty('--ovp-bg', c)));
        }
        const posterLayer = el('div', 'ov-player-poster', { 'aria-hidden': 'true' });
        // An audio-only recording (a browser broadcast with no camera; plan R4, 2026-11-01): no picture track, so the
        // video element would be a black box. The cover shows the streamer's face (data-ov-avatar, else the poster)
        // over a soft blur of it, and says "Audio only". Filled once the metadata says there is no picture.
        const audioLayer = el('div', 'ov-player-audio', { 'aria-hidden': 'true' });
        root.insertBefore(placeholder, video);
        root.insertBefore(posterLayer, video);
        root.insertBefore(audioLayer, video);
        // A real held frame (continuity): emptied clears the decoded picture, so a
        // CSS flag alone would show a black box after a source replacement. Capture
        // the last decoded frame (throttled, size-capped; a cross-origin taint just
        // skips) and hold it on the poster layer across the gap; with no capturable
        // frame the placeholder fallback stands instead.
        let frameUrl = null, lastCapture = -10, captureAt = null, heldPoster = null;
        const captureFrame = () => {
            try {
                if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
                const scale = Math.min(1, 640 / video.videoWidth);
                const c = document.createElement('canvas');
                c.width = Math.max(1, Math.round(video.videoWidth * scale));
                c.height = Math.max(1, Math.round(video.videoHeight * scale));
                c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
                frameUrl = c.toDataURL('image/jpeg', 0.8);
                captureAt = video.currentTime || 0;
            } catch { frameUrl = null; captureAt = null; }
        };
        const releaseHeldFrame = () => {
            if (!heldPoster) return;
            posterLayer.style.backgroundImage = heldPoster.bg;
            if (!heldPoster.cls) root.classList.remove('has-poster');
            heldPoster = null;
        };
        const holdFrame = () => {
            captureFrame();
            if (!frameUrl) { root.classList.remove('has-frame'); return; }
            heldPoster = { bg: posterLayer.style.backgroundImage || '', cls: root.classList.contains('has-poster') };
            posterLayer.style.backgroundImage = `url("${frameUrl}")`;
            root.classList.add('has-poster');
        };
        const shown = () => { releaseHeldFrame(); root.classList.add('has-frame'); };
        const armShown = () => {
            if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(shown);
            else if (video.readyState >= 2) shown();
            else video.addEventListener('loadeddata', shown, { once: true });
        };
        armShown();
        video.addEventListener('emptied', () => {
            if (gapHoldWanted()) holdFrame();
            else root.classList.remove('has-frame');
            armShown();
        });
        video.addEventListener('timeupdate', () => {
            if ((video.currentTime || 0) - lastCapture >= 1) { lastCapture = video.currentTime || 0; captureFrame(); }
        });
        video.addEventListener('pause', () => captureFrame());
        // A new source (or a backward seek) invalidates the captured frame: it
        // belongs to the previous source/position and must never pose as this one.
        const dropCapturedFrame = () => { frameUrl = null; captureAt = null; lastCapture = -10; releaseHeldFrame(); };
        // Chromium fires emptied BEFORE loadstart on a source switch: emptied may
        // hold the old source's frame, and loadstart (the new source definitively
        // has no decoded frame yet) must then clear the frame state entirely or
        // the player sits blank -- has-frame with nothing decoded, poster and
        // placeholder both hidden -- while the next source loads.
        video.addEventListener('loadstart', () => { dropCapturedFrame(); root.classList.remove('has-frame'); });
        video.addEventListener('seeking', () => { if (captureAt != null && (video.currentTime || 0) < captureAt) dropCapturedFrame(); });

        // ── Build ────────────────────────────────────────────
        const big = button('ov-player-big', 'Play', ICON.play);
        const spinner = el('div', 'ov-player-spinner', { 'aria-hidden': 'true' });
        const message = el('div', 'ov-player-message', { role: 'status' });
        const bar = el('div', 'ov-player-bar');
        const scrub = el('div', 'ov-player-scrub', { role: 'slider', tabindex: '0', 'aria-label': 'Seek', 'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0', 'aria-valuetext': '0:00 of 0:00' });
        const track = el('div', 'ov-player-track');
        const buffered = el('div', 'ov-player-buffered');
        const played = el('div', 'ov-player-played');
        const hover = el('div', 'ov-player-hover', { 'aria-hidden': 'true' });
        track.append(buffered, played);
        scrub.append(track, hover);
        const row = el('div', 'ov-player-row');
        const playBtn = button('ov-player-play', 'Play (k)', ICON.play);
        const volWrap = el('div', 'ov-player-volume');
        const muteBtn = button('ov-player-mute', 'Mute (m)', ICON.volume);
        const volSlider = el('input', 'ov-player-volume-slider', { type: 'range', min: '0', max: '1', step: '0.05', 'aria-label': 'Volume' });
        volWrap.append(muteBtn, volSlider);
        const time = el('div', 'ov-player-time', { 'aria-hidden': 'true' });
        const spacer = el('div', 'ov-player-spacer');
        // Audio description: a text button ("AD") because the letters say what it does in every language's player,
        // and a screen reader hears the full label and whether it is on (aria-pressed).
        const adBtn = el('button', 'ov-player-btn ov-player-ad', { type: 'button', 'aria-label': 'Audio description (d)', title: 'Audio description (d)', 'aria-pressed': 'false', hidden: '' });
        adBtn.textContent = 'AD';
        const ccBtn = button('ov-player-cc', 'Captions (c)', ICON.cc);
        const speedBtn = el('button', 'ov-player-btn ov-player-speed', { type: 'button', 'aria-label': 'Playback speed: 1×', title: 'Playback speed' });
        speedBtn.textContent = '1×';
        const pipBtn = button('ov-player-pip', 'Picture in picture', ICON.pip);
        const fullBtn = button('ov-player-full', 'Fullscreen (f)', ICON.full);
        row.append(playBtn, volWrap, time, spacer, adBtn, ccBtn, speedBtn, pipBtn, fullBtn);
        bar.append(scrub, row);
        const unmute = el('button', 'ov-player-unmute', { type: 'button', hidden: '' });
        unmute.innerHTML = `${ICON.muted}<span>Tap for sound</span>`;
        const flash = el('div', 'ov-player-flash', { 'aria-hidden': 'true' });
        // The active description, shown over the picture and given to assistive tech when this browser cannot speak.
        const adLine = el('div', 'ov-player-ad-line', { role: 'status', 'aria-live': canSpeak() ? 'off' : 'polite' });
        const credChip = el('div', 'ov-player-cred', { role: 'status', hidden: '' });
        root.append(spinner, big, message, unmute, flash, adLine, credChip, bar);
        const ambient = video.hasAttribute('data-ov-ambient') || options.ambient ? glow(root, video) : null;
        const poster = video.getAttribute('poster');
        const posterSource = video.getAttribute('src');
        const watchPlaylist = video.getAttribute('data-ovv-hls');
        const videoWatch = video.hasAttribute('data-ovv-video');
        let posterCheckEnded = false;
        const samePosterSource = () => {
            const src = video.getAttribute('src');
            if (video.getAttribute('data-ovv-hls') !== watchPlaylist) return false;
            // Video can switch from the original file to native or hls.js playback before Play.
            // Both transport URLs still describe the same watch page and original poster.
            return src === posterSource || (videoWatch && watchPlaylist && (src === watchPlaylist || /^blob:/.test(src || '')));
        };
        const samePoster = () => video.isConnected && video.getAttribute('poster') === poster;
        const posterCheckCurrent = () => !posterCheckEnded && video.paused && samePoster() && samePosterSource() &&
            video.getAttribute('data-ov-thumb') === thumb &&
            video.hasAttribute('data-ovv-video') === videoWatch;
        if (poster) loadImage(poster, async (img) => {
            if (!samePoster()) return;
            posterLayer.style.backgroundImage = `url("${poster.replace(/"/g, '%22')}")`;
            root.classList.add('has-poster');
            if (!color && !thumb) averageColor(img, (c) => root.style.setProperty('--ovp-bg', c));
            if (ambient) ambient.still(img);
            if (!posterCheckCurrent()) return;
            const result = await posterCredentials(video, poster, thumb, posterCheckCurrent);
            if (!result || !posterCheckCurrent()) return;
            const subject = result.mediaOriginal ? 'Original poster' : 'Poster';
            if (result.status === 'hashes-match') {
                credChip.textContent = result.mediaOriginal ? 'Original poster hashes match · signature unchecked' : 'Hashes match · signature unchecked';
                credChip.title = `The ${subject.toLowerCase()} and supported assertion hashes match the manifest. Signature and signer are unverified.`;
            } else if (result.status === 'invalid') {
                credChip.textContent = result.mediaOriginal ? 'Original poster credential check failed' : 'Credential check failed';
                credChip.title = `The ${subject.toLowerCase()} carries a Content Credentials manifest, but its checks failed in your browser.`;
                credChip.classList.add('is-invalid');
            } else {
                return;
            }
            credChip.setAttribute('aria-label', credChip.title);
            credChip.hidden = false;
        });
        function endPosterCheck() {
            posterCheckEnded = true;
            credChip.hidden = true;
        }
        video.addEventListener('play', endPosterCheck, { once: true });
        if (poster && typeof MutationObserver === 'function') {
            const posterObserver = new MutationObserver((changes) => {
                if (posterCheckCurrent() && changes.every(({ attributeName }) => attributeName === 'src')) return;
                endPosterCheck();
                posterObserver.disconnect();
            });
            posterObserver.observe(video, { attributes: true, attributeFilter: ['poster', 'data-ov-thumb', 'data-ovv-video', 'data-ovv-hls', 'src'] });
            video.addEventListener('play', () => posterObserver.disconnect(), { once: true });
        }

        const pipOk = typeof document !== 'undefined' && document.pictureInPictureEnabled && !video.disablePictureInPicture;
        const comes = video.hasAttribute('data-ov-mini');
        if (!pipOk && !comes) pipBtn.hidden = true;
        if (comes) { pipBtn.setAttribute('aria-label', 'Keep watching while you browse'); pipBtn.title = 'Keep watching while you browse'; }
        const fsOk = !!(root.requestFullscreen || root.webkitRequestFullscreen || video.webkitEnterFullscreen);
        if (!fsOk) fullBtn.hidden = true;

        const saved = stored();
        if (saved && !video.hasAttribute('muted')) { video.volume = Math.min(1, Math.max(0, saved.volume)); video.muted = !!saved.muted; }
        // Muted by the page (autoplay) rather than by the viewer: the first tap or a volume key brings the sound in.
        let pageMuted = video.muted && (video.hasAttribute('muted') || video.autoplay || !saved || !saved.muted);
        if (volumeSettable(video)) root.classList.add('can-volume');
        // No sound track (a recording whose microphone never reached the recorder: VOD 5986, 2026-10-25). Only a browser
        // that can tell says so: Firefox (mozHasAudio), Chrome and Safari (no audio decoded after 2 s of decoded video,
        // which they count muted or not). A new source asks again.
        let silent = false;
        let soundKnown = false;
        let playedFrom = null;

        // ── State → UI ───────────────────────────────────────
        const duration = () => (Number.isFinite(video.duration) ? video.duration : 0);
        function paintTime() {
            const d = duration(), t = video.currentTime || 0;
            // The position, and the length in its own part (a phone shows the position alone: the scrubber has the length).
            const now = fmt(t), len = d ? fmt(d) : '';
            if (time.dataset.now !== now || time.dataset.len !== len) {
                time.dataset.now = now; time.dataset.len = len;
                const at = document.createElement('span'); at.textContent = now;
                if (len) { const of = document.createElement('span'); of.className = 'ov-player-dur'; of.textContent = ` / ${len}`; time.replaceChildren(at, of); } else time.replaceChildren(at);
            }
            played.style.width = d ? `${Math.min(100, (t / d) * 100)}%` : '0%';
            scrub.setAttribute('aria-valuemax', String(Math.floor(d)));
            scrub.setAttribute('aria-valuenow', String(Math.floor(t)));
            scrub.setAttribute('aria-valuetext', `${fmt(t)} of ${fmt(d)}`);
        }
        function paintBuffered() {
            const d = duration(), b = video.buffered;
            if (!d || !b || !b.length) { buffered.style.width = '0%'; return; }
            let end = 0;
            for (let i = 0; i < b.length; i++) if (b.start(i) <= video.currentTime + 0.5) end = Math.max(end, b.end(i));
            buffered.style.width = `${Math.min(100, (end / d) * 100)}%`;
        }
        function paintPlay() {
            const paused = video.paused || video.ended;
            root.classList.toggle('is-paused', paused);
            root.classList.toggle('is-ended', video.ended);
            playBtn.innerHTML = video.ended ? ICON.replay : paused ? ICON.play : ICON.pause;
            const label = video.ended ? 'Replay' : paused ? 'Play (k)' : 'Pause (k)';
            playBtn.setAttribute('aria-label', label); playBtn.title = label;
            big.innerHTML = video.ended ? ICON.replay : ICON.play;
            big.setAttribute('aria-label', video.ended ? 'Replay' : 'Play');
            if (paused) wake();
        }
        function paintVolume() {
            const v = video.muted ? 0 : video.volume;
            unmute.hidden = silent || !(video.muted && pageMuted && !video.paused);
            root.classList.toggle('is-muted', video.muted || v === 0);
            root.classList.toggle('is-silent', silent);
            muteBtn.innerHTML = silent || v === 0 ? ICON.muted : v < 0.5 ? ICON.low : ICON.volume;
            const label = silent ? 'No sound in this video' : video.muted || v === 0 ? 'Unmute (m)' : 'Mute (m)';
            muteBtn.setAttribute('aria-label', label); muteBtn.title = label;
            volSlider.value = String(v);
            volSlider.style.setProperty('--ovp-fill', `${v * 100}%`);
        }
        // Caption language (media-brain): with several caption tracks (source +
        // translations), CC opens a small sheet instead of a blind toggle; the
        // choice is remembered per viewer and applied to every player.
        let capMenu = null;
        // A choice made in THIS player holds for the video it was made on, and saved prefs never override it there, not
        // even when a late track arrives. The video is its source, not its tracks: a page that moves to its next video in
        // the same <video> (new source, new or reused tracks) gets the saved choice again, so captions turned off stay
        // off (and on stay on) from one video to the next; a retry or an HLS recovery (a new blob: URL for the same
        // stream) is still the same video (AI-MEDIA-01).
        const captionItemOf = () => {
            const attr = video.getAttribute('src');
            const s = String((attr ? video.src || attr : video.currentSrc) || '');
            return /^blob:/i.test(s) && video._ovHlsSource ? String(video._ovHlsSource) : s;
        };
        let captionItem = captionItemOf();
        let captionPicked = false;
        /** Notice a new video: the local pick ends and an open menu (the old video's tracks) closes. True when it moved. */
        function syncCaptionItem() {
            const next = captionItemOf();
            // The source can read empty for a moment while it switches; the first source a player gets is no switch.
            if (!next || next === captionItem) return false;
            const first = !captionItem;
            captionItem = next;
            if (first) return false;
            captionPicked = false;
            closeCaptionMenu();
            return true;
        }
        const markCaptionPick = () => { syncCaptionItem(); captionPicked = true; };
        function applyCaptionPreference() {
            syncCaptionItem();
            if (captionPicked) return;
            // An attached overlay owns caption state (it hides/shows tracks itself):
            // restoring the saved language here would turn captions back on after
            // the overlay hid them — duplicate captions, or text left visible after Off.
            if (ccBtn.hasAttribute('data-ov-caption-options')) return;
            const pref = captionChoiceStored();
            if (!pref) return;
            const tracks = captionTracks(video);
            if (!tracks.length) return;
            if (pref.off) { for (const t of tracks) t.mode = 'hidden'; return; }
            const langEq = (t) => pref.lang && t.language && t.language.toLowerCase() === String(pref.lang).toLowerCase();
            const labelEq = (t) => pref.label && t.label && t.label.toLowerCase() === String(pref.label).toLowerCase();
            const match = tracks.find((t) => langEq(t) && labelEq(t))
                || tracks.find((t) => langEq(t))
                || tracks.find((t) => labelEq(t))
                || tracks.find((t) => pref.lang && t.label && t.label.toLowerCase() === String(pref.lang).toLowerCase())
                // Captions are on in a language this video lacks (the next video, or a synced language): they stay on,
                // with the track already showing, else the nearest one (same base language), else the first, rather
                // than dropping to off. A language held in OVPlayerPrefs without an On the viewer set there
                // (`on: false`) turns nothing on.
                || (pref.on !== false
                    ? tracks.find((t) => t.mode === 'showing')
                        || tracks.find((t) => pref.lang && t.language && t.language.toLowerCase().split('-')[0] === String(pref.lang).toLowerCase().split('-')[0])
                        || tracks[0]
                    : null);
            if (!match) return;
            for (const t of tracks) t.mode = t === match ? 'showing' : 'hidden';
        }
        function closeCaptionMenu() {
            if (capMenu) { capMenu.remove(); capMenu = null; }
            ccBtn.setAttribute('aria-expanded', 'false');
        }
        function openCaptionMenu() {
            closeCaptionMenu();
            syncCaptionItem();
            const tracks = captionTracks(video);
            const menu = capMenu = el('div', 'ov-player-capmenu', { role: 'menu', 'aria-label': 'Caption language' });
            const item = (label, active, pick) => {
                const b = el('button', 'ov-player-capitem', { type: 'button', role: 'menuitemradio', 'aria-checked': active ? 'true' : 'false' });
                const check = el('span', 'ov-player-capcheck'); check.textContent = active ? '\u2713' : '';
                const text = el('span'); text.textContent = label;
                b.append(check, text);
                b.addEventListener('click', () => {
                    // Only the open menu of the current video acts: a menu left from the previous video chooses nothing.
                    syncCaptionItem();
                    if (capMenu !== menu) return;
                    pick(); closeCaptionMenu(); paintCaptions(); ccBtn.focus();
                });
                return b;
            };
            const showing = tracks.find((t) => t.mode === 'showing') || null;
            // A pick sets every caption track the video has now, a late one included.
            menu.appendChild(item('Off', !showing, () => { markCaptionPick(); for (const t of captionTracks(video)) t.mode = 'hidden'; storeCaptionLang('off'); }));
            for (const t of tracks) {
                menu.appendChild(item(captionLabel(t), t === showing, () => {
                    markCaptionPick();
                    for (const o of captionTracks(video)) o.mode = o === t ? 'showing' : 'hidden';
                    storeCaptionLang(t.language || t.label ? { lang: t.language || '', label: t.label || '' } : captionLabel(t));
                }));
            }
            menu.appendChild(item('Close', false, () => {}));
            root.appendChild(menu);
            ccBtn.setAttribute('aria-expanded', 'true');
            // Short player: above the controls there is not room for one full
            // option, so anchor from the top instead of squeezing (390x78 left a
            // 12px menu). The list scrolls; one option is always readable.
            const rootH = root.clientHeight || 0;
            if (rootH && rootH < 200) {
                capMenu.style.bottom = 'auto';
                capMenu.style.top = '8px';
                capMenu.style.maxHeight = `${Math.max(52, rootH - 16)}px`;
            }
            const focusTarget = capMenu.querySelector('.ov-player-capitem[aria-checked="true"]') || capMenu.querySelector('.ov-player-capitem');
            if (focusTarget) focusTarget.focus();
        }
        function hideNativeCaptionTracks() {
            for (const t of captionTracks(video)) if (t.mode === 'showing') t.mode = 'hidden';
        }
        // The overlay's takeover is an attribute appearing on CC — with
        // pre-supplied tracks no track-change event follows, so watch for the
        // handoff itself and hide native cues the moment ownership changes
        // (real Chrome kept showing the saved native track under an Off overlay).
        const CaptionMO = typeof window !== 'undefined' ? window.MutationObserver : null;
        if (CaptionMO) {
            const captionOwnerObserver = new CaptionMO(() => {
                if (!video.isConnected) { captionOwnerObserver.disconnect(); return; }
                if (ccBtn.hasAttribute('data-ov-caption-options')) hideNativeCaptionTracks();
            });
            captionOwnerObserver.observe(ccBtn, { attributes: true, attributeFilter: ['data-ov-caption-options'] });
        }
        function paintCaptions() {
            const t = captionTrack(video);
            ccBtn.hidden = !captionTracks(video).length;
            if (ccBtn.hasAttribute('data-ov-caption-options')) {
                // The overlay owns captions: native cues must not render alongside
                // its own box (cues stay readable through the DOM for the overlay).
                hideNativeCaptionTracks();
                return;
            }
            ccBtn.classList.toggle('is-on', !!t && t.mode === 'showing');
            ccBtn.setAttribute('aria-pressed', t && t.mode === 'showing' ? 'true' : 'false');
        }
        // Audio description: the AD button only exists when the video has a descriptions track with cues. The track
        // loads in hidden mode so the button (and the stored preference) can be decided before anyone presses play.
        let describedText = null;
        function paintDescriptions() {
            const t = descriptionTrack(video);
            if (t && !t.__ovAdWatched && t.addEventListener) {
                t.__ovAdWatched = true;
                t.addEventListener('cuechange', paintDescriptionCue);
            }
            const empty = !!t && (t.readyState === 2 || t.readyState === 3) && !(t.cues && t.cues.length);
            adBtn.hidden = !t || empty;
            const on = !!t && t.mode === 'showing';
            adBtn.classList.toggle('is-on', on);
            adBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (!on && describedText) { describedText = null; adLine.textContent = ''; stopDescriptionSpeech(); }
        }
        function paintDescriptionCue() {
            const t = descriptionTrack(video);
            const cue = t && t.mode === 'showing' && t.activeCues && t.activeCues[0];
            const text = cue ? String(cue.text || '').replace(/\s+/g, ' ').trim() : '';
            if (text === describedText) return;
            describedText = text;
            adLine.textContent = text;
            if (text) speakDescription(text);
            else stopDescriptionSpeech();
        }
        /** The person's remembered choice, applied only when the video actually has descriptions. */
        function applyDescriptionsPreference() {
            const t = descriptionTrack(video);
            if (t && descriptionsStored()) t.mode = 'showing';
            paintDescriptions();
        }
        function paintSpeed() {
            const r = video.playbackRate || 1;
            speedBtn.textContent = `${r}×`;
            speedBtn.setAttribute('aria-label', `Playback speed: ${r}×`);
        }
        /** No picture track once the metadata is in: the audio cover, and no picture-in-picture (there is no picture). */
        function paintAudioOnly() {
            const audio = video.readyState >= 1 && !video.videoWidth && !video.videoHeight;
            root.classList.toggle('is-audio', audio);
            if (pipOk || comes) pipBtn.hidden = audio;
            if (!audio || audioLayer.firstChild) return;
            const src = [video.getAttribute('data-ov-avatar'), video.getAttribute('poster')].find((u) => /^(https:\/\/|\/(?!\/))/.test(u || ''));
            if (src) {
                const bg = el('img', 'ov-player-audio-bg', { src, alt: '', decoding: 'async' });
                const face = el('img', 'ov-player-audio-face', { src, alt: '', decoding: 'async' });
                audioLayer.append(bg, face);
            } else {
                audioLayer.append(el('span', 'ov-player-audio-glyph'));
                audioLayer.lastChild.innerHTML = ICON.volume;
            }
            const tag = el('span', 'ov-player-audio-tag');
            tag.textContent = 'Audio only';
            audioLayer.append(tag);
        }
        function paintFull() {
            const on = fullscreenElement() === root;
            root.classList.toggle('is-fullscreen', on);
            fullBtn.innerHTML = on ? ICON.exit : ICON.full;
            const label = on ? 'Exit fullscreen (f)' : 'Fullscreen (f)';
            fullBtn.setAttribute('aria-label', label); fullBtn.title = label;
        }

        // ── Idle: controls hide while playing and nothing moves ──
        let idleTimer = 0;
        // Keyboard focus in the bar keeps it up; a tapped button keeps focus too, but that is not keyboard use (the owner,
        // 12-05, on a phone: after tapping pause and play the controls "never go away").
        const keyboardInBar = () => { const a = document.activeElement; if (!a || !bar.contains(a)) return false; try { return a.matches(':focus-visible'); } catch { return true; } };
        // Captions sit above the bar while it shows and drop back when it hides: each caption cue's line moves up four
        // lines from the bottom (::cue cannot be moved, a cue's line can, in every browser).
        let captionsUp = null;
        function liftCaptions(up) {
            if (captionsUp === up) return;
            captionsUp = up;
            const t = captionTrack(video);
            const cues = t && t.cues;
            if (!cues) return;
            for (let i = 0; i < cues.length; i++) { try { cues[i].snapToLines = true; cues[i].line = up ? -4 : 'auto'; } catch { /* a cue that will not move */ } }
        }
        // The owner, 12-21: "too easy to accidentally seek … when the controls aren't visible … make it wait": the bar takes
        // presses only once it has finished fading in (its own transition time after shownAt); before that a press only
        // shows it.
        let shownAt = 0;
        function setIdle(on) {
            if (!on && root.classList.contains('is-idle')) shownAt = performance.now();
            root.classList.toggle('is-idle', on);
            liftCaptions(!on);
        }
        function wake() {
            setIdle(false);
            clearTimeout(idleTimer);
            // Not while the keyboard is in the bar or the pointer is scrubbing.
            if (!video.paused && !video.ended) idleTimer = setTimeout(() => { if (!video.paused && !keyboardInBar() && !dragging) setIdle(true); }, idleMs);
        }

        // ── Actions ──────────────────────────────────────────
        const api = {
            root, video,
            toggle() {
                if (video.paused || video.ended) { const p = video.play(); if (p && p.catch) p.catch(() => paintPlay()); } else video.pause();
            },
            seek(t) { const d = duration(); if (!d) return; video.currentTime = Math.min(d, Math.max(0, t)); paintTime(); },
            skip(s) { api.seek((video.currentTime || 0) + s); show(s < 0 ? ICON.back : ICON.fwd, `${s > 0 ? '+' : ''}${s} s`, s < 0 ? 'left' : 'right'); },
            setVolume(v) { pageMuted = false; video.volume = Math.min(1, Math.max(0, v)); video.muted = video.volume === 0; store(video); show(video.muted ? ICON.muted : video.volume < 0.5 ? ICON.low : ICON.volume, `${Math.round(video.volume * 100)}%`); },
            toggleMute() { pageMuted = false; if (video.muted && video.volume === 0) video.volume = 0.5; video.muted = !video.muted; store(video); },
            /** Sound on, at the remembered level (full when that was zero). */
            unmute() { pageMuted = false; if (video.volume === 0) video.volume = 1; video.muted = false; store(video); show(ICON.volume, `${Math.round(video.volume * 100)}%`); },
            toggleCaptions() {
                syncCaptionItem();
                const tracks = captionTracks(video);
                if (tracks.length > 1) { if (capMenu) closeCaptionMenu(); else openCaptionMenu(); return; }
                const t = tracks[0]; if (t) {
                    markCaptionPick();
                    t.mode = t.mode === 'showing' ? 'hidden' : 'showing';
                    if (t.mode === 'showing') storeCaptionLang(t.language || t.label ? { lang: t.language || '', label: t.label || '' } : captionLabel(t));
                    else storeCaptionLang('off');
                    paintCaptions();
                }
            },
            /** Turn the descriptions track on or off, remember the choice, and stop talking when it goes off. */
            toggleDescriptions() {
                const t = descriptionTrack(video);
                if (!t) return;
                const on = t.mode !== 'showing';
                t.mode = on ? 'showing' : 'hidden';
                storeDescriptions(on);
                if (!on) { stopDescriptionSpeech(); describedText = null; adLine.textContent = ''; }
                paintDescriptions();
                paintDescriptionCue();
            },
            nextSpeed() { const i = SPEEDS.indexOf(video.playbackRate); video.playbackRate = SPEEDS[(i + 1) % SPEEDS.length]; paintSpeed(); },
            togglePip() {
                // A video that may come along (data-ov-mini, mini.js) goes on in the small player while the person
                // browses; without that the browser's own floating window, as before.
                if (video.hasAttribute('data-ov-mini') && window.OpenVibeMini && window.OpenVibeMini.carry(video)) return;
                if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
                else if (video.requestPictureInPicture) video.requestPictureInPicture().catch(() => {});
            },
            toggleFullscreen() {
                if (fullscreenElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
                else if (root.requestFullscreen) root.requestFullscreen().catch(() => {});
                else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
                else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
            },
        };
        video.__ovPlayer = api;

        // A short sign in the middle: a seek, a volume level (the double tap and the keys).
        let flashTimer = 0;
        function show(icon, text, side, ms = 650) {
            flash.className = `ov-player-flash is-on${side ? ` is-${side}` : ''}`;
            flash.innerHTML = `${icon}<span>${text}</span>`;
            clearTimeout(flashTimer);
            flashTimer = setTimeout(() => { flash.className = 'ov-player-flash'; }, ms);
        }
        function checkSound() {
            if (soundKnown || video.paused) return;
            let none = null;
            if (typeof video.mozHasAudio === 'boolean' && video.readyState >= 2) none = !video.mozHasAudio;
            else if (typeof video.webkitAudioDecodedByteCount === 'number' && video.webkitVideoDecodedByteCount > 0
                && playedFrom != null && (video.currentTime || 0) - playedFrom >= 2) none = video.webkitAudioDecodedByteCount === 0;
            if (none == null) return;
            soundKnown = true;
            if (!none) return;
            silent = true;
            paintVolume();
            show(ICON.muted, 'No sound in this video', null, 2600);
        }
        unmute.addEventListener('click', (e) => { e.stopPropagation(); api.unmute(); });
        big.addEventListener('click', () => api.toggle());
        playBtn.addEventListener('click', () => api.toggle());
        muteBtn.addEventListener('click', () => { if (silent) show(ICON.muted, 'No sound in this video', null, 2600); else api.toggleMute(); });
        volSlider.addEventListener('input', () => api.setVolume(Number(volSlider.value)));
        ccBtn.addEventListener('click', () => api.toggleCaptions());
        adBtn.addEventListener('click', () => api.toggleDescriptions());
        speedBtn.addEventListener('click', () => api.nextSpeed());
        pipBtn.addEventListener('click', () => api.togglePip());
        fullBtn.addEventListener('click', () => api.toggleFullscreen());

        // Scrubbing: click or drag; the time under the pointer shows above it.
        const atPointer = (e) => {
            const r = track.getBoundingClientRect();
            return Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))) * duration();
        };
        let dragging = false;
        // A press on the bar while it is hidden or still fading in only shows it: that one press does nothing, from its
        // pointerdown through its release or cancel and the click it makes, however long it is held (the bar captures it).
        // Any other press works as soon as the bar is shown, and the keyboard always does (a click with detail 0).
        // not fully shown yet: hidden, or the bar's own opacity short of 1 (fading in, or a fade-out being reversed, which
        // is back to full in a few frames): what the person can see, never a time since it was asked to show (the review
        // of #963, round 3: a timer still swallowed a Play press on a bar that was already whole again)
        const settling = () => root.classList.contains('is-idle') || !(parseFloat(getComputedStyle(bar).opacity) > 0.98);
        // held: the rejected pointer, until it lifts; ownClick: that pointer's own click, right after its release. A new
        // press clears both, so a release that made no click leaves nothing behind (the review of #963, round 2).
        let heldPointer = null, ownClick = null;
        const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
        bar.addEventListener('pointerdown', (e) => {
            ownClick = null;
            if (!settling()) return;
            heldPointer = e.pointerId;
            if (bar.setPointerCapture && e.pointerId != null) { try { bar.setPointerCapture(e.pointerId); } catch { /* */ } }
            wake();
            stop(e);
        }, true);
        const release = (e) => {
            if (heldPointer === null || e.pointerId !== heldPointer) return;
            heldPointer = null;
            ownClick = e.type === 'pointerup' ? { id: e.pointerId, t: performance.now() } : null;
            stop(e);
        };
        bar.addEventListener('pointerup', release, true);
        bar.addEventListener('pointercancel', release, true);
        bar.addEventListener('click', (e) => {
            const own = ownClick;
            ownClick = null;
            if (!own || e.detail === 0) return;   // the keyboard is never a fading press
            if ((e.pointerId == null || e.pointerId < 0 || e.pointerId === own.id) && performance.now() - own.t < 250) stop(e);
        }, true);
        scrub.addEventListener('pointerdown', (e) => {
            if (!duration()) return;
            dragging = true;
            root.classList.add('is-scrubbing');
            if (scrub.setPointerCapture && e.pointerId != null) { try { scrub.setPointerCapture(e.pointerId); } catch { /* */ } }
            api.seek(atPointer(e));
        });
        scrub.addEventListener('pointermove', (e) => {
            const d = duration();
            if (!d) return;
            const t = atPointer(e);
            const r = track.getBoundingClientRect();
            hover.textContent = fmt(t);
            hover.style.left = `${((t / d) * (r.width || 0))}px`;
            if (dragging) api.seek(t);
        });
        const endDrag = () => { dragging = false; root.classList.remove('is-scrubbing'); };
        scrub.addEventListener('pointerup', endDrag);
        scrub.addEventListener('pointercancel', endDrag);

        // The picture: a click plays or pauses (mouse); a tap shows the controls, a double tap seeks ±10 s (touch).
        let lastTap = 0;
        video.addEventListener('pointerup', (e) => {
            if (e.pointerType !== 'touch') { api.toggle(); return; }
            const now = Date.now();
            if (now - lastTap < 300) {
                const r = video.getBoundingClientRect();
                const x = (e.clientX - r.left) / (r.width || 1);
                if (x < 0.35) api.skip(-10); else if (x > 0.65) api.skip(10); else api.toggle();
                lastTap = 0;
                return;
            }
            if (video.muted && pageMuted && !video.paused) { lastTap = 0; api.unmute(); wake(); return; }
            // the tap that shows the hidden controls, and any tap while they fade in, starts no double tap (two or three quick
            // taps to see them jumped 10 s); only a pair on fully shown controls skips
            if (settling()) { lastTap = 0; wake(); return; }
            lastTap = now;
            if (!video.paused) setIdle(true);
        });
        video.addEventListener('dblclick', () => api.toggleFullscreen());

        root.addEventListener('pointerdown', () => { current = api; });
        root.addEventListener('focusin', () => { current = api; });
        root.addEventListener('pointermove', wake);
        root.addEventListener('focusin', wake);
        // Tap-away dismisses the caption menu (on a short player the menu covers
        // the CC button, and touch has no Escape).
        root.addEventListener('pointerdown', (e) => {
            if (!capMenu || !e.target || capMenu.contains(e.target)) return;
            if (e.target === ccBtn || ccBtn.contains(e.target)) return; // CC's own click toggles it
            closeCaptionMenu();
        });
        root.addEventListener('keydown', (e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return;
            const tag = e.target && e.target.tagName;
            if (tag === 'INPUT' && e.target !== volSlider) return;
            const k = e.key;
            // Inside the caption menu the arrows move through it (not volume), and Escape returns focus to CC.
            if (capMenu && e.target && capMenu.contains && capMenu.contains(e.target)) {
                const items = Array.from(capMenu.querySelectorAll('.ov-player-capitem'));
                const idx = items.indexOf(e.target);
                if (k === 'ArrowDown' || k === 'ArrowUp') {
                    const next = items[(idx + (k === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
                    if (next) next.focus();
                    e.preventDefault(); wake(); return;
                }
                if (k === 'Escape') { closeCaptionMenu(); ccBtn.focus(); e.preventDefault(); wake(); return; }
                if (k === 'Tab') closeCaptionMenu();
            }
            const onSlider = e.target === volSlider;
            let handled = true;
            if (k === ' ' || k === 'k' || k === 'K') { if (tag === 'BUTTON' && k === ' ') return; api.toggle(); }
            else if (k === 'j' || k === 'J') api.skip(-10);
            else if (k === 'l' || k === 'L') api.skip(10);
            else if (k === 'ArrowLeft' && !onSlider) api.skip(-5);
            else if (k === 'ArrowRight' && !onSlider) api.skip(5);
            else if (k === 'ArrowUp' && !onSlider) api.setVolume(video.volume + 0.05);
            else if (k === 'ArrowDown' && !onSlider) api.setVolume(video.volume - 0.05);
            else if (k === 'Home' && e.target === scrub) api.seek(0);
            else if (k === 'End' && e.target === scrub) api.seek(duration());
            else if (k === 'm' || k === 'M') api.toggleMute();
            else if (k === 'f' || k === 'F') api.toggleFullscreen();
            else if (k === 'c' || k === 'C') {
                // One captions control: an attached overlay handles the shortcut too, even when this button is hidden.
                const request = new window.Event('ov-player-captions-request', { cancelable: true });
                if (ccBtn.dispatchEvent(request)) api.toggleCaptions();
            }
            else if (k === 'Escape' && capMenu) { closeCaptionMenu(); ccBtn.focus(); }
            else if (k === 'd' || k === 'D') api.toggleDescriptions();
            else if (/^[0-9]$/.test(k)) api.seek(duration() * Number(k) / 10);
            else if (VOLUME_KEYS.test(k)) volumeKey(api, k);
            else handled = false;
            if (handled) { e.preventDefault(); wake(); }
        });

        // ── Media events ─────────────────────────────────────
        video.addEventListener('play', () => { root.classList.remove('is-start'); paintPlay(); paintVolume(); current = api; session(api, options); if (ambient) ambient.start(); });
        video.addEventListener('pause', () => { clearGap(false); paintPlay(); paintVolume(); stopDescriptionSpeech(); if (ambient) ambient.stop(); clearTimeout(idleTimer); setIdle(false); });
        video.addEventListener('ended', paintPlay);
        video.addEventListener('timeupdate', () => { paintTime(); checkSound(); paintDescriptionCue(); if (gapAt != null && root.classList.contains('is-gap') && !video.paused && video.currentTime > gapAt + 0.25) clearGap(); });
        video.addEventListener('emptied', () => { silent = false; soundKnown = false; playedFrom = null; describedText = null; adLine.textContent = ''; paintVolume(); root.classList.remove('is-audio'); });
        video.addEventListener('durationchange', paintTime);
        video.addEventListener('loadedmetadata', () => { paintTime(); paintCaptions(); paintAudioOnly(); applyDescriptionsPreference(); });
        video.addEventListener('progress', paintBuffered);
        video.addEventListener('volumechange', paintVolume);
        video.addEventListener('ratechange', paintSpeed);
        video.addEventListener('waiting', () => { if (gapHoldWanted() && !video.paused && !seekingNow) showGap(); else root.classList.add('is-waiting'); });
        video.addEventListener('stalled', () => { if (gapHoldWanted() && !video.paused && !seekingNow && bufferedAhead() < 3) showGap(); });
        video.addEventListener('playing', () => { clearGap(); root.classList.remove('is-waiting', 'is-error'); message.textContent = ''; if (playedFrom == null) playedFrom = video.currentTime || 0; paintPlay(); wake(); });
        // Playing starts the idle count (a tap on play ran wake() while the video was still paused, so nothing ever hid the
        // bar: the owner, 12-05, "the controls never go away"); a pause shows the bar for good.
        video.addEventListener('seeked', () => { stopDescriptionSpeech(); describedText = null; adLine.textContent = ''; if (!soundKnown) playedFrom = video.currentTime || 0; });
        video.addEventListener('canplay', () => root.classList.remove('is-waiting'));
        // 4.466.0 (12-17: a recording whose first video frame lasts 8 s left Firefox 162 at 0:00 under a spinner with the
        // next 16 s already buffered): stallGuard steps over the spot while the video plays.
        const stall = stallGuard(video);
        let stallTimer = 0;
        const stallStop = () => { if (stallTimer) { clearInterval(stallTimer); stallTimer = 0; } stall.reset(); };
        video.addEventListener('seeking', () => stall.seeking());
        video.addEventListener('play', () => {
            if (stallTimer || typeof setInterval !== 'function') return;
            stallTimer = setInterval(() => {
                if (!video.isConnected || video.paused || video.ended) { stallStop(); return; }
                stall.tick();
            }, 500);
            if (stallTimer && typeof stallTimer.unref === 'function') stallTimer.unref();
        });
        for (const e of ['pause', 'ended', 'emptied']) video.addEventListener(e, stallStop);
        // 4.317.0 (the owner's phone, 11-18: "This video could not be played" printed across the play button, "improve"):
        // a failed video is a card of its own over the picture: the sign, what happened in plain words (offline, or the
        // file), and Try again, which loads the source again. The big play button stands down while it shows.
        // ── Gap hold (continuity): a stall or transient failure after playback began
        // is a reconnecting moment over the last frame, not an error card. The error
        // card is deferred (options.gapErrorMs, default 6s) behind it and only stands
        // when the picture never comes back; a video that never played errors at once.
        const gapErrorMs = options.gapErrorMs != null ? Number(options.gapErrorMs) : 6000;
        let gapTimer = null, gapAt = null;
        let seekingNow = false;
        function gapHoldWanted() { return playedFrom != null; }
        function bufferedAhead() {
            try {
                const b = video.buffered, t = video.currentTime || 0;
                for (let i = 0; i < b.length; i++) if (t >= b.start(i) && t <= b.end(i)) return b.end(i) - t;
                return 0;
            } catch { return 0; }
        }
        function showGap() {
            if (root.classList.contains('is-error')) return;
            root.classList.remove('is-waiting');
            root.classList.add('is-gap');
            message.textContent = '';
            const dots = el('span', 'ov-player-gap-dots', { 'aria-hidden': 'true' });
            dots.append(el('span', 'ov-player-gap-dot'), el('span', 'ov-player-gap-dot'), el('span', 'ov-player-gap-dot'));
            gapAt = Number(video.currentTime) || 0;
            const words = el('span', 'ov-player-gap-t');
            words.textContent = 'Reconnecting…';
            message.append(dots, words);
        }
        function clearGap(cancelTimer = true) {
            gapAt = null;
            if (cancelTimer && gapTimer) { clearTimeout(gapTimer); gapTimer = null; }
            if (root.classList.contains('is-gap')) { root.classList.remove('is-gap'); if (!root.classList.contains('is-error')) message.textContent = ''; }
        }
        function deferError() {
            showGap();
            if (gapTimer) clearTimeout(gapTimer);
            gapTimer = setTimeout(() => { gapTimer = null; showError(); }, Math.max(0, gapErrorMs));
        }
        video.addEventListener('seeking', () => { seekingNow = true; });
        video.addEventListener('seeked', () => { seekingNow = false; });

        const showError = () => {
            clearGap();
            root.classList.remove('is-waiting');
            root.classList.add('is-error');
            message.textContent = '';
            const sign = el('span', 'ov-player-err-sign', { 'aria-hidden': 'true' });
            sign.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5h.01"/></svg>';
            const words = el('span', 'ov-player-err-t');
            words.textContent = navigator.onLine === false ? 'You are offline. It plays again when you are back.' : 'This video could not be played.';
            const again = el('button', 'ov-player-again', { type: 'button' });
            again.textContent = 'Try again';
            again.addEventListener('click', (e) => {
                e.stopPropagation();
                clearGap();
                root.classList.remove('is-error');
                message.textContent = '';
                try { if (typeof video._ovHlsRetry === 'function') video._ovHlsRetry(); else video.load(); const pr = video.play(); if (pr && pr.catch) pr.catch(() => {}); } catch { /* the error fires again */ }
            });
            message.append(sign, words, again);
        };
        video.addEventListener('error', () => { if (gapHoldWanted()) deferError(); else showError(); });
        // 4.319.0: a source that failed before this script ran (a fast 404 while the page was still loading) fired its
        // error with nobody listening; the card shows for it now too, instead of a play button that never plays.
        if (video.error) showError();
        if (video.textTracks && video.textTracks.addEventListener) {
            const onTracks = () => { applyCaptionPreference(); paintCaptions(); paintDescriptions(); captionsUp = null; liftCaptions(!root.classList.contains('is-idle')); };
            // A <track>'s cues arrive after it loads: place them by where the bar is then.
            for (const tr of video.querySelectorAll('track')) tr.addEventListener('load', () => { captionsUp = null; liftCaptions(!root.classList.contains('is-idle')); });
            video.textTracks.addEventListener('addtrack', onTracks);
            video.textTracks.addEventListener('change', onTracks);
        }
        // The next video in this <video>: the saved choice applies to it (and its tracks, new or reused) at once.
        for (const e of ['emptied', 'loadstart', 'loadedmetadata']) video.addEventListener(e, () => { if (syncCaptionItem()) { applyCaptionPreference(); paintCaptions(); } });
        // A caption choice that lands later (the account's, pulled after the first frame; another player or tab) applies
        // here until the viewer chooses in this player; a player that has left the page stops listening.
        const onCaptionPrefs = (e) => {
            if (!video.isConnected) { window.removeEventListener('ov-player-prefs', onCaptionPrefs); return; }
            const k = e && e.detail && e.detail.key;
            if (k !== 'captions' && k !== 'captionLang') return;
            applyCaptionPreference(); paintCaptions();
        };
        window.addEventListener('ov-player-prefs', onCaptionPrefs);
        document.addEventListener('fullscreenchange', paintFull);
        document.addEventListener('webkitfullscreenchange', paintFull);

        paintTime(); paintBuffered(); paintPlay(); paintVolume(); applyCaptionPreference(); paintCaptions(); applyDescriptionsPreference(); paintSpeed(); paintFull(); paintAudioOnly();
        if (!video.paused) root.classList.remove('is-start');
        return api;
    }

    function enhanceAll(scope) {
        (scope || document).querySelectorAll('video[data-ov-player]').forEach((v) => enhance(v));
        warmCards(scope || document);
    }

    window.OpenVibePlayer = { enhance, enhanceAll, format: fmt, playbackPolicy, attachHls, warmHls, warmCards };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => enhanceAll());
    else enhanceAll();
})();
