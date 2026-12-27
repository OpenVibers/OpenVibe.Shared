'use strict';
// Shared browser Network policy; a harness opts in before the scripts load.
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
module.exports = { ovNetworkQuiet, ovNetworkNamed, ovNetworkBase, ovNetworkUrl, ovConfigureNetwork, ovNetworkFetch, ovNetworkBeacon, ovNetworkAsset };
