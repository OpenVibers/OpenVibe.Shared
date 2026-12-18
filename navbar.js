// OpenVibe — the shared navbar (the OpenVibe Frame's top bar). Options and behaviour: README.md, "The navbar".

(function (root) {
    'use strict';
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
    };
    const _runtimeMenu = { before: [], after: [] };
    let _own = [];   // the You tab's small items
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

    function injectStyles() {
        if (document.getElementById('openvibe-navbar-styles')) return;
        const s = document.createElement('style');
        s.id = 'openvibe-navbar-styles';
        s.textContent = `
            /* The first Tab on every page (4.388.0): "Skip to content", out of sight until it has focus. */
            .ovnav-skip {
                position: fixed; left: 8px; top: 8px; z-index: 2147483646; padding: 10px 16px; border-radius: 10px;
                background: var(--accent, #3b82f6); color: var(--on-accent, #fff); text-decoration: none;
                font: 600 14px/1.2 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
                transform: translateY(calc(-100% - 16px)); opacity: 0; pointer-events: none;
            }
            /* Only a keyboard brings it out, and only then does it move (4.463.0, the owner: "buttons do weird crap like this in
               the top left"): it used to slide out of view on every page load, and showed on a mouse click's focus too. */
            .ovnav-skip:focus-visible { transform: none; opacity: 1; pointer-events: auto; transition: transform .15s ease, opacity .15s ease;
                outline: 2px solid var(--text-primary, #fff); outline-offset: 2px; }
            html[data-ov-motion="off"] .ovnav-skip { transition: none; }
            /* The main the bar made focusable for the skip: no ring around the whole page when it takes focus. */
            [data-ovnav-skip-target]:focus { outline: none; }
            .openvibe-navbar {
                position: sticky; top: 0; z-index: 10000;
                height: 52px; display: flex; align-items: center; padding: 0 clamp(8px, 1.6vw, 16px); gap: 6px;
                background: var(--bg-secondary, #252530);
                border-bottom: 1px solid var(--border, #333340);
                font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
                color: var(--text-primary, #e0e0e0);
            }
            /* At the very top the bar fades into the page (no background, no border); a scroll brings the frosted bar back.
               A page whose hero runs under the bar opts in with body.ov-nav-overlay: the bar then sits over the hero, with a
               soft scrim for the text. ovnav-top is kept by the navbar itself on every render and scroll. */
            /* A tap area past the edge made pages 392 px at 390 (4.222.0). */
            .openvibe-navbar { overflow-x: clip; }
            .openvibe-navbar { transition: background-color .45s cubic-bezier(.2,.7,.2,1), border-color .45s cubic-bezier(.2,.7,.2,1), box-shadow .45s cubic-bezier(.2,.7,.2,1), -webkit-backdrop-filter .45s, backdrop-filter .45s, transform .32s cubic-bezier(.2,.7,.2,1); }
            /* On a phone the bar steps away while you read down the page and comes back the moment you scroll up (4.25.0;
               the owner, 2026-10-28: the bar's at-the-top effect "doesn't work on mobile… the whole thing needs to be
               improved"). Never while one of its menus is open. A site turns it off with autoHide: false. */
            .openvibe-navbar.ovnav-hide { transform: translateY(calc(-100% - 10px)); box-shadow: none; }
            #navbar-mount:has(> .ovnav-hide) { pointer-events: none; }
            /* The top bar while a page changes (4.159.0): the OpenVibe gradient with a soft glow and a bright head that runs. */
            .ovrt-bar { position: fixed; left: 0; top: 0; height: 3px; width: 100%; z-index: 2147483000; pointer-events: none; transform-origin: 0 50%; transform: scaleX(0); opacity: 0;
                background: linear-gradient(90deg, var(--accent, #3b82f6), var(--accent-light, #60a5fa) 60%, var(--accent-2, #a78bfa));
                box-shadow: 0 0 10px color-mix(in srgb, var(--accent, #3b82f6) 70%, transparent), 0 0 3px var(--accent-light, #60a5fa); border-radius: 0 3px 3px 0; }
            .ovrt-bar::after { content: ''; position: absolute; right: 0; top: -2px; width: 90px; height: 7px; border-radius: 50%; background: var(--accent-light, #93c5fd); filter: blur(4px); opacity: .9; }
            .ovrt-bar.is-run { opacity: 1; transform: scaleX(.88); transition: transform 3s cubic-bezier(.08, .7, .2, 1), opacity .1s; }
            .ovrt-bar.is-done { opacity: 0; transform: scaleX(1); transition: transform .2s ease, opacity .35s .15s; }
            html[data-ov-motion=off] .ovrt-bar::after{display: none}
            .openvibe-navbar::before { content: ""; position: absolute; inset: 0 0 -28px; pointer-events: none; z-index: -1; opacity: 0; transition: opacity .45s cubic-bezier(.2,.7,.2,1); background: linear-gradient(180deg, rgba(4,7,14,.62), rgba(4,7,14,.28) 55%, rgba(4,7,14,0)); }
            .openvibe-navbar:not(.ovnav-top) { background-color: color-mix(in srgb, var(--bg-secondary, #252530) 84%, transparent); -webkit-backdrop-filter: saturate(1.5) blur(16px); backdrop-filter: saturate(1.5) blur(16px); box-shadow: 0 12px 32px -14px rgba(0,0,0,.6); }
            .openvibe-navbar.ovnav-top { background-color: transparent; border-bottom-color: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
            /* The bar is sticky, but a #navbar-mount wrapper exactly its height gave it no room to stick in: the wrapper sticks. */
            #navbar-mount { position: sticky; top: 0; z-index: 10000; }
            /* An anchored menu panel starts under the bar; keep the bar and its dropdowns above the panel's scrim while it
               is open on a computer, so More, chips and the account menu draw above it and stay clickable. Phones use a full sheet. */
            @media (min-width: 641px) {
                body:has(.ovs.is-open.ovs-anchored) .openvibe-navbar, body:has(.ovs.is-open.ovs-anchored) #navbar-mount { z-index: 10021; }
            }
            body.ov-nav-overlay .openvibe-navbar.ovnav-top::before { opacity: 1; }
            /* In-page links stop below the bar (4.429.0, note #758); a site's own value wins. */
            :where(html) { scroll-padding-top: calc(var(--ovnav-h, 56px) + 12px); }
            body.ov-nav-overlay > #navbar-mount, body.ov-nav-overlay > .openvibe-navbar { margin-bottom: calc(-1 * var(--ovnav-real-h, 52px)); }
            body.ov-panel-open .openvibe-navbar.ovnav-top { background-color: var(--bg-secondary, #252530); border-bottom-color: var(--border, #333340); }
            /* While one of the bar's menus is open the bar is solid (4.436.0, the owner on Live with the OpenVibe menu open:
               "weird overly clear transparency bg"): at the top of a page the bar is clear, and the page's words showed
               through it beside the open menu. The OpenVibe menu (.ovs) hangs off <body>; the bar's own menus mark their
               button aria-expanded. */
            body:has(.ovs.is-open) .openvibe-navbar, .openvibe-navbar.openvibe-navbar:has(.open, [aria-expanded="true"]) { background-color: var(--bg-secondary, #252530); border-bottom-color: var(--border, #333340); }
            body:has(.ovs.is-open) .openvibe-navbar::before, .openvibe-navbar.openvibe-navbar:has(.open, [aria-expanded="true"])::before { opacity: 0; }
            /* Names: the brand face (ov-brand.woff2: Nunito, Latin, 700-900). */
            @font-face { font-family: 'OV Brand'; src: url(${siblingV('ov-brand.woff2')}) format('woff2'); font-weight: 700 900; font-style: normal; font-display: swap; unicode-range: U+0020-007E, U+00A0, U+00B7, U+00E9, U+2013-2014, U+2018-2019, U+201C-201D, U+2026; }
            .openvibe-navbar-brand { display: flex; align-items: center; gap: 9px; text-decoration: none; color: inherit; margin-right: 8px; min-width: 0; }
            /* Brand group: mark + linked wordmark + launcher read as one control. Every property a host
               page might set on bare "nav a" / "a" is reset here, so the brand looks the same everywhere. */
            .openvibe-navbar .openvibe-navbar-brand a, .openvibe-navbar .openvibe-navbar-brand a:hover { all: unset; cursor: pointer; color: inherit; font: inherit; }
            :where(.openvibe-navbar-brand) button.flame { all: unset; cursor: pointer; color: inherit; font: inherit; }
            .openvibe-navbar .openvibe-navbar-brand .flame[aria-expanded="true"] { background: var(--accent-glow, rgba(59,130,246,.18)); }
            .openvibe-navbar .openvibe-navbar-brand button.flame:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 1px; }
            [data-ov-scroll-focus]:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            .openvibe-navbar .openvibe-navbar-brand { gap: 6px; padding: 2px; border-radius: 12px; margin-right: 0; }
            .openvibe-navbar .openvibe-navbar-brand .flame { display: inline-grid; place-items: center; width: auto; min-width: 30px; height: 34px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; transition: background .15s; }
            .openvibe-navbar .openvibe-navbar-brand .flame:hover { background: var(--accent-glow, rgba(59,130,246,.14)); }
            .openvibe-navbar .openvibe-navbar-brand .name { align-items: center; gap: 0; font-family: 'OV Brand', Nunito, 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; font-size: 19px; letter-spacing: -.25px; }
            .openvibe-navbar .openvibe-navbar-brand .name a { padding: 3px 1px; border-radius: 6px; transition: color .15s, background .15s; }
            .openvibe-navbar .openvibe-navbar-brand .name a.b-sub { color: var(--text-primary, #e6edf7); font-weight: 900; }
            .openvibe-navbar .openvibe-navbar-brand .name a.b-core { color: var(--text-primary, #e6edf7); font-weight: 800; }
            .openvibe-navbar .openvibe-navbar-brand .name a.b-tld { color: var(--accent-light, var(--accent, #60a5fa)); font-weight: 800; }
            .openvibe-navbar .openvibe-navbar-brand .name a.has-drop::after { content: ""; flex: none; display: inline-block; width: 5px; height: 5px; margin: 0 2px 3px 6px; border: solid currentColor; border-width: 0 1.8px 1.8px 0; transform: rotate(45deg); opacity: .65; transition: transform .2s; }
            .openvibe-navbar .openvibe-navbar-brand .name { overflow-clip-margin: 8px; }
            .openvibe-navbar .openvibe-navbar-brand .name a.has-drop { border-radius: 8px; transition: color .15s, background .15s, box-shadow .26s cubic-bezier(.2,1.4,.3,1); }
            .openvibe-navbar .openvibe-navbar-brand .name a.has-drop:hover { --ovn-t: color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent); background: var(--ovn-t); box-shadow: 0 0 0 6px var(--ovn-t); }
            .openvibe-navbar .openvibe-navbar-brand .name a.has-drop[aria-expanded="true"] { --ovn-t: color-mix(in srgb, var(--accent, #3b82f6) 17%, transparent); background: var(--ovn-t); box-shadow: 0 0 0 6px var(--ovn-t), 0 0 0 7px color-mix(in srgb, var(--accent, #3b82f6) 32%, transparent); }
            .openvibe-navbar .openvibe-navbar-brand .name a.has-drop[aria-expanded="true"]::after { transform: translateY(2px) rotate(225deg); }
            .openvibe-navbar .openvibe-navbar-brand.has-sub .name a.b-core, .openvibe-navbar .openvibe-navbar-brand.has-sub .name a.b-tld { color: var(--text-secondary, #a8b3c4); font-weight: 700; }
            .openvibe-navbar .ovnav-brand { all: unset; box-sizing: border-box; position: relative; display: inline-flex; align-items: center; gap: 7px; min-width: 0; height: 40px; padding: 0 12px 0 4px; border-radius: 12px; cursor: pointer; color: inherit; transition: background-color .15s, box-shadow .26s cubic-bezier(.2,1.4,.3,1); }
            .openvibe-navbar .ovnav-brand::before { content: ""; position: absolute; inset: -3px 0; }
            .openvibe-navbar .ovnav-brand::after { content: ""; flex: none; width: 6px; height: 6px; margin: 0 0 3px 2px; border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(45deg); opacity: .6; transition: transform .2s; }
            .openvibe-navbar .ovnav-brand:hover { background: color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent); }
            .openvibe-navbar .ovnav-brand[aria-expanded="true"] { background: color-mix(in srgb, var(--accent, #3b82f6) 17%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 32%, transparent); }
            .openvibe-navbar .ovnav-brand[aria-expanded="true"]::after { transform: translateY(2px) rotate(225deg); }
            .openvibe-navbar .ovnav-brand:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 1px; }
            .openvibe-navbar .ovnav-brand .flame, .openvibe-navbar .ovnav-brand .flame:hover { background: none; }
            .openvibe-navbar .openvibe-navbar-brand .name .b-sub { color: var(--text-primary, #e6edf7); font-weight: 900; }
            .openvibe-navbar .openvibe-navbar-brand .name .b-core { color: var(--text-primary, #e6edf7); font-weight: 800; }
            .openvibe-navbar .openvibe-navbar-brand .name .b-tld { color: var(--accent-light, var(--accent, #60a5fa)); font-weight: 800; }
            .openvibe-navbar .openvibe-navbar-brand.has-sub .name .b-core, .openvibe-navbar .openvibe-navbar-brand.has-sub .name .b-tld { color: var(--text-secondary, #a8b3c4); font-weight: 700; }
            .openvibe-navbar .openvibe-navbar-brand .name a:hover { color: var(--accent-light, var(--accent, #60a5fa)); background: var(--accent-glow, rgba(59,130,246,.12)); }
            .openvibe-navbar .openvibe-navbar-brand .b-dot { margin: 0; padding: 0; opacity: .5; }
            .openvibe-navbar .openvibe-navbar-brand.joined .name .b-core { padding-right: 0; }
            .openvibe-navbar .openvibe-navbar-brand.joined .name .b-tld { padding-left: 0; }
            .openvibe-navbar .openvibe-navbar-brand a:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 1px; }
            /* 4.453.0: a link to another OpenVibe site, drawn as that site (siteChip / a[data-ov-site]): its mark and its name
               in the brand face, the core in the text colour and the rest in the accent, on a soft pill. */
            .ov-site-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; vertical-align: -0.32em; padding: 1px 9px 1px 3px; border-radius: 999px;
                font-family: 'OV Brand', Nunito, 'Inter', -apple-system, BlinkMacSystemFont, sans-serif; font-size: .95em; font-weight: 800; line-height: 1.55; letter-spacing: -.005em; white-space: nowrap;
                color: var(--text-primary, #e6edf7) !important; text-decoration: none !important;
                background: color-mix(in srgb, var(--accent, #60a5fa) 12%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #60a5fa) 30%, transparent);
                transition: background .2s, box-shadow .2s, transform .2s; }
            .ov-site-chip .ov-mark { flex: none; }
            /* 4.454.0 (the owner, 12-16: scrollbars that "fully use the themes system … across all sites"): every scrollbar
               thin and in the theme's colours, its thumb a pill that takes the accent under the pointer; a page's own
               rules still win (they are more specific). ov-scroll.js adds the overlay thumb and the strip buttons. */
            html { scrollbar-color: color-mix(in srgb, var(--text-primary, #e6edf7) 28%, transparent) transparent; }
            * { scrollbar-width: thin; }
            ::-webkit-scrollbar { width: 10px; height: 10px; }
            ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
            ::-webkit-scrollbar-thumb { border: 2px solid transparent; border-radius: 999px; background: color-mix(in srgb, var(--text-primary, #e6edf7) 28%, transparent) padding-box; }
            ::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--accent, #60a5fa) 65%, transparent) padding-box; }
            .ov-site-chip .ovsc-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
            .ov-site-chip .b-sub { font-weight: 900; }
            .ov-site-chip .b-tld { color: var(--accent-light, var(--accent, #60a5fa)); }
            .ov-site-chip .b-dot { opacity: .5; }
            .ov-site-chip .ovsc-short { display: none; }
            .ov-site-chip.is-badge { cursor: inherit; }
            .ov-site-chip.is-badge:hover { transform: none; }
            .ov-site-chip:hover, .ov-site-chip:focus-visible { background: color-mix(in srgb, var(--accent, #60a5fa) 20%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #60a5fa) 55%, transparent); transform: translateY(calc(-1px * var(--ov-move, 1))); }
            .ov-site-chip:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            html[data-ov-motion=off] .ov-site-chip { transition: none; transform: none; }
            /* A finger needs about 44px: on touch screens the wordmark's links reach the navbar's height and the mark
               gets a clear ring, without moving anything (they were 22px and 30px tall). */
            @media (pointer: coarse) {
                .openvibe-navbar .openvibe-navbar-brand .name a { padding-top: 14px; padding-bottom: 14px; margin-top: -11px; margin-bottom: -11px; }
                .openvibe-navbar .openvibe-navbar-brand .name .b-tld { display: inline-flex; align-items: center; justify-content: flex-start; min-width: 44px; box-sizing: border-box; }
                /* The word starts at the mark and the 44px target's spare width goes right (4.463.0, the owner: "the space between the OV
                   logo and the label is inconsistent"): centred, "Live" sat 8.7px from the mark and "Community" 2px. */
                .openvibe-navbar .openvibe-navbar-brand .flame { position: relative; }
                .openvibe-navbar .openvibe-navbar-brand .flame::after { content: ''; position: absolute; inset: -8px -4px -8px -12px; }
                .openvibe-navbar .openvibe-navbar-login, .openvibe-navbar .ovnav-burger, .openvibe-navbar .ovnav-orb { position: relative; }
                /* Sign in's taps stop at the bar's edge (it clips) and go a little left, off the menu's. */
                .openvibe-navbar .openvibe-navbar-login::after { content: ''; position: absolute; inset: -5px -6px -5px -4px; }
                .openvibe-navbar .ovnav-burger::after { content: ''; position: absolute; inset: -3px -5px; }
                /* The orb grows up and down, and sideways mostly to the right: the site's name sits 8px to its left and keeps
                   its own taps (4px there); the extra width goes to the open bar on its right (12px), so it measures 44px
                   wide on a phone (it was 36.9 in the 11-03 re-audit). */
                .openvibe-navbar .ovnav-orb::after { content: ''; position: absolute; inset: -6px -12px -6px -4px; }
                /* The balance chip (30-32px tall, 4.427.0, Codex's note #703 at 390px): 44px to tap, the same height as the orb's. */
                .openvibe-navbar .ovnav-chip--all { position: relative; }
                .openvibe-navbar .ovnav-chip--all::after { content: ''; position: absolute; inset: -7px -2px; }
            }
            .openvibe-navbar .ovnav-dd { position: relative; display: inline-flex; flex: none; }
            .openvibe-navbar .ovnav-dd-menu { display: none; position: fixed; top: 56px; left: 0; min-width: 220px; padding: 6px; border-radius: 16px; z-index: 1002; transform-origin: top left; animation: ovnav-dd-in .18s cubic-bezier(.2, .8, .2, 1) both; background: var(--bg-elevated, var(--bg-secondary, #111826)); border: 1px solid var(--border, rgba(255,255,255,.12)); box-shadow: 0 18px 44px rgba(0,0,0,.45); flex-direction: column; gap: 2px; }
            .openvibe-navbar .ovnav-dd:hover .ovnav-dd-menu, .openvibe-navbar .ovnav-dd.open .ovnav-dd-menu, .openvibe-navbar .ovnav-dd-menu:focus-within { display: flex; }
            .openvibe-navbar .ovnav-dd.is-dismissed .ovnav-dd-menu { display: none; }
            @keyframes ovnav-dd-in { from { opacity: 0; transform: translateY(calc(-6px * var(--ov-move, 1))) scale(.98); } to { opacity: 1; transform: none; } }
            html[data-ov-motion=off] .openvibe-navbar .ovnav-dd-menu { animation: none; }
            .openvibe-navbar .ovnav-chip { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; border-radius: 999px; font: 700 13px/1 inherit; color: var(--chip-c, var(--text-primary, #e6edf7)); background: color-mix(in srgb, var(--chip-c, var(--accent, #3b82f6)) 12%, transparent); border: 1px solid color-mix(in srgb, var(--chip-c, var(--accent, #3b82f6)) 38%, transparent); font-variant-numeric: tabular-nums; }
            /* all: unset took the focus ring too (4.388.0; UI note #445, Codex's light-theme walk of 12-09: Tab reached Your
               balances with no indicator, focused and blurred pixel-identical). */
            .openvibe-navbar .ovnav-chip:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            /* Every other control here that unsets itself lost its ring the same way (4.434.0; UI note #964, Codex's keyboard walk
               of 12-13: Git's Menu button, focused and blurred identical). Each gets it back, one step more specific than its unset. */
            .openvibe-navbar .openvibe-navbar-brand a:focus-visible, :where(.openvibe-navbar-brand) button.flame:focus-visible,
            .openvibe-navbar-dropdown .ovnav-chip--menu:focus-visible, .openvibe-navbar .ovnav-burger:focus-visible, .openvibe-navbar .ovnav-orb:focus-visible,
            .ovnav-drawer-net .ovnav-net-all:focus-visible, .ovnav-display .ovnav-seg button:focus-visible, .ovnav-chips-pop button:focus-visible,
            .openvibe-navbar-dropdown .ud-hbtn.ud-out:focus-visible { outline: 2px solid var(--accent-light, var(--accent, #3b82f6)); outline-offset: 2px; }
            .ovnav-chip[data-tone="gold"] { --chip-c: #fbbf24; } .ovnav-chip[data-tone="green"] { --chip-c: #4ade80; } .ovnav-chip[hidden] { display: none !important; }
            /* A single balance chip (computers): the same calm surface, the icon in its colour, the number in the text's. */
            .openvibe-navbar .ovnav-chip[data-tone] { color: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); border-color: color-mix(in srgb, var(--text-primary, #e6edf7) 13%, transparent); }
            .openvibe-navbar .ovnav-chip[data-tone] .ovnav-ic { color: var(--chip-c); width: 15px; height: 15px; }
            .openvibe-navbar .ovnav-chip[data-tone]:hover { background: color-mix(in srgb, var(--chip-c) 12%, transparent); border-color: color-mix(in srgb, var(--chip-c) 35%, transparent); }
            .openvibe-navbar-dropdown .ud-chips { display: flex; gap: 6px; flex-wrap: nowrap; margin-top: 6px; }
            .openvibe-navbar-dropdown-header .info { min-width: 0; flex: 1; }
            .openvibe-navbar-dropdown-header a.ud-me { color: inherit; text-decoration: none; display: block; line-height: 0; }
            .openvibe-navbar-dropdown-header a.name.ud-me { line-height: inherit; display: block; }
            .openvibe-navbar-dropdown-header a.name.ud-me:hover, .openvibe-navbar-dropdown-header a.name.ud-me:focus-visible { text-decoration: underline; }
            .openvibe-navbar-dropdown .ovnav-chip--menu { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; padding: 3px 10px; border-radius: 999px; font: 700 12px/1.2 inherit; color: var(--chip-c, #fbbf24); background: color-mix(in srgb, var(--chip-c, #fbbf24) 12%, transparent); border: 1px solid color-mix(in srgb, var(--chip-c, #fbbf24) 34%, transparent); }
            /* 4.119.0: the featured link's phone button */
            .openvibe-navbar .ovnav-featured-phone { all: unset; box-sizing: border-box; position: relative; cursor: pointer; display: none; width: 38px; height: 38px; border-radius: 999px; align-items: center; justify-content: center; flex: none; color: var(--accent-light, #60a5fa); background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent, #3b82f6) 35%, transparent); }
            .openvibe-navbar .ovnav-featured-phone::after { content: ''; position: absolute; inset: -5px; }
            .openvibe-navbar .ovnav-featured-phone :is(.ovnav-ic, svg, i) { width: 17px; height: 17px; font-size: 16px; }
            .openvibe-navbar .ovnav-featured-phone:focus-visible { outline: 2px solid var(--accent-light, #60a5fa); outline-offset: 2px; }
            .openvibe-navbar .ovnav-burger { all: unset; box-sizing: border-box; position: relative; cursor: pointer; display: none; width: 38px; height: 38px; border-radius: 11px; flex-direction: column; align-items: center; justify-content: center; gap: 4px; flex: none; }
            .openvibe-navbar .ovnav-burger span { display: block; width: 18px; height: 2px; border-radius: 2px; background: currentColor; transition: transform .2s, opacity .2s; }
            .openvibe-navbar .ovnav-burger[aria-expanded="true"] span:nth-child(1) { transform: translateY(6px) rotate(45deg); }
            .openvibe-navbar .ovnav-burger[aria-expanded="true"] span:nth-child(2) { opacity: 0; }
            .openvibe-navbar .ovnav-burger[aria-expanded="true"] span:nth-child(3) { transform: translateY(-6px) rotate(-45deg); }
            .openvibe-navbar .ovnav-burger:hover, .openvibe-navbar .ovnav-burger[aria-expanded="true"] { background: var(--accent-glow, rgba(59,130,246,.14)); }
            .ovnav-drawer { display: none; position: absolute; top: calc(100% + 6px); right: 8px; width: min(300px, calc(100vw - 16px)); padding: 7px; border-radius: 16px; z-index: 1001; flex-direction: column; gap: 2px;
                background: var(--bg-elevated, var(--bg-secondary, #111826)); border: 1px solid var(--border, rgba(255,255,255,.12)); box-shadow: 0 22px 48px rgba(0,0,0,.45);
                max-height: calc(100vh - var(--ovnav-h, 56px) - 16px); max-height: calc(100dvh - var(--ovnav-h, 56px) - 16px - env(safe-area-inset-bottom, 0px)); overflow-y: auto; overscroll-behavior: contain; }
            .ovnav-drawer.open { display: flex; animation: openvibe-slide-down .2s ease; }
            .ovnav-drawer a { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border-radius: 10px; color: var(--text-primary, #e6edf7); text-decoration: none; font-size: 14.5px; font-weight: 600; }
            .ovnav-drawer a.ovnav-sublink { padding-left: 34px; font-weight: 500; color: var(--text-secondary, #a8b3c4); }
            /* A featured link in the phone's menu: the same one accent, as a quiet line rather than a pill. */
            .ovnav-drawer a.ovnav-link--featured { color: var(--accent-light, #60a5fa); font-weight: 650; }
            .ovnav-drawer a.ovnav-link--featured .icon { color: var(--accent-light, #60a5fa); }
            .ovnav-drawer a.active { background: var(--accent-glow, rgba(59,130,246,.14)); }
            @media (hover: hover) { .ovnav-drawer a:hover { background: var(--accent-glow, rgba(59,130,246,.14)); } }
            .ovnav-drawer a[hidden] { display: none; }
            .ovnav-drawer .ud-label { padding: 10px 12px 3px; font-size: 12px; font-weight: 800; letter-spacing: .9px; text-transform: uppercase; color: var(--text-muted, #7d8aa0); }
            .ovnav-drawer-net:empty { display: none; } .ovnav-drawer-net { border-top: 1px solid var(--border, rgba(255,255,255,.08)); margin-top: 4px; }
            .ovnav-drawer-net a.ovnav-net { display: flex !important; }
            /* "Across OpenVibe" in the menu (owner, 2026-10-27: icons, and set apart from the site's own links): a tinted
               section, its own header with "All sites", a grid of the other sites, each with its mark. */
            .ovnav-drawer-net:not(:empty) { margin: 8px 0 0; padding: 6px; border: 0; border-radius: 13px; background: color-mix(in srgb, var(--accent, #3b82f6) 7%, transparent); }
            .ovnav-drawer-net .ovnav-net-head { display: flex; align-items: center; gap: 8px; padding: 6px 6px 8px; }
            .ovnav-drawer-net .ovnav-net-head .ud-label { padding: 0; flex: 1; }
            .ovnav-drawer-net .ovnav-net-all { all: unset; cursor: pointer; font-size: 12px; font-weight: 700; color: var(--accent-light, var(--accent, #60a5fa)); padding: 3px 6px; border-radius: 7px; }
            .ovnav-drawer-net .ovnav-net-all:hover, .ovnav-drawer-net .ovnav-net-all:focus-visible { background: var(--accent-glow, rgba(59,130,246,.14)); }
            .ovnav-drawer-net .ovnav-net-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px; }
            .ovnav-display { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 6px; padding: 10px 6px 4px; border-top: 1px solid var(--border, rgba(255,255,255,.08)); font-size: 12px; color: var(--text-muted, #7d8aa0); }
            .ovnav-display[hidden] { display: none; }
            .ovnav-display .ovnav-dl { flex-basis: 100%; font-size: 12px; font-weight: 800; letter-spacing: .9px; text-transform: uppercase; }
            .ovnav-display .ovnav-seg { display: inline-flex; border: 1px solid var(--border, rgba(255,255,255,.12)); border-radius: 9px; overflow: hidden; }
            .ovnav-display .ovnav-seg button { all: unset; cursor: pointer; padding: 6px 9px; font-size: 12px; font-weight: 650; color: var(--text-secondary, #a8b3c4); }
            .ovnav-display .ovnav-seg button[aria-pressed="true"] { background: var(--accent-strong, var(--accent, #3472d8)); color: var(--on-accent-strong, var(--on-accent, #fff)); }
            .ovnav-display .ovnav-seg button:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: -2px; }
            .ovnav-drawer .ovnav-display a { display: inline; padding: 6px 4px; margin-left: auto; font-size: 12px; color: var(--accent-light, var(--accent, #60a5fa)); }
            .ovnav-display a.ovnav-disp-row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 52px; margin: 0; padding: 4px 6px; border-radius: 14px; color: var(--text-primary, #e6edf7); text-decoration: none; }
            .ovnav-display a.ovnav-disp-row:hover { background: var(--bg-hover, rgba(255,255,255,.06)); }
            .ovnav-disp-ic { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; background: linear-gradient(150deg, hsl(285 72% 58% / .34), hsl(285 70% 38% / .18)); color: hsl(285 90% 82%); }
            .ovnav-disp-row > span:nth-child(2) { flex: 1; display: grid; gap: 1px; } .ovnav-disp-row b { font-size: 14px; } .ovnav-disp-row small { font-size: 12px; color: var(--text-muted, #7d8aa0); }
            .ovnav-disp-row[aria-expanded="true"] > svg:last-child { transform: rotate(180deg); }
            .ovnav-display .ovnav-disp { display: flex; align-items: center; gap: 8px; width: 100%; }
            .ovnav-display .ovnav-disp .ovnav-dl { flex-basis: auto; margin-right: auto; }
            .ovnav-display .ovnav-seg-ic button { display: inline-grid; place-items: center; width: 40px; height: 34px; padding: 0; }
            .ovnav-display .ovnav-seg-ic svg { width: 17px; height: 17px; }
            .ovnav-display a.ovnav-disp-more { display: inline-flex; align-items: center; gap: 6px; height: 34px; margin: 0; padding: 0 12px; border-radius: 9px; background: color-mix(in srgb, var(--accent, #3b82f6) 13%, transparent); color: var(--accent-light, #60a5fa); font-size: 12.5px; font-weight: 650; text-decoration: none; }
            .ovnav-display a.ovnav-disp-more svg { width: 16px; height: 16px; }
            .ovnav-display .ud-look { flex-basis: 100%; }
            .ovnav-drawer .ovnav-drawer-net a.ovnav-net { gap: 9px; padding: 8px; font-size: 13.5px; min-width: 0; }
            .ovnav-drawer .ovnav-drawer-net a.ovnav-net > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            /* Icons have their size and a faint ring before ov-icons.js draws them: nothing moves or pops when they arrive. */
            .ovnav-drawer .ov-icon { display: inline-block; flex: none; width: 24px; height: 24px; border-radius: 50%; }
            .ovnav-drawer .ov-icon[data-size="22"] { width: 22px; height: 22px; }
            /* An app icon (design rule 142) holds its square at its size before ov-icons.js draws it, on every page. */
            .ov-appicon { display: inline-block; flex: none; width: var(--ova-size, 56px); height: var(--ova-size, 56px); border-radius: var(--ov-app-corner, 22.5%); vertical-align: middle; }
            .ov-appicon[data-size="20"] { --ova-size: 20px; } .ov-appicon[data-size="26"] { --ova-size: 26px; } .ov-appicon[data-size="32"] { --ova-size: 32px; }
            .ov-appicon[data-size="44"] { --ova-size: 44px; } .ov-appicon[data-size="56"] { --ova-size: 56px; } .ov-appicon[data-size="64"] { --ova-size: 64px; }
            .ov-appicon:empty { background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); }
            .ovnav-drawer .ov-appicon > .ov-icon { width: 100%; height: 100%; border-radius: 0; }
            .ovnav-drawer .ov-icon:empty { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--accent, #3b82f6) 26%, transparent); background: color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent); }
            /* Several balance chips fold into one on a phone (owner, 2026-10-27: the two currencies pushed out the site
               switcher next to the logo); a tap lists each in full. */
            /* The balances (owner, 2026-10-28: "the coins and vibes badges look a little weird… polish… use the space"): one
               calm pill on the bar's own surface, each balance a coloured icon and a plain number, a hairline between. */
            /* The balances: one pill, one showing (purse.js turns between them). */
            .openvibe-navbar .ovnav-chip.ovnav-chip--all { display: inline-grid; gap: 0; padding: 0 1px; font-size: 13px; --chip-c: var(--text-primary, #e6edf7); background: color-mix(in srgb, var(--text-primary, #e6edf7) 6%, transparent); border-color: color-mix(in srgb, var(--text-primary, #e6edf7) 13%, transparent); }
            .openvibe-navbar .ovnav-chip--all:hover, .openvibe-navbar .ovnav-chip--all[aria-expanded="true"] { background: color-mix(in srgb, var(--text-primary, #e6edf7) 11%, transparent); }
            .ovnav-chip-mini { grid-area: 1 / 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 0 7px; color: var(--text-primary, #e6edf7); opacity: 0; }
            .ovnav-chip-mini.is-on { opacity: 1; }
            .ovnav-chip-mini .ovnav-ic { color: var(--chip-c, inherit); width: 15px; height: 15px; }
            .ovnav-chip-mini[data-tone="gold"] { --chip-c: #fbbf24; } .ovnav-chip-mini[data-tone="green"] { --chip-c: #4ade80; }
            .openvibe-navbar-right.has-chips-all .ovnav-chip[data-chip-id] { display: none; }
            .ovnav-chips-pop { position: absolute; top: calc(100% + 6px); right: 8px; z-index: 1002; min-width: 220px; padding: 6px; border-radius: 14px; display: none; flex-direction: column; gap: 2px;
                background: var(--bg-elevated, var(--bg-secondary, #111826)); border: 1px solid var(--border, rgba(255,255,255,.12)); box-shadow: 0 18px 40px rgba(0,0,0,.45); }
            .ovnav-chips-pop.open { display: flex; animation: openvibe-slide-down .18s ease; }
            .ovnav-chips-pop button { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; font-size: 14px; color: var(--text-primary, #e6edf7); }
            .ovnav-chips-pop button:hover, .ovnav-chips-pop button:focus-visible { background: var(--accent-glow, rgba(59,130,246,.14)); }
            .ovnav-chips-pop button .ovnav-ic { color: var(--chip-c, inherit); width: 16px; height: 16px; }
            .ovnav-chips-pop button[data-tone="gold"] { --chip-c: #fbbf24; } .ovnav-chips-pop button[data-tone="green"] { --chip-c: #4ade80; }
            .ovnav-chips-pop b { margin-left: auto; font-variant-numeric: tabular-nums; }
            @media (max-width: 860px) { .openvibe-navbar .ovnav-burger, .openvibe-navbar .ovnav-featured-phone { display: inline-flex; } .openvibe-navbar .openvibe-navbar-links, .openvibe-navbar .openvibe-navbar-spacer { display: none; } .openvibe-navbar .openvibe-navbar-right { margin-left: auto; } .openvibe-navbar .ovnav-chip .ovnav-ic + .ovnav-chip-v:empty { display: none; } }
            @media (max-width: 420px) { .openvibe-navbar .ovnav-chip { padding: 0 8px; height: 30px; font-size: 12px; } }
            /* A narrow phone never draws the site's name over the bar's buttons (owner, 2026-10-28: on openvibe.games, signed
               in, the name ran under the launcher and the magnifier). The name gives way with an ellipsis, and up to 440px
               the folded balances show the first one only (a tap lists them all). */
            .openvibe-navbar .openvibe-navbar-brand { flex: 0 1 auto; }
            .openvibe-navbar .openvibe-navbar-brand .flame { flex: none; }
            .openvibe-navbar .openvibe-navbar-brand .name { display: block; min-width: 0; white-space: nowrap; overflow-x: clip; text-overflow: ellipsis; }
            /* Both balances on every phone (the owner, 2026-10-28: "you can only see one… use the full space"): the pill
               tightens instead of folding to one. */
            @media (max-width: 400px) { .openvibe-navbar .openvibe-navbar-right { gap: 1px; } .openvibe-navbar .openvibe-navbar-brand { gap: 4px; }
                .openvibe-navbar { padding-left: 8px; padding-right: 6px; gap: 2px; } .openvibe-navbar .ovnav-burger { width: 34px; } .openvibe-navbar .ovnav-featured-phone { width: 34px; height: 34px; } .openvibe-navbar .openvibe-navbar-avatar { width: 32px; height: 32px; box-sizing: border-box; }
                .openvibe-navbar .openvibe-navbar-brand .name { font-size: 16.5px; letter-spacing: -.25px; } .openvibe-navbar .openvibe-navbar-brand .flame { min-width: 28px; height: 28px; padding: 0 2px; } .openvibe-navbar .openvibe-navbar-brand .flame .ov-mark { width: 34px !important; } }
            /* Under 350px the mark alone names the site, so both balances keep their icons (a number alone says nothing). */
            @media (max-width: 350px) { .openvibe-navbar .openvibe-navbar-brand .name { display: none; } }
            /* The site's name reads whole on a signed-in phone (the owner, 2026-11-02: "the label or the branding of the
               website you're on seems to get cut off", openvibe.live showing "Li…" beside 161k | 400, the messages, the bell
               and the picture). Up to 480px the two balances stack in one pill, each with its icon (both still show, as asked
               on 10-28): the pill is about 53px instead of 90-103px, and the name has that room. */
            .openvibe-navbar-brand .flame { font-size: 18px; text-decoration: none; color: var(--accent, #3b82f6); display: inline-grid; place-items: center; width: 28px; height: 28px; flex: none; }
            .openvibe-navbar-brand .name { display: inline-flex; align-items: baseline; font-size: 15px; font-weight: 700; letter-spacing: -.3px; white-space: nowrap; line-height: 1; }
            /* Segments: subdomain · OpenVibe · TLD. The part that names *this* site is the loud one. */
            .openvibe-navbar-brand .b-sub { color: var(--text-primary, #e0e0e0); }
            .openvibe-navbar-brand .b-core { color: var(--text-primary, #e0e0e0); }
            .openvibe-navbar-brand .b-tld { color: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-navbar-brand.has-sub .b-core { color: var(--text-secondary, #b0b0b8); font-weight: 600; }
            .openvibe-navbar-brand.has-sub .b-tld { color: var(--text-secondary, #b0b0b8); font-weight: 600; }
            .openvibe-navbar-brand .b-dot { color: var(--accent, #3b82f6); opacity: .75; margin: 0 1px; font-weight: 800; }
            .openvibe-navbar-brand .b-sub, .openvibe-navbar-brand .b-core, .openvibe-navbar-brand .b-tld { transition: color .2s, opacity .2s; }
            .openvibe-navbar-brand:hover .b-tld, .openvibe-navbar-brand:hover .b-sub { color: var(--accent-light, #60a5fa); }
            .openvibe-navbar-brand:hover .b-dot { opacity: 1; }
            .openvibe-navbar-brand .b-tag { font-size: 9px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--accent-light, #60a5fa); background: var(--accent-glow, rgba(59,130,246,.14)); border-radius: 4px; padding: 2px 5px; margin-left: 6px; align-self: center; }
            /* Compact: drop the trailing segments on narrow viewports, keep what identifies the page. */
            .openvibe-navbar[data-compact="always"] .openvibe-navbar-brand.has-sub .b-core,
            .openvibe-navbar[data-compact="always"] .openvibe-navbar-brand.has-sub .b-tld,
            .openvibe-navbar[data-compact="always"] .openvibe-navbar-brand.has-sub .b-dot { display: none; }
            @media (max-width: 860px) {
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand.has-sub .b-core,
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand.has-sub .b-tld,
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand.has-sub .b-dot { display: none; }
            }
            @media (min-width: 401px) and (max-width: 480px) {
                .openvibe-navbar .openvibe-navbar-brand .flame .ov-mark { width: 28px !important; }
                .openvibe-navbar .openvibe-navbar-brand .name { font-size: 17px; letter-spacing: -.25px; }
                .openvibe-navbar .openvibe-navbar-brand { gap: 4px; }
            }
            @media (max-width: 480px) {
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand:not(.has-sub):not(.joined):not(.own-core) .b-core,
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand:not(.has-sub):not(.joined):not(.own-core) .b-dot { display: none; }
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand .b-tag { display: none; }
                /* Only the site's word beside the mark (4.437.0, the owner on Live: "move closer to OV logo"): one even 6 px gap, not 9. */
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand:not(.has-sub):not(.joined):not(.own-core) .ovnav-brand { gap: 6px; } .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand:not(.has-sub):not(.joined):not(.own-core) .name { font-size: 19px; }
                .openvibe-navbar[data-compact="auto"] .openvibe-navbar-brand:not(.has-sub):not(.joined):not(.own-core) .ovnav-brand .flame { padding-right: 0; }
            }
            .openvibe-navbar-links a .icon { margin-right: 5px; opacity: .8; }
            .openvibe-navbar-dropdown-menu .ud-label { padding: 8px 10px 3px; font-size: 12px; font-weight: 800; letter-spacing: .9px; text-transform: uppercase; color: var(--text-muted, #7d8aa0); }
            .openvibe-navbar-dropdown-menu .ud-val { margin-left: auto; font-weight: 600; font-size: 12.5px; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown-menu .icon { display: inline-grid; place-items: center; width: 22px; flex: none; }
            .openvibe-navbar-dropdown-header { background: linear-gradient(180deg, color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent), transparent); }
            .openvibe-navbar-dropdown-header img { border-radius: 50%; box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #3b82f6) 55%, transparent); }
            .openvibe-navbar-dropdown-header .ud-wallet { display: inline-block; margin-right: 6px; }
            .openvibe-navbar-dropdown-header .ud-wallet[hidden] { display: none; }
            .openvibe-navbar-dropdown-header .ud-vibes a { color: var(--success-text, #4ade80); background: rgba(74,222,128,.12); border-color: rgba(74,222,128,.3); }
            .openvibe-navbar-dropdown-header .ud-wallet a { display: inline-flex; align-items: center; gap: 5px; margin-top: 5px; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 700; text-decoration: none; color: var(--warning-text, #fbbf24); background: rgba(251,191,36,.12); border: 1px solid rgba(251,191,36,.3); }
            .openvibe-navbar-dropdown-menu .sep { height: 1px; background: var(--border, #333340); margin: 4px -8px; }

            .openvibe-navbar-links { display: flex; align-items: center; gap: 2px; margin-left: 2px; }
            .openvibe-navbar-links > *, .openvibe-navbar-right { flex: none; white-space: nowrap; }
            @media (min-width: 861px) { .openvibe-navbar .openvibe-navbar-brand { flex: none; } }
            .openvibe-navbar-links > .ovnav-out { display: none; }
            .openvibe-navbar-links > .ovnav-mi { display: contents; }
            .openvibe-navbar-links > .ovnav-mi.ovnav-out { display: none; }
            .openvibe-navbar-links a {
                display: inline-flex; align-items: center; gap: 8px; box-sizing: border-box; min-height: 40px;
                padding: 0 13px; border-radius: 12px; font-size: 14.5px; font-weight: 600; letter-spacing: -.005em; line-height: 1;
                color: var(--text-secondary, #b0b0b8); text-decoration: none;
                transition: background-color .15s, color .15s, transform .12s;
            }
            .openvibe-navbar-links a:hover { background: color-mix(in srgb, var(--text-primary, #e0e0e0) 7%, transparent); color: var(--text-primary, #e0e0e0); }
            .openvibe-navbar-links a:active { transform: scale(.97); }
            .openvibe-navbar-links a:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 2px; }
            .openvibe-navbar-links a.active { background: color-mix(in srgb, var(--accent, #3b82f6) 14%, transparent); color: var(--accent-light, #60a5fa); }
            /* Our glyphs, drawn in line at 20 px (below 18.4 px they turn solid: the bar's 14 px icons were). */
            .openvibe-navbar-links a .icon { display: inline-grid; place-items: center; width: 20px; height: 20px; margin: 0; opacity: .85; }
            .openvibe-navbar-links a .icon .ovnav-ic { font-size: 17.4px; width: 20px; height: 20px; }
            .openvibe-navbar-links a .icon svg { width: 20px; height: 20px; }
            .openvibe-navbar-links a.active .icon, .openvibe-navbar-links a:hover .icon { opacity: 1; }
            .openvibe-navbar .ovnav-caret { flex: none; width: 16px; height: 16px; margin: 0 -3px 0 -2px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; opacity: .75; transition: transform .2s cubic-bezier(.2, 1.2, .3, 1); }
            .openvibe-navbar .ovnav-dd.open > a .ovnav-caret, .openvibe-navbar .ovnav-dd:hover > a .ovnav-caret { transform: rotate(180deg); }
            .openvibe-navbar .ovnav-dd-menu a.ovnav-sublink { display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 12px; border-radius: 10px; font-size: 14.5px; font-weight: 600; color: var(--text-primary, #e6edf7); }
            .openvibe-navbar .ovnav-dd-menu a.ovnav-sublink .icon { width: 20px; height: 20px; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar .ovnav-dd-menu a.ovnav-sublink:hover { background: color-mix(in srgb, var(--accent, #3b82f6) 10%, transparent); }
            .openvibe-navbar .ovnav-dd-menu a.ovnav-sublink:hover .icon { color: var(--accent-light, #60a5fa); }
            html[data-ov-motion=off] .openvibe-navbar .ovnav-caret, html[data-ov-motion=off] .openvibe-navbar-links a { transition: none; }
            /* A featured link (4.117.0): one quiet accent pill with its glyph, for the piece a site is
               built around (the Node on the Network). Deliberate, not loud: one hairline, one tint, the
               glyph, and nothing that moves. */
            .openvibe-navbar-links a.ovnav-link--featured {
                display: inline-flex; align-items: center; gap: 6px; padding: 5px 12px 5px 10px;
                border-radius: 999px; font-weight: 650; color: var(--accent-light, #60a5fa);
                border: 1px solid color-mix(in srgb, var(--accent, #3b82f6) 30%, transparent);
                background: color-mix(in srgb, var(--accent, #3b82f6) 9%, transparent);
                transition: none;
            }
            .openvibe-navbar-links a.ovnav-link--featured:hover { background: color-mix(in srgb, var(--accent, #3b82f6) 15%, transparent); color: var(--accent-light, #60a5fa); }
            .openvibe-navbar-links a.ovnav-link--featured .icon { opacity: 1; margin-right: 0; color: var(--accent-light, #60a5fa); }
            .openvibe-navbar-links a.ovnav-link--featured .ovnav-ic { width: 15px; height: 15px; }

            .openvibe-navbar-spacer { flex: 1; }

            .openvibe-navbar-right { display: flex; align-items: center; gap: 6px; }
            /* The person (or Sign In) is last, after the menu button, with a little air between them. */
            .openvibe-navbar .ovnav-burger + :is(.openvibe-navbar-avatar), .openvibe-navbar .ovnav-burger + :is(.openvibe-navbar-login) { margin-left: 3px; }
            .openvibe-navbar .ovnav-burger + .openvibe-navbar-login { margin-left: 6px; }
            /* The OpenVibe menu's button (4.187.0; the owner's pick of 2026-11-10: a search bar over three apps). Under
               the pointer its parts lift in turn; while the menu loads the apps breathe; open, the bar and the apps cross
               into the close mark. Transform, opacity and fill only, and nothing moves while it rests. */
            .openvibe-navbar .ovnav-orb { all: unset; box-sizing: border-box; position: relative; display: inline-grid; place-items: center; flex: none; width: 34px; height: 34px; border-radius: 11px; cursor: pointer; color: var(--text-secondary, #a8b3c4); --ovo-a: var(--accent-light, var(--accent, #60a5fa)); --ovo-b: color-mix(in oklab, var(--accent, #3b82f6) 45%, #e879f9); }
            .openvibe-navbar .ovnav-orb::before { content: ""; position: absolute; inset: -3px; border-radius: 50%; background: radial-gradient(closest-side, color-mix(in srgb, var(--accent, #3b82f6) 38%, transparent), transparent); opacity: 0; transform: scale(.5); transition: opacity .25s, transform .4s cubic-bezier(.2,1.4,.3,1); pointer-events: none; }
            .openvibe-navbar .ovnav-orb:hover::before, .openvibe-navbar .ovnav-orb:focus-visible::before, .openvibe-navbar .ovnav-orb[aria-expanded="true"]::before { opacity: 1; transform: none; }
            .openvibe-navbar .ovnav-orb svg { position: relative; display: block; overflow: visible; }
            .ovmb { display: block; overflow: visible; transition: filter .3s; }
            .ovmb-bar { fill: transparent; stroke: currentColor; stroke-width: 1.7; }
            .ovmb-dot { fill: currentColor; }
            .ovmb-spark { fill: none; stroke: var(--ovo-a, var(--accent-light, #60a5fa)); stroke-width: 0; }
            .ovmb-words { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; opacity: .6; }
            .ovmb-app { fill: currentColor; opacity: .42; }
            .ovmb-lit { fill: var(--ovo-a, var(--accent-light, #60a5fa)); }
            .ovmb :is(.ovmb-bar), .ovmb :is(.ovmb-dot), .ovmb :is(.ovmb-words), .ovmb :is(.ovmb-spark), .ovmb :is(.ovmb-app), .ovmb :is(.ovmb-lit) { transform-box: fill-box; transform-origin: center; transition: transform .5s cubic-bezier(.2,1.3,.3,1), fill .3s, stroke-width .3s, opacity .25s; }
            .ovmb-a0 { transition-delay: .03s; } .ovmb-a1 { transition-delay: .06s; } .ovmb-a2 { transition-delay: .09s; }
            /* Under the pointer (and once, the first time it is seen): the tabs lift in turn and light up, the spark
               turns, your face brightens, and the mark glows in the accent. */
            :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb:not(.is-x) :is(.ovmb-bar), :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb:not(.is-x) :is(.ovmb-app), :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb:not(.is-x) :is(.ovmb-lit) { animation: ovmb-wave .7s ease-in-out both; }
            .ovmb .ovmb-a0, .ovmb .ovmb-lit { animation-delay: .08s; } .ovmb .ovmb-a1 { animation-delay: .15s; } .ovmb .ovmb-a2 { animation-delay: .22s; }
            :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb:not(.is-x) .ovmb-spark { animation: ovmb-twinkle .8s cubic-bezier(.3,1.4,.4,1) both; }
            :is(.ovnav-orb, .ovs-orb):is(:hover, :focus-visible) .ovmb:not(.is-x) { filter: drop-shadow(0 0 3px color-mix(in srgb, var(--ovo-a, #60a5fa) 70%, transparent)); }
            :is(.ovnav-orb, .ovs-orb):is(:hover, :focus-visible) .ovmb-app { fill: var(--ovo-a, var(--accent-light, #60a5fa)); opacity: .75; }
            :is(.ovnav-orb, .ovs-orb):is(:hover, :focus-visible) .ovmb-dot { fill: var(--text-primary, #e6edf7); }
            :is(.ovnav-orb, .ovs-orb):is(:hover, :focus-visible) .ovmb-words { opacity: .9; transform: scaleX(1.25); }
            /* Something runs for you (an agent working, set by the menu's stack): the spark turns slowly. */
            .ovnav-orb.is-working .ovmb:not(.is-x) .ovmb-spark { animation: ovmb-spin 2.4s linear infinite; }
            /* While the menu loads: the tabs breathe in turn. */
            .ovnav-orb.is-busy .ovmb-app { animation: ovmb-busy .9s ease-in-out infinite; }
            /* Open: the bar is one stroke of the close mark, the three tabs the other; your face and the spark go. */
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-bar), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-dot), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-words), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-spark), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-app), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-lit), .ovmb.is-x :is(.ovmb-bar), .ovmb.is-x :is(.ovmb-dot), .ovmb.is-x :is(.ovmb-words), .ovmb.is-x :is(.ovmb-spark), .ovmb.is-x :is(.ovmb-app), .ovmb.is-x :is(.ovmb-lit) { animation: none; }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb .ovmb-bar, .ovmb.is-x .ovmb-bar { transform: translateY(4.1px) rotate(45deg) scale(.92, .38); fill: var(--ovo-a, var(--accent-light, #60a5fa)); stroke-width: 0; }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-dot), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-words), :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb :is(.ovmb-spark), .ovmb.is-x :is(.ovmb-dot), .ovmb.is-x :is(.ovmb-words), .ovmb.is-x :is(.ovmb-spark) { transform: scale(0); opacity: 0; }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb .ovmb-app, .ovmb.is-x .ovmb-app { fill: var(--ovo-a, var(--accent-light, #60a5fa)); opacity: 1; }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb .ovmb-a0, .ovmb.is-x .ovmb-a0 { transform: translate(2.4px, -1.2px) rotate(-45deg) scale(1.12, .55); }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb .ovmb-a1, .ovmb.is-x .ovmb-a1 { transform: translate(0, -5.2px) rotate(-45deg) scale(1.12, .55); }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb .ovmb-a2, .ovmb.is-x .ovmb-a2 { transform: translate(-2.4px, -9.2px) rotate(-45deg) scale(1.12, .55); }
            :is(.ovnav-orb[aria-expanded="true"], .ovs-orb.is-x) .ovmb .ovmb-lit, .ovmb.is-x .ovmb-lit { transform: translate(2.4px, -1.2px) rotate(-45deg) scale(1.12, .55); opacity: 0; }
            /* A close mark that arrives already made (the Dock's sheet) forms from the button it came from. */
            .ovmb.is-forming :is(.ovmb-bar), .ovmb.is-forming :is(.ovmb-app) { animation: ovmb-form .5s cubic-bezier(.2,1.3,.3,1) both; }
            @keyframes ovmb-form { from { transform: none; } }
            /* At rest, every 9 s: the light walks across the places and comes home (Calm and Off leave it still). */
            /* 4.344.0: three walks after the page opens, then the orb rests (hover still plays it). An endless loop inside an
               SVG repaints and re-layers the whole page every frame (Live's channel page, idle at 4x CPU: most of 8.5 s per 10 s). */
            .ovnav-orb:not([aria-expanded="true"]):not(:hover) .ovmb:not(.is-x) .ovmb-lit { animation: ovmb-walk 9s cubic-bezier(.5,0,.3,1) 3s 3; }
            @keyframes ovmb-walk { 0%, 62%, 100% { transform: none; } 70%, 74% { transform: translateX(6.4px); } 82%, 86% { transform: translateX(12.8px); } 94% { transform: translateX(0); } }
            @keyframes ovmb-wave { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(calc(-2.4px * var(--ov-move, 1))); } }
            @keyframes ovmb-twinkle { 0% { transform: none; } 50% { transform: rotate(45deg) scale(1.45); } 100% { transform: rotate(90deg); } }
            @keyframes ovmb-spin { to { transform: rotate(360deg); } }
            @keyframes ovmb-busy { 0%, 100% { transform: scale(.72); opacity: .35; } 50% { transform: scale(1.12); opacity: .9; } }
            html[data-ov-motion=reduced] .ovmb :is(.ovmb-lit), html[data-ov-motion=reduced] .ovmb :is(.ovmb-spark), html[data-ov-motion=reduced] .ovmb :is(.ovmb-app) { animation-duration: 18s; }
            html[data-ov-motion=reduced] :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb :is(.ovmb-bar), html[data-ov-motion=reduced] :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb :is(.ovmb-app), html[data-ov-motion=reduced] :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb :is(.ovmb-lit), html[data-ov-motion=reduced] :is(.ovnav-orb, .ovs-orb):is(:hover, .ovo-intro) .ovmb :is(.ovmb-spark) { animation-duration: 1.4s; }
            html[data-ov-motion=off] .ovmb :is(.ovmb-bar), html[data-ov-motion=off] .ovmb :is(.ovmb-dot), html[data-ov-motion=off] .ovmb :is(.ovmb-words), html[data-ov-motion=off] .ovmb :is(.ovmb-spark), html[data-ov-motion=off] .ovmb :is(.ovmb-app), html[data-ov-motion=off] .ovmb :is(.ovmb-lit) { animation: none !important; transition: none; }
            .openvibe-navbar .ovnav-orb[aria-expanded="true"] { color: var(--text-primary, #e6edf7); }
            .openvibe-navbar :is(.ovnav-orb), .openvibe-navbar :is(.openvibe-bell), .openvibe-navbar :is(.openvibe-navbar-avatar) { transition: transform .18s cubic-bezier(.2, 1.4, .3, 1), background-color .15s, color .15s; }
            .openvibe-navbar :is(.ovnav-orb):active, .openvibe-navbar :is(.openvibe-bell):active, .openvibe-navbar :is(.openvibe-navbar-avatar):active { transform: scale(.9); }
            .openvibe-navbar .openvibe-navbar-brand .ovnav-orb { margin-left: 1px; }
            /* The menu button is the orb, at the bar's right on every width (4.148.0 a phone; 4.193.0 a computer too: the
               owner, "on the right, even on desktop"). The orb beside the name is not drawn where this one is. */
            .openvibe-navbar .ovnav-orb.ovnav-burger { display: inline-grid; }
            .openvibe-navbar:has(.ovnav-burger) .ovnav-orb:not(.ovnav-burger) { display: none; }
            /* At the bar's right edge its tap area grows to the left (the brand orb's reached 12 px right, past the screen). */
            .openvibe-navbar .ovnav-orb.ovnav-burger::after { inset: -6px -4px -6px -10px; }
            .openvibe-navbar .ovnav-orb.ovnav-burger:hover, .openvibe-navbar .ovnav-orb.ovnav-burger[aria-expanded="true"] { background: none; }
            @media (max-width: 860px) { .openvibe-navbar .ovnav-orb.ovnav-burger { display: inline-grid; } }
            @media (max-width: 400px) { .openvibe-navbar .ovnav-orb { width: 28px; height: 32px; } }
            /* Messages (4.25.0; the owner, 2026-10-28: the floating DM button was "buggy as hell on mobile… app style"): a
               site that has messages puts them in the bar beside the bell, with the unread count, instead of a bubble
               over the page. */
            .ovnav-ovg { width: 1.15em; height: 1.15em; flex: none; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; overflow: visible; vertical-align: -.2em; }
            .ovnav-chip .ovnav-ovg, .ovnav-chip-mini .ovnav-ovg, .ovnav-chips-pop .ovnav-ovg { stroke-width: 2.3; }
            .ovnav-ovg > .ovg-s { display: none; fill: currentColor; stroke: none; }
            .ovnav-ovg > .ovg-s .ln { fill: none; stroke: currentColor; stroke-width: 2.6px; }
            html[data-ov-icons=solid] .ovnav-ovg.has-s, .ovnav-ab.is-here .ovnav-ovg.has-s { stroke-width: 0; }
            html[data-ov-icons=solid] .ovnav-ovg.has-s > .ovg-s, .ovnav-ab.is-here .ovnav-ovg.has-s > .ovg-s { display: inline; }

            .openvibe-navbar-avatar {
                width: 32px; height: 32px; border-radius: 50%; cursor: pointer;
                border: 2px solid var(--border, #333340); transition: border-color .2s;
                object-fit: cover;
            }
            .openvibe-navbar-avatar:hover { border-color: var(--accent, #3b82f6); }
            .openvibe-navbar .ovnav-avatar-wrap { position: relative; display: inline-flex; flex: none; }
            .openvibe-navbar .ovnav-avatar-count { position: absolute; top: -5px; right: -6px; min-width: 17px; height: 17px; padding: 0 4px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; border-radius: 999px; background: color-mix(in srgb, var(--live-red, #e5484d), #000 20%); color: #fff; font-family: inherit; font-size: 10px; font-weight: 700; line-height: 1; }
            .openvibe-navbar .ovnav-avatar-count[hidden] { display: none; }

            /* Sign in: a filled circle where the person's picture will be; a figure and an arrow coming in take turns. */
            .openvibe-navbar-login { display: inline-grid; place-items: center; background: var(--accent-strong, #1d4ed8); color: var(--on-accent-strong, #fff); border: none; cursor: pointer; text-decoration: none; transition: filter .15s, box-shadow .25s, transform .18s cubic-bezier(.2, 1.4, .3, 1); }
            .openvibe-navbar-login:hover, .openvibe-navbar-login:focus-visible { filter: brightness(1.12); box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent, #3b82f6) 28%, transparent); }
            .openvibe-navbar-login:active { transform: scale(.9); }
            .ovsi { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; overflow: visible; }
            /* 4.344.0: three turns, then the person rests (hover shows the arrow): see the orb's walk. */
            .ovsi-p { animation: ovsi-p 6s ease-in-out 2s 3; }
            .ovsi-a { opacity: 0; animation: ovsi-a 6s ease-in-out 2s 3; }
            :hover > .ovsi .ovsi-p { animation: none; opacity: 0; }
            :hover > .ovsi .ovsi-a { animation: none; opacity: 1; }
            html[data-ov-motion=off] .ovsi :is(.ovsi-p), html[data-ov-motion=off] .ovsi :is(.ovsi-a) { animation: none; }
            .ovsi-o { opacity: 0; stroke-dasharray: 30 39; }
            /* 4.248.0 (the owner, 11-14: "the spinning circle should be on the outer rim … animated better"): signing in, a
               comet of light runs around the button's rim (not inside its glyph), the glyph breathing within. */
            .openvibe-navbar-login { position: relative; }
            .openvibe-navbar-login.is-going::before { content: ''; position: absolute; inset: -4px; border-radius: 50%; pointer-events: none;
                background: conic-gradient(from 0deg, transparent 0 52%, color-mix(in srgb, var(--accent-light, #93c5fd) 40%, transparent) 70%, var(--accent-light, #93c5fd) 92%, #fff 100%);
                -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.5px)); mask: radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 2.5px));
                animation: ovsi-rim .85s linear infinite; filter: drop-shadow(0 0 4px color-mix(in srgb, var(--accent, #3b82f6) 70%, transparent)); }
            .is-going .ovsi-o { display: none; }
            .is-going .ovsi-p { opacity: .85; animation: ovsi-breathe 1.1s ease-in-out infinite; transform-origin: 12px 12px; }
            @keyframes ovsi-rim { to { transform: rotate(1turn); } }
            @keyframes ovsi-breathe { 50% { opacity: .5; transform: scale(.9); } }
            html[data-ov-motion=reduced] .openvibe-navbar-login.is-going::before { animation-duration: 1.6s; }
            html[data-ov-motion=off] .openvibe-navbar-login.is-going::before { animation: none; background: color-mix(in srgb, var(--accent-light, #93c5fd) 70%, transparent); }
            html[data-ov-motion=off] .is-going .ovsi-p { animation: none; }
            @keyframes ovsi-p { 0%, 62%, 100% { opacity: 1; transform: none; } 70%, 92% { opacity: 0; transform: translateX(4px); } }
            @keyframes ovsi-a { 0%, 62%, 100% { opacity: 0; transform: translateX(-5px); } 70%, 92% { opacity: 1; transform: none; } }
            @keyframes ovsi-go { to { stroke-dashoffset: -69; } }
            /* 4.148.0 (the owner, 11-08: "the things need to be more consistent in the nav bar in size"): one height for
               every control at the bar's right, 36 px (34 px on a phone under 400 px): Sign In, the orb, messages, the
               picture, the balances and a featured link. The orb draws its dots at 26 px (24) so it reads as large as
               Sign In beside it; Sign In's corners follow the orb's. */
            .openvibe-navbar .ovnav-orb { width: 36px; height: 36px; }
            .openvibe-navbar .ovnav-orb svg { width: 26px; height: 26px; }
            .openvibe-navbar .ovnav-featured-phone { width: 36px; height: 36px; }
            .openvibe-navbar .openvibe-navbar-avatar { width: 36px; height: 36px; box-sizing: border-box; }
            .openvibe-navbar .ovnav-chip { height: 36px; }
            .openvibe-navbar .openvibe-navbar-login { box-sizing: border-box; width: 36px; height: 36px; padding: 0; border-radius: 50%; }
            @media (max-width: 400px) {
                .openvibe-navbar .ovnav-orb, .openvibe-navbar .ovnav-featured-phone, .openvibe-navbar .openvibe-navbar-avatar { width: 34px; height: 34px; }
                .openvibe-navbar .ovnav-orb svg { width: 24px; height: 24px; }
                .openvibe-navbar .ovnav-chip, .openvibe-navbar .openvibe-navbar-login { height: 34px; }
                .openvibe-navbar .openvibe-navbar-login { width: 34px; }
            }

            /* The account's block (4.188.0): not a popup. It rests in the bar out of sight and is a block of the menu's
               You tab while the menu is open: no position, no shadow, no height of its own. */
            .openvibe-navbar-dropdown { display: none; flex-direction: column; border: 1px solid var(--border, #333340); }
            .openvibe-navbar-dropdown > * { flex-shrink: 0; }
            .ovh-account > .openvibe-navbar-dropdown.ovnav-account .openvibe-navbar-dropdown-header .ud-hbtn { min-width: 44px; min-height: 44px; }
            .ovh-account > .openvibe-navbar-dropdown.ovnav-account { display: flex; overflow: hidden; margin: 2px 4px 10px; border-radius: 16px;
                background: color-mix(in srgb, var(--text-primary, #e6edf7) 4%, transparent); border-color: color-mix(in srgb, var(--text-primary, #e6edf7) 10%, transparent); }
            @keyframes openvibe-slide-down { from { transform: translateY(-8px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
            .ov-pop { transform-origin: var(--ov-pop-x, 50%) var(--ov-pop-y, 0); animation: ov-pop .34s cubic-bezier(.2, 1.1, .3, 1) both !important; }
            .ov-pop-out { transform-origin: var(--ov-pop-x, 50%) var(--ov-pop-y, 0); animation: ov-pop-out .16s ease-in both !important; pointer-events: none; }
            @keyframes ov-pop { 0% { opacity: 0; transform: scale(.88); clip-path: circle(0 at var(--ov-pop-x, 50%) var(--ov-pop-y, 0)); filter: blur(5px); } 55% { opacity: 1; filter: blur(0); } 100% { opacity: 1; transform: none; clip-path: circle(150% at var(--ov-pop-x, 50%) var(--ov-pop-y, 0)); } }
            @keyframes ov-pop-out { to { opacity: 0; transform: scale(.94); filter: blur(3px); } }
            @keyframes ov-fade { from { opacity: 0; } }
            @keyframes ov-pop-calm { from { opacity: 0; transform: scale(.97); } }
            html[data-ov-motion=reduced] .ov-pop { animation-name: ov-pop-calm !important; animation-duration: .18s !important; }
            html[data-ov-motion=reduced] .ov-pop-out { animation-name: ov-fade !important; animation-duration: .12s !important; animation-direction: reverse !important; }

            .openvibe-navbar-dropdown-header {
                padding: 12px 10px 12px 14px; border-bottom: 1px solid var(--border, #333340);
                display: flex; align-items: center; gap: 11px;
            }
            .openvibe-navbar-dropdown-header img { width: 40px; height: 40px; border-radius: 50%; }
            .openvibe-navbar-dropdown-header .ud-hacts { display: flex; gap: 2px; align-self: flex-start; }
            .openvibe-navbar-dropdown .ud-hbtn { display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; color: var(--text-secondary, #a8b3c4); text-decoration: none; }
            .openvibe-navbar-dropdown .ud-hbtn:hover, .openvibe-navbar-dropdown .ud-hbtn:focus-visible { background: var(--bg-hover, rgba(255,255,255,.08)); color: var(--text-primary, #e6edf7); }
            .openvibe-navbar-dropdown .ud-hbtn .icon { font-size: 15px; }
            .openvibe-navbar-dropdown-header .info { line-height: 1.3; }
            .openvibe-navbar-dropdown-header .info .name { font-size: 14px; font-weight: 600; }
            .openvibe-navbar-dropdown-header .info .email { font-size: 12px; color: var(--text-muted, #707080); }
            .openvibe-navbar-dropdown-header .info .anon-tag { font-size: 12px; color: var(--accent-light, #60a5fa); }

            /* Other accounts: a row of small pills under the name (one tap switches); Anonymous is one of them. */
            .openvibe-navbar-dropdown-accounts {
                display: flex; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--border, #333340);
                overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
            }
            .openvibe-navbar-dropdown-accounts .account-item {
                display: inline-flex; align-items: center; gap: 6px; flex: none; max-width: 150px; height: 32px; padding: 0 10px 0 4px;
                border-radius: 999px; border: 1px solid var(--border, rgba(255,255,255,.12)); cursor: pointer; font-size: 12.5px; font-weight: 600;
                color: var(--text-primary, #e0e0e0); text-decoration: none; transition: background .12s;
            }
            .openvibe-navbar-dropdown-accounts .account-item > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
            .openvibe-navbar-dropdown-accounts .account-item.ud-anon { padding-left: 9px; max-width: none; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown-accounts .account-item:hover, .openvibe-navbar-dropdown-accounts .account-item:focus-visible { background: var(--bg-hover, #2f2f3d); }
            .openvibe-navbar-dropdown-accounts .account-item img { width: 24px; height: 24px; border-radius: 50%; }
            .openvibe-navbar-dropdown-accounts .account-item.active { color: var(--accent-light, #60a5fa); font-weight: 600; }

            .openvibe-navbar-dropdown-menu { padding: 6px 8px; }
            .openvibe-navbar-dropdown-menu a, .openvibe-navbar-dropdown-menu button {
                display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box;
                padding: 7px 8px; border-radius: 8px; font-size: 13px; font-weight: 500;
                background: none; border: none; color: var(--text-primary, #e0e0e0);
                cursor: pointer; text-align: left; text-decoration: none;
                transition: background .12s;
            }
            .openvibe-navbar-dropdown-menu a:hover, .openvibe-navbar-dropdown-menu button:hover { background: var(--bg-hover, #2f2f3d); }
            .openvibe-navbar-dropdown-menu .danger { color: var(--live-red-text, var(--live-red, #e74c3c)); }
            /* Light / Dark / Auto (theme-loader.js scheme): three equal segments, the one in use filled. */
            /* Your places: a grid of icons over short names, four across (the menu was 13 rows and a display block). */
            .openvibe-navbar-dropdown-menu .ud-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; padding: 2px 0 4px; }
            .openvibe-navbar-dropdown-menu .ud-grid .ud-tile { flex-direction: column; justify-content: flex-start; gap: 6px; min-height: 66px; padding: 9px 2px 7px; text-align: center; border-radius: 12px; font-size: 12px; font-weight: 600; line-height: 1.2; }
            .openvibe-navbar-dropdown-menu .ud-grid .ud-tile[hidden] { display: none; }
            .openvibe-navbar-dropdown-menu .ud-grid .ud-tile .icon { width: 38px; height: 30px; border-radius: 10px; font-size: 16px; background: color-mix(in srgb, var(--accent, #3b82f6) 12%, transparent); color: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-navbar-dropdown-menu .ud-grid .ud-tile:hover .icon { background: color-mix(in srgb, var(--accent, #3b82f6) 22%, transparent); color: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-navbar-dropdown-menu .ud-tl { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; max-width: 100%; }
            .openvibe-navbar-dropdown-menu .ud-grid .ud-tile .ud-val { margin: 0; font-size: 12px; }
            .openvibe-navbar-dropdown-menu .ud-more { border-top: 1px solid var(--border, rgba(255,255,255,.08)); margin: 2px -8px 0; padding: 2px 8px; }
            .openvibe-navbar-dropdown-menu .ud-more summary { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 8px; cursor: pointer; list-style: none; font-size: 13px; font-weight: 600; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown-menu .ud-more summary::-webkit-details-marker { display: none; }
            .openvibe-navbar-dropdown-menu .ud-more summary:hover { background: var(--bg-hover, #2f2f3d); }
            .openvibe-navbar-dropdown-menu .ud-more[open] summary .icon { transform: rotate(180deg); }
            .openvibe-navbar-dropdown-menu .ud-more .ud-n { margin-left: auto; font-size: 12px; color: var(--text-muted, #7d8aa0); }
            /* The tiles never leave one alone on a row: five or fewer share one row, six make two of three, seven and
               eight two of four (the owner's phone, 2026-10-28: an Admin tile on a row of its own). */
            .openvibe-navbar-dropdown-menu .ud-grid:has(> .ud-tile:nth-child(3):last-child) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
            .openvibe-navbar-dropdown-menu .ud-grid:has(> .ud-tile:nth-child(5):last-child) { grid-template-columns: repeat(5, minmax(0, 1fr)); }
            .openvibe-navbar-dropdown-menu .ud-grid:has(> .ud-tile:nth-child(6):last-child) { grid-template-columns: repeat(3, minmax(0, 1fr)); }
            .openvibe-navbar-dropdown-menu .ud-grid .ud-tile { min-height: 60px; padding: 7px 2px 6px; gap: 5px; }
            .openvibe-navbar-dropdown-header .ud-me img { width: 52px; height: 52px; }
            /* The balances in the header: OpenCoins and Vibes side by side, each a coloured icon, a number and its name. */
            .openvibe-navbar-dropdown-header .ud-wallet a small { font-weight: 600; opacity: .75; font-size: 12px; }
            /* On a phone the menu is a sheet the width of the screen under the bar, not a narrow card off to the right. */
            @media (max-width: 560px) {
                .openvibe-navbar .openvibe-navbar-dropdown { left: 8px; right: 8px; width: auto; max-width: none; border-radius: 18px; }
                .openvibe-navbar-dropdown-header { padding: 14px 10px 12px 14px; }
                .openvibe-navbar-dropdown-header img { width: 48px; height: 48px; }
                .openvibe-navbar-dropdown-header .info .name { font-size: 16px; }
                .openvibe-navbar-dropdown-menu .ud-grid .ud-tile { min-height: 72px; font-size: 12px; }
                .openvibe-navbar-dropdown-accounts .account-item { max-width: 46vw; }
            }
            /* One row at the foot: Light, Dark, Auto, text size, motion, themes, and Sign out. */
            .openvibe-navbar-dropdown-menu .ud-foot { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin: 4px -8px -6px; padding: 8px; border-top: 1px solid var(--border, rgba(255,255,255,.08)); background: color-mix(in srgb, var(--text-primary, #e6edf7) 3%, transparent); }
            .openvibe-navbar-dropdown-menu .ud-foot .ud-ib { width: auto; min-width: 34px; height: 34px; padding: 0 8px; justify-content: center; gap: 3px; border-radius: 10px; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown-menu .ud-foot > .ud-ib { flex: 1 1 0; }
            .openvibe-navbar-dropdown-menu .ud-foot > .ud-disp { flex: 0 0 auto; gap: 7px; padding: 0 12px; font-size: 13px; font-weight: 650; }
            .openvibe-navbar-dropdown-menu .ud-foot .ud-ib .icon { width: 18px; color: inherit; }
            .openvibe-navbar-dropdown-menu .ud-foot .ud-ib .ud-val { margin: 0; font-size: 12px; font-weight: 700; color: inherit; }
            .openvibe-navbar-dropdown-menu .ud-foot .ud-ib .ud-val:empty { display: none; }
            .openvibe-navbar-dropdown-menu .ud-foot .ud-ib[aria-pressed="true"] { color: var(--accent-light, var(--accent, #60a5fa)); }
            .openvibe-navbar-dropdown-menu .ud-foot .ud-scheme .ud-ib[aria-pressed="true"] { background: var(--accent-strong, var(--accent, #3472d8)); color: var(--on-accent-strong, var(--on-accent, #fff)); }
            .openvibe-navbar-dropdown .ud-hbtn.ud-out { all: unset; box-sizing: border-box; cursor: pointer; display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown .ud-hbtn.ud-out:hover, .openvibe-navbar-dropdown .ud-hbtn.ud-out:focus-visible { color: var(--live-red-text, var(--live-red, #f87171)); background: color-mix(in srgb, var(--live-red, #ef4444) 14%, transparent); }
            .openvibe-navbar-dropdown-menu .ud-look, .ovnav-display .ud-look { flex-basis: 100%; }
            .openvibe-navbar-dropdown-menu .ud-scheme { display: inline-flex; gap: 2px; padding: 2px; border-radius: 11px; background: var(--bg-tertiary, rgba(255,255,255,.06)); }
            .openvibe-navbar-dropdown-menu .ud-scheme[hidden] { display: none; }
            .openvibe-navbar-dropdown-menu .ud-scheme button { width: 32px; min-width: 0; height: 30px; padding: 0; justify-content: center; border-radius: 9px; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown-menu .ud-scheme button[aria-pressed="true"] { background: var(--accent-strong, var(--accent, #3472d8)); color: var(--on-accent-strong, var(--on-accent, #fff)); }
            .openvibe-navbar-dropdown-menu .ud-scheme button:focus-visible { outline: 2px solid var(--accent, #3b82f6); outline-offset: 1px; }
            .openvibe-navbar-dropdown-menu .ud-scheme .icon { width: auto; font-size: 14px; }
            /* One box for every icon in the menu: a glyph keeps its height and is centred, whatever its width (an id card
               is wider than a bell), so the rows' icons line up and read as one set. */
            .openvibe-navbar-dropdown-menu .icon { width: 20px; height: 16px; font-size: 15px; color: var(--text-secondary, #a8b3c4); }
            .openvibe-navbar-dropdown-menu .icon .ovnav-ic { width: 1.25em !important; height: 1em; }
            .openvibe-navbar-dropdown-menu a:hover .icon, .openvibe-navbar-dropdown-menu button:hover .icon { color: var(--text-primary, #e0e0e0); }
            .openvibe-navbar-dropdown-menu .danger .icon { color: inherit; }
            .openvibe-navbar-dropdown-menu .ud-go { font-size: 16px; font-weight: 700; color: var(--text-muted, #7d8aa0); }

            .openvibe-navbar .openvibe-network-badge {
                font-size: 12px; padding: 2px 8px; border-radius: 4px;
                background: rgba(59,130,246,0.1); color: var(--accent-light, #60a5fa);
                font-weight: 500; cursor: pointer; border: 1px solid transparent;
                transition: all .15s;
            }
            .openvibe-navbar .openvibe-network-badge:hover { border-color: var(--accent-dark, #2563eb); }

            @media (max-width: 600px) {
                .openvibe-navbar-links { display: none; }
                .openvibe-navbar .openvibe-network-badge { display: none; }
            }

            /* No square tap flash: a slight press (scale composes with transforms) and one accent focus ring, at zero specificity. */
            .openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer { -webkit-tap-highlight-color: transparent; }
            :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where(a):not(:disabled):active, :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where(button):not(:disabled):active, :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where([role="button"]):not(:disabled):active { scale: .96; }
            :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where(a, button, [role="button"], [tabindex]:not([tabindex="-1"])):focus-visible {
                outline: 2px solid var(--accent-light, var(--accent, #3b82f6)); outline-offset: 2px;
            }
            html[data-ov-motion=off] :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where(a):not(:disabled):active, html[data-ov-motion=off] :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where(button):not(:disabled):active, html[data-ov-motion=off] :where(.openvibe-navbar, .openvibe-navbar-dropdown, .ovnav-drawer) :where([role="button"]):not(:disabled):active{scale: none;opacity: .82}

            /* Running-text links, OpenVibe's own (4.283.0, the owner 11-16): the theme's accent and a turned second tone; a
               resting line, a two-tone sweep and glow on hover or focus, a wash on press. LZ is zero specificity (a site's own
               look wins); LB only drops the browser underline. Components (a class), bars, menus and the footer keep theirs. */
            ${LZ} {
                --ovl-a: var(--accent-light, var(--accent, #60a5fa));
                --ovl-b: var(--accent, #3b82f6);
                color: var(--ovl-a);
                background-image: linear-gradient(90deg, var(--ovl-a), var(--ovl-b), var(--ovl-a)),
                    linear-gradient(color-mix(in srgb, var(--ovl-a) 55%, transparent) 0 0),
                    linear-gradient(color-mix(in srgb, var(--ovl-a) 16%, transparent) 0 0);
                background-size: 0% 2px, 100% 1px, 100% 0%;
                background-position: 0 100%, 0 100%, 0 100%;
                background-repeat: no-repeat;
                border-radius: 3px;
                -webkit-tap-highlight-color: transparent;
                transition: background-size .42s cubic-bezier(.22, 1, .36, 1), color .2s ease, text-shadow .3s ease;
            }
            @supports (color: oklch(from red l c h)) { ${LZ} { --ovl-b: oklch(from var(--ovl-a) l c calc(h + 60)); } }
            ${LB} { text-decoration: none; }
            @media (hover: hover) { ${LZ}:hover { background-size: 100% 2px, 100% 1px, 100% 0%; color: color-mix(in oklab, var(--ovl-a) 80%, var(--text-primary, #fff)); text-shadow: 0 0 .9em color-mix(in srgb, var(--ovl-a) 45%, transparent); } }
            ${LZ}:focus-visible { background-size: 100% 2px, 100% 1px, 100% 0%; outline: 2px solid var(--ovl-a); outline-offset: 3px; }
            ${LZ}:active { background-size: 100% 2px, 100% 1px, 100% 100%; transition-duration: .12s; }
            html[data-ov-motion=off] ${LZ} { transition: none; }
            @media (forced-colors: active) { ${LB} { text-decoration: underline; background-image: none; } }
        `;
        document.head.appendChild(s);
    }

    // ── Icons ────────────────────────────────────────────────
    // BEGIN generated by scripts/build-navbar-icons.js from nav-icons.js; do not edit by hand
    // The glyphs the navbar draws itself: [0, line, solid], OpenVibe glyphs on a 24-unit grid. The rest of the set is nav-icons.js.
    const NAV_ICONS = {
        'fa-bell': [0, '<path d="M12 3.5a1 1 0 0 1 1 1v0.5a5.5 5.5 0 0 1 4 5.5v3.5c0 1 0.5 1.5 1 2.5l1 1a1 1 0 0 1-0.5 1.5H5.5a1 1 0 0 1-0.5-1.5l1-1c0.5-0.5 1-1.5 1-2v-3.5a5.5 5.5 0 0 1 4-5v-0.5A1 1 0 0 1 12 3.5ZM10 19a2 2 0 0 0 4 0"/>', '<path d="M12 2.5a1.5 1.5 0 0 1 1.5 1.5v0.5a6 6 0 0 1 4.5 5.5v3.5c0 1 0.5 1.5 1 2l1 1a1 1 0 0 1-0.5 2H5a1 1 0 0 1-0.5-2l1-1c0.5-0.5 1-1.5 1-2v-3.5a6 6 0 0 1 4.5-5.5v-0.5A1.5 1.5 0 0 1 12 2.5ZM9.5 19h5a2.5 2.5 0 0 1-5 0Z"/>'],
        'fa-book': [0, '<path d="M5 5.5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2Z"/><path d="M5 18.5V5.5"/>', '<path d="M4.5 5A2.5 2.5 0 0 1 7 2.5h12v14.5H7a2.5 2.5 0 0 0-2.5 2.5Z"/><path class="ln" d="M7 20h11"/>'],
        'fa-clock-rotate-left': [0, '<path d="M4 12a8.5 8.5 0 1 0 2.5-6L4 8.5M4 4v4h4"/><path d="M12 8v4.5l3 2"/>', '<path d="M6 6A9 9 0 1 1 3 12h3a6 6 0 1 0 2-4.5ZM2.5 2.5v7h7ZM11 8h2v3.5l2.5 1.5l-1 2l-4-2.5Z"/>'],
        'fa-coins': [0, '<circle cx="12" cy="12" r="8.5"/><path d="M14.5 9c-0.5-1-1.5-1-2.5-1-1.5 0-2.5 1-2.5 2s1 1.5 2.5 2 2.5 1 2.5 2-1 2-2.5 2c-1 0-2-0.5-2.5-1M12 6.5v11"/>', '<path fill-rule="evenodd" d="M13 2.5a9.5 9.5 0 1 0 0 18.5a9.5 9.5 0 0 0 0-18.5ZM12 6h2v1c1 0 2 1 2.5 1.5l-1.5 1c-0.5-0.5-1-1-2-1c-1 0-1.5 0.5-1.5 1s0.5 1 2 1c2 0.5 3.5 1 3.5 3c0 1.5-1 2.5-3 3V18h-2v-1.5c-1 0-2.5-1-3-2l1.5-1c0.5 0.5 1 1 2 1c1 0 1.5-0.5 1.5-1s-0.5-1-2-1c-1.5-0.5-3.5-1-3.5-3c0-1.5 1-2.5 2.5-2.5Z"/>'],
        'fa-comments': [0, '<path d="M4 4.5h17v11.5H8l-4 4Z"/>', '<path d="M2.5 4.5A2 2 0 0 1 4.5 3h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L2.5 22Z"/>'],
        'fa-house': [0, '<path d="M3.5 10.5L12 3.5l8.5 7.5v8.5a1 1 0 0 1-1 1h-4v-6.5h-6.5v6.5H4.5a1 1 0 0 1-1-1Z"/>', '<path d="M2.5 10.5L12 2.5l9.5 8v9.5a1 1 0 0 1-1 1h-5.5v-7h-5.5v7H4a1 1 0 0 1-1-1Z"/>'],
        'fa-id-card': [0, '<rect x="3.7" y="5.5" width="16.7" height="13" rx="1.9"/><circle cx="9.2" cy="11" r="1.9"/><path d="M6.5 15.5c0.5-1.5 1.5-2 3-2s2.5 1 3 2M15 10h3M15 13.5h3"/>', '<path fill-rule="evenodd" d="M5 4.5h14.5a2.5 2.5 0 0 1 2.5 2.5v10.5a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 17V7A2.5 2.5 0 0 1 5 4.5Zm4 4a2 2 0 1 0 0 4.5a2 2 0 0 0 0-4.5Zm-3 7.5h6.5c-0.5-1.5-2-2.5-3-2.5s-2.5 1-3 2.5Zm9-7v1.5h4V9.5Zm0 3.5v1.5h4v-1.5Z"/>'],
        'fa-list-check': [0, '<path d="M9.5 5.5h11M9.5 12h11M9.5 18h11"/><path d="M3.5 5.5l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>', '<path fill-rule="evenodd" d="M3 4h5v5H3Zm1 2.5l1-1l1 1l1.5-1.5l1 1l-2.5 2.5ZM3 9.5h5v5H3Zm1 2.5l1-1l1 1l1.5-1.5l1 1l-2.5 2.5ZM3 15h5v5H3Zm1 2.5l1-1l1 1l1.5-1.5l1 1l-2.5 2.5Z"/><path class="ln" d="M10.5 6.5H20.5M10.5 12H20.5M10.5 17.5H20.5"/>'],
        'fa-palette': [0, '<path d="M12 4a8.5 8.5 0 1 0 0 17c1 0 1.5-1 1.5-1.5c0-1-1-1.5-1-2.5s1-1.5 2-1.5H17a3.5 3.5 0 0 0 3.5-3.5C20.5 7 17 4 12 4Z"/><circle cx="8" cy="11.4" r="1.1"/><circle cx="10.3" cy="7.9" r="1.1"/><circle cx="14.5" cy="7.9" r="1.1"/>', '<path fill-rule="evenodd" d="M12 2.5a9.5 9.5 0 1 0 0 19c1.5 0 2-1 2-2c0-1-1-1.5-1-2.5s1-1.5 2-1.5H17.5a4.5 4.5 0 0 0 4.5-4.5C21.5 6.5 17.5 2.5 12 2.5ZM8 9.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm2.5-3.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Zm4.5 0a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3Z"/>'],
        'fa-people-group': [0, '<circle cx="9.2" cy="7.9" r="3"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5M15.5 5a3 3 0 0 1 0 6M17.5 14.5c2 0.5 3 2.5 3 5"/>', '<circle cx="9.1" cy="7.1" r="3.5"/><path d="M2.5 19.5c0-3.5 3-6.5 6.5-6.5s6.5 2.5 6.5 6.5Z"/><circle cx="16.5" cy="6.6" r="2.8"/><path d="M16.5 12.5c3 0.5 4.5 2.5 4.5 6V19.5h-4.5c0-3-1-5-2.5-6.5Z"/>'],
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
        'fa-comment-dots': [0, '<path d="M4 4.5h17v11.5H8l-4 4Z"/>', '<path d="M2.5 4.5A2 2 0 0 1 4.5 3h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L2.5 22Z"/>'],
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
        'chat': [0, '<path d="M4 4.5h17v11.5H8l-4 4Z"/>', '<path d="M2.5 4.5A2 2 0 0 1 4.5 3h15a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L2.5 22Z"/>'],
        'clipboard': [0, '<rect x="5.7" y="5" width="12.6" height="15.5" rx="1.9"/><path d="M9 5V3.5h6V5M9 11h6M9 14.5h4"/>', '<path fill-rule="evenodd" d="M7.5 4h9a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H7.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2ZM9 10v1.5h6v-1.5Zm0 4v1.5h4v-1.5Z"/><rect x="8.7" y="2.5" width="6.6" height="3.7" rx="1.2"/>'],
        'zap': [0, '<path d="M13.5 3.5L6 13h5.5l-1 7.5l7.5-9.5h-5.5Z"/>', '<path d="M14 2.5L5 13.5h6l-1 8l8.5-11h-6Z"/>'],
        'plus': [0, '<path d="M12 3.5v17M3.5 12h17"/>', ''],
    };
    // Every other glyph in nav-icons.js, by width (0: a 24-unit OpenVibe glyph), so its slot has its size before the path arrives.
    const NAV_ICONS_LAZY = {
        0: 'fa-camera fa-gamepad fa-gauge-high fa-hand-fist fa-link fa-network-wired fa-paste fa-people-arrows fa-scissors fa-screwdriver-wrench fa-shirt fa-text-height fa-user fa-video fa-arrow-up-right-from-square fa-chevron-right fa-bars fa-xmark fa-magnifying-glass fa-file-pdf fa-arrow-down fa-arrow-right fa-envelope fa-triangle-exclamation fa-check fa-tower-cell fa-diagram-project fa-toolbox fa-money-bill-wave fa-crown fa-server fa-ticket fa-chart-line fa-pen-nib fa-key fa-plug fa-satellite-dish fa-circle-nodes fa-download fa-upload fa-image fa-music fa-file-lines fa-font fa-lock fa-wave-square fa-map fa-user-shield fa-gauge fa-pen fa-puzzle-piece fa-shield fa-display fa-microphone fa-infinity fa-list fa-flag-checkered fa-tv fa-compass',
    };
    const NAV_ICONS_REV = '15a1def3a425';   // sha256(nav-icons.js), first 12 hex: its ?v= (cacheable forever)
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
            const body = JSON.stringify({ v: 1, icons: _adoptedSet, glyphs: _barGlyphs });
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
            if (o.glyphs && typeof o.glyphs === 'object') for (const k in o.glyphs) { const g = o.glyphs[k]; if (Array.isArray(g) && typeof g[0] === 'string') _barGlyphs[k] = g; }
        } catch { /* a bad or unavailable cache is ignored and the scripts load as before */ }
    }
    loadIconCache();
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
    const SIBLING_REV = { 'ov-upload.js': 'ccb1823c8ea1', 'ov-related.js': '7dc45e6ae6f0', 'ov-mark.js': '74977d13c9cb', 'ov-glyphs.js': '112b0831772d', 'ov-brand.woff2': '3b4e6a8a5878', 'ov-look.js': 'df174239fe2b', 'ov-fx.js': '947820d69097', 'ov-labels.js': 'f710408dc0c9', 'ov-emotes.js': '46a03742b1e3', 'ov-views.js': '77a9a2fbeb18', 'kit-web.js': 'f5b489a40257', 'ov-forms.js': '2ab7980daf1d', 'ov-forms.css': 'a97d7f64dd94', 'ov-share.js': '61ffa4061faf', 'ov-share.css': 'd609a71f611a', 'search.js': 'cb3199a7dbb6', 'dock.js': '1e8aa1a6f7ca', 'presence.js': '5f195d41f8c5', 'panels.js': '7ef633ac20b2', 'surfaces.js': '4f4eb50cd9dd', 'notification-ui.js': 'ff957ce71eab', 'history.js': 'f9fb9e096c65', 'bottom.js': '34c927fb7ad5', 'appbar.js': '9f724d895fb8', 'release-watch.js': '25f02a3f0684', 'ov-icons.js': 'c8712c1f5025', 'sso-client.js': 'f574ac3331a5', 'overlay.js': '2bc56b3cf726', 'ov-home.js': 'e947fa27e9f4', 'nav-slots.js': 'b80356ddd969', 'ov-wallet.js': '0242aa118d35', 'ov-wallet.css': 'aac1873dde30', 'purse.js': '40dac12153ca', 'ov-harness.js': '34442244d7f4', 'ov-trending.js': '20d12ae6f9e6', 'ov-compat.js': 'cf1d654db278', 'ov-agent.js': '6665ab05e8c4', 'ov-drop.js': 'f0f0dbe6cce9', 'ov-tip.js': '4c7d01bf2efa', 'ov-arrange.js': '343807aa1a5a', 'soft.js': '7b962d7bfd6c', 'ov-run.js': 'e68be2a73966', 'ov-composer.js': '43ebeee5cad8', 'ov-timeline.js': '3e486f425018', 'items.js': 'e4f0d3b7d257', 'items.css': '9924f167fa20', 'ov-gate.js': 'cd91a3349176', 'ov-session.js': '53a6d969e54b', 'ov-guest-ask.js': '6c7a4927d8c3', 'ov-face.js': 'e6ae3168452e', 'ov-embeds.js': '385383e164f0' };
    // A crawler that renders the page reads it whole without the bar's extras: of Googlebot's 29,772 visits in ten days 25 % read a page and
    // 52 % went to these scripts and their live data (2026-12-06, real Googlebot by its published addresses). The page's own content never
    // comes from here. CUBOT is a phone, not a bot.
    const CRAWLER = (() => { try { const ua = String(navigator.userAgent || ''); return /bot\b|crawler|spider|slurp|google-inspectiontool|googleother|facebookexternalhit|meta-external|duckduckgo-favicons|bingpreview|yandex(?:images|mobile)/i.test(ua) && !/cubot/i.test(ua); } catch { return false; } })();
    if (CRAWLER) root.__ovCrawler = true;
    const siblingV = (name) => (CRAWLER && /\.js$/.test(name) ? 'data:text/javascript,' : `${sibling(name)}${SIBLING_REV[name] ? `?v=${SIBLING_REV[name]}` : ''}`);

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
            const m = /\/avatar\/([A-Za-z0-9_.-]{1,64})/.exec(src);
            if (!m && !(img.closest && img.closest('[class*="avatar"], [class*="-av"]'))) return;
            const tries = Number(img.dataset.ovAvTry || 0);
            if (tries === 0 && /^https:/.test(src) && !/^data:/.test(src)) { img.dataset.ovAvTry = '1'; img.src = src + (src.includes('?') ? '&' : '?') + 'r=' + Date.now().toString(36); return; }
            if (tries >= 2) return;
            img.dataset.ovAvTry = '2';
            const who = (m && m[1]) || img.getAttribute('alt') || img.closest('a')?.textContent || '?';
            const ch = String(who).replace(/^@/, '').trim().charAt(0).toUpperCase() || '?';
            let h = 0; for (const c of String(who)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="hsl(${h % 360} 42% 42%)"/><text x="20" y="26" font-family="system-ui,sans-serif" font-size="18" font-weight="700" fill="#fff" text-anchor="middle">${ch.replace(/[<&>"]/g, '')}</text></svg>`;
            img.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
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
    //   kit-web.js     the kit's strips, menus and sheets     KIT_MARKUP          (4.382.0, UI notes #266 #267)
    const ON_MARKUP = [
        { id: 'ov-labels-loader', file: 'ov-labels.js', sel: '[data-ov-labels]', has: () => root.OVLabels },
        { id: 'ov-gate-loader', file: 'ov-gate.js', sel: '[data-ov-gate]', has: () => root.OVGate },
        { id: 'ov-emotes-loader', file: 'ov-emotes.js', sel: '[data-ov-emotes]', has: () => root.OVEmotes },
        { id: 'ov-views-loader', file: 'ov-views.js', sel: '[data-ov-view]', has: () => root.OpenVibeViews },
        { id: 'ov-kitweb-loader', file: 'kit-web.js', sel: KIT_MARKUP, has: () => root.OpenVibeKitWeb || document.querySelector('script[src*="kit-web.js"]') },
        // 4.419.0 (12-12, plan 10r c): an item's relatives on the other sites, where a page marks the place.
        { id: 'ov-related-loader', file: 'ov-related.js', sel: '[data-ov-related]', has: () => root.OVRelated },
        // 4.419.0 (12-12, plan 10b): a plain upload form marked data-ov-upload gets the meter, retries and kept file
        // (OVUpload.enhance, 4.417.0) with no script tag of the site's own; a site that loads ov-upload.js itself keeps it.
        { id: 'ov-upload-loader', file: 'ov-upload.js', sel: 'form[data-ov-upload]', has: () => root.OVUpload || document.querySelector('script[src*="ov-upload.js"]') },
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
        markupWatch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ov-labels', 'data-ov-gate', 'data-ov-emotes', 'data-ov-view'] });
    }
    // ov-forms.js and ov-forms.css (4.109.0, the owner 2026-11-03: "a custom system for those select inputs … shared
    // across the network and all websites rather than using default stuff"): OpenVibe's own select and form controls,
    // loaded once the page settles, for a page with a select or a checkbox, radio, slider or file input — now, or the
    // first time one appears. <html data-ov-forms="off"> keeps the browser's own; data-ov-native keeps one control's.
    const FORM_CONTROLS = 'select,input[type="checkbox"],input[type="radio"],input[type="range"],input[type="file"]';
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
        if (document.documentElement.getAttribute('data-ov-forms') === 'off' || document.querySelector('link[href*="ov-forms.css"]')) return;
        if (!document.querySelector(FORM_CONTROLS + ',input,textarea,button')) return;
        try { const ln = document.createElement('link'); ln.rel = 'stylesheet'; ln.href = siblingV('ov-forms.css'); document.head.appendChild(ln); } catch { /* */ }
    }
    function loadForms(drawn = false) {
        if (root.OVForms || document.getElementById('ov-forms-loader')) return true;
        if (document.documentElement.getAttribute('data-ov-forms') === 'off') return true;
        formsCss();
        if (!drawn && !formsWanted()) return false;
        try {
            if (!document.querySelector('link[href*="ov-forms.css"]')) {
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
                    const sc = document.createElement('script');
                    sc.id = 'ov-items-loader'; sc.src = siblingV('items.js'); sc.async = true;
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
            if (!node.querySelector('[data-ov-subject], [data-ov-user]')) return 0;
            const Items = root.OpenVibeItems;
            if (Items && typeof Items.decorate === 'function') { items(() => { }); return Items.decorate(node); }
            items(() => { try { if (root.OpenVibeItems) root.OpenVibeItems.decorate(node); } catch { /* names stay plain */ } });
            return 0;
        } catch { return 0; }
    }
    // §Z.3: the names the page itself drew (a server-rendered comment, a footer's signed-in row) wear their effect too.
    // 4.457.0 (the owner, 12-16: "users are still missing their hats/equips/name effects … applies to user's names everywhere
    // across all sites using a shared versatile reusable system"): every name a page draws later (a chat line, a feed page,
    // a comment, a list a script fills) wears its items too, on every site, with no call from the page. What is added under
    // the body is looked at once a frame; a name is read once (items.js marks it), so a busy chat costs a selector a frame.
    const NAME_SEL = '[data-ov-subject], [data-ov-user]';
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
        const sweep = () => { try { names(document); watchNames(); } catch { /* names stay plain */ } };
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
            if (!document.querySelector('link[href*="ov-share.css"]')) {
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
    const RING_CSS = ':where(html:not([data-ov-forms="off"])) [data-ov-field="inner"]{border-color:transparent!important}'
        + ':where(html:not([data-ov-forms="off"])) :is([data-ov-field="inner"],[data-ov-field="bare"]):focus-visible{outline:none!important;box-shadow:none!important}'
        + ':where(html:not([data-ov-forms="off"])) [data-ov-fieldbox]:focus-within{border-color:var(--accent,#3b82f6)}'
        + ':where(html:not([data-ov-forms="off"])) [data-ov-field="own"]:focus-visible{outline-offset:0!important}';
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
            if (plans.length >= 300 || seen.has(el) || el.hasAttribute('data-ov-field')) return;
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
        if (!document.getElementById('ov-one-ring')) {
            try { const st = document.createElement('style'); st.id = 'ov-one-ring'; st.textContent = RING_CSS; document.head.appendChild(st); } catch { /* */ }
        }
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
        for (let i = 0; i < all.length; i++) if (needsScrollFocus(all[i])) found.push(all[i]);
        markScrollFocus(found);
        return found.length;
    }
    /**
     * The same pass in slices, while the browser is idle (4.322.0): on a page of thousands of boxes the whole pass was
     * one long task on a phone (Network's home, 266 ms at 4x CPU). It reads while the idle time lasts, hands the page
     * back between slices, and marks what it found at the end.
     */
    function focusScrollersIdle(idle) {
        if (!document.body || !document.body.getElementsByTagName) return;
        const all = Array.prototype.slice.call(document.body.getElementsByTagName('*'));
        const found = [];
        let i = 0;
        const step = (deadline) => {
            const until = Date.now() + 8;
            const more = () => (deadline && typeof deadline.timeRemaining === 'function' ? deadline.timeRemaining() > 1 : Date.now() < until);
            try {
                for (; i < all.length && more(); i++) if (all[i].isConnected && needsScrollFocus(all[i])) found.push(all[i]);
            } catch { i = all.length; }
            if (i < all.length) { idle(step, 1000); return; }
            markScrollFocus(found.filter((el) => el.isConnected && !el.hasAttribute('tabindex')));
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
    }
    function sibling(name) {
        const m = /^(https?:\/\/[^?#]*\/)navbar\.js(?:[?#]|$)/.exec(_selfSrc);
        return `${m ? m[1] : 'https://openvibe.network/shared/'}${name}`;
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
            if (root.OpenVibeScroll || document.getElementById('ov-scroll-loader')) return;
            const go = () => {
                if (root.OpenVibeScroll || document.getElementById('ov-scroll-loader')) return;
                const sc = document.createElement('script'); sc.id = 'ov-scroll-loader'; sc.src = siblingV('ov-scroll.js'); sc.async = true;
                document.head.appendChild(sc);
            };
            if (document.querySelector('[data-ov-scroll]')) return go();
            // Not yet: an SPA draws its routes later. Watch for the first one, then stop watching.
            if (typeof MutationObserver !== 'function') return;
            const mo = new MutationObserver(() => { if (document.querySelector('[data-ov-scroll]')) { mo.disconnect(); go(); } });
            mo.observe(document.documentElement, { childList: true, subtree: true });
        } catch { /* the native scrollbars stay */ }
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
        let raf = 0; let base = 0; let lastKb = ''; let turned = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.type : '';
        const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/i.test(a.type || ''))); };
        const paint = () => {
            raf = 0;
            const o = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.type : '';
            if (o !== turned) { turned = o; base = 0; }
            const t = typing();
            if (!t) base = Math.max(base, vv.height);
            const kb = Math.max(0, Math.round(Math.max(base, window.innerHeight) - vv.height - vv.offsetTop));
            const on = t && kb > 120;
            if (html.classList.contains('ov-kb-open') !== on) html.classList.toggle('ov-kb-open', on);
            // Written only when it changes (4.322.0): a write on <html> invalidates the whole page's style.
            const v = `${on ? kb : 0}px`;
            if (v !== lastKb) { lastKb = v; html.style.setProperty('--ov-kb', v); }
        };
        const later = () => { if (!raf) raf = requestAnimationFrame(paint); };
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

    // The OpenVibe menu's button, 4.240.0 (the owner, 11-13: "regenerate based on what the menu actually looks like and
    // what the menu has to offer"): the menu itself, small. On top, the ask bar you lead: your face at its left, Vibe's
    // spark at its right. Under it, the place tabs, the one you are on lit. Now and then the light walks across the tabs
    // (the menu's places); under the pointer the tabs lift in turn, the spark turns and the whole mark glows. Open, the
    // bar is one stroke of the close mark and the tabs line up as the other, so the button that opens the menu is, in
    // the same place, the one that closes it (rule opens-it-closes-it). One drawing for the bar, the menu's sheet and
    // the Dock's (root.OpenVibeOrb); its styles are above (.ovmb). Class names kept from M57 (.ovmb-bar, .ovmb-dot for
    // the face, .ovmb-app .ovmb-a0..2 for the tabs) so every caller and test still finds its parts.
    // 4.248.0 (the owner, 11-14): the bar is the little input again, its dot on the left and a typed line in it (the
    // spark that sat beside the dot read as two dots, and its pink is gone: every colour is the theme's); three tabs
    // under it, the first lit.
    // 4.249.0 (the owner, 11-14: "too round compared to how it is in the actual menu"): the bar's corner is the menu field's
    // ratio (16 px on a 52 px field, about .31), the same as the three tiles under it.
    const ORB_PARTS = '<rect class="ovmb-bar" x="3.2" y="4.3" width="17.6" height="7.2" rx="2.2"/>'
        + '<circle class="ovmb-dot" cx="6.9" cy="7.9" r="1.5"/><path class="ovmb-words" d="M10 7.9h7.2"/>'
        + '<path class="ovmb-spark" d="M17.2 7.9h0"/>'
        + '<rect class="ovmb-app ovmb-a0" x="3" y="14.7" width="5.2" height="5" rx="1.6"/><rect class="ovmb-app ovmb-a1" x="9.4" y="14.7" width="5.2" height="5" rx="1.6"/><rect class="ovmb-app ovmb-a2" x="15.8" y="14.7" width="5.2" height="5" rx="1.6"/>'
        + '<rect class="ovmb-lit" x="3" y="14.7" width="5.2" height="5" rx="1.6"/>';
    function orbSVG(size = 22, open = false) {
        return `<svg class="ovmb${open ? ' is-x' : ''}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${ORB_PARTS}</svg>`;
    }
    root.OpenVibeOrb = { svg: orbSVG };
    function orbHTML() {
        return `<button type="button" class="ovnav-search ovnav-orb" id="openvibe-search-btn" aria-label="OpenVibe menu: search, every site and tool (/)" data-ov-tip="Menu" data-ov-tip-sub="Search, this site, every OpenVibe site" aria-haspopup="dialog" aria-expanded="false">${orbSVG()}</button>`;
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
            inflight = fetch('https://openvibe.network/api/frame?host=' + encodeURIComponent(host()), { credentials: 'omit' })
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
            const send = () => { if (sent) return; sent = true; try { if (navigator.sendBeacon) navigator.sendBeacon(_config.user && !_config.user.is_anon ? `${hit}?in=1` : hit); } catch { /* */ } };
            // A page that knows its person, and a browser with no token at all (a guest), count now; only a browser
            // that may be signed in waits for the shared sign-in state, never longer than 2.5 s.
            if (_config.user || _config.auth === 'external' || !resolveToken()) return send();
            document.addEventListener('openvibe-navbar-auth', send, { once: true });
            setTimeout(send, 2500);
        } catch { /* */ }
    }

    /** Status chips beside the bell (balances, counters): [{ id, icon, value, valueId, title, tone, onClick, hidden }]. */
    function chipsHTML(chips, cls) {
        return (Array.isArray(chips) ? chips : []).filter(Boolean).map(c => `<button type="button" class="${cls || 'ovnav-chip'}" data-chip-id="${escapeAttr(c.id)}"${c.tone ? ` data-tone="${escapeAttr(c.tone)}"` : ''}${c.title ? ` title="${escapeAttr(c.title)}"` : ''}${c.hidden ? ' hidden' : ''}>${c.icon ? navIcon(c.icon) : ''}<span class="ovnav-chip-v"${c.valueId ? ` id="${escapeAttr((cls ? 'menu-' : '') + c.valueId)}"` : ''}>${escapeAttr(c.value == null ? '' : c.value)}</span></button>`).join('');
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
        fetch(`${String(_config.dockChatBase || 'https://openvibe.chat').replace(/\/+$/, '')}/api/dm/unread`, { headers: { Authorization: `Bearer ${_config.token}` }, credentials: 'omit' })
            .then((r) => (r.ok ? r.json() : null)).then((b) => { if (b && _config.messages.__default) OpenVibeNavbar.setMessages(Number(b.unread) || 0); }).catch(() => {});
    }

    function chipsAllHTML(chips) {
        const list = (Array.isArray(chips) ? chips : []).filter((c) => c && !c.hidden);
        if (list.length < 2 && !(list[0] && ['coins', 'vibes', 'balance'].includes(list[0].id))) return '';
        return `<button type="button" class="ovnav-chip ovnav-chip--all" id="openvibe-chips-all" aria-haspopup="true" aria-expanded="false" aria-label="Your balances: ${escapeAttr(list.map((c) => `${chipLabel(c)} ${c.value == null ? '' : c.value}`).join(', '))}">${list.map((c, i) => `<span class="ovnav-chip-mini${i ? '' : ' is-on'}" data-chip-mini="${escapeAttr(c.id)}" data-v="${escapeAttr(c.value == null ? '' : c.value)}"${c.tone ? ` data-tone="${escapeAttr(c.tone)}"` : ''}>${c.icon ? navIcon(c.icon) : ''}<span class="ovnav-chip-mv">${escapeAttr(shortValue(c.value))}</span></span>`).join('')}</button>`;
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
        ['pointerenter', 'pointerdown', 'focusin'].forEach((t) => nav.addEventListener(t, (e) => { if (e.target && e.target.closest && e.target.closest('#openvibe-burger, #openvibe-search-btn')) warmMenu(); }, { passive: true, capture: t === 'pointerenter' }));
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
                if (_config.search !== false && _config.drawer !== 'legacy') { if (menuOpen() && root.OpenVibeSearch) root.OpenVibeSearch.close(); else if (_menuStatus && _menuStatus.tone === 'waiting') { root.__ovNeedsYou = Date.now(); openMenuOn('agent'); } else openSearch('', 'here', burger); return; }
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
        const both = await fetch(`${_config.apiBase}/api/coins/me?with=vibes`, { headers: auth, credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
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
    const dockOpts = () => ({ token: () => _config.token, renew: () => renewToken(), apiBase: dockBase(), chatBase: _config.dockChatBase, agentBase: _config.dockAgentBase, me: _config.user && _config.user.username, meSubject: subjectOf(_config.user), sibling,
        status: (s) => { _menuStatus = s || null; }, openMenu: (id) => openMenuOn(id), closeMenu: () => { if (root.OpenVibeSearch && menuOpen()) root.OpenVibeSearch.close(); } });
    let _menuStatus = null;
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
    function openMenuOn(id) {
        if (menuOpen() && root.OpenVibeSearch && root.OpenVibeSearch.door && root.OpenVibeSearch.door(id)) return;
        const orbs = _navEl && _navEl.querySelectorAll ? [..._navEl.querySelectorAll('#openvibe-burger.ovnav-orb, #openvibe-search-btn')] : [];
        openSearch('', 'here', orbs.find((x) => x.getBoundingClientRect && x.getBoundingClientRect().width > 0) || null, null, id);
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
    // Load portable cards on arrival or on request.
    function loadOverlay(then) {
        if (root.OVOverlay) { if (then) then(root.OVOverlay); return; }
        let sc = document.getElementById('ov-overlay-loader');
        if (!sc) { sc = document.createElement('script'); sc.id = 'ov-overlay-loader'; sc.src = siblingV('overlay.js'); sc.async = true; document.head.appendChild(sc); }
        if (then) sc.addEventListener('load', () => { if (root.OVOverlay) then(root.OVOverlay); }, { once: true });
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
    function prefetchHere(a, u) {
        try {
            if (_prefetched.size >= 24 || a.target === '_blank' || a.hasAttribute('download') || a.hasAttribute('data-no-prefetch') || /\bnofollow\b/.test(a.rel || '')) return;
            if (/^\/(auth|api|internal|logout|login|signout|sign-out)\b/i.test(u.pathname) || /logout|sign-?out/i.test(u.pathname)) return;
            const key = u.pathname + u.search;
            if (key === root.location.pathname + root.location.search || _prefetched.has(key)) return;
            const c = root.navigator && root.navigator.connection; if (c && (c.saveData || /2g/.test(String(c.effectiveType || '')))) return;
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
        if (!_config.token || _config.dock === false) { const u = resolveLoginHref(currentHost(), location.href); if (u) location.href = u; return; }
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
        const path = (typeof location !== 'undefined' && location.pathname) || '/';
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
        if (onNetworkDomain()) return window.location.href;
        try { return new URL(resolveLoginHref(currentHost(), window.location.href), window.location.href).toString(); }
        catch { return window.location.href; }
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
        return (typeof location !== 'undefined' && location.hostname) || '';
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

    function clearAuthState() {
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

    function persistToken(token) {
        try { localStorage.setItem(TOKEN_KEY, token); } catch { /* storage unavailable */ }
        setAuthCookie(token);
    }

    /** GET {apiBase}/api/auth/me with the Bearer token. */
    async function fetchMe(token) {
        try {
            const res = await fetch(`${_config.apiBase}/api/auth/me`, {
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
        const full = returnUrl || (typeof location !== 'undefined' ? location.href : '/');
        let path = '/';
        try { const u = new URL(full, typeof location !== 'undefined' ? location.href : 'https://openvibe.network/'); path = u.pathname + u.search; } catch { /* */ }
        return String(template).replace('{url}', encodeURIComponent(full)).replace('{path}', encodeURIComponent(path));
    }

    /** Same-origin session refresh — mounted by the tools gateway (POST /auth/refresh). */
    async function gatewayRefresh() {
        try {
            const res = await fetch('/auth/refresh', { method: 'POST', credentials: 'same-origin' });
            if (!res.ok) return null;
            const data = await res.json();
            return data && data.token ? data : null;
        } catch { return null; }
    }

    /** Network-side refresh — accepts tokens expired up to 7 days ago (grace). */
    async function networkRefresh(token) {
        try {
            const res = await fetch(`${_config.apiBase}/api/auth/refresh`, {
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
                const res = await fetch(_config.sessionUrl, { credentials: 'include' });
                if (res.ok) {
                    const data = await res.json();
                    const user = (data && (data.user || data)) || null;
                    if (user && (user.username || user.id)) {
                        let token = data && data.token || null;
                        // Sites with HTTP-only access cookies expose a verified access token through a
                        // same-origin, no-store endpoint for the Dock and the notification bell.
                        if (!token && _config.tokenUrl) {
                            try {
                                const tokenRes = await fetch(_config.tokenUrl, { credentials: 'same-origin', cache: 'no-store' });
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

    function silentLoginNow() {
        const url = String(_config.silentLogin).replace('{url}', encodeURIComponent(location.href));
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
        if (!_config.silentLogin || typeof location === 'undefined') return false;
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
        const rec = Object.assign({ url: location.href, title: document.title, service: resolveBrand().tld }, h);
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
                    const response = await fetch(`https://openvibe.quest/api/v1/quests/today/steps/${encodeURIComponent(id)}`, {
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

    // The account's picture now (the Network's /avatar/<username>): a record can predate its picture (CHANGELOG 4.12.0).
    function currentAvatarUrl(user, size) {
        if (!user || user.is_anon || user.id === 'anon' || !user.username) return null;
        const network = /(^|\.)openvibe\.network$/.test(currentHost()) ? '' : 'https://openvibe.network';
        return `${network}/avatar/${encodeURIComponent(user.username)}?s=${size}`;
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
        return `<img class="${escapeAttr(className)}" src="${escapeAttr(src)}"${retry} data-fallback-src="${escapeAttr(fallback)}" alt="${alt}"${idAttr} width="${escapeAttr(size)}" height="${escapeAttr(size)}" decoding="async">`;
    }

    // A picture that does not load: the current one once (data-retry-src), then the initial.
    function attachAvatarFallbacks(rootEl) {
        rootEl?.querySelectorAll('img[data-fallback-src]').forEach((img) => {
            const onError = () => {
                const retry = img.dataset.retrySrc;
                if (retry) { delete img.dataset.retrySrc; img.src = retry; return; }
                img.removeEventListener('error', onError);
                const fallback = img.dataset.fallbackSrc;
                if (fallback && img.src !== fallback) img.src = fallback;
            };
            img.addEventListener('error', onError);
            if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) onError();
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
    async function openWallet() {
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
        fetch(`${(_config.frameBase || 'https://openvibe.network/api/frame').replace(/\/+$/, '')}/wallet/api/v1/me/wallet`,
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
        const key = `${tag}|${v.rank}|${v.id || ''}`;
        if (key === _viewerKey) return;
        _viewerKey = key;
        try { root.dispatchEvent(new CustomEvent('openvibe-viewer', { detail: v })); } catch { /* */ }
    }

    let _navSig = '';
    function render() {
        syncViewer();
        syncWalletChips();
        // A site may put state classes on the bar (Live's transparent hero mode). A re-render must not lose them.
        let carried = []; try { carried = Array.from((_navEl && _navEl.classList) || []).filter(c => c !== 'openvibe-navbar'); } catch { carried = []; }
        // 4.250.0 (plan §AB.30; the owner: "loads multiple times and then jumps around … the logo will glitch"): the old
        // bar stays until the new one is known to differ; the same bar is never drawn twice, and a new one keeps the mark.
        const oldNav = _navEl;

        const nav = document.createElement('nav');
        nav.className = 'openvibe-navbar';
        carried.forEach(c => { try { nav.classList.add(c); } catch { /* */ } });
        const svc = _config.service;

        const brand = resolveBrand();
        if (typeof nav.setAttribute === 'function') { nav.setAttribute('data-compact', _config.compact || 'auto'); nav.setAttribute('data-service', svc); }
        const links = currentLinks();

        // With the hint saying account, the bar starts in the signed-in shape (a neutral avatar, the
        // account's name only when the hint carries it). refreshAuthState replaces or clears it.
        const hinted = !_config.user && !_hintSettled && _config.auth !== 'external' ? hintUser() : null;
        if (hinted) _hintPainted = true;
        const u = _config.user || hinted;
        rememberAccount(u);
        const accounts = getAccounts();
        const isAnon = u && u.is_anon;
        const loginHref = resolveLoginHref(currentHost(), window.location.href);
        const switcher = !!root.OpenVibeAccountSwitcher;   // in place on openvibe.network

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
        nav.innerHTML = `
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
                ${links.length ? `<button type="button" class="ovnav-burger ovnav-orb" id="openvibe-burger" aria-label="Menu: this site, search and every OpenVibe site" data-ov-tip="Menu" data-ov-tip-sub="This site, search, every OpenVibe site" aria-haspopup="dialog" aria-expanded="false">${orbSVG()}</button>` : ''}
                ${u ? `<span class="ovnav-avatar-wrap">${avatarImg(u, 64, 'openvibe-navbar-avatar', 'openvibe-avatar-btn')}<b class="ovnav-avatar-count" hidden></b></span>` :
                    `<a class="openvibe-navbar-login" id="openvibe-login-btn" href="${escapeAttr(loginHref)}" aria-label="Sign in" data-ov-tip="Sign in"><svg class="ovsi" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle class="ovsi-o" cx="12" cy="12" r="11"/><g class="ovsi-p"><circle cx="12" cy="8.8" r="3.2"/><path d="M5.900 18.400c1.100-2.700 3.300-4.100 6.100-4.100s5 1.400 6.100 4.100"/></g><path class="ovsi-a" d="M5.500 12h8.500M11 8.500l3.500 3.500-3.500 3.500M15.500 6.500h2.500v11h-2.500"/></svg></a>`}
            </div>
            ${links.length ? `<div class="ovnav-drawer" id="openvibe-drawer" role="menu">${drawerOrder(links).map(l => linkHTML(l, true)).join('')}<div class="ovnav-drawer-net">${networkLinksHTML(links, true)}</div>${u ? '' : '<div class="ovnav-display" hidden></div>'}</div>` : ''}
        `;
        if (_config.glyphs !== false && /data-ov-icon|fa-solid/.test(nav.innerHTML)) loadGlyphs(true);
        if (_iconCacheDirty) storeIconCache();
        if (_config.className) String(_config.className).split(/\s+/).filter(Boolean).forEach(c => nav.classList.add(c));
        // The account panel is built after this check. A capitalization edit does not change
        // the canonical handle or account ID, but its visible label still needs to repaint.
        const accountKey = (a) => [a.id, subjectOf(a), a.username, ovAccountLabel(a), a.avatar_url, Boolean(a.is_anon), a.anon_number];
        const sig = JSON.stringify([nav.innerHTML, u && [accountKey(u), u.role], accounts.map(accountKey), _config.className || '']);
        if (oldNav && oldNav.isConnected && sig === _navSig) return oldNav;   // the same bar: nothing to redraw, nothing jumps
        _navSig = sig;
        if (oldNav) {
            // The mark ov-mark.js already drew (and whose entrance already played) moves into the new bar unchanged.
            try {
                const was = oldNav.querySelector('.openvibe-navbar-brand .ov-mark[data-ov]'), now = nav.querySelector('.openvibe-navbar-brand .ov-mark');
                if (was && now && typeof now.replaceWith === 'function' && was.getAttribute('data-variant') === now.getAttribute('data-variant') && was.getAttribute('data-size') === now.getAttribute('data-size')) now.replaceWith(was);
            } catch { /* a fresh mark then */ }
            if (typeof oldNav.remove === 'function') oldNav.remove();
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
        setTimeout(() => { mountNotifications(nav, u); mountDock(u); mountPresence(u); }, 0);

        // Dropdown
        if (u) {
            const dropdown = document.createElement('div');
            dropdown.className = 'openvibe-navbar-dropdown';
            dropdown.id = 'openvibe-user-dropdown';

            const otherAccounts = accounts.filter(a => isAnon ? !a.is_anon : String(a.id) !== String(u.id));
            // The avatar and name lead to the person's profile (an anonymous visitor's account page): people press them.
            const meHref = !isAnon && subjectOf(u) ? 'https://openvibe.network/u/' + subjectOf(u) : !isAnon && u.username ? `https://openvibe.network/@${encodeURIComponent(u.username)}` : 'https://openvibe.network/my';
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
                    document.dispatchEvent(new CustomEvent('openvibe-switch-account', { detail: { accountId: id } }));
                    dropdown.classList.remove('open');
                });
            });

            dropdown.querySelector('#openvibe-logout-btn')?.addEventListener('click', () => {
                dropdown.classList.remove('open');
                if (_config.onLogout) _config.onLogout();
                else {
                    clearAuthState();
                    _config.user = null;
                    _config.token = null;
                    try { root.OpenVibeSSO && root.OpenVibeSSO.preventSilent(); } catch { /* */ }
                    try { localStorage.setItem('ov_sso_hint', 'guest'); } catch { /* */ }
                    if (_config.logoutUrl) {
                        // The site ends its own server-side session too, then sends us back.
                        window.location.href = fillUrl(_config.logoutUrl, window.location.href);
                    } else if (onToolsDomain()) {
                        // The gateway also clears the Domain=.openvibe.tools cookie
                        // and the httpOnly refresh cookie, then sends us back here.
                        window.location.href = `https://${TOOLS_APEX}/auth/logout?next=${encodeURIComponent(window.location.href)}`;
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
        if (mount) {
            // Replace the crawlable server nav atomically; never leave duplicate landmarks.
            if (mount.replaceChildren) mount.replaceChildren(nav);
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
    // Warm the menu (4.137.0): search.js by its hashed URL is cached for good, so fetching it early costs one download per
    // release. At idle after the page settles (not on Save-Data or 2G), and at once when a finger or pointer reaches the
    // burger or the orb; the first open then has nothing to wait for.
    let _menuWarm = false;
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
        try { const c = root.navigator && root.navigator.connection; if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return; } catch { /* */ }
        const go = () => warmMenu();
        if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(go, { timeout: 8000 }); else setTimeout(go, 6000);
    }
    /** The OpenVibe menu (search.js, loaded on first use): search, every site and every tool. tab: 'you' | 'sites' | 'tools'. */
    function openSearch(q, tab, fromEl, section, door, extra) {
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
            if (!root.OpenVibeSearch) return;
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
                onClose: () => { if (_accountEl && _navEl && _accountEl.parentNode !== _navEl) _navEl.appendChild(_accountEl); const b = _navEl && _navEl.querySelector('#openvibe-search-btn'); if (b) b.setAttribute('aria-expanded', 'false'); const g = _navEl && _navEl.querySelector('#openvibe-burger'); if (g) g.setAttribute('aria-expanded', 'false'); } });
            const b = fromEl || (_navEl && _navEl.querySelector('#openvibe-search-btn')); if (b) b.setAttribute('aria-expanded', 'true');
        };
        if (root.OpenVibeSearch) return go();
        if (_searchLoading) return;
        _searchLoading = true;
        if (orb) orb.classList.add('is-busy');
        try { const sc = document.createElement('script'); sc.src = siblingV('search.js'); sc.async = true; sc.onload = go; sc.onerror = () => { _searchLoading = false; if (orb) orb.classList.remove('is-busy'); }; document.head.appendChild(sc); } catch { _searchLoading = false; }
    }
    const menuOpen = () => !!(typeof document !== 'undefined' && document.querySelector && document.querySelector('.ovs.is-open'));

    // Every site: the menu on its first tab, scrolled to the sites, out of the menu button on screen.
    function openSwitcher() {
        if (menuOpen() && root.OpenVibeSearch) { root.OpenVibeSearch.close(); return; }
        if (_menuStatus && _menuStatus.tone === 'waiting') { root.__ovNeedsYou = Date.now(); openMenuOn('agent'); return; }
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
        fetch('https://openvibe.network/api/themes/me/sites/visit', { method: 'POST', headers: { Authorization: `Bearer ${_config.token}`, 'Content-Type': 'application/json' }, credentials: 'include', keepalive: true, body: JSON.stringify({ site: _config.service }) }).catch(() => {});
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
        // A site's "More" links sit in the bar while they fit; only when they don't does "More" take them (4.463.0, the owner:
        // "if more only has 1 link why even put it under more, especially when there is this much space").
        const inline = kids.filter((k) => k.classList && k.classList.contains('ovnav-mi'));
        if (inline.length) {
            kids.filter(more).forEach((k) => k.classList.add('ovnav-out'));
            if (nav.scrollWidth <= nav.clientWidth + 1) return;
            inline.forEach((k) => k.classList.add('ovnav-out'));
            kids.filter(more).forEach((k) => k.classList.remove('ovnav-out'));
        }
        const order = kids.filter((k) => !more(k) && !inline.includes(k)).reverse().concat(kids.filter(more));
        for (let i = 0; i < order.length && nav.scrollWidth > nav.clientWidth + 1; i += 1) order[i].classList.add('ovnav-out');
    }
    let _fitWatch = null, _fitSeen = null;
    function hookFit(nav) {
        fitLinks.call(nav);
        if (typeof ResizeObserver !== 'function' || typeof MutationObserver !== 'function') return;
        if (_fitWatch) { _fitWatch.disconnect(); _fitSeen.disconnect(); }
        let t = 0;
        const soon = () => { clearTimeout(t); t = setTimeout(() => fitLinks.call(nav), 60); };
        _fitWatch = new ResizeObserver(soon); _fitWatch.observe(nav);
        _fitSeen = new MutationObserver((list) => { if (list.some((m) => !(m.target.closest && m.target.closest('.openvibe-navbar-links')))) soon(); });
        _fitSeen.observe(nav, { childList: true, subtree: true, characterData: true });
        if (document.fonts && document.fonts.ready && document.fonts.ready.then) document.fonts.ready.then(soon, () => {});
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
            b.addEventListener('click', () => { if (menuOpen() && root.OpenVibeSearch) root.OpenVibeSearch.close(); else if (_menuStatus && _menuStatus.tone === 'waiting') { root.__ovNeedsYou = Date.now(); openMenuOn('agent'); } else openSearch(); });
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
            if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) || ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K'))) { e.preventDefault(); openSearch(); }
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
    let _topHooked = false, _lastY = 0, _topRaf = 0;
    function syncTop() {
        if (!_navEl) return;
        const y = root.scrollY || (document.documentElement && document.documentElement.scrollTop) || 0;
        const fixed = root.getComputedStyle && root.getComputedStyle(_navEl).position === 'fixed';
        const h = fixed ? 0 : (_navEl.offsetHeight || 52);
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
        _navEl.classList.toggle('ovnav-top', y <= 4);
        if (hide !== null) { _navEl.classList.toggle('ovnav-hide', hide); navHidden(hide); }
        // A fixed bar (a site that positions it itself, like Live) takes no room, so an overlay page needs no pull-up.
        const de = document.documentElement;
        if (de && de.style && (typeof de.style.getPropertyValue !== 'function' || de.style.getPropertyValue('--ovnav-real-h') !== `${h}px`)) de.style.setProperty('--ovnav-real-h', `${h}px`);
    }
    // html.ov-nav-hidden mirrors the bar's ovnav-hide for page styles (kit.css's --ovk-top), so no page rule needs
    // a :has() rule on html for it (4.347.0).
    function navHidden(on) {
        const de = typeof document !== 'undefined' && document.documentElement;
        if (de && de.classList && de.classList.contains('ov-nav-hidden') !== !!on) de.classList.toggle('ov-nav-hidden', !!on);
    }
    function syncTopSoon() {
        if (_topRaf) return;
        const f = typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame.bind(root) : (cb) => setTimeout(cb, 16);
        _topRaf = f(() => { _topRaf = 0; syncTop(); });
    }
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
        });
    }

    // ── Moving between pages (4.70.0, plan L52; the owner, 2026-11-01: "make navigation feel better… the logo changing
    // while it loads… smarter loading") ──
    // The mark is the loading indicator: it works from the tap until the next page is in (OVMark.navStart/navEnd; a
    // single-page app calls OpenVibeNavbar.busy). Same-site pages are fetched ahead on hover or press (speculation rules,
    // where the browser has them), never sign-in, sign-out, the API or a download.
    let _movesHooked = false;
    function hookMoves() {
        if (_movesHooked || typeof document === 'undefined' || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
        _movesHooked = true;
        // A boosted site prefetches through boost.js already (and Chrome's prefetch beside it kept parsed pages alive).
        // A crawler gets no rules: Google read their patterns as addresses (/*.pdf, /*logout*) and listed them as missing pages (2026-12-06).
        if (!CRAWLER && _config.speculate !== false && !root.OVBoost && !document.querySelector('meta[name="ov-boost"]') && typeof HTMLScriptElement !== 'undefined' && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules') && !document.querySelector('script[type="speculationrules"]')) {
            try {
                const sr = document.createElement('script');
                sr.type = 'speculationrules';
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
            } catch { /* an old browser: links load as they always did */ }
        }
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
        overlay(desc) { return new Promise((ok) => loadOverlay((O) => ok(O.open(desc)))); },
        /** The overlay host itself, loaded (for declare / close / list): Promise<OVOverlay>. */
        overlays() { return new Promise((ok) => loadOverlay(ok)); },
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
            Object.assign(_config, opts);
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
            document.querySelectorAll(`[data-chip-id="${id}"]`).forEach(el => { const v = el.querySelector('.ovnav-chip-v'); if (v) v.textContent = value == null ? '' : String(value); if (patch && 'hidden' in patch) el.hidden = !!patch.hidden; });
            document.querySelectorAll(`[data-chip-mini="${id}"] .ovnav-chip-mv`).forEach(el => { el.textContent = shortValue(value); });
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
    }
    // §Z.3: OV.names(scope) — every person's name under the scope wears its effect, hat and badge. It is here in the
    // browser and in Node (a site that renders names server-side asks for it the same way), so a renderer's call never
    // depends on which of the two loaded the navbar.
    root.OV = root.OV || {};
    if (typeof root.OV.names !== 'function') root.OV.names = (scope) => names(scope);

})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
