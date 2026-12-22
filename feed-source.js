'use strict';
/**
 * openvibe-shared/feed-source — a site's newest public things, for the one feed (4.400.0; the owner, 12-11: the feed
 * "is missing stuff and missing some sites and missing some data … made more modular and useful").
 *
 * 12-11: 11 of 61 sites put anything in the feed in a week (Codex, Outbox/feed-coverage-1211.md): Network had a hand-
 * written reader for each of a few sites and none for the rest. Now a site publishes its own list, and Network reads
 * every site the same way (server/feed/site-feeds.js there), so a site joins the feed by adding one function here.
 *
 *   const { createFeedSource, FEED_PATH } = require('openvibe-shared/feed-source');
 *   app.get(FEED_PATH, createFeedSource({
 *       site: 'tools', siteName: 'Tools', origin: 'https://openvibe.tools',
 *       list: async ({ limit }) => [{ id: 'tool_pdf', type: 'tool', kind: 'update', title: 'PDF to text', … }],
 *   }));
 *
 *   GET /api/v1/feed/public?limit=1..100 → { site, site_name, items, coverage, complete?, generated_at }
 *     items: { id, type, kind, title, text?, url, picture?, actor?: { subject?, name }, at, counts? } — only what list()
 *     marks public (or leaves unmarked); a thing with no https address on the site's origin, no title or no time is
 *     left out, so one bad row never breaks the list. Public, CORS *, cached 60 s, an ETag (304 on If-None-Match).
 *     list() gives a bare array (legacy), or { items, complete?, more? }. A short list never proves it is whole (a site's
 *     query may filter), so coverage says what the answer can prove:
 *       legacy     a bare array: says nothing about what is missing
 *       continued  { items } without complete: true, with more: true, or cut at the limit (as many rows as asked for)
 *       malformed  a row was dropped as unreadable, or two twins (one type:id) disagree: it may hide a public thing
 *       complete   the site said complete: true, gave fewer rows than the limit, and every row was read whole; an
 *                  empty list is truly empty only so. Only then does the answer carry complete: true.
 *     A failing list(), or one that gives no list, answers 503 feed.unavailable (no-store), never an empty list.
 *     Twins: one thing is one type:id. A private twin withholds the thing whatever the order; else the first copy is
 *     served. Network may remove what a list no longer holds only on complete. The ETag covers coverage and the flag.
 *     Stateless: GET and HEAD read no session or cookie and never answer Set-Cookie, even behind session middleware.
 *
 *   normaliseItem(x, { origin }) → the item as served, or null       (what Network expects, for a site's own tests)
 *   KINDS                                                             the feed's kinds a site may use
 */
const crypto = require('crypto');

const FEED_PATH = '/api/v1/feed/public';
const KINDS = Object.freeze(['post', 'pic', 'clip', 'video', 'live', 'meme', 'deal', 'work', 'game', 'wiki', 'news', 'poll', 'update', 'stream', 'event', 'quest', 'report']);
const ID = /^[A-Za-z0-9._:~-]{1,160}$/;
const TYPE = /^[a-z][a-z0-9_-]{0,39}$/;
const SUBJECT = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
function httpsOn(v, origin) {
    try {
        const u = new URL(String(v || ''));
        if (u.protocol !== 'https:') return null;
        if (origin) {
            const host = new URL(origin).hostname;
            if (u.hostname !== host && !u.hostname.endsWith(`.${host}`)) return null;
        }
        return u.href;
    } catch { return null; }
}
const anyHttps = (v) => { try { const u = new URL(String(v || '')); return u.protocol === 'https:' ? u.href : null; } catch { return null; } };

// A row's identity, also for a row left out: a private row still names its thing, so a public twin of it is withheld too.
function identity(x) {
    if (!x || typeof x !== 'object') return null;
    const id = String(x.id == null ? '' : x.id);
    const type = String(x.type || '');
    return ID.test(id) && TYPE.test(type) ? `${type}:${id}` : null;
}
const isPrivate = (x) => !!(x && typeof x === 'object' && x.visibility && x.visibility !== 'public');

function normaliseItem(x, { origin = '' } = {}) {
    if (!x || typeof x !== 'object') return null;
    if (x.visibility && x.visibility !== 'public') return null;
    const id = String(x.id == null ? '' : x.id);
    const type = String(x.type || '');
    const title = clean(x.title, 300);
    const url = httpsOn(x.url, origin);
    const t = Date.parse(x.at || x.published_at || x.created_at || '');
    if (!ID.test(id) || !TYPE.test(type) || !title || !url || !Number.isFinite(t)) return null;
    const out = { id, type, kind: KINDS.includes(x.kind) ? x.kind : 'update', title, url, at: new Date(t).toISOString() };
    const text = clean(x.text, 500);
    if (text && text.toLowerCase() !== title.toLowerCase()) out.text = text;
    const picture = anyHttps(x.picture);
    if (picture) out.picture = picture;
    if (x.actor && typeof x.actor === 'object') {
        const actor = {};
        if (SUBJECT.test(String(x.actor.subject || ''))) actor.subject = String(x.actor.subject);
        const name = clean(x.actor.name, 80);
        if (name) actor.name = name;
        if (actor.subject || actor.name) out.actor = actor;
    }
    if (x.counts && typeof x.counts === 'object') {
        const counts = {};
        for (const [k, v] of Object.entries(x.counts)) if (/^[a-z_]{1,24}$/.test(k) && Number.isSafeInteger(Number(v)) && Number(v) >= 0) counts[k] = Number(v);
        if (Object.keys(counts).length) out.counts = counts;
    }
    return out;
}

