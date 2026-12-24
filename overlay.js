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
 * Handling (one gesture set for every card): drag anywhere and it settles in the nearest corner, a flick carries it;
 * more than half off the side, or a sideways throw past the edge, closes it; the grip on its inner corner (mouse),
 * two fingers or a double tap resize it; a tap shows its controls (a mouse hover always does). It sits between the
 * navbar and the phone's app bar, never under either. Corner and size are kept per card kind on this device.
 *
 * Across sites: while a portable card is open (or declared), a same-tab click on a link to another OpenVibe site adds
 * `#ovo=<data>` to it; the next site's navbar sees it, loads this file and opens the same cards (the hash never
 * reaches a server, and is removed from the address at once). Only first-party https sources are ever opened: the
 * hosts below, checked again on arrival. Within one site the cards come back after a reload (sessionStorage).
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'overlay.css': '7da98e497bdb', 'ov-chat-embed.js': '543fc055b615' };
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
        const side = d.side && safeSrc(d.side.src); if (side) { out.side = { src: side, title: clean(d.side.title, 80) }; if (typeof d.side.channel === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(d.side.channel)) out.side.channel = d.side.channel; }
        if (Number(d.aspect) > 0.3 && Number(d.aspect) < 4) out.aspect = Number(d.aspect);
        return out;
    }

    const ICON = {
        chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
        open: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-8.5 8.5M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
        sound: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        muted: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M17 9.5l5 5M22 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
        close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
        grip: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13L13 3M8 13l5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    };

    function styles() { cssLink('ov-overlay-style', 'overlay.css', CSS_REV['overlay.css']); }

    // ── Where a card may sit: between the navbar and the phone's app bar ──
    function bounds() {
        const nav = document.querySelector('.openvibe-navbar');
        const nr = nav ? nav.getBoundingClientRect() : null;
        const top = Math.max(8, nr && nr.bottom > 0 ? nr.bottom + 8 : 64);
        const bar = document.querySelector('.ovnav-appbar');
        const barH = bar ? bar.getBoundingClientRect().height : 0;
        const m = phone() ? 10 : 16;
        return { left: m, right: root.innerWidth - m, top, bottom: root.innerHeight - barH - m };
    }
    const heightOf = (c, w) => Math.round(w / c.aspect);
    function clampW(w) {
        const min = phone() ? 160 : 220, max = Math.min(phone() ? root.innerWidth - 20 : 640, root.innerWidth * (phone() ? 0.94 : 0.6));
        return Math.round(Math.max(min, Math.min(max, w)));
    }
    function cornerXY(c, corner, w) {
        const b = bounds(), h = heightOf(c, w);
        return { x: corner[1] === 'l' ? b.left : b.right - w, y: corner[0] === 't' ? b.top : Math.max(b.top, b.bottom - h) };
    }
    function place(c, x, y, w, settle) {
        c.x = x; c.y = y; c.w = w;
        c.el.classList.toggle('is-settling', !!settle && !reduced());
        c.el.style.setProperty('--ovo-w', `${w}px`);
        c.el.style.setProperty('--ovo-x', `${Math.round(x)}px`);
        c.el.style.setProperty('--ovo-y', `${Math.round(y)}px`);
        placeSide(c);
    }
    function settle(c, corner, w) {
        c.corner = corner;
        c.el.setAttribute('data-corner', corner);
        const p = cornerXY(c, corner, w);
        place(c, p.x, p.y, w, true);
        try { localStorage.setItem(`${KEY}:${c.kindKey}`, JSON.stringify({ corner, w })); } catch { /* private mode */ }
        c.el.classList.toggle('is-narrow', w < 200);   // the muted chip keeps only its icon on a small card
    }
    function nearest(c, x, y, w) {
        const b = bounds(), h = heightOf(c, w);
        return `${y + h / 2 < (b.top + b.bottom) / 2 ? 't' : 'b'}${x + w / 2 < (b.left + b.right) / 2 ? 'l' : 'r'}`;
    }
    function freeCorner(want, self) {
        const used = new Set([...cards.values()].filter((c) => c !== self).map((c) => c.corner));
        if (!used.has(want)) return want;
        return ['br', 'bl', 'tr', 'tl'].find((k) => !used.has(k)) || want;
    }
    function showUi(c) {
        c.el.classList.add('is-ui');
        clearTimeout(c.idle);
        c.idle = setTimeout(() => { if (!c.el.matches(':focus-within')) c.el.classList.remove('is-ui'); }, 3200);
    }

    // ── One gesture set: drag (a flick carries it, off the side closes it), pinch and the grip resize, double tap ──
    function wire(c) {
        const box = c.el, pts = new Map(), vel = [];
        const capture = (id) => { try { box.setPointerCapture(id); } catch { /* a pointer the browser no longer tracks */ } };
        let drag = null, pinch = null, grip = null, lastTap = 0;
        box.addEventListener('pointerdown', (e) => {
            if (e.target.closest('.ovo-b')) return;
            if (e.target.closest('.ovo-grip')) { grip = { x: e.clientX, w: c.w }; capture(e.pointerId); e.preventDefault(); return; }
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            capture(e.pointerId);
            if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, w: c.w }; drag = null; return; }
            drag = { sx: e.clientX, sy: e.clientY, x: c.x, y: c.y, moved: false };
            vel.length = 0;
        });
        box.addEventListener('pointermove', (e) => {
            if (grip) { const w = clampW(grip.w + (e.clientX - grip.x) * (c.corner[1] === 'r' ? -1 : 1)); const p = cornerXY(c, c.corner, w); place(c, p.x, p.y, w, false); return; }
            if (!pts.has(e.pointerId)) return;
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pinch && pts.size === 2) {
                const [a, b] = [...pts.values()];
                const w = clampW(pinch.w * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d));
                const cx = c.x + c.w / 2, cy = c.y + heightOf(c, c.w) / 2;
                place(c, cx - w / 2, cy - heightOf(c, w) / 2, w, false);
                return;
            }
            if (!drag) return;
            const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
            if (!drag.moved && Math.hypot(dx, dy) < 6) return;
            if (!drag.moved) { drag.moved = true; box.classList.add('is-dragging'); }
            vel.push({ x: e.clientX, y: e.clientY, t: performance.now() }); if (vel.length > 6) vel.shift();
            place(c, drag.x + dx, drag.y + dy, c.w, false);
            const b = bounds();
            box.classList.toggle('is-leaving', c.x + c.w < b.left + c.w * 0.45 || c.x > b.right - c.w * 0.55);
        });
        const end = (e) => {
            if (grip) { grip = null; settle(c, c.corner, c.w); return; }
            pts.delete(e.pointerId);
            if (pinch) { if (pts.size < 2) { pinch = null; settle(c, nearest(c, c.x, c.y, c.w), c.w); } return; }
            if (!drag) return;
            const d = drag; drag = null;
            box.classList.remove('is-dragging');
            if (!d.moved) {
                const now = performance.now();
                if (now - lastTap < 300) { lastTap = 0; const big = c.w < clampW(phone() ? root.innerWidth : 520) * 0.8; settle(c, c.corner, clampW(big ? (phone() ? root.innerWidth - 20 : 520) : (phone() ? 200 : 320))); return; }
                lastTap = now;
                if (box.classList.contains('is-ui') && !fine()) { box.classList.remove('is-ui'); clearTimeout(c.idle); } else showUi(c);
                return;
            }
            let vx = 0, vy = 0;
            if (vel.length > 1) { const a = vel[0], z = vel[vel.length - 1]; const dt = Math.max(1, z.t - a.t); vx = (z.x - a.x) / dt; vy = (z.y - a.y) / dt; }
            const b = bounds(), tdx = c.x - d.x, tdy = c.y - d.y;
            const sideways = Math.abs(vx) > 1.2 && Math.abs(vx) > Math.abs(vy) * 1.5 && Math.abs(tdx) > Math.abs(tdy) * 2;
            const off = c.x + c.w < b.left + c.w * 0.45 || c.x > b.right - c.w * 0.55
                || (sideways && vx > 0 && c.x + c.w > b.right + c.w * 0.15) || (sideways && vx < 0 && c.x < b.left - c.w * 0.15);
            if (off) { flyOff(c, vx >= 0 || c.x > b.right - c.w ? 1 : -1); return; }
            box.classList.remove('is-leaving');
            settle(c, nearest(c, c.x + vx * 180, c.y + vy * 180, c.w), c.w);
        };
        box.addEventListener('pointerup', end);
        box.addEventListener('pointercancel', end);
        box.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(c.id); });
    }
    function flyOff(c, dir) {
        c.el.classList.remove('is-dragging');
        if (reduced()) { close(c.id); return; }
        c.el.classList.add('is-settling', 'is-leaving');
        c.el.style.setProperty('--ovo-x', `${dir > 0 ? root.innerWidth + 20 : -c.w - 20}px`);
        setTimeout(() => close(c.id), 300);
    }

    // ── The side frame (a chat beside the picture; a sheet above the app bar on a phone) ──
    // A live channel's chat is OpenVibe.Chat's embeddable room for that channel (M8-PIPCHAT), never Live's own
    // page in a frame: openvibe.live refuses framing in Firefox, and the room is Chat's to draw on every site.
    // The channel is named by the declarer (side.channel) or read from the Live URL older cards carry
    // (/popout/<name>, /@<name>, /embed/<name>); the embed signs in silently with this site's Network token
    // (OpenVibeNavbar.token(), the same source the dock and Chat's other embeds use).
    const CHAT_USER_RE = /^[A-Za-z0-9._-]{1,80}$/;
    function liveChannelOf(side) {
        if (!side) return null;
        if (typeof side.channel === 'string' && CHAT_USER_RE.test(side.channel)) return side.channel;
        try {
            const u = new URL(String(side.src || ''), root.location.href);
            const host = u.hostname;
            const live = /(^|\.)openvibe\.live$/.test(host) || host === 'localhost' || host === '127.0.0.1';
            if (!live) return null;
            const m = /^\/(?:popout|embed|channel|@)\/([^/?#]+)/.exec(u.pathname) || /^\/@([^/?#]+)/.exec(u.pathname);
            const name = m && decodeURIComponent(m[1]);
            return name && CHAT_USER_RE.test(name) ? name : null;
        } catch { return null; }
    }
    const chatBase = () => String(root.OpenVibeChatBase || 'https://openvibe.chat').replace(/\/+$/, '');
    const chatToken = () => { try { return root.OpenVibeNavbar && root.OpenVibeNavbar.token ? root.OpenVibeNavbar.token() : null; } catch { return null; } };
    // The helper goes by its content hash like every sibling (a release gives it a new URL, so no edge keeps an old copy
    // past a deploy), and a failed download is tried once more at once; a load that still fails is forgotten, so the
    // next time the chat opens it is fetched again instead of falling back for the rest of the page's life.
    let chatEmbedLoading = null;
    function loadChatEmbedOnce() {
        return new Promise((ok) => {
            const sc = document.createElement('script');
            const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
            const rev = CSS_REV['ov-chat-embed.js'];
            sc.src = (at ? at[1] : '/shared/') + 'ov-chat-embed.js' + (rev ? '?v=' + rev : '');
            sc.onload = () => ok(root.OpenVibeChatEmbed || null);
            sc.onerror = () => { sc.remove(); ok(null); };
            document.head.appendChild(sc);
        });
    }
    function loadChatEmbed() {
        if (root.OpenVibeChatEmbed) return Promise.resolve(root.OpenVibeChatEmbed);
        if (!chatEmbedLoading) {
            chatEmbedLoading = loadChatEmbedOnce().then((api) => api || loadChatEmbedOnce()).then((api) => {
                if (!api) chatEmbedLoading = null;
                return api;
            });
        }
        return chatEmbedLoading;
    }
    function channelLink(channel) {
        const a = document.createElement('a');
        a.href = `${chatBase()}/channel/${encodeURIComponent(channel)}`;
        a.target = '_blank'; a.rel = 'noopener';
        a.textContent = 'Open the channel chat';
        return a;
    }
    function sideChatFallback(holder, channel) {
        holder.textContent = '';
        const p = document.createElement('p'); p.className = 'ovo-side-fallback';
        p.appendChild(document.createTextNode('Chat could not load here. '));
        p.appendChild(channelLink(channel));
        holder.appendChild(p);
    }
    // This browser keeps no sign-in inside the frame: the room stays, read-only, and a line under it says where to talk.
    function sideChatGuest(holder, channel) {
        if (holder.querySelector('.ovo-side-note')) return;
        const p = document.createElement('p'); p.className = 'ovo-side-note'; p.setAttribute('role', 'status');
        p.appendChild(document.createTextNode('This browser keeps no sign-in inside the player, so you are reading as a guest. '));
        p.appendChild(channelLink(channel));
        holder.appendChild(p);
    }
    async function sideChat(c, holder, channel) {
        const api = await loadChatEmbed();
        if (!c.side || c.side.querySelector('.ovo-side-chat') !== holder) return;   // closed (or replaced) while loading
        if (!api || typeof api.mount !== 'function') { sideChatFallback(holder, channel); return; }
        let guest = false;
        try {
            c.chatEmbed = api.mount(holder, {
                base: chatBase(),
                path: `/channel/${encodeURIComponent(channel)}`,
                shell: 'channel',
                title: c.d.side.title || `${channel} chat`,
                token: chatToken,
                // A sign-in this browser cannot keep in the frame leaves the room readable, never gone (keepRoom).
                keepRoom: true,
                onGuest: () => { guest = true; if (c.side && c.side.querySelector('.ovo-side-chat') === holder) sideChatGuest(holder, channel); },
                // Chat's "Sign in" pressed inside the frame: the host signs the person in (the navbar's
                // login button runs the site's own onLogin — the same wiring ov-home.js uses); the frame
                // takes the fresh token on its next hello/refresh. As a guest the frame cannot keep any sign-in, so the
                // press goes to the link that opens the chat on its own instead of a sign-in that would not stick.
                onSignin: () => {
                    if (guest) { const a = holder.querySelector('.ovo-side-note a'); if (a) a.focus(); return; }
                    const b = document.getElementById('openvibe-login-btn'); if (b && typeof b.click === 'function') b.click();
                },
                onFallback: () => { if (c.chatEmbed) { try { c.chatEmbed.destroy(); } catch { /* */ } c.chatEmbed = null; } if (c.side && c.side.querySelector('.ovo-side-chat') === holder) sideChatFallback(holder, channel); },
            });
        } catch { sideChatFallback(holder, channel); }
    }
    function toggleSide(c, force) {
        const open = force != null ? force : !c.side;
        const btn = c.el.querySelector('[data-ovo="side"]');
        if (!open) {
            const s = c.side; c.side = null;
            if (c.chatEmbed) { try { c.chatEmbed.destroy(); } catch { /* */ } c.chatEmbed = null; }
            if (c.sideSurface) { c.sideSurface.destroy(); c.sideSurface = null; }
            if (btn) btn.setAttribute('aria-pressed', 'false');
            if (s) { s.classList.remove('is-open'); setTimeout(() => s.remove(), reduced() ? 0 : 260); if (cards.has(c.id)) settle(c, c.corner, c.w); }
            return;
        }
        if (c.side || !c.d.side) return;
        const s = document.createElement('section');
        s.className = 'ovo-side';
        s.setAttribute('aria-label', c.d.side.title || `${c.d.title} chat`);
        const h = document.createElement('div'); h.className = 'ovo-side-h';
        const t = document.createElement('span'); t.textContent = c.d.side.title || `${c.d.title} · chat`;
        const x = button('Close', ICON.close, () => toggleSide(c, false));
        h.append(t, x);
        const channel = liveChannelOf(c.d.side);
        if (channel) {
            const holder = document.createElement('div');
            holder.className = 'ovo-side-chat';
            s.append(h, holder);
            document.body.appendChild(s);
            c.side = s;
            sideChat(c, holder, channel);
        } else {
            const f = frame(c.d.side.src, c.d.side.title || 'Chat');
            f.style.pointerEvents = 'auto';
            s.append(h, f);
            document.body.appendChild(s);
            c.side = s;
        }
        if (btn) btn.setAttribute('aria-pressed', 'true');
        placeSide(c);
        // The sheet's own top, not its box while it slides in (the closed state is moved and scaled, so the box then sat
        // lower and the picture's bottom went under the chat at 390 px).
        if (phone()) { const b = bounds(); place(c, c.corner[1] === 'l' ? b.left : b.right - c.w, Math.max(b.top, s.offsetTop - heightOf(c, c.w) - 8), c.w, true); }
        requestAnimationFrame(() => requestAnimationFrame(() => s.classList.add('is-open')));
    }
    function placeSide(c) {
        const s = c.side; if (!s) return;
        if (phone() && root.OVSurfaces && !c.sideSurface) {
            c.sideSurface = root.OVSurfaces.sheet({ el: s, opener: c.el.querySelector('[data-ovo="side"]'),
                header: s.querySelector('.ovo-side-h'), body: s.querySelector('iframe'), close: () => toggleSide(c, false) });
            c.sideSurface.open();
        } else if (!phone() && c.sideSurface) { c.sideSurface.destroy(); c.sideSurface = null; }
        const b = bounds(), h = heightOf(c, c.w);
        if (phone()) {
            const sh = Math.round(Math.min(root.innerHeight * 0.55, b.bottom - b.top - h - 12));
            Object.assign(s.style, { left: '8px', right: '8px', width: 'auto', top: 'auto', bottom: `${root.innerHeight - b.bottom}px`, height: `${sh}px` });
            s.style.setProperty('--ovo-origin', '50% 100%');
            return;
        }
        const w = Math.max(320, c.w), sh = Math.min(460, b.bottom - b.top - 10);
        const left = Math.min(Math.max(b.left, c.corner[1] === 'r' ? c.x + c.w - w : c.x), b.right - w);
        const above = c.corner[0] === 'b';
        const top = above ? Math.max(b.top, c.y - sh - 10) : Math.min(c.y + h + 10, b.bottom - sh);
        Object.assign(s.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${sh}px`, right: 'auto', bottom: 'auto' });
        s.style.setProperty('--ovo-origin', `${c.corner[1] === 'r' ? '100%' : '0%'} ${above ? '100%' : '0%'}`);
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
        if (cards.has(d.id)) { const c = cards.get(d.id); showUi(c); return handle(c); }
        if (cards.size >= MAX_CARDS) close(cards.keys().next().value);
        styles();
        wireClicks();
        const el = document.createElement('div');
        el.className = 'ovo-card is-entering';
        el.id = `ovo-${d.id}`;
        el.setAttribute('role', 'region');
        el.setAttribute('aria-label', `${d.title || 'OpenVibe'}${d.live ? ', live' : ''}, floating`);
        const c = { id: d.id, d, el, x: 0, y: 0, w: 0, corner: 'br', side: null, idle: 0, aspect: d.aspect || 16 / 9, kindKey: new URL(d.src).hostname.split('.').slice(-2).join('.') };
        el.style.setProperty('--ovo-ar', String(c.aspect));
        const ui = document.createElement('div'); ui.className = 'ovo-ui';
        const top = document.createElement('div'); top.className = 'ovo-top';
        // The LIVE text and the resting dot are always there and follow the embed's state (setLive), both ways.
        { const l = document.createElement('span'); l.className = 'ovo-live'; l.textContent = 'LIVE'; top.appendChild(l); }
        const dot = Object.assign(document.createElement('span'), { className: 'ovo-dot' });
        dot.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span'); name.className = 'ovo-name'; name.textContent = d.title || '';
        top.append(name, button('Close', ICON.close, () => close(c.id), 'ovo-x'));
        const row = document.createElement('div'); row.className = 'ovo-row';
        // A player that speaks the embed messages (Live's /embed/<name>): its sound, and its state back (title, live, muted).
        const embed = /^\/embed\//.test(new URL(d.src).pathname);
        if (embed) {
            const snd = button('Turn the sound on', ICON.muted, () => {
                const f = el.querySelector('.ovo-frame');
                try { f.contentWindow.postMessage({ type: 'ov-embed', cmd: c.muted === false ? 'mute' : 'unmute' }, new URL(f.src).origin); } catch { /* */ }
                showUi(c);
            });
            snd.setAttribute('data-ovo', 'sound');
            row.appendChild(snd);
            // Muted (the browser would not carry the sound over): the chip that turns it on, at rest as well.
            const chip = document.createElement('button');
            chip.type = 'button'; chip.className = 'ovo-unmute is-new';
            chip.innerHTML = `${ICON.muted}<span>Tap for sound</span>`;
            chip.setAttribute('aria-label', 'Turn the sound on');
            chip.addEventListener('click', (e) => { e.stopPropagation(); chip.classList.remove('is-new'); snd.click(); });
            chip.addEventListener('pointerdown', (e) => e.stopPropagation());
            c.unmute = chip;
        }
        if (d.side) { const s = button('Chat', ICON.chat, () => { toggleSide(c); showUi(c); }); s.setAttribute('data-ovo', 'side'); s.setAttribute('aria-pressed', 'false'); row.appendChild(s); }
        if (d.href) row.appendChild(button('Open the full page', ICON.open, () => { root.location.href = d.href; }));
        ui.append(top, row);
        const grip = document.createElement('span'); grip.className = 'ovo-grip'; grip.innerHTML = ICON.grip; grip.setAttribute('aria-hidden', 'true');
        const mediaFrame = frame(d.src, d.title);
        if (d.sound && embed) mediaFrame.addEventListener('load', () => {
            try { mediaFrame.contentWindow.postMessage({ type: 'ov-embed', cmd: 'unmute' }, new URL(mediaFrame.src).origin); } catch { /* browser may require a new tap */ }
        });
        el.append(mediaFrame, dot, ui, ...(c.unmute ? [c.unmute] : []), grip);
        setLive(c, d.live);
        document.body.appendChild(el);
        cards.set(c.id, c);
        let pref = null; try { pref = JSON.parse(localStorage.getItem(`${KEY}:${c.kindKey}`) || 'null'); } catch { /* */ }
        const corner = freeCorner(desc.corner || (pref && /^[tb][lr]$/.test(pref.corner) ? pref.corner : 'br'), c);
        const w = clampW(desc.w || (pref && pref.w) || (phone() ? Math.min(240, root.innerWidth * 0.56) : 360));
        const p = cornerXY(c, corner, w);
        c.corner = corner; el.setAttribute('data-corner', corner);
        place(c, p.x, p.y, w, false);
        void el.offsetWidth;                      // the entering style is drawn once; dropping it now plays the entrance
        el.classList.add('is-settling');
        el.classList.remove('is-entering');
        wire(c);
        if (!fine()) showUi(c);
        remember();
        changed('open', d);
        return handle(c);
    }
    function handle(c) {
        return { id: c.id, close: () => close(c.id), el: c.el, update: (u) => { if (u && u.title != null) { c.d.title = clean(u.title, 80); const n = c.el.querySelector('.ovo-name'); if (n) n.textContent = c.d.title; setLive(c, c.d.live); remember(); } } };
    }
    // 12-21 (the review of #965: the LIVE text went away offline but the red dot stayed, the card still announced "live" and
    // carried live:true to the next site, and a card opened offline never showed LIVE when the channel went live): the text,
    // the resting dot, the card's accessible name and what travels (list, current, the hand-off) all follow one state.
    function setLive(c, on) {
        c.d.live = !!on;
        const l = c.el.querySelector('.ovo-live'); if (l) l.hidden = !on;
        const dot = c.el.querySelector('.ovo-dot'); if (dot) dot.hidden = !on;
        c.el.classList.toggle('is-live', !!on);
        c.el.setAttribute('aria-label', `${c.d.title || 'OpenVibe'}${on ? ', live' : ''}, floating`);
    }
    function close(id) {
        const c = cards.get(id); if (!c) return;
        toggleSide(c, false);
        cards.delete(id);
        clearTimeout(c.idle);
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
            const b = c.el.querySelector('[data-ovo="sound"]');
            if (b) { b.innerHTML = c.muted ? ICON.muted : ICON.sound; b.setAttribute('aria-label', c.muted ? 'Turn the sound on' : 'Mute'); b.title = b.getAttribute('aria-label'); }
            c.el.classList.toggle('is-muted', c.muted && !!m.playing);
            c.el.classList.toggle('is-narrow', c.el.getBoundingClientRect().width < 200);
            if (typeof m.title === 'string' && m.title && !c.d.title) handle(c).update({ title: m.title });
            if (typeof m.live === 'boolean' && m.live !== !!c.d.live) setLive(c, m.live);   // the current frame's state, both ways
            remember();
            changed('state', { ...c.d });
        }
    });
    root.addEventListener('resize', () => { for (const c of cards.values()) settle(c, c.corner, clampW(c.w)); });
    root.OVOverlay = { open, close, list, current, declare, handoffUrl, restore, safeSrc, _travelling: travelling };
    // After the page's own start-up (its scripts may set OVOverlayHere on DOMContentLoaded).
    const later = () => setTimeout(restore, 0);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later, { once: true }); else later();
})(typeof window !== 'undefined' ? window : null);
