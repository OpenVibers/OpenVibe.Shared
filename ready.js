'use strict';
// ═══════════════════════════════════════════════════════════════
// openvibe-shared/ready — a truthful readiness response (roadmap Track O, §15.19: "readiness must
// report the capability actually served").
//
//   const ready = require('openvibe-shared/ready').createReadiness({
//       service: 'community', release: release.release,
//       checks: [
//           { name: 'db', required: true, check: () => db.prepare('SELECT 1 AS ok').get().ok === 1 },
//           { name: 'network_jwks', required: true, check: () => keys.loaded() || 'not loaded yet' },
//           { name: 'media', required: false, cacheMs: 30000, check: async () => { … } },
//       ],
//       details: () => ({ queue_depth: store.depth() }),   // optional extra fields
//   });
//   app.get('/api/ready', ready.handler);
//
// Every check runs on each request (or from its cache, keeping the time it really ran) and reports
// status, latency_ms and checked_at. A check passes when it returns anything but `false` or a string
// (`false`/a string is a failure; the string is the reason) or `{ ok: false, detail }`, and does not
// throw or time out. Overall `ready` is false only when a REQUIRED check fails (HTTP 503); a failed
// optional check keeps the service ready (HTTP 200) and is listed in `degraded`, so a missing optional
// dependency never reads as "healthy" or as "down".
//
// No fake green (roadmap WS-Q task 7): a check that did not verify anything (its feature is not
// configured, its dependency is switched off) returns `skip('not configured')` ({ skipped: reason })
// and reports status `skipped` with the reason, never `ok`. Skipped checks are listed in `skipped`.
// A skipped REQUIRED check is also `degraded` (yellow: the service cannot say it serves that), and a
// service is `ready` (green) only when at least one check really passed: none, or all skipped, is
// `degraded`.
//
// Synthetic checks (plan ID-06): a check marked `synthetic: true` (a demo, QA or routing proof) runs and
// reports its own status, latency_ms and checked_at, with `synthetic: true` on its result, but it is kept
// out of the service's claim: its pass never counts as the check that turns a service green, and its
// failure or skip never makes it yellow or red. Its result goes in the body's `synthetic` map, never in
// `checks`, so a reader of `checks` (ovhost status reads every entry, for the verdict and for freshness)
// cannot count it either. A synthetic check is optional; `required: true` with it throws.
// The response never waits for a synthetic check: it starts with the real ones, and when it has not finished by
// the time they have, its entry is its last finished result (or status `pending` if none) with `pending: true`
// and `pending_since`, while the run goes on in the background (one at a time per check).
// ═══════════════════════════════════════════════════════════════

const NAME_RE = /^[a-z][a-z0-9_.-]{0,63}$/;

/** A failure reason safe to show publicly: one line, no URL query strings or credentials, short. */
function safeReason(v) {
    // Never throws: a check may throw anything (an object with no prototype, an Error whose message is a number),
    // and a reason that cannot be read is just `failed`.
    let s;
    try { s = v instanceof Error ? (v.name === 'TimeoutError' || v.name === 'AbortError' ? 'timeout' : v.message) : v; s = typeof s === 'string' ? s : String(s); } catch { s = ''; }
    s = s.split('\n')[0]
        .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/gi, '$1')           // user:pass@
        .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#]*)[?#][^\s]*/gi, '$1')    // ?query / #fragment
        .replace(/\b[a-z0-9_]*(?:key|token|secret|password|signature)=[^\s&]+/gi, (m) => `${m.split('=')[0]}=…`);
    return s.slice(0, 200) || 'failed';
}

function withTimeout(promise, ms) {
    let t;
    const timer = new Promise((_, reject) => { t = setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), ms); });
    return Promise.race([promise, timer]).finally(() => clearTimeout(t));
}

