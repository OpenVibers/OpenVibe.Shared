'use strict';
/**
 * openvibe-shared/indexnow — tell search engines a page changed, in one POST, per the IndexNow
 * protocol. A site mounts it once at boot (serving its key file) and calls pingSoon() wherever it
 * publishes; batching and debouncing are the module's job, because one publish touches a page, a
 * sitemap and a feed and no engine wants three separate requests for that.
 *
 *   const indexnow = require('openvibe-shared/indexnow').createIndexNow({ host: 'openvibe.wiki', key: process.env.INDEXNOW_KEY });
 *   app.get(`/${key}.txt`, indexnow.keyFile);      // engines fetch the key from here
 *   indexnow.pingSoon(['/wiki/Mars', '/sitemap.xml']);
 *
 * The protocol: POST { host, key, keyLocation, urlList } to api.indexnow.org. Only https URLs that
 * are on `host` belong in the batch (a foreign host is a different key's job), the list is deduped,
 * and one batch may carry at most 10,000 URLs — more are dropped, because a request that large is
 * refused anyway. Nothing here throws: a failed ping must never take a publish down with it, so the
 * failure is logged once and { sent: 0, status } says what happened.
 *
 * A key is 8–128 hex or alphanumeric characters (what IndexNow's own tools generate); anything else
 * is refused at createIndexNow() so a typo cannot quietly produce batches every engine rejects.
 *
 * Politeness (12-17, M16): a rejected ping is retried on 429/5xx and network errors with backoff
 * (a Retry-After header wins), never on other 4xx. One URL is pinged at most once per cooldown
 * window (10 minutes by default): remembered in memory, or in PostgreSQL when `pgCooldown(db)` is
 * passed as `cooldownStore` (its table comes from `indexnowSchema()`, for a service's migrations).
 * A client is silent — sends nothing, reports enabled false — under NODE_ENV=test (unless a fetch
 * is injected or `force` is set) and under any drill flag (LIVE_DRILL, MEDIA_DRILL, …).
 * `ping(urls, { host, key })` is the one-shot form; `keyRoute(app, key)` mounts the key file.
 */
const DEFAULT_ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URL_LIST = 10000;
// The protocol allows 10,000 URLs a request, but api.indexnow.org answered 403 to a 939-URL list from a host whose key
// it accepted for one URL (2026-10-16); 100 at a time were all 200. A ping sends CHUNK at a time, CHUNK_GAP_MS apart.
const CHUNK = 100;
const CHUNK_GAP_MS = 1000;
const BATCH_MS = 30000;
const COOLDOWN_MS = 600000;
const DRILL_ENVS = ['LIVE_DRILL', 'MEDIA_DRILL', 'COMMUNITY_DRILL', 'EVENTS_DRILL'];
const truthy = (v) => ['1', 'true', 'on', 'yes'].includes(String(v || '').trim().toLowerCase());
const drillOn = (opt) => (opt != null ? truthy(opt) || opt === true : DRILL_ENVS.some((n) => truthy(process.env[n])));
const defaultSleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const KEY_RE = /^[A-Za-z0-9]{8,128}$/;

/** Accepts 'openvibe.wiki', 'https://openvibe.wiki/' or a full URL; yields the bare host the protocol wants. */
function normaliseHost(host) {
    const s = String(host || '').trim();
    try { return new URL(s).host.toLowerCase(); } catch { /* not a URL: a bare host */ }
    return s.replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
}

/**
 * @param {object} o
 * @param {string} o.host the site's host, e.g. 'openvibe.wiki' (a full origin also works)
 * @param {string} o.key the IndexNow key; 8–128 hex/alnum. Unset disables pinging entirely.
 * @param {string} [o.keyLocation] where the key file is served; defaults to `host` + '/' + key + '.txt'
 * @param {string} [o.endpoint] the API endpoint (test and self-hosted servers override it)
 * @param {Function} [o.fetch] the fetch to POST with; defaults to globalThis.fetch
 * @param {Function} [o.log] where a failure is reported once; defaults to console.warn
 * @returns {{keyFile: Function, ping: Function, pingSoon: Function, flush: Function, enabled: boolean}}
 */
