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
       onReady: () => {},         Chat's own page is up
   }) → { frame, wrap, open(path), sendToken(), sendLook(), destroy() }

   What it does, the same way everywhere: the frame with no box of its own; the mark while it opens; the token to Chat's
   origin only and only to that frame (Chat keeps it as a Partitioned cookie) when each Chat page says hello, renewed every
   half hour; this page's look (its theme's colours, light or dark, blend, shell) before the token and again when the
   theme changes; the frame shown once Chat's own page (not its sign-in step) is up; onFallback after 12 s of silence or
   when the browser kept no sign-in; Chat's sidebar button in this page's shared navbar lead slot ONLY while the embedded
   frame is actually visible on the current host route and the shared navbar's lead slot really works (Chat sends
   ov-chat-sidebar { available, label, open }; the host confirms ov-chat-sidebar-host { active, open } after the button
   exists, points its aria-controls at the host iframe's local id, and replies ov-chat-sidebar-toggle on a click; when
   Chat closes the drawer the host puts focus back on its button; leaving the Chat route closes an open drawer, releases
   focus from the frame and drops only Chat's own lead handle). Chat's side: OpenVibe.Chat public/web/embed-app.js. */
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
    let frameSeq = 0;
    // A host's SPA route change (history.pushState/replaceState without popstate) still has to hide a stale lead at once.
    const routeWatchers = new Set();
    let routeHooked = false, routePush = null, routeReplace = null, routePushWrap = null, routeReplaceWrap = null;
    const tellRoute = () => { routeWatchers.forEach((fn) => { try { fn(); } catch { /* a watcher's own */ } }); };
    const routeSoon = () => { Promise.resolve().then(tellRoute); };
    const hookRoute = (fn) => {
        routeWatchers.add(fn);
        if (routeHooked || !root.history) return;
        try {
            const push = root.history.pushState, replace = root.history.replaceState;
            if (typeof push !== 'function' || typeof replace !== 'function') return;
            routePush = push; routeReplace = replace;
            routePushWrap = function () { const out = push.apply(this, arguments); routeSoon(); return out; };
            routeReplaceWrap = function () { const out = replace.apply(this, arguments); routeSoon(); return out; };
            root.history.pushState = routePushWrap;
            root.history.replaceState = routeReplaceWrap;
            routeHooked = true;
        } catch { /* no history to watch */ }
    };
    const unhookRoute = (fn) => {
        routeWatchers.delete(fn);
        if (!routeHooked || routeWatchers.size) return;
        try {
            if (root.history.pushState === routePushWrap) root.history.pushState = routePush;
            if (root.history.replaceState === routeReplaceWrap) root.history.replaceState = routeReplace;
        } catch { /* the page owns its history now */ }
        routeHooked = false; routePush = null; routeReplace = null; routePushWrap = null; routeReplaceWrap = null;
    };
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
        const st = {
            sent: false, failed: false, timer: 0, refresh: 0, mo: null, visMo: null, soon: 0,
            sidebar: null, lead: null, leadEl: null, navEl: null, localId: '',
            leadLabel: '', leadOpen: false, leadControls: '', active: false, ackKey: null,
            attempts: 0, retryAt: 0, pendingSince: 0, hostTimer: 0, hostPressed: false, trigger: null,
            routeClosePending: false,
        };
        const tokenNow = async () => { try { return typeof o.token === 'function' ? ((await o.token()) || null) : null; } catch { return null; } };
        const post = (msg, target) => { const w = target || frame.contentWindow; if (w) { try { w.postMessage(msg, origin); } catch { /* the frame went away */ } } };
        const sendLook = (target) => post(look(o), target);
        const sendToken = async (target) => { const t = await tokenNow(); st.sent = !!t; post({ type: 'ov-chat-token', token: t }, target); };
        // 12-20: Chat's own sidebar button (the panel icon left of Global chat) is this page's shared navbar leading
        // button ONLY while the embedded Chat page is actually visible on the current host route and the shared navbar
        // really has a working lead slot. Chat announces { available, label, open }; the host confirms { active, open }
        // with ov-chat-sidebar-host after the lead button exists, and asks the frame to toggle on a click.
        const visibleIn = (el, viewport) => {
            try {
                if (!el || !el.isConnected || typeof el.getClientRects !== 'function' || typeof el.getBoundingClientRect !== 'function') return false;
                if (!el.getClientRects().length) return false;
                const r = el.getBoundingClientRect();
                if (!(r.width > 0 && r.height > 0)) return false;
                if (viewport) {
                    const vw = root.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
                    const vh = root.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 0;
                    if (!(vw > 0 && vh > 0)) return false;
                    if (r.bottom <= 0 || r.right <= 0 || r.left >= vw || r.top >= vh) return false;
                }
                for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
                    const cs = root.getComputedStyle ? root.getComputedStyle(n) : null;
                    if (!cs) return false;
                    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || cs.contentVisibility === 'hidden') return false;
                    if (n === doc.documentElement) break;
                }
                return true;
            } catch { return false; }
        };
        const routeVisible = () => !st.failed && wrap.isConnected && frame.isConnected && visibleIn(frame, true);
        const currentNav = () => {
            const nav = root.OpenVibeNavbar;
            if (!nav || typeof nav.lead !== 'function' || typeof nav.getElement !== 'function') return null;
            let el = null;
            try { el = nav.getElement(); } catch { el = null; }
            if (!el || !el.isConnected || !el.classList || !el.classList.contains('openvibe-navbar')) return null;
            if (typeof el.querySelector !== 'function' || !el.querySelector('.openvibe-navbar-brand')) return null;
            return { nav, el };
        };
        const ensureFrameId = () => {
            try {
                let id = typeof frame.id === 'string' ? frame.id.trim() : '';
                if (id && doc.getElementById(id) === frame) return id;
                let n = 0;
                do { id = `ov-chat-frame-${++frameSeq}`; } while (doc.getElementById(id) && ++n < 1000);
                frame.id = id;
                return id;
            } catch { return ''; }
        };
        const ackHost = () => {
            const active = !!(st.active && st.lead && st.sidebar);
            const open = !!(active && st.sidebar.open);
            const key = (active ? '1' : '0') + (open ? '1' : '0');
            if (st.ackKey === key) return;
            st.ackKey = key;
            post({ type: 'ov-chat-sidebar-host', active, open });
        };
        const retireLeadButton = (b) => {
            if (!b) return;
            try { if (doc.activeElement === b && typeof b.blur === 'function') b.blur(); } catch { /* focus moved */ }
            try { b.setAttribute('aria-hidden', 'true'); b.setAttribute('tabindex', '-1'); } catch { /* */ }
        };
        const removeLead = () => {
            const lead = st.lead;
            const old = st.leadEl;
            let current = null;
            try { current = doc.getElementById('ovnav-lead'); } catch { current = null; }
            st.lead = null; st.leadEl = null; st.navEl = null; st.active = false; st.pendingSince = 0;
            st.leadLabel = ''; st.leadOpen = false; st.leadControls = ''; st.trigger = null;
            // Only retire our own old element; the id may now belong to the next route's lead (navbar's handle decides
            // whether removing the slot is still ours to do), so never blur or mark whatever currently holds it.
            if (old && old !== current) retireLeadButton(old);
            if (lead) { try { lead.remove(); } catch { /* the bar is gone */ } }
        };
        const updateLead = () => {
            if (!st.lead || !st.sidebar) return;
            const label = st.sidebar.label, open = !!st.sidebar.open, controls = st.localId;
            if (st.leadLabel === label && st.leadOpen === open && st.leadControls === controls) return;
            try {
                const patch = { label, expanded: open };
                if (controls) patch.controls = controls;
                st.lead.set(patch);
            } catch { /* repaint will replace it */ }
            st.leadLabel = label; st.leadOpen = open; st.leadControls = controls;
        };
        const confirmLead = () => {
            if (!st.lead || !st.sidebar) return false;
            const cur = currentNav();
            if (!cur || cur.el !== st.navEl) return false;
            const el = doc.getElementById('ovnav-lead');
            if (!el || !cur.el.contains(el) || el.tagName !== 'BUTTON') return false;
            if (st.localId) {
                if (el.getAttribute('aria-controls') !== st.localId) return false;
                if (doc.getElementById(st.localId) !== frame) return false;
            }
            if (!visibleIn(el, false)) return false;
            st.leadEl = el;
            return true;
        };
        const restoreHostFocus = () => {
            const trigger = st.lead && st.leadEl && st.leadEl.isConnected ? st.leadEl : null;
            const ae = doc.activeElement;
            const inFrame = ae === frame || !!(ae && ae.tagName === 'IFRAME' && wrap.contains(ae));
            const onTrigger = !!trigger && ae === trigger;
            const lost = !ae || ae === doc.body || ae === doc.documentElement;
            if (!trigger || !(inFrame || onTrigger || lost || st.hostPressed)) return;
            try { trigger.focus({ preventScroll: false }); } catch { try { trigger.focus(); } catch { /* */ } }
        };
        const releaseFrameFocus = () => {
            try {
                const ae = doc.activeElement;
                if ((ae === frame || !!(ae && ae.tagName === 'IFRAME' && wrap.contains(ae))) && typeof frame.blur === 'function') frame.blur();
            } catch { /* focus already left */ }
        };
        const stopHostWatch = () => {
            if (st.hostTimer) { clearInterval(st.hostTimer); st.hostTimer = 0; }
        };
        const retryDelay = (tries) => (tries < 8 ? 100 : (tries < 40 ? 125 : 500));
        const staleHostButton = (b) => {
            st.hostPressed = false;
            retireLeadButton(b);
            removeLead();
            st.attempts = 0; st.retryAt = 0;
            ackHost();
            if (st.sidebar) startHostWatch();
        };
        const syncHost = () => {
            if (st.failed) return;
            if (!st.sidebar) { stopHostWatch(); return; }
            if (!routeVisible()) {
                // Leaving the Chat route is a reset, not just hiding the host button: close an open Chat drawer, let
                // focus leave the iframe, and only then drop Chat's own lead. A hidden/unusable host button alone does
                // not take this path, so it keeps the drawer and its state.
                if (st.sidebar.open && !st.routeClosePending) {
                    st.routeClosePending = true;
                    post({ type: 'ov-chat-sidebar-toggle' });
                }
                st.hostPressed = false;
                releaseFrameFocus();
                removeLead();
                st.attempts = 0; st.retryAt = 0;
                ackHost();
                return;
            }
            const now = Date.now();
            if (st.lead) {
                if (confirmLead()) {
                    st.active = true; st.pendingSince = 0; st.attempts = 0;
                    updateLead();
                    if (confirmLead()) {
                        if (!st.trigger || !st.trigger.isConnected) st.trigger = st.leadEl;
                        ackHost();
                        return;
                    }
                    st.active = false;
                }
                const cur = currentNav();
                if (!cur || cur.el !== st.navEl) {
                    removeLead();
                    st.attempts = 0; st.retryAt = 0;
                    ackHost();
                    return;
                }
                const btn = doc.getElementById('ovnav-lead');
                const pendingInsert = !btn && st.pendingSince && now - st.pendingSince <= 1500;
                st.active = false;
                if (pendingInsert) { ackHost(); return; }
                // The button stopped being usable (hidden, zero-rect, wrong controls or gone): drop it and ack inactive
                // at once so Chat restores its in-frame opener; the watch retries a fresh handshake when it works again.
                removeLead();
                st.attempts++;
                st.retryAt = now + retryDelay(st.attempts);
                ackHost();
                return;
            }
            st.active = false;
            if (now < st.retryAt) { ackHost(); return; }
            const cur = currentNav();
            if (!cur) {
                if (st.attempts < 40) { st.attempts++; st.retryAt = now + 125; }
                else st.retryAt = now + 500;
                ackHost();
                return;
            }
            const localId = ensureFrameId();
            const onClick = (e, b) => {
                const btn = b && b.isConnected ? b : doc.getElementById('ovnav-lead');
                if (e && typeof e.preventDefault === 'function') e.preventDefault();
                const usable = !!(st.sidebar && st.active && st.lead && routeVisible() && confirmLead());
                if (!usable) {
                    staleHostButton(btn || st.leadEl);
                    return;
                }
                st.trigger = btn && btn.isConnected ? btn : st.leadEl;
                st.hostPressed = true;
                post({ type: 'ov-chat-sidebar-toggle' });
            };
            let handle = null;
            try {
                handle = cur.nav.lead({
                    icon: 'sidebar', label: st.sidebar.label, controls: localId || undefined, expanded: !!st.sidebar.open, onClick,
                });
            } catch { handle = null; }
            if (!handle || typeof handle.set !== 'function' || typeof handle.remove !== 'function') {
                if (handle && typeof handle.remove === 'function') { try { handle.remove(); } catch { /* */ } }
                if (st.attempts < 40) { st.attempts++; st.retryAt = now + 125; }
                else st.retryAt = now + 500;
                ackHost();
                return;
            }
            st.lead = handle;
            st.navEl = cur.el;
            st.localId = localId;
            st.pendingSince = now;
            st.leadLabel = st.sidebar.label;
            st.leadOpen = !!st.sidebar.open;
            st.leadControls = localId;
            if (confirmLead()) {
                st.active = true; st.pendingSince = 0; st.attempts = 0;
                if (!st.trigger || !st.trigger.isConnected) st.trigger = st.leadEl;
                ackHost();
                return;
            }
            const el = doc.getElementById('ovnav-lead');
            st.active = false;
            if (el) {
                removeLead();
                st.attempts = 1;
                st.retryAt = now + retryDelay(st.attempts);
            }
            ackHost();
        };
        const startHostWatch = () => { if (!st.hostTimer) st.hostTimer = setInterval(syncHost, 100); };
        const clearSidebar = () => {
            removeLead();
            st.sidebar = null;
            st.attempts = 0; st.retryAt = 0; st.routeClosePending = false;
            stopHostWatch();
        };
        const onHostChange = () => { if (st.sidebar) syncHost(); };
        const fallback = (why) => {
            if (st.failed) return;
            st.failed = true;
            api.destroy();
            if (typeof o.onFallback === 'function') { try { o.onFallback(why); } catch { /* the page's own */ } }
        };
        const onMessage = (e) => {
            if (st.failed || e.origin !== origin || e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object') return;
            if (e.data.type === 'ov-chat-hello') {
                clearSidebar();
                st.ackKey = null;
                clearTimeout(st.timer);
                sendLook(e.source);
                sendToken(e.source);
                if (e.data.path && !/^\/embed\//.test(String(e.data.path)) && !wrap.classList.contains('is-ready')) {
                    wrap.classList.add('is-ready');
                    if (typeof o.onReady === 'function') { try { o.onReady(); } catch { /* */ } }
                }
            } else if (e.data.type === 'ov-chat-sidebar') {
                if (e.data.available === false) {
                    clearSidebar();
                    ackHost();
                } else if (e.data.available === true) {
                    const label = typeof e.data.label === 'string' && e.data.label.trim() ? e.data.label.trim().slice(0, 80) : 'Chat navigation';
                    const open = e.data.open === true;
                    const wasOpen = !!(st.sidebar && st.sidebar.open);
                    const hadSidebar = !!st.sidebar;
                    st.sidebar = { label, open };
                    if (!open) st.routeClosePending = false;
                    if (!hadSidebar) { st.attempts = 0; st.retryAt = 0; }
                    startHostWatch();
                    updateLead();
                    syncHost();
                    if (!open) { if (wasOpen) restoreHostFocus(); st.hostPressed = false; }
                }
            } else if (e.data.type === 'ov-chat-signin') {
                if (typeof o.onSignin === 'function') { try { o.onSignin(); } catch { /* */ } }
            } else if (e.data.type === 'ov-chat-ready') {
                if (st.sent && !e.data.signed_in) fallback('not signed in');
            }
        };
        root.addEventListener('message', onMessage);
        root.addEventListener('popstate', onHostChange);
        root.addEventListener('hashchange', onHostChange);
        root.addEventListener('pageshow', onHostChange);
        root.addEventListener('resize', onHostChange);
        doc.addEventListener('visibilitychange', onHostChange);
        hookRoute(onHostChange);
        st.timer = setTimeout(() => fallback('no answer'), o.timeoutMs);
        st.refresh = setInterval(() => sendToken(), 30 * 60 * 1000);
        // Another theme picked here: the frame takes it too.
        if (typeof MutationObserver === 'function') {
            st.mo = new MutationObserver(() => { clearTimeout(st.soon); st.soon = setTimeout(() => sendLook(), 120); });
            st.mo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mode', 'class', 'style'] });
            // A hidden frame/nav/lead by class, style or [hidden] must deactivate at once, not after a timer tick.
            if (doc.documentElement) {
                st.visMo = new MutationObserver((records) => {
                    if (!st.sidebar) return;
                    for (const r of records) {
                        const t = r && r.target;
                        if (!t || t.nodeType !== 1) continue;
                        const lead = st.navEl ? doc.getElementById('ovnav-lead') : null;
                        const inNav = !!st.navEl && (t === st.navEl || (!!lead && typeof t.contains === 'function' && (t === lead || t.contains(lead))));
                        if (t === doc.body || t === doc.documentElement || inNav ||
                            (typeof t.contains === 'function' && (t.contains(wrap) || (!!st.navEl && t.contains(st.navEl))))) {
                            onHostChange(); return;
                        }
                    }
                });
                st.visMo.observe(doc.documentElement, { attributes: true, attributeFilter: ['hidden', 'style', 'class', 'aria-hidden'], subtree: true });
            }
        }
        const api = {
            frame, wrap,
            open(path) { clearSidebar(); st.ackKey = null; wrap.classList.remove('is-ready'); frame.src = src(path); },
            sendToken: () => sendToken(),
            sendLook: () => sendLook(),
            destroy() {
                clearTimeout(st.timer); clearInterval(st.refresh); clearTimeout(st.soon);
                clearSidebar();
                if (st.mo) st.mo.disconnect();
                if (st.visMo) st.visMo.disconnect();
                root.removeEventListener('message', onMessage);
                root.removeEventListener('popstate', onHostChange);
                root.removeEventListener('hashchange', onHostChange);
                root.removeEventListener('pageshow', onHostChange);
                root.removeEventListener('resize', onHostChange);
                doc.removeEventListener('visibilitychange', onHostChange);
                unhookRoute(onHostChange);
                post({ type: 'ov-chat-sidebar-host', active: false, open: false });
                wrap.remove();
            },
        };
        return api;
    }
    root.OpenVibeChatEmbed = { mount, look: (o) => look(o || {}), VARS, SHELLS, version: 1 };
})(typeof window !== 'undefined' ? window : globalThis);
