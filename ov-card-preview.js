/**
 * openvibe-shared/ov-card-preview.js — one moving preview for every video card, on a computer and on a phone (the owner,
 * ask 57: previews "never seem to work properly"; every site shares this one). docs/card-preview.md has the table and a demo.
 *
 * A card takes part by its attributes alone, whatever its classes, now or added later (one set of listeners for the page):
 *   data-ov-preview="URL"          a short muted video (MP4; an address ending .m3u8 is HLS)
 *   data-ov-preview-webm="URL"     the same as WebM, tried first
 *   data-ov-preview-hls="URL"      an HLS playlist (a live picture): native HLS, the page's Hls, or OVCardPreview.hlsSrc
 *   data-ov-preview-strip="URL"    pictures side by side in one image (a storyboard); data-ov-preview-frames="10" or "5x4"
 *   data-ov-preview-poster="URL"   the still shown instead of motion
 *   data-ov-preview-auto           plays by itself while most of it is on screen (a live card); a hand's card goes first
 *   data-ov-preview-box            on a child: where the preview is drawn and held (the card's picture); else the card
 * A mouse resting on the card, keyboard focus on it, or a finger holding its picture for 350 ms plays it, one at a time,
 * muted, with a thin line for how far it has played. On a phone sliding moves through it; letting go ends it and opens
 * nothing; a finger that moves first is a scroll; the next hold on the same card, or one outside the picture, is the
 * browser's own menu; a card the page removed never starts. Calm, Off and Data: Saver get a still (the poster, the
 * strip's middle, or the video's middle). Nothing is loaded before. navbar.js loads this file once a page has such a card.
 * The card hears ov:card-preview ({ on, video }) when one starts and stops (Live counts preview views with it).
 */
