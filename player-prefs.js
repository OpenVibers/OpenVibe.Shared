/* openvibe-shared/player-prefs — the one set of player choices, everywhere (M25, 12-17):
 * captions on/off, caption language and size, volume, mute, playback speed, quality,
 * theater mode, autoplay next, chat replay shown, timeline cards shown. A choice made in
 * one player is the choice in the next: read from localStorage before the first frame (so
 * captions never flash on and then off), and — signed in — synced to the person's OpenVibe
 * account through the same store Display settings use (Network user_preferences, the
 * /api/themes/me/player sibling of /me/display), so it follows them across sites and
 * devices. Each setting carries its own timestamp; the newest change wins, per setting.
 * Signed out: this site's localStorage only, nothing leaves the page.
 *
 *   OVPlayerPrefs.get(key)        the effective value (the default until set)
 *   OVPlayerPrefs.set(key, value) validate, stamp, save locally here, sync when signed in
 *   OVPlayerPrefs.on(fn)          fn(key, value) on every change (returns an unsubscribe)
 *   OVPlayerPrefs.all()           a snapshot of every effective value
 *   OVPlayerPrefs.init({ apiBase })  optional: point the sync at another Network origin
 *
 * The first-run caption default is on (every OpenVibe player shows captions when the video
 * has them); a person's own earlier choice always beats the default.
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
    // END network origin policy
    if (root.OVPlayerPrefs) return;

    const KEY = 'ov_player_prefs';
    const DEFAULTS = Object.freeze({
        captions: true, captionLang: 'auto', captionSize: 'medium',
        volume: 1, mute: false, rate: 1, quality: 'auto',
        theater: false, autoplayNext: true, chatReplay: true, timelineCards: true,
    });
    const KEYS = Object.keys(DEFAULTS);
    const BOOLS = ['captions', 'mute', 'theater', 'autoplayNext', 'chatReplay', 'timelineCards'];
    const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
    const QUALITY_HEIGHTS = [144, 240, 360, 480, 720, 1080, 1440, 2160];
    const LANG_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/;

    // One validation rule, mirrored server-side in Network's cleanPlayer (themes/routes.js):
    // a value outside it is dropped, never stored.
    function okValue(k, v) {
        if (BOOLS.indexOf(k) >= 0) return typeof v === 'boolean';
        if (k === 'captionLang') return v === 'auto' || (typeof v === 'string' && v.length <= 20 && LANG_RE.test(v.toLowerCase()));
        if (k === 'captionSize') return v === 'small' || v === 'medium' || v === 'large';
        if (k === 'volume') return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
        if (k === 'rate') return typeof v === 'number' && Number.isFinite(v) && RATES.indexOf(Math.round(v * 4) / 4) >= 0 && v >= 0.25 && v <= 4;
        if (k === 'quality') return v === 'auto' || QUALITY_HEIGHTS.indexOf(+v) >= 0;
        return false;
    }
    function canonValue(k, v) {
        if (k === 'captionLang' && typeof v === 'string') return v.toLowerCase();
        if (k === 'quality' && v !== 'auto') return +v;
        if (k === 'rate') return Math.round(v * 4) / 4;
        return v;
    }
    /** A stored/synced record → only the valid entries, values canonical, `at` finite numbers. */
    function cleanRecord(rec) {
        const out = { v: {}, at: {} };
        if (!rec || typeof rec !== 'object') return out;
        const v = rec.v && typeof rec.v === 'object' ? rec.v : {};
        const at = rec.at && typeof rec.at === 'object' ? rec.at : {};
        for (const k of KEYS) {
            if (okValue(k, v[k])) out.v[k] = canonValue(k, v[k]);
            if (Number.isFinite(+at[k]) && +at[k] >= 0) out.at[k] = Math.floor(+at[k]);
        }
        return out;
    }
    /**
     * Per-setting newest-wins merge of `remote` into `local` (both clean records).
     * Returns { v, at, changed } — a fresh record plus the keys whose value moved.
     */
    function mergeRecords(local, remote) {
        const L = cleanRecord(local), R = cleanRecord(remote);
        const out = { v: { ...L.v }, at: { ...L.at }, changed: [] };
        for (const k of KEYS) {
            if (!(k in R.v)) continue;
            const lt = k in L.at ? L.at[k] : -1;
            const rt = k in R.at ? R.at[k] : -1;
            if (rt > lt) {
                if (out.v[k] !== R.v[k]) out.changed.push(k);
                out.v[k] = R.v[k];
                out.at[k] = R.at[k];
            }
        }
        return out;
    }

    const store = {
        get() { try { return cleanRecord(JSON.parse(root.localStorage.getItem(KEY) || 'null')); } catch { return { v: {}, at: {} }; } },
        set(rec) { try { root.localStorage.setItem(KEY, JSON.stringify(rec)); } catch { /* private mode: this page only */ } },
    };

    let state = store.get();
    let apiBase = 'https://openvibe.network';
    const listeners = new Set();
    let pullPromise = null;
    let pushTimer = 0;

    const eff = (k) => (k in state.v ? state.v[k] : DEFAULTS[k]);
    function emit(k) {
        const v = eff(k);
        listeners.forEach((fn) => { try { fn(k, v); } catch { /* a listener's fault stays its own */ } });
        try { root.dispatchEvent(new CustomEvent('ov-player-prefs', { detail: { key: k, value: v } })); } catch { /* */ }
    }
    function token() {
        try { const n = root.OpenVibeNavbar; return n && typeof n.token === 'function' ? n.token() : null; } catch { return null; }
    }
    function signedIn() {
        if (token()) return true;
        try { return /(?:^|; )ov_sso_hint=account/.test(root.document.cookie || ''); } catch { return false; }
    }
    function adopt(rec) {
        const merged = mergeRecords(state, rec);
        state = { v: merged.v, at: merged.at };
        store.set(state);
        merged.changed.forEach(emit);
        return merged.changed;
    }
    function pull() {
        if (pullPromise || !signedIn() || typeof root.fetch !== 'function') return pullPromise;
        const t = token();
        const headers = { accept: 'application/json' };
        if (t) headers.authorization = `Bearer ${t}`;
        pullPromise = ovNetworkFetch((...args) => root.fetch(...args), `${apiBase}/api/themes/me/player`, { headers, credentials: 'include' })
            .then((r) => (r.ok ? r.json() : null))
            .then((j) => { if (j && (j.player || j.prefs)) adopt(j.player || j.prefs); })
            .catch(() => { /* local only */ })
            .finally(() => { pullPromise = null; });
        return pullPromise;
    }
    function push() {
        if (!signedIn() || typeof root.fetch !== 'function') return;
        if (pushTimer) root.clearTimeout(pushTimer);
        pushTimer = root.setTimeout(() => {
            pushTimer = 0;
            const t = token();
            const headers = { 'content-type': 'application/json', accept: 'application/json' };
            if (t) headers.authorization = `Bearer ${t}`;
            ovNetworkFetch((...args) => root.fetch(...args), `${apiBase}/api/themes/me/player`, {
                method: 'PUT', headers, credentials: 'include', keepalive: true,
                body: JSON.stringify({ v: state.v, at: state.at }),
            }).catch(() => { /* kept locally; the next change retries */ });
        }, 400);
    }
    function ensurePull() { if (signedIn()) pull(); }

    const api = {
        init(opts) {
            if (opts && typeof opts.apiBase === 'string' && opts.apiBase) apiBase = opts.apiBase.replace(/\/+$/, '');
            ensurePull();
            return api;
        },
        get(k) {
            ensurePull();
            return KEYS.indexOf(k) >= 0 ? eff(k) : undefined;
        },
        set(k, v) {
            if (KEYS.indexOf(k) < 0 || !okValue(k, v)) return eff(k);
            const val = canonValue(k, v);
            const changed = state.v[k] !== val;
            state.v[k] = val;
            state.at[k] = Date.now();
            store.set(state);
            if (changed) emit(k);
            ensurePull();
            push();
            return val;
        },
        on(fn) {
            if (typeof fn === 'function') listeners.add(fn);
            return () => listeners.delete(fn);
        },
        all() {
            ensurePull();
            const out = {};
            for (const k of KEYS) out[k] = eff(k);
            return out;
        },
        defaults: DEFAULTS,
        keys: KEYS,
        _cleanRecord: cleanRecord,
        _mergeRecords: mergeRecords,
        _state: () => ({ v: { ...state.v }, at: { ...state.at } }),
    };

    // Another tab's local copy is adopted the same way (per-setting newest wins).
    try {
        root.addEventListener('storage', (e) => {
            if (e.key !== KEY) return;
            adopt(store.get());
        });
    } catch { /* node tests drive this by hand */ }

    root.OVPlayerPrefs = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
