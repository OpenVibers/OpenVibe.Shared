'use strict';
// Request lockdown + bandwidth budgets on agent surfaces (plan-agent-web item 14, Shared slice).
//
// Waste control without blocking bots: on the agent surfaces only — the well-known files, Markdown
// twins (named `.md`, `?format=markdown`, or Accept-negotiated the way the host's own mount
// negotiates), the search endpoint (GET/HEAD/QUERY), and any extra
// surfaces the host declares via `routes` (matched on a path boundary at the mount point, so a
// declared '/api/agent' locks its subtree inside a sub-router but never the sibling '/api/agents') —
// a wrong method or a bloated parameter list is refused before the agent response is written.
// Declared surfaces are gated immediately; a page twin is gated only when the agent layer
// confirms it can serve that representation, before rendering where the host supplies its
// side-effect-free classifier. Named, query and negotiated variants share
// their canonical route's byte budget; distinct canonical routes get separate fixed windows.
// Ordinary API routes are not this middleware's business: never locked, never metered, whatever
// Accept or query they carry. A bucket is a verified identity (the host's `key(req)` when it
// returns one, else the viewer/actor its auth middleware verified) — an unverified Authorization
// header, or a key extractor with nothing to say, falls back to the anonymous IP bucket. An
// exhausted budget answers 429 with Retry-After; verified agents and crawlers share the same
// generous buckets, so bulk anonymous scrapers hit the budget first and nobody is singled out by
// user-agent. Counting is accepted body bytes only: a write/end counts when its callback reports
// success, HEAD and bodyless (204/304) answers count nothing, and a response still streaming when
// its window rolls charges the CURRENT window, not the retired one. State is per-process memory
// (a waste brake, not a quota ledger): expired buckets sweep on a throttle as the map grows and a
// hard cap evicts oldest-first, so live state stays bounded.
const { READ_METHODS, mayHaveTwin, requestUrl, mcpPath, twinRequest, TWIN_LIMIT } = require('./agent-routing');

const MAX_BUCKETS = 8192;
const SEARCH_METHODS = [...READ_METHODS, 'QUERY'];
const AGENT_PATHS = new Set([
    '/.well-known/agent.json',
    '/.well-known/api-catalog',
    '/.well-known/agent-card.json',
]);

