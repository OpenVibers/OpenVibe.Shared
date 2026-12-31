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
 *   data-terms  optional extra term ids/names the page knows it mentions (comma separated)
 *   data-self   optional term ids/urls that are this page's own subject (never suggested)
 *
 * The navbar loads this file when it sees the mark (its markup table). It asks Network's GET /api/frame/query (the
 * Search Fabric, scope network, kept 60 s; every site's connect-src allows openvibe.network) once the place nears the
 * screen, and draws a row of cards: the picture when it is on openvibe.media (every site shows those), else the site's
 * name; the title; the site. It also matches the item's words (and data-terms) against Network's shared term registry
 * (GET /api/v1/terms, kept five minutes) and adds cards for the terms it mentions — our sites, tools, pages and wiki
 * concepts — so shared terms suggest where to go even when Search finds nothing. Nothing found, or Search not
 * answering: the place stays empty and takes no room. Text is text, links are https only. OVRelated.fill(el) draws
 * one place now; OVRelated.scan(root) every place.
 */
(function (root) {
    'use strict';
    // BEGIN network origin policy (scripts/build-network-origin.js)
    function ovNetworkQuiet(scope = globalThis) {
        return scope.OV_LOCAL_QUIET === true || scope.window?.OV_LOCAL_QUIET === true;
    }
    function ovNetworkNamed(scope) {
        return (scope.document || scope.window?.document)?.documentElement?.getAttribute?.('data-ov-network') || scope.OV_NETWORK_ORIGIN;
    }
    function ovNetworkBase(value, scope) {
        const here = scope.location || scope.window?.location;
        try {
            const base = new URL(value, here?.href || here?.origin);
            return /^https?:$/.test(base.protocol) && !base.username && !base.password && !/(^|\.)openvibe\.network$/i.test(base.hostname) ? base : null;
        } catch { return null; }
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovNetworkQuiet(scope)) return input;
        const raw = typeof input === 'string' ? input : input?.url || input?.href;
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const named = ovNetworkNamed(scope);
        const base = typeof named === 'string' && named.trim() && ovNetworkBase(named.trim(), scope);
        if (!base) return null;
        try {
            const asked = new URL(raw, 'https://openvibe.network');
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    // END network origin policy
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
    const TERMS = 'https://openvibe.network/api/v1/terms';
    const MEDIA = /^https:\/\/openvibe\.media\/[^\s"'<>]+$/;
    const WORD = /[\p{L}\p{N}_]/u;
    const TERM_TTL = 5 * 60_000;
    const TERM_FAIL_TTL = 30_000;
    // The registry is an extra: when it has not answered in 4 s the place draws without it (Search's cards never wait on it).
    const TERM_WAIT = 4000;
    const termCache = new Map();
    const termAsking = new Map();
    const SITE_NAME = (host) => {
        const h = String(host || '').toLowerCase().replace(/^www\./, '');
        const m = /^openvibe\.([a-z]+)$/.exec(h);
        return m ? `OpenVibe.${m[1].charAt(0).toUpperCase()}${m[1].slice(1)}` : h;
    };
    // A result's type as a word (Search's document types).
    const KIND = { paste: 'Paste', thread: 'Thread', post: 'Post', vod: 'Video', video: 'Video', clip: 'Clip', tld: 'Domain', place: 'Place', product: 'Product', deal: 'Deal', page: 'Page', channel: 'Channel', game: 'Game', job: 'Job', recipe: 'Recipe', pic: 'Picture', meme: 'Meme', track: 'Song', episode: 'Episode', site: 'Site', feature: 'Feature', tool: 'Tool', concept: 'Concept', wiki: 'Wiki' };
    // The kind a row names, in any case, or a kind's own name (openvibe-shared/related keeps the same rule).
    const KIND_NAME = new Map([...Object.entries(KIND), ...Object.values(KIND).map((v) => [v.toLowerCase(), v])]);
    const kindOf = (v) => KIND_NAME.get(String(v == null ? '' : v).trim().toLowerCase()) || '';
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
    // https only, and never a link carrying a user name or password (as ov-terms.js's safeUrl refuses them), nor a
    // token, key, signature or session however its name is spelled, in the query, the path or the fragment
    // (openvibe-shared/related keeps the same rule for the cards the server prints).
    const SECRET_WORD = /^(?:tokens?|keys?|sig|sign|signed|signature|password|passwd|pwd|pass|secret|auth|authorization|credentials?|session|sessid|sid|jwt|bearer|otp|ticket|hmac)$/;
    const SECRET_RUN = /token|secret|passw|pwd|signature|apikey|accesskey|authkey|privatekey|secretkey|credential|session|bearer|jwt|hmac/;
    const secretName = (name) => {
        const words = String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        return words.some((w) => SECRET_WORD.test(w)) || SECRET_RUN.test(words.join(''));
    };
    const carriesSecret = (u) => {
        for (const m of (u.pathname + u.search + u.hash).matchAll(/(?:^|[?&#;/])([^?&#;/=]+)=/g)) {
            let name = m[1];
            try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { /* the name as written */ }
            if (secretName(name)) return true;
        }
        return false;
    };
    const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password && !carriesSecret(u) ? u : null; } catch { return null; } };
    // One page however it is written (no www, no trailing slash, no fragment, any case): this page and a repeat are one.
    const pageKey = (u) => (u.protocol + '//' + u.host.replace(/^www\./i, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();

    // Blog's Search index contains only public, listable posts. Use the indexed identity, never the URL slug;
    // a private/unknown result from another scope, another kind or an unrelated site is not a Blog post card.
    const blogViewRef = (r, u) => r.scope === 'network' && r.kind === 'document' && r.owner === 'blog'
        && r.type === 'post' && u.protocol === 'https:' && u.hostname === 'openvibe.blog'
        && (r.visibility == null || r.visibility === 'public') && typeof r.id === 'string'
        && /^[A-Za-z0-9_-]{1,120}$/.test(r.id) ? 'blog:post:' + r.id : '';

    /** The results worth showing: https, another site, not this page, once each, at most `limit`. */
    function pick(results, { site = '', limit = 6, here = '' } = {}) {
        const own = String(site || '').toLowerCase().replace(/^www\./, '');
        let self = '';
        try { self = here ? pageKey(new URL(String(here))) : ''; } catch { self = ''; }
        const seen = new Set();
        const out = [];
        for (const r of Array.isArray(results) ? results : []) {
            const u = r && httpsUrl(r.url);
            if (!u || typeof r.title !== 'string' || !r.title.trim()) continue;
            const host = u.hostname.toLowerCase().replace(/^www\./, '');
            const key = pageKey(u);
            if (!/(^|\.)openvibe\.[a-z]+$/.test(host) || (own && host === own) || (self && key === self) || seen.has(key)) continue;
            seen.add(key);
            const title = r.title.replace(/\s+/g, ' ').trim().slice(0, 140);
            const snippet = typeof r.snippet === 'string' ? r.snippet.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
            // 4.440.0: what it is, when, and (once the index carries them) who posted it and how many saw it.
            const author = r.author && typeof r.author === 'object' && typeof r.author.name === 'string' && r.author.name.trim()
                ? { name: r.author.name.trim().slice(0, 60), avatar: typeof r.author.avatar === 'string' && MEDIA.test(r.author.avatar) ? r.author.avatar : '' } : null;
            const views = r.views != null && Number.isFinite(Number(r.views)) && Number(r.views) >= 0 ? Math.round(Number(r.views)) : null;
            const viewRef = blogViewRef(r, u);
            out.push({ url: u.href, title, site: SITE_NAME(host), image: typeof r.image === 'string' && MEDIA.test(r.image) ? r.image : '',
                kind: kindOf(r.type), snippet: snippet.toLowerCase() === title.toLowerCase() ? '' : snippet,
                at: Date.parse(String(r.published_at || '')) || 0, author, views, ...(viewRef ? { viewRef } : {}) });
            if (out.length >= limit) break;
        }
        return out;
    }

    const clean = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
    const termKey = (v) => clean(v, 80).toLowerCase();
    function normUrl(value) {
        try {
            const u = new URL(String(value));
            return (u.origin + u.pathname).replace(/\/+$/, '').toLowerCase();
        } catch { return String(value || '').replace(/\/+$/, '').toLowerCase(); }
    }
    // As ov-terms.js: a capitalised one-word name opening a sentence ("Connect two phones") is the word, not the term.
    function sentenceStart(text, i) {
        let j = i - 1;
        while (j >= 0 && /\s/.test(text[j])) j--;
        if (j < 0) return true;
        return /[.!?:\n“"(]/.test(text[j]) && !/^\d$/.test(text[j - 1] || '');
    }
    function hasPhrase(text, needle, sensitive, bareStart) {
        if (!needle) return false;
        const hay = sensitive ? text : text.toLowerCase();
        const pin = sensitive ? needle : needle.toLowerCase();
        let from = 0;
        for (;;) {
            const i = hay.indexOf(pin, from);
            if (i < 0) return false;
            const before = i > 0 ? hay[i - 1] : '';
            const after = hay[i + pin.length] || '';
            if (!WORD.test(before) && !WORD.test(after) && (!sensitive || bareStart || !sentenceStart(hay, i))) return true;
            from = i + 1;
        }
    }
    /** A term name in text: longer phrases any case, one-word names with capitals case-sensitive. */
    function termInText(text, name, bareStart) {
        const raw = clean(name, 80);
        if (raw.length < 2) return false;
        const oneWord = !/\s/.test(raw);
        return hasPhrase(text, raw, oneWord && /^[A-Z]/.test(raw), bareStart);
    }
    function splitTokens(value) {
        const out = new Set();
        for (const raw of (Array.isArray(value) ? value : String(value == null ? '' : value).split(/[,\n]/))) {
            const t = clean(raw, 200);
            if (t) out.add(t);
        }
        return out;
    }
    function termCard(term, u) {
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        const kind = String(term.kind || '').toLowerCase();
        const title = clean(term.label || term.id, 140);
        if (!title) return null;
        const summary = clean(term.summary, 180);
        const site = term.site && /^[a-z0-9-]+$/.test(String(term.site))
            ? `OpenVibe.${String(term.site).charAt(0).toUpperCase()}${String(term.site).slice(1)}`
            : SITE_NAME(host);
        return {
            url: u.href, title, site, image: '',
            kind: KIND[kind] || (kind ? kind.charAt(0).toUpperCase() + kind.slice(1) : 'Page'),
            snippet: summary.toLowerCase() === title.toLowerCase() ? '' : summary,
            at: 0, author: null, views: null, term: String(term.id || title),
        };
    }

    /**
     * Shared-term suggestions: cards for registry terms named in the place's words (or in data-terms), safest URLs
     * only, this site's own site term and the page's own subject (self/here) never suggested, at most `limit`.
     */
    function pickTerms(text, terms, { site = '', limit = 6, here = '', self = '', explicit = '' } = {}) {
        const query = clean(text, 600);
        const own = String(site || '').toLowerCase().replace(/^www\./, '');
        const selfTokens = splitTokens(self);
        const selfKeys = new Set([...selfTokens].filter((x) => !/^https?:\/\//i.test(x)).map(termKey));
        const selfUrls = new Set([...selfTokens].filter((x) => /^https?:\/\//i.test(x)).map(normUrl));
        const explicitTokens = splitTokens(explicit);
        const explicitKeys = new Set([...explicitTokens].map(termKey));
        const explicitUrls = new Set([...explicitTokens].filter((x) => /^https?:\/\//i.test(x)).map(normUrl));
        const hereKey = here ? normUrl(here) : '';
        const seen = new Set();
        const found = [];
        for (const term of Array.isArray(terms) ? terms : []) {
            if (!term || typeof term !== 'object') continue;
            const u = httpsUrl(term.url);
            if (!u) continue;
            const host = u.hostname.toLowerCase().replace(/^www\./, '');
            if (!/(^|\.)openvibe\.[a-z]+$/.test(host)) continue;
            const kind = String(term.kind || '').toLowerCase();
            if (own && host === own && (kind === 'site' || !kind)) continue;
            if (hereKey && normUrl(u.href) === hereKey) continue;
            const id = String(term.id || '');
            const names = [term.label, ...(Array.isArray(term.aliases) ? term.aliases : [])].map((x) => clean(x, 80)).filter((x) => x.length >= 2);
            const keys = [id, ...names].map(termKey).filter(Boolean);
            if (keys.some((k) => selfKeys.has(k)) || selfUrls.has(normUrl(u.href))) continue;
            const explicitHit = keys.some((k) => explicitKeys.has(k)) || explicitUrls.has(normUrl(u.href));
            let matches = 0;
            if (query) for (const name of new Set(names)) if (termInText(query, name, !!term.bareStart)) matches++;
            if (!explicitHit && !matches) continue;
            const card = termCard(term, u);
            if (!card) continue;
            const key = normUrl(card.url);
            if (seen.has(key)) continue;
            seen.add(key);
            found.push({ card, score: (explicitHit ? 100 : 0) + matches * 10, order: found.length });
        }
        found.sort((a, b) => b.score - a.score || a.order - b.order);
        const lim = Number(limit);
        return found.slice(0, Math.max(0, Math.min(24, Number.isFinite(lim) ? lim : 6))).map((x) => x.card);
    }

    /** The registry, once per URL however many places ask at once; failed, malformed or late counts as failed (30 s). */
    function registryTerms(fetcher, url, now, wait) {
        if (typeof fetcher !== 'function') return Promise.resolve([]);
        const key = String(url || TERMS);
        const at = typeof now === 'function' ? Number(now()) : Date.now();
        const nowMs = Number.isFinite(at) ? at : Date.now();
        const hit = termCache.get(key);
        if (hit) {
            if (!hit.failed && nowMs - hit.at < TERM_TTL) return Promise.resolve(hit.terms);
            if (hit.failed && nowMs - hit.at < TERM_FAIL_TTL) return Promise.resolve([]);
        }
        if (termAsking.has(key)) return termAsking.get(key);
        const ask = new Promise((resolve) => {
            let settled = false;
            let clock = null;
            const ctl = typeof root.AbortController === 'function' ? new root.AbortController() : null;
            const end = (terms) => {
                if (settled) return;
                settled = true;
                if (typeof wait !== 'function' && clock != null && typeof root.clearTimeout === 'function') root.clearTimeout(clock);
                termAsking.delete(key);
                termCache.set(key, { at: nowMs, terms: terms || [], failed: !terms });
                resolve(terms || []);
            };
            const late = () => { if (settled) return; end(null); if (ctl) try { ctl.abort(); } catch { /* already done */ } };
            clock = typeof wait === 'function' ? wait(late, TERM_WAIT) : root.setTimeout(late, TERM_WAIT);
            Promise.resolve()
                .then(() => fetcher(key, { credentials: 'omit', headers: { Accept: 'application/json' }, ...(ctl ? { signal: ctl.signal } : {}) }))
                .then((r) => (r && r.ok ? r.json() : null))
                .then((j) => end(j && Array.isArray(j.terms) ? j.terms : null), () => end(null));
        });
        termAsking.set(key, ask);
        return ask;
    }

    async function searchTerms(fetcher, url, q, limit) {
        if (typeof fetcher !== 'function' || !q) return [];
        try {
            const r = await fetcher(`${url}?q=${encodeURIComponent(q)}&scopes=network&limit=${Math.min(24, limit * 3)}`, { credentials: 'omit', headers: { Accept: 'application/json' } });
            const j = r && r.ok ? await r.json() : null;
            return j && Array.isArray(j.results) ? j.results : [];
        } catch { return []; }
    }

    /** Search results first with room kept for matching shared terms; terms fill any spare cards. */
    function mergeCards(content, terms, limit) {
        const out = [];
        const seen = new Set();
        const add = (c) => {
            if (!c || !c.url || out.length >= limit) return false;
            const key = normUrl(c.url);
            if (seen.has(key)) return false;
            seen.add(key);
            out.push(c);
            return true;
        };
        const max = Math.max(0, Number(limit) || 6);
        if (!terms.length) {
            for (const c of content) { if (out.length >= max) break; add(c); }
            return out;
        }
        const reserve = Math.min(terms.length, Math.max(1, Math.ceil(max / 2)));
        const contentCap = Math.max(0, max - reserve);
        for (const c of content) { if (out.length >= contentCap) break; add(c); }
        for (const t of terms) add(t);
        for (const c of content) add(c);
        for (const t of terms) add(t);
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
            if (it.viewRef) a.setAttribute('data-ov-view', it.viewRef);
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
            const meta = [it.kind && !it.image ? it.kind : '', it.site, !it.viewRef && it.views != null ? `${count(it.views)} view${it.views === 1 ? '' : 's'}` : '', ago(it.at)].filter(Boolean);
            const line = el('span', 'ovrl-s', meta.join(' · '));
            if (it.viewRef) {
                const views = el('span'); views.setAttribute('data-ov-view-count', '');
                if (Number.isSafeInteger(it.views) && it.views >= 0) {
                    views.setAttribute('data-ov-views', String(it.views));
                    // Keep the index's existing visible count until the ordinary count renderer enhances this place.
                    views.textContent = `${count(it.views)} view${it.views === 1 ? '' : 's'}`;
                }
                line.append(' ', views);
            }
            a.appendChild(line);
            li.appendChild(a); row.appendChild(li);
        }
        place.appendChild(row);
        return items.length;
    }

    /** One place, now: its words asked of the Search Fabric and matched against shared terms. → how many. */
    async function fill(place, opts) {
        const o = opts || {};
        // A place the server already drew (openvibe-shared/related) keeps its links: they are in the HTML for crawlers.
        if (!place || place.__ovrl || place.getAttribute('data-ov-ssr') !== null) return 0;
        place.__ovrl = true;
        const q = String(place.getAttribute('data-q') || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        const termsAttr = String(place.getAttribute('data-terms') || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        if (!q && !termsAttr) { place.hidden = true; return 0; }
        const limit = Math.max(1, Math.min(12, Number(place.getAttribute('data-limit')) || 6));
        const heading = String(place.getAttribute('data-title') || '').trim().slice(0, 80) || 'Elsewhere on OpenVibe';
        const transport = o.fetch || root.fetch;
        const fetcher = typeof transport === 'function' ? (...args) => ovNetworkFetch((...xs) => transport.apply(root, xs), ...args) : null;
        // The page that asked, read before waiting: a Boost move while the answers come must not change what "here" is.
        let here = '';
        try { here = root.location ? new URL(root.location.href).href : ''; } catch { here = ''; }
        const site = place.getAttribute('data-site') || (root.location && root.location.hostname) || '';
        const self = place.getAttribute('data-self') || '';
        const termsPromise = Array.isArray(o.terms) ? Promise.resolve(o.terms)
            : registryTerms(fetcher, o.termsUrl || TERMS, o.now, o.wait);
        const [results, terms] = await Promise.all([
            searchTerms(fetcher, o.query || QUERY, q, limit),
            termsPromise,
        ]);
        // The page left while they came: nothing to draw into.
        if (place.isConnected === false) return 0;
        const content = pick(results, { site, limit: Math.min(24, Math.max(limit, limit * 3)), here });
        const termText = [q, termsAttr].filter(Boolean).join(' ');
        const termCards = pickTerms(termText, terms, {
            site, limit, here, self, explicit: termsAttr,
        });
        return draw(place, mergeCards(content, termCards, limit), heading);
    }

    /** Every place under `scope`, each when it nears the screen (at once where there is no IntersectionObserver). */
    function scan(scope) {
        if (typeof document === 'undefined') return;
        const places = (scope || document).querySelectorAll ? (scope || document).querySelectorAll('[data-ov-related]') : [];
        for (const place of places) {
            if (place.__ovrlSeen || place.getAttribute('data-ov-ssr') !== null) continue;
            place.__ovrlSeen = true;
            if (typeof root.IntersectionObserver !== 'function') { fill(place); continue; }
            const io = new root.IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fill(place); } }, { rootMargin: '600px 0px' });
            io.observe(place);
        }
    }

    root.OVRelated = { fill, scan, pick, pickTerms };
    if (typeof module === 'object' && module && module.exports) module.exports = root.OVRelated;
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan(document), { once: true });
        else scan(document);
        document.addEventListener('ov:boost:load', () => scan(document));
    }
})(typeof window !== 'undefined' ? window : globalThis);
