'use strict';
// Request lockdown + bandwidth budgets on agent surfaces (plan-agent-web item 14, Shared slice).
//
// Waste control without blocking bots: on the agent surfaces only — the well-known files, Markdown
// twins (named `.md`, `?format=markdown`, or Accept-negotiated the way the host's own mount
// negotiates), the search endpoint (GET/HEAD/POST and the QUERY method search uses), and any extra
// surfaces the host declares via `routes` (matched on a path boundary at the mount point, so a
// declared '/api/agent' locks its subtree inside a sub-router but never the sibling '/api/agents') —
// a wrong method or a bloated parameter list is refused before it costs anything, and response
// bytes are metered per canonical surface per bucket over a fixed window. Aliases of one surface
// (a twin named, queried or negotiated) share its bucket; distinct canonical routes never do.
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
const AGENT_PATHS = new Set([
    '/.well-known/agent.json',
    '/.well-known/api-catalog',
    '/.well-known/mcp.json',
    '/.well-known/mcp',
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
    // Whether this request negotiated Markdown the same way the agent layer's mount does
    // (req.accepts by preference order when Express provides it; a q-value parse otherwise, so
    // `text/markdown;q=0` or a higher-q text/html both correctly read as NOT negotiated).
    const negotiatedMarkdown = (req) => {
        if (typeof req.accepts === 'function') {
            try { return req.accepts(['text/markdown', 'text/html']) === 'text/markdown'; } catch { return false; }
        }
        const accept = String((req.headers && req.headers.accept) || '');
        if (!accept) return false;
        const qOf = (type) => {
            let star = null;
            for (const part of accept.split(',')) {
                const [media, ...params] = part.trim().split(';').map((s) => s.trim());
                const qm = params.map((p) => /^q=([0-9.]+)$/.exec(p)).find(Boolean);
                const q = qm ? Number(qm[1]) : 1;
                if (media === type) return q;
                if (media === '*/*') star = q;
            }
            return star || 0;
        };
        const md = qOf('text/markdown');
        return md > 0 && md > qOf('text/html');
    };
    // Which canonical agent surface this request belongs to, or null. Built-ins always apply;
    // host-declared routes match the full (mount-resolved) path on a boundary. Twins group by
    // their page surface however reached; negotiation/query twins never apply under /api/.
    const routeKeyFor = (req, path) => {
        if (path === '/.well-known/search') return 'search';
        if (AGENT_PATHS.has(path)) return path;
        for (const base of declared) {
            if (path === base || path.startsWith(base + '/')) return base;
        }
        if (path.endsWith('.md')) return 'twin';
        if (path.startsWith('/api/')) return null;
        if (req.query && req.query.format === 'markdown') return 'twin';
        if ((req.method === 'GET' || req.method === 'HEAD') && negotiatedMarkdown(req)) return 'twin';
        return null;
    };
    const sweep = (t) => {
        // Throttled: at most one full scan per second, and only once state has grown past 1024.
        // A hard cap then evicts oldest-inserted buckets, so live state is bounded even inside a
        // window flooded with fresh identities.
        if (buckets.size <= 1024 || t - lastSweep < 1000) return;
        lastSweep = t;
        for (const [id, b] of buckets) if (t - b.start >= windowMs) buckets.delete(id);
        while (buckets.size > 8192) buckets.delete(buckets.keys().next().value);
    };
    function agentLimits(req, res, next) {
        // CORS preflight is never locked out: it carries no body and costs nothing.
        if (req.method === 'OPTIONS') return next();
        // Full path from originalUrl: correct even mounted inside a sub-router at a prefix.
        const rawUrl = String(req.originalUrl || req.url || '');
        let path = rawUrl.split('?')[0];
        try { path = decodeURIComponent(path); } catch { /* keep the raw path */ }
        const routeKey = routeKeyFor(req, path);
        if (!routeKey) return next();
        const allowed = methods.includes(req.method) || (routeKey === 'search' && req.method === 'QUERY');
        if (!allowed) {
            res.setHeader('Allow', [...methods, ...(routeKey === 'search' && !methods.includes('QUERY') ? ['QUERY'] : [])].join(', '));
            return refuse(res, 405, 'method_not_allowed', `method ${req.method} is not accepted here`);
        }
        // Occurrences, not distinct names — counted over the whole query string after the FIRST
        // literal '?', so parameters following a '?' inside a value still count.
        const qIndex = rawUrl.indexOf('?');
        const rawQuery = qIndex >= 0 ? rawUrl.slice(qIndex + 1) : '';
        const params = rawQuery ? rawQuery.split('&').filter(Boolean).length : 0;
        if (params > maxParams) return refuse(res, 400, 'bad_request', 'too many query parameters');
        const t = now();
        sweep(t);
        const { id, signedIn } = bucketOf(req);
        const bucketId = `${routeKey}|${id}`;
        const currentBucket = () => {
            const at = now();
            let b = buckets.get(bucketId);
            if (!b || at - b.start >= windowMs) { b = { start: at, bytes: 0 }; buckets.set(bucketId, b); }
            return b;
        };
        const bucket = currentBucket();
        const budget = signedIn ? signedInBytes : anonymousBytes;
        if (bucket.bytes >= budget) {
            const retryAfter = Math.max(1, Math.ceil((bucket.start + windowMs - t) / 1000));
            res.setHeader('Retry-After', String(retryAfter));
            return refuse(res, 429, 'rate_limited', 'rate limited: budget exhausted', { retryAfter });
        }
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
            const bytes = sizeOf(chunk, encoding);
            if (bytes) currentBucket().bytes += bytes;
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
        return next();
    }
    // Exposed for tests/ops visibility: the live bucket map (expired entries are swept in-band).
    agentLimits.buckets = buckets;
    return agentLimits;
}

module.exports = { createAgentLimits };