function createAgentLimits({
    windowMs = 3_600_000,
    anonymousBytes = 5_000_000,
    signedInBytes = 25_000_000,
    maxParams = 32,
    methods = ['GET', 'HEAD', 'POST'],
    routes = [],
    key = null,
    now = () => Date.now(),
} = {}) {
    const buckets = new Map();
    let lastSweep = 0;
    const declared = routes.map((r) => String(r).replace(/\/+$/, ''));
    const refuse = (res, status, code, error, extra = {}) => {
        const body = JSON.stringify({ code, error, ...extra });
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(Buffer.byteLength(body)));
        return res.end(body);
    };
    // Verified identity only, in order: the host's key extractor (when it actually returns one),
    // then the viewer/actor its auth middleware already verified. Anything else — a bare
    // Authorization claim, a key fn with nothing to say — is the anonymous IP bucket.
    const bucketOf = (req) => {
        if (key) {
            const k = key(req);
            if (k) return { id: `key:${k}`, signedIn: true };
        }
        const subject = (req.viewer && req.viewer.subject) || (req.actor && (req.actor.subject || req.actor.sub));
        if (subject) return { id: `subject:${subject}`, signedIn: true };
        return { id: `ip:${req.ip || (req.socket && req.socket.remoteAddress) || 'unknown'}`, signedIn: false };
    };
    const surfaceFor = (path, full, scope) => {
        if (mayHaveTwin(scope)) {
            if (path === '/.well-known/search') return { id: scope + path, search: true };
            // Network's published Markdown companion is an alias, not a page twin.
            // Keep agent-layer's mcpPath() limited to its own JSON responses.
            if (mcpPath(path) || /^\/\.well-known\/mcp\.md\/?$/i.test(path)) {
                return { id: scope + '/.well-known/mcp.json', readOnly: true };
            }
            if (AGENT_PATHS.has(path)) return { id: scope + path, readOnly: true };
        }
        for (const base of declared) {
            if (full === base || full.startsWith(base + '/')) return { id: base };
        }
        return null;
    };
    const sweep = (t) => {
        // Throttle full sweeps, not the hard cap enforced on insertion.
        if (buckets.size <= 1024 || t - lastSweep < 1000) return;
        lastSweep = t;
        for (const [id, b] of buckets) if (t - b.start >= windowMs) buckets.delete(id);
    };
    const currentBucket = (id) => {
        const at = now();
        sweep(at);
        let b = buckets.get(id);
        if (!b || at - b.start >= windowMs) {
            if (!b && buckets.size >= MAX_BUCKETS) buckets.delete(buckets.keys().next().value);
            b = { start: at, bytes: 0 };
            buckets.set(id, b);
        }
        return b;
    };
    function meter(req, res, rawUrl, surface, preflight = false) {
        const allowed = surface.search ? SEARCH_METHODS.filter((m) => m === 'QUERY' || methods.includes(m))
            : surface.readOnly ? READ_METHODS.filter((m) => methods.includes(m)) : methods;
        if (!allowed.includes(req.method)) {
            res.setHeader('Allow', allowed.join(', '));
            refuse(res, 405, 'method_not_allowed', 'method ' + req.method + ' is not accepted here');
            return false;
        }
        // Occurrences, not distinct names — counted over the whole query string after the FIRST
        // literal '?', so parameters following a '?' inside a value still count.
        const qIndex = rawUrl.indexOf('?');
        const rawQuery = qIndex >= 0 ? rawUrl.slice(qIndex + 1) : '';
        const params = rawQuery ? rawQuery.split('&').filter(Boolean).length : 0;
        if (params > maxParams) {
            refuse(res, 400, 'bad_request', 'too many query parameters');
            return false;
        }
        const t = now();
        const { id, signedIn } = bucketOf(req);
        const bucketId = JSON.stringify([surface.id, id]);
        // A confirmed twin still uses no accounting state until it writes body bytes.
        const prior = surface.twin ? buckets.get(bucketId) : currentBucket(bucketId);
        const bucket = prior && t - prior.start < windowMs ? prior : null;
        const budget = signedIn ? signedInBytes : anonymousBytes;
        if ((bucket?.bytes ?? 0) >= budget) {
            const retryAfter = Math.max(1, Math.ceil(((bucket?.start ?? t) + windowMs - t) / 1000));
            res.setHeader('Retry-After', String(retryAfter));
            res.setHeader('Cache-Control', 'no-store');
            refuse(res, 429, 'rate_limited', 'rate limited: budget exhausted', { retryAfter });
            return false;
        }
        // Early admission is read-only; recheck to install the byte meter only when a
        // real twin will be sent. A fallback never gets charged.
        if (preflight) return true;
        const sizeOf = (chunk, encoding) => {
            if (chunk == null || typeof chunk === 'function') return 0;
            if (chunk instanceof Uint8Array) return chunk.byteLength;
            if (chunk instanceof ArrayBuffer || ArrayBuffer.isView(chunk)) return chunk.byteLength;
            return Buffer.byteLength(String(chunk), typeof encoding === 'string' ? encoding : undefined);
        };
        const count = (chunk, encoding) => {
            // HEAD answers and bodyless statuses write no body by definition, whatever the
            // handler handed over; only bytes the socket accepted (callback without error)
            // are charged, into the CURRENT window's bucket — a response still streaming when
            // its window rolled stops charging the retired one.
            if (req.method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304) return;
            // An inner limit or an error handler can still replace a confirmed twin.
            if (surface.twin && (res.statusCode < 200 || res.statusCode >= 300)) return;
            const bytes = sizeOf(chunk, encoding);
            if (bytes) currentBucket(bucketId).bytes += bytes;
        };
        const write = res.write.bind(res);
        const end = res.end.bind(res);
        const withCount = (rest, chunk, encoding) => {
            const idx = rest.findIndex((f) => typeof f === 'function');
            const done = (...a) => { if (!a[0]) count(chunk, encoding); };
            if (idx >= 0) {
                const orig = rest[idx];
                rest[idx] = (...a) => { done(...a); return orig(...a); };
            } else rest.push(done);
            return rest;
        };
        res.write = (chunk, ...rest) => write(chunk, ...withCount(rest, chunk, typeof rest[0] === 'string' ? rest[0] : undefined));
        res.end = (chunk, ...rest) => end(chunk, ...withCount(rest, chunk, typeof rest[0] === 'string' ? rest[0] : undefined));
        return true;
    }
    function agentLimits(req, res, next) {
        if (req.method === 'OPTIONS') return next();
        // Declared paths use originalUrl; built-in agent routes use the mount-relative URL.
        const rawUrl = String(req.originalUrl || req.url || '/');
        const local = requestUrl(req);
        const full = new URL(rawUrl, 'https://agent.invalid').pathname;
        const explicit = surfaceFor(local.pathname, full, req.baseUrl || '');
        if (explicit) {
            if (meter(req, res, rawUrl, explicit)) return next();
            return;
        }
        // A selector only offers the agent layer a gate. Only the host classifier or a
        // confirmed twin can call it. Preserve exclusions across Express mount prefixes.
        if (mayHaveTwin(full) && twinRequest(req, local, true).isTwin) {
            const before = res[TWIN_LIMIT];
            res[TWIN_LIMIT] = (path, preflight) => {
                if (before && !before(path, preflight)) return false;
                const page = ((req.baseUrl || '') + path).replace(/\/+$/, '') || '/';
                return meter(req, res, rawUrl, { id: 'twin:' + page, readOnly: true, twin: true }, preflight);
            };
        }
        return next();
    }
    // Exposed for tests/ops visibility: the live bucket map (expired entries are swept in-band).
    agentLimits.buckets = buckets;
    return agentLimits;
}

module.exports = { createAgentLimits };
