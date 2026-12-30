'use strict';
/**
 * Server-side registry terms linker for every site (plan-link-graph-1218, shared consumer module).
 *
 * The registry lives on OpenVibe.Network (GET /api/v1/terms). One linker reads it with ETag/If-None-Match,
 * keeps the last good compiled matcher when a refresh gets 304, 5xx, a bad document or a timeout, and
 * refreshes in the background so link() never waits on the network. Call link() synchronously while
 * rendering; call version() for a cache key, refresh() for an explicit (test/manual) refresh, and close()
 * on shutdown.
 *
 *   const linker = createLinker({ url: 'https://openvibe.network/api/v1/terms', site: 'live' });
 *   const { html, mentions } = linker.link(html, { self: '/live', optOut: false, noindex: false, short: false });
 *   const ld = linker.jsonLd(mentions);
 *
 * link() returns the original html untouched for an opted-out, non-public or noindex page, before fetching
 * the registry. Within eligible prose it uses vec ov-terms' rules (first mention per section, density,
 * quotes/code/headings/authored links/data-ov-noterms/self skipped), keeps raw URLs and @handles verbatim,
 * and allows at most one link when `short` is set.
 */
const OVTerms = require('./ov-terms-server');
const crypto = require('node:crypto');

const DEFAULT_URL = 'https://openvibe.network/api/v1/terms';
const DEFAULT_TTL_MS = 5 * 60_000;
const DEFAULT_RETRY_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const MAX_TERMS = 10_000;
const MAX_ALIASES = 32;
const LIMITS = { id: 200, label: 300, url: 2048, summary: 2000, site: 200, kind: 80, sameAs: 2048, alias: 300 };

function endpointFor(input) {
    try {
        const raw = String(input == null ? DEFAULT_URL : input).trim();
        if (!raw) return null;
        const u = new URL(raw);
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
        if (!u.username && !u.password && !/\/api\/v1\/terms\/?$/.test(u.pathname)) {
            u.pathname = u.pathname.replace(/\/+$/, '') + '/api/v1/terms';
        } else {
            u.pathname = u.pathname.replace(/\/+$/, '');
        }
        u.search = '';
        u.hash = '';
        return u.href;
    } catch { return null; }
}

function headerOf(res, name) {
    const h = res && res.headers;
    if (!h) return null;
    if (typeof h.get === 'function') { try { return h.get(name); } catch { return null; } }
    const key = Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? h[key] : null;
}

