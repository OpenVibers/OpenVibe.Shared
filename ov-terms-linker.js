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

function readLimited(res, maxBytes) {
    const declared = Number(headerOf(res, 'content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) return Promise.reject(new Error(`terms registry answered more than ${maxBytes} bytes`));
    const tooLarge = () => new Error(`terms registry answered more than ${maxBytes} bytes`);
    if (res && res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const chunks = []; let total = 0;
        const read = (async () => {
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (!value || !value.byteLength) continue;
                    total += value.byteLength;
                    if (total > maxBytes) { try { await reader.cancel(); } catch { /* closed */ } throw tooLarge(); }
                    chunks.push(Buffer.from(value));
                }
            } finally { try { reader.releaseLock(); } catch { /* released */ } }
        })();
        return read.then(() => Buffer.concat(chunks, total));
    }
    if (res && typeof res.arrayBuffer === 'function') {
        return res.arrayBuffer().then((buf) => {
            const out = Buffer.from(buf);
            if (out.length > maxBytes) throw tooLarge();
            return out;
        });
    }
    if (res && typeof res.text === 'function') {
        return res.text().then((text) => {
            const buf = Buffer.from(String(text), 'utf8');
            if (buf.length > maxBytes) throw tooLarge();
            return buf;
        });
    }
    if (res && typeof res.json === 'function') return res.json().then((body) => ({ body }));
    return Promise.reject(new Error('terms registry returned no readable body'));
}

async function readJsonBounded(res, maxBytes) {
    const out = await readLimited(res, maxBytes);
    if (out && !Buffer.isBuffer(out)) return out;
    const raw = out.toString('utf8');
    let body;
    try { body = JSON.parse(raw); } catch { throw new Error('terms registry answered invalid JSON'); }
    return { body, raw };
}

async function fetchJson(fetchImpl, endpoint, headers, timeoutMs, controller, maxBytes) {
    let timer;
    let reason = '';
    const abort = new Promise((_, reject) => {
        const onAbort = () => reject(new Error(reason || 'aborted'));
        if (controller.signal.aborted) onAbort();
        else controller.signal.addEventListener('abort', onAbort, { once: true });
    });
    timer = setTimeout(() => {
        reason = `timed out after ${timeoutMs} ms`;
        try { controller.abort(); } catch { /* gone */ }
    }, timeoutMs);
    const work = (async () => {
        const res = await fetchImpl(endpoint, { method: 'GET', headers, redirect: 'manual', signal: controller.signal });
        if (!res) throw new Error('terms registry answered nothing');
        const status = res.status != null ? Number(res.status) : (res.ok === false ? 0 : 200);
        if (status === 304) return { status: 304, etag: headerOf(res, 'etag') };
        if (status !== 200 || res.ok === false) throw new Error(`terms registry answered ${status}`);
        const parsed = await readJsonBounded(res, maxBytes);
        return { status: 200, etag: headerOf(res, 'etag'), ...parsed };
    })();
    work.catch(() => { /* raced out; ignore late failure */ });
    try {
        return await Promise.race([work, abort]);
    } finally {
        clearTimeout(timer);
    }
}

// Raw URLs, root-relative links and @handles are authored tokens, never term mentions.
const PROTECT = /(?:[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\bmailto:)[^\s<>"']+|(?<![<\w])\/{1,2}[A-Za-z0-9._~%\-]+(?:\/[A-Za-z0-9._~%\-]+)*(?:[?#][^\s<>"']*)?|@[A-Za-z0-9_][A-Za-z0-9_.-]*/gi;
function maskHtml(src) {
    const originals = new Map();
    let next = 0xE000;
    const alloc = (text) => {
        while (next <= 0xF8FF && (src.includes(String.fromCharCode(next)) || originals.has(String.fromCharCode(next)))) next++;
        if (next > 0xF8FF) return text;
        const ch = String.fromCharCode(next++);
        originals.set(ch, text);
        return ch;
    };
    const maskChunk = (text) => text.replace(PROTECT, (m) => alloc(m));
    let out = '', i = 0;
    while (i < src.length) {
        if (src[i] === '<' && /[A-Za-z!/?]/.test(src[i + 1] || '')) {
            let j = i + 1, quote = '';
            while (j < src.length) {
                const c = src[j];
                if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') { j++; break; }
                j++;
            }
            if (j <= src.length && src[j - 1] === '>') { out += src.slice(i, j); i = j; continue; }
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
    return { html: out, originals };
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

function createLinker({
    url = DEFAULT_URL, site = 'shared', fetch: fetchOption, fetchImpl: fetchAlias,
    log = console, drill = false, ttlMs = DEFAULT_TTL_MS, retryMs = DEFAULT_RETRY_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS, maxBytes = DEFAULT_MAX_BYTES, now = Date.now,
} = {}) {
    const endpoint = endpointFor(url);
    const fetchImpl = fetchOption || fetchAlias || globalThis.fetch;
    const label = String(site || 'shared').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) || 'shared';
    const userAgent = `OpenVibe.${label} terms-linker`;
    let cache = null;       // { version, etag, raw, matcher, fetchedAt }
    let pending = null;
    let inFlight = null;
    let failedAt = null;
    let closed = false;
    let compilations = 0;

    const isDrill = () => (typeof drill === 'function' ? !!drill() : !!drill);
    const warn = (message) => { try { if (log && typeof log.warn === 'function') log.warn(message); } catch { /* logging never breaks a page */ } };
    const isFresh = () => !!cache && now() - cache.fetchedAt < ttlMs;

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
                    cache.fetchedAt = now();
                    failedAt = null;
                    return cache.matcher;
                }
                const doc = res.body;
                if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !Array.isArray(doc.terms) || doc.terms.length > MAX_TERMS) {
                    throw new Error('terms registry answered an unexpected document');
                }
                const version = doc.version == null ? '' : String(doc.version).slice(0, LIMITS.id);
                const raw = res.raw != null ? res.raw : JSON.stringify(doc);
                const etag = res.etag || null;
                if (cache && cache.version === version && version && cache.raw === raw) {
                    cache.etag = etag || cache.etag;
                    cache.fetchedAt = now();
                    failedAt = null;
                    return cache.matcher;
                }
                const matcher = OVTerms.compile(cleanTerms(doc.terms), { version: version || null });
                compilations++;
                cache = { version, etag, raw, matcher, fetchedAt: now() };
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
        return cache ? cache.version || cache.etag || '' : '';
    }

    function refresh() {
        if (pending) return pending;
        return startRefresh();
    }

    function link(html, options = {}) {
        const src = String(html == null ? '' : html);
        if (!src || linkOptions(options)) return { html: src, mentions: [] };
        maybeRefresh();
        if (!cache || !cache.matcher || !cache.matcher.size) return { html: src, mentions: [] };
        try {
            const masked = maskHtml(src);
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
