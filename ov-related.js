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
    const CSS = `
.ovrl[hidden], .ovrl:empty { display: none; }
.ovrl { margin: 18px 0 6px; }
.ovrl-h { margin: 0 0 10px; font-size: 15px; font-weight: 700; color: var(--text-primary, #e6edf7); }
.ovrl-row { list-style: none; margin: 0; padding: 2px 2px 8px; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(150px, 190px); gap: 10px; overflow-x: auto; overflow-y: hidden; overscroll-behavior-x: contain; scroll-snap-type: x proximity; }
.ovrl-row > li { scroll-snap-align: start; min-width: 0; }
.ovrl-card { display: grid; gap: 6px; height: 100%; box-sizing: border-box; padding: 6px 6px 10px; border-radius: 12px; border: 1px solid var(--border, rgba(148, 163, 184, .22)); background: var(--bg-card, var(--bg-secondary, #131c2e)); color: var(--text-primary, #e6edf7); text-decoration: none; transition: border-color .15s, transform .15s; animation: ovrl-in .28s cubic-bezier(.2, .8, .2, 1) both; }
.ovrl-card:hover, .ovrl-card:focus-visible { border-color: var(--accent, #4f8cff); transform: translateY(-1px); }
.ovrl-card:focus-visible { outline: 2px solid var(--accent, #4f8cff); outline-offset: 2px; }
.ovrl-pic { display: grid; place-items: center; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: color-mix(in srgb, var(--accent, #4f8cff) 12%, transparent); color: var(--text-secondary, #96a7c2); font-size: 12px; font-weight: 700; }
.ovrl-pic > img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ovrl-pic { position: relative; }
.ovrl-pic.is-text { place-items: center start; padding: 10px 12px; box-sizing: border-box; text-align: left; background: color-mix(in srgb, var(--accent, #4f8cff) 9%, var(--bg-secondary, #182235)); }
.ovrl-quote { font-size: 12.5px; line-height: 1.35; color: var(--text-primary, #e6edf7); display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ovrl-quote::before { content: '\\201C'; color: var(--accent-light, var(--accent, #4f8cff)); font-weight: 800; margin-right: 2px; }
.ovrl-big { justify-self: center; font-size: 15px; font-weight: 800; letter-spacing: .02em; color: var(--accent-light, var(--accent, #6ea8ff)); }
.ovrl-kind { position: absolute; left: 6px; bottom: 6px; padding: 1px 7px; border-radius: 6px; font-size: 11px; font-weight: 700; color: #fff; background: rgb(0 0 0 / .62); }
.ovrl-pic.is-text .ovrl-kind { display: none; }
.ovrl-by { display: flex; align-items: center; gap: 6px; padding: 0 2px; min-width: 0; font-size: 12px; font-weight: 650; color: var(--text-primary, #e6edf7); }
.ovrl-by > img { width: 18px; height: 18px; border-radius: 50%; flex: none; object-fit: cover; }
.ovrl-by > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ovrl-t { padding: 0 2px; font-size: 13.5px; font-weight: 650; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.ovrl-s { padding: 0 2px; font-size: 12px; line-height: 1.35; color: var(--text-secondary, #96a7c2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
@keyframes ovrl-in { from { opacity: 0; transform: translateY(calc(6px * var(--ov-move, 1))); } }
html[data-ov-motion="off"] .ovrl-card { animation: none; transition: none; }
`;
    function css() {
        if (typeof document === 'undefined' || document.getElementById('ov-related-css')) return;
        const st = document.createElement('style'); st.id = 'ov-related-css'; st.textContent = CSS;
        (document.head || document.documentElement).appendChild(st);
    }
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