function safeSameAs(value) {
    if (typeof value !== 'string' || !value || value.length > LIMITS.sameAs || /[\s"<>\\\x00-\u001f\u007f]/.test(value)) return null;
    try {
        const u = new URL(value);
        return u.protocol === 'https:' && u.hostname && !u.username && !u.password ? value : null;
    } catch { return null; }
}

function cleanTerm(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    if (typeof raw.id !== 'string' || !raw.id.trim() || raw.id.length > LIMITS.id) return null;
    if (typeof raw.label !== 'string' || !raw.label.trim() || raw.label.length > LIMITS.label) return null;
    if (typeof raw.url !== 'string' || !raw.url || raw.url.length > LIMITS.url) return null;
    const term = { id: raw.id, label: raw.label, url: raw.url };
    if (typeof raw.summary === 'string' && raw.summary.length <= LIMITS.summary) term.summary = raw.summary;
    if (typeof raw.site === 'string' && raw.site.length <= LIMITS.site) term.site = raw.site;
    if (typeof raw.kind === 'string' && raw.kind.length <= LIMITS.kind) term.kind = raw.kind;
    if (raw.bareStart === true) term.bareStart = true;
    if (raw.aliases != null) {
        if (!Array.isArray(raw.aliases) || raw.aliases.length > MAX_ALIASES) return null;
        const aliases = [];
        for (const alias of raw.aliases) {
            if (typeof alias !== 'string' || alias.length > LIMITS.alias) return null;
            aliases.push(alias);
        }
        term.aliases = aliases;
    }
    if (raw.sameAs != null && raw.sameAs !== '') {
        const sameAs = safeSameAs(raw.sameAs);
        if (sameAs) term.sameAs = sameAs;
    }
    return term;
}

function cleanTerms(rawTerms) {
    const terms = [];
    for (const raw of rawTerms) {
        const term = cleanTerm(raw);
        if (term) terms.push(term);
    }
    return terms;
}

function tooLarge(maxBytes) {
    return new Error(`terms registry answered more than ${maxBytes} bytes`);
}

/** Release a response body we are not going to read (or rejected before/after reading). */
async function releaseBody(res) {
    const body = res && res.body;
    if (!body) return;
    try {
        if (typeof body.cancel === 'function') { await body.cancel(); return; }
        if (typeof body.getReader === 'function') {
            const reader = body.getReader();
            try { await reader.cancel(); } catch { /* closed */ }
            try { reader.releaseLock(); } catch { /* released */ }
            return;
        }
        if (typeof body.destroy === 'function') body.destroy();
    } catch { /* already locked, closed or consumed */ }
}

async function readLimited(res, maxBytes, signal) {
    const declaredHeader = headerOf(res, 'content-length');
    const declared = declaredHeader == null || declaredHeader === '' ? NaN : Number(declaredHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
        await releaseBody(res);
        throw tooLarge(maxBytes);
    }
    const failLarge = () => tooLarge(maxBytes);
    if (res && res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const onAbort = () => { try { const p = reader.cancel(); if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* closed */ } };
        if (signal) {
            if (signal.aborted) onAbort();
            else signal.addEventListener('abort', onAbort, { once: true });
        }
        const chunks = [];
        let total = 0;
        try {
            for (;;) {
                if (signal && signal.aborted) throw new Error('aborted');
                const { done, value } = await reader.read();
                if (done) break;
                if (signal && signal.aborted) throw new Error('aborted');
                if (!value || !value.byteLength) continue;
                total += value.byteLength;
                if (total > maxBytes) {
                    try { await reader.cancel(); } catch { /* closed */ }
                    throw failLarge();
                }
                chunks.push(Buffer.from(value));
            }
            return Buffer.concat(chunks, total);
        } catch (err) {
            try { await reader.cancel(); } catch { /* closed */ }
            throw err;
        } finally {
            if (signal) signal.removeEventListener('abort', onAbort);
            try { reader.releaseLock(); } catch { /* released */ }
        }
    }
    // Node streams (node-fetch v2 and similar) have no getReader but are async-iterable: read them bounded too,
    // instead of buffering the whole body through arrayBuffer()/text() before the size check.
    if (res && res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
        const body = res.body;
        const iterator = body[Symbol.asyncIterator]();
        const stop = () => {
            try { const p = typeof iterator.return === 'function' ? iterator.return() : null; if (p && typeof p.catch === 'function') p.catch(() => {}); } catch { /* finished */ }
            try { if (typeof body.destroy === 'function') body.destroy(); } catch { /* destroyed */ }
        };
        if (signal) {
            if (signal.aborted) stop();
            else signal.addEventListener('abort', stop, { once: true });
        }
        const chunks = [];
        let total = 0;
        try {
            for (;;) {
                if (signal && signal.aborted) throw new Error('aborted');
                const { done, value } = await iterator.next();
                if (done) break;
                if (signal && signal.aborted) throw new Error('aborted');
                if (value == null) continue;
                const chunk = typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value);
                if (!chunk.length) continue;
                total += chunk.length;
                if (total > maxBytes) throw failLarge();
                chunks.push(chunk);
            }
            return Buffer.concat(chunks, total);
        } catch (err) {
            stop();
            throw err;
        } finally {
            if (signal) signal.removeEventListener('abort', stop);
        }
    }
    // Last resort for fetch stand-ins without any stream: these read the whole body first, then check the cap.
    if (res && typeof res.arrayBuffer === 'function') {
        const out = Buffer.from(await res.arrayBuffer());
        if (out.length > maxBytes) { await releaseBody(res); throw failLarge(); }
        return out;
    }
    if (res && typeof res.text === 'function') {
        const out = Buffer.from(String(await res.text()), 'utf8');
        if (out.length > maxBytes) { await releaseBody(res); throw failLarge(); }
        return out;
    }
    if (res && typeof res.json === 'function') {
        const body = await res.json();
        let raw;
        try { raw = JSON.stringify(body); } catch { raw = ''; }
        if (Buffer.byteLength(raw || '', 'utf8') > maxBytes) { await releaseBody(res); throw failLarge(); }
        return { body, raw };
    }
    await releaseBody(res);
    throw new Error('terms registry returned no readable body');
}

async function readJsonBounded(res, maxBytes, signal) {
    const out = await readLimited(res, maxBytes, signal);
    if (out && !Buffer.isBuffer(out)) return out;
    const raw = out.toString('utf8');
    let body;
    try { body = JSON.parse(raw); } catch { throw new Error('terms registry answered invalid JSON'); }
    return { body, raw };
}

async function fetchJson(fetchImpl, endpoint, headers, timeoutMs, controller, maxBytes) {
    let timer;
    let reason = '';
    let activeRes = null;
    let onAbort = null;
    const abort = new Promise((_, reject) => {
        onAbort = () => {
            if (activeRes) releaseBody(activeRes);
            reject(new Error(reason || 'aborted'));
        };
        if (controller.signal.aborted) onAbort();
        else controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    timer = setTimeout(() => {
        reason = `timed out after ${timeoutMs} ms`;
        try { controller.abort(); } catch { /* gone */ }
    }, timeoutMs);
    const work = (async () => {
        try {
            const res = await fetchImpl(endpoint, { method: 'GET', headers, redirect: 'manual', signal: controller.signal });
            activeRes = res;
            if (controller.signal.aborted) { await releaseBody(res); throw new Error(reason || 'aborted'); }
            if (!res) throw new Error('terms registry answered nothing');
            const status = res.status != null ? Number(res.status) : (res.ok === false ? 0 : 200);
            if (status === 304) { await releaseBody(res); return { status: 304, etag: headerOf(res, 'etag') }; }
            if (status !== 200 || res.ok === false) { await releaseBody(res); throw new Error(`terms registry answered ${status}`); }
            const parsed = await readJsonBounded(res, maxBytes, controller.signal);
            return { status: 200, etag: headerOf(res, 'etag'), ...parsed };
        } catch (err) {
            if (activeRes) await releaseBody(activeRes);
            throw err;
        }
    })();
    work.catch(() => { /* raced out; ignore late failure */ });
    try {
        return await Promise.race([work, abort]);
    } finally {
        clearTimeout(timer);
        if (onAbort) controller.signal.removeEventListener('abort', onAbort);
    }
}

// Raw URLs, root-relative links, bare hosts with a path, anchors and @handles are authored tokens, never term mentions.
// Every alternative that scans a run of word characters starts only at the beginning of that run (the lookbehinds),
// so a long unbroken run costs one pass instead of one pass per character. An opaque `scheme:` without `//` is
// protected only for known schemes, so prose such as `a:b` or `Connect:Wiki` keeps its links.
const OPAQUE_SCHEMES = 'mailto|tel|sms|urn|data|magnet|xmpp|geo|sip|sips|news|bitcoin|nostr|did|matrix|callto|fax|javascript|vbscript|blob|about';
const PROTECT = new RegExp([
    '(?<![A-Za-z0-9+.-])(?:[a-z][a-z0-9+.-]*:\\/\\/|(?:' + OPAQUE_SCHEMES + '):[^\\s/])[^\\s<>"\']+',
    '\\bwww\\.[^\\s<>"\']+',
    '(?<![A-Za-z0-9._~%-])(?:[a-z0-9-]+\\.)+[a-z]{2,}\\/[^\\s<>"\']*',
    '(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)+',
    '(?<![A-Za-z0-9._~%-])(?:[A-Za-z0-9._~%-]+\\/)+[A-Za-z0-9._~%-]+(?:[?#][^\\s<>"\']*)?',
    '(?<![\\w&])#[A-Za-z0-9_][A-Za-z0-9_.-]*',
    '(?<![<\\w])\\/{1,2}[A-Za-z0-9._~%-]+(?:\\/[A-Za-z0-9._~%-]+)*(?:[?#][^\\s<>"\']*)?',
    '@[A-Za-z0-9_][A-Za-z0-9_.-]*',
].join('|'), 'gi');
// `Connect/Wiki`, `and/or`: two plain words around one slash are prose, not a path. A lowercase directory before a
// capitalised name (`docs/Connect`) still reads as a path and stays protected.
const PROSE_PAIR = /^([A-Za-z]+(?:-[A-Za-z]+)*)\/([A-Za-z]+(?:-[A-Za-z]+)*)$/;
function prosePair(token) {
    const m = PROSE_PAIR.exec(token);
    return !!m && !(/^[a-z]/.test(m[1]) && /^[A-Z]/.test(m[2]));
}
// Above ov-terms' own input bound nothing is linked anyway; return before masking so no pattern runs on it.
const MAX_INPUT = 500_000;
function trailingPunctuation(token) {
    const trail = /[.,;:!?…“”‘’»)\]}]$/.exec(token);
    if (!trail) return null;
    let i = token.length - trail[0].length;
    while (i > 0 && /[.,;:!?…“”‘’»)\]}]/.test(token[i - 1])) i--;
    return token.slice(0, i);
}
function maskHtml(src) {
    const originals = new Map();
    const byToken = new Map();
    const present = new Set(src);
    let next = 0xE000;
    let exhausted = false;
    const alloc = (text) => {
        if (byToken.has(text)) return byToken.get(text);
        while (next <= 0xF8FF) {
            const ch = String.fromCharCode(next++);
            if (present.has(ch) || originals.has(ch)) continue;
            originals.set(ch, text);
            byToken.set(text, ch);
            return ch;
        }
        exhausted = true;
        return text;
    };
    const maskToken = (m) => {
        const head = trailingPunctuation(m);
        const body = head == null ? m : head;
        if (prosePair(body)) return m;
        if (head == null) return alloc(m);
        const trail = m.slice(head.length);
        return (head ? alloc(head) : '') + trail;
    };
    const maskChunk = (text) => (exhausted ? text : text.replace(PROTECT, maskToken));
    let out = '', i = 0;
    while (i < src.length) {
        if (src.startsWith('<!--', i)) {
            const end = src.indexOf('-->', i + 4);
            if (end < 0) return { html: src, originals: new Map(), complete: false };
            out += src.slice(i, end + 3);
            i = end + 3;
            continue;
        }
        if (src[i] === '<' && /[A-Za-z!/?]/.test(src[i + 1] || '')) {
            let j = i + 1, quote = '';
            while (j < src.length) {
                const c = src[j];
                if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') { j++; break; }
                j++;
            }
            if (j <= src.length && src[j - 1] === '>') { out += src.slice(i, j); i = j; continue; }
            // An unterminated tag: rescanning from every later '<' would be quadratic, and the fragment is not
            // well-formed HTML anyway, so it is left untouched.
            return { html: src, originals: new Map(), complete: false };
        }
        let j = i + 1;
        while (j < src.length) {
            const k = src.indexOf('<', j);
            if (k < 0) { j = src.length; break; }
            if (/[A-Za-z!/?]/.test(src[k + 1] || '')) { j = k; break; }
            j = k + 1;
        }
        out += maskChunk(src.slice(i, j));
        i = j;
    }
    if (exhausted) return { html: src, originals: new Map(), complete: false };
    return { html: out, originals, complete: true };
}
function restoreHtml(html, originals) {
    if (!originals || !originals.size) return html;
    return html.replace(/[\uE000-\uF8FF]/g, (ch) => (originals.has(ch) ? originals.get(ch) : ch));
}