function createIndexNow({ host, key, keyLocation, endpoint = DEFAULT_ENDPOINT, fetch: fetchImpl, log, chunkGapMs = CHUNK_GAP_MS,
    sleep = defaultSleep, now = () => Date.now(), retries = 2, backoffMs = [1000, 2000],
    cooldownMs = COOLDOWN_MS, cooldownStore = null, force = false, drill } = {}) {
    const theHost = normaliseHost(host);
    const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args));
    const warn = typeof log === 'function' ? log : (...args) => console.warn('[indexnow]', ...args);
    const keySet = key != null && String(key).trim() !== '';
    if (keySet && !KEY_RE.test(String(key).trim())) throw new Error('openvibe-shared/indexnow: key must be 8–128 hex or alphanumeric characters');
    const theKey = keySet ? String(key).trim() : null;
    const location = keyLocation || (theHost && theKey ? `https://${theHost}/${theKey}.txt` : null);
    // Silent in tests (no real network; an injected fetch or force overrides) and in drills.
    const silenced = drillOn(drill) || (process.env.NODE_ENV === 'test' && !fetchImpl && !force);
    /** url -> last accepted ping (epoch ms, this process) for the cooldown window. */
    const sentAt = new Map();
    async function freshUrls(urls) {
        if (!cooldownMs) return urls;
        const t = now();
        let fresh = urls.filter((u) => { const at = sentAt.get(u); return at == null || t - at >= cooldownMs; });
        if (cooldownStore && fresh.length) {
            try {
                const seen = new Set(await cooldownStore.seen(fresh, t));
                fresh = fresh.filter((u) => !seen.has(u));
            } catch (err) { warn(`cooldown store unavailable, pinging anyway: ${err && err.message ? err.message : err}`); }
        }
        return fresh;
    }
    async function markSent(urls) {
        if (!urls.length) return;
        const t = now();
        for (const u of urls) sentAt.set(u, t);
        if (sentAt.size > 10000) for (const [u, at] of sentAt) if (t - at >= cooldownMs) sentAt.delete(u);
        if (cooldownStore) {
            try { await cooldownStore.mark(urls, t); }
            catch (err) { warn(`cooldown store mark failed: ${err && err.message ? err.message : err}`); }
        }
    }

    let queued = new Set();
    let timer = null;

    /** Keep only absolute https URLs on this host, deduped, in insertion order. */
    function clean(urls) {
        const list = Array.isArray(urls) ? urls : urls == null ? [] : [urls];
        const kept = [];
        for (const raw of list) {
            let u;
            try { u = new URL(String(raw)); } catch { continue; }
            if (u.protocol !== 'https:') continue;
            if (normaliseHost(u.host) !== theHost) continue;
            if (queued.has(u.toString()) || kept.includes(u.toString())) continue;
            kept.push(u.toString());
        }
        return kept;
    }

    /**
     * POST one batch now. Never throws.
     * @returns {Promise<{sent: number, status: number|string, skipped?: string}>}
     */
    async function ping(urls) {
        const all = clean(urls).slice(0, MAX_URL_LIST);
        if (!theKey) return { sent: 0, status: 0, skipped: 'no key' };
        if (silenced) return { sent: 0, status: 0, skipped: 'test-or-drill' };
        if (!all.length) return { sent: 0, status: 0, skipped: 'nothing to send' };
        const ready = await freshUrls(all);
        if (!ready.length) return { sent: 0, status: 0, skipped: 'cooldown' };
        if (ready.length <= CHUNK) {
            const r = await pingOne(ready);
            if (r.sent) await markSent(ready);
            return r;
        }
        all.length = 0; all.push(...ready);
        // Several requests: the URLs sent, and the first refusal's status (200 when every chunk was taken).
        let sent = 0; let status = 200;
        for (let i = 0; i < all.length; i += CHUNK) {
            if (i) await new Promise((ok) => setTimeout(ok, chunkGapMs));
            const part = all.slice(i, i + CHUNK);
            const r = await pingOne(part);
            if (r.sent) await markSent(part);
            sent += r.sent;
            if (status === 200 && r.status !== 200 && r.status !== 202) status = r.status;
        }
        return { sent, status };
    }

    async function pingOne(urlList) {
        const body = { host: theHost, key: theKey, keyLocation: location, urlList };
        const delayFor = (attempt, res) => {
            const after = res && res.headers && typeof res.headers.get === 'function' ? Number(res.headers.get('retry-after')) : NaN;
            if (Number.isFinite(after) && after > 0) return Math.min(after * 1000, 30000);
            return backoffMs[Math.min(attempt, backoffMs.length - 1)] || 0;
        };
        for (let attempt = 0; ; attempt++) {
            try {
                const res = await doFetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json; charset=utf-8' },
                    body: JSON.stringify(body),
                });
                const status = res && typeof res.status === 'number' ? res.status : 0;
                // 200 and 202 are both accepted by the protocol. 429/5xx are transient: retry with
                // backoff. Any other status is the engine saying no — never retried.
                if (status === 200 || status === 202) return { sent: urlList.length, status };
                const retryable = status === 429 || status >= 500;
                if (!retryable || attempt >= retries) {
                    warn(`ping rejected with status ${status} for ${urlList.length} url(s)`);
                    return { sent: 0, status };
                }
                await sleep(delayFor(attempt, res));
            } catch (err) {
                if (attempt >= retries) {
                    warn(`ping failed for ${urlList.length} url(s): ${err && err.message ? err.message : err}`);
                    return { sent: 0, status: 0 };
                }
                await sleep(delayFor(attempt, null));
            }
        }
    }

    /** Sends everything queued now and clears the queue (used by the debounce timer and by tests). */
    async function flush() {
        if (!timer) return { sent: 0, status: 0, skipped: 'empty' };
        clearTimeout(timer);
        timer = null;
        const batch = [...queued];
        queued = new Set();
        return ping(batch);
    }

    /** Queue URLs and send one batch in 30s, coalescing everything published in the meantime. */
    function pingSoon(urls) {
        if (!theKey || silenced) return 0;
        for (const u of clean(urls)) queued.add(u);
        if (queued.size && !timer) {
            timer = setTimeout(() => { void flush(); }, BATCH_MS);   // ping never rejects
            if (timer.unref) timer.unref();
        }
        return queued.size;
    }

    /** GET /<key>.txt — the key file the protocol requires engines to be able to fetch. */
    function keyFile(req, res, next) {
        if (typeof next === 'function' && (!req || !req.url || !new RegExp(`^/${theKey}\\.txt/?$`).test(String(req.url).split('?')[0]))) return next();
        if (!theKey) { res.statusCode = 404; return res.end('no key'); }
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.end(theKey);
    }

    return { keyFile, ping, pingSoon, flush, enabled: Boolean(theKey) && !silenced };
}

