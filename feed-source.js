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
 *   GET /api/v1/feed/public?limit=1..100 → { site, site_name, items, coverage, complete?, total?, generated_at }
 *     items: { id, type, kind, title, text?, url, picture?, view_ref?, actor?: { subject?, name }, at, counts? } — only what list()
 *     marks public (or leaves unmarked); a thing with no https address on the site's origin, no title or no time is
 *     left out, so one bad row never breaks the list. Public, CORS *, cached 60 s, an ETag (304 on If-None-Match).
 *     view_ref is the item's own view ref, service:kind:id, the one its own page and cards use (ov-views.js), so a
 *     site that shows the item from this list counts and shows its views under the same ref. Optional: a value that
 *     is not such a ref is dropped and the item stays.
 *     list() gives a bare array (legacy), or { items, complete?, total?, more? }. A short list never proves it is whole
 *     (a site's query may filter), so coverage says what the answer can prove, and the wire says it the way the reader
 *     of the one feed (Network server/feed/site-feeds.js) reads it:
 *       legacy     a bare array: no complete field at all, the answer every site sends today (inert: the reader's
 *                  rules for it are the ones it has always had; a malformed bare array is coverage malformed, same wire)
 *       continued  { items } without complete: true; with a continuation (next, next_cursor, cursor, more, has_more,
 *                  partial, truncated) set to anything but false or null, even an invalid one; with restored things or
 *                  a sources part not 'ok' (neither is served, so the claim cannot stand); with a total that is not
 *                  the number of rows given; or cut at the limit → complete: false (the reader removes nothing by silence)
 *       malformed  a row was dropped as unreadable, or two twins (one type:id) disagree: it may hide a public thing
 *                  → complete: false
 *       complete   the site said complete: true with no continuation, gave fewer rows than the limit, and every row was
 *                  read whole → complete: true and total, the number of items served (the reader believes a whole list
 *                  only with total equal to its items); an empty list is truly empty only so.
 *     A failing list(), or one that gives no list, answers 503 feed.unavailable (no-store), never an empty list.
 *     Twins: one thing is one type:id. A private twin withholds the thing whatever the order; else the first copy is
 *     served. Every row is scanned for privacy, but only the first 1000 are read whole (a list() may ignore limit). Network may remove what a list no longer holds only on complete. The ETag covers coverage, complete and
 *     total, so a 304 never stands for an answer with other coverage.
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
// A view ref as ov-views.js reads it from data-ov-view (service:kind:id): a service id, an item type and an id of
// 1-200 characters with no control character in it. The same rule as ov-views.js normRef; that file is a browser
// script, so this is the one a server can check.
const VIEW_REF = /^([a-z][a-z0-9-]{1,39}):([a-z][a-z0-9_]{1,39}):([^\u0000-\u001f\u007f]{1,200})$/;
function viewRef(v) {
    const m = typeof v === 'string' ? VIEW_REF.exec(v) : null;
    return m ? `${m[1]}:${m[2]}:${m[3]}` : null;
}
// The most rows of one list() read whole (ten times the largest limit); the rest are only scanned for privacy.
const READ_MAX = 1000;
// The words that say a list goes on, the same the feed's reader reads: any of them set to anything but false or null (an
// invalid value too) is a continuation, whatever complete says.
const CONTINUED = Object.freeze(['next', 'next_cursor', 'cursor', 'more', 'has_more', 'partial', 'truncated']);
// What else the reader takes as a list that is not whole, and this answer never forwards: things restored from outside
// the list (restored) and a part of it that did not answer (sources, a part not 'ok'). Beside a claim, either defeats it,
// an invalid value too: served as complete: true they would read as a whole list and remove what they name.
const unset = (v) => v === undefined || v === null || v === false;
const outside = (a) => !unset(a.restored) && !(Array.isArray(a.restored) && a.restored.length === 0);
const partSilent = (a) => !unset(a.sources) && !(typeof a.sources === 'object' && Object.values(a.sources).every((v) => v === 'ok'));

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
    const ref = viewRef(x.view_ref);
    if (ref) out.view_ref = ref;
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
        // The site's claim: complete: true, no continuation of any kind, and a total (when it states one) that is the
        // number of rows it gave. A claim beside a next page, a cursor, more: 'yes', restored things, a part that did not
        // answer or a larger total is no claim.
        const goesOn = !legacy && (CONTINUED.some((k) => !unset(answer[k])) || outside(answer) || partSilent(answer));
        const totalAgrees = legacy || answer.total === undefined || answer.total === null || (Number.isSafeInteger(answer.total) && answer.total === rows.length);
        const claimed = !legacy && answer.complete === true && !goesOn && totalAgrees;
        // Twins share one identity (type:id). A private twin withholds the thing (privacy wins whatever the order); the
        // first public copy is the one served; twins that disagree make the list contradict itself.
        // Every row is scanned for privacy (cheap), but only the first READ_MAX are read whole: a list() that ignores limit
        // and gives its whole table (Tools gives every tool it has) costs one GET a scan, not a parse and sort of every
        // row. A list that long is cut, never complete (complete needs fewer rows than the limit, at most 100).
        const privateIds = new Set();
        for (const x of rows) if (isPrivate(x)) { const k = identity(x); if (k) privateIds.add(k); }
        const byId = new Map();
        let malformed = false;
        let conflict = false;
        for (let i = 0; i < rows.length && i < READ_MAX; i++) {
            const x = rows[i];
            if (isPrivate(x)) continue;
            const it = normaliseItem(x, { origin });
            if (!it) { malformed = true; continue; }
            const k = `${it.type}:${it.id}`;
            if (privateIds.has(k)) continue;
            const first = byId.get(k);
            if (!first) byId.set(k, it);
            else if (JSON.stringify(first) !== JSON.stringify(it)) conflict = true;
        }
        const items = [...byId.values()].map((it) => [Date.parse(it.at), it]).sort((a, b) => b[0] - a[0]).slice(0, limit).map((e) => e[1]);
        // complete only on verified coverage: the site claimed it, gave fewer rows than the limit (a list cut at the limit
        // proves nothing), and every row was read whole with no twin contradicting another. A short list alone never is.
        let coverage;
        if (malformed || conflict) coverage = 'malformed';
        else if (legacy) coverage = 'legacy';
        else if (claimed && rows.length < limit) coverage = 'complete';
        else coverage = 'continued';
        // On the wire: complete gives complete: true and total (the reader believes a whole list only with a total equal
        // to its items); continued or malformed coverage of a list that used the object shape gives complete: false, which
        // the reader takes as removing nothing by silence; a bare array keeps today's answer, with no complete field.
        const flags = coverage === 'complete' ? { complete: true, total: items.length } : (legacy ? {} : { complete: false });
        const body = JSON.stringify({ site, site_name: clean(siteName, 40) || site, items, coverage, ...flags });
        const tag = `"${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 27)}"`;
        res.set({ 'Cache-Control': 'public, max-age=60', ETag: tag });
        const inm = String((req.get && req.get('if-none-match')) || '').replace(/^W\//, '');
        if (inm && inm === tag) return res.status(304).end();
        return res.status(200).send(`${body.slice(0, -1)},"generated_at":"${new Date(now()).toISOString()}"}`);
    };
}

module.exports = { createFeedSource, normaliseItem, FEED_PATH, KINDS };
