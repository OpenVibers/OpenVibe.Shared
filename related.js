'use strict';
/**
 * openvibe-shared/related: an item's relatives on the other OpenVibe sites, printed in the HTML the server sends.
 *
 * ov-related.js (the browser file) draws the same cards after the page loads, from Network's Search Fabric. A crawler
 * does not run scripts, so an item page whose relatives exist only there shows a crawler nothing. This module prints
 * the same markup on the server, so the links are in the HTML:
 *
 *   const related = require('openvibe-shared/related');
 *   const items = await related.search(page.title, { site: 'openvibe.wiki', here: page.url });   // or your own public API's rows
 *   html += related.render({ items, q: page.title, site: 'openvibe.wiki', here: page.url, css: serve.url('ov-related.css') });
 *
 * The rules are the browser file's: https only, an OpenVibe host only, never this site or this page, once each, at
 * most `limit` (12) cards. Nothing is invented: a card is a row a public API answered. A link carrying a token, key,
 * signature or password is refused, so a private address never reaches the page.
 */
const KIND = { paste: 'Paste', thread: 'Thread', post: 'Post', vod: 'Video', video: 'Video', clip: 'Clip', tld: 'Domain', place: 'Place', product: 'Product', deal: 'Deal', page: 'Page', channel: 'Channel', game: 'Game', job: 'Job', recipe: 'Recipe', pic: 'Picture', meme: 'Meme', track: 'Song', episode: 'Episode', site: 'Site', feature: 'Feature', tool: 'Tool', concept: 'Concept', wiki: 'Wiki' };
// The kind a row names, in any case, or the name a card already carries: render() reads cards() output again, so
// "Clip" must stay "Clip" (ov-related.js keeps the same rule).
const KIND_NAME = new Map([...Object.entries(KIND), ...Object.values(KIND).map((v) => [v.toLowerCase(), v])]);
const kindOf = (v) => KIND_NAME.get(String(v == null ? '' : v).trim().toLowerCase()) || '';
const QUERY = 'https://openvibe.network/api/frame/query';
const MEDIA = /^https:\/\/openvibe\.media\/[^\s"'<>]+$/;
// A parameter that carries a secret, however its name is spelled (token, accessToken, access-token, api_key, X-Amz-Signature,
// jsessionid), in the query, the path (;sid=) or the fragment (#access_token=). ov-related.js keeps the same rule.
const SECRET_WORD = /^(?:tokens?|keys?|sig|sign|signed|signature|password|passwd|pwd|pass|secret|auth|authorization|credentials?|session|sessid|sid|jwt|bearer|otp|ticket|hmac)$/;
const SECRET_RUN = /token|secret|passw|pwd|signature|apikey|accesskey|authkey|privatekey|secretkey|credential|session|bearer|jwt|hmac/;
function secretName(name) {
    const words = String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return words.some((w) => SECRET_WORD.test(w)) || SECRET_RUN.test(words.join(''));
}
function carriesSecret(u) {
    for (const m of (u.pathname + u.search + u.hash).matchAll(/(?:^|[?&#;/])([^?&#;/=]+)=/g)) {
        let name = m[1];
        try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { /* the name as written */ }
        if (secretName(name)) return true;
    }
    return false;
}
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const SITE_NAME = (host) => {
    const h = String(host || '').toLowerCase().replace(/^www\./, '');
    const m = /^openvibe\.([a-z]+)$/.exec(h);
    return m ? `OpenVibe.${m[1].charAt(0).toUpperCase()}${m[1].slice(1)}` : h;
};
let catalogHosts = null;
const ourHost = (host) => {
    if (!catalogHosts) catalogHosts = new Set((require('./crawl-sites.json').sites || []).map((s) => { try { return new URL(s.url).hostname.toLowerCase(); } catch { return ''; } }));
    return /(^|\.)openvibe\.[a-z]+$/.test(host) || catalogHosts.has(host);
};
/** An https address on an OpenVibe site that carries no secret; null when it is anything else. */
function safeUrl(value) {
    let u;
    try { u = new URL(String(value)); } catch { return null; }
    if (u.protocol !== 'https:' || u.username || u.password || !ourHost(u.hostname.toLowerCase().replace(/^www\./, ''))) return null;
    if (carriesSecret(u)) return null;
    return u;
}
/** One page however it is written: no www, no trailing slash, no fragment, any case (relative to `site` when it has no host). */
const normUrl = (value, site = '') => {
    try {
        const u = new URL(String(value), site ? `https://${String(site).replace(/^https?:\/\//i, '')}/` : undefined);
        return (u.protocol + '//' + u.host.replace(/^www\./i, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();
    } catch { return String(value || '').replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase(); }
};

// Blog's Search index contains only public, listable posts. Use the indexed identity, never the URL slug;
// a private/unknown result from another scope, another kind or an unrelated site is not a Blog post card.
const blogViewRef = (r, u) => r.scope === 'network' && (r.kind === 'document' || r.kind === 'Post') && r.owner === 'blog'
    && r.type === 'post' && u.protocol === 'https:' && u.hostname === 'openvibe.blog'
    && (r.visibility == null || r.visibility === 'public') && typeof r.id === 'string'
    && /^[A-Za-z0-9_-]{1,120}$/.test(r.id) ? 'blog:post:' + r.id : '';

/** The rows worth showing, as cards: [{ url, title, site, kind, snippet, image, at }]. */
function cards(rows, { site = '', here = '', limit = 6 } = {}) {
    const own = String(site || '').toLowerCase().replace(/^www\./, '');
    const max = Math.max(1, Math.min(12, Number(limit) || 6));
    const self = here ? normUrl(here, own) : '';
    const seen = new Set();
    const out = [];
    for (const r of Array.isArray(rows) ? rows : []) {
        const u = r && safeUrl(r.url || r.href);
        const title = clean(r && (r.title || r.name), 140);
        if (!u || !title) continue;
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        const key = normUrl(u.href);
        if ((own && host === own) || (self && key === self) || seen.has(key)) continue;
        seen.add(key);
        const snippet = clean(r.snippet || r.description || r.summary, 180);
        const viewRef = blogViewRef(r, u);
        const views = r.views != null && Number.isSafeInteger(Number(r.views)) && Number(r.views) >= 0 ? Number(r.views) : null;
        out.push({
            url: u.href, title, site: SITE_NAME(host), image: typeof r.image === 'string' && MEDIA.test(r.image) ? r.image : '',
            kind: kindOf(r.type || r.kind), snippet: snippet.toLowerCase() === title.toLowerCase() ? '' : snippet,
            at: Date.parse(String(r.published_at || r.at || '')) || 0,
            // render() normalises cards a second time; retain the canonical identity on these Blog rows only.
            ...(viewRef ? { scope: r.scope, owner: r.owner, type: r.type, id: r.id, ...(views != null ? { views } : {}) } : {}),
        });
        if (out.length >= max) break;
    }
    return out;
}

/**
 * The cards as the markup ov-related.css styles (`items` are cards from cards(), or rows with the same fields).
 * Returns '' when there is nothing to show, so a page never prints an empty section.
 */
function render({ title = 'Elsewhere on OpenVibe', items = [], q = '', site = '', here = '', limit = 6, css = '' } = {}) {
    const list = cards(items, { site, here, limit });
    if (!list.length) return '';
    const heading = clean(title, 80) || 'Elsewhere on OpenVibe';
    const row = list.map((it) => {
        const pic = it.image
            ? `<span class="ovrl-pic"><img src="${esc(it.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">${it.kind ? `<span class="ovrl-kind">${esc(it.kind)}</span>` : ''}</span>`
            : `<span class="ovrl-pic is-text">${it.snippet ? `<span class="ovrl-quote">${esc(it.snippet)}</span>` : `<span class="ovrl-big">${esc(it.kind || it.site)}</span>`}</span>`;
        const meta = [it.kind && !it.image ? it.kind : '', it.site].filter(Boolean).join(' · ');
        const ref = blogViewRef(it, new URL(it.url));
        const count = ref ? ` <span data-ov-view-count${it.views != null ? ` data-ov-views="${it.views}"` : ''}></span>` : '';
        return `<li><a class="ovrl-card" href="${esc(it.url)}" rel="noopener"${ref ? ` data-ov-view="${esc(ref)}"` : ''}>${pic}<span class="ovrl-t">${esc(it.title)}</span><span class="ovrl-s">${esc(meta)}${count}</span></a></li>`;
    }).join('');
    // data-ov-ssr tells ov-related.js the place is already drawn: it leaves the server's links alone. `css` is the address
    // of ov-related.css on this site: a reader without scripts gets the look too (the browser file reuses this link).
    return (css ? `<link id="ov-related-css" rel="stylesheet" href="${esc(css)}">` : '')
        + `<section class="ovrl" data-ov-related data-ov-ssr data-q="${esc(clean(q, 200))}" data-site="${esc(site)}" data-limit="${Math.max(1, Math.min(12, Number(limit) || 6))}">`
        + `<h2 class="ovrl-h">${esc(heading)}</h2><ul class="ovrl-row">${row}</ul></section>`;
}

const cache = new Map();
const CACHE_MS = 60_000;
const CACHE_MAX = 500;
/**
 * Cards for `q` from Network's public Search Fabric (the same call ov-related.js makes in the browser). Search's answer
 * is kept for a minute so a popular page costs one request; the cards are chosen from it for each caller, so one
 * page's `here` never decides another's. Never throws and never waits longer than `timeoutMs` (800): a slow or failed
 * Search means no section, never a slow page, and is not kept (the next page asks again).
 */
async function search(q, { site = '', here = '', limit = 6, fetch: fetchImpl, timeoutMs = 800, now = Date.now } = {}) {
    const query = clean(q, 200);
    if (!query) return [];
    const key = `${query}|${limit}`;
    const hit = cache.get(key);
    const at = now();
    if (hit && at - hit.at < CACHE_MS) return cards(hit.rows, { site, here, limit });
    const transport = typeof fetchImpl === 'function' ? fetchImpl : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!transport) return [];
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    // The clock ends the wait even for a transport that ignores the abort: an answer after it is dropped, not kept.
    const late = new Promise((done) => { timer = setTimeout(() => { if (ctl) ctl.abort(); done(null); }, timeoutMs); });
    const ask = (async () => {
        const res = await transport(`${QUERY}?q=${encodeURIComponent(query)}&scopes=network&limit=${Math.min(24, limit * 3)}`, { headers: { Accept: 'application/json' }, ...(ctl ? { signal: ctl.signal } : {}) });
        const json = res && res.ok ? await res.json() : null;
        return json && Array.isArray(json.results) ? json.results : null;
    })().catch(() => null);
    let rows = null;
    try { rows = await Promise.race([ask, late]); } finally { clearTimeout(timer); }
    if (!rows) return [];
    cache.delete(key);
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(key, { at, rows });
    return cards(rows, { site, here, limit });
}

module.exports = { cards, render, search, safeUrl, secretName, QUERY };
