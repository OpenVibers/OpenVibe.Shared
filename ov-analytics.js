/*!
 * ov-analytics.js (openvibe-shared): browser collection for OpenVibe's shared analytics (plan-analytics-1219, P2).
 *
 * The server-side openvibe-sdk analytics.collect() counts requests; this file reports what only a browser knows,
 * on one small transport:
 *   - SPA route changes (history.pushState/replaceState, popstate, hashchange, ov:boost:load) -> page.view;
 *   - active time on page and maximum scroll depth -> page.leave (hidden, pagehide, route change);
 *   - LCP, INP (98th percentile interaction) and CLS (largest session window) -> page.vitals;
 *   - uncaught errors and unhandled rejections, deduped and capped -> error.js;
 *   - clicks on links to another OpenVibe host (site chips, menu apps) -> click.cross_site, without query strings.
 *
 *   const collector = OVAnalytics.init({ endpoint: 'https://openvibe.network/api/v1/analytics/collect' });
 *   // or, when the site has its own relay:
 *   OVAnalytics.init({ transport: (payload, meta) => myRelay(payload, meta) });
 *
 * CSP: the endpoint's origin must be in the page's connect-src, or the browser refuses the beacon and the fetch with no
 * error the page can see. openvibe-shared/csp (policy(), connectSources()) already lists https://openvibe.network;
 * another endpoint origin is added with policy({ sites: [origin] }) or connectSources({ sites: [origin] }).
 *
 * create(options) builds the collector without starting it. A transport receives ({ site, events }, { beacon, endpoint });
 * with no transport, endpoint receives the JSON body with Content-Type text/plain via sendBeacon/fetch keepalive.
 *
 * Privacy: Global Privacy Control or Do Not Track disables collection completely; no cookies, tokens, account ids,
 * query strings or full URLs leave the page. Every path that leaves (route, from, to_path, an error's source and paths
 * inside error messages) is a route template made by routeTemplate(), a browser copy of the server's
 * analytics/privacy.js normalisePath: /@alex -> /@:user, /verify/alex%40example.com -> /verify/:param, ids -> :id.
 * Email addresses in error messages become [email]. Payloads are { site, events } with events
 * { id, time, site, event, route, props }, where props are flat bounded scalar values (at most 20).
 *
 * One page.leave (and at most one page.vitals) per view: it is sent the first time the page is hidden, unloaded or
 * left by a route change, so active time counts until the first time the page is hidden. Same-pathname hash or query
 * changes are not separate page views; only the pathname defines a route here.
 *
 * Loading the script directly in a browser auto-starts only when the script tag says data-endpoint (or the page sets
 * window.OVAnalyticsEndpoint or window.OVAnalyticsTransport); Node and bundler callers use create()/init().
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

    const EVENT_NAME = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/;
    const PROP_KEY = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
    const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
    const OPENVIBE_HOST = /(^|\.)openvibe\.[a-z]+$/i;
    const MAX_PROPS = 20;
    const MAX_QUEUE = 100;
    const MAX_BATCH = 20;
    const MAX_BODY = 8192;
    const FLUSH_MS = 2000;
    const ERROR_CAP = 10;
    const ERROR_WINDOW_MS = 5000;
    const MAX_PAGE_MS = 24 * 60 * 60 * 1000;
    const LOCAL_HOST = /^(?:localhost|127\.0\.0\.1)$/;

    // ── Paths -> route templates: a browser copy of analytics/privacy.js normalisePath (default options) ──
    // test/ov-analytics.test.js checks that both answer the same for every case, so the two cannot drift apart.
    const PARAM_PREFIXES = new Set([
        'u', 'user', 'users', 'profile', 'profiles', 'member', 'members', 'channel', 'channels', 'c',
        'vod', 'clip', 'p', 'paste', 'recap', 'stream', 'watch', 'v', 'embed', 'video', 'videos', 'shorts',
        'playlist', 'category', 'tag', 'tags', 'search', 'q', 's', 'invite', 'reset', 'verify', 'confirm',
        'token', 'tokens', 'share', 'r', 'job', 'jobs', 'download', 'downloads', 'file', 'files', 'doc',
        'recipe', 'recipes', 'place', 'places', 'room', 'rooms', 'dm', 'dms', 'thread', 'threads',
    ]);
    const MAX_SEGMENTS = 8;
    const MAX_TEMPLATE_LENGTH = 200;
    const SAFE_SEGMENT_RE = /^[A-Za-z0-9._~-]+$/;
    const TEMPLATE_SEGMENT_RE = /^@?:[A-Za-z_][A-Za-z0-9_]*\??$|^\*$/;

    function looksLikeId(s) {
        if (!SAFE_SEGMENT_RE.test(s)) return true;
        if (/^\d+$/.test(s)) return true;
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return true;
        if (/^[0-9a-f]{8,}$/i.test(s)) return true;
        if (/^[A-Za-z]{2,6}_[A-Za-z0-9]{6,}$/.test(s)) return true;
        if (/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(s)) return true;
        if (/\d/.test(s) && s.length >= 6) return true;
        if (/[a-z]/.test(s) && /[A-Z]/.test(s) && s.length >= 8) return true;
        if (s.length > 32) return true;
        return false;
    }

    /** A path or full URL as a route template: no query or fragment, ids -> :id, /@name -> /@:user, names after words like u/verify/reset -> :param. */
    function routeTemplate(raw) {
        if (raw == null || raw === '') return '/';
        let p = String(raw);
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
            try { p = new URL(p).pathname; } catch { return '/'; }
        }
        p = p.split(/[?#]/)[0];
        const segs = p.split('/').filter(Boolean);
        const out = [];
        let expectParam = false;
        for (let i = 0; i < segs.length && i < MAX_SEGMENTS; i++) {
            let s = segs[i];
            try { s = decodeURIComponent(s); } catch { /* keep the raw segment */ }
            if (TEMPLATE_SEGMENT_RE.test(s)) { out.push(s); expectParam = false; continue; }
            if (s.startsWith('@')) { out.push('@:user'); expectParam = true; continue; }
            if (expectParam) { out.push(':param'); expectParam = false; continue; }
            if (looksLikeId(s)) { out.push(':id'); continue; }
            out.push(s);
            expectParam = PARAM_PREFIXES.has(s.toLowerCase());
        }
        if (segs.length > MAX_SEGMENTS) out.push('*');
        if (('/' + out.join('/')).length > MAX_TEMPLATE_LENGTH) {
            if (out[out.length - 1] === '*') out.pop();
            while (out.length && ('/' + out.join('/')).length > MAX_TEMPLATE_LENGTH - 2) out.pop();
            out.push('*');
        }
        return '/' + out.join('/');
    }

    const cleanText = (value, max) => (value == null ? '' : String(value))
        .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

    /** Error text can embed URLs, paths, email addresses or secrets in key=value, key: value or key value form; paths become templates, the rest is redacted. */
    function redactText(value) {
        let s = value == null ? '' : String(value);
        s = s.replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (raw) => {
            try { return routeTemplate(new URL(raw).pathname); } catch { return '[url]'; }
        });
        // A bare path after any common separator or delimiter: =, :, `, [, ;, ,, -> and quotes/brackets.
        s = s.replace(/(^|[\s"'`=:;,\[\]{}()<>])(\/[^\s"'`()\[\],;]*)/g, (_m, lead, path) => lead + routeTemplate(path));
        s = s.replace(/[^\s"'<>()@,;:]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, '[email]');
        // Secrets after equals, a colon or a space, including a scheme word such as Bearer before the value.
        s = s.replace(/\b([A-Za-z0-9_.-]*(?:token|secret|password|passwd|api[_-]?key|apikey|authorization|session|signature|sig))(\s*(?:[:=]\s*|\s+))((?:(?:bearer|basic|token)\s+)?[^\s,;]+)/gi, '$1$2[redacted]');
        return s;
    }

    /** A pathname only: no query, no fragment, no whitespace/control characters; always root-relative. */
    function sanitizePath(value) {
        let s = String(value == null ? '' : value);
        const cut = s.search(/[?#]/);
        if (cut >= 0) s = s.slice(0, cut);
        s = s.replace(/[\u0000-\u001f\u007f\s]+/g, '').replace(/\\/g, '/');
        if (!s.startsWith('/')) s = '/' + s.replace(/^\/+/, '');
        while (s.startsWith('//')) s = '/' + s.replace(/^\/+/, '');
        if (s.length > 200) s = s.slice(0, 200);
        return s || '/';
    }

    function sanitizeHost(value) {
        const h = cleanText(value, 254).toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
        return HOST.test(h) || LOCAL_HOST.test(h) ? h : '';
    }

    function sanitizeProps(props) {
        const out = {};
        if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
        for (const [key, value] of Object.entries(props)) {
            if (Object.keys(out).length >= MAX_PROPS) break;
            if (!PROP_KEY.test(key)) continue;
            if (typeof value === 'string') {
                if (/(?:token|secret|password|passwd|api[_-]?key|apikey|authorization|session|signature|sig)/i.test(key)) {
                    if (cleanText(value, 160)) out[key] = '[redacted]';
                } else {
                    const s = cleanText(redactText(value), 160);
                    if (s) out[key] = s;
                }
            } else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
            else if (typeof value === 'boolean' || value === null) out[key] = value;
        }
        return out;
    }

    function isOptedOut(nav) {
        if (!nav) return false;
        if (nav.globalPrivacyControl === true) return true;
        const dnt = String(nav.doNotTrack == null ? '' : nav.doNotTrack).toLowerCase();
        return dnt === '1' || dnt === 'yes' || String(nav.msDoNotTrack || '') === '1';
    }

    function isOpenVibeHost(host) {
        const h = String(host || '').toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
        return !!h && OPENVIBE_HOST.test(h);
    }

    function intOrNull(value) {
        const n = Number(value);
        return Number.isInteger(n) && n >= 0 && n <= 1e9 ? n : null;
    }

    /** One browser event, normalized for the queue. Invalid names answer null, props are bounded flat scalars. */
    function makeEvent({ id, at, site, name, route, props }) {
        if (typeof name !== 'string' || !EVENT_NAME.test(name) || !site) return null;
        const time = new Date(at);
        if (!Number.isFinite(time.getTime())) return null;
        return {
            id: String(id || ''),
            time: time.toISOString(),
            site,
            event: name,
            route: routeTemplate(route),
            props: sanitizeProps(props),
        };
    }

    /** The largest CLS session window: max 1 s between shifts, at most 5 s in one window. */
    function clsOf(entries) {
        const sorted = entries.slice().sort((a, b) => a.t - b.t);
        let max = 0, cur = 0, first = 0, last = -Infinity;
        for (const e of sorted) {
            if (cur === 0 || e.t - last > 1000 || e.t - first > 5000) { cur = 0; first = e.t; }
            cur += e.v;
            last = e.t;
            if (cur > max) max = cur;
        }
        return sorted.length ? Math.round(max * 10000) / 10000 : null;
    }

    /** The 98th percentile of per-interaction durations (INP), or null when there were no interactions. */
    function inpOf(interactions) {
        if (!interactions || !interactions.size) return null;
        const values = [...interactions.values()].sort((a, b) => a - b);
        const index = Math.max(0, Math.ceil(values.length * 0.98) - 1);
        return Math.round(values[index]);
    }

    function create(options) {
        const o = options && typeof options === 'object' ? options : {};
        const win = o.window || (typeof window !== 'undefined' ? window : null);
        const doc = o.document || (win && win.document) || (typeof document !== 'undefined' ? document : null);
        const nav = o.navigator || (win && win.navigator) || (typeof navigator !== 'undefined' ? navigator : null);
        const loc = o.location || (win && win.location) || (typeof location !== 'undefined' ? location : null);
        const hist = o.history || (win && win.history) || null;
        const perf = o.performance || (win && win.performance) || (typeof performance !== 'undefined' ? performance : null);
        const now = typeof o.now === 'function' ? o.now : () => Date.now();
        const setTimer = typeof o.setTimeout === 'function' ? o.setTimeout : (fn, ms) => setTimeout(fn, ms);
        const clearTimer = typeof o.clearTimeout === 'function' ? o.clearTimeout : (id) => clearTimeout(id);
        const fetchFn = typeof o.fetch === 'function' ? o.fetch
            : win && typeof win.fetch === 'function' ? win.fetch.bind(win)
                : typeof fetch === 'function' ? fetch : null;
        const sendBeaconFn = typeof o.sendBeacon === 'function' ? o.sendBeacon
            : nav && typeof nav.sendBeacon === 'function' ? nav.sendBeacon.bind(nav) : null;
        const transport = typeof o.transport === 'function' ? o.transport : null;
        const endpoint = typeof o.endpoint === 'string' && o.endpoint.trim() ? o.endpoint.trim() : '';
        const site = sanitizeHost(o.site || (loc && loc.hostname) || '');
        const local = loc && LOCAL_HOST.test(String(loc.hostname || '').toLowerCase());
        const secure = !!transport || o.allowInsecure === true || (loc && loc.protocol === 'https:') || local;
        const canSend = !!site && (!!transport || (!!endpoint && secure));
        const enabled = o.enabled !== false && !isOptedOut(nav) && canSend;

        let started = false;
        let stopped = false;
        let timer = null;
        let queue = [];
        let seq = 0;
        const pagePath = () => String((loc && loc.pathname) || '/');
        let currentPath = pagePath(); // the raw path, to see route changes; only its routeTemplate() is sent
        let left = false; // this view's page.leave was recorded
        let routePerfStart = 0;
        let visibleSince = null;
        let activeMs = 0;
        let scrollPct = 0;
        let lastLcp = 0;
        let lcpSeen = false;
        let layoutEntries = [];
        let interactions = new Map();
        let errorRecent = new Map();
        let routeErrors = 0;
        const listeners = [];
        const observers = [];
        const historyWraps = [];
        const stats = { queued: 0, sent: 0, failed: 0, dropped: 0 };

        const newId = () => {
            if (typeof o.id === 'function') return String(o.id());
            const c = o.crypto || (root && root.crypto);
            if (c && typeof c.randomUUID === 'function') return c.randomUUID();
            return `e${Date.now().toString(36)}${(++seq).toString(36)}`;
        };
        const isVisible = () => {
            if (!doc) return true;
            if (doc.visibilityState === 'hidden') return false;
            if (doc.visibilityState == null && doc.hidden === true) return false;
            return true;
        };

        function addListener(target, type, fn, opts) {
            if (!target || typeof target.addEventListener !== 'function') return;
            const capture = typeof opts === 'boolean' ? opts : !!(opts && opts.capture);
            const safe = (...args) => {
                try { fn(...args); } catch { /* analytics never breaks the page */ }
            };
            try {
                target.addEventListener(type, safe, opts);
                listeners.push({ target, type, safe, capture });
            } catch { /* optional listener */ }
        }

        function measureScroll() {
            if (!doc) return;
            const el = doc.documentElement || doc.scrollingElement || doc.body;
            const body = doc.body;
            if (!el) return;
            const top = Number(el.scrollTop || (doc.scrollingElement && doc.scrollingElement.scrollTop) || (body && body.scrollTop) || 0);
            const height = Number(el.scrollHeight || (body && body.scrollHeight) || 0);
            const view = Number(el.clientHeight || (body && body.clientHeight) || (win && win.innerHeight) || 0);
            if (!Number.isFinite(top) || !Number.isFinite(height) || !Number.isFinite(view) || height <= 0) return;
            const room = height - view;
            const pct = room <= 0 ? 100 : Math.max(0, Math.min(100, Math.round((top / room) * 100)));
            if (pct > scrollPct) scrollPct = pct;
        }

        function resetVitals() {
            layoutEntries = [];
            interactions = new Map();
            lastLcp = 0;
            lcpSeen = false;
        }
        function resetErrors() {
            errorRecent = new Map();
            routeErrors = 0;
        }
        function collectVitals() {
            const props = {};
            if (lcpSeen && Number.isFinite(lastLcp)) props.lcp_ms = Math.max(0, Math.round(lastLcp));
            const inp = inpOf(interactions);
            if (inp != null) props.inp_ms = inp;
            if (layoutEntries.length) {
                const cls = clsOf(layoutEntries);
                if (cls != null) props.cls = cls;
            }
            return Object.keys(props).length ? props : null;
        }

        function recordEvent(name, props) {
            if (!enabled || stopped || isOptedOut(nav)) return false;
            const ev = makeEvent({ id: newId(), at: now(), site, name, route: currentPath, props });
            if (!ev) return false;
            queue.push(ev);
            stats.queued++;
            if (queue.length > MAX_QUEUE) {
                queue.shift();
                stats.dropped++;
            }
            scheduleFlush();
            return true;
        }

        function scheduleFlush() {
            if (timer != null || stopped) return;
            timer = setTimer(() => {
                timer = null;
                flush();
            }, FLUSH_MS);
        }

        function leavePage(reason) {
            if (!enabled || !started || left) return;
            left = true;
            measureScroll();
            if (visibleSince != null) {
                activeMs += Math.max(0, now() - visibleSince);
                visibleSince = null;
            }
            const duration = Math.max(0, Math.min(MAX_PAGE_MS, Math.round(activeMs)));
            recordEvent('page.leave', { duration_ms: duration, scroll_pct: Math.round(scrollPct), reason });
            const vitals = collectVitals();
            if (vitals) recordEvent('page.vitals', vitals);
            activeMs = 0;
            scrollPct = 0;
            resetVitals();
        }

        function onRoute(trigger) {
            if (!started || stopped) return;
            const next = pagePath();
            if (!next || next === currentPath) return;
            const from = routeTemplate(currentPath);
            leavePage('route');
            currentPath = next;
            left = false;
            routePerfStart = perf && typeof perf.now === 'function' ? Number(perf.now()) || 0 : 0;
            resetErrors();
            visibleSince = isVisible() ? now() : null;
            recordEvent('page.view', { from, spa: true, trigger: String(trigger || 'route') });
        }

        function wrapHistory() {
            if (!hist || typeof hist.pushState !== 'function' || typeof hist.replaceState !== 'function') return;
            const origPush = hist.pushState;
            const origReplace = hist.replaceState;
            try {
                hist.pushState = function () {
                    const r = origPush.apply(this, arguments);
                    if (started && !stopped) onRoute('push');
                    return r;
                };
                hist.replaceState = function () {
                    const r = origReplace.apply(this, arguments);
                    if (started && !stopped) onRoute('replace');
                    return r;
                };
                historyWraps.push({ hist, origPush, origReplace, wrapPush: hist.pushState, wrapReplace: hist.replaceState });
            } catch { /* a non-writable history still gets popstate/hashchange/boost */ }
        }

        function setupObservers() {
            const PO = o.PerformanceObserver || (win && win.PerformanceObserver) || (typeof PerformanceObserver === 'function' ? PerformanceObserver : null);
            if (!PO || !perf) return;
            const watch = (type, fn, extra) => {
                try {
                    const po = new PO((list) => {
                        try { fn(list && typeof list.getEntries === 'function' ? list.getEntries() : []); } catch { /* ignore */ }
                    });
                    po.observe(Object.assign({ type, buffered: true }, extra || {}));
                    observers.push(po);
                } catch { /* unsupported entry type */ }
            };
            watch('largest-contentful-paint', (entries) => {
                for (const e of entries) {
                    const t = Number(e && e.startTime);
                    if (!Number.isFinite(t) || t < 0) continue;
                    if (routePerfStart && t < routePerfStart) continue;
                    const value = routePerfStart ? t - routePerfStart : t;
                    if (!lcpSeen || value > lastLcp) { lastLcp = value; lcpSeen = true; }
                }
            });
            watch('layout-shift', (entries) => {
                for (const e of entries) {
                    if (!e || e.hadRecentInput === true) continue;
                    const v = Number(e.value);
                    const t = Number(e.startTime);
                    if (!Number.isFinite(v) || v <= 0 || !Number.isFinite(t) || t < 0) continue;
                    if (routePerfStart && t < routePerfStart) continue;
                    if (layoutEntries.length < 1000) layoutEntries.push({ t, v });
                }
            });
            watch('event', (entries) => {
                for (const e of entries) {
                    if (!e) continue;
                    const d = Number(e.duration);
                    const t = Number(e.startTime);
                    if (!Number.isFinite(d) || d < 0 || !Number.isFinite(t) || t < 0) continue;
                    if (routePerfStart && t < routePerfStart) continue;
                    const id = e.interactionId != null && Number(e.interactionId) > 0 ? String(e.interactionId) : '';
                    if (!id) continue;
                    if ((interactions.get(id) || 0) < d) interactions.set(id, d);
                    if (interactions.size > 1000) interactions.delete(interactions.keys().next().value);
                }
            }, { durationThreshold: 40 });
        }

        function recordError(props) {
            if (routeErrors >= ERROR_CAP) { stats.dropped++; return; }
            const t = now();
            for (const [key, at] of errorRecent) if (t - at > ERROR_WINDOW_MS) errorRecent.delete(key);
            const key = `${props.kind}|${props.message || ''}|${props.source || ''}|${props.line == null ? '' : props.line}|${props.column == null ? '' : props.column}`;
            if (errorRecent.has(key)) return;
            errorRecent.set(key, t);
            if (errorRecent.size > 50) errorRecent.delete(errorRecent.keys().next().value);
            routeErrors++;
            recordEvent('error.js', props);
        }

        function onError(event) {
            if (!enabled || !started) return;
            const raw = event && (event.message || (event.error && event.error.message)) || '';
            const message = cleanText(redactText(raw), 200);
            if (!message) return;
            let source = '';
            if (event && event.filename) {
                try {
                    const u = new URL(String(event.filename), (loc && loc.href) || 'https://openvibe.invalid/');
                    if (u.protocol === 'https:' || u.protocol === 'http:') source = routeTemplate(u.pathname);
                } catch { source = routeTemplate(event.filename); }
            }
            const props = { kind: 'error', message };
            if (source) props.source = source;
            const line = intOrNull(event && event.lineno);
            const column = intOrNull(event && event.colno);
            if (line != null) props.line = line;
            if (column != null) props.column = column;
            recordError(props);
        }

        function onRejection(event) {
            if (!enabled || !started) return;
            const reason = event && event.reason;
            let raw;
            if (reason && typeof reason === 'object') raw = reason.message || reason.name || '';
            else raw = reason == null ? '' : String(reason);
            const message = cleanText(redactText(raw), 200) || 'unhandledrejection';
            recordError({ kind: 'unhandledrejection', message });
        }

        function onClick(event) {
            if (!enabled || !started) return;
            if (event && typeof event.button === 'number' && event.button !== 0) return;
            let target = event && event.target;
            while (target && target !== doc) {
                if (target.tagName && String(target.tagName).toLowerCase() === 'a') break;
                target = target.parentElement || target.parentNode || null;
            }
            if (!target || target === doc || !target.getAttribute) return;
            const href = target.getAttribute('href');
            if (!href) return;
            let u;
            try { u = new URL(String(href), (loc && loc.href) || 'https://openvibe.invalid/'); } catch { return; }
            if (u.protocol !== 'https:' && u.protocol !== 'http:') return;
            const toHost = sanitizeHost(u.hostname);
            if (!toHost || !isOpenVibeHost(toHost) || toHost === site) return;
            recordEvent('click.cross_site', { to_host: toHost, to_path: routeTemplate(u.pathname) });
            flush({ beacon: true });
        }

        function takeBatch() {
            let count = Math.min(queue.length, MAX_BATCH);
            let batch = queue.slice(0, count);
            let body = JSON.stringify({ site, events: batch });
            while (count > 1 && body.length > MAX_BODY) {
                count--;
                batch = queue.slice(0, count);
                body = JSON.stringify({ site, events: batch });
            }
            queue = queue.slice(count);
            return { batch, body };
        }

        function deliver(payload, body, beacon) {
            if (transport) {
                try {
                    const r = transport(payload, { beacon: !!beacon, endpoint: endpoint || null });
                    return r && typeof r.then === 'function' ? r.then((x) => x !== false, () => false) : r !== false;
                } catch { return false; }
            }
            if (!endpoint) return false;
            if (beacon && sendBeaconFn) {
                try {
                    const blob = typeof Blob === 'function' ? new Blob([body], { type: 'text/plain;charset=UTF-8' }) : body;
                    if (ovNetworkUrl(endpoint) !== null && sendBeaconFn(ovNetworkUrl(endpoint), blob)) return true;
                } catch { /* fall back to fetch */ }
            }
            if (fetchFn) {
                try {
                    const r = ovNetworkFetch(fetchFn, endpoint, {
                        method: 'POST', credentials: 'omit', keepalive: true,
                        headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body,
                    });
                    if (r && typeof r.then === 'function') return r.then((res) => !res || res.ok !== false, () => false);
                    return !r || r.ok !== false;
                } catch { return false; }
            }
            return false;
        }

        function finish(batch, ok, beacon) {
            if (ok) {
                stats.sent += batch.length;
                if (queue.length) return drain(beacon);
                return Promise.resolve(true);
            }
            stats.failed++;
            if (queue.length + batch.length <= MAX_QUEUE) queue.unshift(...batch);
            else stats.dropped += batch.length;
            return Promise.resolve(false);
        }

        function drain(beacon) {
            if (!queue.length) return Promise.resolve(true);
            const { batch, body } = takeBatch();
            const payload = { site, events: batch };
            let result;
            try { result = deliver(payload, body, beacon); } catch { result = false; }
            if (result && typeof result.then === 'function') {
                return result.then((ok) => finish(batch, ok, beacon), () => finish(batch, false, beacon));
            }
            return finish(batch, result, beacon);
        }

        function flush(opts) {
            const beacon = !!(opts && opts.beacon);
            if (timer != null) { clearTimer(timer); timer = null; }
            if (!enabled || isOptedOut(nav)) {
                if (queue.length) {
                    stats.dropped += queue.length;
                    queue = [];
                }
                return Promise.resolve(false);
            }
            if (!queue.length) return Promise.resolve(true);
            return drain(beacon);
        }

        function start() {
            if (!enabled || started || stopped) return client;
            started = true;
            currentPath = pagePath();
            left = false;
            routePerfStart = 0;
            visibleSince = isVisible() ? now() : null;
            measureScroll();
            wrapHistory();
            addListener(doc, 'scroll', measureScroll, { passive: true });
            addListener(doc, 'visibilitychange', () => {
                if (!started || stopped) return;
                if (isVisible()) {
                    if (visibleSince == null && !left) visibleSince = now();
                } else {
                    leavePage('hidden');
                    flush({ beacon: true });
                }
            });
            addListener(doc, 'click', onClick, true);
            addListener(doc, 'ov:boost:load', () => onRoute('boost'));
            addListener(win, 'pagehide', () => {
                if (!started || stopped) return;
                leavePage('pagehide');
                flush({ beacon: true });
            });
            addListener(win, 'popstate', () => onRoute('pop'));
            addListener(win, 'hashchange', () => onRoute('hash'));
            addListener(win, 'error', onError);
            addListener(win, 'unhandledrejection', onRejection);
            setupObservers();
            return client;
        }

        function stop() {
            if (stopped) return client;
            stopped = true;
            started = false;
            if (timer != null) { clearTimer(timer); timer = null; }
            for (const l of listeners) {
                try { l.target.removeEventListener(l.type, l.safe, l.capture); } catch { /* ignore */ }
            }
            listeners.length = 0;
            for (const w of historyWraps) {
                try {
                    if (w.hist.pushState === w.wrapPush) w.hist.pushState = w.origPush;
                    if (w.hist.replaceState === w.wrapReplace) w.hist.replaceState = w.origReplace;
                } catch { /* ignore */ }
            }
            historyWraps.length = 0;
            for (const po of observers) {
                try { if (typeof po.disconnect === 'function') po.disconnect(); } catch { /* ignore */ }
            }
            observers.length = 0;
            return client;
        }

        const client = {
            enabled,
            site,
            start,
            stop,
            track: (name, props) => recordEvent(name, props),
            flush,
            pending: () => queue.length,
            stats: () => ({ queued: stats.queued, sent: stats.sent, failed: stats.failed, dropped: stats.dropped, pending: queue.length }),
        };
        return client;
    }

    function init(options) {
        const c = create(options);
        return c.start();
    }

    const api = { create, init, sanitizePath, routeTemplate, redactText, sanitizeHost, sanitizeProps, isOptedOut, isOpenVibeHost, clsOf, inpOf };
    root.OVAnalytics = api;
    if (typeof module === 'object' && module && module.exports) module.exports = api;

    // Direct <script> use: only auto-start when an endpoint or transport was configured for the page.
    if (typeof document !== 'undefined' && !(typeof module === 'object' && module && module.exports)) {
        const script = document.currentScript || null;
        const auto = () => {
            if (root.OVAnalyticsEnabled === false) return;
            const endpoint = (script && typeof script.getAttribute === 'function' && script.getAttribute('data-endpoint')) || root.OVAnalyticsEndpoint || '';
            const transport = typeof root.OVAnalyticsTransport === 'function' ? root.OVAnalyticsTransport : null;
            if (!endpoint && !transport) return;
            const site = (script && typeof script.getAttribute === 'function' && script.getAttribute('data-site')) || '';
            const collector = init({ endpoint: endpoint || '', transport, site: site || undefined });
            if (collector.enabled) root.OVAnalyticsClient = collector;
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto, { once: true });
        else auto();
    }
})(typeof window !== 'undefined' ? window : globalThis);