function createReadiness({ service, release = null, checks = [], details = null, timeoutMs = 2000, now = () => new Date() } = {}) {
    if (!service) throw new TypeError('createReadiness: service required');
    const list = checks.map((c) => {
        if (!NAME_RE.test(String(c.name || ''))) throw new TypeError(`createReadiness: bad check name ${c.name}`);
        if (typeof c.check !== 'function') throw new TypeError(`createReadiness: check ${c.name} needs a function`);
        const synthetic = c.synthetic === true;
        if (synthetic && c.required === true) throw new TypeError(`createReadiness: synthetic check ${c.name} cannot be required`);
        return { name: c.name, required: !synthetic && c.required !== false, synthetic, check: c.check, timeoutMs: c.timeoutMs || timeoutMs, cacheMs: Math.max(0, c.cacheMs || 0), description: c.description || null };
    });
    const names = new Set();
    for (const c of list) { if (names.has(c.name)) throw new Error(`createReadiness: duplicate check ${c.name}`); names.add(c.name); }
    const cache = new Map();   // name -> { at: ms, result }
    const inflight = new Map();
    const startedAt = new Map();   // name -> ISO time the run now in flight started

    async function runOne(c) {
        const hit = cache.get(c.name);
        if (hit && c.cacheMs && Date.now() - hit.at < c.cacheMs) return hit.result;
        if (inflight.has(c.name)) return inflight.get(c.name);
        startedAt.set(c.name, now().toISOString());
        const p = (async () => {
            const t0 = process.hrtime.bigint();
            const out = { status: 'ok', required: c.required };
            if (c.synthetic) out.synthetic = true;
            try {
                const v = await withTimeout(Promise.resolve().then(() => c.check()), c.timeoutMs);
                if (v === false) { out.status = 'fail'; out.error = 'check returned false'; }
                else if (typeof v === 'string') { out.status = 'fail'; out.error = safeReason(v); }
                else if (v && typeof v === 'object' && !Array.isArray(v) && v.skipped) {
                    out.status = 'skipped';
                    out.reason = safeReason(v.skipped === true ? 'not checked' : v.skipped);
                    if (v.detail !== undefined) out.detail = v.detail;
                }
                else if (v && typeof v === 'object' && !Array.isArray(v)) {
                    if (v.ok === false) { out.status = 'fail'; out.error = safeReason(v.error || v.detail || 'failed'); }
                    if (v.detail !== undefined && (v.ok !== false || typeof v.detail === 'object')) out.detail = v.detail;
                }
            } catch (err) {
                out.status = 'fail';
                out.error = safeReason(err);
            }
            out.latency_ms = Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10;
            out.checked_at = now().toISOString();
            if (c.description) out.description = c.description;
            cache.set(c.name, { at: Date.now(), result: out });
            return out;
        })().finally(() => inflight.delete(c.name));
        inflight.set(c.name, p);
        return p;
    }

    /** A synthetic check's entry while a run of it is still in flight: its last finished result, marked pending. */
    function pendingEntry(c) {
        const last = cache.get(c.name);
        const base = last ? last.result : { status: 'pending', required: false, synthetic: true };
        return { ...base, pending: true, pending_since: startedAt.get(c.name) || null };
    }

    async function run() {
        const real = list.filter((c) => !c.synthetic);
        // Synthetic checks start with the real ones but the response never waits for them: a slow demo must not
        // hold the service's own answer past a caller's deadline (Host's probe gives up after 5 s).
        const demos = list.filter((c) => c.synthetic).map((c) => {
            const d = { c, done: false, result: null };
            // Nobody awaits this run, so it must never reject: an unhandled rejection would stop the whole process.
            runOne(c).then((r) => { d.done = true; d.result = r; }, (err) => {
                d.done = true; d.result = { status: 'fail', required: false, synthetic: true, error: safeReason(err) };
            });
            return d;
        });
        const results = await Promise.all(real.map(runOne));
        // One turn of the event loop lets a demo that needs no I/O or timer (a synchronous check) finish into this body.
        // setTimeout, not setImmediate: ready.js loads no Node built-in, so it names no Node-only global either.
        if (demos.some((d) => !d.done)) await new Promise((resolve) => setTimeout(resolve, 0));
        const out = {};
        // Synthetic results never sit in `checks`: whoever reads `checks` reads only the service's real evidence.
        const synthetic = {};
        for (const d of demos) synthetic[d.c.name] = d.done ? d.result : pendingEntry(d.c);
        const failed = []; const degraded = []; const skipped = [];
        real.forEach((c, i) => {
            out[c.name] = results[i];
            if (results[i].status === 'skipped') { skipped.push(c.name); if (c.required) degraded.push(c.name); }
            else if (results[i].status !== 'ok') (c.required ? failed : degraded).push(c.name);
        });
        const ready = failed.length === 0;
        // Green is built from real checks that passed, never from skipped or synthetic ones or from none.
        const verified = results.some((r) => r.status === 'ok');
        const body = {
            ready,
            status: !ready ? 'not_ready' : degraded.length || !verified ? 'degraded' : 'ready',
            service,
            release: typeof release === 'function' ? release() : release,
            checked_at: now().toISOString(),
            failed,
            degraded,
            skipped,
            checks: out,
            synthetic,
        };
        if (details) {
            try {
                const extra = await withTimeout(Promise.resolve().then(() => details(body)), timeoutMs);
                if (extra && typeof extra === 'object') for (const [k, v] of Object.entries(extra)) if (!(k in body)) body[k] = v;
            } catch (err) { body.details_error = safeReason(err); }
        }
        return body;
    }

    async function handler(_req, res) {
        let body;
        try { body = await run(); } catch (err) {
            body = { ready: false, status: 'not_ready', service, checked_at: now().toISOString(), failed: ['readiness'], degraded: [], skipped: [], checks: {}, synthetic: {}, error: safeReason(err) };
        }
        res.statusCode = body.ready ? 200 : 503;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(body));
    }

    return { run, handler, checks: list.map((c) => ({ name: c.name, required: c.required, synthetic: c.synthetic })) };
}

/** What a check returns when it verified nothing: status `skipped` with this reason, never `ok`. */
function skip(reason = 'not checked', detail) {
    return detail === undefined ? { skipped: String(reason || 'not checked') } : { skipped: String(reason || 'not checked'), detail };
}

module.exports = { createReadiness, safeReason, skip };