// A public list is the same for everyone, so it never starts or refreshes a session: a Set-Cookie written by middleware
// before or after this handler (express-session writes its own as the headers go out) is dropped.
function noCookies(res) {
    const isCookie = (name) => String(name).toLowerCase() === 'set-cookie';
    const setHeader = res.setHeader;
    res.setHeader = function setHeaderNoCookie(name, value) { return isCookie(name) ? this : setHeader.call(this, name, value); };
    if (typeof res.appendHeader === 'function') {
        const appendHeader = res.appendHeader;
        res.appendHeader = function appendHeaderNoCookie(name, value) { return isCookie(name) ? this : appendHeader.call(this, name, value); };
    }
    res.removeHeader('Set-Cookie');
}

function unavailable(res) {
    res.set('Cache-Control', 'no-store');
    return res.status(503).send(JSON.stringify({ error: 'The list is not available right now', code: 'feed.unavailable' }));
}

function createFeedSource({ site, siteName = '', origin = '', list, now = () => Date.now(), log = console } = {}) {
    if (!TYPE.test(String(site || ''))) throw new TypeError('createFeedSource: site is the site\'s id (tools, news …)');
    if (typeof list !== 'function') throw new TypeError('createFeedSource: list({ limit }) returns the newest public things');
    return async function feedSource(req, res) {
        noCookies(res);
        res.set({ 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
        const asked = Number.parseInt(String((req.query && req.query.limit) || '50'), 10);
        const limit = Number.isFinite(asked) ? Math.min(100, Math.max(1, asked)) : 50;
        let answer;
        try { answer = await list({ limit }); } catch (err) {
            if (log && log.warn) log.warn(`[feed-source] ${site}: ${err && err.message}`);
            return unavailable(res);
        }
        // What list() may give: a bare array (legacy: says nothing about coverage), or { items, complete?, more? }, where
        // complete: true is the site's own claim that items are every public thing it has. Anything else is not a list.
        const legacy = Array.isArray(answer);
        const rows = legacy ? answer : (answer && typeof answer === 'object' && Array.isArray(answer.items) ? answer.items : null);
        if (!rows) {
            if (log && log.warn) log.warn(`[feed-source] ${site}: list() gave no list`);
            return unavailable(res);
        }
        const claimed = !legacy && answer.complete === true && answer.more !== true;
        // Twins share one identity (type:id). A private twin withholds the thing (privacy wins whatever the order); the
        // first public copy is the one served; twins that disagree make the list contradict itself.
        const privateIds = new Set();
        for (const x of rows) if (isPrivate(x)) { const k = identity(x); if (k) privateIds.add(k); }
        const byId = new Map();
        let malformed = false;
        let conflict = false;
        for (const x of rows) {
            if (isPrivate(x)) continue;
            const it = normaliseItem(x, { origin });
            if (!it) { malformed = true; continue; }
            const k = `${it.type}:${it.id}`;
            if (privateIds.has(k)) continue;
            const first = byId.get(k);
            if (!first) byId.set(k, it);
            else if (JSON.stringify(first) !== JSON.stringify(it)) conflict = true;
        }
        const all = [...byId.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        const items = all.slice(0, limit);
        // complete only on verified coverage: the site claimed it, gave fewer rows than the limit (a list cut at the limit
        // proves nothing), and every row was read whole with no twin contradicting another. A short list alone never is.
        let coverage;
        if (malformed || conflict) coverage = 'malformed';
        else if (legacy) coverage = 'legacy';
        else if (claimed && rows.length < limit) coverage = 'complete';
        else coverage = 'continued';
        const body = JSON.stringify({ site, site_name: clean(siteName, 40) || site, items, coverage, ...(coverage === 'complete' ? { complete: true } : {}) });
        const tag = `"${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 27)}"`;
        res.set({ 'Cache-Control': 'public, max-age=60', ETag: tag });
        const inm = String((req.get && req.get('if-none-match')) || '').replace(/^W\//, '');
        if (inm && inm === tag) return res.status(304).end();
        return res.status(200).send(`${body.slice(0, -1)},"generated_at":"${new Date(now()).toISOString()}"}`);
    };
}

module.exports = { createFeedSource, normaliseItem, FEED_PATH, KINDS };
