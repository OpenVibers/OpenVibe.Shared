'use strict';
// Request lockdown + bandwidth budgets on agent surfaces (plan-agent-web item 14, Shared slice).
//
// Waste control without blocking bots: on the agent surfaces only — the well-known files, Markdown
// twins (named `.md`, `?format=markdown`, or Accept-negotiated), the search endpoint, and any extra
// surfaces the host declares via `routes` — a wrong method or a bloated parameter list is refused
// before it costs anything, and response bytes are metered per surface per bucket over a fixed
// window. Ordinary API writes are not this middleware's business and are never locked or metered
// here. A bucket is a verified identity (the host's `key(req)`, or the viewer/actor its auth
// middleware verified) — an unverified Authorization header alone earns only the anonymous IP
// bucket. An exhausted budget answers 429 with Retry-After; verified agents and crawlers share the
// same generous buckets, so bulk anonymous scrapers hit the budget first and nobody is singled out
// by user-agent. Counting is actual body bytes written (res.write/res.end, strings, Buffers and
// typed arrays alike; a HEAD answer writes no body and is charged nothing). State is per-process
// memory: the budget is a waste brake, not a quota ledger (the SDK limits store owns durable
// per-actor quotas). Expired buckets are swept as the map grows, so state stays bounded.
const AGENT_PATHS = new Set([
    '/.well-known/agent.json',
    '/.well-known/api-catalog',
    '/.well-known/mcp.json',
    '/.well-known/mcp',
    '/.well-known/agent-card.json',
    '/.well-known/search',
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
    const refuse = (res, status, code, error, extra = {}) => {
        const body = JSON.stringify({ code, error, ...extra });
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(Buffer.byteLength(body)));
        return res.end(body);
    };
    // Verified identity only: the host's own key extractor, or the viewer/actor its auth middleware
    // already verified. A raw Authorization header is an unverified claim — it earns the IP bucket.
    const bucketOf = (req) => {
        if (key) return { id: `key:${key(req)}`, signedIn: true };
        const subject = (req.viewer && req.viewer.subject) || (req.actor && (req.actor.subject || req.actor.sub));
        if (subject) return { id: `subject:${subject}`, signedIn: true };
        return { id: `ip:${req.ip || (req.socket && req.socket.remoteAddress) || 'unknown'}`, signedIn: false };
    };
    // Which agent surface this request belongs to, or null. Built-ins always apply; host-declared
    // `routes` match on a path boundary (exactly, or as a directory prefix) so a declared
    // '/api/agent' locks its subtree but never the sibling '/api/agents'.
    const routeKeyFor = (req, path) => {
        if (path === '/.well-known/search') return 'search';
        if (AGENT_PATHS.has(path)) return 'well-known';
        for (const route of routes) {
            const base = String(route).replace(/\/+$/, '');
            if (path === base || path.startsWith(base + '/')) return String(route);
        }
        if (path.endsWith('.md')) return 'twin';
        if (req.query && req.query.format === 'markdown') return 'twin';
        const accept = req.headers && String(req.headers.accept || '');
        if (accept.includes('text/markdown')) return 'twin';
        return null;
    };
    function agentLimits(req, res, next) {
        // CORS preflight is never locked out: it carries no body and costs nothing.
        if (req.method === 'OPTIONS') return next();
        const path = String(req.path || req.url || '').split('?')[0];
        const routeKey = routeKeyFor(req, path);
        if (!routeKey) return next();
        if (!methods.includes(req.method)) {
            res.setHeader('Allow', methods.join(', '));
            return refuse(res, 405, 'method_not_allowed', `method ${req.method} is not accepted here`);
        }
        // Occurrences, not distinct names: ?a=1&a=2… costs one slot each (express's req.query
        // collapses repeats, so count the raw query string).
        const rawQuery = String(req.originalUrl || req.url || '').split('?')[1] || '';
        const params = rawQuery ? rawQuery.split('&').filter(Boolean).length : 0;
        if (params > maxParams) return refuse(res, 400, 'bad_request', 'too many query parameters');
        const t = now();
        if (buckets.size > 1024) {
            for (const [id, b] of buckets) if (t - b.start >= windowMs) buckets.delete(id);
        }
        const { id, signedIn } = bucketOf(req);
        const bucketId = `${routeKey}|${id}`;
        let bucket = buckets.get(bucketId);
        if (!bucket || t - bucket.start >= windowMs) { bucket = { start: t, bytes: 0 }; buckets.set(bucketId, bucket); }
        const budget = signedIn ? signedInBytes : anonymousBytes;
        if (bucket.bytes >= budget) {
            const retryAfter = Math.max(1, Math.ceil((bucket.start + windowMs - t) / 1000));
            res.setHeader('Retry-After', String(retryAfter));
            return refuse(res, 429, 'rate_limited', 'rate limited: budget exhausted', { retryAfter });
        }
        const write = res.write.bind(res);
        const end = res.end.bind(res);
        const count = (chunk, encoding) => {
            // A HEAD answer writes no body by definition, whatever the handler handed over.
            if (req.method === 'HEAD' || chunk == null || typeof chunk === 'function') return;
            if (chunk instanceof Uint8Array) bucket.bytes += chunk.byteLength;
            else if (chunk instanceof ArrayBuffer || ArrayBuffer.isView(chunk)) bucket.bytes += chunk.byteLength;
            else bucket.bytes += Buffer.byteLength(String(chunk), typeof encoding === 'string' ? encoding : undefined);
        };
        res.write = (chunk, ...rest) => { count(chunk, rest[0]); return write(chunk, ...rest); };
        res.end = (chunk, ...rest) => { count(chunk, rest[0]); return end(chunk, ...rest); };
        return next();
    }
    // Exposed for tests/ops visibility: the live bucket map (expired entries are swept in-band).
    agentLimits.buckets = buckets;
    return agentLimits;
}

module.exports = { createAgentLimits };