function linkOptions(options = {}) {
    const value = (v) => (typeof v === 'function' ? !!v() : !!v);
    try {
        if (value(options.optOut) || value(options.noindex) || options.public === false || options.isPublic === false ||
            options.nonPublic === true || (options.visibility != null && String(options.visibility).toLowerCase() !== 'public')) return true;
        if (options.self && typeof options.self === 'object' && !Array.isArray(options.self)) {
            const s = options.self;
            if (s.public === false || s.isPublic === false || s.nonPublic === true || value(s.optOut) || value(s.noindex) ||
                (s.visibility != null && String(s.visibility).toLowerCase() !== 'public')) return true;
        }
    } catch { return true; }
    return false;
}

function contentFingerprint(canon) {
    return crypto.createHash('sha256').update(String(canon), 'utf8').digest('base64url').slice(0, 12);
}

/** The accepted terms in one fixed spelling (cleanTerm fixes key order), so whitespace, key order or dropped
 *  fields in the registry's JSON do not change the page-cache key or force a recompile. */
function canonicalTerms(terms) {
    return JSON.stringify(terms);
}

function createLinker({
    url = DEFAULT_URL, site = 'shared', fetch: fetchOption, fetchImpl: fetchAlias,
    log = console, drill = false, ttlMs = DEFAULT_TTL_MS, retryMs = DEFAULT_RETRY_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES, now = Date.now,
} = {}) {
    const endpoint = endpointFor(url);
    const fetchImpl = fetchOption || fetchAlias || globalThis.fetch;
    const label = String(site || 'shared').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) || 'shared';
    const userAgent = `OpenVibe.${label} terms-linker`;
    let cache = null;       // { version, etag, canon, base, key, matcher, fetchedAt }
    let pending = null;
    let inFlight = null;
    let failedAt = null;
    let closed = false;
    let compilations = 0;
    const seen = new Map();  // version/ETag base → first content fingerprint keyed under that base

    const isDrill = () => (typeof drill === 'function' ? !!drill() : !!drill);
    const warn = (message) => { try { if (log && typeof log.warn === 'function') log.warn(message); } catch { /* logging never breaks a page */ } };
    const isFresh = () => !!cache && now() - cache.fetchedAt < ttlMs;
    /** Page-cache key: the registry version/ETag, plus a content fingerprint when that base names different content. */
    function keyFor(version, etag, canon) {
        const fp = contentFingerprint(canon);
        const base = version || etag || '';
        if (!base) return `sha:${fp}`;
        const first = seen.get(base);
        if (first == null) {
            seen.set(base, fp);
            if (seen.size > 500) seen.delete(seen.keys().next().value);
            return base;
        }
        return first === fp ? base : `${base}:${fp}`;
    }

    function startRefresh() {
        if (closed || isDrill() || !endpoint || typeof fetchImpl !== 'function') return Promise.resolve(null);
        if (pending) return pending;
        const controller = new AbortController();
        inFlight = controller;
        const headers = { Accept: 'application/json', 'User-Agent': userAgent };
        if (cache && cache.etag) headers['If-None-Match'] = cache.etag;
        let p;
        p = (async () => {
            try {
                const res = await fetchJson(fetchImpl, endpoint, headers, timeoutMs, controller, maxBytes);
                if (res.status === 304) {
                    if (!cache) throw new Error('terms registry answered 304 without a cached copy');
                    if (res.etag) cache.etag = res.etag;
                    cache.base = cache.version || cache.etag || '';
                    cache.key = keyFor(cache.version, cache.etag, cache.canon);
                    cache.fetchedAt = now();
                    failedAt = null;
                    return cache.matcher;
                }
                const doc = res.body;
                if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !Array.isArray(doc.terms) || doc.terms.length > MAX_TERMS) {
                    throw new Error('terms registry answered an unexpected document');
                }
                if (typeof doc.count !== 'number' || !Number.isInteger(doc.count) || doc.count < 0 || doc.count !== doc.terms.length) {
                    throw new Error('terms registry answered a partial or count-mismatched document');
                }
                const version = doc.version == null ? '' : String(doc.version).slice(0, LIMITS.id);
                const etag = res.etag || null;
                const cleaned = cleanTerms(doc.terms);
                if (cleaned.length === 0 && doc.count > 0) {
                    throw new Error('terms registry answered no usable terms');
                }
                const canon = canonicalTerms(cleaned);
                if (cache && cache.version === version && version && cache.canon === canon) {
                    cache.etag = etag || cache.etag;
                    cache.fetchedAt = now();
                    failedAt = null;
                    return cache.matcher;
                }
                const matcher = OVTerms.compile(cleaned, { version: version || null });
                compilations++;
                // compile() drops terms cleanTerm() keeps (a non-HTTPS/non-root-relative url, a too-short
                // name): a non-empty registry that compiles to nothing is a bad deploy, never an empty list.
                if (!matcher || (!matcher.size && doc.count > 0)) {
                    throw new Error('terms registry answered no usable terms');
                }
                cache = { version, etag, canon, base: version || etag || '', key: keyFor(version, etag, canon), matcher, fetchedAt: now() };
                failedAt = null;
                return matcher;
            } catch (err) {
                if (closed) return null;
                failedAt = now();
                if (!cache) warn(`[terms:${label}] registry unavailable: ${err && err.message ? err.message : err}`);
                else warn(`[terms:${label}] registry refresh failed, keeping the last good copy: ${err && err.message ? err.message : err}`);
                return cache ? cache.matcher : null;
            } finally {
                if (inFlight === controller) inFlight = null;
                if (pending === p) pending = null;
            }
        })();
        pending = p;
        return p;
    }

    function maybeRefresh() {
        if (closed || isDrill() || !endpoint || pending) return;
        if (isFresh()) return;
        if (failedAt != null && now() - failedAt < retryMs) return;
        startRefresh().catch(() => { /* handled inside */ });
    }

    function version() {
        maybeRefresh();
        return cache ? cache.key || '' : '';
    }

    function refresh() {
        if (pending) return pending;
        return startRefresh();
    }

    function link(html, options = {}) {
        const src = String(html == null ? '' : html);
        if (!src || src.length > MAX_INPUT || linkOptions(options)) return { html: src, mentions: [] };
        maybeRefresh();
        if (!cache || !cache.matcher || !cache.matcher.size) return { html: src, mentions: [] };
        try {
            const masked = maskHtml(src);
            if (!masked.complete) return { html: src, mentions: [] };
            const result = OVTerms.linkHtml(masked.html, {
                matcher: cache.matcher,
                self: options.self == null ? null : options.self,
                density: options.short ? Infinity : (options.density == null ? 60 : options.density),
                sectionTag: options.sectionTag,
            });
            return { html: restoreHtml(result.html, masked.originals), mentions: result.mentions };
        } catch {
            return { html: src, mentions: [] };
        }
    }

    function jsonLd(mentions) {
        return OVTerms.jsonLd(Array.isArray(mentions) ? mentions : []).map((item) => {
            if (item && item.sameAs != null && !safeSameAs(item.sameAs)) delete item.sameAs;
            return item;
        });
    }

    function close() {
        if (closed) return;
        closed = true;
        const controller = inFlight;
        inFlight = null;
        pending = null;
        if (controller) { try { controller.abort(); } catch { /* gone */ } }
    }

    function state() {
        return {
            version: cache ? cache.version : '',
            key: cache ? cache.key : '',
            etag: cache ? cache.etag : null,
            hasMatcher: !!(cache && cache.matcher && cache.matcher.size),
            fetchedAt: cache ? cache.fetchedAt : null,
            failedAt,
            pending: !!pending,
            closed,
            compiles: compilations,
        };
    }

    return { link, jsonLd, version, refresh, close, state, matcher: () => (cache ? cache.matcher : null), endpoint };
}

module.exports = { createLinker, endpointFor, safeSameAs, cleanTerm };
