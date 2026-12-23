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
 * and the person goes to the site's front page. Every page of the site that finds the record draws the small player and
 * goes on from the same second: bottom left on a computer, a bar above the app bar on a phone. (A site turns this
 * on by loading this file on its pages, deferred: it starts itself and does nothing without a record.) It has play and pause,
 * a way back to the video's own page at that second, and a close. The page the video came from takes the second back
 * and the small player is not drawn there. Starting another video on a page closes it: one sound at a time.
 * It plays what the page plays: the streaming playlist (data-ov-mini-hls) where the browser plays one by itself, in the
 * same cross-origin mode as the page, and the plain file otherwise; a playlist that fails gives way to the file at the
 * same second. A file that cannot be played either is said, with the way back.
 *
 * The record is this tab's own (sessionStorage): it never leaves the site, so a private file's signed address is safe
 * in it.
 *
 * Across sites (plan 216, a pilot, off unless a site names its partners): <script src="/shared/mini.js"
 * data-across="openvibe.live openvibe.video"> on both sites, and a public video says so with data-ov-mini-public. A
 * plain click on a link to a named site, while that small player is open, takes the video along in the link's
 * fragment (#ov-mini=…, never sent to a server): the second, the speed, the volume, whether it was playing. Only a
 * video that plays here now (not a broken one), at plain public addresses of its own site (no signed file, no token),
 * goes, and only between its own site and the other one: both must name each other, on the way there and on the way
 * back; a video of a third site never goes on. The other site takes it only when the page that sent it is a named site
 * (its referrer), the video's page is that site's or its own and it is under a minute old; it removes the fragment at
 * once, also when it takes nothing (a site that names no other). The record left behind is kept only for Back: Back
 * to the page it left (the other site refused it, could not be reached, or the person changed their mind) brings the
 * small player back as it was; any other visit forgets it: one copy. The small player says where it came from, starts
 * where it was, paused if it was paused, and says "Press play to go on" when the browser will not start it. It is a
 * new page, so there is a gap: it never says "still playing". The video's own page takes back its second, speed,
 * volume and sound, playing or paused. Signing out forgets the record (navbar.js).
 *
 * A sign-out on another site (plan 216, next) reaches this one only as its sign-in marker (ov_sso_hint, which the
 * sign-out pass through the sites sets to 'guest' on each), never as this tab's record. So a record says who was
 * signed in when it was written down (the marker then), and when the small player would start (a page's load, or Back
 * to a page kept in memory) a record written while signed in is forgotten once the marker says signed out, or names
 * another account, or the site's token (ov_token) names another account than the one it named then (a site's server
 * writes the marker as just 'account'): what came along, from this site or another, never outlasts the session.
 *
 *   OpenVibeMini.carry(video, { to })   → true when the video was taken along
 *   OpenVibeMini.open(record)           draw the small player for a record
 *   OpenVibeMini.resume()               what a page does on load (this file does it by itself)
 *   OpenVibeMini.close()                stop and forget
 *   OpenVibeMini.record()               what is written down, or null
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'mini.css': '7694230ab207' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    // The sites a video may go on to (data-across on this script): none unless a site names them.
    const ACROSS = new Set(String((typeof document !== 'undefined' && document.currentScript && document.currentScript.dataset.across) || '').toLowerCase().split(/[\s,]+/).filter(Boolean));

    if (typeof document === 'undefined' || root.OpenVibeMini) return;
    const KEY = 'ov-mini';
    const HASH = 'ov-mini=';
    const FRESH = 60 * 1000;          // a video sent along is taken within a minute, never from an old link
    const OLD = 6 * 3600 * 1000;      // a record older than this is forgotten: nobody is still watching it
    let el = null, video = null, saved = 0;
    let live = false;                 // true once the record's second, speed and state have been given to the element
    let current = null, gone = false; // the record drawn now; true once it has gone on to another site
    let unhook = null;                // removes the drawn player's page listeners when it is closed or replaced

    const store = () => { try { return root.sessionStorage; } catch { return null; } };
    const record = () => { try { const r = JSON.parse(store().getItem(KEY) || 'null'); return r && r.src && r.page ? r : null; } catch { return null; } };
    const save = (r) => { try { store().setItem(KEY, JSON.stringify(r)); } catch { /* a full or closed store: the video just does not come along */ } };
    const forget = () => { try { store().removeItem(KEY); } catch { /* nothing to forget */ } };
    // The sign-in marker as navbar.js reads it (the site's cookie first, then this browser's copy): 'account',
    // 'account:<name>', or 'guest' after a sign-out; '' when this browser never said.
    const seat = () => {
        let v = null;
        try { const m = /(?:^|;\s*)ov_sso_hint=([^;]*)/.exec(document.cookie || ''); if (m) v = m[1]; } catch { /* no cookies here */ }
        if (v == null) { try { v = root.localStorage.getItem('ov_sso_hint'); } catch { /* no storage */ } }
        try { return decodeURIComponent(v || ''); } catch { return String(v || ''); }
    };
    const named = (h) => { const i = h.indexOf(':'); return /^account/.test(h) && i > 0 ? h.slice(i + 1) : ''; };
    // The account the site's token names (ov_token: the cookie first, then this browser's copy, as navbar.js reads it),
    // or '' with none. A site's own server writes the marker as just 'account' (OpenVibe.Live does), so only the token
    // tells one account from the next one signed in on that site after a sign-out.
    const holder = () => {
        let t = null;
        try { const m = /(?:^|;\s*)ov_token=([^;]*)/.exec(document.cookie || ''); if (m && m[1]) t = decodeURIComponent(m[1]); } catch { /* no cookies here */ }
        if (!t) { try { t = root.localStorage.getItem('ov_token'); } catch { /* no storage */ } }
        try {
            const p = String(t || '').split('.')[1];
            const j = p ? JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/'))) : null;
            const id = j && (j.sub != null && j.sub !== '' ? j.sub : j.id);
            return id != null ? String(id).slice(0, 128) : '';
        } catch { return ''; }
    };
    // Written down while signed in, and signed out since (here or by the sign-out pass through the other sites), or now
    // another account (by the marker's name or the token's account): it does not outlast the session. A guest's record
    // stays. A record the previous release wrote says nobody (no `who` at all): it may have been signed in, so a
    // sign-out ends it.
    const outlived = (r) => {
        if (!r) return false;
        const now = seat();
        if (!Object.prototype.hasOwnProperty.call(r, 'who')) return now === 'guest';
        const was = String(r.who || '');
        if (!/^account/.test(was)) return false;
        if (now === 'guest') return true;
        const a = named(was), b = named(now);
        if (a && b && a !== b) return true;
        const x = String(r.acct || ''), y = holder();
        return !!(x && y && x !== y);
    };
    const samePage = (page) => {
        try { const a = new URL(page, root.location.href); const b = root.location; const strip = (s) => s.replace(/([?&])t=[^&]*&?/, '$1').replace(/[?&]$/, ''); return a.origin === b.origin && a.pathname === b.pathname && strip(a.search) === strip(b.search); } catch { return false; }
    };
    // A public file at a plain address: http(s), no user name, nothing that signs or unlocks it.
    // Named alone (an unlisted link's ?k= on OpenVibe.Live and OpenVibe.Chat, ov-share.js's #k=) or in a longer name
    // (access_token, share_token, api_key, Key-Pair-Id), in the query or in the fragment.
    const SIGNED = /(?:^|[?&#;])(?:k|sig|signature|code|share|invite|expires|expiry|policy|auth|vt|jwt|hdnts|[\w.-]*(?:token|secret|key|password|credential)[\w.-]*|x-amz-[\w-]+|x-goog-[\w-]+)=/i;
    const plain = (u) => { try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === root.location.protocol) && /^https?:$/.test(x.protocol) && !x.username && !x.password && !SIGNED.test(x.search + (x.hash ? '&' + x.hash.slice(1) : '')); } catch { return false; } };
    // Of the video's own site (its page's host or under it) or of a site named here: never a third party's address.
    const ours = (u, home) => { try { const h = new URL(u).hostname; return [home, ...ACROSS].some((s) => s && (h === s || h.endsWith('.' + s))); } catch { return false; } };
    const host = (u) => { try { return new URL(u, root.location.href).hostname; } catch { return ''; } };
    // Its page is an address too (the way back): a share key or a sign-in token in it never leaves the site either.
    const absolute = (u) => { try { return new URL(u, root.location.href).href; } catch { return ''; } };
    const publicVideo = (r) => { const home = r && host(r.page); return !!(r && r.pub === true && home && r.src && plain(absolute(r.page)) && [r.src, r.hls, r.poster].every((u) => !u || (plain(u) && ours(u, home)))); };
    const sameUrl = (a, b) => { try { return !!a && new URL(a, root.location.href).href === new URL(b, root.location.href).href; } catch { return false; } };
    const backForward = () => { try { const n = root.performance.getEntriesByType('navigation')[0]; return !!n && n.type === 'back_forward'; } catch { return false; } };
    const siteName = (host) => { const L = root.OVLinkNames; const n = host && L && L.nameFor(host); return n && !Object.values(L.BRANDS || {}).includes(n) ? n : ''; };
    const clock = (s) => { const n = Math.max(0, Math.floor(s || 0)); const h = Math.floor(n / 3600); const m = Math.floor((n % 3600) / 60); return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(n % 60).padStart(2, '0'); };
    const I = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="${d}" fill="currentColor"/></svg>`;
    const ICON = {
        play: I('M8 5.6v12.8a1 1 0 0 0 1.5.86l10.6-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z'),
        pause: I('M7 5h3.2a.8.8 0 0 1 .8.8v12.4a.8.8 0 0 1-.8.8H7a.8.8 0 0 1-.8-.8V5.800A.8.8 0 0 1 7 5zm6.800 0H17a.8.8 0 0 1 .8.8v12.4a.8.8 0 0 1-.8.8h-3.200a.8.8 0 0 1-.8-.8V5.800a.8.8 0 0 1 .8-.8z'),
        close: I('M6.700 5.300a1 1 0 0 0-1.400 1.400L10.600 12l-5.300 5.300a1 1 0 1 0 1.400 1.400L12 13.400l5.300 5.300a1 1 0 0 0 1.400-1.400L13.400 12l5.300-5.300a1 1 0 0 0-1.400-1.400L12 10.600z'),
        back: I('M5 4h6a1 1 0 1 1 0 2H7.400l4.300 4.300a1 1 0 0 1-1.400 1.400L6 7.400V11a1 1 0 1 1-2 0V5a1 1 0 0 1 1-1zm8 9a1 1 0 0 1 1.700-.7L19 16.600V13a1 1 0 1 1 2 0v6a1 1 0 0 1-1 1h-6a1 1 0 1 1 0-2h3.600l-4.300-4.300A1 1 0 0 1 13 13z'),
        sound: I('M4 9.500h3l4.300-3.600a.8.8 0 0 1 1.300.6v11a.8.8 0 0 1-1.300.6L7 14.500H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1zm12.300-.2a1 1 0 0 1 1.400 0l1.300 1.300 1.300-1.300a1 1 0 1 1 1.400 1.400L20.400 12l1.300 1.300a1 1 0 0 1-1.400 1.400L19 13.400l-1.300 1.300a1 1 0 0 1-1.400-1.400l1.300-1.300-1.300-1.300a1 1 0 0 1 0-1.400z'),
    };

    function style() { cssLink('ov-mini-style', 'mini.css', CSS_REV['mini.css']); }

    function note(r, v) {
        // Not before the element has taken the record's second: its first events (a volume set, a duration known) would
        // write second 0 and "paused" over what came along. Only the element drawn now: a closed or replaced one's late
        // events never write over its replacement.
        if (!v || v !== video || !live || gone) return;
        r.t = v.currentTime || 0;
        r.playing = !v.paused && !v.ended;
        r.vol = v.volume; r.muted = v.muted; r.rate = v.playbackRate;
        if (isFinite(v.duration)) r.dur = v.duration;
        r.at = Date.now();
        save(r);
    }

    /** Draw the small player for a record and go on from its second. */
    function open(r) {
        if (!r || !r.src) return null;
        close(true);
        live = false; gone = false; current = r;
        style();
        const back = () => { const u = new URL(r.page, root.location.href); return u.origin === root.location.origin ? u.pathname + u.search + u.hash : u.href; };
        const from = r.from ? siteName(r.from) : '';
        let blocked = false;          // the browser would not start it here: it says so
        const box = el = document.createElement('aside');
        el.className = 'ovmini';
        el.setAttribute('aria-label', r.from ? `${from ? `From ${from}` : 'Brought along'}: ${r.title || 'a video'}` : `Still playing: ${r.title || 'a video'}`);
        el.innerHTML = `<a class="ovmini-pic" data-m="back" aria-label="Back to the video"><video playsinline preload="auto"></video><span class="ovmini-back">${ICON.back}Back to the video</span><button type="button" class="ovmini-sound" data-m="sound" hidden>${ICON.sound}<span>Turn the sound on</span></button><span class="ovmini-bar"><i></i></span></a>`
            + '<a class="ovmini-text" data-m="back"><span class="ovmini-title"></span><span class="ovmini-by"></span></a>'
            + `<button type="button" class="ovmini-btn" data-m="play" aria-label="Play">${ICON.play}</button><button type="button" class="ovmini-btn" data-m="close" aria-label="Close the video">${ICON.close}</button><span class="ovmini-bar"><i></i></span>`;
        el.querySelector('.ovmini-title').textContent = r.title || 'Video';
        const by = el.querySelector('.ovmini-by');
        const v = video = el.querySelector('video');
        // A player that was closed or replaced changes nothing: its late events and its pending start are its own.
        const mine = () => video === v;
        if (r.poster) v.poster = r.poster;
        const playBtn = el.querySelector('[data-m="play"]'); const soundBtn = el.querySelector('[data-m="sound"]');
        const bars = el.querySelectorAll('.ovmini-bar i');
        const paint = () => {
            if (!mine()) return;
            const on = !v.paused && !v.ended;
            playBtn.innerHTML = on ? ICON.pause : ICON.play;
            playBtn.setAttribute('aria-label', on ? 'Pause' : 'Play');
            const d = isFinite(v.duration) && v.duration > 0 ? v.duration : (r.dur || 0);
            const pct = d ? Math.min(100, (v.currentTime / d) * 100) : 0;
            bars.forEach((b) => { b.style.width = pct.toFixed(2) + '%'; });
            if (!box.classList.contains('is-broken')) by.textContent = blocked && v.paused ? 'Press play to go on' : [r.by, from && `from ${from}`, d ? `${clock(v.currentTime)} / ${clock(d)}` : clock(v.currentTime)].filter(Boolean).join(' · ');
            soundBtn.hidden = !(v.muted && on && r.wantSound);
        };
        el.querySelectorAll('[data-m="back"]').forEach((a) => { a.href = back(); });
        el.addEventListener('click', (e) => {
            const t = e.target.closest('[data-m]'); if (!t || !mine()) return;
            const m = t.getAttribute('data-m');
            if (m === 'play') { if (v.paused) v.play().catch(() => {}); else v.pause(); }
            else if (m === 'sound') { e.preventDefault(); e.stopPropagation(); v.muted = false; r.wantSound = false; paint(); }
            else if (m === 'close') close();
            else if (m === 'back') note(r, v);    // the page it came from takes the second back (resume())
        });
        v.addEventListener('timeupdate', () => { if (!mine()) return; paint(); if (Date.now() - saved > 1000) { saved = Date.now(); note(r, v); } });
        v.addEventListener('play', () => { if (mine()) blocked = false; });
        ['play', 'pause', 'ended', 'volumechange', 'ratechange', 'durationchange'].forEach((t) => v.addEventListener(t, () => { if (!mine()) return; paint(); note(r, v); }));
        // A file that cannot be played here: say so, keep the way back, and do not follow the person to the next page.
        v.addEventListener('error', () => {
            if (!mine()) return;
            // The playlist failed: the file, from the same second, once.
            if (onPlaylist && r.src) { onPlaylist = false; if (live && v.currentTime > 0) r.t = v.currentTime; live = false; arm(); source(); return; }
            live = false; forget(); playBtn.hidden = true; soundBtn.hidden = true; by.textContent = 'Open its page to keep watching'; box.classList.add('is-broken');
        });
        const arm = () => v.addEventListener('loadedmetadata', () => {
            if (!mine()) return;
            try { if (r.t > 0 && (!isFinite(v.duration) || r.t < v.duration - 0.25)) v.currentTime = r.t; } catch { /* not seekable yet: it starts where it can */ }
            v.playbackRate = r.rate || 1;
            const was = r.playing;
            live = true;
            if (!was) { paint(); return; }
            // With its sound where the browser lets a new page make sound; else silent, with the way to turn it on.
            v.play().catch(() => { if (!mine()) return; r.wantSound = !r.muted; v.muted = true; return v.play(); }).catch(() => { if (mine()) blocked = true; }).then(paint);
        }, { once: true });
        // What the page plays: its playlist where the browser plays one by itself (a signed playlist is served without
        // CORS, as on the page), else the file.
        let onPlaylist = !!(r.hls && v.canPlayType && v.canPlayType('application/vnd.apple.mpegurl'));
        const source = () => {
            if (onPlaylist) { if (!/[?&]sig=/.test(r.hls)) v.crossOrigin = 'anonymous'; v.src = r.hls; }
            else { v.removeAttribute('crossorigin'); v.src = r.src; }
        };
        v.volume = typeof r.vol === 'number' ? r.vol : 1;
        v.muted = !!r.muted;
        arm(); source();
        document.body.appendChild(el);
        if (root.OpenVibeBottom) root.OpenVibeBottom.refresh();
        const leave = () => note(r, v);
        const other = (e) => { if (mine() && e.target !== v && e.target && e.target.matches && e.target.matches('video[data-ov-player], audio[data-ov-player]')) close(); };
        root.addEventListener('pagehide', leave);
        document.addEventListener('play', other, true);
        unhook = () => { root.removeEventListener('pagehide', leave); document.removeEventListener('play', other, true); };
        paint();
        return el;
    }

    /** Stop and forget. `quiet` keeps the record (a redraw). */
    function close(quiet) {
        if (!el) { if (!quiet) forget(); return; }
        const node = el; const v = video;
        el = null; video = null; live = false; current = null;
        if (unhook) { unhook(); unhook = null; }
        if (v) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch { /* already gone */ } }
        if (!quiet) forget();
        const off = () => { node.remove(); if (root.OpenVibeBottom) root.OpenVibeBottom.refresh(); };
        if (quiet || document.documentElement.getAttribute('data-ov-motion') === 'off') off();
        else { node.classList.add('is-leaving'); node.addEventListener('animationend', off, { once: true }); root.setTimeout(off, 260); }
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
            playing: !v.paused && !v.ended, at: Date.now(), pub: v.hasAttribute('data-ov-mini-public'), who: seat(), acct: holder(),
        });
        if (!record()) return false;          // no store in this browser: the browser's own window is still there
        try { v.pause(); } catch { /* it stops with the page */ }
        root.location.assign(o.to || d.ovMiniTo || '/');
        return true;
    }

    /** The small player plays this record now: loaded, not broken, its own address, still written down here. */
    function playing(r) {
        const v = video; const kept = record();
        return !!(v && el && live && !el.classList.contains('is-broken') && !v.error && v.readyState >= 1
            && (sameUrl(v.currentSrc, r.src) || sameUrl(v.currentSrc, r.hls)) && kept && kept.src === r.src && kept.page === r.page);
    }

    /** A plain click on a link to a site named in data-across, with a public video open: it goes along in the fragment. */
    function send(e) {
        if (!ACROSS.size || !el || !video || !current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target && e.target.closest && e.target.closest('a[href]');
        if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
        let u; try { u = new URL(a.href, root.location.href); } catch { return; }
        if (u.hash || u.protocol !== root.location.protocol || u.hostname === root.location.hostname || !ACROSS.has(u.hostname)) return;
        note(current, video);
        const r = current;
        // What plays here now, public, and only between its own site and the one it goes to (each names the other there):
        // a video of a third site never goes on. Anything else: the link just opens and the small player stays here.
        const home = host(r.page);
        if (!playing(r) || !publicVideo(r) || !(home === root.location.hostname || home === u.hostname)) return;
        const out = { v: 1, page: new URL(r.page, root.location.href).href, src: r.src, hls: r.hls || '', title: r.title || '', by: r.by || '', poster: r.poster || '',
            t: r.t || 0, dur: r.dur || 0, rate: r.rate || 1, vol: typeof r.vol === 'number' ? r.vol : 1, muted: !!r.muted && !r.wantSound, playing: !!r.playing, at: Date.now() };
        e.preventDefault();
        // Kept only for Back: the other site may refuse it or be down (resume() and pageshow bring it back); any other
        // visit to this site forgets it: one copy.
        gone = true; save(Object.assign({}, r, { sent: Date.now() }));
        try { video.pause(); } catch { /* it stops with the page */ }
        u.hash = HASH + encodeURIComponent(JSON.stringify(out));
        root.location.assign(u.href);
    }

    /** A video sent from a named site: checked, written down here, and the fragment removed. */
    function arrive() {
        const h = root.location.hash || '';
        if (!h.startsWith('#' + HASH)) return;
        // Taken or refused, it never stays in the address: also on a site that names no other (it takes nothing).
        try { root.history.replaceState(root.history.state, '', root.location.pathname + root.location.search); } catch { /* the address keeps it; it is read once */ }
        if (!ACROSS.size) return;
        let x, ref, page;
        try { x = JSON.parse(decodeURIComponent(h.slice(HASH.length + 1))); ref = new URL(document.referrer); page = new URL(x.page); } catch { return; }
        if (!x || x.v !== 1 || ref.hostname === root.location.hostname || !ACROSS.has(ref.hostname)) return;
        // The video's own page is the sending site's or this one's (the way back): both named each other.
        if (!/^https?:$/.test(page.protocol) || !(page.hostname === root.location.hostname || page.hostname === ref.hostname)) return;
        if (!(typeof x.at === 'number' && Math.abs(Date.now() - x.at) <= FRESH)) return;
        const s = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
        const num = (v, d) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : d);
        const r = { page: page.href, src: s(x.src, 2048), hls: s(x.hls, 2048), title: s(x.title, 200), by: s(x.by, 120), poster: s(x.poster, 2048),
            t: num(x.t, 0), dur: num(x.dur, 0), rate: Math.min(4, Math.max(0.25, num(x.rate, 1))), vol: Math.min(1, num(x.vol, 1)),
            muted: x.muted === true, playing: x.playing === true, at: Date.now(), pub: true, from: ref.hostname, who: seat(), acct: holder() };
        if (publicVideo(r)) save(r);
    }

    /** On a page's load: the video's own page takes its second back; any other page of the site goes on playing it. */
    function resume() {
        arrive();
        const r = record();
        if (!r) return null;
        if (Date.now() - (r.at || 0) > OLD || outlived(r)) { forget(); return null; }
        if (r.sent) {
            // It went on to another site from here. Back to this page brings it back as it was; any other visit forgets it.
            if (!backForward()) { forget(); return null; }
            delete r.sent; save(r);
        }
        if (samePage(r.page)) {
            forget();
            const v = document.querySelector('video[data-ov-mini]');
            if (v) {
                // Its second, speed, volume and sound, and playing or paused as it was (a page that starts by itself waits).
                const go = () => {
                    try { v.currentTime = r.t || 0; } catch { /* it starts at the beginning */ }
                    try { v.playbackRate = r.rate || 1; if (typeof r.vol === 'number') v.volume = Math.min(1, Math.max(0, r.vol)); v.muted = !!r.muted && !r.wantSound; } catch { /* the page's own */ }
                    if (r.playing) v.play().catch(() => { if (!v.muted) { v.muted = true; return v.play(); } return null; }).catch(() => {});
                    else v.pause();
                };
                if (v.readyState >= 1) go(); else v.addEventListener('loadedmetadata', go, { once: true });
            }
            return null;
        }
        return open(r);
    }

    root.OpenVibeMini = { carry, open, resume, close, record };
    // A video sent from another site is taken (or refused) and its fragment removed now, while the page still loads: a
    // later script (a deferred navbar.js sends location.href to the silent sign-in and the history) never sees it.
    arrive();
    root.addEventListener('click', send);             // after the page's own handlers: one that takes the click wins
    // Back to a page kept in memory after the video went on (the other site refused it, was down, or the person came
    // back): the small player is here again, as it was. Kept in memory over a sign-out elsewhere: it stops and is forgotten.
    root.addEventListener('pageshow', (e) => {
        if (!e.persisted) return;
        const r = record();
        if ((r && outlived(r)) || (current && outlived(current))) { gone = false; close(); forget(); return; }
        if (!gone) return;
        gone = false;
        if (r && r.sent) { delete r.sent; save(r); open(r); } else close(true);
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', resume, { once: true }); else resume();
}(typeof window !== 'undefined' ? window : globalThis));
