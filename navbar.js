// OpenVibe — the shared navbar (the OpenVibe Frame's top bar). Options and behaviour: README.md, "The navbar".

(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovNetworkQuiet(scope = globalThis) {
        return scope.OV_LOCAL_QUIET === true || scope.window?.OV_LOCAL_QUIET === true;
    }
    function ovNetworkNamed(scope) {
        return (scope.document || scope.window?.document)?.documentElement?.getAttribute?.('data-ov-network') || scope.OV_NETWORK_ORIGIN;
    }
    function ovNetworkBase(value, scope) {
        const here = scope.location || scope.window?.location;
        try {
            const base = new URL(value, here?.href || here?.origin);
            return /^https?:$/.test(base.protocol) && !base.username && !base.password && !/(^|\.)openvibe\.network$/i.test(base.hostname) ? base : null;
        } catch { return null; }
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovNetworkQuiet(scope)) return input;
        const raw = typeof input === 'string' ? input : input?.url || input?.href;
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const named = ovNetworkNamed(scope);
        const base = typeof named === 'string' && named.trim() && ovNetworkBase(named.trim(), scope);
        if (!base) return null;
        try {
            const asked = new URL(raw, 'https://openvibe.network');
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovNetworkQuiet(scope) || ovNetworkNamed(scope) || typeof value !== 'string' || !value.trim()) return false;
        const base = ovNetworkBase(value.trim(), scope);
        if (!base) return false;
        scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
        return true;
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        return ovNetworkQuiet() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    function ovNewSpelling(subject, version, next) {
        if (typeof subject !== 'string' || !/^usr_[0-9A-HJKMNP-TV-Z]{26}$/.test(subject) || next?.subject_id !== subject || !Number.isSafeInteger(next.identity_version) ||
            next.identity_version <= (version || 0) || typeof next.username !== 'string' ||
            !/^[a-z0-9_]{3,24}$/.test(next.username) || typeof next.display_name !== 'string' ||
            ovAccountLabel(next) !== next.display_name) return null;
        const { username, display_name, identity_version } = next;
        return { username, display_name, identity_version };
    }
    // END username helpers

    // Cross-document view transitions (kit.css opts in) on every page with the bar, not only the account hub's
    // (account-switcher.js, 11-01): a move to a page that does not opt in, or a resize mid-way, aborts the transition,
    // and its promises rejected with no one listening (Live's RUM, 11-28: "Transition was aborted because of invalid
    // state", 10 a day). Their promises are handled here; a replace navigation (a redirect) skips its transition.
    function quietViewTransition(event) {
        const transition = event && event.viewTransition;
        if (!transition) return;
        for (const promise of [transition.finished, transition.ready, transition.updateCallbackDone]) {
            try { if (promise && typeof promise.catch === 'function') promise.catch(() => {}); } catch { /* not a promise */ }
        }
        const activation = event.activation;
        if (!activation || activation.navigationType !== 'replace') return;
        try { if (typeof transition.skipTransition === 'function') transition.skipTransition(); } catch { /* already gone */ }
    }
    // How the person last reached for something, a key or a pointer (4.391.0): the menu's field takes focus only when the
    // menu was opened from the keyboard, and search.js may load after the key that opened it, so the bar notes it here.
    if (typeof document !== 'undefined' && root && !root.__ovLastInput) {
        root.__ovLastInput = { by: '', at: 0 };
        try {
            document.addEventListener('keydown', (e) => { if (!e.repeat) root.__ovLastInput = { by: 'key', at: Date.now() }; }, true);
            document.addEventListener('pointerdown', () => { root.__ovLastInput = { by: 'pointer', at: Date.now() }; }, true);
        } catch { /* no document */ }
    }
    if (typeof document !== 'undefined' && root && typeof root.addEventListener === 'function' && !root.__ovQuietVT) {
        root.__ovQuietVT = true;
        root.addEventListener('pageswap', quietViewTransition);
        root.addEventListener('pagereveal', quietViewTransition);
    }

    let _config = {
        service: 'network', token: null, user: null, apiBase: 'https://openvibe.network', frameBase: null,
        onLogin: null, onLogout: null, loginUrl: null, sessionUrl: null, logoutUrl: null,
        brand: null, brandName: null, brandIcon: null, compact: 'auto',
        links: null, menu: null, recent: true,
        history: null, silentLogin: null, fedcm: 'optional', fedcmLogin: null,   // README.md, "The navbar"
        faces: 'names',     // 'names': somebody without a picture wears their name's drawing (faces.js); every site at once
    };
    const _runtimeMenu = { before: [], after: [] };
    let _own = [];   // the You tab's small items
    let faceWait = null;   // OV.face's boxes while faces.js loads
    const faceWho = new Map();   // the accounts the bar drew, by username (avatarImg's data-ov-who)
    // The width attribute, not img.width: reading the laid-out width restyles the page while it starts. 0: faces.js measures.
    const faceSize = (img) => Number(img.getAttribute('width')) || 0;
    // Also asked where there is no document: the server draws the signed-in bar (serverHTML). Only 'letters' keeps the
    // letters, as init's data-ov-faces and faces.js read any other value: names, the default.
    const namesOn = () => ((typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-ov-faces')) || _config.faces) !== 'letters';
    let _runtimeLinks = null;
    let _navEl = null;
    // A site's own buttons (lead before the brand, actions before the bell): nav-slots.js.
    let _lead = null;
    const _actions = new Map();

    // Running-text links (4.283.0): where they are, and where they are left alone (bars, menus, the footer).
    const LINK_IN = ':where(p, dd, blockquote, figcaption, label, small, .ov-prose, .prose, .markdown-body)';
    // The menu (.ovs) and feed cards (.ovfd) draw their own links: the card's head line is a <small> of class-less links,
    // and the running-text line underlined @name, the site and the time there (the owner, 12-12, Community: "ugly").
    const LINK_OUT = ':not(:where(nav, menu, [role="navigation"], [role="menu"], [role="tablist"], .openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer, .ovf, .ovs, .ovfd) *)';
    const LZ = `${LINK_IN} :where(a[href]:not([class]))${LINK_OUT}`, LB = `${LINK_IN} a[href]:not([class])${LINK_OUT}`;
    /**
     * The first Tab on every page goes to "Skip to content" (4.388.0; Codex's keyboard walk of 12-09, UI notes #365-#367:
     * Community and Tips had no skip link, and Codes' own came at the 27th Tab, after the whole bar). It points at the
     * page's main (main#main, #main, else the first <main>, given an id and tabindex=-1 so it takes focus). A site's own
     * skip link to the same place is kept and moved to the front instead of a second one. _config.skipLink: false opts out.
     */
    function ensureSkipLink() {
        if (typeof document === 'undefined' || !document.body || _config.skipLink === false) return null;
        const main = document.querySelector('main#main') || document.getElementById('main') || document.querySelector('main');
        if (!main) return null;
        if (!main.id) main.id = 'main';
        if (!main.hasAttribute('tabindex')) { main.setAttribute('tabindex', '-1'); main.setAttribute('data-ovnav-skip-target', ''); }
        const href = '#' + main.id;
        let link = Array.from(document.querySelectorAll('a[href^="#"]'))
            .find((a) => a.getAttribute('href') === href && /skip/i.test(`${a.className} ${a.textContent}`));
        // A site's own link takes the shared look too (Codex 12-09, UI note #400: Chat's, Video's, Pics' and Trade's were
        // drawn over the logo with no background, both labels in the same place): a solid pill above everything.
        if (link) link.classList.add('ovnav-skip');
        if (!link) {
            link = document.createElement('a');
            link.className = 'ovnav-skip';
            link.href = href;
            link.textContent = 'Skip to content';
        }
        if (document.body.firstElementChild !== link) document.body.insertBefore(link, document.body.firstChild);
        return link;
    }

    const serverNavbar = () => {
        const first = document.getElementById('navbar-mount')?.firstElementChild;
        return first?.hasAttribute('data-ov-server-nav') ? first : null;
    };

    // 12-16 (the Stage editor's strict style-src): the bar's look is navbar.css beside this script, never an injected <style>.
    // Nor is the bar seen without it (2026-12-26; the owner's openvibe.my: a heap of links and grey buttons over the page, where
    // that file had not come and was never asked for again). Until it is here the bar keeps its line's height, unseen (a bar the
    // server printed stays as it is); a request that fails or hangs is made again, past the worker's cache and then to
    // openvibe.network; and if none of them answers, the name and the links stand in one plain line.
    const NAV_LOOK = 'openvibe-navbar-styles', NAV_LOOK_WAIT = 3000;
    function injectStyles() {
        if (document.getElementById(NAV_LOOK)) return;
        const BARS = '.openvibe-navbar:not([data-ov-server-nav])';
        const UNSEEN = `${BARS}{height:var(--ovnav-real-h,52px)!important;overflow:hidden!important;opacity:0!important;pointer-events:none!important}.ovnav-skip:not(:focus){position:absolute;opacity:0}`;
        const PLAIN = `${BARS}{display:flex;align-items:center;gap:16px;height:var(--ovnav-real-h,52px);padding:0 16px;overflow:hidden;box-sizing:border-box}${BARS} :is(button:not(.ovnav-brand),svg,img,[role=menu],[role=dialog]){display:none!important}${BARS} a{color:inherit}.ovnav-skip:not(:focus){position:absolute;opacity:0}`;
        let veil = null, here = false, turn = 0;
        const say = (css) => {
            try {
                if (!veil) { if (!css) return; veil = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, veil]; }
                veil.replaceSync(css);
            } catch { /* an old browser: as before */ }
        };
        const first = siblingV('navbar.css'), ways = [first, `${first}${first.includes('?') ? '&' : '?'}again=1`, `${first.split('?')[0]}?again=2`, 'https://openvibe.network/shared/navbar.css'];
        const ask = () => {
            if (here) return;
            const mine = turn++, href = ways[mine];
            if (mine === 2 && !CRAWLER) say(PLAIN);   // twice without an answer: the plain line stands while it is asked for elsewhere
            if (!href) return;
            const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href;
            if (!mine) l.id = NAV_LOOK;
            const next = () => { if (turn === mine + 1) ask(); };
            const slow = setTimeout(next, NAV_LOOK_WAIT);
            l.addEventListener('load', () => {
                clearTimeout(slow);
                if (here) { l.remove(); return; }
                here = true; say('');
                if (l.id !== NAV_LOOK) { document.getElementById(NAV_LOOK)?.remove(); l.id = NAV_LOOK; }
                if (serverNavbar()) render();
            }, { once: true });
            l.addEventListener('error', () => { clearTimeout(slow); setTimeout(next, 250 * mine); }, { once: true });
            document.head.appendChild(l);
        };
        if (!CRAWLER) say(UNSEEN);
        ask();
    }

    // Keep the fallback until the replacement can be styled, including pages without a preload.
    function serverNavWhileLoading() {
        const serverNav = serverNavbar();
        if (!serverNav) return null;
        if (serverNav.hasAttribute('data-ov-hydrate')) return null;
        const styles = document.getElementById('openvibe-navbar-styles');
        return !styles?.sheet || styles.disabled || styles.sheet.disabled
            || (styles.media && !root.matchMedia(styles.media).matches) ? serverNav : null;
    }

    // ── Icons ────────────────────────────────────────────────
    // BEGIN generated by scripts/build-navbar-icons.js from nav-icons.js; do not edit by hand
    // The glyphs the navbar draws itself: [0, line, solid], OpenVibe glyphs on a 24-unit grid. The rest of the set is nav-icons.js.
    const NAV_ICONS = {
        'fa-bell': [0, '<path d="M12 3.5a1 1 0 0 1 1 1v0.5a5.5 5.5 0 0 1 4 5.5v3.5c0 1 0.5 1.5 1 2.5l1 1a1 1 0 0 1-0.5 1.5H5.5a1 1 0 0 1-0.5-1.5l1-1c0.5-0.5 1-1.5 1-2v-3.5a5.5 5.5 0 0 1 4-5v-0.5A1 1 0 0 1 12 3.5ZM10 19a2 2 0 0 0 4 0"/>', '<path d="M12 2.5a1.5 1.5 0 0 1 1.5 1.5v0.5a6 6 0 0 1 4.5 5.5v3.5c0 1 0.5 1.5 1 2l1 1a1 1 0 0 1-0.5 2H5a1 1 0 0 1-0.5-2l1-1c0.5-0.5 1-1.5 1-2v-3.5a6 6 0 0 1 4.5-5.5v-0.5A1.5 1.5 0 0 1 12 2.5ZM9.5 19h5a2.5 2.5 0 0 1-5 0Z"/>'],
        'fa-book': [0, '<path d="M5 5.5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2Z"/><path d="M5 18.5V5.5"/>', '<path d="M4.5 5A2.5 2.5 0 0 1 7 2.5h12v14.5H7a2.5 2.5 0 0 0-2.5 2.5Z"/><path class="ln" d="M7 20h11"/>'],
        'fa-clock-rotate-left': [0, '<path d="M4 12a8.5 8.5 0 1 0 2.5-6L4 8.5M4 4v4h4"/><path d="M12 8v4.5l3 2"/>', '<path d="M6 6A9 9 0 1 1 3 12h3a6 6 0 1 0 2-4.5ZM2.5 2.5v7h7ZM11 8h2v3.5l2.5 1.5l-1 2l-4-2.5Z"/>'],
        'fa-coins': [0, '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9c-0.5-1-1.5-1-2.5-1-1.5 0-2.5 1-2.5 2s1 1.5 2.5 2 2.5 1 2.5 2-1 2-2.5 2c-1 0-2-0.5-2.5-1M12 6.5v11"/>', '<path fill-rule="evenodd" d="M13 2.5a9.5 9.5 0 1 0 0 18.5a9.5 9.5 0 0 0 0-18.5ZM12 6h2v1c1 0 2 1 2.5 1.5l-1.5 1c-0.5-0.5-1-1-2-1c-1 0-1.5 0.5-1.5 1s0.5 1 2 1c2 0.5 3.5 1 3.5 3c0 1.5-1 2.5-3 3V18h-2v-1.5c-1 0-2.5-1-3-2l1.5-1c0.5 0.5 1 1 2 1c1 0 1.5-0.5 1.5-1s-0.5-1-2-1c-1.5-0.5-3.5-1-3.5-3c0-1.5 1-2.5 2.5-2.5Z"/>'],
        'fa-comments': [0, '<path d="M4 4.5h17v11.5H8l-4 4Z"/>', '<path d="M2.5 4.5A2 2 0 0 1 4.5 2.5h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L2.5 21.5Z"/>'],
        'fa-house': [0, '<path d="M3.5 10.5L12 3.5l8.5 7.5v8.5a1 1 0 0 1-1 1h-4v-6.5h-6.5v6.5H4.5a1 1 0 0 1-1-1Z"/>', '<path d="M2.5 10.5L12 2.5l9.5 8v9.5a1 1 0 0 1-1 1h-5.5v-7h-5.5v7H4a1 1 0 0 1-1-1Z"/>'],
        'fa-id-card': [0, '<rect x="3.7" y="5.5" width="16.7" height="13" rx="1.9"/><circle cx="9.2" cy="11" r="1.9"/><path d="M6.5 15.5c0.5-1.5 1.5-2 3-2s2.5 1 3 2M15 10h3M15 13.5h3"/>', '<path fill-rule="evenodd" d="M5 4.5h14.5a2.5 2.5 0 0 1 2.5 2.5v10.5a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 17V7A2.5 2.5 0 0 1 5 4.5Zm4 4a2 2 0 1 0 0 4.5a2 2 0 0 0 0-4.5Zm-3 7.5h6.5c-0.5-1.5-2-2.5-3-2.5s-2.5 1-3 2.5Zm9-7v1.5h4V9.5Zm0 3.5v1.5h4v-1.5Z"/>'],
        'fa-list-check': [0, '<path d="M9.5 5.5h11M9.5 12h11M9.5 18h11"/><path d="M3.5 5.5l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>', '<path fill-rule="evenodd" d="M3 4h5v5H3Zm1 2.5l1-1l1 1l1.5-1.5l1 1l-2.5 2.5ZM3 9.5h5v5H3Zm1 2.5l1-1l1 1l1.5-1.5l1 1l-2.5 2.5ZM3 15h5v5H3Zm1 2.5l1-1l1 1l1.5-1.5l1 1l-2.5 2.5Z"/><path class="ln" d="M10.5 6.5H20.5M10.5 12H20.5M10.5 17.5H20.5"/>'],
        'fa-palette': [0, '<path d="M12 4a8.5 8.5 0 1 0 0 17c1 0 1.5-1 1.5-1.5c0-1-1-1.5-1-2.5s1-1.5 2-1.5H17a3.5 3.5 0 0 0 3.5-3.5C20.5 7 17 4 12 4Z"/><circle cx="8" cy="11.4" r="1.1"/><circle cx="10.3" cy="7.9" r="1.1"/><circle cx="14.5" cy="7.9" r="1.1"/>', '<path fill-rule="evenodd" d="M12 2.5a9.5 9.5 0 1 0 0 19c1.5 0 2-1 2-2c0-1-1-1.5-1-2.5s1-1.5 2-1.5H17.5a4.5 4.5 0 0 0 4.5-4.5C21.5 6.5 17.5 2.5 12 2.5ZM8 9.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm2.5-3.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm4.5 0a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Z"/>'],
        'fa-people-group': [0, '<circle cx="9.2" cy="7.9" r="3"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M15.5 5a3 3 0 0 1 0 6M17.5 14.5c2 0.5 3 2.5 3 5"/>', '<circle cx="9.1" cy="7.5" r="3.5"/><path d="M2.5 20c0-3.5 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5Z"/><circle cx="16.5" cy="7" r="2.8"/><path d="M16.5 13c3 0.5 4.5 2.5 4.5 6V20h-4.5c0-3-1-5-2.5-6.5Z"/>'],
        'fa-plus': [0, '<path d="M12 3.5v17M3.5 12h17"/>', ''],
        'fa-right-from-bracket': [0, '<path d="M12.5 3.5h4a2 2 0 0 1 2 2v12.5a2 2 0 0 1-2 2h-4M8.5 16l-4-4l4-4M4 12h10.5"/>', ''],
        'fa-shield-halved': [0, '<path d="M12 3.5L5.5 6.5v5.5c0 4 3 7 6.5 8.5c3.5-1.5 6.5-4 6.5-8.5V6.5Z"/>', '<path d="M12 2.5 4.5 6V12c0 4.5 3 8 7.5 9.5 4.5-1.5 7.5-5 7.5-9.5V6Z"/>'],
        'fa-tower-broadcast': [0, '<circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M6.5 6a8 8 0 0 0 0 12M17.5 6a8 8 0 0 1 0 12"/>', '<circle cx="12" cy="12" r="2.5"/><path class="ln" d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M6 6.5a8 8 0 0 0 0 11.5M18 6.5a8 8 0 0 1 0 11.5"/>'],
        'fa-user-secret': [0, '<circle cx="12" cy="7.4" r="3.8"/><path d="M4.5 20.5c0-4 3.5-6.5 7.5-6.5s7.5 2.5 7.5 6.5"/>', '<circle cx="12" cy="6.7" r="4.5"/><path d="M3.5 21c0-4.5 4-8 8.5-8s8.5 3 8.5 8Z"/>'],
        'fa-wallet': [0, '<path d="M3.5 7A2.5 2.5 0 0 1 6 4H18.5v4M3.5 7V18a2 2 0 0 0 2 2h15V8.5H6A2.5 2.5 0 0 1 3.5 7Z"/><path d="M16 14h0"/>', '<path fill-rule="evenodd" d="M5.5 3H19v4.5h1.5a1 1 0 0 1 1 1v12.5H5a2.5 2.5 0 0 1-2.5-2.5V6a3 3 0 0 1 3-3Zm0 2a1 1 0 0 0 0 2h11V5ZM16.5 13a1.5 1.5 0 1 0 0 3a1.5 1.5 0 0 0 0-3Z"/>'],
        'fa-wand-magic-sparkles': [0, '<path d="M3.5 20.5L14 10M12 8.5l3.5 3.5"/><path d="M18 3.5l1 2.5l2.5 1l-2.5 1l-1 2.5l-1-2.5l-2.5-1l2.5-1Z"/>', '<path class="ln" d="M3.5 20.5L14 10M12 8.5l3.5 3.5"/><path d="M18 3.5l1 2.5l2.5 1l-2.5 1l-1 2.5l-1-2.5l-2.5-1l2.5-1Z"/>'],
        'fa-chevron-down': [0, '<path d="M3.5 8l8.5 8.5l8.5-8.5"/>', ''],
        'fa-gear': [0, '<path d="M10.5 5.5L10.5 3.5A8.5 8.5 0 0 1 13.5 3.5L13.5 5.5A6.5 6.5 0 0 1 15.5 6.5L17 5A8.5 8.5 0 0 1 19 7L17.5 8.5A6.5 6.5 0 0 1 18.5 10.5L20.5 10.5A8.5 8.5 0 0 1 20.5 13.5L18.5 13.5A6.5 6.5 0 0 1 17.5 15.5L19 17A8.5 8.5 0 0 1 17 19L15.5 17.5A6.5 6.5 0 0 1 13.5 18.5L13.5 20.5A8.5 8.5 0 0 1 10.5 20.5L10.5 18.5A6.5 6.5 0 0 1 8.5 17.5L7 19A8.5 8.5 0 0 1 5 17L6.5 15.5A6.5 6.5 0 0 1 5.5 13.5L3.5 13.5A8.5 8.5 0 0 1 3.5 10.5L5.5 10.5A6.5 6.5 0 0 1 6.5 8.5L5 7A8.5 8.5 0 0 1 7 5L8.5 6.5A6.5 6.5 0 0 1 10.5 5.5Z"/><circle cx="12" cy="12" r="2.4"/>', '<path fill-rule="evenodd" d="M10 5L10.5 2.5A9.5 9.5 0 0 1 13.5 2.5L14 5A7.5 7.5 0 0 1 16 5.5L17.5 4.5A9.5 9.5 0 0 1 19.5 6.5L18.5 8A7.5 7.5 0 0 1 19 10L21.5 10.5A9.5 9.5 0 0 1 21.5 13.5L19 14A7.5 7.5 0 0 1 18.5 16L19.5 17.5A9.5 9.5 0 0 1 17.5 19.5L16 18.5A7.5 7.5 0 0 1 14 19L13.5 21.5A9.5 9.5 0 0 1 10.5 21.5L10 19A7.5 7.5 0 0 1 8 18.5L6.5 19.5A9.5 9.5 0 0 1 4.5 17.5L5.5 16A7.5 7.5 0 0 1 5 14L2.5 13.5A9.5 9.5 0 0 1 2.5 10.5L5 10A7.5 7.5 0 0 1 5.5 8L4.5 6.5A9.5 9.5 0 0 1 6.5 4.5L8 5.5A7.5 7.5 0 0 1 10 5ZM14.5 12A2.5 2.5 0 1 0 9.5 12A2.5 2.5 0 1 0 14.5 12Z"/>'],
        'fa-circle-half-stroke': [0, '<circle cx="11.7" cy="12" r="8.4"/><path d="M11.5 3.5v16.5M11.5 8h6.5M11.5 12h8.5M11.5 16h6.5"/>', '<path fill-rule="evenodd" d="M12.5 2.5a9.5 9.5 0 1 0 0 18.5a9.5 9.5 0 0 0 0-18.5Zm0 2a7 7 0 0 1 0 14.5Z"/>'],
        'fa-moon': [0, '<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11Z"/>', '<path d="M21.5 14.5A9.5 9.5 0 1 1 9.5 2.5a8 8 0 0 0 12.5 12.5Z"/>'],
        'fa-sun': [0, '<circle cx="11.9" cy="11.9" r="3.4"/><path d="M12 3.5v2M12 18.5v2M6 6l1 1M16.5 16.5l1 1M3.5 12h2M18.5 12h2M6 18l1-1M16.5 7l1-1"/>', '<circle cx="12" cy="12" r="3.8"/><path class="ln" d="M12 4v1.5M12 18.5v1.5M6.5 6l1 1M17 17L18 18M4 12h1.5M18.5 12h1.5M6.5 18l1-1M17 7L18 6"/>'],
        'fa-clock': [0, '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', '<path fill-rule="evenodd" d="M13 2.5a9.5 9.5 0 1 0 0 18.5a9.5 9.5 0 0 0 0-18.5ZM12 6.5h2.5v5l3.5 2l-1 2l-4.5-2.5Z"/>'],
        'fa-star': [0, '<path d="M12 4L14.5 9.5L20.5 10L16 14L17 20L12 17L7 20L8 14L3.5 10L9.5 9.5Z"/>', '<path d="M12 3L15 9L21.5 10L16.5 14.5L18 21L12 17.5L6 21L7.5 14.5L2.5 10L9 9Z"/>'],
        'fa-heart': [0, '<path d="M12 20.5C12 20.5 3.5 15 3.5 8.5A5 5 0 0 1 12 5.5A5 5 0 0 1 20.5 8.5C20.5 15 12 20.5 12 20.5Z"/>', '<path d="M12 21.5C12 21.5 2.5 15.5 2.5 8A5.5 5.5 0 0 1 12 4.5A5.5 5.5 0 0 1 21.5 8C21.5 15.5 12 21.5 12 21.5Z"/>'],
        'fa-play': [0, '<path d="M5.5 3.5v17l13.5-8.5Z"/>', '<path d="M5 3.5v17a1 1 0 0 0 1.5 1l13-8.5a1 1 0 0 0 0-1.5L6.5 2.5a1 1 0 0 0-1.5 1Z"/>'],
        'fa-circle-info': [0, '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h0"/>', '<path fill-rule="evenodd" d="M13 2.5a9.5 9.5 0 1 0 0 18.5a9.5 9.5 0 0 0 0-18.5ZM11.5 10.5h2.5V17h-2.5ZM13 6.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Z"/>'],
        'fa-globe': [0, '<circle cx="11.9" cy="11.9" r="8.3"/><path d="M3.5 12h16.5M12 3.5c2.5 2.5 2.5 14 0 16.5M12 3.5c-2.5 2.5-2.5 14 0 16.5"/>', '<path d="M2.5 11A9.5 9.5 0 0 1 12 2.5a4.5 9.5 0 0 0-4.5 8.5ZM21.5 11A9.5 9.5 0 0 0 12 2.5a4.5 9.5 0 0 1 4.5 8.5ZM2.5 13A9.5 9.5 0 0 0 12 21.5a4.5 9.5 0 0 1-4.5-8.5ZM21.5 13A9.5 9.5 0 0 1 12 21.5a4.5 9.5 0 0 0 4.5-8.5ZM12 2.5a2.5 9.5 0 0 0-2.5 8.5h5.5A2.5 9.5 0 0 0 12 2.5ZM12 21.5a2.5 9.5 0 0 1-2.5-8.5h5.5A2.5 9.5 0 0 1 12 21.5Z"/>'],
        'fa-code': [0, '<path d="M8 8l-4 4l4 4M16 8l4 4l-4 4M14 4.5l-4 15"/>', ''],
        'fa-robot': [0, '<rect x="5.4" y="8.3" width="13.2" height="10.4" rx="2.8"/><path d="M12 4.5v4M9 13h0M15 13h0M9.5 16.5h4.5M3.5 13v2M20.5 13v2"/>', '<path fill-rule="evenodd" d="M8.5 8.5h7a3 3 0 0 1 3 3v4.5A3 3 0 0 1 15.5 19.5H8.5A3 3 0 0 1 5.5 16v-4.5A3 3 0 0 1 8.5 8.5Zm1 4a1 1 0 1 0 0 2.5a1 1 0 0 0 0-2.5Zm5 0a1 1 0 1 0 0 2.5a1 1 0 0 0 0-2.5ZM9.5 16v1.5h4.5v-1.5Z"/><path class="ln" d="M12 5.5v3.5M4 13v3M20 13v3"/>'],
        'fa-photo-film': [0, '<rect x="3.5" y="4.4" width="17" height="15.1" rx="1.9"/><path d="M7.5 4.5v15M16.5 4.5v15M3.5 9h4.5M3.5 15h4.5M16.5 9H20.5M16.5 15H20.5"/>', '<path fill-rule="evenodd" d="M5 3.5h14.5a2.5 2.5 0 0 1 2.5 2.5v12.5a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 18V6A2.5 2.5 0 0 1 5 3.5Zm4 2v13h7V5.5ZM4.5 6v2h2V6Zm0 5v2h2v-2Zm0 5v2h2v-2Zm13-10v2h2V6Zm0 5v2h2v-2Zm0 5v2h2v-2Z"/>'],
        'fa-comment-dots': [0, '<path d="M4 4.5h17v11.5H8l-4 4Z"/>', '<path d="M2.5 4.5A2 2 0 0 1 4.5 2.5h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L2.5 21.5Z"/>'],
        'fa-newspaper': [0, '<path d="M3.5 3.5h14v15a2 2 0 0 0 2 2H5.5a2 2 0 0 1-2-2Z"/><path d="M17.5 7.5h3v10.5a2 2 0 0 1-2 2M7 7.5h6.5M7 11.5h6.5M7 15h3.5"/>', '<path fill-rule="evenodd" d="M3 2.5h14v15a2 2 0 0 0 2 2H5A2 2 0 0 1 3 19ZM6.5 6.5h7v1.5H6.5Zm0 3.5h7v1.5H6.5Zm0 3.5h4v1.5H6.5Z"/><path class="ln" d="M17 7.5H20V18a2 2 0 0 1-2 2"/>'],
        'fa-tag': [0, '<path d="M4 11V4h7.5l9.5 9.5l-7.5 7.5Z"/><circle cx="8" cy="8" r="1.2"/>', '<path fill-rule="evenodd" d="M3 3.5A1.5 1.5 0 0 1 4.5 3h7l10 10l-8.5 8.5L3 10.5Zm5 2.5a2 2 0 1 0 0 3.5a2 2 0 0 0 0-3.5Z"/>'],
        'fa-bolt': [0, '<path d="M13.5 3.5L6 13h5.5l-1 7.5l7.5-9.5h-5.5Z"/>', '<path d="M14 2.5L5 13.5h6l-1 8l8.5-11h-6Z"/>'],
        'fa-brain': [0, '<path d="M9 4a3 3 0 0 0-3 3a3 3 0 0 0-2 5a3 3 0 0 0 2 5a3 3 0 0 0 5.5 1V6A2 2 0 0 0 9 4ZM15 4a3 3 0 0 1 3 3a3 3 0 0 1 2 5a3 3 0 0 1-2 5a3 3 0 0 1-5.5 1M12 6A2 2 0 0 1 15 4"/>', '<path d="M9 4a3 3 0 0 0-3 3a3 3 0 0 0-2 5.5a3 3 0 0 0 2 5a3 3 0 0 0 5.5 1.5V5.5A2.5 2.5 0 0 0 9 4Z"/><path d="M15 4a3 3 0 0 1 3 3a3 3 0 0 1 2 5.5a3 3 0 0 1-2 5a3 3 0 0 1-5.5 1.5V5.5A2.5 2.5 0 0 1 15 4Z"/>'],
        'fa-microchip': [0, '<rect x="7.3" y="7.3" width="9.4" height="9.4" rx="1.4"/><path d="M10 3.5v4M14 3.5v4M10 16.5v4M14 16.5v4M3.5 10h4M3.5 14h4M16.5 10h4M16.5 14h4"/>', '<path fill-rule="evenodd" d="M8.5 7h7a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8.5a1.5 1.5 0 0 1-1.5-1.5V8.5a1.5 1.5 0 0 1 1.5-1.5Zm1.5 3v3.5h3.5v-3.5Z"/><path class="ln" d="M10 4v3M14 4v3M10 17V20M14 17V20M4 10h3M4 14h3M17 10H20M17 14H20"/>'],
        'fa-location-dot': [0, '<path d="M12 20.5s-6-5.5-6-10.5a6 6 0 0 1 12.5 0C18 15 12 20.5 12 20.5Z"/><circle cx="12" cy="10" r="2.3"/>', '<path fill-rule="evenodd" d="M12 3a7 7 0 0 0-7 7c0 5.5 7 12 7 12s7-6.5 7-12A7 7 0 0 0 12 3Zm0 4.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 0 1 0-5Z"/>'],
        'fa-utensils': [0, '<path d="M8 4v6.5M6.5 4v4a2 2 0 0 0 3.5 0V4M8 10.5v10M17.5 21V4c-2 1-3 3.5-3 6.5v3H17.5"/>', '<path d="M4.5 3.5h1.5v4.5h0.5V3.5h1.5v4.5h0.5V3.5h1.5v5A3 3 0 0 1 8.5 11V21.5H6.5V11a3 3 0 0 1-2-2.5ZM19 21.5h-2.5v-7.5h-3V10.5c0-4 1.5-6.5 5-7.5Z"/>'],
        'fa-earth-americas': [0, '<circle cx="11.9" cy="11.9" r="8.3"/><path d="M3.5 12h16.5M12 3.5c2.5 2.5 2.5 14 0 16.5M12 3.5c-2.5 2.5-2.5 14 0 16.5"/>', '<path d="M2.5 11A9.5 9.5 0 0 1 12 2.5a4.5 9.5 0 0 0-4.5 8.5ZM21.5 11A9.5 9.5 0 0 0 12 2.5a4.5 9.5 0 0 1 4.5 8.5ZM2.5 13A9.5 9.5 0 0 0 12 21.5a4.5 9.5 0 0 1-4.5-8.5ZM21.5 13A9.5 9.5 0 0 1 12 21.5a4.5 9.5 0 0 0 4.5-8.5ZM12 2.5a2.5 9.5 0 0 0-2.5 8.5h5.5A2.5 9.5 0 0 0 12 2.5ZM12 21.5a2.5 9.5 0 0 1-2.5-8.5h5.5A2.5 9.5 0 0 1 12 21.5Z"/>'],
        'fa-hashtag': [0, '<path d="M5 9h15M4 15h15M10 3.5 8 20.5M16 3.5l-2 17"/>', ''],
        'fa-inbox': [0, '<path d="M3.5 12.5L6 5h12l2.5 8V18a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1ZM3.5 12.5h4.5l1.5 2.5h4.5l1.5-2.5h4.5"/>', '<path fill-rule="evenodd" d="M2.5 12.5L5 3.5h13.5l2.5 9V18a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18ZM6.5 5.5L4.5 11.5h4l1.5 2.5h4.5l1.5-2.5h4L17.5 5.5Z"/>'],
        'fa-folder': [0, '<path d="M4 7.5a2 2 0 0 1 2-2h3.5l2 2h7.5a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/>', '<path d="M2.5 6.5a2 2 0 0 1 2-2h4.5l2 2h8a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'],
        'chat': [0, '<path d="M4 4.5h17v11.5H8l-4 4Z"/>', '<path d="M2.5 4.5A2 2 0 0 1 4.5 2.5h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L2.5 21.5Z"/>'],
        'clipboard': [0, '<rect x="5.7" y="5" width="12.6" height="15.5" rx="1.9"/><path d="M9 5V3.5h6V5M9 11h6M9 14.5h4"/>', '<path fill-rule="evenodd" d="M7.5 4h9a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2ZM9 10v1.5h6v-1.5Zm0 4v1.5h4v-1.5Z"/><rect x="8.7" y="2.5" width="6.6" height="3.7" rx="1.2"/>'],
        'zap': [0, '<path d="M13.5 3.5L6 13h5.5l-1 7.5l7.5-9.5h-5.5Z"/>', '<path d="M14 2.5L5 13.5h6l-1 8l8.5-11h-6Z"/>'],
        'plus': [0, '<path d="M12 3.5v17M3.5 12h17"/>', ''],
    };
    // Every other glyph in nav-icons.js, by width (0: a 24-unit OpenVibe glyph), so its slot has its size before the path arrives.
    const NAV_ICONS_LAZY = {
        0: 'fa-camera fa-gamepad fa-gauge-high fa-hand-fist fa-link fa-network-wired fa-paste fa-people-arrows fa-scissors fa-screwdriver-wrench fa-shirt fa-text-height fa-user fa-video fa-arrow-up-right-from-square fa-chevron-right fa-bars fa-xmark fa-magnifying-glass fa-file-pdf fa-arrow-down fa-arrow-right fa-envelope fa-triangle-exclamation fa-check fa-tower-cell fa-diagram-project fa-toolbox fa-money-bill-wave fa-crown fa-server fa-ticket fa-chart-line fa-pen-nib fa-key fa-plug fa-satellite-dish fa-circle-nodes fa-download fa-upload fa-image fa-music fa-file-lines fa-font fa-lock fa-wave-square fa-map fa-user-shield fa-gauge fa-pen fa-puzzle-piece fa-shield fa-display fa-microphone fa-infinity fa-list fa-flag-checkered fa-tv fa-compass',
    };
    const NAV_ICONS_REV = '7994ee20cb8e';   // sha256(nav-icons.js), first 12 hex: its ?v= (cacheable forever)
    // END generated
    // The files loaded from beside this one, by content (scripts/sibling-revs.js): a release changes their URLs.
    // Other icons load from nav-icons.js after first paint; a name the bar's set lacks is drawn by ov-glyphs.js.
    const _selfSrc = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    let _lazyWidth = null;
    let _iconState = 0;     // 0 idle, 1 loading, 2 loaded, 3 unavailable
    // The adopted nav-icons.js set and any glyphs the bar needed from ov-glyphs.js live on this device under this
    // release's NAV_ICONS_REV, so the next page paints them on its first frame instead of waiting for the scripts.
    const ICON_CACHE_KEY = `ov_nav_icons_${NAV_ICONS_REV}`;
    const _barGlyphs = {};   // glyph name or "fa:<class>" → [line, solid]
    const _barGlyphKeys = new Set();
    let _adoptedSet = null, _iconCacheText = '', _iconCacheDirty = false;
    function storeIconCache() {
        try {
            const body = JSON.stringify({ v: 1, icons: _adoptedSet, glyphs: _barGlyphs, g: GLYPHS_REV });
            if (body !== _iconCacheText) { localStorage.setItem(ICON_CACHE_KEY, body); _iconCacheText = body; }
            _iconCacheDirty = false;
        } catch { /* storage off: the next page loads the set again */ }
    }
    function loadIconCache() {
        try {
            const raw = localStorage.getItem(ICON_CACHE_KEY);
            if (!raw) return;
            const o = JSON.parse(raw);
            if (!o || typeof o !== 'object') return;
            if (o.icons && typeof o.icons === 'object' && !Array.isArray(o.icons)) {
                for (const k in o.icons) if (Array.isArray(o.icons[k]) && typeof o.icons[k][1] === 'string') NAV_ICONS[k] = o.icons[k];
                _adoptedSet = o.icons; _iconCacheText = raw; _iconState = 2;
            }
            // The glyphs came from one ov-glyphs.js: a release that redraws one (a new solid twin) is a new hash, so they are
            // taken again from the new file rather than kept without it. A cache from before this hash was kept is dropped once.
            if (o.g === GLYPHS_REV && o.glyphs && typeof o.glyphs === 'object') for (const k in o.glyphs) { const g = o.glyphs[k]; if (Array.isArray(g) && typeof g[0] === 'string') _barGlyphs[k] = g; }
        } catch { /* a bad or unavailable cache is ignored and the scripts load as before */ }
    }
    // "Ask Vibe": the selected text (≤1000) and the page's address (≤400) into a new chat with Vibe.
    function selectedText() { try { const s = root.getSelection(); return s && !s.isCollapsed ? String(s).replace(/\s+/g, ' ').trim().slice(0, 1000) : ''; } catch { return ''; } }
    function askVibeHref(t) {
        const c = 'https://openvibe.chat/vibe', u = new URL(location.href); u.hash = '';
        return t ? `${c}?ask=${encodeURIComponent(t)}${u.protocol === 'https:' && u.href.length <= 400 ? `&from=${encodeURIComponent(u.href)}` : ''}` : c;
    }
    function lazyWidth(name) {
        if (!_lazyWidth) { _lazyWidth = {}; for (const w in NAV_ICONS_LAZY) NAV_ICONS_LAZY[w].split(' ').forEach(n => { _lazyWidth[n] = Number(w); }); }
        return Object.prototype.hasOwnProperty.call(_lazyWidth, name) ? _lazyWidth[name] : -1;   // 0: an OpenVibe glyph (24×24)
    }
    function adoptIcons() {
        const set = root.OpenVibeNavIcons;
        if (!set || typeof set !== 'object') return _iconState === 2;
        Object.assign(NAV_ICONS, set); _iconState = 2;
        _adoptedSet = set; storeIconCache();
        return true;
    }
    /**
     * A shared browser file next to this navbar.js: the same origin and the same release (a site that
     * serves its own pinned copy at /shared/ gets its own), else the network's copy.
     */
    // The files loaded from beside this one, by content (scripts/sibling-revs.js): a release changes their URLs.
    const SIBLING_REV = { 'ov-code.js': '3698473cb3cb', 'ov-upload.js': '6fe440910a84', 'link-names.js': '49449b03abaa', 'ov-related.js': 'e6bad404a0d4', 'ov-termcard.js': 'e261d2e977f9', 'ov-mark.js': '612148e3a4cf', 'ov-glyphs.js': '03c975b680b5', 'ov-brand.woff2': '3b4e6a8a5878', 'ov-look.js': '7a5c55a61ba1', 'ov-fx.js': 'b4c754d75f07', 'ov-labels.js': 'c1916bf4a95b', 'ov-emotes.js': '34067c23acef', 'ov-views.js': '35348d8c2187', 'kit-web.js': '995a8b7c2c09', 'ov-forms.js': '2a4c7433ae55', 'ov-color-picker.js': '81adb0e358f1', 'ov-color-picker.css': 'bc07f08a95e8', 'ov-forms.css': '2c030d8267f3', 'ov-share.js': 'a8ac82b1ec81', 'ov-share.css': '332902b8f151', 'search.js': '18f864bfd2ba', 'dock.js': 'f2d069182a53', 'presence.js': 'a074ed6cb1d2', 'panels.js': '47e40ec30839', 'surfaces.js': 'd5d813ba99e9', 'notification-ui.js': '36fe5b0f4236', 'history.js': 'b4cc5412b1f0', 'bottom.js': '3a4b05a737b1', 'appbar.js': 'db9b45b46ada', 'release-watch.js': '3dbb42e838b2', 'ov-icons.js': 'a13d1b3a2f3c', 'sso-client.js': 'c28ec8813888', 'overlay.js': '128fae5a903f', 'ov-home.js': '760ad41aa7fa', 'nav-slots.js': '007df880306d', 'ov-scroll.js': '2a69b251fdf9', 'ov-wallet.js': '87e2cf45bbf2', 'ov-wallet.css': '93fe84546c05', 'purse.js': '31a440b4a842', 'ov-harness.js': '32d7bbb6d455', 'ov-trending.js': 'e4a93626b520', 'ov-compat.js': 'cf1d654db278', 'ov-agent.js': '4b6a9a730a19', 'ov-drop.js': '9cc6ada69b13', 'ov-tip.js': '18dcaa86bcb0', 'ov-arrange.js': 'dae0ac85e084', 'soft.js': 'e83a4cca5a99', 'ov-run.js': 'a6d8a268e30f', 'ov-composer.js': 'e78fc7d9f71e', 'ov-timeline.js': 'b6ddb4a24ae3', 'items.js': 'a53b958d2ec9', 'items.css': '6a648a034b01', 'name-motion.js': '9eb74f17be10', 'faces.js': '84306be0bf27', 'live-mode.js': 'cdf82a221966', 'ov-gate.js': 'e0622e255e76', 'ov-session.js': '6f1d68400ed4', 'ov-guest-ask.js': 'ecf6df89c839', 'ov-face.js': '8d590c3ff076', 'ov-embeds.js': '862becad2653', 'navbar.css': '87f9eef2aa83', 'guide.js': 'b562f77f64c6', 'ov-picker.js': '38d9abc082e4', 'ov-speak.js': '066c5ebab7cd', 'ov-tv.js': '638b43d999ed', 'ov-card-preview.js': 'b32de666a847', 'ov-code.css': '06249fd40de8', 'ov-upload.css': '681d3c0ed7c8', 'ov-related.css': '73fb5bcf2d12', 'ov-termcard.css': '323c4e04d0b8', 'ov-mark.css': 'f241bdaf828e', 'ov-glyphs.css': 'a9de4fdc9431', 'ov-look.css': '559dfd945071', 'ov-fx.css': '3fac5c0723ec', 'ov-labels.css': '441426ce081d', 'ov-emotes.css': '94d25f95d57a', 'ov-views.css': 'eee03b1af697', 'search.css': '70dbe7ff6149', 'dock.css': '66cc76fcbed8', 'presence.css': 'a15d6e66718a', 'surfaces.css': '11583057e3f0', 'notification-ui.css': '792a6c21e1eb', 'bottom.css': '3f34bff93cec', 'appbar.css': '72d258902aba', 'ov-icons.css': 'b3add59d92f8', 'overlay.css': '7da98e497bdb', 'ov-home.css': '79dc0b1b3681', 'nav-slots.css': '66e1ecccffc3', 'ov-scroll.css': '762b47cb4956', 'purse.css': '35e017ab95d3', 'ov-harness.css': 'd5d41c54315b', 'ov-trending.css': '44deb24e3b41', 'ov-agent.css': 'c9df6c4b5b45', 'ov-drop.css': '1f206021eb9e', 'ov-tip.css': 'aa55cc4c4a07', 'ov-arrange.css': 'e63a4e59e3af', 'soft.css': '26cacd0ba39e', 'ov-run.css': '1ed11ef61ac8', 'ov-composer.css': 'b105f752f3f3', 'ov-timeline.css': '84985b9ff4f8', 'live-mode.css': '67a341028506', 'ov-gate.css': 'bf45ff864e85', 'ov-session.css': 'cbbb060cd143', 'ov-face.css': 'd80731ee4e1a', 'ov-embeds.css': 'bac5d34e276b', 'ov-picker.css': '49a556619e84', 'ov-tv.css': 'eafdf5956e74', 'ov-card-preview.css': '86e6024f0129' };
    // A crawler that renders the page reads it whole without the bar's extras: of Googlebot's 29,772 visits in ten days 25 % read a page and
    // 52 % went to these scripts and their live data (2026-12-06, real Googlebot by its published addresses). The page's own content never
    // comes from here. CUBOT is a phone, not a bot.
    const CRAWLER = (() => { try { const ua = String(navigator.userAgent || ''); return /bot\b|crawler|spider|slurp|google-inspectiontool|googleother|facebookexternalhit|meta-external|duckduckgo-favicons|bingpreview|yandex(?:images|mobile)/i.test(ua) && !/cubot/i.test(ua); } catch { return false; } })();
    if (CRAWLER) root.__ovCrawler = true;
    const siblingV = (name) => (CRAWLER && /\.js$/.test(name) ? 'data:text/javascript,' : `${sibling(name)}${SIBLING_REV[name] ? `?v=${SIBLING_REV[name]}` : ''}`);
    // Here, not right under SIBLING_REV: a release rewrites that line, and two lines beside it conflicted with every one.
    const GLYPHS_REV = SIBLING_REV['ov-glyphs.js'] || 'dev';

    // ── Nothing is seen before its look (12-25) ──────────────
    // Each piece links its own stylesheet when its script starts and draws itself in the same breath. With the script already
    // here (the menu's Vibe is fetched ahead) and the stylesheet still on its way, a phone showed raw buttons and glyphs as
    // wide as the screen for a moment on every tab. So while such a stylesheet loads, what it dresses is laid out but not
    // seen, for four seconds at most; and its request starts with its script's, not after it.
    // file: the classes of its outer boxes (a * takes every class that begins so). test/late-looks.test.js holds the list to the files.
    const LATE_LOOKS = 'account-switcher:openvibe-switcher-*;action-center:ovac*;agent-sheet:ovas-who ovas-tabs ovas-card ovas-wait;appbar:ovnav-appbar;dock:ovdk ovdk-*;dock-actor:ovdac*;dock-agent:ovda ovda-*;'
        + 'dock-card:ovdk-card*;dock-code:ovdc*;dock-mount:ovdk-inline*;dock-runs:ovdk-overview ovdk-run*;dock-share:ovdk-share*;dock-timeline:ovdt*;dock-timer:ovdk-timer* ovdk-tmenu;'
        + 'dock-vibe:ovdk-vibe*;footer:ovf-*;island:ov-island;machines:ovmc*;mini:ovmini*;notification-ui:openvibe-notif-* openvibe-toast*;ov-agent:ovag-*;ov-arrange:ov-arrange-bar ov-arrange-sheet;'
        + 'ov-audio:ov-audio*;ov-canvas:ovc-table ovc-chart ovc-check;ov-chat-cards:ovcc*;ov-chat-embed:ov-chat-embed-*;ov-color-picker:ovcp ovcp-*;ov-combo:ovcombo*;ov-composer:ovc ovc-pop;'
        + 'ov-connectors:ovcx-*;ov-drop:ovdrop*;ov-embeds:ove-*;ov-emotes:ovem*;ov-face:ovface*;ov-forms:ov-sel ov-sel-*;ov-harness:ovhr*;ov-home:ovh ovfd ovfd-*;ov-icon-picker:ovip*;'
        + 'ov-linkcard:ovlc*;ov-look:ovlk*;ov-metrics:ovm-tiles ovm-table ovm-bars;ov-picker:ovp ovp-veil;ov-related:ovrl*;ov-run:ovr ovr-*;ov-save:ov-save*;ov-searchbox:ovsb*;ov-session:ovse*;'
        + 'ov-share:ov-share*;ov-stage:ovst*;ov-tabs:ovtb*;ov-timeline:ovtl*;ov-tip:ovtip*;ov-trending:ovt-dive ovt-line ovt-chips;ov-user:ovu ovu-*;ov-view-switch:ov-view-switch ov-vs-*;'
        + 'ov-views:ov-view-count ov-view-sheet;ov-wallet:ov-wallet*;ov-window:ovw ovw-*;overlay:ovo-*;presence:ovp-wrap ovp-pop;search:ovs;shipped:ov-shipped ov-shipped-*;tooltip:ovtip*;ui:ovui-*;'
        + 'user-card:openvibe-usercard*;vibes-pay:ov-vibes-*;agent-session:ovas-head ovas-bar ovas-feed ovas-files ovas-actions;ov-feed:ovfeed-item ovfeed-empty;ov-find:ovfn ovfn-*;ov-locker:ovl-sheet ovl-card ovl-meter;'
        + 'ov-payments-note:ov-paynote;ov-upload:ov-upload ov-progress;player:ov-player;ov-preview:ovprev*;ov-flow:ovfl ovfl-*';
    const LOOK_WAIT_MS = 4000;
    function coverLateLooks() {
        if (CRAWLER || root.__ovLateLooks || typeof MutationObserver !== 'function' || !document.head) return;
        let sheet;
        try { sheet = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; } catch { return; }   // an old browser: as before
        root.__ovLateLooks = true;
        const looks = Object.fromEntries(LATE_LOOKS.split(';').map((e) => { const [n, c] = e.split(':'); return [n, c.split(' ').map((k) => (k.endsWith('*') ? `[class^="${k.slice(0, -1)}"],[class*=" ${k.slice(0, -1)}"]` : `.${k}`)).join(',')]; }));
        // What the server drew is dressed by the page's own first styles and is on screen already: it never goes away again.
        const born = new WeakSet(), OURS = '[class*="ov"],[class*="openvibe-"]', note = () => { for (const el of document.querySelectorAll(OURS)) born.add(el); };
        note(); if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', note, { once: true });
        const home = new URL(sibling(''), document.baseURI).href, OURS_AT = new RegExp(`^(?:${String(location.origin).replace(/[.\\]/g, '\\$&')}|https://openvibe\\.[a-z]+)/shared/`);   // not the addresses people run under one of ours
        const nameOf = (u) => { const m = /\/([\w-]+)\.(css|js)(?:[?#]|$)/.exec(u || ''); return m && (u.startsWith(home) || OURS_AT.test(u)) ? m[1] : ''; };   // a site's own search.css is not ours, nor is another host's
        const held = new Map();
        const unseen = () => `:is(${[...held.values()].join(',')}):not(html,body,[data-ov-born],[data-ov-born] *)`;
        const draw = () => { try { sheet.replaceSync(held.size ? `${unseen()}{opacity:0!important;pointer-events:none!important}` : ''); } catch { /* seen a moment early */ } };
        // Nor pressed before it is seen: a menu puts the focus on its first item at once, and Enter there would press it (Stop, on a live run).
        root.addEventListener('click', (e) => {
            if (!held.size || !e.isTrusted || !e.target || !e.target.closest || !e.target.closest(unseen())) return;
            e.preventDefault(); e.stopImmediatePropagation();
        }, true);
        const cover = (l) => {
            const name = nameOf(l.href), what = looks[name];
            if (!what || l.sheet || held.has(l) || l.media === 'print') return;
            // The same look is here from the page's own tag: there is nothing to wait for.
            for (const x of document.querySelectorAll('link[rel="stylesheet"]')) if (x !== l && x.sheet && x.media !== 'print' && nameOf(x.href) === name) return;
            // A class on the page itself (ov-window locks <html> while it is open) says nothing about a box: the page is never held, and never marked.
            for (const el of document.querySelectorAll(what)) if (born.has(el) && el !== document.documentElement && el !== document.body) el.setAttribute('data-ov-born', '');
            const done = () => { if (held.delete(l)) draw(); };
            l.addEventListener('load', done, { once: true }); setTimeout(done, LOOK_WAIT_MS);
            l.addEventListener('error', () => {
                // Once more, by an address no cache has an answer for; the new link is held like any other.
                if (!/[?&]again=1\b/.test(l.href)) { const x = l.cloneNode(false); x.removeAttribute('id'); x.href = `${l.href}${l.href.includes('?') ? '&' : '?'}again=1`; l.after(x); cover(x); }
                done();
            }, { once: true });
            held.set(l, what); draw();
        };
        // A script of ours begins to load (or is fetched ahead): so does its look, by the address the script will link.
        const along = (el, ahead) => {
            const css = `${nameOf(el.src || el.href)}.css`;
            if (/^ov-(share|forms|upload|locker)\./.test(css)) return;   // these link theirs by the script's own address: fetched here, it would come twice
            if (!SIBLING_REV[css] || !looks[css.slice(0, -4)] || !(el.src || el.href).startsWith(home)) return;
            const href = siblingV(css), abs = new URL(href, document.baseURI).href;
            for (const x of document.querySelectorAll('link[href]')) if (x.href === abs) return;
            const l = document.createElement('link'); l.rel = ahead ? 'prefetch' : 'preload'; l.as = 'style'; l.href = href; document.head.appendChild(l);
        };
        const met = (el) => {
            if (el.nodeName === 'LINK') { if (el.rel === 'stylesheet') cover(el); else if (el.rel === 'prefetch' && el.as === 'script') along(el, true); }
            else if (el.nodeName === 'SCRIPT' && el.src) along(el, false);
        };
        new MutationObserver((list) => { for (const m of list) for (const el of m.addedNodes) { try { met(el); } catch { /* the piece itself still works */ } } }).observe(document.head, { childList: true });
        document.querySelectorAll('head link[rel="stylesheet"]').forEach(cover);
    }
    coverLateLooks();
    loadIconCache();

    // ov-tip.js loads at the first hover over a tooltip's owner.
    function tipWait() {
        if (root.__ovTip || !document.addEventListener) return;
        root.__ovTip = 1;
        const tip = (e) => {
            if (!e.target.closest('[data-ov-tip]')) return;
            document.removeEventListener('pointerover', tip);
            if (!root.OVTip) { const sc = document.createElement('script'); sc.src = siblingV('ov-tip.js'); sc.async = true; document.head.appendChild(sc); }
        };
        document.addEventListener('pointerover', tip, { passive: true });
    }
    // ov-glyphs.js, when a page shows an icon (<i data-ov-icon>, <i data-ov-brand>, or a Font Awesome name while sites
    // still write them): now, or the first time one appears. One watch per page,
    // made here and not in the bar's render, so it holds nothing of a bar that a page move (Boost) re-renders. A
    // mutation only schedules one look 250 ms later, and the watch ends once the glyphs are loading.
    const GLYPH_ICONS = '[data-ov-icon],[data-ov-brand],i[class*="fa-"],span[class*="fa-"]';
    let glyphWatch = null;
    function rawGlyphFor(G, key) {
        let name = key.startsWith('fa:') ? null : key;
        if (!name) for (const tok of key.slice(3).split(/\s+/)) { const g = tok.startsWith('fa-') && G.fromFa ? G.fromFa(tok) : null; if (g) { name = g; break; } }
        return name && G.raw ? G.raw(name) : null;
    }
    function cachedGlyph(key) {
        if (_barGlyphs[key]) return _barGlyphs[key];
        const G = root.OVGlyphs, raw = G && typeof G.raw === 'function' ? rawGlyphFor(G, key) : null;
        if (!raw) return null;
        _barGlyphs[key] = raw; _iconCacheDirty = true;
        return raw;
    }
    function captureBarGlyphs() {
        const G = root.OVGlyphs;
        if (!G || typeof G.raw !== 'function') return false;
        for (const key of _barGlyphKeys) {
            if (_barGlyphs[key]) continue;
            const raw = rawGlyphFor(G, key);
            if (raw) { _barGlyphs[key] = raw; _iconCacheDirty = true; }
        }
        if (_iconCacheDirty) storeIconCache();
        return true;
    }
    function loadGlyphs(force = false) {
        if (root.OVGlyphs) { captureBarGlyphs(); return true; }
        const existing = document.getElementById('ov-glyphs-loader') || (document.querySelector && document.querySelector('script[src*="/ov-glyphs.js"]'));
        if (existing) {
            if (!existing.__ovCapture) { existing.__ovCapture = true; if (existing.addEventListener) existing.addEventListener('load', () => captureBarGlyphs(), { once: true }); }
            if (root.OVGlyphs) captureBarGlyphs();
            return true;
        }
        if (!force && (!document.querySelector || !document.querySelector(GLYPH_ICONS))) return false;
        try { const sc = document.createElement('script'); sc.id = 'ov-glyphs-loader'; sc.src = siblingV('ov-glyphs.js'); sc.async = true; sc.onload = () => captureBarGlyphs(); document.head.appendChild(sc); } catch { /* */ }
        return true;
    }
    // 4.398.0 (12-11, the owner: "any other browser compatibility issues"): ov-compat.js on every page, early. Speech,
    // notifications, copy, ids and the camera through it work on every browser or answer plainly (an Android browser
    // without speechSynthesis ended seven go-lives in a second). Not for crawlers; not twice.
    function loadCompat() {
        try {
            if (root.OVCompat || CRAWLER || !document.head || document.getElementById('ov-compat-loader') || document.querySelector('script[src*="/ov-compat.js"]')) return;
            const sc = document.createElement('script'); sc.id = 'ov-compat-loader'; sc.src = siblingV('ov-compat.js'); sc.async = true; document.head.appendChild(sc);
        } catch { /* a page without a full document */ }
    }
    function watchGlyphs() {
        if (glyphWatch || !document.querySelector || loadGlyphs() || typeof MutationObserver !== 'function' || !document.body) return;
        let soon = 0;
        glyphWatch = new MutationObserver(() => {
            if (soon) return;
            soon = setTimeout(() => { soon = 0; if (loadGlyphs() && glyphWatch) { glyphWatch.disconnect(); glyphWatch = true; } }, 250);
        });
        glyphWatch.observe(document.body, { childList: true, subtree: true });
    }
    // 4.418.0 (the owner's shot of openvibe.video, 12-12: "broken avatar images"): a person's picture that does not load
    // (most often the browser's cached redirect to a picture since replaced) tries once more past that cache, then shows
    // their initial in a colour of their own, never an empty circle. Every site, any /avatar/ address or avatar box.
    function avatarRescue() {
        if (avatarRescue.on) return;
        avatarRescue.on = true;
        document.addEventListener('error', (e) => {
            const img = e.target;
            if (!img || img.tagName !== 'IMG') return;
            const src = img.currentSrc || img.src || '';
            const m = /\/avatar\/([A-Za-z0-9_.-]{1,64})/.exec(src), name = m && m[1] !== 'u' ? m[1] : '';
            if (!m && !(img.closest && img.closest('[class*="avatar"], [class*="-av"]'))) return;
            const tries = Number(img.dataset.ovAvTry || 0);
            if (tries === 0 && /^https:/.test(src) && !/^data:/.test(src)) { img.dataset.ovAvTry = '1'; img.src = src + (src.includes('?') ? '&' : '?') + 'r=' + Date.now().toString(36); return; }
            if (tries >= 2) return;
            img.dataset.ovAvTry = '2';
            const who = name || img.getAttribute('alt') || img.closest('a')?.textContent || '?';
            const ch = String(who).replace(/^@/, '').trim().charAt(0).toUpperCase() || '?';
            let h = 0; for (const c of String(who)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="hsl(${h % 360} 42% 42%)"/><text x="20" y="26" font-family="system-ui,sans-serif" font-size="18" font-weight="700" fill="#fff" text-anchor="middle">${ch.replace(/[<&>"]/g, '')}</text></svg>`;
            img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
            // Item 124: where the page has faces 'names', the drawing of the person's name (the place's img.__ovWho or the
            // name in the address; /avatar/u/<subject> names nobody), as everywhere else.
            if (img.__ovWho || name) root.OV?.face?.(img, img.__ovWho || { username: name }, faceSize(img), true);
        }, true);
    }
    // kit-web.js (4.382.0, UI notes #266 #267): a page that draws the kit's strips, menus or sheets but never loaded their
    // behaviour (Quest's and Food's tab strips scrolled with nothing saying more was there): loaded beside this file, once.
    const KIT_MARKUP = '.ovk-tabs, [data-ovk-strip], .ovk-rail, details.ovk-more, [data-ovk-copy], [data-ovk-sheet], [data-ovk-share], a[data-ovk-next], [data-ovk-sidebar-open]';
    // What a page asks for by its markup (4.419.0: one table and one observer, where each had its own copy watching the
    // whole page): each file loads beside this one, by its content hash, the first time its markup is on the page, now
    // or later, and never beside a copy already there.
    //   ov-labels.js   content labels (L1)                    [data-ov-labels]
    //   ov-gate.js     one-time confirmations (4.418.0)       [data-ov-gate]
    //   ov-emotes.js   OpenVibe's emotes in people's words    [data-ov-emotes]   (plan 2.4, 12-09)
    //   ov-views.js    view impressions and counts            [data-ov-view]     (12-16, the owner's two view counts)
    //   ov-termcard.js the term card on the linker's links    a.ov-term          (plan-link-graph-1218 piece 1)
    //   kit-web.js     the kit's strips, menus and sheets     KIT_MARKUP          (4.382.0, UI notes #266 #267)
    const ON_MARKUP = [
        { id: 'ov-labels-loader', file: 'ov-labels.js', sel: '[data-ov-labels]', has: () => root.OVLabels },
        { id: 'ov-gate-loader', file: 'ov-gate.js', sel: '[data-ov-gate]', has: () => root.OVGate },
        { id: 'ov-emotes-loader', file: 'ov-emotes.js', sel: '[data-ov-emotes]', has: () => root.OVEmotes },
        { id: 'ov-views-loader', file: 'ov-views.js', sel: '[data-ov-view],[data-ov-view-count],[data-ov-view-open]', has: () => root.OpenVibeViews },
        { id: 'ov-kitweb-loader', file: 'kit-web.js', sel: KIT_MARKUP, has: () => root.OpenVibeKitWeb || document.querySelector('script[src*="kit-web.js"]') },
        // 4.419.0 (12-12, plan 10r c): an item's relatives on the other sites, where a page marks the place.
        { id: 'ov-code-loader', file: 'ov-code.js', sel: '[data-ovcd],pre>code[class*=language-]', has: () => root.OVCode },
        { id: 'ov-related-loader', file: 'ov-related.js', sel: '[data-ov-related]', has: () => root.OVRelated },
        // plan-link-graph-1218 piece 1: a link the shared term linker drew gets its hover/focus card.
        { id: 'ov-termcard-loader', file: 'ov-termcard.js', sel: 'a.ov-term', has: () => root.OVTermcard },
        // 12-18 (the owner: "capitalize and nicely format them based on how the branding of their website does it, eg
        // GitHub instead of github … openvibe.video -> OpenVibe.Video … everywhere globally"): a link that shows an
        // address shows the site's name, on every site (link-names.js); 12-23 (Ask 47): and so does an address a page prints
        // outside a link, marked data-ov-address (a link card's site line).
        { id: 'ov-linknames-loader', file: 'link-names.js', sel: 'a[href], [data-ov-address]', has: () => root.OVLinkNames },
        // 4.419.0 (12-12, plan 10b): a plain upload form marked data-ov-upload gets the meter, retries and kept file
        // (OVUpload.enhance, 4.417.0) with no script tag of the site's own; a site that loads ov-upload.js itself keeps it.
        { id: 'ov-upload-loader', file: 'ov-upload.js', sel: 'form[data-ov-upload]', has: () => root.OVUpload || document.querySelector('script[src*="ov-upload.js"]') },
        // Ask 57: one moving preview for every video card (ov-card-preview.js), wherever a card carries its attributes.
        { id: 'ov-card-preview-loader', file: 'ov-card-preview.js', sel: '[data-ov-preview],[data-ov-preview-hls],[data-ov-preview-strip]', has: () => root.OVCardPreview && root.OVCardPreview.stop },
    ];
    function loadOnMarkup(m) {
        if (m.done || m.has() || document.getElementById(m.id)) return (m.done = true);
        if (!document.querySelector(m.sel)) return false;
        try { const sc = document.createElement('script'); sc.id = m.id; sc.src = siblingV(m.file); sc.async = true; document.head.appendChild(sc); } catch { /* */ }
        return (m.done = true);
    }
    const loadAllOnMarkup = () => ON_MARKUP.filter((m) => !loadOnMarkup(m)).length === 0;
    let markupWatch = null;
    function watchMarkup() {
        if (markupWatch || !document.querySelector || loadAllOnMarkup() || typeof MutationObserver !== 'function' || !document.body) return;
        let soon = 0;
        markupWatch = new MutationObserver(() => {
            if (soon) return;
            soon = setTimeout(() => { soon = 0; if (loadAllOnMarkup()) markupWatch.disconnect(); }, 250);
        });
        markupWatch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-labels', 'data-ov-gate', 'data-ov-emotes', 'data-ov-view', 'data-ov-view-count', 'data-ov-view-open', 'data-ov-preview', 'data-ov-preview-hls', 'data-ov-preview-strip'] });
    }
    // ov-forms.js and ov-forms.css (4.109.0, the owner 2026-11-03: "a custom system for those select inputs … shared
    // across the network and all websites rather than using default stuff"): OpenVibe's own select and form controls,
    // loaded once the page settles and one of them is drawn. <html data-ov-forms="off"> keeps the browser's own; data-ov-native keeps one control's.
    const FORM_CONTROLS = 'select,input[data-ov],input[autocomplete="one-time-code"],textarea:not(.ov-composer *,.ovt-composer *,[data-ov-native] *),' + ['checkbox', 'radio', 'range', 'file', 'color', 'number', 'password', 'date', 'time', 'datetime-local', 'month'].map((t) => `input[type="${t}"]`);
    let formWatch = null;
    // Only a control that is drawn counts (4.141.0): a closed dialog's or a hidden box's select does not, so a page whose
    // shell carries hidden modal forms (Live's) no longer fetches 17 KB it may never use. The hidden ones are watched,
    // and the kit loads when one is drawn (a dialog opens, a fold unfolds).
    // 4.351.0: whether one is drawn is the IntersectionObserver's answer, after the browser's own layout. Reading each
    // control's boxes (getClientRects) forced a layout of the page every time it ran, and it ran for every batch of new
    // buttons: a live channel's chat rows on a phone at 4x CPU, ~560 ms of a load (11-29).
    let formSeen = null;
    function formsWanted() {
        const all = document.querySelectorAll(FORM_CONTROLS);
        if (!all.length) return false;
        if (typeof IntersectionObserver !== 'function') {
            for (let i = 0; i < all.length && i < 200; i++) if (all[i].getClientRects().length) return true;
            return false;
        }
        formSeen = formSeen || new IntersectionObserver((es) => {
            if (!es.some((e) => e.isIntersecting || e.boundingClientRect.width)) return;
            formSeen.disconnect(); formSeen = null; loadForms(true);
        });
        for (let i = 0; i < all.length && i < 60; i++) formSeen.observe(all[i]);
        return false;
    }
    // 4.230.0: the look of every field and button is in ov-forms.css, so a page with any text field, text area or button
    // gets the stylesheet once it settles; the select kit's script still waits for a select, a box or a file input.
    function formsCss() {
        if (document.documentElement.getAttribute('data-ov-forms') === 'off' || document.querySelector('link[rel="stylesheet"][href*="ov-forms.css"]')) return;
        if (!document.querySelector(FORM_CONTROLS + ',input,textarea,button')) return;
        try { const ln = document.createElement('link'); ln.rel = 'stylesheet'; ln.href = siblingV('ov-forms.css'); document.head.appendChild(ln); } catch { /* */ }
    }
    // 4.466.0 (S6; the owner 12-17: no native colour inputs): an <input type="color"> becomes OpenVibe's colour field,
    // ov-color-picker.js and .css, loaded with the form kit the first time one is on the page (and by ov-forms.js for one
    // that comes later). <html data-ov-forms="off"> and data-ov-native keep the browser's own.
    function loadColour() {
        if (root.OpenVibeColorPicker || document.getElementById('ov-color-loader')) return true;
        if (document.documentElement.getAttribute('data-ov-forms') === 'off') return true;
        // The first one that may be upgraded (an opted-out first input kept later ones native: the dot's review, 12-18).
        const one = Array.prototype.find.call(document.querySelectorAll('input[type="color"]'), (i) => !i.closest('[data-ov-native]'));
        if (!one) return false;
        try {
            if (!document.querySelector('link[rel="stylesheet"][href*="ov-color-picker.css"]')) {
                const ln = document.createElement('link'); ln.rel = 'stylesheet'; ln.href = siblingV('ov-color-picker.css'); document.head.appendChild(ln);
            }
            const sc = document.createElement('script'); sc.id = 'ov-color-loader'; sc.src = siblingV('ov-color-picker.js'); sc.async = true; document.head.appendChild(sc);
        } catch { /* */ }
        return true;
    }
    function loadForms(drawn = false) {
        loadColour();
        if (root.OVForms || document.getElementById('ov-forms-loader')) return true;
        if (document.documentElement.getAttribute('data-ov-forms') === 'off') return true;
        formsCss();
        if (!drawn && !formsWanted()) return false;
        try {
            if (!document.querySelector('link[rel="stylesheet"][href*="ov-forms.css"]')) {
                const ln = document.createElement('link'); ln.rel = 'stylesheet'; ln.href = siblingV('ov-forms.css'); document.head.appendChild(ln);
            }
            const sc = document.createElement('script'); sc.id = 'ov-forms-loader'; sc.src = siblingV('ov-forms.js'); sc.async = true; document.head.appendChild(sc);
        } catch { /* */ }
        return true;
    }
    // §Z.3 (11-13), the owner: "make sure user name decoration … applies everywhere". One call for every renderer:
    // OV.names(scope) gives every [data-ov-subject] under the scope what its person wears (items.js; items.css). It
    // returns at once when the scope has no subject, loads items.js (and items.css) once a page the first time a name
    // needs it, and never throws: a name stays plain when anything fails.
    // A person's subject (usr_…): the only key a name effect hangs on. Never invented: what the data carries is used.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const subjectOf = (data) => {
        if (!data) return null;
        if (typeof data === 'string') return SUBJECT_RE.test(data) ? data : null;
        if (typeof data !== 'object') return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject', 'sender_subject', 'sender_subject_id']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    // The attribute a name wears: data-ov-subject="usr_…", or nothing when the data carries no subject.
    const subjectAttr = (data) => { const s = subjectOf(data); return s ? ` data-ov-subject="${s}"` : ''; };
    let itemsReady = null;
    // Any items.js tag: the navbar's, the feed's (ov-home.js) or one the page wrote itself.
    const ITEMS_TAG = 'script#ov-items-loader, script[data-ov-items], script[src$="/items.js"], script[src*="/items.js?"]';
    /** items.css and items.js, once a page, the first time a name needs them. */
    function items(then) {
        try {
            if (!document.querySelector('link[data-ov-items-css]')) {
                const l = document.createElement('link');
                l.rel = 'stylesheet'; l.href = siblingV('items.css'); l.setAttribute('data-ov-items-css', '');
                document.head.appendChild(l);
            }
        } catch { /* names stay plain */ }
        if (root.OpenVibeItems && typeof root.OpenVibeItems.decorate === 'function') { then(); return; }
        if (!itemsReady) {
            itemsReady = new Promise((resolve) => {
                try {
                    // An items.js the page already has (the feed's, or one the page wrote itself) is waited for, never
                    // loaded a second time (12-29: openvibe.community/pulse fetched it twice).
                    const prev = document.querySelector(ITEMS_TAG);
                    if (prev) {
                        prev.addEventListener('load', () => resolve(true), { once: true });
                        prev.addEventListener('error', () => resolve(false), { once: true });
                        setTimeout(() => resolve(!!root.OpenVibeItems), 5000);
                        return;
                    }
                    const sc = document.createElement('script');
                    sc.id = 'ov-items-loader'; sc.src = siblingV('items.js'); sc.async = true; sc.setAttribute('data-ov-items', '');
                    sc.onload = () => resolve(true); sc.onerror = () => resolve(false);
                    document.head.appendChild(sc);
                } catch { resolve(false); }
            });
        }
        itemsReady.then((ok) => { if (ok) then(); });
    }
    /** Every person's name under the scope wears its effect, hat and badge (items.js; items.css). 0 when there is nothing to wear. */
    function names(scope) {
        try {
            const node = scope || document;
            if (!node || typeof node.querySelector !== 'function') return 0;
            if (!node.querySelector('[data-ov-subject], [data-ov-user], [data-ov-mention]')) return 0;
            const Items = root.OpenVibeItems;
            if (Items && typeof Items.decorate === 'function') { items(() => { }); return Items.decorate(node); }
            items(() => { try { if (root.OpenVibeItems) root.OpenVibeItems.decorate(node); } catch { /* names stay plain */ } });
            return 0;
        } catch { return 0; }
    }
    // Animated names stand still on a good frame (items.css, user-card.css); name-motion.js plays them while they are on the
    // screen and someone is there (12-28). It loads the first time a page draws one: a still name's paused run starts
    // all the same (animationstart), so nothing looks at the page's changes; a name drawn before the navbar is found once.
    const FX_RUN = /^(nameFx|ovHatWarp$|openvibe-rainbow$|openvibe-glitch$)/;
    let fxMotion = false;
    function nameMotion(e) {
        if (fxMotion || (e && !FX_RUN.test(e.animationName || ''))) return;
        fxMotion = true;
        document.removeEventListener('animationstart', nameMotion, true);
        if (window.__ovNameMotionAsked) return;   // items.js asked first (a page that loads it before the navbar)
        window.__ovNameMotionAsked = true;
        try { const sc = document.createElement('script'); sc.src = siblingV('name-motion.js'); sc.async = true; document.head.appendChild(sc); } catch { /* they stand still */ }
    }
    // §Z.3: the names the page itself drew (a server-rendered comment, a footer's signed-in row) wear their effect too.
    // 4.457.0 (the owner, 12-16: "users are still missing their hats/equips/name effects … applies to user's names everywhere
    // across all sites using a shared versatile reusable system"): every name a page draws later (a chat line, a feed page,
    // a comment, a list a script fills) wears its items too, on every site, with no call from the page. What is added under
    // the body is looked at once a frame; a name is read once (items.js marks it), so a busy chat costs a selector a frame.
    const NAME_SEL = '[data-ov-subject], [data-ov-user], [data-ov-mention]';
    let namesPending = new Set(), namesQueued = false;
    const namesFlush = () => {
        namesQueued = false;
        const roots = [...namesPending]; namesPending = new Set();
        for (const n of roots) if (n.isConnected) names(n);
    };
    const watchNames = () => {
        try {
            if (typeof MutationObserver !== 'function' || !document.body || root.__ovNamesWatch || root.__ovCrawler) return;
            root.__ovNamesWatch = true;
            new MutationObserver((list) => {
                for (const m of list) {
                    for (const n of m.addedNodes) {
                        if (!n || n.nodeType !== 1) continue;
                        // A name added on its own is decorated from its parent (decorate looks under the node it is given).
                        if (n.matches && n.matches(NAME_SEL)) namesPending.add(n.parentNode || n);
                        else if (n.querySelector && n.querySelector(NAME_SEL)) namesPending.add(n);
                    }
                    // A name that gets its subject or username after it was drawn (a script fills it in).
                    if (m.type === 'attributes' && m.target && m.target.nodeType === 1) namesPending.add(m.target.parentNode || m.target);
                }
                if (namesPending.size && !namesQueued) { namesQueued = true; (root.requestAnimationFrame || setTimeout)(namesFlush, 16); }
            }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-subject', 'data-ov-user'] });
        } catch { /* names drawn later stay plain */ }
    };
    if (typeof document !== 'undefined' && document.addEventListener) {
        const sweep = () => { try { names(document); watchNames(); if (document.querySelector('.ov-fx, .ov-hat-warp, .openvibe-name-fx-rainbow, .openvibe-name-fx-glitch')) nameMotion(); } catch { /* names stay plain */ } };
        document.addEventListener('animationstart', nameMotion, true);
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweep, { once: true });
        else sweep();
    }
    // ov-share.js and ov-share.css (4.114.0, plan track Q): the one Share sheet, fetched the first time someone presses a
    // [data-ov-share-sheet] button, so a site gets it by putting the button on its page and nothing loads before that.
    function shareClick(e) {
        const b = e.target && e.target.closest ? e.target.closest('[data-ov-share-sheet]') : null;
        if (!b || root.OVShare || b.disabled) return;
        e.preventDefault();
        if (document.getElementById('ov-share-loader')) return;
        try {
            if (!document.querySelector('link[rel="stylesheet"][href*="ov-share.css"]')) {
                const ln = document.createElement('link'); ln.rel = 'stylesheet'; ln.href = siblingV('ov-share.css'); document.head.appendChild(ln);
            }
            const sc = document.createElement('script'); sc.id = 'ov-share-loader'; sc.src = siblingV('ov-share.js'); sc.async = true;
            sc.onload = () => { if (root.OVShare) root.OVShare.open(root.OVShare.fromButton(b)); };
            document.head.appendChild(sc);
        } catch { /* */ }
    }
    // One ring per field (4.274.0; design rule one-ring-per-field; the owner, 11-15: "make sure that input double border
    // shit is fixed for all element types"). Each field people type in or pick from is measured once it is drawn, at
    // rest: inside a box that draws a ring (a pill, a search bar, a composer, a chip), the box's ring is the only one, so
    // a field with a border of its own there is marked inner (its border goes clear) and a bare one bare (no focus ring
    // of its own), and the box ([data-ov-fieldbox]) takes the accent while it holds the focus. Anywhere else a field
    // keeps its own ring, and its focus outline sits on its border, never apart from it (a site's outline-offset of 2 px
    // drew a second ring around 15 sites' search boxes). The same measure is openvibe-shared/field-rings, which the
    // browser check runs as its `rings` check.
    const RING_FIELD = 'input:not([type=checkbox],[type=radio],[type=range],[type=file],[type=color],[type=hidden],[type=button],[type=submit],[type=reset],[type=image]),textarea,select,.ov-sel,[contenteditable=""],[contenteditable="true"]';
    // A folded block (ov-fold-first.js, docs/fold.md) is read as it opens, not before: its insides are not styled, and a
    // read there measures nothing. A pass over the page steps over a folded block's insides (they follow it in order).
    const asleep = (el) => !!root.OVFold && document.documentElement.hasAttribute('data-ov-folding') && !root.OVFold.isOpen(el);
    // A closed <details> is the same (12-30): the browser skips its insides (content-visibility: hidden on ::details-content)
    // until a read there makes it style them all. Coupons' home, its closed list of the 61 sites, 390 px, 4x CPU: blocked
    // 394 ms (control 351) → 189. Read as it opens; one a page draws while closed (content-visibility: visible) is read now.
    // What it hides is each child but its first <summary>: that one is drawn while closed, and a box in it is read now.
    const shut = (el) => el.tagName === 'DETAILS' && !el.open && getComputedStyle(el, '::details-content').contentVisibility !== 'visible';
    const hidden = (el) => { const d = el.parentElement; if (!d || d.tagName !== 'DETAILS' || d.open) return false; let s = el.tagName === 'SUMMARY' && el.previousElementSibling; while (s && s.tagName !== 'SUMMARY') s = s.previousElementSibling; return !(el.tagName === 'SUMMARY' && !s) && shut(d); };
    const waits = (b) => (b.hasAttribute('data-ov-fold') && asleep(b)) || hidden(b);
    const foldedAt = (all, i) => { const b = all[i]; if (!waits(b)) return i; while (i + 1 < all.length && b.contains(all[i + 1])) i++; return i + 1; };
    // The outermost block at or above el that still waits, or null. A scan that starts inside the page (a <details> opened
    // under one still closed) or resumes after an idle gap never saw those ancestors (12-30). Read from the top down: a
    // style is read only on a <details> no closed one hides.
    const buried = (el) => { const up = []; for (let a = el; a && a !== document.body; a = a.parentElement) up.push(a); for (let k = up.length - 1; k >= 0; k--) if (waits(up[k])) return up[k]; return null; };
    function ringAlpha(c) {
        if (!c || c === 'transparent') return 0;
        const m = String(c).match(/rgba?\(([^)]+)\)/);
        if (!m) return 1;
        const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
        return p.length >= 4 ? p[3] : 1;
    }
    function ringEdged(cs) {
        return ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(cs['border' + s + 'Width']) > 0 && cs['border' + s + 'Style'] !== 'none' && cs['border' + s + 'Style'] !== 'hidden' && ringAlpha(cs['border' + s + 'Color']) > 0.06);
    }
    function ringShadow(cs) {
        const s = cs.boxShadow;
        if (!s || s === 'none') return false;
        return s.split(/,(?![^(]*\))/).some((part) => {
            if (/inset/.test(part)) return false;
            if (ringAlpha((part.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/i) || [''])[0]) <= 0.06) return false;
            const n = part.replace(/rgba?\([^)]+\)|#[0-9a-f]{3,8}/gi, '').trim().split(/\s+/).map(parseFloat).filter((x) => !isNaN(x));
            return (n[3] || 0) > 0 && Math.abs(n[0] || 0) < 1 && Math.abs(n[1] || 0) < 1 && (n[2] || 0) <= (n[3] || 0) * 2 + 1;
        });
    }
    /** The box that hugs a field (each side within 10 px, or a row it fills at least half of) and draws a ring. */
    function ringBox(el, f) {
        const lim = [10, 10, 10, /^inline/.test(getComputedStyle(el).display) ? 16 : 10];   // a field on a text line sits on its baseline
        let a = el.parentElement;
        for (let i = 0; a && i < 4 && a !== document.body; i++, a = a.parentElement) {
            const b = a.getBoundingClientRect();
            const g = [f.left - b.left, f.top - b.top, b.right - f.right, b.bottom - f.bottom];
            if (g.some((x) => x < -1)) return null;
            if (g.some((x, k) => x > lim[k]) && !(g[1] <= 10 && g[3] <= lim[3] && b.height <= f.height + 26 && f.width >= b.width * 0.5)) return null;
            const cs = getComputedStyle(a);
            if (ringEdged(cs) || ringShadow(cs)) return a;
        }
        return null;
    }
    // What a field's ring is, from reads only; ringMark writes it. markRings reads every field before it marks any
    // (4.322.0): marking one field invalidated the page's style and the next field's read forced it again, once a field.
    // 4.343.0: the navbar's watchers read what changed, not the whole page. Each re-read the document a moment after any
    // change anywhere, and a page that changes all the time (the Live home's counters and rotating words) paid for every
    // one: idle on that home at 4x CPU, 30 s cost 54 long tasks and 946 ms of blocking, most of it these scans (11-28).
    // A batch's added elements (and, for a watcher of attributes, the elements whose attributes changed) are read; a
    // change of text alone reads nothing.
    function changedRoots(records, withTargets) {
        const out = new Set();
        for (const r of records) {
            if (r.type === 'childList') { for (const n of r.addedNodes) if (n.nodeType === 1) out.add(n); }
            else if (withTargets && r.target && r.target.nodeType === 1) out.add(r.target);
        }
        return out;
    }
    const addedAny = (roots, sel) => { for (const n of roots) { if (!n.isConnected) continue; if ((n.matches && n.matches(sel)) || (n.querySelector && n.querySelector(sel))) return true; } return false; };
    // 4.351.0: a field that is not drawn yet (a closed dialog's, a folded box's) is handed to an IntersectionObserver and
    // marked when it shows, once. It used to be measured again on every scan, and the scans follow every change of class
    // anywhere: a live channel's load on a phone at 4x CPU spent ~300-540 ms in these reads (11-29). The observer's
    // margin is wide: the question is "is it drawn", not "is it on screen" (a field shown below the fold crosses no edge,
    // and stayed unmarked until it was scrolled to).
    const ringWaiting = typeof WeakSet === 'function' ? new WeakSet() : null;
    let ringSeen = null;
    function ringLater(el) {
        if (!ringWaiting || typeof IntersectionObserver !== 'function') return;
        ringWaiting.add(el);
        ringSeen = ringSeen || new IntersectionObserver((es) => {
            // 4.352.0: every field read before any is marked (a mark changes the page's style, and the next field's read
            // forced it again, once a field). Here the page has just been laid out, so the reads cost nothing more.
            const plans = [];
            for (const e of es) {
                const r = e.boundingClientRect;
                if (r.width < 8 || r.height < 8) continue;
                ringSeen.unobserve(e.target);
                ringWaiting.delete(e.target);
                if (e.target.isConnected && !e.target.hasAttribute('data-ov-field')) { const p = ringPlan(e.target); if (p) plans.push(p); }
            }
            for (const p of plans) ringMark(p);
        }, { rootMargin: '10000px' });
        ringSeen.observe(el);
    }
    function ringPlan(el) {
        if (el.hasAttribute('data-ov-field') || (el.closest && el.closest('[data-ov-native]'))) return null;
        if (ringWaiting && ringWaiting.has(el)) return null;   // waiting to be drawn: the observer marks it
        const f = el.getBoundingClientRect();
        if (f.width < 8 || f.height < 8) { ringLater(el); return null; }   // not drawn yet: marked when it is
        const box = ringBox(el, f);
        return { el, box, field: box ? (ringEdged(getComputedStyle(el)) ? 'inner' : 'bare') : 'own' };
    }
    function ringMark(p) {
        p.el.setAttribute('data-ov-field', p.field);
        if (p.box) p.box.setAttribute('data-ov-fieldbox', '');
    }
    function markRing(el) { const p = ringPlan(el); if (p) ringMark(p); }
    // later (4.352.0): the fields a change added are handed to the observer (ringLater), which reads them after the next
    // layout. Read in the watcher's timer, they forced a layout of a page still being built: a phone's channel load at 4x
    // CPU had a 362 ms task of it, 210 ms in ringPlan (11-29). The first scan (in a frame) still reads at once.
    function markRings(roots, later = false) {
        const plans = [];
        const seen = new Set();
        const observed = later && ringWaiting && typeof IntersectionObserver === 'function';
        const take = (el) => {
            if (plans.length >= 300 || seen.has(el) || el.hasAttribute('data-ov-field') || asleep(el)) return;
            seen.add(el);
            if (observed) { if (!ringWaiting.has(el) && !(el.closest && el.closest('[data-ov-native]'))) ringLater(el); return; }
            const p = ringPlan(el); if (p) plans.push(p);
        };
        for (const root of (roots ? roots : [document])) {
            if (root.nodeType === 1 && root.matches && root.matches(RING_FIELD)) take(root);
            const all = root.querySelectorAll ? root.querySelectorAll(RING_FIELD) : [];
            for (let i = 0; i < all.length && plans.length < 300; i++) take(all[i]);
        }
        for (const p of plans) ringMark(p);
    }
    let ringWatch = null;
    function watchRings() {
        if (ringWatch || typeof getComputedStyle !== 'function' || !document.documentElement || !document.querySelectorAll || document.documentElement.getAttribute('data-ov-forms') === 'off' || typeof MutationObserver !== 'function' || !document.body || !document.head) return;
        // The first scan measures every field: in the next frame, when the page is laid out for it anyway (4.347.0; read
        // during the navbar's first render it forced a layout the frame did again). The marks land before that frame's paint.
        const first = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb) => setTimeout(cb, 16);
        first(() => markRings());
        let soon = 0;
        let changed = new Set();
        ringWatch = new MutationObserver((records) => {
            // What left the page is let go at once: a swapped page's nodes are never kept for the next read.
            for (const n of changed) if (!n.isConnected) changed.delete(n);
            for (const n of changedRoots(records, true)) changed.add(n);
            if (soon || !changed.size) return;
            soon = setTimeout(() => {
                soon = 0;
                const roots = [...changed].filter((n) => n.isConnected); changed = new Set();
                const whole = roots.length > 200 || roots.some((n) => n === document.body || n === document.documentElement);
                if (whole || roots.length) markRings(whole ? null : roots, true);
            }, 300);
        });
        ringWatch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'class'] });
        document.addEventListener('focusin', (e) => { const t = e.target; if (t && t.matches && t.matches(RING_FIELD)) markRing(t); }, true);
        document.addEventListener('ov-fold-open', (e) => markRings([e.target], true));
    }
    // 4.277.0 (§AD.13 (1)): a site's own search shows what is trending (ov-trending.js), loaded once a page has one. A site
    // turns it off with <html data-ov-trending="off">; a box with data-ov-trending="off". 4.283.0: only a site's own search
    // (a GET form that goes somewhere, or role="search") or a box that asks: a filter of the person's own things never.
    let trendWatch = null;
    const TREND_ASK = 'input[data-ov-trending]:not([data-ov-trending="off"]):not([data-ov-trending="own"])';
    const TREND_FORM = 'form[action]:not([method="post" i]) input[type="search"], form[action]:not([method="post" i]) input[name="q"], form[action]:not([method="post" i]) textarea[name="q"], [role="search"] input[type="search"], [role="search"] input[name="q"]';
    const hasTrendBox = () => !!document.querySelector(TREND_ASK) || [...document.querySelectorAll(TREND_FORM)].some((i) => {
        if (i.getAttribute('data-ov-trending') === 'off' || i.type === 'hidden' || i.closest('[data-ov-trending="off"]')) return false;
        if (i.closest('[role="search"]')) return true;
        const a = ((i.form && i.form.getAttribute('action')) || '').trim();
        return !!a && !/^(#|javascript:)/i.test(a);
    });
    function loadTrending() {
        if (root.OVTrending || document.getElementById('ov-trending-loader')) return true;
        if (document.documentElement.getAttribute('data-ov-trending') === 'off' || !hasTrendBox()) return false;
        try { const sc = document.createElement('script'); sc.id = 'ov-trending-loader'; sc.src = siblingV('ov-trending.js'); sc.async = true; document.head.appendChild(sc); } catch { /* */ }
        return true;
    }
    function watchTrending() {
        if (trendWatch || !document.querySelector || typeof MutationObserver !== 'function' || !document.body || !document.head) return;
        trendWatch = true;
        const go = () => {
            if (loadTrending()) return;
            let soon = 0;
            trendWatch = new MutationObserver((records) => {
                if (soon || !addedAny(changedRoots(records), `${TREND_ASK}, ${TREND_FORM}`)) return;
                soon = setTimeout(() => { soon = 0; if (loadTrending() && trendWatch && trendWatch.disconnect) { trendWatch.disconnect(); trendWatch = true; } }, 400);
            });
            trendWatch.observe(document.body, { childList: true, subtree: true });
        };
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(go, { timeout: 2500 });
        else { const t = setTimeout(go, 1500); if (t && typeof t.unref === 'function') t.unref(); }
    }
    // 4.288.0 (plan §AD.15, "an agent button on every site"): <button data-ov-agent="…"> and OVAgent.spawn({ task, … })
    // start an agent in the menu's Vibe with the page's context (ov-agent.js). The file loads once a page has such a
    // button, or the first time a script calls OVAgent.spawn (this stub hands the call on).
    let agentLoading = null; let agentWatch = null;
    function agentLib() {
        if (root.OVAgent && !root.OVAgent._stub) return Promise.resolve(root.OVAgent);
        if (!agentLoading) {
            agentLoading = new Promise((ok, no) => {
                try {
                    const sc = document.createElement('script'); sc.id = 'ov-agent-loader'; sc.src = siblingV('ov-agent.js'); sc.async = true;
                    sc.onload = () => (root.OVAgent && !root.OVAgent._stub ? ok(root.OVAgent) : no(new Error('the agent button did not load')));
                    sc.onerror = () => { agentLoading = null; no(new Error('the agent button did not load')); };
                    document.head.appendChild(sc);
                } catch (e) { agentLoading = null; no(e); }
            });
        }
        return agentLoading;
    }
    function watchAgents() {
        if (typeof document === 'undefined' || !document.head) return;
        if (!root.OVAgent) root.OVAgent = { _stub: true, spawn: (o) => agentLib().then((A) => A.spawn(o)), context: () => '' };
        if (agentWatch || !document.querySelector || typeof MutationObserver !== 'function' || !document.body) return;
        const need = () => !!document.querySelector('[data-ov-agent]');
        if (need()) { agentLib().catch(() => {}); agentWatch = true; return; }
        let soon = 0;
        agentWatch = new MutationObserver((records) => {
            if (soon || !addedAny(changedRoots(records), '[data-ov-agent]')) return;
            soon = setTimeout(() => { soon = 0; if (need() && agentWatch && agentWatch.disconnect) { agentWatch.disconnect(); agentWatch = true; agentLib().catch(() => {}); } }, 300);
        });
        agentWatch.observe(document.body, { childList: true, subtree: true });
    }
    function watchForms() {
        if (formWatch || !document.querySelector || typeof MutationObserver !== 'function' || !document.body) return;
        const go = () => {
            if (loadForms()) return;
            let soon = 0;
            formWatch = new MutationObserver((records) => {
                if (soon || !addedAny(changedRoots(records), `${FORM_CONTROLS},input,textarea,button`)) return;
                soon = setTimeout(() => { soon = 0; if (loadForms() && formWatch) { formWatch.disconnect(); formWatch = true; } }, 250);
            });
            formWatch.observe(document.body, { childList: true, subtree: true });
        };
        formWatch = true;
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(() => { formWatch = null; go(); }, { timeout: 2000 });
        else { const t = setTimeout(() => { formWatch = null; go(); }, 1200); if (t && typeof t.unref === 'function') t.unref(); }
    }
    // A scrolling box with nothing focusable gets tabindex="0" so a keyboard can scroll it (WCAG 2.1.1); a page's own wins.
    const SCROLL_FOCUSABLE = 'a[href],button,input,select,textarea,summary,iframe,[tabindex],[contenteditable="true"]';
    /** Is this a scrolling box a keyboard cannot reach yet? Reads only. */
    function needsScrollFocus(el) {
        // Cheap first: only a box whose content is bigger than it is, and that has no tabindex of its own.
        if (el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1) return false;
        if (el.hasAttribute('tabindex') || el.closest('#openvibe-navbar, .openvibe-navbar, .ovf, footer')) return false;
        const cs = getComputedStyle(el);
        const sx = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1;
        const sy = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1;
        if (!sx && !sy) return false;
        return !el.querySelector(SCROLL_FOCUSABLE);
    }
    const markScrollFocus = (found) => { for (const el of found) { el.setAttribute('tabindex', '0'); el.setAttribute('data-ov-scroll-focus', ''); } };
    function focusScrollers() {
        if (!document.body || !document.body.getElementsByTagName) return 0;
        // Every box is read before any is given a tabindex (4.322.0): a write between reads forced the page's style again.
        const found = [];
        const all = document.body.getElementsByTagName('*');
        for (let i = 0; i < all.length; i++) { const j = foldedAt(all, i); if (j !== i) { i = j - 1; continue; } if (needsScrollFocus(all[i])) found.push(all[i]); }
        markScrollFocus(found);
        return found.length;
    }
    /**
     * The same pass in slices, while the browser is idle (4.322.0): on a page of thousands of boxes the whole pass was
     * one long task on a phone (Network's home, 266 ms at 4x CPU). It reads while the idle time lasts, hands the page
     * back between slices, and marks what it found at the end.
     */
    function focusScrollersIdle(idle, within) {
        if (!document.body || !document.body.getElementsByTagName) return;
        const all = within ? [within, ...within.getElementsByTagName('*')] : Array.prototype.slice.call(document.body.getElementsByTagName('*'));
        const found = [];
        let i = 0;
        const step = (deadline) => {
            const until = Date.now() + 8;
            const more = () => (deadline && typeof deadline.timeRemaining === 'function' ? deadline.timeRemaining() > 1 : Date.now() < until);
            try {
                // Before the first slice and after each gap: what waits above here is read as it opens, not now.
                const b = i < all.length && buried(all[i]);
                if (b) while (i < all.length && b.contains(all[i])) i++;
                for (; i < all.length && more(); i++) {
                    const j = foldedAt(all, i);
                    if (j !== i) { i = j - 1; continue; }
                    if (all[i].isConnected && needsScrollFocus(all[i])) found.push(all[i]);
                }
            } catch { i = all.length; }
            if (i < all.length) { idle(step, 1000); return; }
            markScrollFocus(found.filter((el) => el.isConnected && !el.hasAttribute('tabindex') && !buried(el)));
        };
        idle(step, 1000);
    }
    let scrollWatch = false;
    function watchScrollers() {
        if (scrollWatch || typeof window === 'undefined' || !document.body) return;
        scrollWatch = true;
        const idle = (fn, t) => (typeof root.requestIdleCallback === 'function' ? root.requestIdleCallback(fn, { timeout: t }) : setTimeout(fn, Math.min(t, 1500)));
        const run = () => { try { if (typeof getComputedStyle === 'function') focusScrollersIdle(idle); } catch { /* never a page's problem */ } };
        idle(run, 3000);
        setTimeout(() => idle(run, 2000), 4000);
        let soon = 0;
        if (typeof window.addEventListener === 'function') window.addEventListener('resize', () => { clearTimeout(soon); soon = setTimeout(run, 400); }, { passive: true });
        document.addEventListener('ov-fold-open', (e) => idle(() => { try { focusScrollersIdle(idle, e.target); } catch { /* */ } }, 1000));
        // toggle does not bubble: caught on its way down. A <details> opened by a tap, a key, an #anchor or find in page.
        document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.tagName === 'DETAILS' && d.open) idle(() => { try { if (d.open) focusScrollersIdle(idle, d); } catch { /* */ } }, 1000); }, true);
    }
    function sibling(name) {
        const m = /^(https?:\/\/[^?#]*\/)navbar\.js(?:[?#]|$)/.exec(_selfSrc);
        return `${m ? m[1] : ovNetworkAsset('https://openvibe.network/shared/')}${name}`;
    }
    /** nav-icons.js next to this navbar.js (same origin, same release), else the network's copy. */
    function iconsUrl() {
        if (_config.iconsUrl) return _config.iconsUrl;
        return `${sibling('nav-icons.js')}?v=${NAV_ICONS_REV}`;
    }
    /** Start fetching nav-icons.js the moment the bar starts (before first paint), so its icons are ready sooner. */
    function preloadIcons() {
        try {
            if (CRAWLER || _iconState || root.OpenVibeNavIcons || document.getElementById('ov-nav-icons-preload')) return;
            if (typeof document.querySelector === 'function' && document.querySelector('script[src*="/nav-icons.js"]')) return;
            const l = document.createElement('link'); l.id = 'ov-nav-icons-preload'; l.rel = 'preload'; l.as = 'script'; l.href = iconsUrl();
            document.head.appendChild(l);
        } catch { /* the loader still fetches it when an icon needs it */ }
    }
    function iconSlots() {
        const out = new Set();
        [_navEl, typeof document !== 'undefined' ? document : null].forEach((r) => {
            try { if (r && r.querySelectorAll) r.querySelectorAll('svg[data-ovnav-ic]').forEach(el => out.add(el)); } catch { /* */ }
        });
        return out;
    }
    function fillIcons() {
        iconSlots().forEach((el) => {
            const g = NAV_ICONS[el.getAttribute('data-ovnav-ic')]; if (!g) return;
            el.removeAttribute('data-ovnav-ic'); el.removeAttribute('data-ovnav-cls');
            el.innerHTML = g[1] + (g[2] ? `<g class="ovg-s">${g[2]}</g>` : ''); if (g[2]) el.classList.add('has-s');
        });
    }
    function iconsUnavailable() {
        _iconState = 3;
        iconSlots().forEach((el) => { try { el.outerHTML = `<i class="fa-solid ${escapeAttr(el.getAttribute('data-ovnav-cls'))}"></i>`; } catch { /* */ } });
    }
    function loadIcons() {
        if (_iconState) return; _iconState = 1;
        if (adoptIcons()) return fillIcons();
        try {
            const sc = document.createElement('script'); sc.id = 'ov-nav-icons-loader'; sc.src = iconsUrl(); sc.async = true;
            try { sc.fetchPriority = 'low'; } catch { /* */ }
            sc.onload = () => { if (adoptIcons()) fillIcons(); else iconsUnavailable(); };
            sc.onerror = iconsUnavailable;
            document.head.appendChild(sc);
        } catch { iconsUnavailable(); }
    }
    // One hand in the bar (4.71.0; the owner, 2026-11-01: "both solid and border-line icons… weird"): every glyph the
    // OpenVibe set has is drawn from it (openvibe-shared/glyphs, the line drawing and, where there is one, the solid one);
    // an entry [0, line, solid] in NAV_ICONS. The bar is line; it goes solid where the person prefers solid icons
    // (display setting `icons`, <html data-ov-icons>), and the app bar's tab you are on wears the solid one.
    const ovSvg = (g, extra = '') => `<svg class="ovnav-ic ovnav-ovg${g && g[2] ? ' has-s' : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"${extra}>${g ? g[1] + (g[2] ? `<g class="ovg-s">${g[2]}</g>` : '') : ''}</svg>`;
    function navIcon(cls) {
        if (!cls) return '';
        const key = String(cls).split(/\s+/).find(c => NAV_ICONS[c] || (_iconState !== 3 && lazyWidth(c) >= 0));
        // Not one of the bar's own: an OpenVibe glyph by name (<i data-ov-icon>, drawn by ov-glyphs.js), or, while a
        // site still passes a Font Awesome name the bar's set lacks, that name for ov-glyphs.js to map (4.231.0).
        if (!key) {
            const name = String(cls).trim(), gkey = /^[a-z][a-z0-9-]*$/.test(name) && !name.startsWith('fa-') ? name : `fa:${name}`;
            const cached = cachedGlyph(gkey);
            if (cached) return ovSvg([0, cached[0], cached[1] || '']);
            _barGlyphKeys.add(gkey);
            if (!gkey.startsWith('fa:')) return `<i class="ovnav-ic" data-ov-icon="${escapeAttr(name)}" aria-hidden="true"></i>`;
            return `<i class="fa-solid ${escapeAttr(cls)}"></i>`;
        }
        const g = NAV_ICONS[key] || (adoptIcons() ? NAV_ICONS[key] : null);
        if (g) return ovSvg(g);
        loadIcons();
        return ovSvg(null, ` data-ovnav-ic="${key}" data-ovnav-cls="${escapeAttr(cls)}"`);
    }
    function upgradeIconsWhenFontsReady() { /* icons no longer depend on webfonts */ }

    // Release watch (ADR-016): a few seconds after the page settles, load release-watch.js from the
    // same place as this navbar, so every site that serves /release.json keeps open tabs current with
    // no page changes. Opt out with init({ releaseWatch: false }); an object is its OVReleaseConfig
    // ({ metricsUrl, url, inPlace }).
    function loadScrollbars() {
        try {
            // One loader (review #918 (1)): kit-web.js and a page's own ov-scroll script tag load it too —
            // any pending ov-scroll script (by loader id or by src) means the single load is spoken for.
            // Opt-out-only pages never fetch it (review #918 (3)).
            const pending = () => root.OpenVibeScroll || document.getElementById('ov-scroll-loader') || document.querySelector('script[src*="ov-scroll.js"]');
            const wanted = () => document.querySelector('[data-ov-scroll]:not([data-ov-scroll="off"])');
            if (pending()) return;
            const go = () => {
                if (pending()) return;
                const sc = document.createElement('script'); sc.id = 'ov-scroll-loader'; sc.src = siblingV('ov-scroll.js'); sc.async = true;
                document.head.appendChild(sc);
            };
            if (wanted()) return go();
            // Not yet: an SPA draws its routes later. Watch for the first one, then stop watching.
            if (typeof MutationObserver !== 'function') return;
            // Only what was added is looked at (2026-12-26): asking the whole page after every change anywhere in it was the
            // largest single cost of opening the menu.
            const SCROLLER = '[data-ov-scroll]:not([data-ov-scroll="off"])';
            const has = (n) => n.nodeType === 1 && (n.matches(SCROLLER) || (n.firstElementChild && n.querySelector(SCROLLER)));
            const mo = new MutationObserver((records) => { if (records.some((r) => Array.prototype.some.call(r.addedNodes, has))) { mo.disconnect(); go(); } });
            mo.observe(document.documentElement, { childList: true, subtree: true });
        } catch { /* the native scrollbars stay */ }
    }
    // TV mode (plan 178): a site that says init({ tv: true }) lets a browser opt in with ?tv=1 (remembered there; ?tv=0
    // ends it). Only then ov-tv.js loads: arrow-key focus for a remote and text read from across a room. Off by default.
    function loadTv() {
        try {
            if (root.OVTv || document.getElementById('ov-tv-loader')) return;
            const q = new URLSearchParams((root.location && root.location.search) || '').get('tv');
            let on = q === '1';
            try { if (q === '0') localStorage.removeItem('ov_tv'); else if (!on) on = localStorage.getItem('ov_tv') === '1'; } catch { /* storage off */ }
            if (!on) return;
            const sc = document.createElement('script'); sc.id = 'ov-tv-loader'; sc.src = siblingV('ov-tv.js'); sc.async = true;
            document.head.appendChild(sc);
        } catch { /* the page stays as it is */ }
    }
    function loadReleaseWatch() {
        try {
            const rw = _config.releaseWatch;
            if (rw === false || root.OVRelease || document.querySelector('script[src*="release-watch.js"]')) return;
            if (rw && typeof rw === 'object' && !root.OVReleaseConfig) root.OVReleaseConfig = rw;
            const sc = document.createElement('script'); sc.src = siblingV('release-watch.js'); sc.async = true;
            try { sc.fetchPriority = 'low'; } catch { /* */ }
            document.head.appendChild(sc);
        } catch { /* optional */ }
    }

    // ─── Brand from hostname ───────────────────────────────────
    // Every property is <sub?>.openvibe.<tld> (plus openre.stream and open.<tld>). The navbar spells the
    // whole name — Pastes.OpenVibe.Tools, not "Paste.OpenVibe" — because the subdomain and
    // the TLD are what tell a visitor where they are in the network.
    const TLD_LABELS = {
        live: 'Live', tools: 'Tools', network: 'Network', media: 'Media', games: 'Games',
        community: 'Community', chat: 'Chat', codes: 'Codes', blog: 'Blog', wiki: 'Wiki',
        news: 'News', reviews: 'Reviews', tips: 'Tips', vip: 'VIP', trade: 'Trade', host: 'Host',
        deals: 'Deals', coupons: 'Coupons', space: 'Space', services: 'Services', events: 'Events', bot: 'Bot',
    };
    const SUB_LABELS = {
        json: 'JSON', yaml: 'YAML', xml: 'XML', csv: 'CSV', sql: 'SQL', html: 'HTML', jwt: 'JWT',
        uuid: 'UUID', guid: 'GUID', url: 'URL', b64: 'B64', sha256: 'SHA256', og: 'OG', md: 'MD',
        yt: 'YT', ip: 'IP', myip: 'MyIP', ipv4: 'IPv4', ipv6: 'IPv6', geoip: 'GeoIP', asn: 'ASN',
        rdns: 'rDNS', dns: 'DNS', mx: 'MX', txt: 'TXT', ns: 'NS', spf: 'SPF', dkim: 'DKIM',
        dmarc: 'DMARC', mtr: 'MTR', ssl: 'SSL', tls: 'TLS', ptr: 'PTR', smtp: 'SMTP', http: 'HTTP',
        httpstatus: 'HTTPStatus', rdap: 'RDAP', isp: 'ISP', pdf: 'PDF', mergepdf: 'MergePDF',
        splitpdf: 'SplitPDF', compresspdf: 'CompressPDF', rotatepdf: 'RotatePDF',
        reorderpdf: 'ReorderPDF', watermarkpdf: 'WatermarkPDF', protectpdf: 'ProtectPDF',
        unlockpdf: 'UnlockPDF', image2pdf: 'Image2PDF', jpg2pdf: 'JPG2PDF', png2pdf: 'PNG2PDF',
        pdf2jpg: 'PDF2JPG', pdf2png: 'PDF2PNG', png: 'PNG', jpg: 'JPG', jpeg: 'JPEG', webp: 'WebP',
        avif: 'AVIF', heic: 'HEIC', heif: 'HEIF', svg: 'SVG', gif: 'GIF', ico: 'ICO', tiff: 'TIFF',
        bmp: 'BMP', mp3: 'MP3', wav: 'WAV', flac: 'FLAC', ogg: 'OGG', m4a: 'M4A', aac: 'AAC',
        opus: 'Opus', wma: 'WMA', aiff: 'AIFF', ac3: 'AC3', eq: 'EQ', equalizer: 'EQ', mxn: 'MXN',
        ascii: 'ASCII', smallcaps: 'SmallCaps', titlecase: 'TitleCase', textlogo: 'TextLogo',
        textart: 'TextArt', channelart: 'ChannelArt', lowerthird: 'LowerThird', copypaste: 'CopyPaste',
        dnspropagation: 'DNSPropagation', opengraph: 'OpenGraph', whip: 'WHIP', ingest: 'Ingest',
        play: 'Play', my: 'My', auth: 'Auth', api: 'API', admin: 'Admin', docs: 'Docs', dev: 'Dev',
        net: 'Net', img: 'Img', pastes: 'Pastes', paste: 'Pastes', maps: 'Maps', food: 'Food',
        text: 'Text', logo: 'Logo', audio: 'Audio', ai: 'AI', cdn: 'CDN', status: 'Status',
    };
    const SERVICE_TLD = { live: 'live', tools: 'tools', games: 'games', media: 'media', network: 'network', community: 'community', space: 'space' };
    const SERVICE_SUB = { net: 'net', dev: 'dev', paste: 'pastes', maps: 'maps', food: 'food', img: 'img', yt: 'yt', audio: 'audio', text: 'text', logo: 'logo', docs: 'docs' };

    function titleCase(w) { return w ? w.charAt(0).toUpperCase() + w.slice(1) : ''; }
    // Descriptive hosts ('youtube-downloader') are for search engines; the brand shows the name people use.
    const LONG_SUBS = { 'youtube-downloader': 'YT', youtubedownloader: 'YT', 'youtube-download': 'YT', youtube: 'YT', ytdl: 'YT' };
    function subLabel(sub) { return SUB_LABELS[sub] || SUB_LABELS[LONG_SUBS[sub] && LONG_SUBS[sub].toLowerCase()] || LONG_SUBS[sub] || titleCase(String(sub).replace(/-/g, ' ')).replace(/ /g, ''); }

    /**
     * { sub, core, tld, name, short, icon, variant } for the current page.
     *   sub   'Pastes' | null           tld  'Tools'        core 'OpenVibe'
     *   name  'Pastes.OpenVibe.Tools'   short 'Pastes' (what compact mode keeps)
     *   variant  the ov-mark flavour: the TLD id ('live', 'tools', …) — every site gets its own twist
     */
    function resolveBrand() {
        const b = Object.assign({}, _config.brand || {});
        const host = currentHost().toLowerCase();
        // 4.453.0 (the owner, 12-16: "capitalize/format it like this: OpenRe.Stream"): openre.stream is OpenRe.Stream, with
        // its dot like every other site (it was one word, OpenRestream).
        let sub = null, tld = null, core = 'OpenVibe', joined = false;
        let m = host.match(/^(?:(.+)\.)?openvibe\.([a-z]+)$/);
        if (m) { sub = m[1] && m[1] !== 'www' ? m[1] : null; tld = m[2]; }
        else if ((m = host.match(/^(?:(.+)\.)?openre\.stream$/))) { sub = m[1] && m[1] !== 'www' ? m[1] : null; core = 'OpenRe'; tld = 'stream'; }
        // A site on its own open.<tld> domain (open.shoes) is named for it: Open.Shoes, not OpenVibe.Shoes.
        else if ((m = host.match(/^(?:(.+)\.)?open\.([a-z]+)$/))) { sub = m[1] && m[1] !== 'www' ? m[1] : null; core = 'Open'; tld = m[2]; }
        // Off-network hosts (localhost, previews): fall back to the service id. 4.348.0: any one-word service is its own
        // openvibe.<service> (blog, wiki, chat, design …), not Network: a local preview of the blog read "OpenVibe.Network".
        if (!tld) {
            const svc = String(_config.service || '');
            tld = SERVICE_TLD[svc] || (SERVICE_SUB[svc] ? 'tools' : (/^[a-z]{2,20}$/.test(svc) ? svc : 'network'));
            sub = SERVICE_SUB[svc] || null;
        }
        // Legacy brandName ("Paste.OpenVibe", "OpenVibe.Live") still steers the segments.
        if (_config.brandName && !b.sub && !b.tld) {
            const parts = String(_config.brandName).split('.');
            if (parts.length >= 2 && /^openvibe$/i.test(parts[0])) tld = parts[1].toLowerCase();
            else if (parts.length >= 2 && /^openvibe$/i.test(parts[1])) sub = parts[0].toLowerCase();
            else if (parts.length === 1) sub = parts[0].toLowerCase();
        }
        if (b.sub !== undefined) sub = b.sub ? String(b.sub).toLowerCase() : null;
        if (b.tld) tld = String(b.tld).toLowerCase();
        if (b.core && !joined) core = String(b.core);
        const subText = b.subLabel || (sub ? subLabel(sub) : null);
        const tldText = b.tldLabel || (joined ? tld : TLD_LABELS[tld] || titleCase(tld));
        const site = joined ? `${core}${tldText}` : `${core}.${tldText}`;
        const name = b.name || [subText, site].filter(Boolean).join('.');
        const icon = b.icon || _config.brandIcon || null;
        const variant = b.variant || (joined ? 'stream' : tld);
        // The site's own front door: openre.stream, open.shoes, openvibe.<tld>.
        const apex = b.apex || (joined ? 'https://openre.stream/' : `https://${core.toLowerCase()}.${tld}/`);
        return { sub, subText, core, tld, tldText, joined, site, name, short: subText || site, icon, variant, tag: b.tag || null, href: b.href || '/', apex };
    }

    // ── Site chips (4.453.0) ─────────────────────────────────────
    // A link to another OpenVibe site, drawn as that site: its mark and its name, two-toned in the brand face, on a soft
    // pill (the owner, 12-16, on a plain "openre.stream" link: "make it stand out better and have a clear/clean visual").
    // OpenVibeNavbar.siteChip(url) gives the element; an <a data-ov-site href="https://openre.stream"> becomes one when the
    // navbar starts, and upgradeSiteLinks(root) does it for markup drawn later. Only the network's own https hosts.
    function siteOf(host) {
        host = String(host || '').toLowerCase();
        let m = host.match(/^(?:(.+)\.)?openvibe\.([a-z]+)$/), sub = null, core = 'OpenVibe', tld = null;
        if (m) { sub = m[1] && m[1] !== 'www' ? m[1] : null; tld = m[2]; }
        else if ((m = host.match(/^(?:(.+)\.)?openre\.stream$/))) { sub = m[1] && m[1] !== 'www' ? m[1] : null; core = 'OpenRe'; tld = 'stream'; }
        else if ((m = host.match(/^(?:(.+)\.)?open\.([a-z]+)$/))) { sub = m[1] && m[1] !== 'www' ? m[1] : null; core = 'Open'; tld = m[2]; }
        else return null;
        const subText = sub ? subLabel(sub) : null;
        const tldText = TLD_LABELS[tld] || titleCase(tld);
        return { subText, core, tldText, variant: tld, name: [subText, `${core}.${tldText}`].filter(Boolean).join('.') };
    }
    function siteChipInner(s) {
        const part = (cls, t) => `<span class="${cls}">${escapeAttr(t)}</span>`;
        const dot = '<span class="b-dot">.</span>';
        return `<span class="ov-mark" data-size="18" data-variant="${escapeAttr(s.variant)}" aria-hidden="true"></span><span class="ovsc-name">${s.subText ? part('b-sub', s.subText) + dot : ''}${part('b-core', s.core)}${dot}${part('b-tld', s.tldText)}</span>`;
    }
    function siteFromUrl(url) {
        try {
            const u = new URL(String(url || ''), typeof location !== 'undefined' ? location.href : 'https://openvibe.network/');
            return u.protocol === 'https:' ? { u, s: siteOf(u.hostname) } : null;
        } catch { return null; }
    }
    function siteChip(url, opts = {}) {
        const f = siteFromUrl(url);
        if (!f || !f.s || typeof document === 'undefined') return null;
        const a = document.createElement('a');
        a.className = 'ov-site-chip';
        a.href = f.u.href;
        a.rel = 'noopener';
        if (opts.target) a.target = String(opts.target);
        a.title = opts.title || f.s.name;
        a.innerHTML = siteChipInner(f.s);
        return a;
    }
    /**
     * 4.456.0 (the owner, on the feed: "instead of this tiny icon use the actual branding from the site it came from, short
     * or long name format depending on space"): the same brand as a span, for inside another link (a feed card): its mark,
     * the long name (OpenVibe.Live) and the short one (Live). A page's container query shows the short one where it is
     * narrow (.ovsc-short); by default the long one shows.
     */
    function siteShort(s) { return s.subText || (s.core === 'OpenRe' ? 'OpenRe' : s.tldText); }
    function siteBadge(url) {
        const f = siteFromUrl(url);
        if (!f || !f.s || typeof document === 'undefined') return null;
        const b = document.createElement('span');
        b.className = 'ov-site-chip is-badge';
        b.title = f.s.name;
        b.innerHTML = siteChipInner(f.s).replace('<span class="ovsc-name">', '<span class="ovsc-name ovsc-long">')
            + `<span class="ovsc-name ovsc-short">${escapeAttr(siteShort(f.s))}</span>`;
        return b;
    }
    function upgradeSiteLinks(scope) {
        const root = scope || (typeof document !== 'undefined' ? document : null);
        if (!root || !root.querySelectorAll) return 0;
        let n = 0;
        root.querySelectorAll('a[data-ov-site]:not(.ov-site-chip)').forEach((a) => {
            const f = siteFromUrl(a.getAttribute('href'));
            if (!f || !f.s) return;
            a.classList.add('ov-site-chip');
            if (!a.title) a.title = f.s.name;
            if (!a.rel) a.rel = 'noopener';
            a.innerHTML = siteChipInner(f.s);
            n++;
        });
        return n;
    }

    /** Where each brand segment goes: sub → this tool, OpenVibe → the network, TLD → the site's apex. */
    function brandLinks(brand) {
        const apex = brand.apex || (brand.joined ? 'https://openre.stream/' : `https://openvibe.${brand.tld}/`);
        if (!brand.subText) return { sub: brand.href, core: brand.href, tld: brand.href, apex };
        // A sub-site's core is the network for OpenVibe.*, and the site's own front door for the others (OpenRe.Stream).
        return { sub: brand.href, core: brand.core === 'OpenVibe' ? 'https://openvibe.network/' : apex, tld: apex, apex };
    }

    // ── The season (theme-loader.js Seasons) ────────────────────────────────────────
    // The OpenVibe mark wears it (ov-mark.js); the menus carry the switch (the account menu's "Seasonal themes" row and
    // the display box). → { s, on, off } during a season, else null.
    function seasonState() {
        const L = root.OpenVibeThemeLoader, s = L && L.seasons && L.seasons.now();
        return s ? { s, on: !!L.seasons.showing(), off: L.display.get().seasonal === 'off' } : null;
    }

    function brandHTML(brand) {
        const to = brandLinks(brand);
        const seg = (cls, text, href, title) => `<a href="${escapeAttr(href)}"${title ? ` title="${escapeAttr(title)}"` : ''} class="${cls}">${escapeAttr(text)}</a>`;
        const dot = '<span class="b-dot">.</span>';
        const join = brand.joined ? '' : dot;
        const text = brand.subText
            ? seg('b-sub', brand.subText, to.sub, brand.name) + dot + seg('b-core', brand.core, to.core, brand.core === 'OpenVibe' ? 'OpenVibe Network' : brand.site) + join + seg('b-tld', brand.tldText, to.tld, `All of ${brand.site}`)
            : seg('b-core', brand.core, to.core, brand.name) + join + seg('b-tld', brand.tldText, to.tld, brand.name);
        const mark = brand.icon
            ? `<i class="fa-solid ${escapeAttr(brand.icon)}"></i>`
            : `<span class="ov-mark" data-size="42" data-wide data-variant="${escapeAttr(brand.variant)}"></span>`;   // 42 since 4.188.0 (was 34: beside a short name it read as smaller than the word)
        const tag = brand.tag ? `<span class="b-tag">${escapeAttr(brand.tag)}</span>` : '';
        // 347: the mark and the name are one button (the site's pages, then every site).
        const one = (cls, t) => `<span class="${cls}">${escapeAttr(t)}</span>`;
        const words = brand.subText ? one('b-sub', brand.subText) + dot + one('b-core', brand.core) + join + one('b-tld', brand.tldText) : one('b-core', brand.core) + join + one('b-tld', brand.tldText);
        return `<div class="openvibe-navbar-brand${brand.subText ? ' has-sub' : ''}${brand.joined ? ' joined' : ''}${brand.core !== 'OpenVibe' ? ' own-core' : ''}">
                ${_config.switcher === false
        ? `<a class="flame" href="${escapeAttr(brand.href)}" aria-label="${escapeAttr(brand.name)} home">${mark}</a><span class="name">${text}${tag}</span>`
        : `<button type="button" class="ovnav-brand" id="openvibe-brand-btn" aria-haspopup="menu" aria-expanded="false" aria-label="${escapeAttr(brand.name)}: its pages and every OpenVibe site"><span class="flame">${mark}</span><span class="name">${words}${tag}</span></button>`}
                ${_config.search === false ? '' : orbHTML()}
            </div>`;
    }

    // The on-screen keyboard: html.ov-kb-open and --ov-kb (its height, against the tallest view seen without one).
    let _kbWatch = false;
    function watchKeyboard() {
        if (_kbWatch || typeof window === 'undefined' || !window.visualViewport || typeof document === 'undefined') return;
        _kbWatch = true;
        const vv = window.visualViewport; const html = document.documentElement;
        // --ov-kb starts as its own fallback (no stylesheet reads it before a keyboard opens): 0px is never written (12-29).
        let base = 0; let lastKb = '0px'; let turned = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.type : '';
        const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(a.type || ''))); };
        const paint = () => {
            const o = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.type : '';
            if (o !== turned) { turned = o; base = 0; }
            const t = typing();
            if (!t) base = Math.max(base, vv.height);
            const kb = Math.max(0, Math.round(Math.max(base, window.innerHeight) - vv.height - vv.offsetTop));
            const on = t && kb > 120;
            // Written only when it changes (4.322.0): a write on <html> invalidates the whole page's style.
            const v = `${on ? kb : 0}px`;
            if (html.classList.contains('ov-kb-open') === on && v === lastKb) return null;
            return () => {
                if (html.classList.contains('ov-kb-open') !== on) html.classList.toggle('ov-kb-open', on);
                if (v !== lastKb) { lastKb = v; html.style.setProperty('--ov-kb', v); }
            };
        };
        const later = () => OVFrame.measure('navbar-keyboard', paint);
        vv.addEventListener('resize', later); vv.addEventListener('scroll', later);
        document.addEventListener('focusin', later); document.addEventListener('focusout', () => setTimeout(later, 60));
        later();
    }

    // Panels grow out of their trigger: OpenVibeNavbar.pop(el, trigger) / .unpop(el, done).
    function popFrom(el, from) {
        try {
            const r = el.getBoundingClientRect(), f = from && from.getBoundingClientRect ? from.getBoundingClientRect() : null;
            el.style.setProperty('--ov-pop-x', `${Math.round(f ? f.left + f.width / 2 - r.left : r.width / 2)}px`);
            el.style.setProperty('--ov-pop-y', `${Math.round(f ? f.top + f.height / 2 - r.top : 0)}px`);
            el.classList.remove('ov-pop', 'ov-pop-out'); void el.offsetWidth; el.classList.add('ov-pop');
        } catch { /* */ }
    }
    function unpop(el, done) {
        let ended = false; const end = () => { if (ended) return; ended = true; el.classList.remove('ov-pop-out'); if (done) done(); };
        el.classList.remove('ov-pop'); el.classList.add('ov-pop-out');
        el.addEventListener('animationend', end, { once: true }); setTimeout(end, 220);
    }
    // A site's buttons: nav-slots.js draws them, loaded on first use; each render paints them again.
    function paintSlots() {
        if (!_navEl || typeof document === 'undefined') return;
        if (root.OpenVibeNavSlots) { root.OpenVibeNavSlots.paint(_navEl, _lead, _actions); return; }
        if (!_lead && !_actions.size) return;
        if (document.getElementById('ov-slots-loader')) return;
        try { const sc = document.createElement('script'); sc.id = 'ov-slots-loader'; sc.src = siblingV('nav-slots.js'); sc.async = true; sc.onload = () => paintSlots(); document.head.appendChild(sc); } catch { /* */ }
    }

    // The OpenVibe menu's button (2027-01-01, the owner: "turn up the creativity and customization"): a hand of app tiles.
    // Three places of the menu stand behind the front tile as they stand in it, each in its own colour with its own glyph:
    // the first three of the person's own arrangement whose colours differ (ov-home.js handOf, as the menu opens), so
    // everybody's button is theirs and moving a tile to the top changes it. The front tile wears the site's
    // accent and the V, which is the arrow down too. Under a finger the hand spreads; something new lifts the middle card;
    // open, the cards go into the menu and the front tile moves to the middle, its V crossed into the close mark, so the
    // button that opens the menu is, in the same place, the one that closes it (opens-it-closes-it). One drawing for the
    // bar, the menu's sheet and the Dock's (root.OpenVibeOrb); its styles are in navbar.css (.ovmb).
    const HAND_KEY = 'ov_menu_hand', HAND_SITE = /^[a-z0-9-]{1,24}$/;
    // A card is [site, solid, shapes]. What is kept on the device is drawn only when it is shapes and nothing else.
    const HAND_SHAPES = /^(?:<(?:path|circle|rect|ellipse)(?: (?:d|cx|cy|r|rx|ry|x|y|width|height|fill-rule|class)="[\w .,+-]*")+\/>)+$/;
    const HAND = [['live', 1, '<circle cx="12" cy="12" r="2.5"/><path class="ln" d="M8.5 8.55a4.9 4.9 0 0 0 0 6.9M15.5 8.55a4.9 4.9 0 0 1 0 6.9M6.2 6.25a8.2 8.2 0 0 0 0 11.5M17.8 6.25a8.2 8.2 0 0 1 0 11.5"/>'], ['chat', 1, '<path d="M2.7 4.3A1.8 1.8 0 0 1 4.5 2.6h15.2a1.8 1.8 0 0 1 1.8 1.8v10.9a1.8 1.8 0 0 1-1.8 1.8H8.3L2.7 21.4Z"/>'], ['community', 1, '<circle cx="9.1" cy="7.5" r="3.5"/><path d="M2.6 20c0-3.7 2.9-6.3 6.4-6.3s6.4 2.6 6.4 6.3Z"/><circle cx="16.5" cy="7" r="2.8"/><path d="M16.7 12.8c2.8 0.4 4.7 2.7 4.7 6.2V20h-4.3c0-2.8-1-5.1-2.7-6.5Z"/>']];
    const isHand = (v) => Array.isArray(v) && v.length === 3 && v.every((c) => Array.isArray(c) && HAND_SITE.test(c[0]) && (c[1] === 0 || c[1] === 1)
        && typeof c[2] === 'string' && c[2].length < 2400 && HAND_SHAPES.test(c[2]));
    function handNow() {
        try { const v = JSON.parse(localStorage.getItem(HAND_KEY) || 'null'); if (isHand(v)) return v; } catch { /* no storage, or a server */ }
        return HAND;
    }
    /** A place's hue, the same sum as its tile in the menu (ov-home.js hueOf). */
    const placeHue = (id) => { let x = 7; for (const c of String(id)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };
    const handCard = ([site, solid, shapes], i, id) => `<g class="ovmb-c ovmb-c${i}" style="--ovmb-h:${placeHue(site)}"><linearGradient id="${id}${i}" x2=".35" y2="1"><stop class="ovmb-s1"/><stop class="ovmb-s2" offset=".55"/><stop class="ovmb-s3" offset="1"/></linearGradient>`
        + `<rect class="ovmb-u" x="12.1" y=".9" width="13.8" height="18.6" rx="4.7"/><rect x="12.9" y="1.7" width="12.2" height="17" rx="3.9" fill="url(#${id}${i})"/><rect class="ovmb-e" x="13.3" y="2.1" width="11.4" height="16.2" rx="3.5" stroke="url(#${id}e)"/>`
        + `<g class="ovmb-i${solid ? '' : ' ovmb-o'}" transform="translate(14.8 3.8) scale(.35)">${shapes}</g></g>`;
    let _orbIds = 0;
    /** The button's drawing at a height of `size` (it is 38 wide for 32 high); open: its close mark. The bar's own two name their
     *  ids, so the same bar is the same markup and is never drawn twice (render's _navContentSig). */
    function orbSVG(size = 30, open = false, name = '') {
        const id = `ovh${name || (_orbIds = (_orbIds + 1) % 1e6)}-`, cards = handNow();
        return `<svg class="ovmb ovmb-hand${open ? ' is-x' : ''}" viewBox="0 0 38 32" width="${Math.round(size * 38 / 32)}" height="${size}" aria-hidden="true"><linearGradient id="${id}e" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".9"/><stop offset=".45" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".24"/></linearGradient>`
            + [0, 2, 1].map((i) => handCard(cards[i], i, id)).join('')
            + `<g class="ovmb-f"><linearGradient id="${id}f" x2=".3" y2="1"><stop class="ovmb-t1"/><stop class="ovmb-t2" offset=".36"/><stop class="ovmb-t3" offset="1"/></linearGradient><rect class="ovmb-u" x="10" y="13.6" width="18" height="17.4" rx="6.1"/><rect x="10.8" y="14.4" width="16.4" height="15.8" rx="5.3" fill="url(#${id}f)"/><rect class="ovmb-e" x="11.3" y="14.9" width="15.4" height="14.8" rx="4.8" stroke="url(#${id}e)"/>`
            + '<path class="ovmb-v ovmb-v0" d="M15.3 19.6L19 25"/><path class="ovmb-v ovmb-v1" d="M22.7 19.6L19 25"/></g></svg>';
    }
    const dealHand = (scope, cards) => scope.querySelectorAll('svg.ovmb-hand').forEach((svg) => cards.forEach((c, i) => {
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'g'), old = svg.querySelector(`.ovmb-c${i}`), e = svg.querySelector('[id$="-e"]');
        if (old && e) { t.innerHTML = handCard(c, i, e.id.slice(0, -1)); old.replaceWith(t.firstChild); }
    }));
    /** Three cards chosen by the menu (ov-home.js handOf): kept on this device and drawn in every button on the page. */
    function setHand(cards) {
        if (!isHand(cards)) return false;
        const text = JSON.stringify(cards);
        if (text === JSON.stringify(handNow())) return true;
        try { localStorage.setItem(HAND_KEY, text); } catch { return false; }
        dealHand(document, cards);
        return true;
    }
    root.OpenVibeOrb = { svg: orbSVG, hand: setHand };
    function orbHTML() {
        return `<button type="button" class="ovnav-search ovnav-orb" id="openvibe-search-btn" aria-label="OpenVibe menu: search, every site and tool (/)" data-ov-tip="Menu" data-ov-tip-sub="Search, this site, every OpenVibe site" aria-haspopup="dialog" aria-expanded="false">${orbSVG(30, false, 'b')}</button>`;
    }


    // ── Frame data (https://openvibe.network/api/frame) ─────────────────────────────
    // Sites ordered by real use, footer copy and per-site legal links. Cached per host for 30
    // minutes in localStorage and refreshed in the background, so pages paint from cache and the
    // order never jumps while someone is looking at it. Defined once, shared by navbar + footer.
    const OVFrame = root.OpenVibeFrame || root.OpenVibeChrome || (root.OpenVibeFrame = root.OpenVibeChrome = (function () {
        const KEY = 'ov_frame_v2', TTL = 30 * 60000;   // v2: every site, with its launcher group
        let inflight = null;
        const host = () => (typeof location !== 'undefined' ? location.hostname : '');
        const https = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
        function clean(d) {
            if (!d || !Array.isArray(d.nav)) return null;
            const link = (l) => (l && typeof l.name === 'string' && https(l.url) ? { id: String(l.id || ''), name: l.name.slice(0, 60), url: l.url, icon: String(l.icon || ''), tagline: String(l.tagline || '').slice(0, 80), group: String(l.group || '').slice(0, 20) } : null);
            const f = d.footer || {}, lg = f.legal || {};
            return { nav: d.nav.map(link).filter(Boolean).slice(0, 60), groups: (Array.isArray(d.groups) ? d.groups : []).filter(g => g && typeof g.id === 'string' && typeof g.name === 'string').slice(0, 10).map(g => ({ id: g.id.slice(0, 20), name: g.name.slice(0, 40) })), soon: (d.soon || []).map(link).filter(Boolean).slice(0, 24),
                footer: { blurb: String(f.blurb || '').slice(0, 200), discover: (f.discover || []).map(link).filter(Boolean).slice(0, 6), popular: (f.popular || []).map(link).filter(Boolean).slice(0, 10),
                    legal: https(lg.terms) && https(lg.privacy) && https(lg.dmca) ? { terms: lg.terms, privacy: lg.privacy, dmca: lg.dmca } : null },
                // The menu's fields (dropped here until 4.132.0); search.js checks each entry.
                cards: Array.isArray(d.cards) ? d.cards.slice(0, 12) : [], next: d.next && typeof d.next === 'object' ? d.next : null,
                discover_ids: Array.isArray(d.discover_ids) ? d.discover_ids.slice(0, 40) : [], menu: d.menu && https(d.menu.beacon) ? { beacon: d.menu.beacon } : null };
        }
        function cached() { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && c.host === host() && c.data ? c : null; } catch { return null; } }
        function refresh() {
            if (inflight || typeof fetch === 'undefined') return inflight || Promise.resolve(null);
            // asked for crawlers too: it draws the links between our sites, some twenty on every page
            inflight = ovFetch('https://openvibe.network/api/frame?host=' + encodeURIComponent(host()), { credentials: 'omit' })
                .then(r => (r.ok ? r.json() : null)).then(clean)
                .then(d => { if (d) { try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), host: host(), data: d })); } catch { /* */ } } return d; })
                .catch(() => null);
            return inflight;
        }
        /** Cached data now (or null); `onFirst` fires once when a first-ever fetch lands. */
        function get(onFirst) {
            const c = cached();
            if (!c || Date.now() - c.at > TTL) { const p = refresh(); if (!c && onFirst) p.then(d => { if (d) onFirst(d); }); }
            return c ? c.data : null;
        }
        return { get, refresh };
    })());
    // ── One frame for the Frame's measuring (12-29): each part read sizes in its own frame callback after another had written,
    // so a page that was loading was restyled whole once per part (openvibe.live on a phone at 4x: eight restyles of 1,000
    // to 2,100 elements each). OpenVibeFrame.measure(key, read): `read` only reads and returns what to write (a function),
    // and every part's reads run before any part's writes, once a frame; a key asked again before its frame runs once.
    if (typeof OVFrame.measure !== 'function') OVFrame.measure = (function () {
        const jobs = new Map(); let raf = 0;
        const late = (e) => setTimeout(() => { throw e; });   // one part's mistake is reported, and never stops another
        function run() {
            raf = 0;
            const reads = [...jobs.values()], writes = []; jobs.clear();
            for (const read of reads) { try { const w = read(); if (typeof w === 'function') writes.push(w); } catch (e) { late(e); } }
            for (const w of writes) { try { w(); } catch (e) { late(e); } }
        }
        return function measure(key, read) {
            jobs.set(key, read);
            if (!raf) raf = (typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame.bind(root) : (cb) => setTimeout(cb, 16))(run);
        };
    })();

    // A render's document/window listeners and panels; the next render (each boost page move) aborts them, so the old bar can go.
    let _renderAbort = null;
    const onDocument = () => (_renderAbort ? { signal: _renderAbort.signal } : undefined);

    /** One anonymous page-view count per page load (host only), which orders the network's navigation; skipped when
     *  the browser asks not to be tracked. `?in=1` says this browser is signed in, never who; it waits 2.5 s for that. */
    let _counted = false;
    function countView() {
        if (_counted || _config.countViews === false) return; _counted = true;
        try {
            if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || !/^https:$/.test(location.protocol)) return;
            const hit = 'https://openvibe.network/api/frame/hit';
            let sent = false;
            const send = () => { if (sent) return; sent = true; try { if (navigator.sendBeacon) ovNetworkBeacon(_config.user && !_config.user.is_anon ? `${hit}?in=1` : hit); } catch { /* */ } };
            // A page that knows its person, and a browser with no token at all (a guest), count now; only a browser
            // that may be signed in waits for the shared sign-in state, never longer than 2.5 s.
            if (_config.user || _config.auth === 'external' || !resolveToken()) return send();
            document.addEventListener('openvibe-navbar-auth', send, { once: true });
            setTimeout(send, 2500);
        } catch { /* */ }
    }

    /** Status chips beside the bell (balances, counters): [{ id, icon, value, valueId, title, tone, onClick, hidden }]. */
    function chipsHTML(chips, cls) {
        return (Array.isArray(chips) ? chips : []).filter(Boolean).map(c => `<button type="button" class="${cls || 'ovnav-chip'}" data-chip-id="${escapeAttr(c.id)}"${c.tone ? ` data-tone="${escapeAttr(c.tone)}"` : ''}${c.title ? ` title="${escapeAttr(c.title)}"` : ''}${c.hidden ? ' hidden' : ''}>${c.icon ? navIcon(c.icon) : ''}<span class="ovnav-chip-v"${c.valueId ? ` id="${escapeAttr((cls ? 'menu-' : '') + c.valueId)}"` : ''}>${chipValueHTML(c.value)}</span></button>`).join('');
    }
    /** "160,774" → "161k", for the folded chip; under a thousand, or not a number, it stays as it is. */
    function shortValue(v) {
        const s = v == null ? '' : String(v); const n = Number(s.replace(/[,\s]/g, ''));
        if (!s || !isFinite(n)) return s;
        const a = Math.abs(n);
        if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, '')}M`;
        if (a >= 1e4) return `${Math.round(n / 1e3)}k`;
        if (a >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`;
        // Under a thousand the amount reads as the wallet formatted it: 4.00 Vibes at par stay 4.00, never "4"
        // (12-10: the money read as a count once Vibes became dollars).
        return s;
    }
    // BEGIN REGISTRY CHIP BUSY — generated by scripts/build-control-glyphs.js
    const CHIP_BUSY = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.6 12h0" stroke-width="4.2"/><path d="M12 12h0" stroke-width="4.2"/><path d="M19.4 12h0" stroke-width="4.2"/></svg>';
    // END REGISTRY CHIP BUSY
    function chipValueHTML(value, compact = false) {
        const text = compact ? shortValue(value) : (value == null ? '' : String(value));
        return text === '…' ? `<span class="ovnav-chip-loading" role="status" aria-label="Loading balance">${CHIP_BUSY}</span>` : escapeHtml(text);
    }
    const chipLabel = (c) => c.label || String(c.title || c.id).split(':')[0];
    // New messages are counted on the bell (4.187.0; the owner, 2026-11-10: "instead of having messaging and
    // notifications, just have the notifications … it'll show you new messages as well"): there is no Messages button.
    let _accountEl = null;   // the account's block, built at render, hosted by the menu's You tab
    let _msgCount = 0;
    // New messages, for the bell's count: Chat's GET /api/dm/unread, at most once a minute (README, "The navbar").
    let _unreadAt = 0;
    function loadUnread() {
        const m = _config.messages, u = _config.user;
        if (!m || !m.__default || !u || u.is_anon || !_config.token || typeof fetch !== 'function' || Date.now() - _unreadAt < 60000) return;
        _unreadAt = Date.now();
        ovFetch(`${String(_config.dockChatBase || 'https://openvibe.chat').replace(/\/+$/, '')}/api/dm/unread`, { headers: { Authorization: `Bearer ${_config.token}` }, credentials: 'omit' })
            .then((r) => (r.ok ? r.json() : null)).then((b) => { if (b && _config.messages.__default) OpenVibeNavbar.setMessages(Number(b.unread) || 0); }).catch(() => {});
    }

    function chipsAllHTML(chips) {
        const list = (Array.isArray(chips) ? chips : []).filter((c) => c && !c.hidden);
        if (list.length < 2 && !(list[0] && ['coins', 'vibes', 'balance'].includes(list[0].id))) return '';
        return `<button type="button" class="ovnav-chip ovnav-chip--all" id="openvibe-chips-all" aria-haspopup="true" aria-expanded="false" aria-label="Your balances: ${escapeAttr(list.map((c) => `${chipLabel(c)} ${c.value == null ? '' : c.value}`).join(', '))}">${list.map((c, i) => `<span class="ovnav-chip-mini${i ? '' : ' is-on'}" data-chip-mini="${escapeAttr(c.id)}" data-v="${escapeAttr(c.value == null ? '' : c.value)}"${c.tone ? ` data-tone="${escapeAttr(c.tone)}"` : ''}>${c.icon ? navIcon(c.icon) : ''}<span class="ovnav-chip-mv">${chipValueHTML(c.value, true)}</span></span>`).join('')}</button>`;
    }
    function bindChipsAll(nav) {
        const btn = nav.querySelector('#openvibe-chips-all'); if (!btn || typeof btn.addEventListener !== 'function') return;
        const right = typeof btn.closest === 'function' ? btn.closest('.openvibe-navbar-right') : null;
        if (right && right.classList) right.classList.add('has-chips-all');
        if (root.OpenVibePurse) root.OpenVibePurse.mount(btn);
        else if (!document.getElementById('ov-purse-loader')) { const sc = document.createElement('script'); sc.id = 'ov-purse-loader'; sc.src = siblingV('purse.js'); sc.async = true; document.head.appendChild(sc); }
        let pop = null;
        const close = () => { if (pop) pop.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (_config.wallet) { close(); openWallet(); return; }
            if (pop && pop.classList.contains('open')) return close();
            if (!pop) { pop = document.createElement('div'); pop.className = 'ovnav-chips-pop'; pop.setAttribute('role', 'menu'); nav.appendChild(pop); regPanel(pop, 'chips', close, btn); }
            const list = (_config.chips || []).filter((c) => c && !c.hidden);
            pop.innerHTML = list.map((c) => `<button type="button" role="menuitem" data-chip-row="${escapeAttr(c.id)}"${c.tone ? ` data-tone="${escapeAttr(c.tone)}"` : ''}>${c.icon ? navIcon(c.icon) : ''}<span>${escapeAttr(chipLabel(c))}</span><b>${escapeAttr(c.value == null ? '' : c.value)}</b></button>`).join('');
            pop.querySelectorAll('[data-chip-row]').forEach((row) => row.addEventListener('click', (ev) => {
                ev.stopPropagation(); close();
                const c = list.find((x) => x.id === row.getAttribute('data-chip-row'));
                if (c && typeof c.onClick === 'function') c.onClick(ev);
            }));
            pop.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
            const first = pop.querySelector('button'); if (first) first.focus();
        });
    }
    /** ov-icons.js draws every .ov-icon: loaded once after the page settles, or at once on intent; slots keep their size. */
    let _iconsQueued = false;
    function loadOvIcons(scope) {
        if (root.OpenVibeIcons) { if (scope && root.OpenVibeIcons.mount) root.OpenVibeIcons.mount(scope); return; }
        if (document.getElementById('ov-icons-loader')) return;
        try { const sc = document.createElement('script'); sc.id = 'ov-icons-loader'; sc.src = siblingV('ov-icons.js'); sc.async = true; document.head.appendChild(sc); } catch { /* */ }
    }
    function queueIcons() {
        if (_iconsQueued || root.OpenVibeIcons) return;
        _iconsQueued = true;
        const go = () => loadOvIcons();
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(go, { timeout: 4000 });
        else { const t = setTimeout(go, 2500); if (t && typeof t.unref === 'function') t.unref(); }
    }
    /** ov-fx.js (4.66.0): the network's effects, loaded once the page settles, only for a page that has data-fx. */
    function queueFx() {
        const go = () => {
            if (root.OVFx || typeof document.querySelector !== 'function' || document.getElementById('ov-fx-loader') || !document.querySelector('[data-fx]')) return;
            try { const sc = document.createElement('script'); sc.id = 'ov-fx-loader'; sc.src = siblingV('ov-fx.js'); sc.async = true; document.head.appendChild(sc); } catch { /* */ }
        };
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(go, { timeout: 3000 });
        else { const t = setTimeout(go, 1500); if (t && typeof t.unref === 'function') t.unref(); }
    }
    function bindChips(scope) {
        (_config.chips || []).concat((_config.menu && _config.menu.headerChips) || []).forEach((c) => {
            if (!c || typeof c.onClick !== 'function') return;
            scope.querySelectorAll(`[data-chip-id="${c.id}"]`).forEach(el => { if (!el.__b) { el.__b = true; el.addEventListener('click', (e) => { e.stopPropagation(); c.onClick(e); }); } });
        });
    }

    /** A link on this site as the path a router takes (/@name?tab=x#y), or null for another site. The account menu's
     *  links are full addresses (https://openvibe.live/@name on every site), and a router handed one put it under '/'
     *  (Live, 2026-10-28: "My channel" opened /https://openvibe.live/@name). */
    function sitePath(a) {
        try { const u = new URL(a.href, location.href); return u.origin === location.origin ? `${u.pathname}${u.search}${u.hash}` : null; } catch { return null; }
    }

    /** Link behaviour: per-link onClick, in-app navigation (onNavigate), dropdowns, the mobile drawer. */
    function bindLinks(nav, links) {
        const byId = new Map(flatLinks(links).filter(l => l.id).map(l => [l.id, l]));
        const drawer = nav.querySelector('#openvibe-drawer'), burger = nav.querySelector('#openvibe-burger');
        // The menu's own Close is the burger's ✕ on a phone (search.js hides its in-box Close then).
        try { document.documentElement.classList.toggle('ovnav-has-burger', !!burger); } catch { /* */ }
        const closeDrawer = () => { if (drawer) drawer.classList.remove('open'); if (burger) burger.setAttribute('aria-expanded', 'false'); };
        // A finger or pointer on its way to the menu fetches it now (warmMenu above).
        ['pointerenter', 'pointerdown', 'focusin'].forEach((t) => nav.addEventListener(t, (e) => { if (e.target && e.target.closest && e.target.closest('#openvibe-burger, #openvibe-search-btn')) { warmMenu(); runMenu(); } }, { passive: true, capture: t === 'pointerenter' }));
        nav.addEventListener('click', (e) => {
            const a = e.target.closest && e.target.closest('a.ovnav-link, .ovnav-net'); if (!a || !nav.contains(a)) return;
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const item = byId.get(a.getAttribute('data-link-id'));
            // A parent of a dropdown opens it on touch (there is no hover); a second tap follows the link.
            const dd = a.parentElement && a.parentElement.classList.contains('ovnav-dd') ? a.parentElement : null;
            if (dd && a.getAttribute('data-link-id') === 'ovnav-more') { e.preventDefault(); const o = !dd.classList.contains('open'); nav.querySelectorAll('.ovnav-dd.open').forEach(x => x.classList.remove('open')); if (o) { dd.classList.add('open'); placeDd(dd); } return; }
            if (dd && matchMedia('(hover: none)').matches && !dd.classList.contains('open')) { e.preventDefault(); nav.querySelectorAll('.ovnav-dd.open').forEach(x => x.classList.remove('open')); dd.classList.add('open'); placeDd(dd); return; }
            if (item && typeof item.onClick === 'function') { const r = item.onClick(e); if (r === false) e.preventDefault(); closeDrawer(); if (e.defaultPrevented) return; }
            if (typeof _config.onNavigate === 'function' && a.target !== '_blank') {
                const path = sitePath(a);
                if (path != null && _config.onNavigate(path, e) === false) e.preventDefault();
            }
            closeDrawer();
        });
        nav.querySelectorAll('.ovnav-dd').forEach((dd) => regPanel(dd, 'nav-dropdown', () => dd.classList.remove('open'), dd.querySelector(':scope > a')));
        // 4.385.0: Escape inside a dropdown puts focus back on its link and keeps it shut until focus or the pointer
        // leaves (Codex 12-09 on openvibe.codes: Escape from the More menu's Run locally left focus on the page body).
        nav.querySelectorAll('.ovnav-dd').forEach((dd) => {
            const opener = dd.querySelector(':scope > a');
            if (!opener || typeof dd.addEventListener !== 'function') return;
            const undo = () => dd.classList.remove('is-dismissed');
            dd.addEventListener('keydown', (e) => {
                if (e.key !== 'Escape') return;
                e.preventDefault(); e.stopPropagation();
                dd.classList.remove('open'); dd.classList.add('is-dismissed');
                opener.focus();
            });
            dd.addEventListener('focusout', (e) => { if (!dd.contains(e.relatedTarget)) { undo(); dd.classList.remove('open'); } });
            dd.addEventListener('pointerenter', undo);
            opener.addEventListener('click', undo);
            // 4.386.0 (UI notes #199 #201, Codex 12-09 on Exchange and Deals): a dropdown opens when it is asked to, not
            // when its link takes focus; Tab from More went straight into Rankings without More being opened. The menu
            // shows on hover, when opened (Enter on More, a tap) or while focus is inside it; ArrowDown on the link opens it
            // and goes to its first entry; focus leaving the dropdown closes it; the link says whether it is open.
            opener.setAttribute('aria-expanded', dd.classList.contains('open') ? 'true' : 'false');
            if (typeof MutationObserver === 'function') {
                new MutationObserver(() => opener.setAttribute('aria-expanded', dd.classList.contains('open') ? 'true' : 'false'))
                    .observe(dd, { attributes: true, attributeFilter: ['class'] });
            }
            opener.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowDown' || e.altKey || e.ctrlKey || e.metaKey) return;
                const first = dd.querySelector(':scope > .ovnav-dd-menu a[href], :scope > .ovnav-dd-menu button');
                if (!first) return;
                e.preventDefault();
                nav.querySelectorAll('.ovnav-dd.open').forEach((x) => { if (x !== dd) x.classList.remove('open'); });
                undo(); dd.classList.add('open'); placeDd(dd);
                first.focus();
            });
        });
        // Dropdowns are fixed under their link: the links row scrolls sideways and would clip them.
        const placeDd = (dd) => {
            const m = dd && dd.querySelector(':scope>.ovnav-dd-menu'); if (!m) return;
            let cb = dd.parentElement, o = { top: 0, left: 0 };
            for (; cb && cb !== document.body; cb = cb.parentElement) { const c = getComputedStyle(cb); if (c.transform + c.filter + (c.backdropFilter || 'none') !== 'nonenonenone') { o = cb.getBoundingClientRect(); break; } }
            const r = dd.getBoundingClientRect();
            m.style.top = `${r.bottom - o.top}px`; m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 188)) - o.left}px`;
        };
        const place = (e) => placeDd(e.target.closest && e.target.closest('.ovnav-dd'));
        nav.addEventListener('pointerover', place); nav.addEventListener('focusin', place);
        if (burger && drawer) {
            if (!_config.user) { bindDisplayControls(drawer.querySelector('.ovnav-display')); bindLook(drawer); }   // guests: members have them in the account menu
            // One menu (the owner, 11-07: "combining this menu and the other menu … the main button on the right-hand side"):
            // the burger opens the OpenVibe menu, from the burger, leading with this site's pages. The old drawer stays for a
            // site that turns the menu off (search: false) or asks for it (drawer: 'legacy').
            burger.addEventListener('click', (e) => {
                e.stopPropagation();
                if (siteMenuOn()) { toggleSiteMenu(burger); return; }
                const open = drawer.classList.toggle('open'); burger.setAttribute('aria-expanded', String(open)); if (open) loadOvIcons(drawer);
            });
            drawer.addEventListener('click', (e) => {
                const all = e.target.closest && e.target.closest('[data-open-launcher]'); if (!all) return;
                e.preventDefault(); e.stopPropagation(); closeDrawer();
                openSearch('', 'sites');
            });
            document.addEventListener('click', (e) => { if (drawer.classList.contains('open') && !drawer.contains(e.target) && !burger.contains(e.target)) closeDrawer(); }, onDocument());
            regPanel(drawer, 'nav-drawer', closeDrawer, burger);
        }
    }

    /** Dropdown, launcher and notifications share one coordinator (panels.js): one open at a time, Escape, rotation.
     *  Panels are registered where they are created (no page-wide observers); registrations queue until the script loads. */
    const _panelQueue = [];
    function regPanel(el, id, close, trigger) {
        if (!el) return;
        const opts = Object.assign({ el, openClass: 'open', id, close, trigger }, onDocument());
        if (root.OpenVibePanels) return root.OpenVibePanels.register(opts);
        _panelQueue.push(opts);
        if (document.getElementById('ov-panels-loader')) return;
        const sc = document.createElement('script'); sc.id = 'ov-panels-loader'; sc.src = siblingV('panels.js'); sc.async = true;
        sc.onload = () => { while (_panelQueue.length) root.OpenVibePanels && root.OpenVibePanels.register(_panelQueue.shift()); };
        document.head.appendChild(sc);
    }

    /** Sites in the user menu: most used first (Frame data), never the one we are on. */
    /** Light / Dark / Auto: the theme's other half, or the device's (theme-loader.js scheme). */
    function bindScheme(scope) {
        const L = root.OpenVibeThemeLoader, box = scope.querySelector('.ud-scheme');
        if (!box || !L || !L.scheme) return;
        const paint = () => { const now = L.scheme.get(); box.querySelectorAll('[data-ov-scheme]').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('data-ov-scheme') === now))); };
        box.addEventListener('click', (e) => { const b = e.target.closest('[data-ov-scheme]'); if (!b) return; e.stopPropagation(); L.scheme.set(b.getAttribute('data-ov-scheme')); paint(); });
        ['ov:theme', 'ov:display'].forEach((ev) => root.addEventListener(ev, paint, onDocument()));
        box.hidden = false; paint();
    }

    /** The Look panel (ov-look.js, 4.64.0): the palette opens it in place; without the script the link goes to Design. */
    function bindLook(scope) {
        scope.addEventListener('click', (e) => {
            const a = e.target.closest && e.target.closest('[data-ov-look-open]'); if (!a) return;
            const box = a.parentElement && a.parentElement.parentElement && a.parentElement.parentElement.querySelector('.ud-look') || scope.querySelector('.ud-look'); if (!box) return;
            e.preventDefault(); e.stopPropagation();
            const open = box.hidden; box.hidden = !open; a.setAttribute('aria-expanded', String(open));
            if (open) popFrom(box, a);
            if (!open || box.__ovlk) return;
            const go = () => { if (root.OVLook) root.OVLook.mount(box, { signedIn: !!_config.user, season: !!_config.user }); else location.href = a.href; };
            if (root.OVLook) return go();
            const sc = document.createElement('script'); sc.src = siblingV('ov-look.js'); sc.async = true; sc.onload = go; sc.onerror = () => { location.href = a.href; }; document.head.appendChild(sc);
        });
    }

    /** Display rows (text size, animations) cycle their value; state lives in theme-loader.js. */
    function bindDisplayRows(dropdown) {
        bindScheme(dropdown);
        const L = root.OpenVibeThemeLoader; const rows = dropdown.querySelectorAll('[data-ov-display]');
        if (!L || !L.display) { rows.forEach(r => { r.hidden = true; }); return; }
        const LABEL = { text: { 100: '', 112: '+', 125: '++' }, motion: { auto: '', reduced: 'Calm' }, seasonal: { on: 'On', off: 'Off' } };
        const SAY = { text: { 100: 'default', 112: 'large', 125: 'largest' }, motion: { auto: 'on', reduced: 'calm' } };
        const paint = () => { const d = L.display.get(); rows.forEach(r => { const k = r.getAttribute('data-ov-display'); r.querySelector('.ud-val').textContent = LABEL[k][d[k]] || ''; const say = `${k === 'text' ? 'Text size' : 'Animations'}: ${(SAY[k] || {})[d[k]] || d[k]}`; r.title = say; r.setAttribute('aria-label', say); r.setAttribute('aria-pressed', String(k === 'motion' ? d[k] === 'reduced' : d[k] !== 100 && d[k] !== '100')); }); };
        rows.forEach(r => r.addEventListener('click', (e) => { e.stopPropagation(); const k = r.getAttribute('data-ov-display'), o = L.display.options[k], cur = L.display.get()[k]; L.display.set({ [k]: o[(o.indexOf(cur) + 1) % o.length] }); paint(); }));
        root.addEventListener('ov:display', paint, onDocument()); paint();
    }

    /** OpenCoins (Network) and Vibes (OpenVibe.Billing) in the menu header: one request each when the menu first opens. */
    let _walletLoaded = false;
    async function loadWallet(dropdown) {
        // The bar's chips (a site's own, or wallet: true) show the balances already: the menu does not ask twice.
        const inBar = !!_config.wallet || (Array.isArray(_config.chips) && _config.chips.some(c => c && (c.id === 'coins' || c.id === 'vibes')));
        if (_walletLoaded || !_config.token || inBar || (_config.menu && _config.menu.headerChips)) return; _walletLoaded = true;
        const auth = { Authorization: `Bearer ${_config.token}` };
        const chip = (id, html) => { const el = dropdown.querySelector(id); if (el) { el.innerHTML = html; el.hidden = false; } };
        // scale: at par (one currency, 4.360.0) Vibes read as dollars, 5,600 of them as 56.00; the Network says so.
        const showVibes = (v, scale = 0) => { if (isFinite(v)) chip('#openvibe-vibes', `<a href="https://openvibe.live/#vibes" title="Your Vibes">${navIcon('fa-wallet')} ${(v / Math.pow(10, scale)).toLocaleString(undefined, { minimumFractionDigits: scale, maximumFractionDigits: scale })} <small>Vibes</small></a>`); };
        // Both balances from the Network in one request (it asks Billing): every site's connect-src allows
        // openvibe.network and none allowed billing.openvibe.network, so Vibes never showed (2026-10-28).
        const both = await ovFetch(`${_config.apiBase}/api/coins/me?with=vibes`, { headers: auth, credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        if (both) {
            const bal = Number(both.balance ?? (both.wallet && both.wallet.balance));
            if (isFinite(bal)) chip('#openvibe-wallet', `<a href="https://openvibe.network/my#coins" title="OpenCoins">${navIcon('fa-coins')} ${bal.toLocaleString()} <small>OpenCoins</small></a>`);
        }
        // Vibes only from the Network: no site's CSP allows billing.openvibe.network (no direct fallback since 4.172.0).
        if (both && both.vibes != null) showVibes(Number(both.vibes), [0, 2].includes(Number(both.vibes_scale)) ? Number(both.vibes_scale) : 0);
    }

    /** The network's most used sites, after the page's own links (networkLinks: false turns it off). */
    function networkLinksHTML(pageLinks, inDrawer) {
        if (_config.networkLinks === false) return '';
        const frame = OVFrame.get((d) => { if (d && _navEl && !_navEl.querySelector('.ovnav-net')) { try { render(); } catch { /* */ } } });
        if (!frame) return '';
        const here = currentHost().toLowerCase();
        const taken = new Set((pageLinks || []).map(l => { try { return new URL(l.href, location.href).hostname; } catch { return ''; } }));
        const max = inDrawer ? 8 : (typeof _config.networkLinks === 'number' ? _config.networkLinks : _config.networkLinks === true ? 4 : 0);
        if (!max) return '';
        const pick = frame.nav.filter(n => { try { const h = new URL(n.url).hostname; return h !== here && !here.endsWith('.' + h) && !taken.has(h); } catch { return false; } }).slice(0, max);
        if (!pick.length) return '';
        if (inDrawer) {
            return `<div class="ovnav-net-head"><span class="ov-icon" data-icon="ov" data-size="22" data-fx="none"></span><span class="ud-label">Across OpenVibe</span>${_config.launcher === false ? '' : '<button type="button" class="ovnav-net-all" data-open-launcher>All sites</button>'}</div>`
                + `<div class="ovnav-net-grid">${pick.map(n => `<a class="ovnav-net" data-ov-net-link href="${escapeAttr(n.url)}" title="${escapeAttr(n.tagline)}"><span class="ov-appicon" data-icon="${escapeAttr(n.icon || n.id)}" data-size="26"></span><span>${escapeAttr(n.name)}</span></a>`).join('')}</div>`;
        }
        return `<span class="ovnav-sep" aria-hidden="true"></span>` + pick.map(n => `<a class="ovnav-net" data-ov-net-link href="${escapeAttr(n.url)}" title="${escapeAttr(n.tagline)}">${escapeAttr(n.name)}</a>`).join('');
    }

    /** The menu's Display row: light, dark or auto as icons, and Settings opening the Look panel (text size, motion, theme,
     *  icons) in place, the same as the account menu's (11-09, the owner: "moved to a settings menu… more compact"). */
    function bindDisplayControls(box) {
        const L = root.OpenVibeThemeLoader; if (!box || !L || !L.display) return;
        const say = () => { const sch = L.scheme ? L.scheme.get() : null; const d = L.display.get(); return [{ light: 'Light', dark: 'Dark', auto: 'Auto' }[sch] || '', d.motion === 'reduced' ? 'Calm' : '', String(d.text) !== '100' ? 'Large text' : ''].filter(Boolean).join(' · '); };
        box.innerHTML = `<a class="ovnav-disp-row" href="https://openvibe.design/look" data-ov-look-open aria-expanded="false"><span class="ovnav-disp-ic">${navIcon('fa-palette')}</span><span><b>Display and theme</b><small data-disp-say></small></span>${navIcon('fa-chevron-down')}</a><div class="ud-look" hidden></div>`;
        const paint = () => { const s = box.querySelector('[data-disp-say]'); if (s) s.textContent = say(); };
        bindLook(box);
        if (typeof root.addEventListener === 'function') { root.addEventListener('ov:theme', paint, onDocument()); root.addEventListener('ov:display', paint, onDocument()); }
        paint();
        box.hidden = false;
    }

    // ── Notifications (count and list are mounted in You) ─────
    function mountNotifications(nav, u) {
        if (_config.notifications === false || !u || u.is_anon || !_config.token) return;
        const avatar = nav.querySelector('#openvibe-avatar-btn');
        const badge = avatar?.parentElement?.querySelector('.ovnav-avatar-count');
        if (badge) badge.hidden = true;
        const go = () => {
            const N = root.OpenVibeNotifications; if (!N) return;
            try {
                if (!N.__ovNavInit) { N.init({ token: () => _config.token, apiBase: 'https://openvibe.network', realtime: _config.notificationsRealtime === true }); N.__ovNavInit = true; }   // 4.292.0: read per request, so a refreshed token reaches the bell
                const paint = () => { if (!badge) return; const n = Number(N.unread()) || 0; badge.textContent = n > 99 ? '99+' : String(n); badge.hidden = !n; };
                paint(); document.addEventListener('openvibe-notifications-count', paint);
            } catch { /* */ }
        };
        if (root.OpenVibeNotifications) return go();
        if (document.getElementById('ov-notify-loader')) return;
        const sc = document.createElement('script'); sc.id = 'ov-notify-loader'; sc.src = siblingV('notification-ui.js'); sc.async = true; sc.onload = () => setTimeout(go, 0); document.head.appendChild(sc);
    }

    // ── The menu's Chat and Vibe (dock.js's panels; 4.220.0: no floating Dock). For a signed-in person dock.js reads their
    // state (a Network without the route is not asked again for a day) and paints its status on the menu button.
    const dockBase = () => String(_config.dockApiBase || 'https://openvibe.network').replace(/\/+$/, '');
    const dockOpts = () => ({ token: () => _config.token, renew: () => renewToken(), apiBase: dockBase(), chatBase: _config.dockChatBase, agentBase: _config.dockAgentBase, reportBadge: _config.dockReportBadge === true, me: _config.user && _config.user.username, meSubject: subjectOf(_config.user), sibling,
        status: (s) => { _menuStatus = s || null; }, openMenu: (id) => openMenuOn(id), closeMenu: () => { if (root.OpenVibeSearch && menuOpen()) root.OpenVibeSearch.close(); } });
    let _menuStatus = null;
    /** The menu button's press when its status names a door: an agent waiting for you, or a new session report (DESK-04),
     *  both on Agents. False when the status names none, and the press does what it always does. */
    function statusDoor(done) {
        const t = _menuStatus && _menuStatus.tone;
        if (t !== 'waiting' && t !== 'report') return false;
        if (t === 'waiting') root.__ovNeedsYou = Date.now();
        openMenuOn('agent', done); return true;
    }
    /** The menu on one of its places ('chats', 'vibe', 'code', 'agent'): opened there, or moved there if it is open. */
    /** 4.229.0: Back to a page the menu was left from opens the menu again, where it was (its place, its door, its
     *  scroll), whether the page comes back from the browser's cache, loads again, or is swapped in place. Only for a
     *  Back or Forward, and only within half an hour of leaving. */
    function restoreMenu(ev) {
        let st = null;
        try { st = history.state; } catch { return; }
        const b = st && st.ovsBack;
        if (!b || typeof b !== 'object' || !(Date.now() - Number(b.at || 0) < 30 * 60000)) return;
        let nav = null;
        try { nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]; } catch { nav = null; }
        if (!(ev && ev.persisted) && !(nav && nav.type === 'back_forward')) return;
        if (menuOpen()) return;
        const tab = /^(here|feed|you)$/.test(String(b.tab || '')) ? b.tab : 'here';
        const door = /^(vibe|chats|agent|code|tasks)$/.test(String(b.door || '')) ? b.door : undefined;
        const orbs = _navEl && _navEl.querySelectorAll ? [..._navEl.querySelectorAll('#openvibe-burger.ovnav-orb, #openvibe-search-btn')] : [];
        openSearch('', tab, orbs.find((x) => x.getBoundingClientRect && x.getBoundingClientRect().width > 0) || null, null, door, { restore: { scroll: Math.max(0, Number(b.scroll) || 0) } });
    }
    /** 4.229.0 (the owner, 11-12: "other tools and buttons can open specific areas of the menu"): a menu address is
     *  place[/part]. Places: here, feed, you, and the doors vibe, chats, agent, code, tasks. Parts: You's notifications,
     *  recent, apps (All apps), feeds, display; this site's live, places, tools, all. A part alone names its place
     *  ("notifications" is you/notifications). Anything else opens the menu on this site. */
    const MENU_PARTS = { here: /^(live|places|tools|all|discover|news)$/, you: /^(notifications|recent|apps|feeds|display|home)$/, feed: /^$/ };
    function menuAddress(addr) {
        const [a = '', b = ''] = String(addr || '').trim().toLowerCase().replace(/^#?ov-menu=/, '').split('/');
        if (/^(vibe|chats|agent|code|tasks)$/.test(a)) return { door: a };
        if (MENU_PARTS.you.test(a)) return { tab: 'you', part: a };
        if (MENU_PARTS.here.test(a)) return { tab: 'here', part: a };
        const tab = /^(here|feed|you)$/.test(a) ? a : 'here';
        return { tab, part: MENU_PARTS[tab].test(b) && b ? b : null };
    }
    function openMenuAt(addr, fromEl) {
        const m = menuAddress(addr);
        if (m.door) return openMenuOn(m.door);
        openSearch('', m.tab, fromEl && fromEl.getBoundingClientRect ? fromEl : null, m.part);
    }
    /** An address in the page's own: #ov-menu=you/notifications (alone, or after other hash words with &). It opens
     *  as the page loads or when a link on the page changes the hash, and leaves the address so Back is the page. */
    function menuFromHash() {
        let h = '';
        try { h = root.location.hash || ''; } catch { return; }
        const m = /(?:^#|&)ov-menu=([a-z/-]{1,40})(?=&|$)/.exec(h);
        if (!m) return;
        const rest = h.replace(m[0], '').replace(/^#&/, '#');
        try { history.replaceState(history.state, '', root.location.pathname + root.location.search + (rest === '#' ? '' : rest)); } catch { /* the address keeps it */ }
        openMenuAt(m[1]);
    }
    /** The menu button's press, wherever it comes from (the burger; a page's own button beside its title, ask 34, 12-20:
     *  "the SAME shared site menu as the navbar's, not a second one of its own"): closes an open menu, opens the agent's
     *  door when it waits for you, else the menu on this site's pages. done(ok), when given, hears whether it happened:
     *  false when the menu's script could not load (the first press loads it), so a page's own button can offer its own. */
    const siteMenuOn = () => _config.search !== false && _config.drawer !== 'legacy';
    function toggleSiteMenu(fromEl, done) {
        if (menuOpen() && root.OpenVibeSearch) { root.OpenVibeSearch.close(); if (done) done(true); }
        else if (!statusDoor(done)) openSearch('', 'here', fromEl || null, null, null, null, done);
    }
    function openMenuOn(id, done) {
        if (menuOpen() && root.OpenVibeSearch && root.OpenVibeSearch.door && root.OpenVibeSearch.door(id)) { if (done) done(true); return; }
        const orbs = _navEl && _navEl.querySelectorAll ? [..._navEl.querySelectorAll('#openvibe-burger.ovnav-orb, #openvibe-search-btn')] : [];
        openSearch('', 'here', orbs.find((x) => x.getBoundingClientRect && x.getBoundingClientRect().width > 0) || null, null, id, null, done);
    }
    function loadDock(then) {
        if (root.OpenVibeDock) return then();
        let sc = document.getElementById('ov-dock-loader');
        if (!sc) { sc = document.createElement('script'); sc.id = 'ov-dock-loader'; sc.src = siblingV('dock.js'); sc.async = true; document.head.appendChild(sc); }
        sc.addEventListener('load', () => setTimeout(() => { try { then(); } catch { /* */ } }, 0));
    }
    let _dockOn = false;
    function mountDock(u) {
        const on = _config.dock !== false && !!u && !u.is_anon && !!_config.token;
        _dockOn = on;
        if (root.OpenVibeDock) return root.OpenVibeDock.mount(on ? dockOpts() : null);
        try { const k = JSON.parse(localStorage.getItem('ov-dock') || 'null'); if (!on || (k && k.off > Date.now())) return; } catch { if (!on) return; }
        loadDock(() => root.OpenVibeDock.mount(dockOpts()));
    }
    // Your online status (presence.js, 4.131.0): its dot on your picture, a heartbeat, the picker. presence: false turns it off.
    function mountPresence(u) {
        if (_config.presence === false || !u || u.is_anon || !_config.token) return;
        const go = () => root.OpenVibePresence && root.OpenVibePresence.start({ token: () => _config.token, apiBase: dockBase(), user: u });
        if (root.OpenVibePresence) return go();
        if (document.getElementById('ov-presence-loader')) return;
        const sc = document.createElement('script'); sc.id = 'ov-presence-loader'; sc.src = siblingV('presence.js'); sc.async = true; sc.onload = go; document.head.appendChild(sc);
    }
    // Live mode (live-mode.js): private things covered while you are live. liveMode: true asks Network whether you are;
    // a cover kept from the last visit or your own Always or Never loads it on any site, so it can be shown or lifted.
    // Whose answer it is (ov_live_now is kept per person): the subject, or for an account the data names without one, its
    // id, so nobody signed in goes unasked. Network answers for the token; this only keys the answer.
    const liveWho = (u) => subjectOf(u) || (u.id != null && /^[\w.:@-]{1,80}$/.test(String(u.id)) ? 'id:' + u.id : null);
    let _liveTries = 0;
    function mountLiveMode(u) {
        const L = root.OpenVibeThemeLoader, c = L && L.display ? L.display.get().cover : 'auto';
        const ask = _config.liveMode === true, subject = u && !u.is_anon && _config.token ? liveWho(u) : null;
        if (!root.OVLiveMode && !((ask || (c && c !== 'auto')) && subject) && !document.documentElement?.hasAttribute?.('data-ov-live-mode')) return;
        const go = () => root.OVLiveMode && root.OVLiveMode.start(subject ? { subject, ask, token: () => _config.token, apiBase: _config.apiBase || 'https://openvibe.network' } : null);
        if (root.OVLiveMode) return go();
        if (document.getElementById('ov-live-mode-loader')) return;
        const sc = document.createElement('script'); sc.id = 'ov-live-mode-loader'; sc.src = siblingV('live-mode.js'); sc.async = true; sc.onload = go;
        // A load that failed leaves no tag behind and tries again (15, 30, 45 s), so a page is not left unasked.
        sc.onerror = () => { sc.remove(); if (++_liveTries < 4) setTimeout(() => { if (_navEl) mountLiveMode(_config.user); }, 15000 * _liveTries); };
        document.head.appendChild(sc);
    }
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('ov:display', () => { if (_navEl) mountLiveMode(_config.user); });
    // Load portable cards on arrival or on request. A script that fails (or loads without OVOverlay) settles every waiter
    // with `failed` and leaves no tag behind, so the next press loads it again instead of waiting on a dead tag.
    function loadOverlay(then, failed) {
        if (root.OVOverlay) { if (then) then(root.OVOverlay); return; }
        let sc = document.getElementById('ov-overlay-loader');
        if (!sc) {
            sc = document.createElement('script'); sc.id = 'ov-overlay-loader'; sc.src = siblingV('overlay.js'); sc.async = true;
            const drop = () => { if (!root.OVOverlay) sc.remove(); };
            sc.addEventListener('load', drop, { once: true }); sc.addEventListener('error', drop, { once: true });
            document.head.appendChild(sc);
        }
        if (!then) return;
        const no = () => { if (failed) failed(new Error('The floating card could not load')); };
        sc.addEventListener('load', () => { if (root.OVOverlay) then(root.OVOverlay); else no(); }, { once: true });
        sc.addEventListener('error', no, { once: true });
    }
    function watchOverlays() {
        let waiting = false;
        try { waiting = /(?:^#|&)ovo=/.test(root.location.hash || '') || !!sessionStorage.getItem('ov-overlay'); } catch { /* private mode */ }
        if (waiting) loadOverlay();
    }
    // Faster to the next OpenVibe site: when a pointer or finger reaches for a link to another one, connect to it then.
    // 4.250.0 (plan §AB.30): a link on this site under the pointer or a finger is fetched ahead (<link rel=prefetch>, at
    // most 24 a page), so the next page is already here when it is pressed. Never sign-in, sign-out, API, a download,
    // a new tab, a link that opts out (data-no-prefetch, rel=nofollow), or the page itself; not on a saving connection.
    const _prefetched = new Set();
    // Not now: a saving connection, or the person's Data choice (html[data-ov-data], theme-loader.js) asked at each call:
    // Saver holds every fetch ahead as Save-Data does; Full lifts Save-Data (a 2G link still waits).
    function savingData(slow) {
        try {
            const pick = document.documentElement && document.documentElement.getAttribute('data-ov-data');
            if (pick === 'saver') return true;
            const c = root.navigator && root.navigator.connection;
            return !!c && ((!!c.saveData && pick !== 'full') || slow.test(String(c.effectiveType || '')));
        } catch { return true; }   // a hint only: in doubt, nothing ahead
    }
    function prefetchHere(a, u) {
        try {
            if (_prefetched.size >= 24 || a.target === '_blank' || a.hasAttribute('download') || a.hasAttribute('data-no-prefetch') || /\bnofollow\b/.test(a.rel || '')) return;
            if (/^\/(auth|api|internal|logout|login|signout|sign-out)\b/i.test(u.pathname) || /logout|sign-?out/i.test(u.pathname)) return;
            const key = u.pathname + u.search;
            if (key === root.location.pathname + root.location.search || _prefetched.has(key)) return;
            if (savingData(/2g/)) return;
            _prefetched.add(key);
            const l = document.createElement('link'); l.rel = 'prefetch'; l.href = u.href; l.as = 'document'; document.head.appendChild(l);
        } catch { /* a hint only */ }
    }
    function warmLinks() {
        if (root.__ovWarm || typeof document.addEventListener !== 'function') return;
        root.__ovWarm = true;
        const done = new Set();
        const warm = (e) => {
            const a = e.target && e.target.closest && e.target.closest('a[href]');
            if (!a) return;
            let u; try { u = new URL(a.href, root.location.href); } catch { return; }
            if (u.origin === root.location.origin) { prefetchHere(a, u); return; }
            if (u.protocol !== 'https:' || done.has(u.origin) || !/(^|\.)openvibe\.[a-z]+$/.test(u.hostname) || done.size > 12) return;
            done.add(u.origin);
            const l = document.createElement('link'); l.rel = 'preconnect'; l.href = u.origin; l.crossOrigin = ''; document.head.appendChild(l);
            const d = document.createElement('link'); d.rel = 'dns-prefetch'; d.href = u.origin; document.head.appendChild(d);
        };
        document.addEventListener('pointerover', warm, { passive: true, capture: true });
        document.addEventListener('touchstart', warm, { passive: true, capture: true });
        document.addEventListener('focusin', warm, { passive: true, capture: true });
        // A link that leaves this page shows the top bar at once (the owner, 11-09: "a progress indicator at the very
        // top… a glow… OpenVibe looking"); Boost's own moves draw the same bar (route-transition.js). Listening on the
        // window, after the page's own handlers: a click a page or Boost took (defaultPrevented) draws nothing here.
        if (typeof root.addEventListener !== 'function') return;
        root.addEventListener('click', (e) => {
            if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target && e.target.closest && e.target.closest('a[href]');
            if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
            let u; try { u = new URL(a.href, root.location.href); } catch { return; }
            const here = root.location;
            if (!/^https?:$/.test(u.protocol) || (u.origin === here.origin && u.pathname === here.pathname && u.search === here.search)) return;
            let b = document.getElementById('ovnav-leave');
            if (!b) { b = document.createElement('div'); b.id = 'ovnav-leave'; b.className = 'ovrt-bar'; b.setAttribute('aria-hidden', 'true'); document.body.appendChild(b); }
            b.classList.remove('is-done'); void b.offsetWidth; b.classList.add('is-run');
        });
        // Back from the next page (the browser's page cache): the bar is gone.
        root.addEventListener('pageshow', () => { const b = document.getElementById('ovnav-leave'); if (b) b.classList.remove('is-run'); });
    }
    // The menu on a place ('chats' | 'vibe' | 'code' | 'agent'); opts.task marks an agent's step and brings it into view.
    function openDock(tab, opts) { loadDock(() => { root.OpenVibeDock.mount(dockOpts()); root.OpenVibeDock.open(Object.assign({ tab }, opts || {})); }); }
    // Ask your agent (4.135.0): Vibe opens with the question in its box; signed out, sign in first.
    function askAgent(text) {
        if (!_config.token || _config.dock === false) { const u = resolveLoginHref(currentHost(), pageHref()); if (u) location.href = u; return; }
        loadDock(() => { root.OpenVibeDock.mount(dockOpts()); root.OpenVibeDock.ask({ text }); });
    }
    if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('click', (e) => { const b = e.target && e.target.closest && e.target.closest('[data-ov-ask]'); if (!b) return; e.preventDefault(); askAgent(b.getAttribute('data-ov-ask') || ''); });

    /** Custom sections for the user menu: [{ label, items: [{ label, icon, href, id, elId, hidden, danger, value, onClick }] }]. */
    function sectionsHTML(sections) {
        return (Array.isArray(sections) ? sections : []).filter(sec => sec && Array.isArray(sec.items) && sec.items.length).map(sec =>
            `<div class="ud-sec"${sec.id ? ` data-sec-id="${escapeAttr(sec.id)}"` : ''}${sec.hidden ? ' hidden' : ''}>${sec.label ? `<div class="ud-label">${escapeAttr(sec.label)}</div>` : ''}${sec.items.map(menuItemHTML).join('')}</div><div class="sep"></div>`).join('');
    }
    const sectionItems = (sections) => (Array.isArray(sections) ? sections : []).reduce((o, sec) => o.concat((sec && sec.items) || []), []);

    // What this person opens from the menu, counted on this device (no request, nothing leaves the browser): the grid
    // puts their most used first once a place has been opened twice; until then the site's own order stands.
    const USE_KEY = 'ov-menu-use';
    const useKey = (item) => String(item.id || item.href || item.label || '').slice(0, 80);
    function useCounts() { try { return JSON.parse(localStorage.getItem(USE_KEY) || '{}') || {}; } catch { return {}; } }
    function countUse(key) {
        if (!key) return;
        try { const c = useCounts(); c[key] = Math.min(9999, (Number(c[key]) || 0) + 1); const keys = Object.keys(c); if (keys.length > 60) keys.sort((x, y) => c[x] - c[y]).slice(0, keys.length - 60).forEach((k) => delete c[k]); localStorage.setItem(USE_KEY, JSON.stringify(c)); } catch { /* private mode */ }
    }
    function byUse(items) {
        const c = useCounts(), n = (it) => { const v = Number(c[useKey(it)]) || 0; return v >= 2 ? v : 0; };
        return items.map((it, i) => [it, i]).sort((x, y) => (x[0].hidden ? 1 : 0) - (y[0].hidden ? 1 : 0) || n(y[0]) - n(x[0]) || x[1] - y[1]).map(([it]) => it);
    }
    /** One place in the account menu's grid: an icon over a short name (item.short, else its label). */
    function tileHTML(item) {
        const attrs = ` class="ud-tile${item.danger ? ' danger' : ''}" data-use="${escapeAttr(useKey(item))}" title="${escapeAttr(item.label)}"${item.id ? ` data-menu-id="${escapeAttr(item.id)}"` : ''}${item.elId ? ` id="${escapeAttr(item.elId)}"` : ''}${item.hidden ? ' hidden' : ''}${item.mark ? ` ${item.mark}` : ''}`;
        const inner = `<span class="icon">${item.drawn || navIcon(item.icon || 'fa-circle-info')}</span><span class="ud-tl">${escapeAttr(item.short || item.label)}</span>${item.value !== undefined ? `<b class="ud-val">${escapeAttr(item.value)}</b>` : ''}`;
        return item.href ? `<a href="${escapeAttr(item.href)}"${attrs}${item.external ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>` : `<button type="button"${attrs}>${inner}</button>`;
    }

    function menuItemHTML(item) {
        if (!item) return '';
        if (item.sep) return '<div class="sep"></div>';
        const icon = item.drawn ? `<span class="icon">${item.drawn}</span>` : item.icon ? `<span class="icon">${navIcon(item.icon)}</span>` : '<span class="icon"></span>';
        const cls = item.danger ? ' class="danger"' : '';
        const id = `${item.id ? ` data-menu-id="${escapeAttr(item.id)}"` : ''}${item.elId ? ` id="${escapeAttr(item.elId)}"` : ''}${item.hidden ? ' hidden' : ''} data-use="${escapeAttr(useKey(item))}"${item.mark ? ` ${item.mark}` : ''}`;
        const val = item.value !== undefined ? `<b class="ud-val">${escapeAttr(item.value)}</b>` : '';
        if (item.href) return `<a href="${escapeAttr(item.href)}"${cls}${id}${item.external ? ' target="_blank" rel="noopener"' : ''}>${icon} ${escapeAttr(item.label)}${val}</a>`;
        return `<button type="button"${cls}${id}>${icon} ${escapeAttr(item.label)}${val}</button>`;
    }

    function bindMenuItems(container, items) {
        for (const item of items) {
            if (!item || !item.id || typeof item.onClick !== 'function') continue;
            container.querySelector(`[data-menu-id="${item.id}"]`)?.addEventListener('click', (e) => { if (!item.href) e.preventDefault(); const r = item.onClick(e); if (r === false) e.preventDefault(); if (item.keepOpen !== true) container.closest('.openvibe-navbar-dropdown')?.classList.remove('open'); });
        }
    }

    /** One top-level link. Supports { label, href, icon, id, elId, page, hidden, external, dot, dotId,
        featured, children: [...] }. featured: true draws it as the site's one accent pill (4.117.0). */
    function linkHTML(l, inDrawer) {
        const attrs = `${l.id ? ` data-link-id="${escapeAttr(l.id)}"` : ''}${l.elId ? ` id="${escapeAttr((inDrawer ? 'drawer-' : '') + l.elId)}"` : ''}${l.page ? ` data-page="${escapeAttr(l.page)}"` : ''}${l.hidden ? ' hidden' : ''}${l.external ? ' target="_blank" rel="noopener"' : ''}`;
        const kids = Array.isArray(l.children) ? l.children.filter(Boolean) : [];
        const inner = `${l.icon ? `<span class="icon">${navIcon(l.icon)}</span>` : ''}<span class="ovnav-l">${escapeAttr(l.label)}</span>${l.dot !== undefined ? `<span class="ovnav-dot"${l.dotId && !inDrawer ? ` id="${escapeAttr(l.dotId)}"` : ''}${l.dot ? '' : ' hidden'}></span>` : ''}`;
        const a = `<a href="${escapeAttr(l.href || '#')}" class="ovnav-link${l.active ? ' active' : ''}${l.featured ? ' ovnav-link--featured' : ''}"${attrs}>${inner}${kids.length && !inDrawer ? '<svg class="ovnav-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 9.5l5.5 5.5l5.5-5.5"/></svg>' : ''}</a>`;
        if (!kids.length) return a;
        const menu = kids.map(k => `<a href="${escapeAttr(k.href || '#')}" class="ovnav-link ovnav-sublink"${k.id ? ` data-link-id="${escapeAttr(k.id)}"` : ''}${k.hidden ? ' hidden' : ''}>${k.icon ? `<span class="icon">${navIcon(k.icon)}</span>` : ''}<span class="ovnav-l">${escapeAttr(k.label)}</span></a>`).join('');
        return inDrawer ? a + menu : `<div class="ovnav-dd"${l.hidden ? ' hidden' : ''}>${a.replace('<a ', '<a aria-haspopup="menu" ')}<div class="ovnav-dd-menu" role="menu">${menu}</div></div>`;
    }
    /** 4.119.0: a featured link with an icon keeps a button on the phone's bar. */
    function featuredPhoneHTML(links) {
        const f = (links || []).find(l => l && l.featured && !l.hidden && l.icon);
        if (!f) return '';
        return `<a class="ovnav-featured-phone${f.active ? ' active' : ''}" href="${escapeAttr(f.href || '#')}" aria-label="${escapeAttr(f.label)}" title="${escapeAttr(f.label)}"${f.active ? ' aria-current="page"' : ''}>${navIcon(f.icon)}</a>`;
    }
    const flatLinks = (list) => list.reduce((out, l) => out.concat([l], Array.isArray(l.children) ? l.children : []), []);

    /** The drawer's order: a featured link leads the menu (the phone's first entry), the rest keep theirs. */
    function drawerOrder(list) {
        const items = (list || []).filter(Boolean);
        return items.filter(l => l.featured && !l.hidden).concat(items.filter(l => !(l.featured && !l.hidden)));
    }

    function currentLinks() {
        const list = _runtimeLinks || _config.links || linksFor(_config.service);
        const path = (typeof location !== 'undefined' && location.pathname) || _config.serverPath || '/';
        const activePage = _activePage;
        return list.map((l) => Object.assign({}, l, { active: l.active !== undefined ? l.active : (activePage ? l.page === activePage : (l.href === path && path !== '/')) }));
    }

    let _activePage = null;   // setActive(): single-page apps tell the navbar where they are
    const SERVICE_LINKS = {
        live: [
            { label: 'Watch', href: '/' },
            { label: 'Chat', href: '/chat' },
            { label: 'VODs', href: '/vods' },
            { label: 'Game', href: '/game' },
        ],
        tools: [
            { label: 'Home', href: '/' },
        ],
        games: [
            { label: 'Play', href: '/game' },
            { label: 'Canvas', href: '/canvas' },
            { label: 'Leaderboard', href: '/leaderboard' },
        ],
        media: [
            { label: 'Home', href: '/' },
            { label: 'Network', href: 'https://openvibe.network' },
            { label: 'Live', href: 'https://openvibe.live' },
            { label: 'Tools', href: 'https://openvibe.tools' },
        ],
        network: [
            { label: 'Home', href: '/' },
            { label: 'My Account', href: '/my' },
            { label: 'Themes', href: '/themes' },
        ],
        maps: [
            { label: 'Map', href: '/' },
            { label: 'Camps', href: '/camps' },
        ],
        food: [
            { label: 'Food Banks', href: '/' },
            { label: 'Meal Plan', href: '/#meal-plan' },
        ],
        img: [
            { label: 'Convert', href: 'https://convert.openvibe.tools' },
            { label: 'Compress', href: 'https://compress.openvibe.tools' },
            { label: 'Resize', href: 'https://resize.openvibe.tools' },
            { label: 'Crop', href: 'https://crop.openvibe.tools' },
        ],
        yt: [
            { label: 'Download', href: '/' },
        ],
        audio: [
            { label: 'Convert', href: 'https://audio.openvibe.tools' },
            { label: 'Trim', href: 'https://trim.openvibe.tools' },
            { label: 'Pitch', href: 'https://pitch.openvibe.tools' },
            { label: 'Reverb', href: 'https://reverb.openvibe.tools' },
        ],
        text: [
            { label: 'Fancy', href: 'https://fancy.openvibe.tools' },
            { label: 'Zalgo', href: 'https://zalgo.openvibe.tools' },
            { label: 'ASCII', href: 'https://ascii.openvibe.tools' },
            { label: 'Symbols', href: 'https://symbols.openvibe.tools' },
        ],
        logo: [
            { label: 'Title', href: 'https://title.openvibe.tools' },
            { label: 'Wordmark', href: 'https://wordmark.openvibe.tools' },
            { label: 'Badge', href: 'https://badge.openvibe.tools' },
            { label: 'Thumbnail', href: 'https://thumbnail.openvibe.tools' },
        ],
        docs: [
            { label: 'Merge', href: 'https://mergepdf.openvibe.tools' },
            { label: 'Split', href: 'https://splitpdf.openvibe.tools' },
            { label: 'Compress', href: 'https://compresspdf.openvibe.tools' },
            { label: 'Images to PDF', href: 'https://image2pdf.openvibe.tools' },
        ],
        net: [
            { label: 'Lookup', href: 'https://lookup.openvibe.tools' },
            { label: 'My IP', href: 'https://myip.openvibe.tools' },
            { label: 'DNS', href: 'https://dns.openvibe.tools' },
            { label: 'Ping', href: 'https://ping.openvibe.tools' },
            { label: 'SSL', href: 'https://ssl.openvibe.tools' },
        ],
        dev: [
            { label: 'JSON', href: 'https://json.openvibe.tools' },
            { label: 'Base64', href: 'https://base64.openvibe.tools' },
            { label: 'JWT', href: 'https://jwt.openvibe.tools' },
            { label: 'Regex', href: 'https://regex.openvibe.tools' },
            { label: 'Diff', href: 'https://diff.openvibe.tools' },
        ],
    };

    // The server shell calls this same table so its HTML matches the browser defaults.
    function linksFor(service) {
        return (SERVICE_LINKS[service] || []).map(link => ({ ...link }));
    }

    // Accounts seen here (no tokens).
    const SEEN_KEY = 'openvibe_seen_accounts';
    function readList(key) { try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
    function getAccounts() {
        const ids = new Set();
        return readList('openvibe_accounts').concat(readList(SEEN_KEY)).filter((a) => {
            if (!a || a.id == null || ids.has(String(a.id))) return false;
            ids.add(String(a.id));
            return true;
        });
    }
    function rememberAccount(u) {
        if (!u || u.is_anon || u.id == null || !u.username) return;
        try {
            const seen = readList(SEEN_KEY).filter((a) => a && String(a.id) !== String(u.id));
            // §Z.3: the subject too, so the name wears its effect when it is drawn again later.
            seen.unshift({ id: u.id, username: u.username, display_name: ovAccountLabel(u), identity_version: u.identity_version, avatar_url: u.avatar_url || null, subject: subjectOf(u) });
            localStorage.setItem(SEEN_KEY, JSON.stringify(seen.slice(0, 10)));
        } catch { /* storage unavailable */ }
    }
    function signInBack() {
        if (onNetworkDomain()) return pageHref();
        try { return new URL(resolveLoginHref(currentHost(), pageHref()), window.location.href).toString(); }
        catch { return pageHref(); }
    }
    function switchHref(account) {
        const q = new URLSearchParams({ switch_to: String(account.id), return: signInBack() });
        if (account.username) q.set('login_hint', String(account.username));
        return `${_config.apiBase}/login?${q.toString()}`;
    }
    function addAccountHref() {
        return `${_config.apiBase}/login?${new URLSearchParams({ add_account: '1', return: signInBack() }).toString()}`;
    }

    // ─── SSO auth resolution ───────────────────────────────────
    // ov_token is host-only on openvibe.network and Domain=.openvibe.tools on the tools (CONTRACTS.md). The tools'
    // apex owns the OAuth client (/auth/*); its subdomains only read the cookie, so sign-in/out goes through the apex.
    // Order: the cookie, localStorage, the page's token, then config.sessionUrl.
    const TOOLS_APEX = 'openvibe.tools';
    const TOKEN_KEY = 'ov_token';

    function currentHost() {
        return (typeof location !== 'undefined' && location.hostname) || _config.serverHost || '';
    }

    function onToolsDomain(host) {
        const h = host !== undefined ? host : currentHost();
        return h === TOOLS_APEX || h.endsWith('.' + TOOLS_APEX);
    }

    function onNetworkDomain(host) {
        const h = host !== undefined ? host : currentHost();
        try { return h !== '' && h === new URL(_config.apiBase).hostname; } catch { return false; }
    }

    function parseCookieToken(cookieStr) {
        const m = String(cookieStr || '').match(/(?:^|;\s*)ov_token=([^;]*)/);
        if (!m || !m[1]) return null;
        try { return decodeURIComponent(m[1]); } catch { return m[1]; }
    }

    function getCookieToken() {
        if (typeof document === 'undefined') return null;
        return parseCookieToken(document.cookie);
    }

    function getStoredToken() {
        try { return localStorage.getItem(TOKEN_KEY) || null; } catch { return null; }
    }

    function resolveToken() {
        return getCookieToken() || getStoredToken() || _config.token || null;
    }

    /** Where "Sign In" goes on this host. */
    function resolveLoginHref(host, returnUrl) {
        if (_config.loginUrl) return fillUrl(_config.loginUrl, returnUrl);
        if (onToolsDomain(host)) {
            // *.openvibe.tools signs in through the gateway apex (its OAuth state; ov_token on Domain=.openvibe.tools).
            return `https://${TOOLS_APEX}/auth/login?next=${encodeURIComponent(returnUrl)}`;
        }
        if (onNetworkDomain(host)) return `/login?return=${encodeURIComponent(returnUrl)}`;
        return `${_config.apiBase}/login?return=${encodeURIComponent(returnUrl)}`;
    }

    function setAuthCookie(token) {
        if (typeof document === 'undefined') return;
        const maxAge = 24 * 60 * 60; // matches the 24h access JWT
        if (onToolsDomain()) {
            document.cookie = `ov_token=${token};path=/;max-age=${maxAge};domain=.${TOOLS_APEX};SameSite=Lax;Secure`;
        } else {
            const secure = (typeof location !== 'undefined' && location.protocol === 'https:') ? ';Secure' : '';
            document.cookie = `ov_token=${token};path=/;max-age=${maxAge};SameSite=Lax${secure}`;
        }
    }

    // The composer's unsent drafts (ov-composer.js keeps them per account): a sign-out or another account drops them all.
    function dropDrafts() {
        try { for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.startsWith('ov:draft:')) localStorage.removeItem(k); } } catch { /* storage unavailable */ }
    }
    function clearAuthState() {
        dropDrafts();
        if (typeof document !== 'undefined') {
            document.cookie = 'ov_token=;path=/;max-age=0;SameSite=Lax';
            if (onToolsDomain()) {
                document.cookie = `ov_token=;path=/;max-age=0;domain=.${TOOLS_APEX};SameSite=Lax`;
            }
        }
        try {
            localStorage.removeItem(TOKEN_KEY);
            localStorage.removeItem('openvibe_anon_token');
            localStorage.removeItem('openvibe_active_account');
        } catch { /* storage unavailable */ }
    }

    // This browser's recent searches (search.js) do not show to whoever uses it next.
    function forgetSearches() { try { localStorage.removeItem('ov_search_recent'); } catch { /* */ } }
    function finishSignOut() {
        clearAuthState();
        _config.user = null;
        _config.token = null;
        try { root.OpenVibeSSO && root.OpenVibeSSO.preventSilent(); } catch { /* */ }
        try { localStorage.setItem('ov_sso_hint', 'guest'); } catch { /* */ }
        forgetSearches();
        // A video that came along (mini.js, here or from another site) does not outlast the session.
        try { if (root.OpenVibeMini) root.OpenVibeMini.close(); else sessionStorage.removeItem('ov-mini'); } catch { /* */ }
    }

    let networkLogoutPending = false;
    async function signOutOnNetwork() {
        if (networkLogoutPending) return;
        networkLogoutPending = true;
        const next = window.location.pathname + window.location.search;
        // Stay on the current page until Network confirms it cleared the HttpOnly SSO cookie.
        let dialog = document.getElementById('ovnav-network-signout');
        if (!dialog) {
            dialog = document.createElement('dialog');
            dialog.id = 'ovnav-network-signout';
            dialog.setAttribute('aria-label', 'Sign out of Network');
            const message = document.createElement('p');
            message.setAttribute('role', 'status');
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Try again';
            retry.addEventListener('click', () => { void signOutOnNetwork(); });
            const close = document.createElement('button');
            close.type = 'button';
            close.textContent = 'Close';
            close.addEventListener('click', () => dialog.close());
            dialog.addEventListener('cancel', (e) => { if (networkLogoutPending) e.preventDefault(); });
            dialog.addEventListener('close', () => dialog.remove());
            dialog.append(message, retry, close);
            document.body.appendChild(dialog);
        }
        const [message, retry, close] = dialog.children;
        message.textContent = 'Signing out of Network…';
        retry.hidden = close.hidden = true;
        if (!dialog.open) dialog.showModal();

        const controller = new AbortController();
        const deadline = setTimeout(() => controller.abort(), 8000);
        try {
            const res = await ovFetch('/api/auth/logout', {
                method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
                redirect: 'error', signal: controller.signal,
            });
            if (!res.ok || (await res.json())?.ok !== true) throw new Error('Sign-out not confirmed');
        } catch {
            networkLogoutPending = false;
            message.textContent = 'Could not confirm sign-out. Try again.';
            retry.hidden = close.hidden = false;
            retry.focus();
            return;
        } finally { clearTimeout(deadline); }

        _userEpoch++;
        finishSignOut();
        try {
            localStorage.removeItem('openvibe_accounts');
            localStorage.removeItem('openvibe_anon_tokens');
            localStorage.removeItem('ov_live_now'); localStorage.removeItem('ov_live_cover');
        } catch { /* storage unavailable */ }
        // The existing fanout makes a best-effort pass through the configured sites in this browser.
        window.location.replace(`/sso/fanout?action=logout&next=${encodeURIComponent(next)}`);
    }

    function persistToken(token) {
        try { localStorage.setItem(TOKEN_KEY, token); } catch { /* storage unavailable */ }
        setAuthCookie(token);
    }

    /** GET {apiBase}/api/auth/me with the Bearer token. */
    async function fetchMe(token) {
        try {
            const res = await ovFetch(`${_config.apiBase}/api/auth/me`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) {
                const data = await res.json();
                // Network slides a session: a token past its expiry (within the grace) is accepted and renewed, and the
                // new one comes back in X-OV-Token. Keep it (4.260.0; the owner, 11-15: "Still see no chat messages":
                // the bar kept the expired token, Network kept accepting it, and every other site refused it).
                let renewed = null;
                try { renewed = res.headers.get('X-OV-Token'); } catch { renewed = null; }
                return { ok: true, user: (data && (data.user || data)) || null, renewed: renewed && renewed !== token && /^[A-Za-z0-9._-]{20,8192}$/.test(renewed) ? renewed : null };
            }
            return { ok: false, unauthorized: res.status === 401 || res.status === 403 };
        } catch {
            return { ok: false, unauthorized: false };
        }
    }

    /** loginUrl/logoutUrl templates: {url} = the full return URL, {path} = its path + query (for sites that only accept local next=). */
    function fillUrl(template, returnUrl) {
        const full = returnUrl || (typeof location !== 'undefined' ? pageHref() : '/');
        let path = '/';
        try { const u = new URL(full, typeof location !== 'undefined' ? location.href : 'https://openvibe.network/'); path = u.pathname + u.search; } catch { /* */ }
        return String(template).replace('{url}', encodeURIComponent(full)).replace('{path}', encodeURIComponent(path));
    }

    /** Same-origin session refresh — mounted by the tools gateway (POST /auth/refresh). */
    async function gatewayRefresh() {
        try {
            const res = await ovFetch('/auth/refresh', { method: 'POST', credentials: 'same-origin' });
            if (!res.ok) return null;
            const data = await res.json();
            return data && data.token ? data : null;
        } catch { return null; }
    }

    /** Network-side refresh — accepts tokens expired up to 7 days ago (grace). */
    async function networkRefresh(token) {
        try {
            const res = await ovFetch(`${_config.apiBase}/api/auth/refresh`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) return null;
            const data = await res.json();
            return data && data.token ? data : null;
        } catch { return null; }
    }

    /**
     * A product refused the token (4.260.0; the owner, 11-15: "All my chat messages disappeared": a Network deploy came
     * as the menu's token ran out, and Chat refused the old one): one renewal for everyone asking at once, the tools
     * gateway first on its hosts, then the Network's grace refresh. → the new token, or null (signed out for real).
     */
    let renewing = null;
    async function renewToken() {
        if (renewing) return renewing;
        renewing = (async () => {
            const old = _config.token;
            if (!old) return null;
            let n = onToolsDomain() ? await gatewayRefresh() : null;
            if (!n || !n.token) n = await networkRefresh(old);
            if (!n || !n.token) return null;
            persistToken(n.token);
            _config.token = n.token;
            return n.token;
        })();
        try { return await renewing; } finally { setTimeout(() => { renewing = null; }, 4000); }
    }

    /**
     * Resolve the signed-in user from the shared SSO state.
     * With a token: validate it against the Network. If it is rejected, make
     * ONE refresh attempt (same-origin gateway refresh first on tools hosts,
     * then the Network's grace refresh) before giving up — never leave a
     * stale "Sign In" when a recoverable session exists.
     */
    async function resolveSessionUser() {
        const token = resolveToken();
        if (token) {
            const me = await fetchMe(token);
            if (me.ok && me.user && me.renewed) { persistToken(me.renewed); return { user: me.user, token: me.renewed }; }
            if (me.ok && me.user) return { user: me.user, token };
            if (me.unauthorized) {
                if (onToolsDomain()) {
                    const r = await gatewayRefresh();
                    if (r) {
                        const user = r.user || (await fetchMe(r.token)).user;
                        if (user) { persistToken(r.token); return { user, token: r.token }; }
                    }
                }
                const n = await networkRefresh(token);
                if (n) {
                    const user = n.user || (await fetchMe(n.token)).user;
                    if (user) { persistToken(n.token); return { user, token: n.token }; }
                }
                // A stored token nobody accepts any more: drop it, so it cannot keep hiding a
                // good session (the site's own below, or the next sign-in).
                try { if (localStorage.getItem('ov_token') === token) localStorage.removeItem('ov_token'); } catch { /* */ }
            }
            if (!_config.sessionUrl) return null;
        }
        // No usable token — ask the page's own session endpoint if it has one (a site with a
        // server-side session, such as openvibe.blog, knows who is signed in even when this
        // browser's stored token is stale or was never shared with the page).
        if (_config.sessionUrl) {
            try {
                const res = await ovFetch(_config.sessionUrl, { credentials: 'include' });
                if (res.ok) {
                    const data = await res.json();
                    const user = (data && (data.user || data)) || null;
                    if (user && (user.username || user.id)) {
                        let token = data && data.token || null;
                        // Sites with HTTP-only access cookies expose a verified access token through a
                        // same-origin, no-store endpoint for the Dock and the notification bell.
                        if (!token && _config.tokenUrl) {
                            try {
                                const tokenRes = await ovFetch(_config.tokenUrl, { credentials: 'same-origin', cache: 'no-store' });
                                if (tokenRes.ok) token = (await tokenRes.json()).token || null;
                            } catch { /* the account menu still works without the Dock */ }
                        }
                        return { user, token };
                    }
                }
            } catch { /* signed out */ }
        }
        return null;
    }

    let _authInFlight = null;
    let _userEpoch = 0;   // a lookup begun before an explicit account change is stale
    let _hintPainted = false, _hintSettled = false;

    /** The hint the site's own server set (a sign-out writes 'guest' here), as opposed to one this script kept. */
    function cookieHint() {
        const m = (typeof document !== 'undefined' ? document.cookie : '').match(/(?:^|;\s*)ov_sso_hint=([^;]*)/);
        return m ? m[1] : null;
    }
    function ssoHint() {
        const m = (typeof document !== 'undefined' ? document.cookie : '').match(/(?:^|;\s*)ov_sso_hint=([^;]*)/);
        if (m) return m[1];
        try { return localStorage.getItem('ov_sso_hint'); } catch { return null; }
    }

    /**
     * The first paint, before the session check: a hint that this browser signed in here. It is not
     * authorization and carries no token; only the account's own name may ride along (account:<name>).
     */
    function hintUser() {
        let raw = ssoHint() || '';
        try { raw = decodeURIComponent(raw); } catch { /* as written */ }
        const m = /^account(?::(.{1,64}))?$/.exec(raw);
        if (!m) return null;
        let name = (m[1] || '').replace(/^@/, '');
        return { is_anon: false, username: /^[A-Za-z0-9_.-]{1,64}$/.test(name) ? name : '', __ssoHint: true };
    }

    /** One silent sign-in per tab, only after an earlier sign-in here (never after 'guest', never for bots): silent=1. */
    let _ssoClientLoading = null;
    function loadSsoClient() {
        if (root.OpenVibeSSO) return Promise.resolve(root.OpenVibeSSO);
        if (_ssoClientLoading) return _ssoClientLoading;
        _ssoClientLoading = new Promise((resolve) => {
            const sc = document.createElement('script'); sc.async = true; sc.src = siblingV('sso-client.js');
            sc.onload = () => resolve(root.OpenVibeSSO || null); sc.onerror = () => resolve(null);
            document.head.appendChild(sc);
        });
        return _ssoClientLoading;
    }

    /** Signed in here: cross-site links carry the session along (see sso-client.js). */
    function enableHandoff() {
        loadSsoClient().then((sso) => { try { sso && sso.handoffLinks({ signedIn: !!_config.user && !_config.user.is_anon }); } catch { /* */ } });
    }

    // This page's address for a server: a video handed over from another site (mini.js, #ov-mini=…) stays in the browser,
    // also when the bar runs before mini.js has taken it off (a deferred navbar.js, mini.js later in the page, or a page
    // of the named site without mini.js). Every return address the bar hands out goes through here: the sign-in link it
    // draws, Ask your agent signed out, signInBack, loginUrl/logoutUrl ({url}, {path}), the tools sign-out, the history.
    function pageHref() {
        try { const u = new URL(location.href); if (/^#ov-mini=/.test(u.hash)) u.hash = ''; return u.href; } catch { return location.href; }
    }

    function silentLoginNow() {
        const url = String(_config.silentLogin).replace('{url}', encodeURIComponent(pageHref()));
        location.replace(url);
        return true;
    }

    /**
     * Use a top-level prompt=none round trip so Network's session is first-party even when
     * third-party cookies are blocked. An iframe's negative answer cannot distinguish a guest
     * from a signed-in person in those browsers, and first-use FedCM needs interaction.
     * At most once per tab per 10 minutes; never after a sign-out ('guest'); never for bots.
     * The SDK returns guests with sso=none instead of showing an interactive login page.
     */
    function maybeSilentLogin() {
        if (!_config.silentLogin || typeof location === 'undefined' || (ovNetworkQuiet() && ovNetworkUrl(_config.apiBase) !== _config.apiBase)) return false;
        // A sign-out here (the 'guest' cookie) is final. A round trip that once found no session (the 'guest' kept in
        // storage: a visit before signing in) is not: arriving from another OpenVibe site, where the person may well be
        // signed in now, earns one quiet round trip (11-14, the owner: openvibe.tours showed Sign in though every other
        // site had them signed in). The 10-minute limit below still holds.
        if (cookieHint() === 'guest') return false;
        if (ssoHint() === 'guest' && !fromOpenVibe()) return false;
        if (/bot|crawl|spider|slurp|headless/i.test(navigator.userAgent || '')) return false;
        if (/[?&]sso=none\b/.test(location.search)) return false;
        try {
            const last = +sessionStorage.getItem('ov_silent_sso_at') || 0;
            if (Date.now() - last < 10 * 60 * 1000) return false;
            sessionStorage.setItem('ov_silent_sso_at', String(Date.now()));
        } catch { return false; }
        // The top-level round trip sees Network's session even where third-party cookies are blocked (phones), but it
        // costs a redirect. Take it when there is a reason to think this person has one: this site signed them in
        // before ('account'), or they came here from another OpenVibe site (the owner, 11-08: signed in to the network,
        // opened openvibe.link from the menu, saw Sign In). A first visit from a search engine keeps the quiet iframe
        // check and FedCM instead, and Sign in is one tap.
        if (ssoHint() === 'account' || fromOpenVibe()) return silentLoginNow();
        checkNetworkSession().then((state) => {
            if (state && state.signedIn) return silentLoginNow();
            if (_config.fedcm === false) return;
            loadSsoClient().then(async (sso) => {
                if (!sso || !sso.fedcmAvailable()) return;
                const r = await sso.fedcm({ apiBase: _config.apiBase, fedcmLogin: _config.fedcmLogin || undefined, mediation: _config.fedcm === 'silent' ? 'silent' : 'optional' });
                if (r && r.ok) { try { sessionStorage.removeItem('ov_silent_sso_at'); } catch { /* */ } location.reload(); }
            });
        });
        return false;
    }
    /** This page was opened from another OpenVibe site (its referrer's host is first-party, and not this one). */
    function fromOpenVibe() {
        try {
            const r = new URL(document.referrer);
            return r.protocol === 'https:' && r.hostname !== location.hostname && /(^|\.)(openvibe\.[a-z]+|open\.shoes|openre\.stream)$/.test(r.hostname);
        } catch { return false; }
    }

    /** Ask the network (hidden iframe + postMessage) whether this browser is signed in there. */
    function checkNetworkSession(timeoutMs = 4000) {
        if (ovNetworkQuiet() && ovNetworkUrl(_config.apiBase) !== _config.apiBase) return Promise.resolve(null);
        return new Promise((resolve) => {
            let done = false, frame = null, timer = null;
            const finish = (v) => { if (done) return; done = true; clearTimeout(timer); window.removeEventListener('message', onMsg); try { frame?.remove(); } catch { /* */ } resolve(v); };
            const onMsg = (e) => {
                if (e.origin !== _config.apiBase || !e.data || e.data.type !== 'ov-sso') return;
                finish({ signedIn: !!e.data.signedIn, username: e.data.username || null });
            };
            try {
                window.addEventListener('message', onMsg);
                frame = document.createElement('iframe');
                frame.setAttribute('aria-hidden', 'true'); frame.setAttribute('tabindex', '-1');
                frame.style.cssText = 'position:absolute;width:0;height:0;border:0;opacity:0;pointer-events:none';
                frame.src = `${_config.apiBase}/sso/check?origin=${encodeURIComponent(location.origin)}`;
                (document.body || document.documentElement).appendChild(frame);
                timer = setTimeout(() => finish(null), timeoutMs);
            } catch { finish(null); }
        });
    }

    function recordHistory() {
        const h = _config.history;
        if (!h || !_config.user || _config.user.is_anon) return;
        const rec = Object.assign({ url: pageHref(), title: document.title, service: resolveBrand().tld }, h);
        const H = root.OpenVibeHistory;
        if (H && typeof H.record === 'function') { H.record(rec, { token: _config.token, apiBase: _config.apiBase }); return; }
        if (!document.getElementById('ov-history-loader')) {
            const sc = document.createElement('script'); sc.id = 'ov-history-loader'; sc.async = true;
            sc.src = siblingV('history.js');
            sc.onload = () => { try { root.OpenVibeHistory.record(rec, { token: _config.token, apiBase: _config.apiBase }); } catch { /* */ } };
            document.head.appendChild(sc);
        } else {
            document.getElementById('ov-history-loader').addEventListener('load', () => { try { root.OpenVibeHistory.record(rec, { token: _config.token, apiBase: _config.apiBase }); } catch { /* */ } });
        }
    }

    let _questGuideStarted = false;
    function startQuestGuide() {
        if (_questGuideStarted || !_config.token || !root.location || !/[?&]qstep=/.test(root.location.search || '')) return;
        _questGuideStarted = true;
        const script = document.createElement('script');
        script.src = siblingV('guide.js');
        script.onload = () => {
            if (!root.OpenVibeQuestGuide) return;
            void root.OpenVibeQuestGuide.startFromLocation({ load: async (id) => {
                try {
                    const response = await ovFetch(`https://openvibe.quest/api/v1/quests/today/steps/${encodeURIComponent(id)}`, {
                        headers: { Authorization: `Bearer ${_config.token}` }, credentials: 'omit',
                    });
                    return response.ok ? response.json() : null;
                } catch { return null; }
            } });
        };
        document.head.appendChild(script);
    }

    /**
     * 4.292.0 (the owner, 11-17: "The history tab no longer loads"): an access token lives an hour, and nothing renewed
     * the bar's copy while a page stayed open, so History, the feed, the home screen and the bell all asked the Network
     * with a token it refused. Just after the token expires (a refused token is what renews it, resolveSessionUser) the
     * bar asks its session again; a tab that comes back to the front does so at once when its token has lapsed (a
     * phone's background tab sleeps its timers). A site that signs people in itself (auth: 'external', Live) renews its
     * own and hands it over with init().
     */
    let _tokenTimer = null;
    function tokenExpiry(tok) {
        try {
            const part = String(tok || '').split('.')[1];
            const j = part ? JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) : null;
            return j && Number(j.exp) > 0 ? Number(j.exp) * 1000 : 0;
        } catch { return 0; }
    }
    function planTokenRefresh() {
        if (typeof document === 'undefined') return;
        clearTimeout(_tokenTimer);
        if (_config.auth === 'external' || !_config.user || typeof _config.token !== 'string') return;
        const exp = tokenExpiry(_config.token);
        if (!exp) return;
        _tokenTimer = setTimeout(() => { refreshAuthState(); }, Math.min(Math.max(5000, exp - Date.now() + 2000), 2147483000));
    }
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || _config.auth === 'external' || !_config.user || typeof _config.token !== 'string') return;
            const exp = tokenExpiry(_config.token);
            if (exp && exp < Date.now() + 5000) refreshAuthState();
        });
    }

    // Rotate tokens normally, but never revert a successful edit when a delayed session still
    // carries an older JWT spelling. Only retain presentation fields for the same subject.
    function sessionPerson(u) {
        if (!u) return null;
        const current = _config.user;
        const newer = current && ovNewSpelling(subjectOf(u), u.identity_version, {
            subject_id: subjectOf(current), username: current.username,
            display_name: current.display_name, identity_version: current.identity_version,
        });
        return newer ? { ...u, ...newer } : u.display_name === undefined ? u : { ...u, display_name: ovAccountLabel(u) };
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('ov:username-changed', ({ detail }) => {
            const current = _config.user;
            const next = ovNewSpelling(subjectOf(current), current?.identity_version, detail);
            if (!next) return;
            _config.user = { ...current, ...next };
            rememberAccount(_config.user);
            if (_navEl) render();
        });
    }

    function refreshAuthState() {
        if (_authInFlight) return _authInFlight;
        const epoch = _userEpoch;
        const flight = resolveSessionUser()
            .then((session) => {
                if (_authInFlight === flight) _authInFlight = null;
                if (epoch !== _userEpoch) return _config.user || null;
                if (session && session.user) {
                    _config.user = sessionPerson(session.user);
                    if (session.token) _config.token = session.token;
                    planTokenRefresh();
                    render();
                    recordHistory();
                    enableHandoff();
                    startQuestGuide();
                } else {
                    const navigating = maybeSilentLogin();
                    // The hint was only a first paint: no session behind it, so draw the guest bar.
                    if (_hintPainted && !navigating) { _hintPainted = false; _hintSettled = true; render(); }
                }
                try {
                    document.dispatchEvent(new CustomEvent('openvibe-navbar-auth', {
                        detail: { user: session ? _config.user : null, token: session ? session.token : null },
                    }));
                } catch { /* non-DOM environment */ }
                return session ? _config.user : null;
            })
            .catch(() => { if (_authInFlight === flight) _authInFlight = null; return null; });
        _authInFlight = flight;
        return flight;
    }

    function escapeAttr(value) {
        return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    }
    function escapeHtml(value) {
        return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function getAvatarInitial(user) {
        const source = ovAccountLabel(user) || 'O';
        return String(source).trim().charAt(0).toUpperCase() || 'O';
    }

    function makeAvatarPlaceholder(user, size = 64) {
        const initial = getAvatarInitial(user);
        const bg = user?.profile_color || '#3b82f6';
        const svg = `
            <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
                <rect width="100%" height="100%" rx="${Math.round(size / 2)}" fill="${bg}"/>
                <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="${Math.round(size * 0.42)}" font-weight="700" fill="#ffffff">${initial}</text>
            </svg>`;
        return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg.replace(/\s+/g, ' ').trim())}`;
    }

    // The account's picture now: the subject form (/avatar/u/<subject>) wherever the data
    // carries the subject, the username form only as fallback -- a subject-only actor has
    // no username to fall back to, and a mutable username must never be the primary key.
    function currentAvatarUrl(user, size) {
        if (!user || user.is_anon || user.id === 'anon') return null;
        const network = /(^|\.)openvibe\.network$/.test(currentHost()) ? '' : 'https://openvibe.network';
        const subject = subjectOf(user);
        if (subject) return ovNetworkUrl(`${network}/avatar/u/${subject}?s=${size}`);
        if (!user.username) return null;
        return ovNetworkUrl(`${network}/avatar/${encodeURIComponent(user.username)}?s=${size}`);
    }

    function avatarSrc(user, size = 64) {
        const url = user?.avatar_url;
        if (/^https:\/\/openvibe\.media\/o\/med_\w+$/.test(url || '')) return `${url}?w=${size}&fmt=webp`;
        if (/^https:\/\/openvibe\.media\//.test(url || '')) return url;
        return currentAvatarUrl(user, size) || makeAvatarPlaceholder(user, size);
    }

    function avatarImg(user, size = 64, className = 'openvibe-navbar-avatar', id = '') {
        const fallback = makeAvatarPlaceholder(user, size);
        const src = avatarSrc(user, size);
        const current = currentAvatarUrl(user, size);
        const retry = current && current !== src ? ` data-retry-src="${escapeAttr(current)}"` : '';
        const idAttr = id ? ` id="${escapeAttr(id)}"` : '';
        const alt = escapeAttr(ovAccountLabel(user) || 'Avatar');
        // Item 124: an account the session says has no picture (or whose picture breaks) wears its name's drawing where
        // faces is 'names'. Never a first-paint hint's account: it does not say whether there is a picture.
        const who = namesOn() && user?.username && !user.__ssoHint && 'avatar_url' in user ? ` data-ov-who="${escapeAttr(user.username)}"` : '';
        if (who) faceWho.set(user.username, user);
        return `<img class="${escapeAttr(className)}" src="${escapeAttr(src)}"${retry}${who} data-fallback-src="${escapeAttr(fallback)}" alt="${alt}"${idAttr} width="${escapeAttr(size)}" height="${escapeAttr(size)}" decoding="async">`;
    }

    // A picture that does not load: the current one once (data-retry-src), then the initial (or its drawing, item 124).
    function attachAvatarFallbacks(rootEl) {
        rootEl?.querySelectorAll('img[data-fallback-src]').forEach((img) => {
            const who = faceWho.get(img.dataset.ovWho), face = (broken) => who && root.OV.face(img, who, faceSize(img), broken);
            const onError = () => {
                const retry = img.dataset.retrySrc;
                if (retry) { delete img.dataset.retrySrc; img.src = retry; return; }
                img.removeEventListener('error', onError);
                const fallback = img.dataset.fallbackSrc;
                if (fallback && img.src !== fallback) img.src = fallback;
                face(true);
            };
            img.addEventListener('error', onError);
            if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) onError();
            if (who && !who.avatar_url) face(false);
        });
    }

    // Wallet balances fold into one pill and refresh when the tab returns.
    const WALLET_CHIPS = [
        { id: 'coins', icon: 'fa-coins', tone: 'gold', label: 'OpenCoins', title: 'Open Wallet' },
        { id: 'vibes', icon: 'fa-wallet', tone: 'green', label: 'Vibes', title: 'Open Wallet' },
        { id: 'balance', icon: 'fa-wallet', label: 'Vibes', title: 'Open Wallet' },
    ];
    let _walletFor = null, _walletAt = 0, _walletWatch = false, _walletData = null, _walletScript = null;
    const walletKey = (u) => `${u.subject || u.id || u.username || ''}:${_config.token || ''}`;
    function walletAmount(b) {
        const n = Number(b.amount) / Math.pow(10, b.scale || 0);
        return b.currency === 'USD' ? new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(n)
            : n.toLocaleString(undefined, { minimumFractionDigits: b.scale || 0, maximumFractionDigits: b.scale || 0 });
    }
    // Vibes ARE the account balance (D13; the owner 12-10: "merged vibes and account balance into one which acts more like
    // account balance while being called vibes"): Vibes lead the pill for everyone signed in, at zero too, the way a bank
    // shows a balance, and OpenCoins follow when the person has some. Before 4.392.0 the largest number led, so 160,774
    // OpenCoins hid the money. Billing's second pot (`balance`) is never shown: nobody has one (12-10: no usd_credit
    // account in production) and AI spends Vibes (Billing #409).
    function walletOrder(data) {
        if (!data || !data.balances) return ['vibes'];
        const has = (id) => !!data.balances[id];
        const coins = has('coins') && Number(data.balances.coins.amount) > 0;
        const order = (has('vibes') ? ['vibes'] : []).concat(has('coins') && (coins || !has('vibes')) ? ['coins'] : []);
        return order;
    }
    function syncWalletChips() {
        if (!_config.wallet) return;
        const u = _config.user;
        let chips = (_config.chips || []).filter((c) => !(c && (c.__wallet || ['coins', 'vibes', 'balance'].includes(c.id))));
        // false: unreadable, nothing kept: no chips, never a "…" that stays.
        const data = u && !u.is_anon && _walletFor === walletKey(u) ? _walletData : null;
        if (u && !u.is_anon && data !== false) {
            chips = walletOrder(data).map((id) => Object.assign({}, WALLET_CHIPS.find((w) => w.id === id), {
                __wallet: true, value: data ? walletAmount(data.balances[id]) : '…', hidden: false, onClick: openWallet,
            })).concat(chips);
        }
        _config.chips = chips;
    }
    async function openWallet(opts) {   // opts.note: why it opened (shown at the top, read with the wallet's name)
        if (!_config.user || _config.user.is_anon) return;
        if (!root.OpenVibeWallet) {
            if (!_walletScript) _walletScript = new Promise((resolve, reject) => {
                const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = siblingV('ov-wallet.css'); document.head.appendChild(css);
                const js = document.createElement('script'); js.src = siblingV('ov-wallet.js'); js.onload = resolve;
                js.onerror = () => { _walletScript = null; css.remove(); js.remove(); reject(new Error('Wallet could not load')); }; document.head.appendChild(js);
            });
            try { await _walletScript; } catch { if (_walletScript === null) root.location.assign('https://openvibe.network/wallet'); return; }
        }
        return root.OpenVibeWallet.open({ getToken: () => _config.token || null, cookieSession: !_config.token, frameBase: _config.frameBase || 'https://openvibe.network/api/frame',
            note: opts && typeof opts.note === 'string' ? opts.note : '',
            onWallet: (data) => { if (!_config.user) return; _walletFor = walletKey(_config.user); _walletData = data; _walletAt = Date.now(); if (_navEl) render(); } });
    }
    function loadWalletChips() {
        const u = _config.user;
        if (!_config.wallet || !u || u.is_anon || typeof fetch !== 'function') return;
        const key = walletKey(u), token = _config.token || null;
        if (_walletFor === key && Date.now() - _walletAt < 60000) return;
        if (_walletFor !== key) _walletData = null;
        _walletFor = key; _walletAt = Date.now();
        if (!_walletWatch && typeof document !== 'undefined' && document.addEventListener) {
            _walletWatch = true;
            document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { loadWalletChips(); loadUnread(); } });
        }
        const same = () => _config.user === u && (_config.token || null) === token;
        const failed = () => { if (!same() || _walletData) return; _walletData = false; if (_navEl) render(); };
        ovFetch(`${(_config.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '')}/wallet/api/v1/me/wallet`,
            token ? { headers: { Authorization: `Bearer ${token}` }, credentials: 'omit' } : { credentials: 'include' })
            .then(async (r) => { if (!r.ok) return failed(); const data = await r.json(); if (!same()) return;
                _walletData = data; if (_navEl) render();
                (root.OpenVibePurse?.catchUp || (v => root.__ovPursePending = v))({ frameBase: _config.frameBase || 'https://openvibe.network/api/frame', token, user: u.subject || u.id, streamer: _config.purse?.streamer, valid: same });
            }).catch(failed);
    }

    // §Z.2 (11-13): one viewer model, read by the menu, every site's own nav, mods and apps (OV.viewer()). It says who
    // is looking (a guest; a member, streamer, mod or admin; the owner), how long this visit has run and on what device.
    // It is written on <html data-ov-viewer="guest|member|staff|owner" data-ov-rank="…"> so CSS can adapt, and
    // `openvibe-viewer` fires on window when it changes. Nothing in it leaves the page.
    const VIEWER_RANKS = { user: 'member', streamer: 'streamer', global_mod: 'mod', admin: 'admin' };
    const _pageAt = Date.now();
    let _viewerKey = '';
    function visitStart() {
        try {
            let t = Number(root.sessionStorage.getItem('ov.visit.t0'));
            if (!t) { t = _pageAt; root.sessionStorage.setItem('ov.visit.t0', String(t)); }
            return t;
        } catch { return _pageAt; }
    }
    function viewer() {
        const u = _config.user || null;
        const caps = (u && u.capabilities) || {};
        const rank = u ? (VIEWER_RANKS[u.role] || 'member') : 'guest';
        const owner = !!(u && (u.is_owner || caps.is_owner)); // Network's /api/auth/me says is_owner on the user
        const staff = owner || rank === 'mod' || rank === 'admin';
        const mm = (q) => { try { return !!(root.matchMedia && root.matchMedia(q).matches); } catch { return false; } };
        const set = typeof document !== 'undefined' && document.documentElement && document.documentElement.getAttribute('data-ov-motion');
        const t0 = visitStart();
        return {
            signedIn: !!u, rank, staff, owner,
            // The usr_ subject, as GET /api/v1/viewer gives it; never a site's own numeric id.
            id: (u && [u.subject_id, u.subject, u.id].find((x) => /^usr_/.test(String(x || '')))) || null, username: (u && u.username) || null,
            visit: { startedAt: new Date(t0).toISOString(), minutes: Math.max(0, Math.floor((Date.now() - t0) / 60000)) },
            device: {
                phone: mm('(max-width: 640px)') && mm('(pointer: coarse)'), touch: mm('(pointer: coarse)'),
                installed: mm('(display-mode: standalone)'),
                motion: set === 'off' || set === 'reduced' ? set : (mm('(prefers-reduced-motion: reduce)') ? 'reduced' : 'full'),
            },
        };
    }
    function syncViewer() {
        if (typeof document === 'undefined') return;
        const v = viewer();
        const tag = v.owner ? 'owner' : v.staff ? 'staff' : v.signedIn ? 'member' : 'guest';
        const html = document.documentElement;
        if (!html) return;
        if (html.getAttribute('data-ov-viewer') !== tag) html.setAttribute('data-ov-viewer', tag);
        if (html.getAttribute('data-ov-rank') !== v.rank) html.setAttribute('data-ov-rank', v.rank);
        // The name too (12-27): a person without a usr_ subject is told apart by it, so one such account after another is
        // a change (the composer's drafts and settings follow this event).
        const key = `${tag}|${v.rank}|${v.id || ''}|${v.username || ''}`;
        if (key === _viewerKey) return;
        _viewerKey = key;
        try { root.dispatchEvent(new CustomEvent('openvibe-viewer', { detail: v })); } catch { /* */ }
    }

    function navbarMarkup(brand, links, u, loginHref) {
        return `
            ${brandHTML(brand)}
            <div class="openvibe-navbar-links">
                ${links.filter(l => !l.more).map(l => linkHTML(l, false)).join('')}${links.filter(l => l.more && !l.hidden).map(l => `<span class="ovnav-mi">${linkHTML(l, false)}</span>`).join('')}${links.some(l => l.more && !l.hidden) ? linkHTML({ id: 'ovnav-more', label: 'More', href: '#', children: links.filter(l => l.more) }, false) : ''}
                ${networkLinksHTML(links)}
                ${u && u.role === 'admin' && _config.adminLink !== false && !flatLinks(links).some(l => l.id === 'admin') ? `<a href="https://openvibe.network/admin">${navIcon('fa-shield-halved')} Admin</a>` : ''}
            </div>
            <div class="openvibe-navbar-spacer"></div>
            <div class="openvibe-navbar-right">
                ${u ? chipsHTML(_config.chips) + chipsAllHTML(_config.chips) : ''}
                ${featuredPhoneHTML(links)}
                ${links.length ? `<button type="button" class="ovnav-burger ovnav-orb" id="openvibe-burger" aria-label="Menu: this site, search and every OpenVibe site" data-ov-tip="Menu" data-ov-tip-sub="This site, search, every OpenVibe site" aria-haspopup="dialog" aria-expanded="false">${orbSVG(30, false, 'm')}</button>` : ''}
                ${u ? `<span class="ovnav-avatar-wrap">${avatarImg(u, 64, 'openvibe-navbar-avatar', 'openvibe-avatar-btn')}<b class="ovnav-avatar-count" hidden></b></span>` :
                    `<a class="openvibe-navbar-login" id="openvibe-login-btn" href="${escapeAttr(loginHref)}" aria-label="Sign in" data-ov-tip="Sign in"><svg class="ovsi" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle class="ovsi-o" cx="12" cy="12" r="11"/><g class="ovsi-p"><circle cx="12" cy="8.8" r="3.2"/><path d="M5.900 18.400c1.100-2.700 3.300-4.100 6.100-4.100s5 1.400 6.100 4.100"/></g><path class="ovsi-a" d="M5.500 12h8.500M11 8.500l3.500 3.500-3.500 3.500M15.500 6.500h2.500v11h-2.500"/></svg></a>`}
            </div>
            ${links.length ? `<div class="ovnav-drawer" id="openvibe-drawer" role="menu">${drawerOrder(links).map(l => linkHTML(l, true)).join('')}<div class="ovnav-drawer-net">${networkLinksHTML(links, true)}</div>${u ? '' : '<div class="ovnav-display" hidden></div>'}</div>` : ''}
        `;
    }

    // What a bar shows, without its drawings (an icon is a placeholder on the server and an SVG from a warm cache).
    function barKey(markup, brand, links) {
        const s = JSON.stringify([String(markup).replace(/<svg\b[\s\S]*?<\/svg>|<i\b[^>]*><\/i>/g, ''), brand, links,
            (_config.chips || []).map(c => c && [c.id, c.icon, c.label, c.value, c.tone, c.title, !!c.hidden])]);
        let h = 2166136261;
        for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
        return (h >>> 0).toString(36) + '-' + s.length.toString(36);
    }

    let _navSig = '';
    let _navContentSig = '';
    function render() {
        const waiting = serverNavWhileLoading();
        if (waiting) return waiting;
        syncViewer();
        syncWalletChips();
        // A site may put state classes on the bar (Live's transparent hero mode). A re-render must not lose them.
        let carried = []; try { carried = Array.from((_navEl && _navEl.classList) || []).filter(c => c !== 'openvibe-navbar'); } catch { carried = []; }
        // 4.250.0 (plan §AB.30; the owner: "loads multiple times and then jumps around … the logo will glitch"): the old
        // bar stays until the new one is known to differ; the same bar is never drawn twice, and a new one keeps the mark.
        const oldNav = _navEl;
        const svc = _config.service;
        const brand = resolveBrand();
        const links = currentLinks();

        // With the hint saying account, the bar starts in the signed-in shape (a neutral avatar, the
        // account's name only when the hint carries it). refreshAuthState replaces or clears it.
        const hinted = !_config.user && !_hintSettled && _config.auth !== 'external' ? hintUser() : null;
        if (hinted) _hintPainted = true;
        const u = _config.user || hinted;
        rememberAccount(u);
        // Signed in (search.js's own test: a person and a token, not a hint), this browser's signed-out searches go: they
        // may be someone else's, and would show again to whoever is next once this session ends without a sign-out.
        if (_config.user && _config.token && !_config.user.is_anon) forgetSearches();
        const accounts = getAccounts();
        const isAnon = u && u.is_anon;
        const loginHref = resolveLoginHref(currentHost(), pageHref());
        const switcher = !!root.OpenVibeAccountSwitcher;   // in place on openvibe.network
        // A printed bar is taken over only when it shows what this render would draw (who is signed in, the chips, the
        // links); another one is replaced like any old bar, so its controls and listeners always match.
        const markup = navbarMarkup(brand, links, u, loginHref), key = barKey(markup, brand, links);
        const printed = oldNav ? null : serverNavbar();
        const printedNav = printed?.getAttribute?.('data-ov-hydrate') === key ? printed : null;
        const nav = printedNav || document.createElement('nav');
        nav.className = 'openvibe-navbar';
        carried.forEach(c => { try { nav.classList.add(c); } catch { /* */ } });
        if (typeof nav.setAttribute === 'function') { nav.setAttribute('data-compact', _config.compact || 'auto'); nav.setAttribute('data-service', svc); }
        // A bar that follows a printed one keeps its first-paint look (and the same geometry) until navbar.css is here.
        if (!printedNav && (printed || oldNav)?.hasAttribute?.('data-ov-hydrate')) nav.setAttribute('data-ov-hydrate', key);

        // The OV brand mark is a drop-in (mounts every .ov-mark); never a second copy of a page's own tag.
        if (!window.__ovMark && !document.getElementById('ov-mark-loader') && !(document.querySelector && document.querySelector('script[src*="/ov-mark.js"]'))) {
            try { const sc = document.createElement('script'); sc.id = 'ov-mark-loader'; sc.src = siblingV('ov-mark.js'); sc.async = true; document.head.appendChild(sc); } catch { /* */ }
        }
        // The network's own icons in place of Font Awesome's (ov-glyphs.js, L32) on a page that uses Font Awesome: now,
        // or the first time the page's own script adds one (L54 K4: a page with no icon at first pays nothing).
        loadCompat();
        if (_config.glyphs !== false) watchGlyphs(); watchMarkup(); avatarRescue(); watchScrollers(); if (_config.forms !== false) { watchForms(); watchTrending(); watchRings(); } if (_config.agents !== false) watchAgents();
        if (!root.__ovShareClick) { root.__ovShareClick = true; document.addEventListener('click', shareClick); }
        watchOverlays(); warmLinks();
        if (!printedNav) nav.innerHTML = markup;
        else { const own = handNow(); if (own !== HAND) dealHand(nav, own); }   // a server printed the first three: it knows nobody's own
        if (_config.glyphs !== false && /data-ov-icon|fa-solid/.test(nav.innerHTML)) loadGlyphs(true);
        if (_iconCacheDirty) storeIconCache();
        if (_config.className) String(_config.className).split(/\s+/).filter(Boolean).forEach(c => nav.classList.add(c));
        // The account panel is built after this check. A capitalization edit does not change
        // the canonical handle or account ID, but its visible label still needs to repaint.
        const accountKey = (a) => [a.id, subjectOf(a), a.username, ovAccountLabel(a), a.avatar_url, Boolean(a.is_anon), a.anon_number];
        const sig = JSON.stringify([markup, u && [accountKey(u), u.role], accounts.map(accountKey), _config.className || '']);
        // The icon cache can change its SVG paths after preload. That changes markup without changing
        // the bar's content; keep the server node and its original glyphs in place while the rest is the same.
        const contentSig = JSON.stringify([key, u && [accountKey(u), u.role], accounts.map(accountKey), _config.className || '']);
        if (oldNav && oldNav.isConnected && oldNav.hasAttribute('data-ov-hydrate') && contentSig === _navContentSig) return oldNav;
        if (oldNav && oldNav.isConnected && sig === _navSig) return oldNav;   // the same bar: nothing to redraw, nothing jumps
        _navSig = sig;
        _navContentSig = contentSig;
        const replaced = oldNav || (printed !== nav ? printed : null);
        if (replaced) {
            // The mark ov-mark.js already drew (and whose entrance already played) moves into the new bar unchanged.
            try {
                const was = replaced.querySelector('.openvibe-navbar-brand .ov-mark[data-ov]'), now = nav.querySelector('.openvibe-navbar-brand .ov-mark');
                if (was && now && typeof now.replaceWith === 'function' && was.getAttribute('data-variant') === now.getAttribute('data-variant') && was.getAttribute('data-size') === now.getAttribute('data-size')) now.replaceWith(was);
            } catch { /* a fresh mark then */ }
            if (oldNav && typeof oldNav.remove === 'function') oldNav.remove();
        }
        if (_renderAbort) { _renderAbort.abort(); _panelQueue.length = 0; }
        _renderAbort = typeof AbortController === 'function' ? new AbortController() : null;
        bindLinks(nav, links);
        hookSearch(nav);
        hookSwitcher(nav); hookPages(nav); hookSignIn(nav); hookFit(nav);
        tipWait();
        bindChips(nav);
        bindChipsAll(nav);
        queueIcons();
        queueFx();
        countView();
        // Pages that wire the bell themselves run right after init(); give them the first go.
        setTimeout(() => { mountNotifications(nav, u); mountDock(u); mountPresence(u); mountLiveMode(u); }, 0);

        // Dropdown
        if (u) {
            const dropdown = document.createElement('div');
            dropdown.className = 'openvibe-navbar-dropdown';
            dropdown.id = 'openvibe-user-dropdown';

            const otherAccounts = accounts.filter(a => isAnon ? !a.is_anon : String(a.id) !== String(u.id));
            // The avatar and name lead to the person's profile (an anonymous visitor's account page): people press them.
            const meHref = !isAnon && u.username ? `https://openvibe.network/@${encodeURIComponent(u.username)}` : 'https://openvibe.network/my';
            const menuCfg = _config.menu || {};
            const before = ((_config.menu && _config.menu.before) || []).concat(_runtimeMenu.before);
            const after = ((_config.menu && _config.menu.after) || []).concat(_runtimeMenu.after);
            // The bar shows the balances (a site's chips, or wallet: true): the menu does not repeat them.
            const barWallet = !!_config.wallet || (Array.isArray(_config.chips) && _config.chips.some(c => c && (c.id === 'coins' || c.id === 'vibes')));
            // §Z.2 (11-13): the rank comes from the viewer model. Admins and the owner get Admin (Network's panel, which only
            // admins may use); a global mod gets Moderation, Live's staff console (bans, chat logs: global_mod and up).
            const v = viewer();
            const admin = v.owner || v.rank === 'admin' || !!(u.capabilities && u.capabilities.admin_panel);
            const mod = !admin && v.rank === 'mod';

            const bell = _config.notifications !== false && !!_config.token && !isAnon;
            const places = before.concat(after).filter((it) => it && !it.sep).concat(menuCfg.defaults === false ? [] : [
                !isAnon && u.username ? { id: 'ov-channel', label: 'My channel', short: 'Channel', drawn: navIcon('fa-tower-broadcast'), href: subjectOf(u) ? 'https://openvibe.live/u/' + subjectOf(u) : `https://openvibe.live/@${encodeURIComponent(u.username)}` } : null,
                { id: 'ov-history', label: 'History', drawn: navIcon('fa-clock-rotate-left'), href: 'https://openvibe.network/my#history' },
                // What they saved on any site (ov-save.js, plan 10.1).
                !isAnon ? { id: 'ov-saved', label: 'Saved', drawn: navIcon('fa-star'), href: 'https://openvibe.network/saved' } : null,
                bell ? null : { id: 'ov-notifications', label: 'Notifications', short: 'Alerts', drawn: navIcon('fa-bell'), href: 'https://openvibe.network/my#notifications' },
                !isAnon ? { id: 'ov-ask', label: 'Ask Vibe', drawn: navIcon('fa-brain'), href: 'https://openvibe.chat/vibe', mark: 'data-ov-ask' } : null,
                !isAnon ? { id: 'ov-work', label: 'Work together', short: 'Work', drawn: navIcon('fa-people-group'), href: 'https://openvibe.chat/work', mark: 'data-ov-work' } : null,
                admin ? { id: 'ov-admin', label: 'Admin', drawn: navIcon('fa-shield-halved'), href: 'https://openvibe.network/admin' } : null,
                mod ? { id: 'ov-mod', label: 'Moderation', drawn: navIcon('fa-shield-halved'), href: 'https://openvibe.live/admin' } : null,
                !isAnon ? { id: 'ov-wallet', label: 'Wallet', drawn: navIcon('fa-wallet'), href: 'https://openvibe.network/my#wallet' } : null,
                !isAnon && u.username ? { id: 'ov-profile', label: 'Profile', drawn: navIcon('fa-id-card'), href: meHref } : null,
            ].filter(Boolean));
            _own = places.filter((p) => !/^ov-(hi|no|as|wo|do|wa|pr|sa)/.test(p.id || ''));
            const ranked = byUse(places), grid = ranked.slice(0, 8), more = ranked.slice(8);
            const others = otherAccounts.filter(a => switcher || !a.is_anon);
            const iconBtn = (cls, drawn, label, extra) => `<button type="button" class="ud-ib${cls}" title="${label}" aria-label="${label}"${extra || ''}><span class="icon">${drawn}</span></button>`;

            dropdown.innerHTML = `
                <div class="openvibe-navbar-dropdown-header">
                    <a class="ud-me" href="${escapeAttr(meHref)}" tabindex="-1" aria-hidden="true">${avatarImg(u, 72, '', '')}</a>
                    <div class="info">
                        <a class="name ud-me" href="${escapeAttr(meHref)}" title="${isAnon ? 'Your account' : 'Your profile'}"${subjectAttr(u)}>${escapeHtml(ovAccountLabel(u))}</a>
                        <div class="email">${isAnon ? `Anonymous #${u.anon_number || '?'}` : '@' + escapeHtml(u.username || '')}</div>
                        ${barWallet ? '' : menuCfg.headerChips ? `<div class="ud-chips">${chipsHTML(menuCfg.headerChips, 'ovnav-chip ovnav-chip--menu')}</div>` : '<div class="ud-wallet" id="openvibe-wallet" hidden></div><div class="ud-wallet ud-vibes" id="openvibe-vibes" hidden></div>'}
                    </div>
                    <div class="ud-hacts">
                        ${_config.accounts === false ? '' : `<a class="ud-hbtn add-account" id="openvibe-add-account" href="${escapeAttr(addAccountHref())}" title="Add another account" aria-label="Add another account"><span class="icon">${navIcon('fa-plus')}</span></a>`}
                        <a class="ud-hbtn" href="https://openvibe.network/my" title="Account &amp; settings" aria-label="Account &amp; settings"><span class="icon">${navIcon('fa-gear')}</span></a>
                        <button id="openvibe-logout-btn" type="button" class="ud-hbtn ud-out" title="Sign out" aria-label="Sign out"><span class="icon">${navIcon('fa-right-from-bracket')}</span></button>
                    </div>
                </div>
                ${_config.accounts === false || (!others.length && !switcher) ? '' : `<div class="openvibe-navbar-dropdown-accounts" role="group" aria-label="Switch account">
                    ${others.map(a => { const t = switcher ? 'div' : 'a'; return `<${t} class="account-item" ${switcher ? `data-account-id="${escapeAttr(String(a.id))}" role="button" tabindex="0"` : `href="${escapeAttr(switchHref(a))}"`} title="Switch to ${escapeAttr(ovAccountLabel(a) || '')}">${avatarImg(a, 48, '', '')}<span><span${subjectAttr(a)}>${escapeHtml(ovAccountLabel(a) || '')}</span>${a.is_anon ? ' (anon)' : ''}</span></${t}>`; }).join('')}
                    ${switcher && !isAnon ? `<div class="account-item ud-anon" data-account-id="anon" role="button" tabindex="0" title="Browse without your name"><span class="icon">${navIcon('fa-user-secret')}</span><span>Anonymous</span></div>` : ''}
                </div>`}
                <div class="openvibe-navbar-dropdown-menu">
                    ${grid.length ? `<div class="ud-grid">${grid.map(tileHTML).join('')}</div>` : ''}
                    ${more.length ? `<details class="ud-more"><summary><span class="icon">${navIcon('fa-chevron-down')}</span> More <span class="ud-n">${more.length}</span></summary>${more.map(menuItemHTML).join('')}</details>` : ''}
                    ${sectionsHTML(menuCfg.sections)}
                    <div class="ud-foot">
                        <div class="ud-scheme" role="group" aria-label="Light or dark" hidden>${iconBtn('', navIcon('fa-sun'), 'Light', ' data-ov-scheme="light" aria-pressed="false"')}${iconBtn('', navIcon('fa-moon'), 'Dark', ' data-ov-scheme="dark" aria-pressed="false"')}${iconBtn('', navIcon('fa-circle-half-stroke'), 'Auto: follow this device', ' data-ov-scheme="auto" aria-pressed="false"')}</div>
                        <a class="ud-ib ud-disp" href="https://openvibe.design/look" data-ov-look-open aria-expanded="false" title="Theme, text size, motion and icons" aria-label="Display settings"><span class="icon">${navIcon('fa-palette')}</span><span>Display</span></a>
                    </div>
                    <div class="ud-look" hidden></div>
                </div>
            `;
            dropdown.addEventListener('click', (e) => { const t = e.target.closest && e.target.closest('[data-use]'); if (t) countUse(t.getAttribute('data-use')); });
            // §Z.3: the names in the menu wear what their people wear (items.js; items.css).
            names(dropdown);
            // 4.188.0: not a popup under the picture. It rests in the bar, out of sight (so a site that looks for its
            // sign-out button or its own item still finds it), and the menu's You tab hosts it while the menu is open
            // (openSearch's account(); onClose brings it back).
            dropdown.classList.add('ovnav-account');
            nav.appendChild(dropdown);
            _accountEl = dropdown;
            bindMenuItems(dropdown, before.concat(after, sectionItems(menuCfg.sections)));
            bindChips(dropdown);
            if (typeof _config.onNavigate === 'function') dropdown.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (!a || e.defaultPrevented || a.target === '_blank' || e.metaKey || e.ctrlKey) return; const path = sitePath(a); if (path != null) { if (_config.onNavigate(path, e) === false) e.preventDefault(); dropdown.classList.remove('open'); } });
            bindDisplayRows(dropdown);
            bindLook(dropdown);

            // The picture opens the menu on You, where the account's things are (the selection for Ask Vibe is read on
            // pointerdown: the press can clear it).
            const avatarBtn = nav.querySelector('#openvibe-avatar-btn'); let sel = null;
            avatarBtn.addEventListener('pointerdown', () => { sel = selectedText(); });
            avatarBtn.addEventListener('click', () => {
                const ask = dropdown.querySelector('[data-ov-ask]'); if (ask) ask.href = askVibeHref(sel ?? selectedText()); sel = null;
                if (menuOpen() && root.OpenVibeSearch) { root.OpenVibeSearch.close(); return; }
                const active = document.querySelector('.ovs.is-open');
                if (active && active.querySelector('.ovs-starttabs [data-tab="you"][aria-selected="true"]')) root.OpenVibeSearch.close();
                else openSearch('', 'you', avatarBtn, 'notifications');
            });


            dropdown.querySelectorAll('[data-account-id]').forEach(el => {
                el.addEventListener('click', () => {
                    const id = el.dataset.accountId;
                    dropDrafts();
                    document.dispatchEvent(new CustomEvent('openvibe-switch-account', { detail: { accountId: id } }));
                    dropdown.classList.remove('open');
                });
            });

            dropdown.querySelector('#openvibe-logout-btn')?.addEventListener('click', () => {
                dropdown.classList.remove('open');
                forgetSearches();   // a site's own sign-out (onLogout) too
                if (_config.onLogout) { dropDrafts(); _config.onLogout(); }
                else if (!_config.logoutUrl && /^(www\.)?openvibe\.network$/i.test(currentHost())) {
                    void signOutOnNetwork();
                } else {
                    finishSignOut();
                    if (_config.logoutUrl) {
                        // The site ends its own server-side session too, then sends us back.
                        window.location.href = fillUrl(_config.logoutUrl, pageHref());
                    } else if (onToolsDomain()) {
                        // The gateway also clears the Domain=.openvibe.tools cookie
                        // and the httpOnly refresh cookie, then sends us back here.
                        window.location.href = `https://${TOOLS_APEX}/auth/logout?next=${encodeURIComponent(pageHref())}`;
                    } else {
                        window.location.reload();
                    }
                }
            });
        } else {
            nav.querySelector('#openvibe-login-btn')?.addEventListener('click', (event) => {
                if (!_config.onLogin) return;
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                _config.onLogin();
            });
        }

        // Insert into page — use navbar-mount placeholder if available, otherwise prepend to body
        const mount = document.getElementById('navbar-mount');
        const serverNav = serverNavbar();
        const previousFocus = document.activeElement;
        const focusedLink = previousFocus && serverNav?.contains(previousFocus) ? previousFocus.href : null;
        if (mount) {
            // Replace the crawlable server nav atomically; never leave duplicate landmarks.
            if (mount.firstElementChild === nav) { /* server markup is already in place */ }
            else if (mount.replaceChildren) mount.replaceChildren(nav);
            else { while (mount.firstChild) mount.removeChild(mount.firstChild); mount.appendChild(nav); }
        } else {
            // Behind the skip link, never in front of it (4.434.0; UI note #963: a re-render prepended the bar again, and
            // Skip to content became the 6th Tab on Connect's /privacy).
            const skip = document.body.firstElementChild && document.body.firstElementChild.classList.contains('ovnav-skip') ? document.body.firstElementChild : null;
            if (skip) skip.after(nav); else document.body.prepend(nav);
        }
        _navEl = nav;
        paintSlots();
        watchKeyboard();
        loadBottom();
        attachAvatarFallbacks(nav);
        hookTop();
        loadWalletChips();
        loadUnread();
        renderAppBar();
        if (focusedLink) {
            const matching = [...nav.querySelectorAll('a[href]')].find(link => link.href === focusedLink && link.getClientRects().length);
            (matching || nav.querySelector('#openvibe-burger') || nav.querySelector('a[href]'))?.focus({ preventScroll: true });
        }
        return nav;
    }

    // bottom.js: the visible viewport for the bar, the small player, the Dock's pill and the composer.
    let _bottomLoading = false;
    function loadBottom() {
        if (_bottomLoading || root.OpenVibeBottom) return;
        _bottomLoading = true;
        try { const sc = document.createElement('script'); sc.id = 'ovb-loader'; sc.src = siblingV('bottom.js'); sc.async = true; document.head.appendChild(sc); } catch { _bottomLoading = false; }
    }

    // ── The phone app bar (appbar.js, loaded only when the site sets appBar): its main places as a bottom tab bar ──
    let _appBarLoading = false;
    const rawLinks = () => _runtimeLinks || _config.links || linksFor(_config.service);

    // Search (search.js, loaded on first use). _config.search: false, or { owner, label, page }.
    let _searchLoading = false;
    // Who waits for the load under way (OpenVibeNavbar.toggleMenu's callers): each hears once, true when the menu opened,
    // false when search.js failed to load or to open, so a press during the load is answered by that load.
    let _searchAfter = [];
    const searchSettled = (ok) => { const w = _searchAfter; _searchAfter = []; for (const f of w) { try { f(ok); } catch { /* theirs */ } } };
    // Warm the menu (4.137.0): search.js by its hashed URL is cached for good, so fetching it early costs one download per
    // release. At idle after the page settles (not on Save-Data or 2G), and at once when a finger or pointer reaches the
    // burger or the orb; the first open then has nothing to wait for.
    let _menuWarm = false;
    // Run, not only fetched, once somebody is about to press (12-27): a pointer or the focus on the button, or a finger down.
    // search.js and the Apps (ov-home.js) then start before the press, and the first drawing already has them.
    let _menuScript = null;
    const menuScript = () => _menuScript || (_menuScript = new Promise((ok, no) => {
        if (root.OpenVibeSearch) { ok(); return; }
        const sc = document.createElement('script'); sc.src = siblingV('search.js'); sc.async = true;
        sc.onload = () => ok(); sc.onerror = () => { _menuScript = null; sc.remove(); no(new Error('search.js did not load')); };
        document.head.appendChild(sc);
    }));
    function runMenu() {
        if (typeof document === 'undefined') return;
        menuScript().catch(() => { /* the press tries again and says so */ });
        if (root.OpenVibeHome || document.getElementById('ov-home-loader')) return;
        const sc = document.createElement('script'); sc.id = 'ov-home-loader'; sc.src = siblingV('ov-home.js'); sc.async = true;
        sc.onerror = () => sc.remove();
        document.head.appendChild(sc);
    }
    function warmMenu() {
        if (_menuWarm || root.OpenVibeSearch || typeof document === 'undefined') return;
        _menuWarm = true;
        try { const l = document.createElement('link'); l.rel = 'prefetch'; l.as = 'script'; l.href = siblingV('search.js'); document.head.appendChild(l); } catch { /* */ }
        // 4.316.0 (the owner's phone, 11-18: "Opening Vibe…" for seconds): someone signed in also gets the menu's Vibe
        // (ov-session.js) ahead, by its hashed URL, so pressing Vibe has nothing left to download.
        if (_config && (_config.user || _config.token)) {
            try { const l = document.createElement('link'); l.rel = 'prefetch'; l.as = 'script'; l.href = siblingV('ov-session.js'); document.head.appendChild(l); } catch { /* */ }
        }
    }
    function warmMenuLater() {
        // Asked at idle, when it would fetch: Saver may be picked while it waits.
        const go = () => { if (!savingData(/(^|-)2g$/)) warmMenu(); };
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(go, { timeout: 8000 }); else setTimeout(go, 6000);
    }
    /** The OpenVibe menu (search.js, loaded on first use): search, every site and every tool. tab: 'you' | 'sites' | 'tools'. */
    function openSearch(q, tab, fromEl, section, door, extra, done) {
        if (typeof done === 'function') _searchAfter.push(done);
        // The orb that waves while the menu loads: the one pressed (the phone's menu button is an orb too, 4.148.0).
        // The visible one: on a desktop #openvibe-search-btn has no box (the burger is the menu's button there), and
        // anchoring to it put the menu at x=0 (4.464.0).
        const shown = (el) => !!(el && el.getBoundingClientRect && el.getBoundingClientRect().width > 0);
        const orb = (fromEl && fromEl.classList && fromEl.classList.contains('ovnav-orb') ? fromEl : null)
            || (_navEl && ['#openvibe-search-btn', '.ovnav-orb', '#openvibe-burger', '.ovnav-burger'].map((q) => _navEl.querySelector(q)).find(shown))
            || (_navEl && _navEl.querySelector('#openvibe-search-btn'));
        // The menu drops from the button that opened it when that button is in the bar (the orb, the burger, a bar link).
        // Anything else (a page's own "Feed" button, a link in a card) opens it at its home by the orb, never under a
        // page element on the other side of the screen (4.464.0, the owner: "it opens on the wrong side and is weird").
        const inBar = !!(fromEl && _navEl && _navEl.contains && _navEl.contains(fromEl));
        const from = (inBar ? fromEl : null) || orb;
        const anchor = () => {
            if (!_navEl || !from || !from.getBoundingClientRect) return null;
            const bar = _navEl.getBoundingClientRect(), at = from.getBoundingClientRect();
            return bar.bottom > 0 && bar.bottom < 200 ? { top: bar.bottom, left: at.left - 6, cx: at.left + at.width / 2, cy: at.top + at.height / 2 } : null;
        };
        const go = () => {
            if (orb) orb.classList.remove('is-busy');
            if (!root.OpenVibeSearch) return searchSettled(false);
            let ok = false;
            try { opened(); ok = true; } finally { searchSettled(ok); }
        };
        const opened = () => {
            if (_navEl) { _navEl.classList.remove('ovnav-hide'); navHidden(false); }
            root.OpenVibeSearch.open({ ...(extra || {}), service: _config.service, scope: Object.assign({ owner: _config.service }, _config.search || {}), links: flatLinks(rawLinks()), q, tab, from: fromEl || null, section, door,
                frame: OVFrame.get(), token: _config.token, apiBase: _config.apiBase, runsBase: dockBase(), user: _config.user, icons: (scope) => loadOvIcons(scope), anchor: anchor(), navIcon, sibling: siblingV,
                // Display (theme, text size, motion) at the menu's foot, drawn by the same controls the drawer had.
                display: (el) => { const box = document.createElement('div'); box.className = 'ovnav-display ovs-display'; el.appendChild(box); bindDisplayControls(box); },
                look: bindLook,
                dock: _config.dock !== false && _config.user && !_config.user.is_anon && _config.token ? (t) => openDock(t) : null,
                dockMore: (action) => { if (root.OpenVibeDock && root.OpenVibeDock.more) root.OpenVibeDock.more(action); },
                ask: (text) => { loadDock(() => { root.OpenVibeDock.mount(dockOpts()); root.OpenVibeDock.ask({ text }); }); },
                me: _accountEl ? { add: _config.accounts === false ? '' : addAccountHref(), out: () => { const b = _accountEl.querySelector('#openvibe-logout-btn'); if (b) b.click(); }, own: _own } : null,
                onClose: () => { if (fromEl) fromEl.setAttribute('aria-expanded', 'false'); if (_accountEl && _navEl && _accountEl.parentNode !== _navEl) _navEl.appendChild(_accountEl); const b = _navEl && _navEl.querySelector('#openvibe-search-btn'); if (b) b.setAttribute('aria-expanded', 'false'); const g = _navEl && _navEl.querySelector('#openvibe-burger'); if (g) g.setAttribute('aria-expanded', 'false'); } });
            // Opened with no button pressed (#ov-menu=feed, a script): the menu button on screen says it is open, not the
            // hidden one (on a computer #openvibe-search-btn has no box; a screen reader heard the burger still closed).
            const b = fromEl || orb; if (b) b.setAttribute('aria-expanded', 'true');
        };
        if (root.OpenVibeSearch) return go();
        if (_searchLoading) return;
        _searchLoading = true;
        if (orb) orb.classList.add('is-busy');
        menuScript().then(go, () => { _searchLoading = false; if (orb) orb.classList.remove('is-busy'); searchSettled(false); });
    }
    const menuOpen = () => !!(typeof document !== 'undefined' && document.querySelector && document.querySelector('.ovs.is-open'));

    // Every site: the menu on its first tab, scrolled to the sites, out of the menu button on screen.
    function openSwitcher() {
        if (menuOpen() && root.OpenVibeSearch) { root.OpenVibeSearch.close(); return; }
        if (statusDoor()) return;
        const orbs = _navEl && _navEl.querySelectorAll ? [..._navEl.querySelectorAll('#openvibe-burger.ovnav-orb, #openvibe-search-btn')] : [];
        openSearch('', 'sites', orbs.find((o) => o.getBoundingClientRect && o.getBoundingClientRect().width > 0) || null);
    }
    // A signed-in person's visit moves this site to the front of their Recent, at most once in 30 minutes, and never
    // under Global Privacy Control or Do Not Track (as the page-view beacon).
    let _visitSent = false;
    function recordVisit() {
        if (_visitSent || !_config.token || !_config.service || typeof fetch === 'undefined' || typeof navigator === 'undefined') return;
        if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
        _visitSent = true;
        const key = 'ov_sw_visit_' + _config.service;
        try { if (Date.now() - Number(localStorage.getItem(key) || 0) < 30 * 60000) return; localStorage.setItem(key, String(Date.now())); } catch { /* storage off: still record */ }
        ovFetch('https://openvibe.network/api/themes/me/sites/visit', { method: 'POST', headers: { Authorization: `Bearer ${_config.token}`, 'Content-Type': 'application/json' }, credentials: 'include', keepalive: true, body: JSON.stringify({ site: _config.service }) }).catch(() => {});
    }
    // The site's name opens its pages (ov-drop.js); with a modifier key it is a link.
    function hookPages(nav) {
        const a = nav.querySelector('#openvibe-brand-btn');
        if (!a) return;
        a.addEventListener('click', (e) => {
            e.preventDefault();
            const go = () => root.OVDrop && root.OVDrop.pages(a, flatLinks(rawLinks()), navIcon, _config.search === false ? null : { label: 'All OpenVibe sites', onClick: openSwitcher });
            if (root.OVDrop) return go();
            if (document.getElementById('ov-drop-loader')) return;
            const sc = document.createElement('script'); sc.id = 'ov-drop-loader'; sc.src = siblingV('ov-drop.js'); sc.async = true; sc.onload = go; document.head.appendChild(sc);
        });
    }
    function hookSignIn(nav) {
        const b = nav.querySelector('#openvibe-login-btn');
        if (!b || !b.classList || typeof b.addEventListener !== 'function') return;
        b.addEventListener('click', (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; b.classList.add('is-going'); setTimeout(() => b.classList.remove('is-going'), 6000); });
    }
    // Links leave from the end until the bar holds one row (they stay in the menu); the site's "More" leaves last.
    function fitLinks() {
        const nav = (this && this.nodeType === 1 ? this : null) || _navEl, box = nav && nav.querySelector && nav.querySelector('.openvibe-navbar-links');
        if (!box || !box.children || !nav.clientWidth) return;
        const kids = Array.from(box.children);
        kids.forEach((k) => k.classList.remove('ovnav-out'));
        const more = (k) => !!(k.querySelector && k.querySelector('[data-link-id="ovnav-more"]'));
        // Too wide: the bar, or the links in a box of their own that gave way instead (12-28: from 770 to 960 px Live's last
        // link lay under the buttons at the right).
        const over = () => nav.scrollWidth > nav.clientWidth + 1 || box.scrollWidth > box.clientWidth + 1;
        // A site's "More" links sit in the bar while they fit; only when they don't does "More" take them (4.463.0, the owner:
        // "if more only has 1 link why even put it under more, especially when there is this much space").
        const inline = kids.filter((k) => k.classList && k.classList.contains('ovnav-mi'));
        if (inline.length) {
            kids.filter(more).forEach((k) => k.classList.add('ovnav-out'));
            if (!over()) return;
            inline.forEach((k) => k.classList.add('ovnav-out'));
            kids.filter(more).forEach((k) => k.classList.remove('ovnav-out'));
        }
        const order = kids.filter((k) => !more(k) && !inline.includes(k)).reverse().concat(kids.filter(more));
        for (let i = 0; i < order.length && over(); i += 1) order[i].classList.add('ovnav-out');
    }
    let _fitWatch = null, _fitSeen = null;
    // 12-29: fitted in the Frame's read phase (it writes and reads only the bar's links, so later reads stay cheap), not as
    // the bar is drawn: there the first read restyled the whole page being built.
    // 12-30: a fit again (a resize, a change in the bar, the fonts) is in the Frame's read phase too, where the frame styles
    // the page anyway; from its own timer it styled and laid out the page once more. And document.fonts.ready is read
    // there: reading it makes Chrome style and lay out the page at once, which in the middle of the bar's first draw cost
    // a phone at 4x about 60 ms of a 230 ms task.
    function hookFit(nav) {
        const watch = typeof ResizeObserver === 'function' && typeof MutationObserver === 'function';
        let t = 0, fonts = !watch;
        const fit = () => OVFrame.measure('navbar-links', () => {
            fitLinks.call(nav);
            if (fonts || !nav.isConnected) return;
            fonts = true;
            if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(soon, () => {});
        });
        // A bar that was replaced asks nothing more: every bar's fit shares one key, so its late timer (a resize, the
        // fonts) would take the place of the new bar's fit in the frame, and the new bar would keep every link and overflow.
        const soon = () => { clearTimeout(t); t = setTimeout(() => { if (nav.isConnected !== false) fit(); }, 60); };
        fit();
        if (!watch) return;
        if (_fitWatch) { _fitWatch.disconnect(); _fitSeen.disconnect(); }
        _fitWatch = new ResizeObserver(soon); _fitWatch.observe(nav);
        _fitSeen = new MutationObserver((list) => { if (list.some((m) => !(m.target.closest && m.target.closest('.openvibe-navbar-links')))) soon(); });
        _fitSeen.observe(nav, { childList: true, subtree: true, characterData: true });
    }
    function hookSwitcher(nav) {
        const b = nav.querySelector('#openvibe-switch-btn, #openvibe-brand-btn');
        if (!b) return;
        if (b.id === 'openvibe-switch-btn') b.addEventListener('click', () => openSwitcher());
        for (const ev of ['pointerenter', 'touchstart', 'focus']) b.addEventListener(ev, () => { loadOvIcons(); OVFrame.get(); }, { once: true, passive: true });
        // Once the page is idle: the visit never competes with the first paint or the sign-in check.
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(() => recordVisit(), { timeout: 8000 });
        else setTimeout(recordVisit, 3000);
    }
    let _orbIntro = false;
    let _searchKeys = false;
    function hookSearch(nav) {
        const b = nav.querySelector('#openvibe-search-btn');
        if (b) {
            // An agent that needs the person opens the menu on Agents (the Dock's pill did, 4.220.0).
            b.addEventListener('click', () => { if (menuOpen() && root.OpenVibeSearch) root.OpenVibeSearch.close(); else if (!statusDoor()) openSearch(); });
            for (const ev of ['pointerenter', 'touchstart', 'focus']) b.addEventListener(ev, () => { loadOvIcons(); OVFrame.get(); }, { once: true, passive: true });
            if (menuOpen()) b.setAttribute('aria-expanded', 'true');
            // One ripple a tab, a moment after the first paint: here is the menu.
            let seen = _orbIntro; try { seen = seen || sessionStorage.getItem('ov-orb-intro') === '1'; sessionStorage.setItem('ov-orb-intro', '1'); } catch { /* */ }
            // The timers look the orb up when they fire: holding this one would keep a swapped-out bar alive (boost).
            const orbsNow = () => (_navEl && _navEl.querySelectorAll ? [..._navEl.querySelectorAll('#openvibe-search-btn, #openvibe-burger.ovnav-orb')] : []);
            if (!seen && b.classList) { _orbIntro = true; setTimeout(() => { orbsNow().forEach((o) => o.classList.add('ovo-intro')); setTimeout(() => { orbsNow().forEach((o) => o.classList.remove('ovo-intro')); }, 1100); }, 700); }
        }
        if (_searchKeys || _config.search === false || typeof document === 'undefined') return;
        _searchKeys = true;
        document.addEventListener('keydown', (e) => {
            const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
            if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K'))) { e.preventDefault(); openSearch('', undefined, null, null, null, { keys: true }); }
        });
    }
    function renderAppBar() {
        if (typeof document === 'undefined' || !document.body) return;
        const ab = root.OpenVibeAppBar;
        if (ab) { ab.render({ config: _config, links: rawLinks(), activePage: _activePage, nav: _navEl, navIcon, escapeAttr, escapeHtml, flatLinks }); return; }
        if (!_config.appBar || _appBarLoading) return;
        _appBarLoading = true;
        try { const sc = document.createElement('script'); sc.src = siblingV('appbar.js'); sc.async = true; sc.onload = () => renderAppBar(); document.head.appendChild(sc); } catch { /* no bar */ }
    }

    // The bar's at-the-top state (ovnav-top, see injectStyles), on every render and scroll. One window listener pair for
    // the page's life, a frame at most per update; --ovnav-real-h is the bar's height for overlay pages.
    // 4.347.0: everything is read first and written after, in the frame. Read while a page was still being built (the
    // navbar's first render), scrollY and the bar's style forced a layout of the whole page that the next frame did
    // again: a live channel on a phone at 4x CPU spent ~150 ms of a 300 ms task there (11-28). A new bar carries the old
    // one's classes, and a first one starts at the top (a page being built has not scrolled), so it is right before the
    // frame that checks it.
    // 12-29: it reads in the Frame's read phase (OpenVibeFrame.measure) and answers its writes.
    let _topHooked = false, _lastY = 0;
    function syncTop() {
        const nav = _navEl;
        if (!nav) return null;
        const y = root.scrollY || (document.documentElement && document.documentElement.scrollTop) || 0;
        const fixed = root.getComputedStyle && root.getComputedStyle(nav).position === 'fixed';
        const h = fixed ? 0 : (nav.offsetHeight || 52);
        // Phones: away while reading down, back on the first scroll up; never with one of its menus open or focus in it.
        let hide = null;
        if (_config.autoHide !== false) {
            const phone = !!(root.matchMedia && root.matchMedia('(max-width: 760px)').matches);
            const busy = !!(_navEl.querySelector('.open, [aria-expanded="true"]') || (document.body && document.body.classList.contains('ov-panel-open')) || menuOpen()
                || (document.activeElement && document.activeElement !== document.body && _navEl.contains(document.activeElement)));
            const dy = y - _lastY;
            if (!phone || y < 90 || busy) hide = false;
            else if (dy > 10) hide = true;
            else if (dy < -6) hide = false;
        }
        _lastY = y;
        return () => {
            nav.classList.toggle('ovnav-top', y <= 4);
            if (hide !== null) { nav.classList.toggle('ovnav-hide', hide); navHidden(hide); }
            // A fixed bar (a site that positions it itself, like Live) takes no room, so an overlay page needs no pull-up.
            const de = document.documentElement;
            if (de && de.style && (typeof de.style.getPropertyValue !== 'function' || de.style.getPropertyValue('--ovnav-real-h') !== `${h}px`)) de.style.setProperty('--ovnav-real-h', `${h}px`);
        };
    }
    // html.ov-nav-hidden mirrors the bar's ovnav-hide for page styles (kit.css's --ovk-top), so no page rule needs
    // a :has() rule on html for it (4.347.0).
    function navHidden(on) {
        const de = typeof document !== 'undefined' && document.documentElement;
        if (de && de.classList && de.classList.contains('ov-nav-hidden') !== !!on) de.classList.toggle('ov-nav-hidden', !!on);
    }
    function syncTopSoon() { OVFrame.measure('navbar-top', syncTop); }
    function hookTop() {
        // The first bar starts at the top; a re-rendered one carried the old one's state (render's carried classes).
        if (_navEl && !_topHooked && _navEl.classList) _navEl.classList.toggle('ovnav-top', _lastY <= 4);
        syncTopSoon();
        if (_topHooked || typeof root.addEventListener !== 'function') return;
        _topHooked = true;
        root.addEventListener('scroll', syncTopSoon, { passive: true });
        root.addEventListener('resize', syncTopSoon, { passive: true });
    }

    // The page a link leads to is this page, or this page sits under it (/tasks marks /tasks/42; / marks only /).
    const leadsHere = (href, path) => {
        let p = null;
        try { p = new URL(href, location.href); } catch { return false; }
        if (p.origin !== location.origin) return false;
        return p.pathname === path || (p.pathname !== '/' && path.startsWith(`${p.pathname.replace(/\/+$/, '')}/`));
    };
    const remark = (list, path) => list.map((l) => {
        const out = l.active === undefined ? l : Object.assign({}, l, { active: leadsHere(l.href || '', path) });
        return Array.isArray(l.children) ? Object.assign({}, out, { children: remark(l.children, path) }) : out;
    });

    // openvibe-shared/boost swapped the page in place: this is a new page for the history and the
    // active-link state, and a login from here returns here.
    let _boostHooked = false;
    function hookBoost() {
        if (_boostHooked || typeof document === 'undefined') return;
        _boostHooked = true;
        document.addEventListener('ov:boost:load', () => {
            if (_config.history) _config.history = Object.assign({}, _config.history, { title: document.title, url: location.href });
            // A site that marked its links on the server marked them for the page it served; after a swap the mark moves
            // to the new page, or the old page's link stays lit beside the new one (Codes, 2026-10-30).
            if (Array.isArray(_config.links)) _config.links = remark(_config.links, location.pathname || '/');
            try { render(); } catch { /* keep the old bar */ }
            if (_config.user) recordHistory();
            // A boosted move to a ?tv=1 link turns TV mode on as a full load would (once loaded, ov-tv.js follows the moves).
            if (_config.tv === true) loadTv();
        });
    }

    // ── Moving between pages (4.70.0, plan L52; the owner, 2026-11-01: "make navigation feel better… the logo changing
    // while it loads… smarter loading") ──
    // The mark is the loading indicator: it works from the tap until the next page is in (OVMark.navStart/navEnd; a
    // single-page app calls OpenVibeNavbar.busy). Same-site pages are fetched ahead on hover or press (speculation rules,
    // where the browser has them), never sign-in, sign-out, the API or a download, and never on Data: Saver or Save-Data.
    let _movesHooked = false;
    let _navRules = null;   // the rule set this bar put in the page, while it is there
    // The speculation rules, asked at start and at each Data pick (html[data-ov-data]): Saver or a saving connection
    // takes them away at once (the browser cancels what they started), Full or Auto puts them back.
    function speculate() {
        if (savingData(/(^|-)2g$/)) { try { if (_navRules) _navRules.remove(); } catch { /* */ } _navRules = null; return; }
        // A boosted site prefetches through boost.js already (and Chrome's prefetch beside it kept parsed pages alive).
        // A crawler gets no rules: Google read their patterns as addresses (/*.pdf, /*logout*) and listed them as missing pages (2026-12-06).
        if (!CRAWLER && _config.speculate !== false && !_navRules && !root.OVBoost && !document.querySelector('meta[name="ov-boost"]') && typeof HTMLScriptElement !== 'undefined' && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules') && !document.querySelector('script[type="speculationrules"]')) {
            try {
                const sr = document.createElement('script');
                sr.type = 'speculationrules';
                sr.id = 'ov-nav-rules';
                // A page whose policy names a nonce (Chat, Search…) runs inline speculation rules only with it: Chrome 156
                // ignores 'inline-speculation-rules' beside a nonce (2026-11-02). The page's own nonce is read from any of
                // its nonced scripts (the attribute is blanked once parsed; the property keeps it).
                const nonce = [].slice.call(document.scripts || []).map((x) => x.nonce).find(Boolean);
                if (nonce) sr.nonce = nonce;
                // The rules (the owner, 2026-11-09: "how come when you change sites it doesn't load more asynchronously and
                // dynamically, so it's faster across sites?"): a same-site page is prefetched, and — where the browser has
                // prerendering — rendered in the background before the click lands; a link to another OpenVibe site is
                // prefetched too, so the next site is already warm when the person arrives.
                const sameSite = { and: [{ href_matches: '/*' }, { not: { href_matches: ['/auth/*', '/api/*', '/logout*', '/*logout*', '/signout*', '/internal/*', '/*.zip', '/*.pdf'] } }, { not: { selector_matches: '[data-no-prefetch], [download], [rel~=nofollow]' } }] };
                const rules = { prefetch: [{ where: sameSite, eagerness: 'moderate' }] };
                // Prerendering a page the site's own router draws would be work thrown away: a site says no with
                // prerender: false, and marks the links it draws itself with data-no-prefetch.
                if (_config.prerender !== false) rules.prerender = [{ where: sameSite, eagerness: 'moderate' }];
                // Another OpenVibe site: the browser fetches it when the pointer arrives (Chrome leaves a site alone when
                // the person has cookies on it, which is right: that page is theirs, not a public copy).
                rules.prefetch.push({ where: { selector_matches: '[data-ov-net-link]' }, eagerness: 'moderate' });
                sr.textContent = JSON.stringify(rules);
                document.head.appendChild(sr);
                _navRules = sr;
            } catch { /* an old browser: links load as they always did */ }
        }
    }
    function hookMoves() {
        if (_movesHooked || typeof document === 'undefined' || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
        _movesHooked = true;
        speculate();
        // theme-loader.js or the Look panel may pick Data after this ran.
        try { if (typeof MutationObserver === 'function' && document.documentElement) new MutationObserver(speculate).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ov-data'] }); } catch { /* */ }
        // 4.229.0 (the owner, 11-12: "when you click links and pages and other domains within the menu or navigation it
        // loads async dynamically and is highly optimized"): a link to another OpenVibe site warms up as a finger lands on
        // it or a pointer rests on it (its connection opens: DNS and TLS while the press is still down). This site's
        // pages are already fetched ahead by the speculation rules above; browsers do not prefetch another site's page
        // for a person signed in there. Anywhere on the page: the bar, the menu, a footer, a card. At most 24 origins.
        const warmed = new Set();
        const OV_HOST = /(^|\.)(openvibe\.[a-z]+|openre\.stream|open\.shoes)$/;
        const warm = (a) => {
            let u; try { u = new URL(a.getAttribute('href'), location.href); } catch { return; }
            if (u.protocol !== 'https:' || u.origin === location.origin || warmed.has(u.origin) || warmed.size >= 24 || !OV_HOST.test(u.hostname)) return;
            warmed.add(u.origin);
            try { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = u.origin; document.head.appendChild(l); } catch { /* the click connects */ }
        };
        document.addEventListener('pointerdown', (e) => { const a = e.target && e.target.closest && e.target.closest('a[href]'); if (a) warm(a); }, { capture: true, passive: true });
        let hoverTimer = 0;
        document.addEventListener('pointerover', (e) => {
            if (e.pointerType === 'touch') return;
            const a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a) return;
            clearTimeout(hoverTimer); hoverTimer = setTimeout(() => warm(a), 90);
        }, { passive: true });
        // A plain same-site link on a server-rendered page: the mark starts working at once; the next page's mark takes over.
        document.addEventListener('click', (e) => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target && e.target.closest && e.target.closest('a[href]');
            if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
            let u; try { u = new URL(a.href, location.href); } catch { return; }
            if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
            setTimeout(() => { if (!e.defaultPrevented) busy(true); }, 0);   // after the page's own handler (an SPA's router) had its say
        }, true);
        // Back from the browser's page cache: whatever was loading is done.
        window.addEventListener('pageshow', (ev) => { if (ev && ev.persisted) { busy(false); restoreMenu(ev); } });
        document.addEventListener('openvibe-menu-restore', () => restoreMenu({ persisted: true }));
        setTimeout(() => restoreMenu(null), 0);
        setTimeout(menuFromHash, 0);
        window.addEventListener('hashchange', menuFromHash);
        document.addEventListener('click', (e) => {
            const t = e.target && e.target.closest ? e.target.closest('[data-ov-menu]') : null;
            if (!t || e.defaultPrevented || e.button !== 0) return;
            // A link that also has an address keeps the browser's own ways to open it elsewhere (a new tab, a window).
            if (t.matches('a[href]') && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
            e.preventDefault();
            openMenuAt(t.getAttribute('data-ov-menu'), t);
        });
    }
    // ── The shared worker (openvibe-sw.js): the shell's cache, and the push notifications it always carried ──
    // A site opts in: OpenVibeNavbar.init({ sw: true }). The worker is the same file the notification bell registers for
    // push, so there is one registration at scope "/" and nothing is unregistered by accident.
    let _workerHooked = false;
    function hookWorker() {
        const spec = _config.sw;
        if (_workerHooked || !spec) return;
        if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
        if (typeof window !== 'undefined' && window.isSecureContext === false) return;
        _workerHooked = true;
        const opts = (spec === true) ? {} : (spec || {});
        const url = opts.path || '/openvibe-sw.js';
        const scope = opts.scope || '/';
        // After the load: registering early would compete with the page's own files for the network.
        const go = () => { try { navigator.serviceWorker.register(url, { scope }).catch(() => { /* no worker, no cache */ }); } catch { /* */ } };
        if (document.readyState === 'complete') go();
        else window.addEventListener('load', go, { once: true });
    }
    let _busyTimer = 0, _busyOn = false;
    function busy(on) {
        clearTimeout(_busyTimer);
        if (!on && !_busyOn) return;   // only ends what it started (the mark keeps nothing it was not asked to)
        _busyOn = !!on;
        // A link that turns out to be a download never leaves the page: the mark gives up after ten seconds.
        if (on) _busyTimer = setTimeout(() => busy(false), 10000);
        try { if (window.OVMark) { if (on) window.OVMark.navStart(); else window.OVMark.navEnd(); } } catch { /* */ }
    }

    const OpenVibeNavbar = {
        /** The same markup used by the browser, ready to print before its script runs. */
        serverHTML(opts = {}) {
            const previous = _config;
            _config = { ...previous, ...opts };
            try {
                const brand = resolveBrand();
                const links = currentLinks();
                const user = _config.user || null;
                const url = opts.serverUrl || `https://${currentHost() || 'openvibe.network'}${_config.serverPath || '/'}`;
                const loginHref = resolveLoginHref(currentHost(), url);
                const markup = navbarMarkup(brand, links, user, loginHref);
                return `<nav class="openvibe-navbar${_config.className ? ' ' + String(_config.className).split(/\s+/).filter(c => /^[a-zA-Z0-9_-]+$/.test(c)).join(' ') : ''}" aria-label="Site" data-ov-server-nav="true" data-ov-hydrate="${barKey(markup, brand, links)}" data-compact="${escapeAttr(_config.compact || 'auto')}" data-service="${escapeAttr(_config.service)}">${markup}</nav>`;
            } finally { _config = previous; }
        },
        /** 4.466.0: load the colour picker now (ov-forms.js calls it for a colour input that arrives later). */
        loadColourPicker() { return loadColour(); },
        /** 4.243.0 (§Z.2): who is looking, for the menu, a site's own nav, mods and apps; also OV.viewer(). */
        viewer() { return viewer(); },
        /** 4.244.0 (§Z.3): every person's name under the scope wears its effect, hat and badge; also OV.names(scope). */
        names(scope) { return names(scope); },
        /** 4.228.0: the person's Network token the site gave init() (or null), for Shared's own calls to the Network
         * (the composer's settings sync and Caption it). The site already put it in the page; this only reads it. */
        token() { return _config.token || null; },
        /** A Shared file beside this one, at its content-hashed address (4.418.0: ov-labels loads ov-gate.js with it). */
        sibling(name) { return siblingV(String(name || '')); },
        /** 4.310.0: the person's token renewed once after a product refused it (one renewal for everyone asking at once). → the new token, or null. */
        renewToken() { return renewToken(); },
        /** The mark works while something loads (an SPA's route, a long action): busy(true), then busy(false). */
        busy(on) { busy(!!on); },
        /** A floating card (overlay.js): OpenVibeNavbar.overlay({ id, src, title, href, live, side }) → Promise<handle|null>. */
        overlay(desc) { return new Promise((ok, no) => loadOverlay((O) => { try { ok(O.open(desc)); } catch (e) { no(e); } }, no)); },
        /** The overlay host itself, loaded (for declare / close / list): Promise<OVOverlay>; rejects when it cannot load. */
        overlays() { return new Promise((ok, no) => loadOverlay(ok, no)); },
        /** 4.453.0: a link to another OpenVibe site drawn as that site (its mark, its two-toned name): an <a>, or null. */
        siteChip(url, opts) { return siteChip(url, opts || {}); },
        // 4.456.0: the same brand as a span (inside a card's link), long and short names.
        siteBadge(url) { return siteBadge(url); },
        /** 4.453.0: every <a data-ov-site> under root (the page by default) becomes its site's chip. → how many. */
        upgradeSiteLinks(root) { return upgradeSiteLinks(root); },
        /** 4.453.0: a host's name as the network writes it: openre.stream → OpenRe.Stream, pastes.openvibe.tools → Pastes.OpenVibe.Tools. */
        siteName(host) { const s = siteOf(host); return s ? s.name : null; },

        init(opts = {}) {
            if (opts.user) { _userEpoch++; opts = { ...opts, user: sessionPerson(opts.user) }; }
            ovConfigureNetwork(opts.apiBase);
            Object.assign(_config, opts);
            // A server-drawn page's own data-ov-faces stands; else the setting, for faces.js and the page's CSS.
            const de = document.documentElement;
            if (de && de.hasAttribute && !de.hasAttribute('data-ov-faces')) de.setAttribute('data-ov-faces', _config.faces === 'letters' ? 'letters' : 'names');
            // Balances and Messages on every site unless it says false or brings its own (4.130.0).
            if (opts.wallet === undefined) _config.wallet = true;
            if (opts.messages === undefined) _config.messages = { __default: true };
            if (!CRAWLER) { preloadIcons(); loadIcons(); }
            injectStyles();
            if (!root.OVSurfaces && !document.getElementById('ov-surfaces-loader')) {
                const sc = document.createElement('script'); sc.id = 'ov-surfaces-loader'; sc.src = siblingV('surfaces.js'); sc.async = true; document.head.appendChild(sc);
            }
            hookBoost();
            hookMoves();
            hookWorker();
            const el = render();
            try { ensureSkipLink(); } catch { /* a page without a body yet keeps its order */ }
            // Links to another OpenVibe site already in the page become its chip (4.453.0); later markup calls upgradeSiteLinks.
            try { if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => upgradeSiteLinks(document), { once: true }); else upgradeSiteLinks(document); } } catch { /* the links stay links */ }
            upgradeIconsWhenFontsReady();
            if (typeof document !== 'undefined') setTimeout(loadReleaseWatch, 4000);
            if (typeof document !== 'undefined') setTimeout(warmMenuLater, 3000);
            // ov-scroll.js (4.454.0) where a page asks for it ([data-ov-scroll]), now or once its markup arrives.
            if (typeof document !== 'undefined' && _config.scrollbars !== false) setTimeout(loadScrollbars, 600);
            if (typeof document !== 'undefined' && _config.tv === true) loadTv();
            // A page that passes a user keeps control; otherwise the user comes from the shared SSO state, then a re-render.
            // auth: 'external' — the site signs people in itself (Live) and tells us with setUser().
            if (_config.auth === 'external') { if (_config.user) { recordHistory(); enableHandoff(); } }
            else if (!_config.user) refreshAuthState();
            else { recordHistory(); enableHandoff(); planTokenRefresh(); }
            startQuestGuide();
            return el;
        },

        /** Record something the signed-in user did here ({type, title, url, icon}) in their network history. */
        record(entry) { const h = _config.history; _config.history = Object.assign({}, h || {}, entry || {}); recordHistory(); _config.history = h; },

        /** Re-resolve the signed-in user from the shared SSO state. */
        refreshAuth() { return refreshAuthState(); },

        /** Update user (after account switch). */
        setUser(user) {
            _userEpoch++;
            _config.user = sessionPerson(user);
            render();
        },

        /** Replace this site's top links at runtime ([{label, href, icon?, active?, external?}]). */
        setLinks(links) { _runtimeLinks = Array.isArray(links) ? links : null; if (_navEl) render(); },

        /** Open the search panel (search.js), with an optional query already in it. */
        openSearch(q, tab) { openSearch(q, tab); },
        openSwitcher() { openSwitcher(); },

        /** The phone app bar: true (from the links that have icons), a list of { label, href, icon, id, page, dot }, or false. */
        setAppBar(spec) { _config.appBar = spec; renderAppBar(); },

        /** New messages: the count joins the bell's (there is no Messages button); a spec keeps `messages` on or off. */
        setMessages(count, spec) {
            if (spec !== undefined) _config.messages = spec;
            _msgCount = Math.max(0, Number(count) || 0);
            const N = root.OpenVibeNotifications;
            if (N && typeof N.setMessages === 'function') N.setMessages(_msgCount);
        },

        /** Add a row to the account dropdown: {label, href|onClick, icon, danger, external, position:'before'|'after'}. */
        addMenuItem(item) {
            if (!item || !item.label) return;
            const it = Object.assign({ id: item.id || `mi-${Math.random().toString(36).slice(2, 8)}` }, item);
            (it.position === 'before' ? _runtimeMenu.before : _runtimeMenu.after).push(it);
            if (_navEl && _config.user) render();
            return it.id;
        },

        removeMenuItem(id) {
            for (const k of ['before', 'after']) _runtimeMenu[k] = _runtimeMenu[k].filter(i => i.id !== id);
            if (_navEl && _config.user) render();
        },

        /** Is this browser signed in to the network? ({ signedIn, username } or null when unknown). */
        checkNetworkSession,

        /** The resolved brand for this page ({ sub, core, tld, name, short, variant }). */
        brand() { return resolveBrand(); },

        /** The signed-in user changed (sites with auth: 'external'). Pass null for signed out. */
        openWallet,
        refreshWallet() { _walletAt = 0; loadWalletChips(); },
        setUser(user, token) { if (root.OpenVibeWallet && (_config.user !== user || (token !== undefined && token !== _config.token))) root.OpenVibeWallet.close(); _userEpoch++; _config.user = sessionPerson(user); if (token !== undefined) _config.token = token; _walletLoaded = false; const result = render(); startQuestGuide(); return result; },
        /** Single-page apps: mark the link whose `page` matches as active. */
        setActive(page) { _activePage = page || null; renderAppBar(); if (!_navEl) return; _navEl.querySelectorAll('.ovnav-link[data-page]').forEach(a => a.classList.toggle('active', a.getAttribute('data-page') === _activePage)); },
        /** Change a status chip's text (navbar and menu header): setChip('coins', '1,234'). */
        setChip(id, value, patch) {
            const lists = [_config.chips || [], (_config.menu && _config.menu.headerChips) || []];
            lists.forEach(l => l.forEach(c => { if (c && c.id === id) { c.value = value; if (patch) Object.assign(c, patch); } }));
            document.querySelectorAll(`[data-chip-id="${id}"]`).forEach(el => { const v = el.querySelector('.ovnav-chip-v'); if (v) v.innerHTML = chipValueHTML(value); if (patch && 'hidden' in patch) el.hidden = !!patch.hidden; });
            document.querySelectorAll(`[data-chip-mini="${id}"] .ovnav-chip-mv`).forEach(el => { el.innerHTML = chipValueHTML(value, true); });
            if (root.OpenVibePurse) root.OpenVibePurse.set(id, value);
            document.querySelectorAll(`[data-chip-row="${id}"] b`).forEach(el => { el.textContent = value == null ? '' : String(value); });
            const all = document.getElementById('openvibe-chips-all');
            if (all) all.setAttribute('aria-label', `Your balances: ${(_config.chips || []).filter((c) => c && !c.hidden).map((c) => `${chipLabel(c)} ${c.value == null ? '' : c.value}`).join(', ')}`);
        },
        /** Patch a top-level or dropdown link by id: updateLink('broadcast', { hidden: false, dot: true, label }). */
        updateLink(id, patch) {
            const list = _runtimeLinks || _config.links || [];
            const l = flatLinks(list).find(x => x && x.id === id); if (!l) return; Object.assign(l, patch || {});
            if (!_navEl) return;
            _navEl.querySelectorAll(`[data-link-id="${id}"]`).forEach(a => {
                if ('hidden' in patch) { a.hidden = !!patch.hidden; const dd = a.parentElement; if (dd && dd.classList.contains('ovnav-dd')) dd.hidden = !!patch.hidden; }
                if ('label' in patch) { const t = a.querySelector('.ovnav-l'); if (t) t.textContent = patch.label; }
                if ('href' in patch) a.setAttribute('href', patch.href);
                if ('dot' in patch) { const d = a.querySelector('.ovnav-dot'); if (d) d.hidden = !patch.dot; }
            });
        },
        /** Patch a custom menu item by id: updateMenuItem('admin', { hidden: false, value: '3' }). */
        updateMenuItem(id, patch) {
            const item = sectionItems(_config.menu && _config.menu.sections).find(x => x && x.id === id); if (item) Object.assign(item, patch || {});
            document.querySelectorAll(`.openvibe-navbar-dropdown [data-menu-id="${id}"]`).forEach(el => { if ('hidden' in patch) el.hidden = !!patch.hidden; if ('value' in patch) { const v = el.querySelector('.ud-val'); if (v) v.textContent = patch.value; } });
        },

        /** The activity island (island.js), loaded on first use: OpenVibeNavbar.activity.start({...}). */
        get activity() { return root.OpenVibeIsland || null; },
        set activity(_v) { /* island.js binds itself; nothing to store */ },

        setToken(token) { _config.token = token; },
        /** A product refused the token: renew it once (shared by every caller at that moment). → the new token or null. */
        renewToken() { return renewToken(); },
        /** Who is signed in and the token for Network (read only): for the files loaded beside the navbar (ov-labels.js). */
        get session() { return { user: _config.user || null, token: _config.token || null, apiBase: _config.apiBase }; },

        /** Give every box that scrolls with nothing focusable inside it tabindex="0" now (the bar does it when the page
         *  settles; a page that draws such a box later may call this). Returns how many it marked. */
        focusScrollers() { try { return focusScrollers(); } catch { return 0; } },

        /** A button before the brand: { icon | path, label, controls, sidebar, phoneOnly, pressed, href, onClick }; null removes it. README: Navbar slots. */
        lead(spec) {
            _lead = spec ? { ...spec } : null;
            paintSlots();
            return { set(patch) { if (_lead) { Object.assign(_lead, patch || {}); paintSlots(); } }, remove() { _lead = null; paintSlots(); } };
        },
        /** An icon button before the bell: lead()'s spec plus id and badge. */
        action(spec) {
            if (!spec || !spec.id || !/^[a-z0-9-]{1,40}$/.test(spec.id)) throw new Error('OpenVibeNavbar.action needs an id: a-z, 0-9 and -');
            _actions.set(spec.id, { ...spec });
            paintSlots();
            return { set(patch) { const a = _actions.get(spec.id); if (a) { Object.assign(a, patch || {}); paintSlots(); } }, remove() { _actions.delete(spec.id); paintSlots(); } };
        },

        /** The Dock on a tab, signed in only; opts.task points at that step (see openDock above). */
        openDock(tab, opts) { if (_config.token && _config.dock !== false) openDock(tab, opts); },
        /** The menu at an address: a place, or place/part ('you/notifications', 'you/apps', 'vibe'; 4.223.0, parts 4.229.0).
         *  The same address works as data-ov-menu="…" on any element and as #ov-menu=… at the end of a page's address. */
        openMenu(p, fromEl) { openMenuAt(p || 'you', fromEl); },
        /** Press the menu button: the same menu, rows and place as the bar's (a sheet on a phone, a panel from the button
         *  on a computer); it closes the menu when open. A promise of true once it opened or closed, false when this site
         *  has no shared menu (search: false) or the menu could not load (the first press loads it). */
        toggleMenu() {
            if (!_navEl || !siteMenuOn()) return Promise.resolve(false);
            return new Promise((done) => { try { toggleSiteMenu(null, (ok) => done(ok === true)); } catch { done(false); } });
        },
        /** Has this page the shared menu toggleMenu() opens (a drawn bar, search not off)? */
        hasMenu() { return !!_navEl && siteMenuOn(); },
        /** What an address opens: { door } or { tab, part } (for a site's own button that wants to show where it goes). */
        menuAddress,
        pop: popFrom,
        unpop,
        askAgent(text) { askAgent(text); },
        /** 4.242.0: the signed-in viewer's Network token for the page's own shared parts (the user card's actions), or ''. */
        viewerToken() { const u = _config.user; return u && !u.is_anon && _config.token ? String(_config.token) : ''; },

        /** Get the bell mount point for OpenVibeNotifications. */
        getBellMount() {
            return _navEl?.querySelector('#openvibe-bell-mount') || null;
        },

        getElement() { return _navEl; },

        destroy() {
            _navEl?.remove();
            _navEl = null;
        },

        /** Internal auth helpers — exposed for tests, not a public API. */
        _auth: {
            parseCookieToken,
            onToolsDomain,
            onNetworkDomain,
            resolveLoginHref,
            resolveToken,
            resolveSessionUser,
            clearAuthState,
            finishSignOut,
            persistToken,
            fillUrl,
        },
        _ask: { selectedText, askVibeHref },
        _wallet: { loadWallet, walletOrder, syncWalletChips, loadWalletChips, configure: (c) => { Object.assign(_config, c); _walletLoaded = false; } },
        _defaults: { linksFor },
    };

    // ── Rows that scroll sideways say so (4.248.0; the owner, 11-14: "it waits a sec and then … does a little animation
    // so that it's apparent that it can scroll"). Every OpenVibe page: a row wider than its box (a rail, chips, tabs,
    // pills, a strip, or anything marked data-ov-peek), the first time most of it is on screen, waits, then peeks a
    // little way and back. Once per row per page; never while a finger or the pointer is on it; Calm peeks less, Off
    // not at all; data-ov-peek="off" opts a row out. Design rule: a row that scrolls sideways shows it (a peek and a fade).
    function startPeeks() {
        if (typeof document === 'undefined' || typeof IntersectionObserver !== 'function' || root.__ovPeeks) return;
        root.__ovPeeks = true;
        const seen = new WeakSet();
        const motion = () => document.documentElement.getAttribute('data-ov-motion') || '';
        const wide = (el) => { try { if (el.scrollWidth - el.clientWidth < 24 || el.scrollLeft > 4) return false; const o = getComputedStyle(el).overflowX; return o === 'auto' || o === 'scroll'; } catch { return false; } };
        const io = new IntersectionObserver((entries) => {
            for (const e of entries) {
                if (!e.isIntersecting || e.intersectionRatio < 0.6) continue;
                const el = e.target; io.unobserve(el);
                if (motion() === 'off' || !wide(el)) continue;
                let touched = false; const stop = () => { touched = true; };
                el.addEventListener('pointerdown', stop, { once: true, passive: true }); el.addEventListener('wheel', stop, { once: true, passive: true });
                setTimeout(() => {
                    if (touched || !el.isConnected || el.scrollLeft > 4 || el.matches(':hover')) return;
                    const far = Math.min(motion() === 'reduced' ? 22 : 56, el.scrollWidth - el.clientWidth);
                    try { el.scrollTo({ left: far, behavior: 'smooth' }); } catch { el.scrollLeft = far; return; }
                    setTimeout(() => { if (!touched && Math.abs(el.scrollLeft - far) < 6) { try { el.scrollTo({ left: 0, behavior: 'smooth' }); } catch { el.scrollLeft = 0; } } }, 520);
                }, 700);
            }
        }, { threshold: [0.6] });
        const SEL = '[data-ov-peek]:not([data-ov-peek="off"]), [class*="rail"], [class*="chips"], [class*="tabs"], [class*="pills"], [class*="strip"], [class*="carousel"], [class*="scroller"]';
        let queued = false;
        let pending = new Set();   // the elements added since the last scan
        let scanned = false;       // the first scan reads the whole page
        // A row is only observed here: whether it is wider than its box is read when it comes into view, in the
        // observer's callback, which runs after layout. Reading it here made every DOM change force a layout of the
        // whole page (11-20, Live's home: ~420 ms of main thread at 4x CPU in its first five seconds, as cards loaded).
        const scan = () => {
            queued = false;
            let n = 0;
            const roots = scanned ? [...pending].filter((x) => x.isConnected) : [document];
            scanned = true;
            pending = new Set();
            const take = (el) => {
                if (n > 60 || seen.has(el) || el.getAttribute('data-ov-peek') === 'off' || el.closest('.openvibe-navbar, .ovs-panel, [role=dialog]')) return;
                seen.add(el); n++;
                io.observe(el);
            };
            roots.forEach((r) => { if (r.nodeType === 1 && r.matches && r.matches(SEL)) take(r); if (r.querySelectorAll) r.querySelectorAll(SEL).forEach(take); });
            root.__ovPeekScans = (root.__ovPeekScans || 0) + 1;   // how many scans ran (test/peek-chrome.test.js)
        };
        const later = () => { if (queued) return; queued = true; (root.requestIdleCallback || ((f) => setTimeout(f, 300)))(scan, { timeout: 1500 }); };
        later();
        if (typeof MutationObserver === 'function' && document.body) new MutationObserver((records) => {
            for (const x of pending) if (!x.isConnected) pending.delete(x);   // a swapped page's nodes are let go at once
            const added = changedRoots(records);
            if (!added.size) return;
            for (const x of added) pending.add(x);
            later();
        }).observe(document.body, { childList: true, subtree: true });
    }
    if (typeof document !== 'undefined' && typeof window !== 'undefined' && !(typeof module !== 'undefined' && module.exports)) {
        if (document.readyState === 'complete') setTimeout(startPeeks, 1200); else window.addEventListener('load', () => setTimeout(startPeeks, 1200), { once: true });
    }

    if (typeof module !== 'undefined' && module.exports) module.exports = OpenVibeNavbar;
    else {
        root.OpenVibeNavbar = OpenVibeNavbar;
        // The one short name apps and mods read (§Z.2): OV.viewer() → { signedIn, rank, staff, owner, visit, device }.
        root.OV = root.OV || {};
        if (typeof root.OV.viewer !== 'function') root.OV.viewer = () => viewer();
        // Item 124: OV.face(box, person, size, broken) — a person without a picture (or whose picture broke) wears their
        // name's drawing where faces is 'names'. The box keeps its letter until faces.js is here; loaded once, when needed.
        if (typeof root.OV.face !== 'function') root.OV.face = (el, person, size, broken) => {
            if (!el || !namesOn()) return false;
            const o = { size, broken: !!broken };
            if (root.OVFaces) return root.OVFaces.paint(el, person, o);
            if (!faceWait) {
                faceWait = [];
                const sc = document.createElement('script'); sc.id = 'ov-faces-loader'; sc.src = siblingV('faces.js'); sc.async = true;
                sc.onload = () => { for (const a of faceWait.splice(0)) if (root.OVFaces) root.OVFaces.paint(...a); };
                document.head.appendChild(sc);
            }
            faceWait.push([el, person, o]);
            return true;
        };
    }
    // §Z.3: OV.names(scope) — every person's name under the scope wears its effect, hat and badge. It is here in the
    // browser and in Node (a site that renders names server-side asks for it the same way), so a renderer's call never
    // depends on which of the two loaded the navbar.
    root.OV = root.OV || {};
    if (typeof root.OV.names !== 'function') root.OV.names = (scope) => names(scope);

})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
