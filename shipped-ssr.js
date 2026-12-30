'use strict';
/**
 * openvibe-shared/shipped-ssr: the shipped list drawn on the server, so a reader without scripts and a crawler read
 * the changes instead of an empty box (the owner, 12-27: nothing only in scripts).
 *
 * shipped.js draws the full log in the browser (grouping, filters, "Load more") from the network changelog:
 * GET https://openvibe.network/api/v1/changelog. This module keeps the newest answer for one service in memory, refreshed
 * in the background at most once a minute, and prints its rows in the markup shipped.css styles. The browser file
 * replaces what the server printed when it runs. A failed or missing answer prints nothing and leaves the page as it was:
 * a page never waits for the feed, and a site that never shows a shipped list never asks for it.
 *
 *   const ssr = require('openvibe-shared/shipped-ssr');
 *   ssr.snapshot('wiki');                                   // the cached answer ({ entries, latest_post }) or null; refreshes in the background
 *   ssr.listHtml(data, { limit: 5, more: '/updates' });     // the home page's short list
 *   ssr.logHtml(data, { showSite: false });                 // the updates page's log, by day
 *   ssr.styleHtml(rev);                                     // their stylesheet, /shared/shipped.css by its hash
 */
const { isSwitchedOff } = require('./shipped');
const API_PATH = '/api/v1/changelog';
const NETWORK = 'https://openvibe.network';
const REFRESH_MS = 60_000;
const KINDS = { new: 'New', better: 'Improved', fixed: 'Fixed' };
// "Pin Shared to 4.547.0", "Pin openvibe-sdk v0.512.0": a pin, one library, a version and nothing else.
const PIN_LINE = /^pin\s+(?:openvibe[-.\s])?(?:shared|sdk|contracts|publishing|sw|codes-cli)(?:\s+library)?\s+(?:(?:to|at)\s+)?v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?(?:\s*\(was\s+v?\d+\.\d+\.\d+\))?$/i;
// The bump pin-bump.js opens ("openvibe-shared v4.1.0 (was v4.0.0) (#34)"): housekeeping, as shipped.js reads it. A
// change that only starts with "Pin Shared" ("Pin Shared tabs while reading") is a feature, shown and never folded.
const PIN_BUMP = /^openvibe-[a-z][a-z0-9-]* v\d+\.\d+\.\d+ \(was v\d+\.\d+\.\d+\)/;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, lo, hi, d) => { const v = parseInt(n, 10); return Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : d; };
const safeUrl = (u) => (/^https:\/\//.test(String(u || '')) ? String(u) : null);
const localHref = (u) => { const s = String(u || ''); return /^\/(?!\/)/.test(s) || /^https:\/\//.test(s) ? s : null; };
let siteNames = null;
/** A service's display name, from the public directory the footer prints (no second list). */
function siteName(id) {
    if (!siteNames) {
        siteNames = new Map();
        try { for (const s of require('./crawl-sites.json').sites || []) if (s && s.id && s.name) siteNames.set(String(s.id), String(s.name)); } catch { /* no directory */ }
    }
    const known = siteNames.get(String(id || ''));
    if (known) return known;
    return String(id || '').replace(/(^|-)([a-z])/g, (m, d, c) => (d ? ' ' : '') + c.toUpperCase());
}

function words(e) {
    const plain = typeof (e && e.plain) === 'string' ? e.plain.trim() : '';
    return plain || String((e && e.subject) || '').replace(/\s*\(#\d+\)\s*$/, '').trim();
}
function versionLine(title) {
    const s = String(title || '').trim().replace(/(?:\s*\(#\d+\))+$/, '').replace(/\s*:$/, '');
    return /^openvibe-[a-z][a-z0-9-]*\s+v?\d+\.\d+\.\d+\s*\(was\s+v?\d+\.\d+\.\d+\)/i.test(s)
        || /^release\s+v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/i.test(s)
        || /^merge (?:remote-tracking )?branch\b/i.test(s)
        || PIN_LINE.test(s);
}
// The subject without a leading "Tips: " that names the entry's own site, as shipped.js reads it: "Tips: Pin openvibe-sdk
// v0.512.0" is a library bump too.
const squash = (x) => String(x || '').replace(/[\s.-]/g, '').toLowerCase();
function plainSubject(e) {
    const s = String((e && e.subject) || '').replace(/\s*\(#\d+\)\s*$/, '').trim();
    const m = /^([A-Za-z][\w .-]{0,24}):\s+(.+)$/.exec(s);
    if (!m || !e) return s;
    const p = squash(m[1]).replace(/^openvibe/, '');
    return p && (p === squash(e.service) || p === squash(siteName(e.service))) ? m[2].charAt(0).toUpperCase() + m[2].slice(1) : s;
}
function isHousekeeping(e) { return Boolean(e && (e.kind === 'internal' || PIN_BUMP.test(String(e.subject || '')) || isSwitchedOff(e))); }
/** The changes a visitor is shown in the short list: real changes only, never a library bump or a version line. */
function forVisitors(entries, n) {
    return (Array.isArray(entries) ? entries : []).filter((e) => e && words(e) && !isHousekeeping(e)
        && !versionLine(plainSubject(e)) && !versionLine(e.plain)).slice(0, n);
}
function kindTag(e) {
    const k = KINDS[e && e.kind];
    return k && e.kind !== 'better' ? '<span class="ov-shipped-kind is-' + esc(e.kind) + '">' + k + '</span>' : '';
}
function areas(e, n) {
    const list = Array.isArray(e && e.areas) ? e.areas.filter((a) => typeof a === 'string' && a).slice(0, n) : [];
    return list.length ? '<span class="ov-shipped-areas">' + list.map((a) => '<span>' + esc(a) + '</span>').join('') + '</span>' : '';
}
function ago(iso, now) {
    const t = Date.parse(iso);
    if (!t) return '';
    const s = Math.max(0, (now - t) / 1000);
    if (s < 45) return 'just now';
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + 'm ago';
    if (s < 86400) return Math.round(s / 3600) + 'h ago';
    if (s < 86400 * 45) return Math.round(s / 86400) + 'd ago';
    return Math.round(s / (86400 * 30)) + 'mo ago';
}
// UTC on purpose: the same page reads the same on every server, whatever its timezone.
const dayOf = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }); };
const hhmm = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }) + ' UTC'; };
// ── the cached answer ────────────────────────────────────────────────────────
const cache = new Map();   // "base|service" -> { at, data, pending }
const keyOf = (service, base) => String(base).replace(/\/+$/, '') + '|' + String(service || '');

/**
 * Fetch the newest answer for one service (or the whole network without one) and keep it. Never rejects; an answer that
 * is not a changelog keeps whatever was cached before. At most one request per service is in flight.
 */
function refresh(service, { base = NETWORK, fetch: fetchImpl, timeoutMs = 5000, limit = 50, now = Date.now } = {}) {
    const base0 = String(base).replace(/\/+$/, '');
    const key = keyOf(service, base0);
    const hit = cache.get(key);
    if (hit && hit.pending) return hit.pending;
    const transport = typeof fetchImpl === 'function' ? fetchImpl : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!transport) return Promise.resolve(null);
    const url = new URL(API_PATH, base0 + '/');
    if (service) url.searchParams.set('service', String(service));
    url.searchParams.set('limit', String(clamp(limit, 1, 100, 50)));
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    if (timer && typeof timer.unref === 'function') timer.unref();
    const keep = (data) => { cache.set(key, { at: now(), data, pending: null }); return data; };
    const pending = Promise.resolve()
        .then(() => transport(url.toString(), { headers: { Accept: 'application/json' }, ...(ctl ? { signal: ctl.signal } : {}) }))
        .then((res) => (res && res.ok ? res.json() : null))
        .then((json) => {
            const ok = json && Array.isArray(json.entries)
                ? { entries: json.entries.filter((e) => e && typeof e === 'object' && words(e) && e.deployed_at), latest_post: json.latest_post || null }
                : null;
            return keep(ok || (hit ? hit.data : null));
        })
        .catch(() => keep(hit ? hit.data : null))
        .finally(() => { if (timer) clearTimeout(timer); });
    cache.set(key, { at: hit ? hit.at : 0, data: hit ? hit.data : null, pending });
    return pending;
}
/** A process that must not ask the network: a test, or a restore drill (each service has its own switch, so the name's end counts). */
function quiet(env = process.env) {
    if (Object.keys(env).some((k) => /(^|_)DRILL$/.test(k) && /^(1|true|on|yes)$/i.test(String(env[k]).trim()))) return true;
    return env.NODE_ENV === 'test' && env.OV_SHIPPED_SSR !== '1';
}
/**
 * The cached answer for one service ({ entries, latest_post }) or null, and a background refresh when it is older than a
 * minute. Nothing here waits: a page renders at once with what is known. 'off' (a test process, NODE_ENV=test, or a
 * restore drill: any <SERVICE>_DRILL or OV_DRILL that is on) never asks the network; a caller that wants the rows
 * passes its own 'items' to frame.shipped / frame.updatesBody.
 */
function snapshot(service, { base = NETWORK, off = quiet(), refreshMs = REFRESH_MS, now = Date.now, ...rest } = {}) {
    const key = keyOf(service, base);
    const hit = cache.get(key);
    if (off) return hit && hit.data ? hit.data : null;
    if ((!hit || now() - hit.at >= refreshMs) && !(hit && hit.pending)) refresh(service, { base, now, ...rest }).catch(() => {});
    return hit && hit.data ? hit.data : null;
}

// ── the markup shipped.css styles ────────────────────────────────────────────
const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14" style="margin-left:5px;vertical-align:-2px"><path d="M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3"/></svg>';
/**
 * The rows' stylesheet, printed beside the box and never inside it: shipped.js empties the box when it redraws it, and
 * finds this link by id instead of adding its own, so a link inside the box would leave the redrawn rows unstyled.
 * Same origin on purpose (every site serves this package at /shared): a site on csp.js's default style-src 'self' loads it.
 */
const styleHtml = (rev) => (rev ? '<link id="ov-shipped-style" rel="stylesheet" href="/shared/shipped.css?v=' + esc(rev) + '">' : '');
/** The home page's short list (the browser file's list view, in HTML). '' when there is nothing a visitor is shown. */
function listHtml(data, { limit = 5, showSite = false, more = '', title = '', now = Date.now() } = {}) {
    const entries = forVisitors(data && data.entries, clamp(limit, 1, 20, 5));
    if (!entries.length) return '';
    const rows = entries.map((e) => {
        const href = safeUrl(e.url);
        const text = words(e);
        const subject = href
            ? '<a class="ov-shipped-subject' + (e.major ? ' ov-shipped-major' : '') + '" href="' + esc(href) + '" rel="noopener" target="_blank" title="' + esc(e.subject || text) + '">' + esc(text) + '</a>'
            : '<span class="ov-shipped-subject' + (e.major ? ' ov-shipped-major' : '') + '">' + esc(text) + '</span>';
        return '<li class="ov-shipped-row">' + kindTag(e)
            + (showSite ? '<span class="ov-shipped-site">' + esc(siteName(e.service)) + '</span>' : '')
            + subject + areas(e, 2) + '<time datetime="' + esc(e.deployed_at) + '">' + esc(ago(e.deployed_at, now)) + '</time></li>';
    }).join('');
    const links = [];
    const moreHref = localHref(more);
    if (moreHref) links.push('<a href="' + esc(moreHref) + '">All updates' + ARROW + '</a>');
    const post = data && data.latest_post && safeUrl(data.latest_post.url) ? data.latest_post : null;
    if (post) links.push('<a class="ov-shipped-notes" href="' + esc(post.url) + '">Patch notes: ' + esc(String(post.title || 'latest').replace(/^Patch notes:\s*/, '')) + ARROW + '</a>');
    return '<div class="ov-shipped" data-ov-ssr>' + (title ? '<h3>' + esc(title) + '</h3>' : '')
        + '<ul class="ov-shipped-rows">' + rows + '</ul>'
        + (links.length ? '<div class="ov-shipped-links">' + links.join('') + '</div>' : '') + '</div>';
}
function entryHtml(e, showSite) {
    const sha = String(e.sha || '');
    const repo = String(e.repo || '').split('/').pop();
    const href = repo && /^[A-Za-z0-9_.-]+$/.test(repo) && /^[0-9a-f]{7,40}$/i.test(sha)
        ? 'https://git.openvibe.codes/OpenVibers/' + repo + '/commit/' + sha : safeUrl(e.url);
    const short = esc(e.short || sha.slice(0, 7));
    const hash = href ? '<a class="ov-shipped-hash" href="' + esc(href) + '" target="_blank" rel="noopener" title="The change on OpenVibers Git">' + short + '</a>' : '<span class="ov-shipped-hash">' + short + '</span>';
    const text = words(e);
    const author = e.author && e.author !== 'OpenVibers' ? esc(e.author) + ' · ' : '';
    return '<div class="ov-shipped-entry"' + (e.kind ? ' data-kind="' + esc(e.kind) + '"' : '') + '>' + hash
        + (showSite ? '<span class="ov-shipped-site">' + esc(siteName(e.service)) + '</span>' : '')
        + '<span class="ov-shipped-text' + (e.major ? ' ov-shipped-major' : '') + '" title="' + esc(e.subject || text) + '">' + kindTag(e) + esc(text) + areas(e, 2) + '</span>'
        + '<span class="ov-shipped-meta">' + author + '<time datetime="' + esc(e.deployed_at) + '">' + esc(hhmm(e.deployed_at)) + '</time></span></div>';
}

/**
 * The updates page's log: the changes by day, newest first, housekeeping folded as the browser file folds it. '' when empty.
 * It is printed before the [data-ov-shipped="log"] box, not inside it (a caller that cuts that box out keeps whole markup),
 * and shipped.js removes it once its own log has loaded.
 */
function logHtml(data, { showSite = false } = {}) {
    const entries = (Array.isArray(data && data.entries) ? data.entries : []).filter((e) => e && words(e) && !isSwitchedOff(e) && e.deployed_at && dayOf(e.deployed_at));
    if (!entries.length) return '';
    const days = [];
    let current = null;
    for (const e of entries) {
        const d = dayOf(e.deployed_at);
        if (!current || current.day !== d) { current = { day: d, shown: [], house: [] }; days.push(current); }
        (isHousekeeping(e) ? current.house : current.shown).push(e);
    }
    const body = days.map((d) => {
        const n = d.house.length;
        return '<section class="ov-shipped-day" data-day="' + esc(d.day) + '"><h3>' + esc(d.day) + '</h3>'
            + '<div class="ov-shipped-entries">' + d.shown.map((e) => entryHtml(e, showSite)).join('') + '</div>'
            + (n ? '<details class="ov-shipped-house"><summary>' + n + ' housekeeping ' + (n === 1 ? 'change' : 'changes') + ' (library updates and internal work)</summary><div class="ov-shipped-entries">' + d.house.map((e) => entryHtml(e, showSite)).join('') + '</div></details>' : '')
            + '</section>';
    }).join('');
    return '<div class="ov-shipped-days" data-ov-ssr="log" style="display:flex;flex-direction:column;gap:24px;min-width:0">' + body + '</div>';
}

module.exports = { snapshot, refresh, quiet, listHtml, logHtml, styleHtml, forVisitors, words, siteName, REFRESH_MS, API_PATH };
