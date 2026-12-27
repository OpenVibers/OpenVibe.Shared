/* openvibe-shared/ov-labels.js: content labels (plan L1, 2026-10-31), each viewer's own choice applied in the page.
 *
 * A page marks what carries labels: data-ov-labels="nudity,18+" on a card, a player or a picture. Optionally:
 *   data-ov-labels-media   on the child to cover (the thumbnail, the <video>), else the marked element itself;
 *   data-ov-labels-owner   the poster, as their subject (usr_…) or as @username for a page that knows only the name:
 *                          their own content always shows to them;
 *   data-ov-labels-opened  on the thing's own page (a watch page, a picture's page): the person opened it themselves, so
 *                          hide covers it as blur does instead of leaving the page empty.
 * The navbar loads this file the first time such an element appears (navbar.js, like ov-glyphs.js). It reads the
 * person's choices once from Network (GET /api/v1/me/label-prefs, network.label-prefs@1) with the navbar's token:
 *   show  as it is (the web default, and what a signed-out visitor gets);
 *   blur  the media is covered by a calm "Show" button naming the labels, until tapped (a playing video pauses);
 *   hide  the element is not shown.
 * Labels are choices, never bans: nothing is removed from the page for anyone else, and nothing here asks for
 * anything. window.OVLabels: { apply(root?), prefs(), NAMES, LABELS }.
 */
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    const fetch = typeof globalThis.fetch === 'function' ? (...args) => ovNetworkFetch((...xs) => globalThis.fetch(...xs), ...args) : undefined;
    // END network origin policy
    const CSS_REV = { 'ov-labels.css': '441426ce081d' };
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

    if (root.OVLabels) return;
    const LABELS = ['nudity', 'language', 'graphic', '18+', 'flashing', 'spoilers'];
    const NAMES = { nudity: 'Nudity', language: 'Strong language', graphic: 'Graphic', '18+': '18+', flashing: 'Flashing lights', spoilers: 'Spoilers' };
    const SEL = '[data-ov-labels]';
    const CACHE = 'ov_label_prefs';
    const CACHE_MS = 5 * 60 * 1000;
    let prefs = null;
    let me = null;
    let meName = null;   // '@name', lower-cased: a page may name the poster by username
    let loading = null;


    function injectCSS() { cssLink('ov-labels-css', 'ov-labels.css', CSS_REV['ov-labels.css']); }

    const parse = (el) => String(el.getAttribute('data-ov-labels') || '').split(',').map((s) => s.trim()).filter((l) => LABELS.includes(l));

    /** What this viewer sees for these labels: the strictest of their choices. */
    function decide(labels, el) {
        if (!prefs || !labels.length) return 'show';
        const owner = el.getAttribute('data-ov-labels-owner');
        if (owner && ((me && owner === me) || (meName && owner.charAt(0) === '@' && owner.toLowerCase() === meName))) return 'show';
        let out = 'show';
        for (const l of labels) {
            if (prefs[l] === 'hide') return el.hasAttribute('data-ov-labels-opened') ? 'blur' : 'hide';
            if (prefs[l] === 'blur') out = 'blur';
        }
        return out;
    }

    function cover(el, labels) {
        const media = el.querySelector('[data-ov-labels-media]') || el;
        if (media.querySelector(':scope > .ov-labels-gate')) return;
        media.classList.add('ov-labels-cover');
        if (getComputedStyle(media).position === 'static') media.style.position = 'relative';
        const gate = document.createElement('button');
        gate.type = 'button';
        gate.className = 'ov-labels-gate';
        const what = document.createElement('b');
        what.textContent = labels.map((l) => NAMES[l]).join(' · ');
        const show = document.createElement('span');
        show.textContent = 'Show';
        gate.append(what, show);
        gate.setAttribute('aria-label', `Labelled ${what.textContent}. Show it`);
        gate.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            el.setAttribute('data-ov-labels-state', 'shown');
            media.classList.remove('ov-labels-cover');
            gate.remove();
        });
        media.prepend(gate);
        const v = media.tagName === 'VIDEO' ? media : media.querySelector('video');
        if (v && !v.paused) { try { v.pause(); } catch { /* */ } }
    }

    function uncover(el) {
        const media = el.querySelector('[data-ov-labels-media]') || el;
        media.classList.remove('ov-labels-cover');
        const gate = media.querySelector(':scope > .ov-labels-gate');
        if (gate) gate.remove();
    }

    /** The viewer's own content: their labels never stand in their way. */
    function isMine(el) {
        const owner = el.getAttribute('data-ov-labels-owner');
        return !!(owner && ((me && owner === me) || (meName && owner.charAt(0) === '@' && owner.toLowerCase() === meName)));
    }
    /**
     * 4.418.0 (the owner 12-12): an 18+ label is the 18+ gate (ov-gate.js): blurred until the person confirms once that
     * they are 18 or older, and the answer counts on every site. Until ov-gate.js arrives, a thing this device has not
     * confirmed is blurred already (.ov-gate-wait), so nothing 18+ flashes clear on the way.
     */
    function gateFor(el) {
        const kinds = String(el.getAttribute('data-ov-gate') || '').split(',').map((k) => k.trim()).filter(Boolean);
        if (!kinds.includes('adult')) { kinds.push('adult'); el.setAttribute('data-ov-gate', kinds.join(',')); }
        if (el.hasAttribute('data-ov-labels-opened')) el.setAttribute('data-ov-gate-opened', '');
        if (!root.OVGate) {
            let ok = false;
            try { const g = JSON.parse(localStorage.getItem('ov_gates_v1') || 'null'); ok = !!(g && g.adult); } catch { /* */ }
            if (!ok) (el.querySelector('[data-ov-labels-media]') || el).classList.add('ov-gate-wait');
            loadGate();
        }
    }
    function loadGate() {
        if (root.OVGate || document.getElementById('ov-gate-loader')) return;
        const N = root.OpenVibeNavbar;
        let src = N && typeof N.sibling === 'function' ? N.sibling('ov-gate.js') : '';
        if (!src) { const own = document.getElementById('ov-labels-loader') || document.currentScript || document.querySelector('script[src*="ov-labels.js"]'); src = own && own.src ? own.src.replace(/ov-labels\.js(\?[^#]*)?.*$/, 'ov-gate.js$1') : ''; }
        if (!src) return;
        const sc = document.createElement('script');
        sc.id = 'ov-gate-loader'; sc.src = src; sc.async = true;
        sc.addEventListener('load', () => { document.querySelectorAll('.ov-gate-wait').forEach((m) => m.classList.remove('ov-gate-wait')); });
        document.head.appendChild(sc);
    }

    /** Apply the choices to every marked element under root (the page by default). A revealed one stays revealed. */
    function apply(scope) {
        const base = scope && scope.querySelectorAll ? scope : document;
        const list = base.matches && base.matches(SEL) ? [base] : [...base.querySelectorAll(SEL)];
        for (const el of list) {
            const labels = parse(el);
            if (labels.includes('18+') && !isMine(el)) gateFor(el);
            // Behind a gate that is not passed yet, the gate covers it; the person's own choices apply once it opens.
            if (el.getAttribute('data-ov-gate-state') === 'locked') { uncover(el); continue; }
            if (el.getAttribute('data-ov-labels-state') === 'shown') continue;
            const state = decide(labels, el);
            el.setAttribute('data-ov-labels-state', state);
            if (state === 'blur') cover(el, labels); else uncover(el);
        }
    }

    function readCache(subject) {
        try {
            const c = JSON.parse(sessionStorage.getItem(CACHE) || 'null');
            return c && c.subject === subject && Date.now() - c.at < CACHE_MS ? c.prefs : null;
        } catch { return null; }
    }

    async function load(session) {
        const token = session && session.token;
        const user = session && session.user;
        me = user && (user.subject_id || user.subject || null);
        meName = user && user.username ? `@${String(user.username).toLowerCase()}` : null;
        if (!token) { prefs = null; apply(); return; }
        const cached = readCache(me);
        if (cached) { prefs = cached; apply(); return; }
        if (loading) return loading;
        const base = String((session && session.apiBase) || 'https://openvibe.network').replace(/\/+$/, '');
        loading = fetch(`${base}/api/v1/me/label-prefs`, { headers: { Authorization: `Bearer ${token}` }, credentials: 'omit' })
            .then((r) => (r.ok ? r.json() : null))
            .then((body) => {
                const p = body && body.prefs;
                prefs = p && typeof p === 'object' ? p : null;
                try { if (prefs) sessionStorage.setItem(CACHE, JSON.stringify({ subject: me, at: Date.now(), prefs })); } catch { /* */ }
            })
            .catch(() => { prefs = null; })
            .finally(() => { loading = null; apply(); });
        return loading;
    }

    function start() {
        injectCSS();
        // The navbar may have signed in before this file arrived (its session getter), or will say so (its event).
        const N = root.OpenVibeNavbar;
        const s = N && N.session;
        if (s && s.token) load(s); else apply();
        // A gate passed (18+ confirmed): what it covered now follows the person's own label choices.
        document.addEventListener('ov-gate:pass', () => apply());
        document.addEventListener('openvibe-navbar-auth', (e) => {
            const d = (e && e.detail) || {};
            try { sessionStorage.removeItem(CACHE); } catch { /* */ }
            load({ token: d.token, user: d.user, apiBase: N && N.session && N.session.apiBase });
        });
        // Labelled things that arrive later (a feed's next page, a rail that loads as it scrolls).
        if (typeof MutationObserver === 'function' && document.body) {
            let soon = false;
            const own = (n) => n.nodeType !== 1 || (n.classList && n.classList.contains('ov-labels-gate'));
            new MutationObserver((records) => {
                // Its own covers going in or out are not news.
                if (records.every((r) => [...r.addedNodes, ...r.removedNodes].every(own))) return;
                if (soon) return;
                soon = true;
                setTimeout(() => { soon = false; apply(); }, 120);
            }).observe(document.body, { childList: true, subtree: true });
        }
    }

    root.OVLabels = { apply, prefs: () => (prefs ? { ...prefs } : null), NAMES, LABELS };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(typeof window !== 'undefined' ? window : globalThis);
