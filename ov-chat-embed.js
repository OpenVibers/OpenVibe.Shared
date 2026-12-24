/* ov-chat-embed.js — OpenVibe.Chat in any page (openvibe-shared 4.454.0; the owner, 12-16: "make it so you can still access
   all the other features of our chat system like friends, servers, etc that exist on openvibe.chat from the chat tab of
   live tho, not just global, but adapted and customized in its own way for live using a modular and versatile system we
   can reuse on other sites for different purposes or reasons or servers or even a specific channel being a whole page on
   a site"; and the 12-16 "feels less like an iframe and lazily thrown in … more built into the site and page").

   OpenVibeChatEmbed.mount(box, {
       path: '/',                 Chat's page to open: '/' (Global), '/messages', '/s/<server>', '/s/<server>/<channel>' …
       shell: 'app',              how much of Chat: 'app' (all of it: the rail with Home and friends, Global, Vibe, every
                                  server), 'server' (one server: its channels and the conversation) or 'channel' (one
                                  channel as the whole page)
       token: () => token,        the person's Network token (or a Promise of it); null signs nobody in
       base: 'https://openvibe.chat',
       blend: true,               this page's background shows through the chat (else Chat keeps its own ground)
       wait: 'Opening chat',      the words beside the mark while it opens
       onSignin: () => {},        Chat's "Sign in" pressed (the page signs the person in, then handle.sendToken())
       onFallback: (why) => {},   the frame cannot work here (no answer, or this browser keeps no sign-in in a frame)
       keepRoom: false,           true: when this browser keeps no sign-in in the frame, the room opens again for a guest
                                  (read-only, as Chat shows it signed out) and onGuest('not signed in') runs, not onFallback
       onGuest: (why) => {},      the room stays but nobody is signed in inside it (keepRoom only)
       onReady: () => {},         Chat's own page is up
   }) → { frame, wrap, open(path), sendToken(), sendLook(), destroy() }

   What it does, the same way everywhere: the frame with no box of its own; the mark while it opens; the token to Chat's
   origin only and only to that frame (Chat keeps it as a Partitioned cookie) when each Chat page says hello, renewed every
   half hour; this page's look (its theme's colours, light or dark, blend, shell) before the token and again when the
   theme changes; the frame shown once Chat's own page (not its sign-in step) is up; onFallback after 12 s of silence or
   when the browser kept no sign-in. Chat's side: OpenVibe.Chat public/web/embed-app.js.

   The site menu (ask 34, 12-20, the owner: the button beside Global Chat opens "the SAME shared site menu as the navbar's,
   not a second one of its own"): once this page's navbar has its menu, each Chat page that says hello is told so,
   { type: 'ov-chat-menu-host', menu: true }; Chat's { type: 'ov-chat-menu' } then presses the bar's menu button
   (OpenVibeNavbar.toggleMenu: the same rows, order and look, a sheet on a phone, a panel on a computer, closed by Escape
   or a tap outside). A frame that is not on screen is not heard; a menu that cannot open (no shared menu, or its script
   failed to load on the first press) answers menu: false, once per press, and Chat keeps its own. */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-chat-embed.css': '683a611972a7' };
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

    if (root.OpenVibeChatEmbed) return;
    const doc = root.document;
    // The theme's colours a page shares with Chat (OpenVibe.Chat reads the same names: chat.css :root).
    const VARS = ['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-card', '--bg-hover', '--text-primary', '--text-secondary',
        '--text-muted', '--border', '--border-color', '--accent', '--accent-light', '--accent-strong', '--accent-hover', '--on-accent',
        '--on-accent-strong', '--danger', '--danger-text', '--success', '--success-text', '--warning', '--warning-text'];
    const SHELLS = ['app', 'server', 'channel'];
    function styles() { cssLink('ov-chat-embed-css', 'ov-chat-embed.css', CSS_REV['ov-chat-embed.css'], doc); }
    /** This page's look, as Chat takes it ('ov-chat-theme'). */
    function look(o) {
        const out = { type: 'ov-chat-theme', vars: {}, scheme: 'dark', blend: o.blend !== false, shell: SHELLS.includes(o.shell) ? o.shell : 'app' };
        try {
            const cs = root.getComputedStyle(doc.documentElement);
            VARS.forEach((k) => { const v = cs.getPropertyValue(k).trim(); if (v && v.length <= 200) out.vars[k] = v; });
            if (!out.vars['--border-color'] && out.vars['--border']) out.vars['--border-color'] = out.vars['--border'];
            const sc = String(cs.colorScheme || '');
            out.scheme = /dark/.test(sc) && !/light/.test(sc) ? 'dark' : (/light/.test(sc) && !/dark/.test(sc) ? 'light'
                : (doc.documentElement.getAttribute('data-theme-mode') === 'light' ? 'light' : 'dark'));
        } catch { /* the colours stay Chat's */ }
        return out;
    }
    /** This page's navbar, when it has the shared menu to open. */
    function siteMenu() {
        const n = root.OpenVibeNavbar;
        return n && typeof n.toggleMenu === 'function' && typeof n.hasMenu === 'function' && n.hasMenu() ? n : null;
    }
    function mount(box, opts) {
        const o = Object.assign({ path: '/', shell: 'app', base: 'https://openvibe.chat', blend: true, wait: 'Opening chat', timeoutMs: 12000 }, opts || {});
        if (!box || !doc) return null;
        let origin = '';
        try { origin = new URL(o.base).origin; } catch { return null; }
        styles();
        const wrap = doc.createElement('div'); wrap.className = 'ov-chat-embed';
        const frame = doc.createElement('iframe');
        frame.title = o.title || 'OpenVibe.Chat';
        frame.setAttribute('allow', 'microphone; camera; display-capture; autoplay; clipboard-write; fullscreen');
        frame.referrerPolicy = 'origin';
        const src = (path) => `${origin}/embed/app?path=${encodeURIComponent(/^\/(?!\/)/.test(String(path || '')) ? path : '/')}`;
        frame.src = src(o.path);
        const wait = doc.createElement('p'); wait.className = 'ov-chat-embed-wait'; wait.setAttribute('role', 'status');
        const mark = doc.createElement('span'); mark.className = 'ov-mark'; mark.setAttribute('data-state', 'busy'); mark.setAttribute('data-size', '44'); mark.setAttribute('aria-hidden', 'true');
        const words = doc.createElement('span'); words.textContent = o.wait;
        wait.append(mark, words);
        wrap.append(frame, wait);
        box.appendChild(wrap);
        const st = { sent: false, failed: false, guest: false, timer: 0, refresh: 0, mo: null, soon: 0, menuWait: 0, menuAsk: false, gone: false };
        const tokenNow = async () => { try { return typeof o.token === 'function' ? ((await o.token()) || null) : null; } catch { return null; } };
        const post = (msg, target) => { const w = target || frame.contentWindow; if (w) { try { w.postMessage(msg, origin); } catch { /* the frame went away */ } } };
        const sendLook = (target) => post(look(o), target);
        const sendToken = async (target) => { const t = st.guest ? null : await tokenNow(); st.sent = !!t; post({ type: 'ov-chat-token', token: t }, target); };
        // The navbar may draw after Chat's hello (it loads deferred): told as soon as it is there, for up to 10 s.
        const offerMenu = (target, n) => {
            clearTimeout(st.menuWait);
            if (siteMenu()) post({ type: 'ov-chat-menu-host', menu: true }, target);
            else if ((n || 0) < 40) st.menuWait = setTimeout(() => offerMenu(target, (n || 0) + 1), 250);
        };
        const pressMenu = (target) => {
            // Only the chat on screen: a request from a frame the page has hidden (another route) opens nothing.
            if (!wrap.isConnected || !frame.getClientRects().length) return;
            // A press while the menu's script loads is the same press (as the bar's button pressed twice then): one answer.
            if (st.menuAsk) return;
            const n = siteMenu();
            let asked;
            try { asked = n ? Promise.resolve(n.toggleMenu()) : Promise.resolve(false); } catch { asked = Promise.resolve(false); }
            st.menuAsk = true;
            // The menu opened, or not: only false (no menu, the load failed, a throw) withdraws the offer, so Chat opens its own.
            asked.then((ok) => ok === true, () => false).then((ok) => {
                st.menuAsk = false;
                if (!ok && !st.gone) post({ type: 'ov-chat-menu-host', menu: false }, target);
            });
        };
        const fallback = (why) => {
            if (st.failed) return;
            st.failed = true;
            api.destroy();
            if (typeof o.onFallback === 'function') { try { o.onFallback(why); } catch { /* the page's own */ } }
        };
        const onMessage = (e) => {
            if (st.failed || e.origin !== origin || e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return;
            if (e.data.type === 'ov-chat-hello') {
                sendLook(e.source);
                sendToken(e.source);
                offerMenu(e.source);
                if (e.data.path && !/^\/embed\//.test(String(e.data.path)) && !wrap.classList.contains('is-ready')) {
                    // The room itself is up: the deadline has done its job.
                    clearTimeout(st.timer);
                    wrap.classList.add('is-ready');
                    if (typeof o.onReady === 'function') { try { o.onReady(); } catch { /* */ } }
                } else if (!wrap.classList.contains('is-ready')) {
                    // A bootstrap hello (/embed/app) is NOT the room: keep a deadline running through
                    // channel readiness, restarted from this hello, so a missing/blocked channel or a
                    // failed session still reaches onFallback instead of spinning on "Opening chat"
                    // forever (12-20 review of the mini-player chat, Shared #933).
                    clearTimeout(st.timer);
                    st.timer = setTimeout(() => fallback('no answer'), o.timeoutMs);
                }
            } else if (e.data.type === 'ov-chat-signin') {
                if (typeof o.onSignin === 'function') { try { o.onSignin(); } catch { /* */ } }
            } else if (e.data.type === 'ov-chat-menu') {
                pressMenu(e.source);
            } else if (e.data.type === 'ov-chat-ready') {
                if (!st.sent || e.data.signed_in) return;
                // This browser kept no sign-in in the frame (Chat's bootstrap then stops at its own link and never opens the
                // room). keepRoom (off unless a page asks): the room opens again for a guest ({ token: null } signs the frame
                // out, Chat shows the room read-only) and the page is told, instead of the whole room giving way.
                if (!o.keepRoom || st.guest) { fallback('not signed in'); return; }
                st.guest = true;
                wrap.classList.add('is-guest');
                wrap.classList.remove('is-ready');
                clearTimeout(st.timer);
                st.timer = setTimeout(() => fallback('no answer'), o.timeoutMs);
                frame.src = src(o.path);
                if (typeof o.onGuest === 'function') { try { o.onGuest('not signed in'); } catch { /* the page's own */ } }
            }
        };
        root.addEventListener('message', onMessage);
        st.timer = setTimeout(() => fallback('no answer'), o.timeoutMs);
        st.refresh = setInterval(() => sendToken(), 30 * 60 * 1000);
        // Another theme picked here: the frame takes it too.
        if (typeof MutationObserver === 'function') {
            st.mo = new MutationObserver(() => { clearTimeout(st.soon); st.soon = setTimeout(() => sendLook(), 120); });
            st.mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mode', 'class', 'style'] });
        }
        const api = {
            frame, wrap,
            open(path) { wrap.classList.remove('is-ready'); frame.src = src(path); },
            sendToken: () => sendToken(),
            sendLook: () => sendLook(),
            destroy() {
                st.gone = true;
                clearTimeout(st.timer); clearInterval(st.refresh); clearTimeout(st.soon); clearTimeout(st.menuWait);
                if (st.mo) st.mo.disconnect();
                root.removeEventListener('message', onMessage);
                wrap.remove();
            },
        };
        return api;
    }
    root.OpenVibeChatEmbed = { mount, look: (o) => look(o || {}), VARS, SHELLS, version: 1 };
})(typeof window !== 'undefined' ? window : globalThis);
