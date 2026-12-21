/**
 * OpenVibe overlays (Shared 4.152.0): small floating surfaces that stay with a person across pages and across OpenVibe
 * sites: a live channel's picture, a chat, an agent at work, a Codes task. The owner, 11-08: "move and resize it like
 * YouTube on Android", "a chat button for the room", "make it work across sites", "an SDK any site, agent, Vibe chat
 * or Codes can use".
 *
 *   OVOverlay.open({ id, src, title, href, live, side: { title, src }, aspect, w, corner, portable })  → handle
 *     src       a first-party https URL drawn in a sandboxed frame (Live's /embed/<name>, a chat room, an agent)
 *     title     shown on the card; href: where "open" goes (the full page); live: the LIVE badge
 *     side      a second frame the card's chat button opens beside it (a sheet above the app bar on a phone)
 *     portable  (default true) it follows the person to another OpenVibe site they open from a link
 *   OVOverlay.close(id) · OVOverlay.list() · OVOverlay.declare(id, descriptor | null)
 *     declare: a page that draws its own floating player (Live's mini player moves its <video>) says what to open on
 *     the next site, without this file drawing anything here.
 *   window.OVOverlayHere = (card) => boolean: a page that already shows what a carried card would (Live's channel page
 *     for its own embed) answers true, and that card is not opened on arrival.
 *
 * Handling (4.479.0, the owner, 12-21: "Why so different"): every floating player moves and looks the same. OVFloat
 * (ov-float.js) moves the card: drag it anywhere and it snaps to an edge near it, a flick carries it, the grip (bottom
 * right), two fingers or a double tap size it, the arrow keys move it; more than a third off a side, or thrown at it,
 * closes it. OVFloatUI (ov-float-ui.js) draws its controls: title, the LIVE or OFFLINE chip, close, sound, chat, open.
 * It sits between the navbar and the phone's app bar, never under either; its place and size are kept per kind of card
 * on this device. Both files load from beside this one when the page has not loaded them.
 *
 * Across sites: while a portable card is open (or declared), a same-tab click on a link to another OpenVibe site adds
 * `#ovo=<data>` to it; the next site's navbar sees it, loads this file and opens the same cards (the hash never
 * reaches a server, and is removed from the address at once). Only first-party https sources are ever opened: the
 * hosts below, checked again on arrival. Within one site the cards come back after a reload (sessionStorage).
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'overlay.css': '45a42b7f0ada' };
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

    if (!root || root.OVOverlay || typeof document === 'undefined') return;

    // Every source a card may frame, and every site a card may follow the person to.
    // Link shares are user-run apps; only its apex and Connect control panel are first-party.
    const FIRST_PARTY = /^(?:(?:connect\.)?openvibe\.link|(?:[a-z0-9-]+\.)*openvibe\.(?:live|chat|actor|codes|network|games|video|design|report|my|computer|tools|services|space|community|news|wiki|blog|mail|email|events|help|quest|rent|work|food|host|deals|coupons|trade|tips|vip|zone|run|search|today|surf|meme|vision|exchange|fun|cam|casino|tours|shoes|connect|media|pics|download|domains|studio|party|locker|watch|bot|inventory))$/;
    const KEY = 'ov-overlay';
    const MAX_CARDS = 3;
    const cards = new Map();      // id → card
    const declared = new Map();   // id → descriptor (drawn by the page itself)
    let styleEl = null, clicksWired = false;
    const changed = (reason, card) => { try { root.dispatchEvent(new CustomEvent('openvibe:player', { detail: { reason, card: card || current() } })); } catch { /* */ } };
    function current() {
        const live = [...declared.values(), ...cards.values()].map((c) => c.d || c).find((c) => c.live);
        return live ? { ...live } : null;
    }

    // Motion off (html[data-ov-motion=off], theme-loader.js) is the only setting that skips an effect; Calm plays it.
    const reduced = () => document.documentElement.getAttribute('data-ov-motion') === 'off';
    const phone = () => { try { return root.matchMedia('(max-width: 759px)').matches; } catch { return false; } };
    const fine = () => { try { return root.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { return false; } };

    /** A first-party https URL, or null. */
    function safeSrc(u) {
        try {
            const url = new URL(String(u || ''), root.location.href);
            if (/--[^.]+\.openvibe\.(?:link|website)$/.test(url.hostname)) return null;
            if (url.protocol !== 'https:' && !(url.origin === root.location.origin && /^https?:$/.test(url.protocol))) return null;
            if (url.origin !== root.location.origin && !FIRST_PARTY.test(url.hostname)) return null;
            return url.href;
        } catch { return null; }
    }
    const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, '').slice(0, n);

    /** A descriptor as it may travel: only these fields, every URL checked. */
    function portableOf(d) {
        const src = safeSrc(d && d.src);
        if (!src) return null;
        const out = { id: clean(d.id || 'card', 40).replace(/[^a-z0-9_-]/gi, '') || 'card', src, title: clean(d.title, 80), live: !!d.live, sound: !!d.sound };
        const href = safeSrc(d.href); if (href) out.href = href;
        const side = d.side && safeSrc(d.side.src); if (side) out.side = { src: side, title: clean(d.side.title, 80) };
        if (Number(d.aspect) > 0.3 && Number(d.aspect) < 4) out.aspect = Number(d.aspect);
        return out;
    }

    const ICON = {
        muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9.5l5 5M22 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    };

    function styles() { cssLink('ov-overlay-style', 'overlay.css', CSS_REV['overlay.css']); }

    // ── The shell (12-21, the owner: "Why so different"): OVFloat moves every card the way it moves Live's PiP (drag, a
    // flick, two fingers, its grip, a double tap, the arrow keys, a place kept per kind of card) and OVFloatUI draws the
    // one look of every floating player. A card floats over the page (fixed, a child of <body> that is never moved: a
    // moved <iframe> reloads, and the stream would start again on every drag), and after each drop it comes back
    // between the navbar and the phone's app bar, never under either. A card thrown off a side closes (the owner, 11-08:
    // "like YouTube on Android"). Both files load from beside this one when the page has not.
    const BASE_URL = (() => { const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF); return at ? at[1] : '/shared/'; })();
    function need(name, file) {
        if (root[name]) return Promise.resolve(root[name]);
        let sc = document.getElementById(`ovo-need-${file}`);
        if (sc && sc.dataset.done) return Promise.resolve(root[name] || null);
        if (!sc) {
            sc = document.createElement('script'); sc.id = `ovo-need-${file}`; sc.src = BASE_URL + file; sc.async = false;
            const done = () => { sc.dataset.done = '1'; };
            sc.addEventListener('load', done, { once: true }); sc.addEventListener('error', done, { once: true });
            document.head.appendChild(sc);
        }
        return new Promise((ok) => {
            sc.addEventListener('load', () => ok(root[name] || null), { once: true });
            sc.addEventListener('error', () => ok(null), { once: true });
        });
    }
    // Where a card may sit: between the navbar and the phone's app bar (the window's client box, no scrollbar).
    function area() {
        const de = document.documentElement, w = de.clientWidth || root.innerWidth, h = de.clientHeight || root.innerHeight;
        const nav = document.querySelector('.openvibe-navbar');
        const nr = nav ? nav.getBoundingClientRect() : null;
        const bar = document.querySelector('.ovnav-appbar');
        const br = bar ? bar.getBoundingClientRect() : null;
        const top = nr && nr.bottom > 0 ? Math.round(nr.bottom) : 0;
        const bottom = br && br.height && br.top < h ? Math.round(br.top) : h;
        return { left: 0, right: w, width: w, top, bottom, height: Math.max(0, bottom - top), vh: h };
    }
    // After a drop, a resize or a scroll: back between the bars (its own layout top, never a landing's transform).
    function keepClear(c) {
        if (!c.float || c.el.classList.contains('is-lifted')) return;
        const a = area(), m = 8, top = parseFloat(getComputedStyle(c.el).top) || 0, h = c.el.offsetHeight;
        const want = Math.min(Math.max(top, a.top + m), Math.max(a.top + m, a.bottom - m - h));
        if (Math.abs(want - top) >= 1 && a.vh) c.float.set({ y: want / a.vh }, { save: true });
    }
    // Where a new card starts when nothing is kept for its kind: a free corner (the bottom right first), 360 px on a
    // desktop and 240 px on a phone, as OVFloat's fractions of the area.
    function startAt(c, want) {
        const used = new Set([...cards.values()].filter((o) => o !== c && o.corner).map((o) => o.corner));
        const corner = used.has(want) ? (['br', 'bl', 'tr', 'tl'].find((k) => !used.has(k)) || want) : want;
        const a = area(), m = phone() ? 10 : 16;
        const px = Math.min(phone() ? Math.min(240, a.width * 0.56) : 360, a.width - 2 * m);
        const h = px / c.aspect;
        c.corner = corner;
        const y = corner[0] === 't' ? a.top + 8 : Math.max(a.top + 8, a.bottom - m - h);
        return { w: px / a.width, x: corner[1] === 'l' ? m / a.width : (a.width - px - m) / a.width, y: y / a.vh, mode: 'float' };
    }
    function mount(c) {
        Promise.all([need('OVFloat', 'ov-float.js'), need('OVFloatUI', 'ov-float-ui.js')]).then(([F, UI]) => {
            if (!cards.has(c.id) || c.float) return;
            if (UI) {
                c.ui = UI(c.el, {
                    title: c.d.title || 'OpenVibe', state: stateOf(c),
                    sound: c.embed ? { muted: c.muted !== false, onToggle: () => sound(c) } : null,
                    chat: c.d.side ? { pressed: !!c.side, onToggle: () => toggleSide(c) } : null,
                    open: c.d.href ? { href: c.d.href } : null,
                    close: { onClose: () => close(c.id) },
                });
            }
            if (!F || !F.attach) return;
            const slot = [...cards.values()].filter((o) => o !== c && o.kindKey === c.kindKey).length;
            c.float = F.attach(c.el, {
                key: `ovo:${c.kindKey}${slot ? `:${slot}` : ''}`, aspect: c.aspect, viewport: 'client',
                defaults: startAt(c, c.want || 'br'),
                onChange: (pl) => {
                    if (!pl || c.leaving) return;
                    if (pl.tuck) { throwOff(c); return; }
                    if (c.lifted) c.lifted = null;   // moved by hand while the phone's chat sheet was open: that is its place now
                    keepClear(c);
                    placeSide(c);
                },
            });
            keepClear(c);
            placeSide(c);
        });
    }
    const stateOf = (c) => (c.embed ? (c.d.live ? 'live' : 'offline') : (c.d.live ? 'live' : ''));
    function sound(c) {
        const f = c.el.querySelector('.ovo-frame');
        try { f.contentWindow.postMessage({ type: 'ov-embed', cmd: c.muted === false ? 'mute' : 'unmute' }, new URL(f.src).origin); } catch { /* */ }
    }
    // Thrown off a side: OVFloat tucked it; this card fades and closes instead, once OVFloat has finished its drop (a
    // card taken off in the middle of it was put back in the page), and its kept place forgets the tuck.
    function throwOff(c) {
        if (c.leaving) return;
        c.leaving = true;
        c.el.classList.add('is-leaving');
        setTimeout(() => {
            try { c.float.set({ tuck: null }, { save: true, settle: true }); } catch { /* */ }
            close(c.id);
        }, reduced() ? 0 : 200);
    }

    // ── The side frame (a chat beside the picture; a sheet above the app bar on a phone) ──
    function toggleSide(c, force) {
        const open = force != null ? force : !c.side;
        if (!open) {
            const s = c.side; c.side = null;
            if (c.sideSurface) { c.sideSurface.destroy(); c.sideSurface = null; }
            if (s) { s.classList.remove('is-open'); setTimeout(() => s.remove(), reduced() ? 0 : 260); }
            if (c.ui) c.ui.update({ chatPressed: false });
            if (c.lifted && c.float && cards.has(c.id)) { const g = c.lifted; c.lifted = null; c.float.set(g); }
            return;
        }
        if (c.side || !c.d.side) return;
        const s = document.createElement('section');
        s.className = 'ovo-side';
        s.setAttribute('aria-label', c.d.side.title || `${c.d.title} chat`);
        const h = document.createElement('div'); h.className = 'ovo-side-h';
        const t = document.createElement('span'); t.textContent = c.d.side.title || `${c.d.title} · chat`;
        const x = button('Close the chat', ICON.close, () => toggleSide(c, false));
        h.append(t, x);
        const f = frame(c.d.side.src, c.d.side.title || 'Chat');
        f.style.pointerEvents = 'auto';
        s.append(h, f);
        document.body.appendChild(s);
        c.side = s;
        if (c.ui) c.ui.update({ chatPressed: true });
        placeSide(c);
        if (phone() && c.float) {   // above the sheet, where it can still be seen; put back when the sheet closes
            // the sheet's own place, not its rect (it is still sliding in)
            const a = area(), h = c.el.offsetHeight, top = root.innerHeight - (parseFloat(s.style.bottom) || 0) - (parseFloat(s.style.height) || 0);
            c.lifted = c.float.geom();
            c.float.set({ y: Math.max(a.top + 8, top - 8 - h) / (a.vh || 1) });
        }
        requestAnimationFrame(() => requestAnimationFrame(() => s.classList.add('is-open')));
    }
    function placeSide(c) {
        const s = c.side; if (!s) return;
        if (phone() && root.OVSurfaces && !c.sideSurface) {
            c.sideSurface = root.OVSurfaces.sheet({ el: s, opener: c.el.querySelector('[data-ovfu="chat"]'),
                header: s.querySelector('.ovo-side-h'), body: s.querySelector('iframe'), close: () => toggleSide(c, false) });
            c.sideSurface.open();
        } else if (!phone() && c.sideSurface) { c.sideSurface.destroy(); c.sideSurface = null; }
        const a = area(), r = c.el.getBoundingClientRect(), m = phone() ? 10 : 16;
        const b = { left: a.left + m, right: a.right - m, top: a.top + 8, bottom: a.bottom - m };
        if (phone()) {
            const sh = Math.round(Math.min(root.innerHeight * 0.55, b.bottom - b.top - Math.min(r.height, 200) - 12));
            Object.assign(s.style, { left: '8px', right: '8px', width: 'auto', top: 'auto', bottom: `${root.innerHeight - b.bottom}px`, height: `${sh}px` });
            s.style.setProperty('--ovo-origin', '50% 100%');
            return;
        }
        // beside the card's own place: above it when it sits low, below when high; on the side it leans to
        const right = r.left + r.width / 2 > (a.left + a.right) / 2, above = r.top + r.height / 2 > (a.top + a.bottom) / 2;
        const w = Math.max(320, r.width), sh = Math.min(460, b.bottom - b.top - 10);
        const left = Math.min(Math.max(b.left, right ? r.right - w : r.left), b.right - w);
        const top = above ? Math.max(b.top, r.top - sh - 10) : Math.min(r.bottom + 10, b.bottom - sh);
        Object.assign(s.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${sh}px`, right: 'auto', bottom: 'auto' });
        s.style.setProperty('--ovo-origin', `${right ? '100%' : '0%'} ${above ? '100%' : '0%'}`);
    }

    function button(label, icon, fn, cls) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = `ovo-b${cls ? ` ${cls}` : ''}`;
        b.setAttribute('aria-label', label); b.title = label; b.innerHTML = icon;
        b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
        return b;
    }
    function frame(src, title) {
        const f = document.createElement('iframe');
        f.className = 'ovo-frame';
        f.src = frameUrl(src);
        f.title = title || 'OpenVibe';
        f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms');
        f.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
        f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        return f;
    }
    function frameUrl(src) {
        try {
            const url = new URL(src);
            if (url.origin === root.location.origin || url.origin !== 'https://openvibe.live') return src;
            const match = /^\/embed\/([^/]+)$/.exec(url.pathname);
            if (!match) return src;
            const username = decodeURIComponent(match[1]);
            if (!/^[A-Za-z0-9_-]{1,40}$/.test(username)) return src;
            // All sites already allow Network frames; its player bridge frames Live.
            return `https://openvibe.network/frame/live/${encodeURIComponent(username)}?from=${encodeURIComponent(root.location.origin)}`;
        } catch { return src; }
    }

    // ── Opening and closing ──
    function open(desc) {
        const d = portableOf(desc);
        if (!d) return null;
        d.portable = desc.portable !== false;
        if (cards.has(d.id)) { const c = cards.get(d.id); if (c.ui) c.ui.show(); return handle(c); }
        if (cards.size >= MAX_CARDS) close(cards.keys().next().value);
        styles();
        wireClicks();
        const el = document.createElement('div');
        el.className = 'ovo-card is-new';
        el.id = `ovo-${d.id}`;
        el.setAttribute('role', 'region');
        el.tabIndex = 0;   // the arrow keys move it, + and − size it (OVFloat), Escape closes it
        const embed = /^\/embed\//.test(new URL(d.src).pathname);
        const c = { id: d.id, d, el, embed, side: null, corner: null, want: /^[tb][lr]$/.test(desc.corner || '') ? desc.corner : 'br', aspect: d.aspect || 16 / 9, kindKey: new URL(d.src).hostname.split('.').slice(-2).join('.') };
        el.style.setProperty('--ovo-ar', String(c.aspect));
        // The resting LIVE dot follows the embed's state (setLive), both ways; the chip says LIVE while the controls show.
        const dot = Object.assign(document.createElement('span'), { className: 'ovo-dot' });
        dot.setAttribute('aria-hidden', 'true');
        if (embed) {
            // Muted (the browser would not carry the sound over): the chip that turns it on, at rest as well.
            const chip = document.createElement('button');
            chip.type = 'button'; chip.className = 'ovo-unmute is-new';
            chip.innerHTML = `${ICON.muted}<span>Tap for sound</span>`;
            chip.setAttribute('aria-label', 'Turn the sound on');
            chip.addEventListener('click', (e) => { e.stopPropagation(); chip.classList.remove('is-new'); sound(c); });
            chip.addEventListener('pointerdown', (e) => e.stopPropagation());
            c.unmute = chip;
        }
        const mediaFrame = frame(d.src, d.title);
        if (d.sound && embed) mediaFrame.addEventListener('load', () => {
            try { mediaFrame.contentWindow.postMessage({ type: 'ov-embed', cmd: 'unmute' }, new URL(mediaFrame.src).origin); } catch { /* browser may require a new tap */ }
        });
        el.append(mediaFrame, dot, ...(c.unmute ? [c.unmute] : []));
        el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target === el) close(c.id); });
        el.addEventListener('animationend', () => el.classList.remove('is-new'), { once: true });
        cards.set(c.id, c);
        setLive(c, d.live);
        document.body.appendChild(el);
        mount(c);
        remember();
        changed('open', d);
        return handle(c);
    }
    function handle(c) {
        return { id: c.id, close: () => close(c.id), el: c.el, update: (u) => { if (u && u.title != null) { c.d.title = clean(u.title, 80); if (c.ui) c.ui.update({ title: c.d.title || 'OpenVibe' }); setLive(c, c.d.live); remember(); } } };
    }
    // 12-21 (the review of #965: the LIVE text went away offline but the red dot stayed, the card still announced "live" and
    // carried live:true to the next site, and a card opened offline never showed LIVE when the channel went live): the text,
    // the resting dot, the card's accessible name and what travels (list, current, the hand-off) all follow one state.
    function setLive(c, on) {
        c.d.live = !!on;
        const dot = c.el.querySelector('.ovo-dot'); if (dot) dot.hidden = !on;
        if (c.ui) c.ui.update({ state: stateOf(c) });
        c.el.classList.toggle('is-live', !!on);
        c.el.setAttribute('aria-label', `${c.d.title || 'OpenVibe'}${on ? ', live' : ''}, floating`);
    }
    function close(id) {
        const c = cards.get(id); if (!c) return;
        toggleSide(c, false);
        cards.delete(id);
        try { if (c.ui) c.ui.destroy(); } catch { /* */ }
        try { if (c.float) c.float.destroy(); } catch { /* */ }
        try { c.el.remove(); } catch { /* */ }
        remember();
        changed('close');
    }
    function list() { return [...cards.values()].map((c) => ({ ...c.d })); }
    function declare(id, desc) {
        const key = clean(id, 40);
        if (!desc) declared.delete(key); else { const d = portableOf({ ...desc, id: key }); if (d) declared.set(key, d); }
        if (declared.size) wireClicks();
        changed('declare');
    }

    // ── Within a site: the cards come back after a reload ──
    function remember() {
        try {
            const keep = [...cards.values()].filter((c) => c.d.portable).map((c) => portableOf(c.d)).filter(Boolean);
            if (keep.length) sessionStorage.setItem(KEY, JSON.stringify(keep)); else sessionStorage.removeItem(KEY);
        } catch { /* private mode */ }
    }

    // ── Across sites: a link to another OpenVibe site carries the cards in its hash ──
    const b64 = (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const unb64 = (s) => decodeURIComponent(escape(atob(String(s).replace(/-/g, '+').replace(/_/g, '/'))));
    function travelling() {
        const out = [...cards.values()].filter((c) => c.d.portable).map((c) => portableOf(c.d));
        for (const d of declared.values()) out.push(d);
        return out.filter(Boolean).slice(0, MAX_CARDS);
    }
    // 12-21 (the review of #965): exactly one hand-off, the current one, or none once the cards are closed; any older
    // ovo= in the link goes (a first touch that only opened a dropdown left one, and the next site opened a card as LIVE
    // after the channel had ended); the destination's other fragments stay.
    // Only the ovo= part goes; every other byte of the destination's fragment stays as it was ("#scores&&see&" is a jump a
    // site may read whole: splitting on & and joining again turned it into "#scores&see"). A hand-off is added as
    // "&ovo=…" (or "ovo=…" alone), so taking that exact text out gives back the original.
    const withoutOvo = (hash) => String(hash || '').replace(/^#/, '').replace(/&ovo=[^&]*/g, '').replace(/^ovo=[^&]*&?/, '');
    function handoffUrl(href) {
        try {
            const u = new URL(href, root.location.href);
            if (u.origin === root.location.origin || u.protocol !== 'https:' || !FIRST_PARTY.test(u.hostname)) return href;
            const stale = /(?:^#|&)ovo=/.test(u.hash);
            const list = travelling();
            const data = list.length ? b64(JSON.stringify(list)) : '';
            if (!data || data.length > 3000) {
                if (!stale) return href;
                u.hash = withoutOvo(u.hash);
                return u.href.replace(/#$/, '');
            }
            const rest = withoutOvo(u.hash);
            u.hash = rest ? `${rest}&ovo=${data}` : `ovo=${data}`;
            changed('handoff');
            return u.href;
        } catch { return href; }
    }
    function wireClicks() {
        if (clicksWired) return;
        clicksWired = true;
        document.addEventListener('click', (e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target && e.target.closest && e.target.closest('a[href]');
            if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
            // the browser follows the link as it was going to, with the cards; the link itself gets its own address back
            // right after, so a click that did not leave (a dropdown's first touch, a cancelled one) keeps no snapshot
            const base = a.dataset.ovoBase || a.href;
            const next = handoffUrl(base);
            if (next !== a.href) {
                a.dataset.ovoBase = base;
                a.href = next;
                setTimeout(() => { if (a.dataset.ovoBase) { a.href = a.dataset.ovoBase; delete a.dataset.ovoBase; } }, 0);
            }
        }, true);
    }
    /** On arrival: open the cards a link carried here, then take the hash out of the address. */
    function restore() {
        const m = /(?:^#|&)ovo=([A-Za-z0-9_-]{1,3000})/.exec(root.location.hash || '');
        let list = null;
        if (m) {
            try { list = JSON.parse(unb64(m[1])); } catch { list = null; }
            try {
                const u = new URL(root.location.href);
                const keep = withoutOvo(u.hash);
                u.hash = keep;
                root.history.replaceState(root.history.state, '', u.href.replace(/#$/, ''));
            } catch { /* */ }
        } else {
            try { list = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { list = null; }
        }
        if (!Array.isArray(list)) return 0;
        // A page that plays the same thing itself says so (window.OVOverlayHere = (card) => true): Live's channel page
        // for a card that frames its own embed, so one stream never plays twice.
        const here = typeof root.OVOverlayHere === 'function' ? root.OVOverlayHere : null;
        let n = 0;
        for (const d of list.slice(0, MAX_CARDS)) {
            let skip = false; try { skip = !!(here && here({ ...d })); } catch { skip = false; }
            if (!skip && open(d)) n += 1;
        }
        return n;
    }

    root.addEventListener('message', (e) => {
        const m = e.data;
        if (!m || m.type !== 'ov-embed' || m.event !== 'state') return;
        for (const c of cards.values()) {
            const f = c.el.querySelector('.ovo-frame');
            if (!f || e.source !== f.contentWindow || e.origin !== new URL(f.src).origin) continue;
            c.muted = !!m.muted;
            c.d.sound = !c.muted;
            c.d.playing = !!m.playing;
            if (c.ui) c.ui.update({ muted: c.muted });
            c.el.classList.toggle('is-muted', c.muted && !!m.playing);
            c.el.classList.toggle('is-narrow', c.el.getBoundingClientRect().width < 200);
            if (typeof m.title === 'string' && m.title && !c.d.title) handle(c).update({ title: m.title });
            if (typeof m.live === 'boolean' && m.live !== !!c.d.live) setLive(c, m.live);   // the current frame's state, both ways
            remember();
            changed('state', { ...c.d });
        }
    });
    let measuring = 0;
    const remeasure = () => {
        if (measuring || !cards.size) return;
        measuring = requestAnimationFrame(() => { measuring = 0; for (const c of cards.values()) { keepClear(c); placeSide(c); } });
    };
    root.addEventListener('resize', remeasure);
    root.addEventListener('scroll', remeasure, { passive: true });
    root.OVOverlay = { open, close, list, current, declare, handoffUrl, restore, safeSrc, _travelling: travelling };
    // After the page's own start-up (its scripts may set OVOverlayHere on DOMContentLoaded).
    const later = () => setTimeout(restore, 0);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later, { once: true }); else later();
})(typeof window !== 'undefined' ? window : null);
