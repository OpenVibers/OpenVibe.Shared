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
 *   GET /api/v1/feed/public?limit=1..100 → { site, site_name, items, generated_at }
 *     items: { id, type, kind, title, text?, url, picture?, actor?: { subject?, name }, at, counts? } — only what list()
 *     marks public (or leaves unmarked); a thing with no https address on the site's origin, no title or no time is
 *     left out, so one bad row never breaks the list. Public, CORS *, cached 60 s, an ETag (304 on If-None-Match).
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

function createFeedSource({ site, siteName = '', origin = '', list, now = () => Date.now(), log = console } = {}) {
    if (!TYPE.test(String(site || ''))) throw new TypeError('createFeedSource: site is the site\'s id (tools, news …)');
    if (typeof list !== 'function') throw new TypeError('createFeedSource: list({ limit }) returns the newest public things');
    return async function feedSource(req, res) {
        res.set({ 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
        const asked = Number.parseInt(String((req.query && req.query.limit) || '50'), 10);
        const limit = Number.isFinite(asked) ? Math.min(100, Math.max(1, asked)) : 50;
        let rows;
        try { rows = await list({ limit }); } catch (err) {
            if (log && log.warn) log.warn(`[feed-source] ${site}: ${err && err.message}`);
            res.set('Cache-Control', 'no-store');
            return res.status(503).send(JSON.stringify({ error: 'The list is not available right now', code: 'feed.unavailable' }));
        }
        const seen = new Set();
        const items = [];
        for (const x of Array.isArray(rows) ? rows : []) {
            const it = normaliseItem(x, { origin });
            if (!it || seen.has(`${it.type}:${it.id}`)) continue;
            seen.add(`${it.type}:${it.id}`);
            items.push(it);
            if (items.length >= limit) break;
        }
        items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        const body = JSON.stringify({ site, site_name: clean(siteName, 40) || site, items });
        const tag = `"${crypto.createHash('sha1').update(body).digest('base64url').slice(0, 27)}"`;
        res.set({ 'Cache-Control': 'public, max-age=60', ETag: tag });
        const inm = String((req.get && req.get('if-none-match')) || '').replace(/^W\//, '');
        if (inm && inm === tag) return res.status(304).end();
        return res.status(200).send(`${body.slice(0, -1)},"generated_at":"${new Date(now()).toISOString()}"}`);
    };
}

module.exports = { createFeedSource, normaliseItem, FEED_PATH, KINDS };
