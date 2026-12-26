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
    const REV = { 'mini.css': 'eac2de9c6003', 'ov-float.js': 'd485c749e443', 'ov-float-ui.js': '721baae9c83b' };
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

    // The sites a video may go on to (data-across on this script): none unless a site names them.
    const ACROSS = new Set(String((typeof document !== 'undefined' && document.currentScript && document.currentScript.dataset.across) || '').toLowerCase().split(/[\s,]+/).filter(Boolean));

    if (typeof document === 'undefined' || root.OpenVibeMini) return;
    const KEY = 'ov-mini';
    const HASH = 'ov-mini=';
    const FRESH = 60 * 1000;          // a video sent along is taken within a minute, never from an old link
    const OLD = 6 * 3600 * 1000;      // a record older than this is forgotten: nobody is still watching it
    let el = null, video = null, frame = null, float = null, chrome = null, saved = 0, generation = 0;
    let live = false;                 // true once the record's second, speed and state have been given to the element
    let current = null, gone = false; // the record drawn now; true once it has gone on to another site
    let cleanup = [];                 // removes the drawn player's listeners when it is closed or replaced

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
    // Written down while signed in, and signed out since (here or by the sign-out pass through the other sites: the
    // marker says 'guest', or nothing any more), or now another account (by the marker's name, or the token's account:
    // another one, or none once the site switched to an anonymous identity, which leaves the marker as it was): it does
    // not outlast the session. A guest's record stays. A record the previous release wrote says nobody (no `who` at
    // all): whose it was is unknown (the next account may be signed in already by the first page that asks), so it ends.
    const outlived = (r) => {
        if (!r) return false;
        if (!Object.prototype.hasOwnProperty.call(r, 'who')) return true;
        const was = String(r.who || '');
        if (!/^account/.test(was)) return false;
        const now = seat();
        if (!/^account/.test(now)) return true;
        const a = named(was), b = named(now);
        if (a && b && a !== b) return true;
        const x = String(r.acct || '');
        return !!(x && x !== holder());
    };
    // A record a page hands to open() itself is this session's: it says who is signed in now, as carry() does.
    const stamp = (r) => { if (r && !Object.prototype.hasOwnProperty.call(r, 'who')) { r.who = seat(); r.acct = holder(); } return r; };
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
    const ICON = {
        sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9.5l5 5M22 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    };

    function style() { return cssLink('ov-mini-style', 'mini.css', REV['mini.css']); }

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
        stamp(r);
        close(true);
        const gen = ++generation;
        live = false; gone = false; current = r;
        const miniStyle = style();
        const back = () => { const u = new URL(r.page, root.location.href); return u.origin === root.location.origin ? u.pathname + u.search + u.hash : u.href; };
        // Brought from another site (plan 216): it says so, never "still playing", because a new page always means a gap.
        const from = r.from ? siteName(r.from) : '';
        let blocked = false;          // the browser would not start it here: it says so
        frame = document.createElement('div');
        frame.className = 'ovmini-frame';
        document.body.appendChild(frame);
        const box = el = document.createElement('aside');
        el.className = 'ovmini';
        el.tabIndex = 0;
        el.innerHTML = '<video playsinline preload="auto"></video>';
        const v = video = el.querySelector('video');
        // A player that was closed or replaced changes nothing: its late events and its pending start are its own.
        const mine = () => video === v;
        if (r.poster) v.poster = r.poster;
        frame.appendChild(el);
        const titleOf = () => r.title || 'Video';
        const ask = () => blocked && v.paused;     // "Press play to go on"
        let fallback = null;
        const soundToggle = () => {
            if (!mine()) return;
            v.muted = !v.muted; r.muted = v.muted;
            if (!v.muted) r.wantSound = false;
            paint(); note(r, v);
        };
        // The way back to the video's page on the site it came from takes it along (handover()); anything else just opens.
        const goBack = () => { if (!mine()) return false; let u; try { u = new URL(back(), root.location.href); } catch { return false; } return handover(u); };
        const paintFallback = () => {
            if (!fallback || !mine()) return;
            const broken = box.classList.contains('is-broken');
            if (fallback.mutedDrawn !== v.muted) {
                fallback.mutedDrawn = v.muted;
                fallback.sound.innerHTML = v.muted ? ICON.muted : ICON.sound;
            }
            const soundLabel = v.muted ? 'Turn the sound on' : 'Mute';
            fallback.sound.setAttribute('aria-label', soundLabel); fallback.sound.title = soundLabel;
            const openLabel = broken ? 'Open its page to keep watching' : 'Open the full page';
            fallback.open.setAttribute('aria-label', openLabel); fallback.open.title = openLabel;
        };
        const shown = () => (ask() ? 'Press play to go on' : from ? `${titleOf()} · from ${from}` : titleOf());
        const paint = () => {
            if (!mine()) return;
            const broken = box.classList.contains('is-broken');
            const title = broken ? 'Open its page to keep watching' : shown();
            if (chrome) chrome.update({ title: title, state: broken ? '' : 'vod', time: broken ? '' : clock(v.currentTime), muted: v.muted });
            paintFallback();
            const lead = r.from ? (from ? `From ${from}` : 'Brought along') : 'Still playing';
            box.setAttribute('aria-label', broken ? 'This video cannot play here; open its page to keep watching.'
                : `${lead}: ${titleOf()}${r.by ? ' by ' + r.by : ''}. ${ask() ? 'Press play to go on.' : `Press Space to ${v.paused ? 'play' : 'pause'}.`}`);
            box.title = [titleOf(), r.by, from && `from ${from}`].filter(Boolean).join(' · ');
        };
        // The chrome's Open is a button that goes to its page itself: a way back to another site is taken first, after the
        // chrome's own guard (a press that only showed the controls does nothing), so it is listened for after it.
        const onOpenCapture = (e) => {
            if (!(e.target.closest && e.target.closest('[data-ovfu="open"]'))) return;
            if (goBack()) { e.preventDefault(); e.stopImmediatePropagation(); }
        };
        const buildChrome = () => {
            if (!mine() || typeof root.OVFloatUI !== 'function') return false;
            if (chrome) { try { chrome.destroy(); } catch { /* gone */ } chrome = null; }
            box.removeEventListener('click', onOpenCapture, true);
            const broken = box.classList.contains('is-broken');
            chrome = root.OVFloatUI(box, {
                title: broken ? 'Open its page to keep watching' : shown(),
                state: broken ? '' : 'vod',
                time: broken ? '' : clock(v.currentTime),
                // A broken card drops its dead sound action so Open stays a whole target on the 150 px card.
                sound: broken ? undefined : { muted: v.muted, onToggle: soundToggle },
                open: { href: back() }, close: { onClose: () => close() },
            });
            box.addEventListener('click', onOpenCapture, true);
            return true;
        };
        cleanup.push(() => box.removeEventListener('click', onOpenCapture, true));
        const buildFallback = () => {
            if (!mine() || fallback) return;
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
            box.append(bar);
            fallback = { bar, sound, open, close: closeBtn, mutedDrawn: null };
            const onSound = (e) => { e.preventDefault(); e.stopPropagation(); soundToggle(); };
            const onOpen = (e) => { e.preventDefault(); e.stopPropagation(); if (goBack()) return; note(r, v); root.location.href = back(); };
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
            if (!mine() || box.classList.contains('is-broken')) return;
            if (v.paused) v.play().catch(() => {}); else v.pause();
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
            if (e.target !== box || (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'Spacebar')) return;
            e.preventDefault(); e.stopPropagation(); toggle();
        };
        box.addEventListener('pointerdown', onDown, true);
        box.addEventListener('pointermove', onMove, true);
        box.addEventListener('pointerup', onUp, true);
        box.addEventListener('pointercancel', () => { down = null; moved = false; }, true);
        box.addEventListener('click', onClick);
        box.addEventListener('keydown', onKey);
        cleanup.push(() => {
            box.removeEventListener('pointerdown', onDown, true);
            box.removeEventListener('pointermove', onMove, true);
            box.removeEventListener('pointerup', onUp, true);
            box.removeEventListener('click', onClick);
            box.removeEventListener('keydown', onKey);
        });

        v.addEventListener('timeupdate', () => { if (!mine()) return; paint(); if (Date.now() - saved > 1000) { saved = Date.now(); note(r, v); } });
        v.addEventListener('play', () => { if (mine()) blocked = false; });
        ['play', 'pause', 'ended', 'volumechange', 'ratechange', 'durationchange'].forEach((t) => v.addEventListener(t, () => { if (!mine()) return; paint(); note(r, v); }));
        // A file that cannot be played here: say so, keep the way back, and do not follow the person to the next page.
        v.addEventListener('error', () => {
            if (!mine()) return;
            // The playlist failed: the file, from the same second, once.
            if (onPlaylist && r.src) { onPlaylist = false; if (live && v.currentTime > 0) r.t = v.currentTime; live = false; arm(); source(); return; }
            live = false; forget();
            if (!box.classList.contains('is-broken')) {
                box.classList.add('is-broken');
                if (chrome && typeof root.OVFloatUI === 'function') buildChrome();
            }
            paint();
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
        if (root.OpenVibeBottom) root.OpenVibeBottom.refresh();
        const leave = () => note(r, v);
        const other = (e) => { if (mine() && e.target !== v && e.target && e.target.matches && e.target.matches('video[data-ov-player], audio[data-ov-player]')) close(); };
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
        el = null; video = null; frame = null; float = null; chrome = null; live = false; current = null;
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
        if (handover(u)) e.preventDefault();
    }

    /** Go on to `u` on a named site with the small player's video, when it may go: true when it went. Used by a link on the
     * page (send()) and by the small player's own way back to its page on the site it came from (the chrome's Open). */
    function handover(u) {
        if (!ACROSS.size || !el || !video || !current) return false;
        if (u.hash || u.protocol !== root.location.protocol || u.hostname === root.location.hostname || !ACROSS.has(u.hostname)) return false;
        note(current, video);
        const r = current;
        // What plays here now, public, and only between its own site and the one it goes to (each names the other there):
        // a video of a third site never goes on. Anything else: the link just opens and the small player stays here.
        const home = host(r.page);
        if (!playing(r) || !publicVideo(r) || !(home === root.location.hostname || home === u.hostname)) return false;
        const out = { v: 1, page: new URL(r.page, root.location.href).href, src: r.src, hls: r.hls || '', title: r.title || '', by: r.by || '', poster: r.poster || '',
            t: r.t || 0, dur: r.dur || 0, rate: r.rate || 1, vol: typeof r.vol === 'number' ? r.vol : 1, muted: !!r.muted && !r.wantSound, playing: !!r.playing, at: Date.now() };
        // Kept only for Back: the other site may refuse it or be down (resume() and pageshow bring it back); any other
        // visit to this site forgets it: one copy.
        gone = true; save(Object.assign({}, r, { sent: Date.now() }));
        try { video.pause(); } catch { /* it stops with the page */ }
        u.hash = HASH + encodeURIComponent(JSON.stringify(out));
        root.location.assign(u.href);
        return true;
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