(function (root) {
    'use strict';
    if (typeof document === 'undefined' || (root.OVCardPreview && root.OVCardPreview.stop)) return;
    const preset = root.OVCardPreview || {};
    const CSS_REV = { 'ov-card-preview.css': '86e6024f0129' };
    const SELF = (document.currentScript && document.currentScript.src) || '';
    const SEL = '[data-ov-preview],[data-ov-preview-hls],[data-ov-preview-strip]';
    const AUTO = '[data-ov-preview-auto]';
    const REST = 250, HOLD = 350;
    const html = document.documentElement;
    const safe = (u) => (typeof u === 'string' && /^(https:\/\/|\/(?!\/))/.test(u) ? u : '');
    const attr = (c, n) => safe(c.getAttribute(n));
    const boxOf = (card) => card.querySelector('[data-ov-preview-box]') || card;
    // A card with an address to play: OpenVibe.Live's paste cards carry data-ov-preview as an OvPreview tip's JSON.
    const playable = (c) => !!(attr(c, 'data-ov-preview') || attr(c, 'data-ov-preview-hls') || attr(c, 'data-ov-preview-strip'));
    let look = document.getElementById('ov-card-preview-css');
    if (!look) {
        look = document.createElement('link'); look.id = 'ov-card-preview-css'; look.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(SELF);
        look.href = (at ? at[1] : '/shared/') + 'ov-card-preview.css?v=' + CSS_REV['ov-card-preview.css'];
        look.addEventListener('load', () => choose());
        document.head.appendChild(look);
    }
    // A still instead of motion: Calm, Off, Data: Saver, or the browser's data saver unless the person chose Full.
    function quiet() {
        const m = html.getAttribute('data-ov-motion'), d = html.getAttribute('data-ov-data');
        if (m === 'off' || m === 'reduced' || d === 'saver') return true;
        if (!m && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
        try { const n = navigator.connection; return d !== 'full' && !!(n && (n.saveData || /^(slow-2g|2g)$/.test(String(n.effectiveType || '')))); } catch (e) { return false; }
    }

    let cur = null;               // the one playing: { card, box, el, bar, hls, still, frames, at, timer, moved }
    let hand = null;              // the card a mouse, a key or a finger asks for
    let rest = 0, asking = null;  // the mouse's or the key's 250 ms, and the card it is for
    const seen = new Map();       // auto cards on screen → how much of each is in view
    const loud = new Set();       // the page's own sounds playing: no card plays by itself over them
    const failed = new WeakSet(); // cards whose preview did not load: none of them plays by itself again on this page
    const held = { card: null, timer: 0, x: 0, y: 0, on: false, spent: false, gone: false, last: null, eat: false, move: null };

    // A sound counts while it plays aloud on the page: one paused, muted or taken off the page (its pause never reaches
    // the document then) no longer holds back a card that plays by itself.
    const aloud = (m) => m.isConnected && !m.paused && !m.ended && !m.muted && m.volume > 0;
    function choose() {
        for (const m of loud) if (!aloud(m)) loud.delete(m);
        let pick = hand && hand.isConnected ? hand : null;
        if (!pick && !loud.size && !quiet()) {
            let best = 0.6;
            for (const [c, r] of seen) if (c.isConnected && c.matches(AUTO) && playable(c) && !failed.has(c) && r >= best) { pick = c; best = r; }
        }
        if (document.hidden) pick = null;
        if (pick === (cur && cur.card)) return;
        stop();
        if (pick && pick.isConnected && look.sheet) start(pick);
    }
    const tell = (card, on, video) => { try { card.dispatchEvent(new CustomEvent('ov:card-preview', { bubbles: true, detail: { on, video: video || null } })); } catch (e) { /* old browser */ } };
    const progress = (e, f) => { if (e.bar) e.bar.style.setProperty('--ovcp-p', String(Math.max(0, Math.min(1, f)))); };
    const shown = (e) => { if (cur === e) e.el.classList.add('is-on'); };
    // Its file did not come (a 404, a 5xx, a picture that did not load, no way to play HLS): the preview ends and the
    // card keeps its picture; the next card that plays by itself takes the place, and the hand that asked is spent.
    function fail(e) { if (cur !== e) return; failed.add(e.card); if (hand === e.card) hand = null; stop(); choose(); }

    function start(card) {
        const box = boxOf(card), still = quiet();
        const src = attr(card, 'data-ov-preview'), webm = attr(card, 'data-ov-preview-webm'), strip = attr(card, 'data-ov-preview-strip'), poster = attr(card, 'data-ov-preview-poster');
        const m3u8 = /\.m3u8([?#]|$)/i.test(src), hls = attr(card, 'data-ov-preview-hls') || (m3u8 ? src : ''), mp4 = m3u8 ? '' : src;
        const e = { card, box, still, el: null, bar: null, hls: null, frames: null, at: 0, timer: 0, moved: false };
        if (still && poster) {
            e.el = document.createElement('img'); e.el.alt = ''; e.el.decoding = 'async';
            e.el.addEventListener('load', () => shown(e)); e.el.addEventListener('error', () => fail(e)); e.el.src = poster;
        } else if (strip && (still || (!mp4 && !hls && !webm))) e.el = stripOf(e, strip);
        else if (mp4 || webm || (hls && !still)) e.el = videoOf(e, mp4, webm, still ? '' : hls);
        else return;
        e.el.classList.add('ovcp-media'); e.el.setAttribute('aria-hidden', 'true');
        cur = e;
        if (getComputedStyle(box).position === 'static') { box.classList.add('ovcp-box'); e.moved = true; }
        const pic = box.querySelector(':scope > img, :scope > picture');
        box.insertBefore(e.el, pic ? pic.nextSibling : box.firstChild);
        if (!still && (e.el.tagName !== 'VIDEO' || e.el.loop)) {
            e.bar = document.createElement('span'); e.bar.className = 'ovcp-bar'; e.bar.setAttribute('aria-hidden', 'true'); box.appendChild(e.bar);
        }
        card.classList.add('ovcp-playing');
        tell(card, true, e.el.tagName === 'VIDEO' ? e.el : null);
    }
    function videoOf(e, mp4, webm, hls) {
        const v = document.createElement('video');
        v.muted = true; v.defaultMuted = true; v.playsInline = true; v.disablePictureInPicture = true; v.tabIndex = -1;
        v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
        v.loop = !hls; v.preload = e.still ? 'metadata' : 'auto';
        const play = () => { if (cur !== e || e.still) return; const p = v.play(); if (p && p.catch) p.catch(() => { /* refused: the picture stays */ }); };
        v.addEventListener('playing', () => shown(e));
        v.addEventListener('timeupdate', () => { if (v.duration > 0 && Number.isFinite(v.duration)) progress(e, v.currentTime / v.duration); });
        v.addEventListener('loadedmetadata', () => { if (cur === e && e.still && v.duration > 0 && Number.isFinite(v.duration)) v.currentTime = v.duration / 2; });
        v.addEventListener('seeked', () => { if (e.still) shown(e); });
        // The video's own address failed, or the last of its sources (a source's error does not bubble: caught here).
        v.addEventListener('error', (x) => { if (x.target === v || x.target === v.lastElementChild) fail(e); }, true);
        if (hls) {
            const native = v.canPlayType('application/vnd.apple.mpegurl');
            if (native || root.Hls || api.hlsSrc || (!mp4 && !webm)) {
                if (native) { v.src = hls; queueMicrotask(play); return v; }
                hlsLib().then((Hls) => {
                    if (cur !== e) return;
                    if (!Hls.isSupported()) { fail(e); return; }
                    const h = new Hls({ maxBufferLength: 6, backBufferLength: 0, liveSyncDurationCount: 2, startLevel: 0, capLevelToPlayerSize: true });
                    e.hls = h; h.loadSource(hls); h.attachMedia(v);
                    h.on(Hls.Events.MANIFEST_PARSED, play);
                    h.on(Hls.Events.ERROR, (_x, d) => { if (d && d.fatal) fail(e); });
                }).catch(() => fail(e));
                return v;
            }
            v.loop = true;
        }
        if (webm) {
            const add = (u, type) => { const s = document.createElement('source'); s.src = u; s.type = type; v.appendChild(s); };
            add(webm, 'video/webm'); if (mp4) add(mp4, 'video/mp4');
        } else v.src = mp4;
        queueMicrotask(play);
        return v;
    }
    let hlsLoading = null;
    function hlsLib() {
        if (root.Hls) return Promise.resolve(root.Hls);
        if (!api.hlsSrc) return Promise.reject(new Error('no hls.js'));
        hlsLoading = hlsLoading || new Promise((ok, no) => {
            const s = document.createElement('script'); s.src = api.hlsSrc; s.async = true;
            s.onload = () => (root.Hls ? ok(root.Hls) : no(new Error('hls.js')));
            s.onerror = () => { hlsLoading = null; no(new Error('hls.js')); };
            document.head.appendChild(s);
        });
        return hlsLoading;
    }
    function stripOf(e, url) {
        const el = document.createElement('span');
        el.style.backgroundImage = `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`;
        const im = new Image();
        im.onerror = () => fail(e);
        im.onload = () => {
            if (cur !== e || !im.naturalHeight) return;
            const g = /^(\d{1,3})(?:x(\d{1,3}))?$/.exec(e.card.getAttribute('data-ov-preview-frames') || ''), r = e.box.getBoundingClientRect();
            const cols = Math.max(1, g ? +g[1] : Math.round((im.naturalWidth / im.naturalHeight) / ((r.width || 16) / (r.height || 9)))), rows = Math.max(1, g && g[2] ? +g[2] : 1);
            e.frames = { cols, rows, n: cols * rows };
            el.style.backgroundSize = `${cols * 100}% ${rows * 100}%`;
            frame(e, e.still ? Math.floor((e.frames.n - 1) / 2) : 0);
            shown(e);
            if (!e.still && e.frames.n > 1) e.timer = setInterval(() => frame(e, (e.at + 1) % e.frames.n), 400);
        };
        im.src = url;
        return el;
    }
    function frame(e, i) {
        const { cols, rows, n } = e.frames;
        e.at = i;
        e.el.style.backgroundPosition = `${cols > 1 ? ((i % cols) / (cols - 1)) * 100 : 0}% ${rows > 1 ? (Math.floor(i / cols) / (rows - 1)) * 100 : 0}%`;
        progress(e, n > 1 ? i / (n - 1) : 1);
    }
    function stop() {
        const e = cur; cur = null;
        if (!e) return;
        clearInterval(e.timer);
        if (e.hls) { try { e.hls.destroy(); } catch (x) { /* gone */ } }
        if (e.el.tagName === 'VIDEO') { try { e.el.pause(); } catch (x) { /* not started */ } e.el.removeAttribute('src'); e.el.replaceChildren(); try { e.el.load(); } catch (x) { /* */ } }
        e.el.remove(); if (e.bar) e.bar.remove();
        if (e.moved) e.box.classList.remove('ovcp-box');
        e.card.classList.remove('ovcp-playing');
        tell(e.card, false);
    }
    // Sliding a finger (or the frames of a strip) moves through it; a still stays a still.
    function scrub(f) {
        const e = cur;
        if (!e || e.still) return;
        if (e.frames) { clearInterval(e.timer); e.timer = 0; frame(e, Math.round(f * (e.frames.n - 1))); return; }
        const v = e.el;
        if (v.tagName !== 'VIDEO' || e.hls || !v.loop || !(v.duration > 0) || !Number.isFinite(v.duration)) return;
        if (!v.paused) v.pause();
        v.currentTime = f * v.duration;
    }

    // A mouse resting on a card, or keyboard focus on it (or on the link around it). A card the page removes in the 250 ms
    // (or swaps out and back) has its ask cancelled: put back, it waits for a fresh hover or focus.
    const unask = () => { clearTimeout(rest); asking = null; };
    const ask = (card, ok) => { unask(); asking = card; rest = setTimeout(() => { asking = null; if (card.isConnected && ok()) { hand = card; choose(); } }, REST); };
    const leave = (card) => { unask(); if (hand && hand === card) { hand = null; choose(); } };
    const cardAt = (t) => (t && t.matches && t.matches(SEL) ? t : null);
    document.addEventListener('pointerenter', (e) => { const c = e.pointerType === 'mouse' && cardAt(e.target); if (c && playable(c)) ask(c, () => true); }, true);
    document.addEventListener('pointerleave', (e) => { const c = e.pointerType === 'mouse' && cardAt(e.target); if (c) leave(c); }, true);
    document.addEventListener('focusin', (e) => {
        const t = e.target, card = (t.closest && t.closest(SEL)) || (t.matches && t.matches('a[href]') ? t.querySelector(SEL) : null);
        let keys = true;
        try { keys = t.matches(':focus-visible'); } catch (x) { /* an older browser: focus counts */ }
        if (card && keys && playable(card)) ask(card, () => document.activeElement === t);
    });
    document.addEventListener('focusout', (e) => {
        const t = e.target;
        if (hand && (hand.contains(t) || t.contains(hand)) && !(e.relatedTarget && hand.contains(e.relatedTarget))) leave(hand);
    });

    // A finger holding a card's picture for 350 ms (everything #1346 settled for the kit's cards).
    function release(e) {
        clearTimeout(held.timer); held.timer = 0;
        const c = held.card; held.card = null;
        if (c) { c.classList.remove('ovcp-pressing'); c.removeEventListener('touchmove', held.move); c.removeEventListener('touchend', release); c.removeEventListener('touchcancel', release); }
        const was = held.on || held.spent;
        held.on = held.spent = false;
        if (!was) return;
        if (hand && hand === c) { hand = null; choose(); }
        // The lift is the preview's, never a tap: on this card, or on whatever slid under the finger (Live #2078).
        if (e) { held.eat = true; if (e.cancelable) e.preventDefault(); }
    }
    document.addEventListener('touchstart', (e) => {
        held.eat = false;
        release();
        const t = e.touches[0], card = e.target.closest && e.target.closest(SEL);
        if (!card || !t || e.touches.length !== 1 || !playable(card)) return;
        const r = boxOf(card).getBoundingClientRect(), ctl = e.target.closest('button, summary, input, select, textarea, details');
        if (t.clientX < r.left || t.clientX > r.right || t.clientY < r.top || t.clientY > r.bottom || (ctl && ctl !== card && card.contains(ctl))) return;
        // The next hold on a card just previewed is the browser's (its menu for the link).
        if (held.last === card) { held.last = null; return; }
        held.last = null;
        Object.assign(held, { card, x: t.clientX, y: t.clientY, gone: false });
        held.move = (ev) => {
            const m = ev.touches[0];
            if (!m) return;
            if (held.timer && Math.hypot(m.clientX - held.x, m.clientY - held.y) > 10) { release(); return; }
            if (!held.on) return;
            if (ev.cancelable) ev.preventDefault();
            const b = boxOf(card).getBoundingClientRect();
            scrub(Math.max(0, Math.min(1, (m.clientX - b.left) / (b.width || 1))));
        };
        // On the card itself: a card the page removed still hears its finger, the document no longer does.
        card.addEventListener('touchmove', held.move, { passive: false });
        card.addEventListener('touchend', release); card.addEventListener('touchcancel', release);
        card.classList.add('ovcp-pressing');
        held.timer = setTimeout(() => {
            held.timer = 0;
            // Read again when it is due: a card the page removed (or swapped out and back) in the 350 ms starts nothing.
            if (!card.isConnected || held.gone) { card.classList.remove('ovcp-pressing'); held.spent = true; return; }
            held.on = true; held.last = card; unask(); hand = card; choose();
            // Nothing to show (a live picture under Calm with no still, its look not there yet): the hold is the browser's.
            if (!cur || cur.card !== card) { held.on = false; held.last = null; hand = null; card.classList.remove('ovcp-pressing'); choose(); }
        }, HOLD);
    }, { capture: true, passive: true });
    document.addEventListener('contextmenu', (e) => { if (held.timer || held.on) e.preventDefault(); }, true);
    const fresh = () => { held.eat = false; };
    document.addEventListener('pointerdown', fresh, { capture: true, passive: true });
    document.addEventListener('keydown', fresh, { capture: true, passive: true });
    document.addEventListener('click', (e) => { if (!held.eat) return; held.eat = false; e.preventDefault(); e.stopImmediatePropagation(); }, true);

    // Cards that play by themselves: watched while they are on screen, also the ones a page adds later.
    const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => {
        for (const x of es) { if (x.isIntersecting) seen.set(x.target, x.intersectionRatio); else seen.delete(x.target); }
        choose();
    }, { threshold: [0, 0.6, 0.8, 1] }) : null;
    const watched = new WeakSet();
    // A card put back on the page (a cleared search, a list in a new order) is watched anew: Chrome's observer often never
    // reports one that was away for a moment again, and it stayed a still for good (half the time, 12-29).
    const find = (n, back) => { if (!io) return; const one = (c) => { if (watched.has(c)) { if (!back) return; io.unobserve(c); } watched.add(c); io.observe(c); }; if (n.matches(AUTO)) one(n); if (n.firstElementChild) n.querySelectorAll(AUTO).forEach(one); };
    find(html);
    if (typeof MutationObserver === 'function') new MutationObserver((recs) => {
        let changed = false;
        for (const r of recs) {
            for (const n of r.removedNodes) if (n.nodeType === 1) {
                // A removed card gets no pointerleave or blur: its hold, its ask and its preview end here.
                if (held.card && n.contains(held.card)) held.gone = true;
                if (asking && n.contains(asking)) unask();
                if (hand && n.contains(hand)) { hand = null; changed = true; }
                if (cur && n.contains(cur.card)) { stop(); changed = true; }
                for (const c of seen.keys()) if (n.contains(c)) seen.delete(c);
                for (const m of loud) if (n.contains(m)) changed = true;
            }
            for (const n of r.addedNodes) if (n.nodeType === 1) find(n, true);
            // A card already on the page that becomes auto (it went live) is watched now; one that stops being auto
            // (its stream ended) no longer plays by itself.
            if (r.type === 'attributes') {
                find(r.target); changed = true;
                // The playing card's preview changed or was taken away (the item hidden, made private): not a moment more.
                if (cur && r.target === cur.card && r.attributeName !== 'data-ov-preview-auto') stop();
            }
        }
        if (changed) choose();
    }).observe(html, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-preview-auto', 'data-ov-preview', 'data-ov-preview-webm', 'data-ov-preview-hls', 'data-ov-preview-strip', 'data-ov-preview-poster'] });

    // The page's own sound stops a card that plays by itself; hidden tabs and a new Motion or Data choice end any. A sound
    // counts from the moment it is heard: when it starts aloud, or when one already playing muted (or at no volume) is
    // turned up; muted again or paused, it no longer does.
    const heard = (m) => { if (!m || (cur && m === cur.el) || loud.has(m) || !aloud(m)) return; loud.add(m); if (cur && cur.card !== hand) stop(); choose(); };
    document.addEventListener('play', (e) => heard(e.target), true);
    const quietNow = (e) => { if (loud.delete(e.target)) choose(); };
    ['pause', 'ended', 'emptied'].forEach((t) => document.addEventListener(t, quietNow, true));
    document.addEventListener('volumechange', (e) => { if (!loud.has(e.target)) heard(e.target); else if (!aloud(e.target)) quietNow(e); }, true);
    document.addEventListener('visibilitychange', () => choose());
    const anew = () => { hand = null; stop(); choose(); };
    if (root.addEventListener) root.addEventListener('ov:display', anew);
    try { navigator.connection.addEventListener('change', anew); } catch (e) { /* no connection info */ }

    // A site that has hls.js names it before this file loads: window.OVCardPreview = { hlsSrc: '/js/vendor/hls.min.js' }.
    const api = { stop: () => { hand = null; stop(); }, hlsSrc: safe(preset.hlsSrc) };
    root.OVCardPreview = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
