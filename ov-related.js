/*!
 * ov-related.js (openvibe-shared 4.419.0): an item's relatives on the other OpenVibe sites.
 *
 * The owner, 12-12: "need to interconnect the websites and services between chat, community, deals, pics, video, etc
 * everything better" (plan 10r c: each item page shows related items on the other sites). Any page marks a place:
 *
 *   <section data-ov-related data-q="trail running shoes" data-site="openvibe.deals" data-limit="6"></section>
 *
 *   data-q      the item's own words (its title, a few tags): what to look for
 *   data-site   this site's host: its own results are left out (the page lists those itself)
 *   data-limit  1 to 12 cards (6)
 *   data-title  the heading ("Elsewhere on OpenVibe")
 *
 * The navbar loads this file when it sees the mark (its markup table). It asks Network's GET /api/frame/query (the
 * Search Fabric, scope network, kept 60 s; every site's connect-src allows openvibe.network) once the place nears the
 * screen, and draws a row of cards: the picture when it is on openvibe.media (every site shows those), else the site's
 * name; the title; the site. Nothing found, or Search not answering: the place stays empty and takes no room.
 * Text is text, links are https only. OVRelated.fill(el) draws one place now; OVRelated.scan(root) every place.
 */
(function (root) {
    'use strict';
    const CSS_REV = { 'ov-related.css': '73fb5bcf2d12' };
    // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
    const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
    function cssLink(id, file, rev, d) {
        d = d || (typeof document !== 'undefined' ? document : null);
        if (!d) return null;
        const have = d.getElementById(id);
        if (have) return have;
        const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
        const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
        (d.head || d.documentElement).appendChild(l);
        return l;
    }

    if (!root || root.OVRelated) return;
    const QUERY = 'https://openvibe.network/api/frame/query';
    const MEDIA = /^https:\/\/openvibe\.media\/[^\s"'<>]+$/;
    const SITE_NAME = (host) => {
        const h = String(host || '').toLowerCase().replace(/^www\./, '');
        const m = /^openvibe\.([a-z]+)$/.exec(h);
        return m ? `OpenVibe.${m[1].charAt(0).toUpperCase()}${m[1].slice(1)}` : h;
    };
    // A result's type as a word (Search's document types).
    const KIND = { paste: 'Paste', thread: 'Thread', post: 'Post', vod: 'Video', video: 'Video', clip: 'Clip', tld: 'Domain', place: 'Place', product: 'Product', deal: 'Deal', page: 'Page', channel: 'Channel', game: 'Game', job: 'Job', recipe: 'Recipe', pic: 'Picture', meme: 'Meme', track: 'Song', episode: 'Episode' };
    const ago = (t) => {
        if (!t) return '';
        const d = (Date.now() - t) / 86400000;
        if (d < 1) return 'today';
        if (d < 2) return 'yesterday';
        if (d < 30) return `${Math.floor(d)} days ago`;
        if (d < 365) return `${Math.floor(d / 30)} mo ago`;
        return `${Math.floor(d / 365)} y ago`;
    };
    const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : String(n));
    function css() { cssLink('ov-related-css', 'ov-related.css', CSS_REV['ov-related.css']); }
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u : null; } catch { return null; } };

    /** The results worth showing: https, another site, not this page, once each, at most `limit`. */
    function pick(results, { site = '', limit = 6, here = '' } = {}) {
        const own = String(site || '').toLowerCase().replace(/^www\./, '');
        const seen = new Set();
        const out = [];
        for (const r of Array.isArray(results) ? results : []) {
            const u = r && httpsUrl(r.url);
            if (!u || typeof r.title !== 'string' || !r.title.trim()) continue;
            const host = u.hostname.toLowerCase().replace(/^www\./, '');
            if (!/(^|\.)openvibe\.[a-z]+$/.test(host) || (own && host === own) || u.href === here || seen.has(u.href)) continue;
            seen.add(u.href);
            const title = r.title.replace(/\s+/g, ' ').trim().slice(0, 140);
            const snippet = typeof r.snippet === 'string' ? r.snippet.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
            // 4.440.0: what it is, when, and (once the index carries them) who posted it and how many saw it.
            const author = r.author && typeof r.author === 'object' && typeof r.author.name === 'string' && r.author.name.trim()
                ? { name: r.author.name.trim().slice(0, 60), avatar: typeof r.author.avatar === 'string' && MEDIA.test(r.author.avatar) ? r.author.avatar : '' } : null;
            const views = r.views != null && Number.isFinite(Number(r.views)) && Number(r.views) >= 0 ? Math.round(Number(r.views)) : null;
            out.push({ url: u.href, title, site: SITE_NAME(host), image: typeof r.image === 'string' && MEDIA.test(r.image) ? r.image : '',
                kind: KIND[String(r.type || '')] || '', snippet: snippet.toLowerCase() === title.toLowerCase() ? '' : snippet,
                at: Date.parse(String(r.published_at || '')) || 0, author, views });
            if (out.length >= limit) break;
        }
        return out;
    }

    function draw(place, items, heading) {
        place.textContent = '';
        if (!items.length) { place.hidden = true; return 0; }
        css();
        place.hidden = false;
        place.classList.add('ovrl');
        place.appendChild(el('h2', 'ovrl-h', heading));
        const row = el('ul', 'ovrl-row');
        for (const it of items) {
            const li = el('li');
            const a = el('a', 'ovrl-card'); a.href = it.url; a.rel = 'noopener';
            const pic = el('span', 'ovrl-pic');
            // 4.440.0 (the owner, 12-15: "previews don't work"): no picture is a text preview, the result's own words (or
            // what it is, large), not its site's name in an empty box.
            const textPreview = () => {
                pic.classList.add('is-text');
                pic.textContent = '';
                pic.appendChild(it.snippet ? el('span', 'ovrl-quote', it.snippet) : el('span', 'ovrl-big', it.kind || it.site));
            };
            if (it.image) {
                const img = document.createElement('img'); img.src = it.image; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
                img.addEventListener('error', () => { img.remove(); textPreview(); }, { once: true });
                pic.appendChild(img);
                if (it.kind) pic.appendChild(el('span', 'ovrl-kind', it.kind));
            } else textPreview();
            a.append(pic, el('span', 'ovrl-t', it.title));
            if (it.author) {
                const by = el('span', 'ovrl-by');
                if (it.author.avatar) { const f = document.createElement('img'); f.src = it.author.avatar; f.alt = ''; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer'; f.addEventListener('error', () => f.remove(), { once: true }); by.appendChild(f); }
                by.appendChild(el('span', '', it.author.name));
                a.appendChild(by);
            }
            const meta = [it.kind && !it.image ? it.kind : '', it.site, it.views != null ? `${count(it.views)} view${it.views === 1 ? '' : 's'}` : '', ago(it.at)].filter(Boolean);
            a.appendChild(el('span', 'ovrl-s', meta.join(' · ')));
            li.appendChild(a); row.appendChild(li);
        }
        place.appendChild(row);
        return items.length;
    }

    /** One place, now: its words asked of the Search Fabric, its cards drawn. → how many. */
    async function fill(place, opts) {
        const o = opts || {};
        if (!place || place.__ovrl) return 0;
        place.__ovrl = true;
        const q = String(place.getAttribute('data-q') || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (!q) { place.hidden = true; return 0; }
        const limit = Math.max(1, Math.min(12, Number(place.getAttribute('data-limit')) || 6));
        const heading = String(place.getAttribute('data-title') || '').trim().slice(0, 80) || 'Elsewhere on OpenVibe';
        const fetcher = o.fetch || root.fetch;
        let results = [];
        try {
            const r = await fetcher(`${o.query || QUERY}?q=${encodeURIComponent(q)}&scopes=network&limit=${Math.min(24, limit * 3)}`, { credentials: 'omit', headers: { Accept: 'application/json' } });
            const j = r && r.ok ? await r.json() : null;
            results = j && Array.isArray(j.results) ? j.results : [];
        } catch { results = []; }
        let here = '';
        try { here = root.location ? new URL(root.location.href).href : ''; } catch { here = ''; }
        return draw(place, pick(results, { site: place.getAttribute('data-site') || (root.location && root.location.hostname) || '', limit, here }), heading);
    }

    /** Every place under `scope`, each when it nears the screen (at once where there is no IntersectionObserver). */
    function scan(scope) {
        if (typeof document === 'undefined') return;
        const places = (scope || document).querySelectorAll ? (scope || document).querySelectorAll('[data-ov-related]') : [];
        for (const place of places) {
            if (place.__ovrlSeen) continue;
            place.__ovrlSeen = true;
            if (typeof root.IntersectionObserver !== 'function') { fill(place); continue; }
            const io = new root.IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fill(place); } }, { rootMargin: '600px 0px' });
            io.observe(place);
        }
    }

    root.OVRelated = { fill, scan, pick };
    if (typeof module === 'object' && module && module.exports) module.exports = root.OVRelated;
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan(document), { once: true });
        else scan(document);
        document.addEventListener('ov:boost:load', () => scan(document));
    }
})(typeof window !== 'undefined' ? window : globalThis);