/** One-shot form: POST `urls` now with a throwaway client. Never throws (see ping). */
function ping(urls, { host, key, ...opts } = {}) {
    return createIndexNow({ host, key, ...opts }).ping(urls);
}

/** Mount GET /<key>.txt on an Express app and return the client (create it once, ping with it). */
function keyRoute(app, key, { host, ...opts } = {}) {
    const theKey = String(key || '').trim();
    if (!KEY_RE.test(theKey)) throw new Error('openvibe-shared/indexnow: key must be 8–128 hex or alphanumeric characters');
    const client = createIndexNow({ host, key: theKey, ...opts });
    app.get(`/${theKey}.txt`, client.keyFile);
    return client;
}

/** The DDL of the cooldown table `pgCooldown` keeps, for a service's migrations (expand). */
function indexnowSchema() {
    return `CREATE TABLE IF NOT EXISTS indexnow_pings (
    url        text COLLATE "C" PRIMARY KEY,
    sent_at    bigint NOT NULL
); CREATE INDEX IF NOT EXISTS indexnow_pings_sent ON indexnow_pings (sent_at);`;
}

/**
 * The PostgreSQL cooldown store: one ping per URL per window across every process of the service.
 * `db` is an openvibe-sdk/db handle (the table comes from indexnowSchema() in the service's migrations).
 */
function pgCooldown(db, { windowMs = COOLDOWN_MS } = {}) {
    if (!db || typeof db.prepare !== 'function') throw new TypeError('pgCooldown: db must be an openvibe-sdk/db handle');
    const seenQ = db.prepare('SELECT url FROM indexnow_pings WHERE sent_at > ?');
    const markQ = db.prepare('INSERT INTO indexnow_pings (url, sent_at) VALUES (?, ?) ON CONFLICT (url) DO UPDATE SET sent_at = EXCLUDED.sent_at');
    return {
        async seen(urls, nowMs) {
            if (!urls.length) return new Set();
            const rows = await seenQ.all(nowMs - windowMs);
            const wanted = new Set(urls);
            return new Set(rows.map((r) => r.url).filter((u) => wanted.has(u)));
        },
        async mark(urls, nowMs) {
            for (const u of urls) await markQ.run(u, nowMs);
        },
    };
}

module.exports = { createIndexNow, ping, keyRoute, pgCooldown, indexnowSchema, KEY_RE, MAX_URL_LIST, CHUNK, BATCH_MS, COOLDOWN_MS, DEFAULT_ENDPOINT };
