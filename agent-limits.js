'use strict';
// Request lockdown + bandwidth budgets on agent surfaces (plan-agent-web item 14, Shared slice).
//
// Waste control without blocking bots: on the routes an agent surface declares (well-known files, the API,
// twins, search), a wrong method or a bloated parameter list is refused before it costs anything, and
// response bytes are metered per bucket over a fixed window — a signed-in subject's bucket, else the
// caller's IP bucket. An exhausted budget answers 429 with Retry-After; verified agents and crawlers
// share the same generous buckets, so bulk anonymous scrapers hit the budget first and nobody is
// singled out by user-agent. Counting is response bytes actually written (res.write/res.end), so a
// twin, a search answer and an agent.json all cost what they cost. State is per-process memory: the
// budget is a waste brake, not a quota ledger (the SDK limits store owns durable per-actor quotas).
const crypto = require('node:crypto');

function createAgentLimits({
    windowMs = 3_600_000,
    anonymousBytes = 5_000_000,
    signedInBytes = 25_000_000,
    maxParams = 32,
    methods = ['GET', 'HEAD', 'POST'],
    routes = ['/.well-known/', '/api/'],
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
    const bucketOf = (req) => {
        if (key) return { id: `key:${key(req)}`, signedIn: true };
        const subject = (req.viewer && req.viewer.subject) || (req.actor && (req.actor.subject || req.actor.sub));
        if (subject) return { id: `subject:${subject}`, signedIn: true };
        const auth = req.headers && req.headers.authorization;
        if (auth) return { id: `token:${crypto.createHash('sha256').update(String(auth)).digest('hex').slice(0, 32)}`, signedIn: true };
        return { id: `ip:${req.ip || (req.socket && req.socket.remoteAddress) || 'unknown'}`, signedIn: false };
    };
    return function agentLimits(req, res, next) {
        const path = String(req.path || req.url || '').split('?')[0];
        if (!routes.some((prefix) => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))) return next();
        if (!methods.includes(req.method)) {
            res.setHeader('Allow', methods.join(', '));
            return refuse(res, 405, 'method_not_allowed', `method ${req.method} is not accepted here`);
        }
        const params = req.query ? Object.keys(req.query).length : String(req.url || '').split('?')[1]?.split('&').filter(Boolean).length || 0;
        if (params > maxParams) return refuse(res, 400, 'bad_request', 'too many query parameters');
        const t = now();
        const { id, signedIn } = bucketOf(req);
        let bucket = buckets.get(id);
        if (!bucket || t - bucket.start >= windowMs) { bucket = { start: t, bytes: 0 }; buckets.set(id, bucket); }
        const budget = signedIn ? signedInBytes : anonymousBytes;
        if (bucket.bytes >= budget) {
            const retryAfter = Math.max(1, Math.ceil((bucket.start + windowMs - t) / 1000));
            res.setHeader('Retry-After', String(retryAfter));
            return refuse(res, 429, 'rate_limited', 'rate limited: budget exhausted', { retryAfter });
        }
        const write = res.write.bind(res);
        const end = res.end.bind(res);
        const count = (chunk, encoding) => {
            if (!chunk) return;
            bucket.bytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk), typeof encoding === 'string' ? encoding : undefined);
        };
        res.write = (chunk, ...rest) => { count(chunk, rest[0]); return write(chunk, ...rest); };
        res.end = (chunk, ...rest) => { if (typeof chunk !== 'function') count(chunk, rest[0]); return end(chunk, ...rest); };
        return next();
    };
}

module.exports = { createAgentLimits };
