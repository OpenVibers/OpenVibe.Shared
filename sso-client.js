/**
 * openvibe-shared/sso-client.js — the pieces that make one sign-in feel like one sign-in
 * across separate domains. Loaded lazily by navbar.js; Live loads it directly.
 *
 *   OpenVibeSSO.handoffLinks({ signedIn })   cross-site links carry the session along
 *   OpenVibeSSO.fedcm({ apiBase, fedcmLogin, mediation })   browser-native sign-in (Chrome/Edge)
 *   OpenVibeSSO.loginUrlFor(href)            the silent-login URL that lands on `href`
 *
 * Link hand-off: when this page has a session and a link points at another OpenVibe site, the
 * navigation goes through that site's silent sign-in (`…/auth/login?silent=1&next=<link>`).
 * It is a top-level navigation, so it works in every browser with no third-party cookies, and
 * the target answers straight from its own session when it already has one. Sites that share a
 * cookie domain (openvibe.tools and its subdomains) are one site here. Links can opt out with
 * data-ov-nohandoff.
 *
 * FedCM: `navigator.credentials.get({ identity })` — the browser itself asks openvibe.network
 * for an assertion (a native chip the first time per site, silent auto re-auth after that) and
 * the page posts it to the site's /auth/fedcm, which exchanges it server-side for a session.
 * Never called for browsers the network has told "logged-out", so guests see nothing.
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
    if (root.OpenVibeSSO) return;

    const NETWORK = 'https://openvibe.network';
    // Site → where its silent sign-in lives. Hosts sharing a session cookie share an entry.
    const SITES = [
        { test: (h) => h === 'openvibe.live' || h.endsWith('.openvibe.live'), key: 'live', login: 'https://openvibe.live/api/auth/sso/login?silent=1&next={url}', fedcm: 'https://openvibe.live/api/auth/fedcm' },
        { test: (h) => h === 'openvibe.tools' || h.endsWith('.openvibe.tools'), key: 'tools', login: 'https://openvibe.tools/auth/login?silent=1&next={url}', fedcm: 'https://openvibe.tools/auth/fedcm' },
        { test: (h) => h === 'openvibe.games' || h.endsWith('.openvibe.games'), key: 'games', login: 'https://openvibe.games/auth/login?silent=1&next={url}', fedcm: '/auth/fedcm' },
        { test: (h) => h === 'openvibe.community' || h.endsWith('.openvibe.community'), key: 'community', login: 'https://openvibe.community/auth/login?silent=1&next={url}', fedcm: '/auth/fedcm' },
    ];
    const siteFor = (host) => SITES.find(s => s.test(String(host || '').toLowerCase())) || null;
    const here = () => (typeof location !== 'undefined' ? siteFor(location.hostname) : null);

    /** The URL that signs the browser in on the link's site and lands on the link, or null. */
    function loginUrlFor(href) {
        let u; try { u = new URL(href, location.href); } catch { return null; }
        if (u.protocol !== 'https:') return null;
        const target = siteFor(u.hostname);
        if (!target) return null;
        const mine = here();
        if (mine && mine.key === target.key) return null;         // same session cookie already
        return target.login.replace('{url}', encodeURIComponent(u.toString()));
    }

    let _handoffOn = false, _signedIn = false;
    function rewrite(a) {
        if (!a || a.dataset.ovHandoff || a.hasAttribute('data-ov-nohandoff') || !a.getAttribute('href')) return;
        const url = loginUrlFor(a.href);
        if (!url) return;
        a.dataset.ovHandoff = a.href;
        a.href = url;
    }
    function onIntent(e) {
        if (!_signedIn) return;
        const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (a) rewrite(a);
    }
    /** Turn cross-site links into session hand-offs while signed in (idempotent; call again to update). */
    function handoffLinks(opts) {
        _signedIn = !!(opts && opts.signedIn);
        if (_handoffOn) return;
        _handoffOn = true;
        // Rewrite just before the navigation can start: pointer/keyboard intent, and touch.
        for (const ev of ['pointerdown', 'touchstart', 'focusin', 'auxclick']) document.addEventListener(ev, onIntent, { capture: true, passive: true });
        document.addEventListener('click', onIntent, true);
        document.addEventListener('contextmenu', (e) => {
            // A copied link should stay a plain link.
            const a = e.target && e.target.closest ? e.target.closest('a[data-ov-handoff]') : null;
            if (a) { a.href = a.dataset.ovHandoff; delete a.dataset.ovHandoff; }
        }, true);
    }

    /** FedCM availability: the API exists and this is a top-level, secure document. */
    function fedcmAvailable() {
        try { return typeof navigator !== 'undefined' && 'IdentityCredential' in root && root.isSecureContext && root.top === root; } catch { return false; }
    }

    /**
     * Ask the browser for a FedCM assertion from openvibe.network and turn it into a session here.
     * Resolves { ok, user } or { ok: false, reason }. mediation 'silent' = only auto re-auth
     * (previously approved on this site), 'optional' = show the chip the first time.
     */
    async function fedcm(opts) {
        const o = Object.assign({ apiBase: NETWORK, mediation: 'optional', timeoutMs: 15000 }, opts || {});
        if (!fedcmAvailable()) return { ok: false, reason: 'unsupported' };
        const site = here();
        const fedcmLogin = o.fedcmLogin || (site && site.fedcm) || '/auth/fedcm';
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), o.timeoutMs);
        let cred;
        try {
            cred = await navigator.credentials.get({
                identity: { context: 'signin', providers: [{ configURL: `${o.apiBase}/fedcm/config.json`, clientId: location.origin, nonce, params: { nonce } }] },
                mediation: o.mediation, signal: ctrl.signal,
            });
        } catch (err) {
            clearTimeout(timer);
            return { ok: false, reason: (err && (err.name || err.message)) || 'declined' };
        }
        clearTimeout(timer);
        if (!cred || !cred.token) return { ok: false, reason: 'no-token' };
        try {
            const res = await fetch(fedcmLogin, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: cred.token, nonce }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) return { ok: false, reason: data.error || `http-${res.status}`, auto: !!cred.isAutoSelected };
            const who = data.user && /^[A-Za-z0-9_.-]{1,64}$/.test(data.user.username || '') ? ':' + data.user.username : '';
            try { sessionStorage.setItem('ov_sso_hint', 'account' + who); localStorage.setItem('ov_sso_hint', 'account' + who); } catch { /* */ }
            return { ok: true, user: data.user || null, auto: !!cred.isAutoSelected };
        } catch (err) { return { ok: false, reason: 'network' }; }
    }

    /** After an explicit sign-out: the browser must not auto re-auth us back in. */
    function preventSilent() { try { if (navigator.credentials && navigator.credentials.preventSilentAccess) navigator.credentials.preventSilentAccess(); } catch { /* */ } }

    root.OpenVibeSSO = { handoffLinks, loginUrlFor, fedcm, fedcmAvailable, preventSilent, siteFor, SITES };
})(typeof window !== 'undefined' ? window : globalThis);
