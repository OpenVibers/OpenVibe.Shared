'use strict';
// Shared browser network origin policy. Standalone classic scripts embed this same helper
// with scripts/build-network-origin.js, so no new required script tag or global fetch patch.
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
// Existing per-widget apiBase options already name Network. Remember an explicit
// non-production base on a local page for its other shared widgets (the HTML/global
// override, when present, always wins).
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
// The caller retains its existing unavailable/error behavior. No fetch occurs for a blocked URL.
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
module.exports = { ovIsLocalPage, ovNetworkUrl, ovConfigureNetwork, ovNetworkFetch, ovNetworkBeacon, ovNetworkAsset };
