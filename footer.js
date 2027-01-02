/**
 * openvibe-shared/footer.js — the cross-site footer, the counterpart to navbar.js.
 *
 *   OpenVibeFooter.init({ service, variant, links, apiBase, mount, pulse })
 *   OpenVibeFooter.setVariant('full' | 'compact' | 'auto')  the page's own variant (SPA route changes)
 *   OpenVibeFooter.claim('compact' | 'full', key)      → release(): a part of the page asks for a variant while it needs
 *                                                       it (Live's channel while its stream is live: compact; offline:
 *                                                       the page's own full). Compact wins over full, any claim over the
 *                                                       page's own; releasing a claim brings back what is left.
 *   OpenVibeFooter.buildHTML(cfg)                      markup only — usable from Node for SSR
 *
 * Sites pass their own links; Shared owns the network directory, legal links and presentation.
 *
 * Variants:
 *   auto     full on the site's front page (and the paths in fullOn), compact everywhere else: a site looks like an app
 *            once someone is in it (the owner, 2026-10-28: "the full-size footer on the chat pages might be a little
 *            much … if we want to have that app-like design … make it a little more sleeker across sites"). On the
 *            server, ssr({ variant: 'auto', path }) picks with the request's path (no path: compact).
 *   full     the multi-column footer, for home and browse pages
 *   compact  one quiet line, for pages where the footer is not the point — a streamer's
 *            channel, a player, a tool someone is mid-task in. "More from OpenVibe" opens the
 *            whole footer in place (a <details>: no script needed, and every link stays in the
 *            page for crawlers, so a player page links the network as a home page does)
 *
 * The pulse line (full, and an opened compact one): what is happening on the network right now —
 * streams live, people watching, open sites, last week's views — from openvibe.network/api/frame/pulse,
 * read once the footer scrolls into view and every minute while it stays there; numbers only.
 *
 * The menu owns the signed-in shortcuts; the footer offers a compact sign-in to guests.
 *
 * The page's end (plan 280, the owner: "That huge wasted space … in between that and the footer … It's just waste"):
 * content ends, then 32 px on a computer (24 on a phone), then the footer — the footer's own margin-top is that
 * number and nothing else may add to it. A site's bottom padding above the footer is its own dead space and is
 * removed in that site (scripts/audit-page-end.js measures it on every home).
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;   // Node (SSR)
    if (typeof window !== 'undefined') window.OpenVibeFooter = api;           // browser
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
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
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovNetworkQuiet(scope) || ovNetworkNamed(scope) || typeof value !== 'string' || !value.trim()) return false;
        const base = ovNetworkBase(value.trim(), scope);
        if (!base) return false;
        scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
        return true;
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        return url === null ? Promise.reject(new TypeError('Network unavailable on this quiet page')) : fetcher(url, ...args);
    }
    function ovNetworkAsset(input) {
        return ovNetworkQuiet() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    // BEGIN username helpers (scripts/build-usernames.js)
    function ovAccountLabel(p) {
        const u = p?.username, d = p?.display_name;
        if (typeof u !== 'string') return '';
        return typeof d === 'string' && /^[A-Za-z0-9_]+$/.test(d) && /^[A-Za-z0-9_]+$/.test(u) &&
            d.toLowerCase() === u.toLowerCase() ? d : u;
    }
    // END username helpers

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


    const root = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : {});
    // §Z.3: a person's subject (usr_…), the only key a name effect hangs on. Never invented: what the session carries is what is used.
    const SUBJECT_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
    const subjectOf = (data) => {
        if (!data || typeof data !== 'object') return null;
        for (const key of ['subject', 'subject_id', 'user_subject', 'author_subject', 'owner_subject']) {
            const v = data[key];
            if (typeof v === 'string' && SUBJECT_RE.test(v)) return v;
            if (v && typeof v === 'object' && typeof v.id === 'string' && SUBJECT_RE.test(v.id)) return v.id;
        }
        return null;
    };
    const subjectAttr = (data) => { const s = subjectOf(data); return s ? ` data-ov-subject="${s}"` : ''; };
    // Every name under the scope wears its effect, hat and badge (items.js; items.css). Never throws: a name stays plain.
    const wearNames = (scope) => { try { const OV = root.OV || (root.window && root.window.OV); if (OV && typeof OV.names === 'function') OV.names(scope); } catch { /* names stay plain */ } };
    // Where this file was served from: shipped.js is loaded from the same place (the site's own
    // /shared/ copy, or openvibe.network), so the site's CSP already allows it.
    const OWN_SRC = (function () { try { return document.currentScript && document.currentScript.src ? document.currentScript.src : null; } catch { return null; } })();
    // ── Frame data (https://openvibe.network/api/frame) ─────────────────────────────
    // Sites ordered by real use, footer copy and per-site legal links. Cached per host for 30
    // minutes in localStorage and refreshed in the background, so pages paint from cache and the
    // order never jumps while someone is looking at it. Defined once, shared by navbar + footer.
    const OVFrame = root.OpenVibeFrame || root.OpenVibeChrome || (root.OpenVibeFrame = root.OpenVibeChrome = (function () {
        const KEY = 'ov_frame_v2', TTL = 30 * 60000;   // v2: every site, with its launcher group
        let inflight = null;
        const host = () => (typeof location !== 'undefined' ? location.hostname : '');
        const https = (u) => { try { return new URL(u).protocol === 'https:'; } catch { return false; } };
        function clean(d) {
            if (!d || !Array.isArray(d.nav)) return null;
            const link = (l) => (l && typeof l.name === 'string' && https(l.url) ? { id: String(l.id || ''), name: l.name.slice(0, 60), url: l.url, icon: String(l.icon || ''), tagline: String(l.tagline || '').slice(0, 80), group: String(l.group || '').slice(0, 20) } : null);
            const f = d.footer || {}, lg = f.legal || {};
            return { nav: d.nav.map(link).filter(Boolean).slice(0, 60), groups: (Array.isArray(d.groups) ? d.groups : []).filter(g => g && typeof g.id === 'string' && typeof g.name === 'string').slice(0, 10).map(g => ({ id: g.id.slice(0, 20), name: g.name.slice(0, 40) })), soon: (d.soon || []).map(link).filter(Boolean).slice(0, 24),
                footer: { blurb: String(f.blurb || '').slice(0, 200), discover: (f.discover || []).map(link).filter(Boolean).slice(0, 6), popular: (f.popular || []).map(link).filter(Boolean).slice(0, 10),
                    legal: https(lg.terms) && https(lg.privacy) && https(lg.dmca) ? { terms: lg.terms, privacy: lg.privacy, dmca: lg.dmca } : null },
                // Whichever Frame loads first writes the shared menu cache.
                cards: Array.isArray(d.cards) ? d.cards.slice(0, 12) : [], next: d.next && typeof d.next === 'object' ? d.next : null,
                discover_ids: Array.isArray(d.discover_ids) ? d.discover_ids.slice(0, 40) : [], menu: d.menu && https(d.menu.beacon) ? { beacon: d.menu.beacon } : null };
        }
        function cached() { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && c.host === host() && c.data ? c : null; } catch { return null; } }
        function refresh() {
            if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(null);   // server-side render: never call out
            if (inflight || typeof fetch === 'undefined') return inflight || Promise.resolve(null);
            inflight = ovFetch('https://openvibe.network/api/frame?host=' + encodeURIComponent(host()), { credentials: 'omit' })
                .then(r => (r.ok ? r.json() : null)).then(clean)
                .then(d => { if (d) { try { localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), host: host(), data: d })); } catch { /* */ } } return d; })
                .catch(() => null);
            return inflight;
        }
        /** Cached data now (or null); `onFirst` fires once when a first-ever fetch lands. */
        function get(onFirst) {
            const c = cached();
            if (!c || Date.now() - c.at > TTL) { const p = refresh(); if (!c && onFirst) p.then(d => { if (d) onFirst(d); }); }
            return c ? c.data : null;
        }
        return { get, refresh };
    })());

    const NETWORK_URL = 'https://openvibe.network';
    const STATS_URL = 'https://openvibe.report/stats';   // every site's numbers, open to all
    const REPORT_URL = 'https://openvibe.help/tickets/new';
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // The eight groups, in the menu's order (OpenVibe.Network frame/sites.js GROUPS, the owner's regrouping of
    // 2026-11-10). The Network column links each group's section on /sites; the Frame's `groups` replaces these names
    // and order when it answers, so the footer, the launcher and the home pages read the same list.
    const GROUP_LINKS = [
        { id: 'watch', name: 'Watch & stream' },
        { id: 'talk', name: 'Talk & belong' },
        { id: 'play', name: 'Play' },
        { id: 'read', name: 'Read & ask' },
        { id: 'shop', name: 'Shop & money' },
        { id: 'tools', name: 'Free tools' },
        { id: 'make', name: 'Make with AI' },
        { id: 'build', name: 'For developers' },
    ];
    const groupHref = (id) => `${NETWORK_URL}/sites#group-${encodeURIComponent(id)}`;
    const NETWORK = GROUP_LINKS.map(({ id, name }) => ({ id, name, url: groupHref(id), desc: '' }));
    // The front door for agents (12-17, M19): people land on the HTML page; agents get the Markdown by the
    // .md convention. Appended after the Frame's groups too (see buildHTML), not only here.
    const AGENTS_LINK = { id: 'agents', name: 'For AI agents', url: `${NETWORK_URL}/agents`, desc: '' };
    // crawl-sites.json is the public directory snapshot: SSR has no network, and the live Frame replaces it.
    const DIRECTORY = {
        "watch": "live media-hub~Video~https://openvibe.video/ media party pics download tours cam stream~Restream~https://openre.stream/",
        "talk": "community chat tips vip~VIP network help mail~Email~https://openvibe.email/",
        "play": "games fun inventory~https://openvibe.my/inventory casino surf quest meme",
        "read": "news report blog wiki vision today search~https://search.openvibe.network/",
        "shop": "coupons deals reviews trade rent work shoes~https://open.shoes/",
        "tools": "tools design host food domains image~Studio~https://openvibe.studio/ lock~Locker~https://openvibe.locker/",
        "make": "bot space actor codes computer link connect~https://connect.openvibe.link/",
        "build": "exchange services events run zone watch git~https://git.openvibe.codes/",
    };
    const directorySites = () => Object.entries(DIRECTORY).flatMap(([group, list]) => list.split(' ').map(entry => {
        const [id, label, address] = entry.split('~');
        const url = address || (label && label.startsWith('https:') ? label : 'https://openvibe.' + id + '/');
        const name = label && !label.startsWith('https:') ? label : id.charAt(0).toUpperCase() + id.slice(1);
        return { id, name, url, group, icon: id };
    }));
    const sameUrl = (u) => String(u || '').replace(/\/+$/, '');
    const siteKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
    const mark = (id, size = 18) => `<span class="ov-mark" data-size="${size}" style="width:${size}px" data-wide data-variant="${esc(siteKey(id))}" data-static="1" aria-hidden="true"></span>`;
    // The footer owns the 18px slot; the menu owns the artwork, not this element.
    // On a server footer-server.js hands over the stylesheet's text (for CSS, below): this file is a browser's and reads no other file.
    let onServer = null;
    // The short product colour list is checked against icons/product-colors.json.
    const productInk = {ai:'#a77bff',actor:'#7c8cff',bot:'#38bdf8',codes:'#2dd4bf',community:'#4ade80',compare:'#d4e157',games:'#ffb347',live:'#ff4d6d',video:'#ff8a5c',services:'#f472b6',exchange:'#c084fc'};
    function placeGlyph(id) {
        const key = siteKey(id) || 'network';
        let h = 7; for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) % 360;
        const ink = productInk[key === 'media-hub' ? 'video' : key] || `hsl(${h} 65% 55%)`;
        // A server prints the links and a letter in the mark's place, never 55 drawings on every page of every site: ov-icons.js, which
        // a browser keeps for a year, draws them in the same 18 px when it arrives (it looks for data-ovf-pending itself).
        const icons = onServer ? null : root.OpenVibeIcons;
        const svg = icons?.bareGlyph?.(key);
        return `<i class="ovf-glyph" data-icon="${key}"${svg ? '' : ' data-ovf-pending'} aria-hidden="true" style="--ink:${ink}">${svg || esc(key[0].toUpperCase())}</i>`;
    }
    function currentSite(c, n) {
        if (n.id === c.service || (c.service === 'openre' && n.id === 'stream')) return true;
        if (typeof location === 'undefined') return sameUrl(c.siteUrl) === sameUrl(n.url);
        try { return new URL(n.url).hostname === location.hostname && (new URL(n.url).pathname === '/' || location.pathname.startsWith(new URL(n.url).pathname)); } catch { return false; }
    }
    // Tool subdomains have no site of their own; brandFor names them "<Sub>.OpenVibe.Tools".
    const TOOL_FAMILIES = new Set(['dev', 'net', 'img', 'audio', 'docs', 'text', 'yt']);

    // How OpenVibe works, plainly (4.414.0): one page for the whole network, on openvibe.network.
    const HOW = '<a href="https://openvibe.network/how-it-works">How OpenVibe works</a>';
    const LEGAL = [
        { key: 'terms', name: 'Terms of Service', path: '/terms', fallback: 'https://openvibe.live/terms' },
        { key: 'privacy', name: 'Privacy Policy', path: '/privacy', fallback: 'https://openvibe.live/privacy' },
        { key: 'dmca', name: 'DMCA', path: '/dmca', fallback: 'https://openvibe.live/dmca' },
    ];

    // "Report a problem" on every site: a ticket on openvibe.help with this site and page filled in (OpenVibe.Help#81).
    // The page is the origin and path only, since a query or fragment can carry a sign-in code or a token. Rendered on
    // the server the page is unknown, so a click fills it in at that moment (a single-page app's route counts).
    function reportHref() {
        try {
            if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return REPORT_URL;
            return `${REPORT_URL}?${new URLSearchParams({ site: location.hostname.replace(/^www\./, ''), page: (location.origin + location.pathname).slice(0, 500) })}`;
        } catch { return REPORT_URL; }
    }
    const reportLink = () => `<a href="${esc(reportHref())}" data-ov-report>Report a problem</a>`;

    const SOCIAL = [
        { name: 'GitHub', icon: 'github', url: 'https://github.com/OpenVibers' },
        { name: 'Discord', icon: 'discord', url: 'https://discord.gg/M6MuRUaeJj' },
    ];

    // Structured data (schema.org JSON-LD; the network SEO pass of 2026-11-21: 48 of 67 sites carried none). Every site
    // names the same organization by one @id, and itself as a WebSite it publishes. Google reads JSON-LD anywhere in the
    // page, and also when a script adds it, so the server footer carries it and init() adds the WebSite where it is
    // missing.
    const ORG_ID = `${NETWORK_URL}/#org`;   // the id seo.jsonLd.organization() uses: one organization, wherever a page names it
    const ORG = { '@type': 'Organization', '@id': ORG_ID, name: 'OpenVibe', url: `${NETWORK_URL}/`, logo: `${NETWORK_URL}/assets/logo-512.png`, sameAs: ['https://github.com/OpenVibers'] };
    // Sites whose address is not openvibe.<service>.
    const SITE_URLS = { openre: 'https://openre.stream', shoes: 'https://open.shoes', search: 'https://search.openvibe.network', ai: 'https://ai.openvibe.services', mail: 'https://openvibe.email', inventory: 'https://openvibe.my/inventory', play: 'https://play.openvibe.games' };
    /** This site's address: the page's, the one the site passed, or the one its service names (null when unsure). */
    function siteUrlOf(c) {
        if (c.siteUrl && /^https:\/\/[a-z0-9.-]+(\/[^\s]*)?$/i.test(c.siteUrl)) return String(c.siteUrl).replace(/\/+$/, '');
        if (typeof location !== 'undefined' && location.origin && /^https:/.test(location.origin)) return location.origin;
        const s = String(c.service || '');
        if (SITE_URLS[s]) return SITE_URLS[s];
        if (TOOL_FAMILIES.has(s)) return `https://${s}.openvibe.tools`;
        return /^[a-z]{2,12}$/.test(s) ? `https://openvibe.${s}` : null;
    }
    /**
     * The structured data the footer carries, as microdata (4.336.0; was a JSON-LD script): the organization, and the
     * site when its address is known. Microdata leaves a page's JSON-LD to the page alone (one script, the page's own
     * Recipe, JobPosting or VideoObject, and none on a private page) while search engines read the same facts.
     */
    function structuredData(c) {
        const url = siteUrlOf(c);
        const org = (inner) => `<div itemscope itemtype="https://schema.org/Organization" itemid="${ORG_ID}"${inner ? ' itemprop="publisher"' : ''}><meta itemprop="name" content="${esc(ORG.name)}">`
            + (inner ? '' : `<link itemprop="url" href="${esc(ORG.url)}"><link itemprop="logo" href="${esc(ORG.logo)}">${ORG.sameAs.map((s) => `<link itemprop="sameAs" href="${esc(s)}">`).join('')}`) + '</div>';
        const site = url ? `<div itemscope itemtype="https://schema.org/WebSite" itemid="${esc(url)}/#site"><meta itemprop="name" content="${esc(c.brandName || brandFor(c.service))}"><link itemprop="url" href="${esc(url)}/"><meta itemprop="inLanguage" content="en">${org(true)}</div>` : '';
        return `<div class="ovf-ld" data-ovf-ld hidden>${org(false)}${site}</div>`;
    }

    const DEFAULTS = {
        siteUrl: null,               // this site's https origin, for its structured data (else from the service id)
        structuredData: true,        // false: the site writes its own Organization/WebSite JSON-LD
        service: null,               // 'live' | 'tools' | 'dev' | … (auto-detected when omitted)
        brandName: null,
        tagline: 'Open source and community run',
        variant: 'full',             // 'full' | 'compact' | 'auto'
        fullOn: ['/'],               // with variant 'auto': the paths that get the full footer
        mount: '#ov-footer',
        links: [],                   // [{ heading, items: [{ name, url, onclick? }] }]
        legalBase: null,             // origin that hosts /terms, /privacy, /dmca for this site
        apiBase: NETWORK_URL,
        user: null,
        showNetwork: true,
        showAccount: true,
        sitemap: '/sitemap.xml',
        shipped: true,               // the "shipped X ago" line (openvibe-shared/shipped.js)
        pulse: true,                 // the network-right-now line (openvibe.network/api/frame/pulse)
        updates: null,               // this site's update log; default: openvibe.network/updates?site=<host>
        fold: true,                  // ssr: the footer is a block of the shared fold (docs/fold.md); false: never folded
    };

    // A site's options over the defaults. An option the site left undefined (a config object passed through with a
    // key it never set) keeps the default: the network list goes away only when a site says showNetwork: false.
    function withDefaults(...parts) {
        const out = { ...DEFAULTS };
        for (const part of parts) for (const [k, v] of Object.entries(part || {})) if (v !== undefined) out[k] = v;
        return out;
    }

    let _cfg = { ...DEFAULTS };
    let _mounted = null;
    const _claims = new Map();   // key → 'compact' | 'full' (claim())
    /** 'auto' for a path: full on the front page and the paths in fullOn, compact elsewhere (no path: compact). */
    function autoFor(path, fullOn) {
        if (typeof path !== 'string' || !path) return 'compact';
        const p = path.replace(/[?#].*$/, '').replace(/(.)\/+$/, '$1') || '/';
        return (Array.isArray(fullOn) && fullOn.length ? fullOn : ['/']).includes(p) ? 'full' : 'compact';
    }
    const herePath = () => (typeof location !== 'undefined' && location.pathname) || '/';
    /** The variant shown: a compact claim, else a full one, else the page's own ('auto' read from where the page is). */
    function shownVariant(base) {
        const asked = [..._claims.values()];
        if (asked.includes('compact')) return 'compact';
        if (asked.includes('full')) return 'full';
        if (base === 'auto') return autoFor(herePath(), _cfg.fullOn);
        return base === 'compact' ? 'compact' : 'full';
    }

    function detectService() {
        if (typeof location === 'undefined') return 'network';
        const h = location.hostname;
        if (h.endsWith('openvibe.live')) return 'live';
        if (h.endsWith('openvibe.network')) return 'network';
        if (h.endsWith('openvibe.games')) return 'games';
        if (/(^|\.)openre\.stream$/.test(h)) return 'openre';
        const tld = /(?:^|\.)openvibe\.([a-z]+)$/.exec(h);
        if (tld && tld[1] !== 'tools' && TLD_LABELS[tld[1]]) return tld[1];
        const sub = h.replace(/\.openvibe\.tools$/, '');
        return sub === h ? 'tools' : (sub || 'tools');
    }

    const TLD_LABELS = { live: 'Live', tools: 'Tools', network: 'Network', media: 'Media', games: 'Games', community: 'Community', chat: 'Chat', codes: 'Codes', blog: 'Blog', wiki: 'Wiki', news: 'News', reviews: 'Reviews', tips: 'Tips', vip: 'VIP', trade: 'Trade', host: 'Host', deals: 'Deals', coupons: 'Coupons' };
    /** The full site name from the hostname — the same spelling the navbar uses (Pastes.OpenVibe.Tools). */
    function brandFor(service) {
        // The navbar already resolved the spelling (MergePDF, JSON, Pastes…): reuse it so the two
        // never disagree on the same page.
        try { const nb = typeof window !== 'undefined' && window.OpenVibeNavbar && window.OpenVibeNavbar.brand && window.OpenVibeNavbar.brand(); if (nb && nb.name) return nb.name; } catch { /* */ }
        const h = typeof location !== 'undefined' ? location.hostname.toLowerCase() : '';
        const cap = (w) => w ? w.charAt(0).toUpperCase() + w.slice(1) : '';
        let m = h.match(/^(?:(.+)\.)?openvibe\.([a-z]+)$/);
        if (m) { const sub = m[1] && m[1] !== 'www' ? m[1] : null; return [sub ? (sub.length <= 4 ? sub.toUpperCase() : cap(sub)) : null, 'OpenVibe', TLD_LABELS[m[2]] || cap(m[2])].filter(Boolean).join('.'); }
        if ((m = h.match(/^(?:(.+)\.)?openre\.stream$/))) return 'OpenRe.Stream';
        if ((m = h.match(/^(?:(.+)\.)?open\.([a-z]+)$/))) return `Open.${TLD_LABELS[m[2]] || cap(m[2])}`;
        if (service && TLD_LABELS[service]) return `OpenVibe.${TLD_LABELS[service]}`;
        if (TOOL_FAMILIES.has(service)) return `${cap(service)}.OpenVibe.Tools`;
        return 'OpenVibe';
    }

    function legalHref(item, cfg) {
        // Each site answers for itself: the Frame service names this domain's own documents.
        const frame = cfg._frame;
        if (frame && frame.footer.legal && !cfg.legalBase) return frame.footer.legal[item.key];
        // Policies live on whichever site owns them; a tool subdomain links out rather than 404ing.
        if (cfg.legalBase) return cfg.legalBase.replace(/\/$/, '') + item.path;
        if (typeof location !== 'undefined' && location.hostname.endsWith('openvibe.live')) return item.path;
        return item.fallback;
    }

    // ── Icons ──────────────────────────────────────────────────
    // Inline shared glyphs keep the footer independent of icon fonts.
    const ICONS = {
        github: '<path fill="currentColor" stroke="none" d="M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.7-.2.7-.5v-1.7c-2.7.6-3.3-1.2-3.3-1.2-.4-1.1-1.1-1.4-1.1-1.4-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.2-4.5-1.1-4.5-4.8 0-1.1.4-1.9 1-2.6-.1-.2-.4-1.2.1-2.6 0 0 .8-.3 2.7 1a9.3 9.3 0 0 1 4.9 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.6.6.7 1 1.5 1 2.6 0 3.7-2.3 4.6-4.5 4.8.4.3.7.9.7 1.800v2.700c0 .3.2.6.7.5A9.8 9.8 0 0 0 12 2.200z"/>',
        discord: '<path fill="currentColor" stroke="none" d="M19.3 5.300a16.5 16.5 0 0 0-4.1-1.300l-.5 1a15.3 15.3 0 0 0-5.4 0l-.5-1a16.5 16.5 0 0 0-4.1 1.300C2.1 9.2 1.4 13 1.7 16.700a16.6 16.6 0 0 0 5.1 2.600l1.1-1.800c-.6-.2-1.2-.5-1.7-.8l.4-.3a11.8 11.8 0 0 0 10.8 0l.4.3c-.5.3-1.1.6-1.7.8l1.1 1.800a16.6 16.6 0 0 0 5.1-2.600c.4-4.3-.7-8.1-3-11.400zM8.7 14.400c-1 0-1.8-.9-1.8-2.100s.8-2.1 1.8-2.1 1.9 1 1.8 2.100c0 1.2-.8 2.1-1.8 2.100zm6.6 0c-1 0-1.8-.9-1.8-2.100s.8-2.1 1.8-2.1 1.9 1 1.8 2.100c0 1.2-.8 2.1-1.8 2.100z"/>',
        sitemap: '<rect x="9" y="3.5" width="6" height="4.5" rx="1"/><rect x="3" y="16" width="6" height="4.5" rx="1"/><rect x="15" y="16" width="6" height="4.5" rx="1"/><path d="M12 8v4M6 16v-2.500h12V16"/>',
        arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
        channel: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.800a6 6 0 0 0 0 8.400M16.2 7.800a6 6 0 0 1 0 8.400M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
        dashboard: '<path d="M4.5 17a8 8 0 1 1 15 0M12 13l3.5-4"/><circle cx="12" cy="13.5" r="1.3"/>',
        account: '<circle cx="12" cy="9" r="3.2"/><path d="M5.5 19a6.5 6.5 0 0 1 13 0"/>',
        themes: '<path d="M12 4.500a7.5 7.5 0 1 0 0 15c1 0 1.6-.8 1.2-1.7-.5-1.1.3-2.3 1.5-2.300h1.600a3.2 3.2 0 0 0 3.2-3.200C19.5 8 16.2 4.5 12 4.500z"/><circle cx="8.5" cy="11" r=".7"/><circle cx="11.5" cy="8" r=".7"/><circle cx="15" cy="9" r=".7"/>',
        tools: '<path d="M14.5 5.500a4 4 0 0 0-5.2 5.200L4.5 15.500a1.8 1.8 0 0 0 2.5 2.500l4.8-4.800a4 4 0 0 0 5.2-5.200l-2.6 2.6-2.1-.5-.5-2.100z"/>',
        // 4.188.0: the strip's icons, drawn by openvibe-shared/glyphs.js (the same hand) for the counts and the
        // items a site declares. A name the set does not carry falls back to the arrow above.
        members: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 4.8a3.2 3.2 0 0 1 0 6.4M18 14.8c1.9.6 3 2.4 3 5.2"/>',
        video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
        clipboard: '<rect x="5.5" y="5" width="13" height="16" rx="2"/><path d="M9 5V3.5h6V5M9 11h6M9 15h4"/>',
        image: '<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
        news: '<path d="M4 5h13v14a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2Z"/><path d="M17 9h3v10a2 2 0 0 1-2 2M7.5 9h6M7.5 12.5h6M7.5 16h3.5"/>',
        clapper: '<path d="M3.5 10h17v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1Z"/><path d="M3.5 10 2.9 6.6l16.4-3 .7 3.6ZM8 5.7l2.3 3.3M13.3 4.7l2.3 3.3"/>',
        film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21"/>',
        game: '<rect x="2.5" y="7" width="19" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3M15.5 12h.01M18 13.5h.01"/>',
        live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
        chart: '<path d="M4 4v16h16"/><path d="m7.5 14.5 3.5-4 3 2.5 5-6"/>',
        star: '<path d="m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6Z"/>',
        sites: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.7"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.7"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.7"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.7"/>',
    };
    const icon = (name) => `<svg class="ovf-ic" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${(ICONS[name] || ICONS.arrow)}</svg>`;

    // ── Markup ─────────────────────────────────────────────────
    function linkTag(raw) {
        // Items are { name, url }; { label, href } (the navbar's shape) is read the same, so a site that
        // passes it does not get empty links.
        const item = { ...raw, name: raw.name ?? raw.label, url: raw.url ?? raw.href };
        // Our own sites open in this tab (the sign-in hand-off follows the click); the rest of the web in a new one.
        const own = /^https:\/\/([a-z0-9-]+\.)*(openvibe\.[a-z]+|openre\.stream)(\/|$)/i.test(item.url);
        const rel = /^https?:\/\//.test(item.url) && !own ? ' target="_blank" rel="noopener"' : '';
        const onclick = item.onclick ? ` onclick="${esc(item.onclick)}"` : '';
        const title = item.desc ? ` title="${esc(item.desc)}"` : '';
        return `<a href="${esc(item.url)}"${rel}${onclick}${title}>${esc(item.name)}</a>`;
    }

    /** The "🚀 shipped X ago: …" line, filled by shipped.js from the network changelog; hidden until then. */
    function shippedLine(c) {
        if (c.shipped === false) return '';
        const host = typeof location !== 'undefined' ? location.hostname : '';
        const updates = c.updates || `${NETWORK_URL}/updates?site=${encodeURIComponent(host || c.service || '')}`;
        return `<a class="ovf-shipped" data-ov-shipped="latest" data-service="${esc(c.service || 'auto')}" href="${esc(updates)}" hidden></a>`;
    }
    function updatesHref(c) {
        const host = typeof location !== 'undefined' ? location.hostname : '';
        return c.updates || `${NETWORK_URL}/updates?site=${encodeURIComponent(host || c.service || '')}`;
    }

    function buildHTML(cfg) {
        const c = withDefaults(cfg);
        const service = c.service || detectService();
        const brand = c.brandName || brandFor(service);
        const frame = c._frame = c._frame || OVFrame.get(() => { try { render(); } catch { /* */ } });
        c.service = service;
        const fallback = directorySites();
        const names = new Map(fallback.map(n => [n.id, n.group]));
        const seen = new Set();
        const nav = (frame && Array.isArray(frame.nav) && frame.nav.length ? frame.nav : fallback).filter(n => {
            if (!n || !n.id || !n.name || !/^https:\/\//.test(n.url) || seen.has(n.id) || seen.has(sameUrl(n.url))) return false;
            seen.add(n.id); seen.add(sameUrl(n.url)); return true;
        }).map(n => ({ ...n, group: n.group || names.get(n.id) || 'build' }));
        const network = frame && Array.isArray(frame.groups) && frame.groups.length ? frame.groups : GROUP_LINKS;
        const tagline = (cfg && cfg.tagline) || 'Open source and community run';
        // The Frame's related links are already selected for this site. Only a supplied reason (or its nav tagline)
        // makes a recommendation; don't invent activity, and don't suggest the current site's own page.
        const discover = (frame?.footer?.discover || []).map(d => {
            const match = nav.find(n => sameUrl(n.url) === sameUrl(d.url)) || nav.find(n => { try { return new URL(n.url).origin === new URL(d.url).origin; } catch { return false; } });
            return { ...d, reason: d.tagline || match?.tagline, match };
        }).filter(d => d.reason && (!d.match || !currentSite(c, d.match))).slice(0, 3);
        const inner = { network, nav, discover, brand, tagline };
        const year = new Date().getFullYear();
        const legal = `<nav class="ovf-legal-inline" aria-label="Legal">${HOW}${LEGAL.map(l => `<a href="${esc(legalHref(l, c))}">${esc(l.name.replace(' of Service', '').replace(' Policy', ''))}</a>`).join('')}${reportLink()}${c.shipped === false ? '' : `<a href="${esc(updatesHref(c))}">Updates</a>`}<a href="${NETWORK_URL}/my">Language</a><a href="https://openvibe.design/look">Look</a></nav>`;
        inner.legal = legal;
        if (c.variant === 'compact') {
            return `<div class="ovf-inner ovf-inner--compact">
                <a class="ovf-brand ovf-brand--sm" href="/">${mark(service, 28)}<span>${esc(brand)}</span></a>
                ${legal}${shippedLine(c)}<span class="ovf-compact-meta">Open source · ${year}</span>
            </div><details class="ovf-expand"${c._open ? ' open' : ''}><summary>More from OpenVibe</summary>${fullBody(c, { ...inner, compact: true })}</details>`;
        }
        return fullBody(c, inner);
    }

    /**
     * Site families (4.416.0, plan 8.1: "the footer and the site switcher showing the family first"): on any address of a
     * family (openvibe.link and its subdomains are one product, Link) the footer's first column is the family's pages,
     * the same list as the menu's "Pages on …" (search.js FAMILIES; test/footer-family.test.js keeps the two equal).
     */
    const FAMILIES = [
        { name: 'Link', match: (h) => h === 'openvibe.link' || h.endsWith('.openvibe.link'), pages: [
            ['Home', 'https://openvibe.link/'],
            ['Your machines', 'https://openvibe.link/machines'],
            ['Share a port', 'https://connect.openvibe.link/'],
            ['Pair a computer', 'https://openvibe.link/pair'],
            ['Add a computer', 'https://openvibe.link/add-computer'],
            ['Install Link', 'https://openvibe.link/install'],
        ] },
    ];
    function familyOf(host) {
        const h = String(host || '').toLowerCase().replace(/^www\./, '');
        return FAMILIES.find((f) => f.match(h)) || null;
    }

    /** The multi-column footer: the brand, the site's own links, the network, popular tools, legal, the account row and the bar. */
    function fullBody(c, { network, nav, discover, brand, tagline, legal, compact = false }) {
        // Each fold has its own key, apart from its heading: a site's column may share a heading with a network group, and
        // opening one must not open the other (the phone keeps the person's open folds by this key, foldOnPhones).
        const keys = new Set();
        const keyed = (k) => { let key = k, n = 2; while (keys.has(key)) key = `${k}#${n++}`; keys.add(key); return key; };
        const fold = (label, heading, body, count, extra = '', preview = '', key = 'own:' + heading) => `
            <nav class="ovf-col${extra}" data-ovf-fold="${esc(keyed(key))}" aria-label="${esc(label)}"><details class="ovf-fold"><summary><h2>${esc(heading)}</h2><span class="ovf-fold-n">${preview || (esc(String(count)) + (count === 1 ? ' link' : ' links'))}</span></summary>
                <div class="ovf-fold-body">${body}</div></details></nav>`;
        const cols = (c.links || []).filter(group => group && String(group.heading || '').trim() && Array.isArray(group.items) && group.items.length)
            .map(group => fold(group.heading, group.heading, group.items.map(linkTag).join(''), group.items.length)).join('');
        const fam = typeof location !== 'undefined' ? familyOf(location.hostname) : null;
        const here = typeof location !== 'undefined' ? String((location.origin || '') + (location.pathname || '')).replace(/\/+$/, '') : '';
        const famCol = fam ? fold(`OpenVibe ${fam.name}`, `OpenVibe ${fam.name}`, fam.pages.map(([label, url]) =>
            `<a href="${esc(url)}"${url.replace(/\/+$/, '') === here ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join(''), fam.pages.length, '', '', 'family:' + fam.name) : '';
        const groups = [...network, ...GROUP_LINKS.filter(g => !network.some(n => n.id === g.id))];
        const directory = groups.map(g => {
            const items = nav.filter(n => n.group === g.id);
            if (!items.length) return '';
            return fold(g.name, g.name, items.map(n => `<a href="${esc(n.url)}" data-ovf-site="${esc(n.id)}"${currentSite(c, n) ? ' aria-current="true"' : ''}>${placeGlyph(n.id)}<span>${esc(n.name)}</span></a>`).join(''), items.length, ' ovf-site-group', items.slice(0,4).map(n => placeGlyph(n.id)).join(''), 'site:' + g.id);
        }).join('');
        // Site-specific links are never replaced by the network directory.
        const related = discover.length ? `<nav class="ovf-related" aria-label="More from here"><h2>More from here</h2>${discover.map(d => `<a href="${esc(d.url)}">${placeGlyph(d.match?.id || d.id)}<span><b>${esc(d.name)}</b><small>${esc(d.reason)}</small></span></a>`).join('')}</nav>` : '';
        const signed = c.user ? !!(c.user.username && !c.user.is_anon) : !!storedToken();
        const guest = c.showAccount ? `<div class="ovf-guest" data-ovf-guest${signed ? ' hidden' : ''}>One account for every OpenVibe site <a href="${NETWORK_URL}/login" data-ovf-login>Sign in</a></div>` : '';
        const own = famCol || cols ? `<div class="ovf-cols ovf-own">${famCol}${cols}</div>` : '';
        return `<div class="ovf-inner${compact ? ' ovf-inner--expanded' : ''}">${c.pulse === false ? (compact ? '' : shippedLine(c)) : `<div class="ovf-status"><div class="ovf-pulse is-waiting" data-ovf-pulse></div>${compact ? '' : shippedLine(c)}</div>`}
            ${fam ? own : ''}
            ${c.showNetwork !== false ? `<section class="ovf-network" aria-label="The OpenVibe network"><header><h2>The network</h2><a href="${NETWORK_URL}/sites">All places</a>${linkTag(AGENTS_LINK)}</header><div class="ovf-grid">${directory}</div></section>` : ''}
            <div class="ovf-context">${fam ? '' : own}${related}${guest}</div>
            <div class="ovf-footer-end"><div class="ovf-end">${compact ? '' : `<a class="ovf-brand" href="/">${mark(c.service, 28)}<span>${esc(brand)}</span></a>`}<p class="ovf-tagline">${esc(tagline)}</p>
                <div class="ovf-social">${SOCIAL.map(s => `<a href="${s.url}" target="_blank" rel="noopener" aria-label="${s.name}" title="${s.name}">${icon(s.icon)}</a>`).join('')}<a href="${esc(c.sitemap)}" aria-label="Sitemap" title="Sitemap">${icon('sitemap')}</a></div>
            </div>${compact ? '' : legal}</div></div>`;
    }

    // ── Signed-in row: the same account, wherever you are ──────
    function accountHTML(user, service) {
        const name = esc(ovAccountLabel(user) || 'you');
        // Prefer a sized Media avatar, then the canonical profile picture.
        const media = /^https:\/\/openvibe\.media\/o\/med_[0-9A-Za-z]{10,40}$/.test(user.avatar_url || '');
        const subject = subjectOf(user);
        const sized = ovNetworkUrl(media ? `${user.avatar_url}?w=64&fmt=webp` : (subject ? `${NETWORK_URL}/avatar/u/${subject}?s=32` : (user.username && !user.is_anon ? `${NETWORK_URL}/avatar/${encodeURIComponent(user.username)}?s=32` : '')));
        const avatar = sized
            ? `<img src="${esc(sized)}" alt="" width="${media ? 64 : 32}" height="${media ? 64 : 32}" loading="lazy" decoding="async" data-ov-initial="${esc(String(name).charAt(0).toUpperCase())}">`
            : `<span>${esc(String(name).charAt(0).toUpperCase())}</span>`;
        const quick = [
            // Your channel by your subject (/u/<subject> follows a rename, as the navbar's does); @username only without one.
            service !== 'live' ? { name: 'My channel', url: subject ? `https://openvibe.live/u/${subject}` : `https://openvibe.live/@${encodeURIComponent(user.username || '')}`, icon: 'channel' } : { name: 'My dashboard', url: '/dashboard', icon: 'dashboard' },
            { name: 'Account', url: `${NETWORK_URL}/my`, icon: 'account' },
            { name: 'Themes', url: `${NETWORK_URL}/themes`, icon: 'themes' },
            { name: 'Tools', url: 'https://openvibe.tools', icon: 'tools' },
        ];
        return `<span class="ovf-account-who"><span class="ovf-avatar">${avatar}</span> Signed in as <strong${subjectAttr(user)}>${name}</strong> across OpenVibe</span>
            <span class="ovf-account-links">${quick.map(q => `<a href="${esc(q.url)}"${/^https?:/.test(q.url) ? ' target="_blank" rel="noopener"' : ''}>${icon(q.icon)} ${esc(q.name)}</a>`).join('')}</span>`;
    }

    function storedToken() {
        try {
            const m = document.cookie.match(/(?:^|; )ov_token=([^;]*)/);
            return (m && decodeURIComponent(m[1])) || localStorage.getItem('ov_token') || localStorage.getItem('token') || null;
        } catch { return null; }
    }

    // ── Styles (injected once) ─────────────────────────────────
    // Send the stylesheet once. SSR includes the same real sheet client-only pages already
    // link; loading footer.js must not transfer a second copy of it beside the product artwork.
    function footerCSS() {
        if (onServer) return onServer.css;
        const here = typeof document !== 'undefined' && document.getElementById?.('ovf-css');
        if (here?.tagName === 'STYLE') return here.textContent;
        const base = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
        return '@import url(' + JSON.stringify((base ? base[1] : '/shared/') + 'footer.css?v=' + FOOTER_REV['footer.css']) + ');';
    }
    function injectCSS() {
        const l = cssLink('ovf-css', 'footer.css', FOOTER_REV['footer.css']);
        if (l && l.addEventListener && !l.__ovFloorHooked) {
            l.__ovFloorHooked = true;
            // The link loads on its own: when its margin arrives, measure the floor again.
            l.addEventListener('load', () => { try { window.dispatchEvent(new Event('resize')); } catch { /* */ } }, { once: true });
        }
    }

    // ── Phones: the columns fold ───────────────────────────────
    // The server and every render write each column folded, the same markup for every visitor and crawler: a phone is
    // short before any script, and nothing moves when the script takes over. Wider than a phone the stylesheet shows a
    // folded column's links (footer.css, ::details-content), so a page without script still shows them all; here the
    // client opens them there, and on a phone keeps open only the ones the person opened, through any later render.
    const _openFolds = new Set();
    let _phoneQuery = null;
    // A fold's own key (fullBody's data-ovf-fold), never its heading.
    function foldKey(d) {
        const nav = d && d.closest && d.closest('nav[data-ovf-fold]');
        return nav ? nav.getAttribute('data-ovf-fold') : '';
    }
    function foldOnPhones(el) {
        if (!el || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
        if (!_phoneQuery) {
            _phoneQuery = window.matchMedia('(max-width: 560px)');
            const again = () => foldOnPhones(_mounted);
            if (_phoneQuery.addEventListener) _phoneQuery.addEventListener('change', again); else if (_phoneQuery.addListener) _phoneQuery.addListener(again);
        }
        const phone = _phoneQuery.matches;
        if (!el._ovFolds) {
            el._ovFolds = true;
            // The person's own taps on a heading (toggle events are async, so the intent is read from the click).
            el.addEventListener('click', (e) => {
                const sum = e.target && e.target.closest && e.target.closest('details.ovf-fold > summary');
                if (!sum) return;
                if (!_phoneQuery.matches) { e.preventDefault(); return; }
                const d = sum.parentNode, key = foldKey(d);
                if (d.open) _openFolds.delete(key); else _openFolds.add(key);
            });
        }
        el.querySelectorAll('details.ovf-fold').forEach((d) => {
            d.open = !phone || _openFolds.has(foldKey(d));
            const sum = d.querySelector('summary');
            if (sum) sum.tabIndex = phone ? 0 : -1;
        });
    }

    // ── Mount ──────────────────────────────────────────────────
    function render() {
        if (!_mounted || _asleep) return;
        const variant = shownVariant(_cfg.variant);
        // An opened "More from OpenVibe" stays open through a re-render (a claim, the Frame's first answer).
        const open = !!(_mounted.querySelector && _mounted.querySelector('details.ovf-expand[open]'));
        // On a phone a column is open only because the person opened it, also one opened before the script arrived. That
        // early state is read once, from the printed footer the script takes over; after that the taps say it (foldOnPhones),
        // so a fold the person closed stays closed through every later render.
        if (!_mounted._ovFolds) try {
            if (window.matchMedia('(max-width: 560px)').matches) _mounted.querySelectorAll('details.ovf-fold[open]').forEach((d) => { const key = foldKey(d); if (key) _openFolds.add(key); });
        } catch { /* no window: nothing was opened */ }
        _mounted.className = 'ovf ' + (_mounted.dataset.extraClass || '');
        _mounted.setAttribute('data-variant', variant);
        _mounted.innerHTML = buildHTML({ ..._cfg, variant, _open: open });
        foldOnPhones(_mounted);
        if (!_mounted._ovReport) {
            _mounted._ovReport = true;
            const fresh = (e) => {
                const a = e.target && e.target.closest && e.target.closest('a[data-ov-report],a[data-ovf-login]');
                if (!a) return;
                if (a.hasAttribute('data-ov-report')) a.href = reportHref();
                else { const nav = document.getElementById('openvibe-login-btn'); if (nav?.href) a.href = nav.href; }
            };
            _mounted.addEventListener('click', fresh);
            _mounted.addEventListener('auxclick', fresh);
        }
        try { if (typeof window !== 'undefined' && typeof window.ovMarkMount === 'function') window.ovMarkMount(_mounted); } catch { /* */ }
        if (_cfg.shipped !== false) shippedWhenNear(_mounted);
        watchPulse();
        watchDots();
    }

    // ── The pulse: the network right now ───────────────────────
    // One online read fills presence and stats near the footer; pulse is the fallback. Crawlers make neither read.
    const CRAWLER = (function () { try { const ua = String(navigator.userAgent || ''); return /bot\b|crawler|spider|slurp|google-inspectiontool|googleother|facebookexternalhit|meta-external|duckduckgo-favicons|bingpreview|yandex(?:images|mobile)/i.test(ua) && !/cubot/i.test(ua); } catch (e) { return false; } })();
    const PULSE_URL = `${NETWORK_URL}/api/frame/pulse`;
    const ONLINE_URL = `${NETWORK_URL}/api/frame/online`;
    // A picture that cannot show (a site's image policy without openvibe.media, a deleted file) becomes its initial
    // (ask 345: a broken-image icon in Locker's "5 online"). One capture listener for every <img data-ov-initial> on the
    // page, no inline handler, so it works under a strict Content-Security-Policy too.
    if (typeof document !== 'undefined' && !document.__ovInitials) {
        document.__ovInitials = true;
        const toInitial = (img) => {
            if (!img || img.tagName !== 'IMG' || !img.hasAttribute('data-ov-initial') || !img.parentNode) return;
            const i = document.createElement('i');
            i.setAttribute('aria-hidden', 'true');
            i.className = 'ov-initial';
            i.textContent = img.getAttribute('data-ov-initial') || '?';
            img.replaceWith(i);
        };
        document.addEventListener('error', (e) => toInitial(e.target), true);
        // Pictures that had already failed before this file ran.
        const sweep = () => document.querySelectorAll('img[data-ov-initial]').forEach((img) => { if (img.complete && !img.naturalWidth) toInitial(img); });
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sweep, { once: true }); else sweep();
    }
    const PULSE_MS = 60_000;
    let _pulse = null;
    let _pulseAt = 0;
    let _online = null;
    let _onlineAt = 0;
    let _pulseObserver = null;
    let _pulseTimer = null;
    // A count in at most four characters (9, 1.2k, 105k, 1.2m, 100m, 3.4b), so a phone's quarter-width cell holds it
    // beside its graph. A value that rounds up to the next unit takes it: 999,999 is 1m, never 1000k.
    const fmtN = (n) => {
        if (!(n >= 1000)) return String(n);
        const units = [[1e9, 'b'], [1e6, 'm'], [1e3, 'k']];
        for (let i = 0; i < units.length; i++) {
            const [d, u] = units[i], v = n / d;
            if (v < 1) continue;
            const s = v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '');
            if (i > 0 && Number(s) >= 1000) { const [d2, u2] = units[i - 1]; return `${(n / d2).toFixed(1).replace(/\.0$/, '')}${u2}`; }
            return s + u;
        }
        return String(n);
    };
    // The watching eye (L8 polish): the chip says "2 Live" then this icon + the count. "watching" is not shown, but a
    // screen reader still hears it (a tooltip alone is not read): "8 watching", never a bare "8".
    const EYE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
    const watchHTML = (tag, n) => `<${tag} class="ovf-pulse-watch" title="${fmtN(n)} watching">${EYE_SVG}${fmtN(n)}<span class="ovf-sr"> watching</span></${tag}>`;
    function pulseHTML(p) {
        const bits = [];
        if (p.live_now != null) {
            bits.push(p.live_now > 0
                ? `<a class="ovf-pulse-live" href="https://openvibe.live/"><span class="ovf-dot" aria-hidden="true"></span>${fmtN(p.live_now)} Live</a>`
                : '<a class="ovf-pulse-quiet" href="https://openvibe.live/">Nobody live right now · go live</a>');
        }
        if (p.watching > 0) bits.push(watchHTML('span', p.watching));
        if (p.sites > 0) bits.push(`<a href="${NETWORK_URL}/sites">${fmtN(p.sites)} sites, one account</a>`);
        if (p.views_7d > 0) bits.push(`<a href="${STATS_URL}">${fmtN(p.views_7d)} page views this week</a>`);
        return bits.join('<span class="ovf-sep" aria-hidden="true">·</span>');
    }
    /** A number from the read, or null; the read is ours but nothing on a page trusts its input. */
    const onlineN = (v) => (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.floor(Number(v))));
    const onlineUrl = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(String(u || '')) ? String(u) : '');
    const onlineText = (v, max) => String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
    /** The read, cleaned: only what the strip draws, every string capped, every link https. */
    function cleanOnline(o) {
        if (!o || typeof o !== 'object') return null;
        const people = (Array.isArray(o.people) ? o.people : []).slice(0, 60).map((p) => {
            const username = onlineText(p && p.username, 40);
            const avatar = onlineUrl(p && p.avatar);
            // The person's subject, when Network sends one: the name wears its effect (plan ID-02).
            const subject = subjectOf(p);
            // Where the name links: /@username, Network's own profile address (profile/links.js profileUrl). Network decides
            // at the click what it shows: the full page for a public profile, the minimal page for a private one, a move
            // to the current handle after a rename. This read is cached (here a minute, at Network and its edge longer),
            // so nothing in it may decide visibility: /u/<subject> answers only while a profile is public, and a cached
            // public→private member would land on a 404. The subject marks the name only; it never goes into a link.
            return username && /^[A-Za-z0-9_.-]+$/.test(username)
                ? { name: onlineText(p.name, 60) || username, username, ...(subject ? { subject } : {}), avatar, site: onlineText(p.site, 40),
                    profile: `${NETWORK_URL}/@${encodeURIComponent(username)}`,
                    // A watching count only when Network says Live measured every destination (viewers_complete, as
                    // in /pulse's live list): Live's raw viewer_count is a guess the card must not print as fact.
                    ...(p.live === true ? { live: true, liveUrl: onlineUrl(p.live_url), viewers: p.viewers_complete === true ? onlineN(p.viewers) : null } : {}) }
                : null;
        }).filter(Boolean);
        const row = (r, withLine) => {
            const label = onlineText(r && r.label, 40), link = onlineUrl(r && r.link);
            if (!label || !link) return null;
            const value = onlineN(r.value);
            const out = { label, link, id: siteKey(r.id), icon: onlineText(r.icon, 40) };
            if (Array.isArray(r.series) && r.series.length >= 2 && r.series.length <= 24 && r.series.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0)) out.series = r.series.slice();
            if (value != null && r.value !== undefined) out.value = value;
            else if (withLine) out.line = onlineText(r.line, 80);
            return out;
        };
        const live = o.live && typeof o.live === 'object'
            ? { channels: onlineN(o.live.channels), watching: onlineN(o.live.watching), first: (Array.isArray(o.live.first) ? o.live.first : []).slice(0, 3).map((s) => ({ name: onlineText(s && s.name, 100), url: onlineUrl(s && s.url) })).filter((s) => s.name && s.url) }
            : null;
        return {
            members: onlineN(o.members), guests: onlineN(o.guests), total: onlineN(o.total), more: onlineN(o.more),
            people, live,
            counts: (Array.isArray(o.counts) ? o.counts : []).map((c) => row({ ...c, link: c && (c.link || c.url) }, false)).filter(Boolean),
            items: (Array.isArray(o.items) ? o.items : []).map((i) => row(i, true)).filter(Boolean),
            sites: onlineN(o.sites), views_7d: onlineN(o.views_7d),
            // 4.248.0 (the owner, 11-14: "see the split of where the guests are"): a count per site with what people do there.
            // 12-11 (the owner: "add the number of anonymous users online … when you click it, you show a list of all of
            // them"): each guest by a number only ("Guest 4821"), with the site they are on and what people do there.
            guestsList: (Array.isArray(o.guests_list) ? o.guests_list : []).slice(0, 60).map((g) => ({ label: onlineText(g && g.label, 20), site: onlineText(g && g.site, 30), doing: onlineText(g && g.doing, 40), url: onlineUrl(g && g.url) })).filter((g) => /^Guest \d{1,6}$/.test(g.label)),
            guestSites: (Array.isArray(o.guest_sites) ? o.guest_sites : []).slice(0, 9).map((g) => ({ name: onlineText(g && g.name, 30), n: onlineN(g && g.n), doing: onlineText(g && g.doing, 40), url: onlineUrl(g && g.url) })).filter((g) => g.name && g.n > 0),
            today: o.today && typeof o.today === 'object' && (onlineN(o.today.peak) != null || onlineN(o.today.people) != null) ? { peak: onlineN(o.today.peak), peakAt: Number.isFinite(Date.parse(o.today.peak_at)) ? String(o.today.peak_at) : '', people: onlineN(o.today.people), signedIn: onlineN(o.today.signed_in) } : null,
        };
    }
    /** The strip from the one read: the old facts it carries, who is online, the counts and this site's own items. */
    function onlineHTML(o, networkLayout = false) {
        // Named members and anonymous counts only.
        let who = '';
        if (o.total > 0 || (networkLayout && o.total === 0)) {
            // Someone live now wears a red ring (11-14, the owner: "detect if … a user's live and make them red").
            const face = (p, size) => (p.avatar ? `<img${p.live ? ' class="is-live"' : ''} src="${esc(p.avatar)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" data-ov-initial="${esc(p.name.charAt(0).toUpperCase())}">` : `<i${p.live ? ' class="is-live"' : ''} aria-hidden="true">${esc(p.name.charAt(0).toUpperCase())}</i>`);
            const parts = [o.members > 0 ? `${fmtN(o.members)} member${o.members === 1 ? '' : 's'}` : '', o.guests > 0 ? `${fmtN(o.guests)} anon${o.guests === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
            // The tooltip and expanded row both say when and how many.
            const head = `<span class="ovf-who-dot" aria-hidden="true"></span><span class="ovf-who-n" data-ov-tip="In the last 30 minutes"${parts ? ` data-ov-tip-sub="${esc(parts)}"` : ''}><b>${fmtN(o.total)}</b> ${networkLayout ? 'here now' : 'online'}</span>${o.guests > 0 ? `<span class="ovf-who-g"> · <b>${fmtN(o.guests)}</b> anon${o.guests === 1 ? '' : 's'}</span>` : ''}${o.people.length ? `<span class="ovf-who-faces" aria-hidden="true">${o.people.slice(0, 5).map((p) => face(p, 24)).join('')}</span>` : ''}`;
            const when = `<p class="ovf-who-when">In the last 30 minutes${parts ? ` · ${parts}` : ''}</p>`;
            // Guests by number, after the members (12-11): a chip each, opening the site they are on.
            const gl = o.guestsList || [];
            // Individual anons remain behind a disclosure.
            const guestChips = gl.length ? `<details class="ovf-who-each"><summary>See each anon <b>${fmtN(o.guests)}</b>${gl.length < o.guests ? ` <small>the newest ${fmtN(gl.length)}</small>` : ''}</summary><ul class="ovf-who-guests">${gl.map((g) => {
                const inner = `<b>${esc(g.label.replace(/^Guest /, '#'))}</b><span>${esc(g.site || 'OpenVibe')}</span><small>${esc(g.doing)}</small>`;
                return `<li>${g.url ? `<a href="${esc(g.url)}" aria-label="${esc(`${g.label.replace(/^Guest /, 'Anon ')}, ${g.doing} on ${g.site || 'OpenVibe'}`)}">${inner}</a>` : `<span>${inner}</span>`}</li>`;
            }).join('')}</ul></details>` : '';
            // Presence only: the last site says where a member was seen, never what they were doing there (that
            // would be a typical-use guess). Someone live says so in a red badge, with the provider taken from their
            // stream URL rather than their last visited site and the viewers beside it.
            // Only the hosts that carry streams name a provider; any other OpenVibe host (openvibe.network, …) is not one.
            const providerOf = (u) => {
                try {
                    const host = new URL(String(u)).hostname.toLowerCase();
                    if (/(?:^|\.)openre\.stream$/.test(host)) return 'OpenRestream';
                    return /(?:^|\.)openvibe\.live$/.test(host) ? 'Live' : '';
                } catch { return ''; }
            };
            // A member's name, marked with their subject so it wears their effect (names-decorated reads this helper).
            const ovfNameMarkup = (p) => `<span${subjectAttr(p)}>${esc(p.name)}</span>`;
            // Someone live opens their stream; anyone else their /@username page, which Network answers for every member.
            const list = o.people.map((p) => {
                const live = p.live === true;
                const provider = live ? (providerOf(p.liveUrl) || 'Live') : '';
                const what = live
                    ? `on ${provider}${p.viewers > 0 ? ` · ${fmtN(p.viewers)} watching` : ''}`
                    : (p.site ? `on ${p.site}` : '');
                const aria = `${p.name}${live ? `, streaming ${what}` : what ? `, ${what}` : ''}`;
                const badge = live ? '<em class="ovf-who-live">Streaming</em>' : '';
                const meta = what ? `<small class="ovf-who-what">${esc(what)}</small>` : '';
                return `<li${live ? ' class="is-live"' : ''}><a href="${esc(live && p.liveUrl ? p.liveUrl : p.profile)}" aria-label="${esc(aria)}" title="${esc(aria)}">${face(p, 26)}${ovfNameMarkup(p)}${badge}${meta}</a></li>`;
            }).join('');
            // Today so far: the day's people and its peak, the peak's time in the reader's clock (theme-loader time).
            const t = o.today;
            const whole = (n) => (n < 100000 ? Number(n).toLocaleString('en-US') : fmtN(n));   // 1,043, not 1k
            const today = t ? `<p class="ovf-who-today">Today${t.people > 0 ? ` <b>${whole(t.people)}</b> people${t.signedIn > 0 ? ` (${whole(t.signedIn)} signed in)` : ''} ·` : ''} ${t.peak != null ? `peak <b>${whole(t.peak)}</b>` : ''}${t.peakAt && t.peak != null ? ` at <time datetime="${esc(t.peakAt)}" data-ov-time="time">${esc(t.peakAt.slice(11, 16))} UTC</time>` : ''}</p>` : '';
            // Where the guests are: one bar split by site (hover or focus a part for what people do there), then the parts in
            // words. Counts only, never anything about a guest.
            const gs = o.guestSites || [];
            const gsum = gs.reduce((a, g) => a + g.n, 0);
            const split = networkLayout ? (gs.length ? `<ul class="ovf-split-l">${gs.map(g => {
                const site = /^https:\/\/(?:www\.)?openvibe\.([a-z-]+)/i.exec(g.url)?.[1] || g.name.toLowerCase();
                const inner = `${placeGlyph(site)}<span>${esc(g.name)}</span><b>${fmtN(g.n)}</b>`;
                return `<li>${g.url ? `<a href="${esc(g.url)}" title="${esc(g.doing)}">${inner}</a>` : `<span>${inner}</span>`}</li>`;
            }).join('')}</ul>` : '') : gs.length && gsum > 0 ? `<div class="ovf-split" role="img" aria-label="Anons by site: ${esc(gs.map((g) => `${g.name} ${g.n}`).join(', '))}">${gs.map((g, i) => `<span class="ovf-split-s ovf-c${i}" data-grow="${g.n}" data-ov-tip="${esc(g.name)}: ${fmtN(g.n)} anon${g.n === 1 ? '' : 's'}" data-ov-tip-sub="${esc(g.doing)}"></span>`).join('')}</div>`
                + `<ul class="ovf-split-l">${gs.map((g, i) => { const inner = `<i class="ovf-c${i}" aria-hidden="true"></i><b>${fmtN(g.n)}</b><span>${esc(g.name)}</span><small>${esc(g.doing)}</small>`; return `<li>${g.url ? `<a href="${esc(g.url)}">${inner}</a>` : `<span>${inner}</span>`}</li>`; }).join('')}</ul>` : '';
            who = `<details class="ovf-who"><summary>${head}</summary><div class="ovf-who-facts">${when}${today}</div>${list ? `<p class="ovf-who-gh">Members here</p><ul class="ovf-who-list">${list}</ul>` : ''}${o.more > 0 ? `<p class="ovf-who-more">and ${fmtN(o.more)} more</p>` : ''}${split ? `<p class="ovf-who-gh">Anons by site</p>${split}` : ''}${guestChips}</details>`;
        }
        if (networkLayout) {
            const live = o.live, stream = live?.first?.[0] || o.people.find(p => p.live && p.liveUrl);
            const note = live?.channels > 0 ? `<a class="ovf-live-note" href="${esc(stream?.url || stream?.liveUrl || 'https://openvibe.live/')}"><span class="ovf-dot" aria-hidden="true"></span>${stream ? esc(stream.name) + ' is live' : fmtN(live.channels) + ' Live'}${live.watching > 0 ? watchHTML('small', live.watching) : ''}</a>` : '';
            const joined = o.counts.find(c => c.id === 'joined' || c.label === 'Joined this week');
            const posts = o.counts.find(c => c.id === 'streams') || o.counts.find(c => c.id === 'posts');
            const trend = id => o.counts.find(c => c.id === id)?.series;
            const values = [{ id: 'people', series: trend('people'), label: 'People today', value: o.today?.people }, { ...joined, id: 'joined', label: 'Joined this week' },
                { id: 'views', series: trend('views'), label: 'Page views this week', value: o.views_7d }, posts && { ...posts, label: posts.label, id: posts.id }];
            const graph = (series) => {
                if (!series || !series.length) return '';
                const min = Math.min(...series), d = Math.max(1, Math.max(...series) - min);
                return `<svg viewBox="0 0 48 16" aria-hidden="true"><polyline points="${series.map((n, i) => `${Math.round(i * 48 / (series.length - 1))},${14 - Math.round((n - min) * 12 / d)}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;
            };
            const stats = values.filter(v => v && v.value != null).map(v => `<a href="${STATS_URL}" class="ovf-stat" data-ovf-stat="${esc(v.id)}"><b>${fmtN(v.value)}</b>${graph(v.series)}<span>${esc(v.label)}</span></a>`).join('');
            return (who || note || stats) ? `<div class="ovf-now ovf-network-pulse">${who || '<div class="ovf-who-spacer"></div>'}${note}<div class="ovf-numbers">${stats}</div></div>` : '';
        }
        // Legacy exported markup for existing callers of onlineHTML.
        const tile = (href, cls, inner) => (href ? `<a class="ovf-tile${cls}" href="${esc(href)}">${inner}</a>` : `<span class="ovf-tile${cls}">${inner}</span>`);
        const row = (r) => tile(r.link, '', `${icon(r.icon)}${r.value != null ? `<b>${esc(fmtN(r.value))}</b>` : ''}<span>${esc(r.label)}</span>${r.line ? `<small>${esc(r.line)}</small>` : ''}`);
        const tiles = [];
        const live = o.live;
        if (live && live.channels > 0) {
            tiles.push(tile('https://openvibe.live/', ' is-live', `<span class="ovf-dot" aria-hidden="true"></span><b>${fmtN(live.channels)}</b><span>Live</span>${live.watching > 0 ? watchHTML('small', live.watching) : ''}`));
            // A channel whose streamer is in the list already says so on their own row (LIVE, red ring): not twice
            // (11-14, the owner: "it shows Maticus twice").
            const named = new Set(o.people.filter((p) => p.live && p.liveUrl).map((p) => p.liveUrl.toLowerCase()));
            live.first.filter((c) => !named.has(String(c.url).toLowerCase())).forEach((c) => tiles.push(tile(c.url, ' is-channel', `<span>${esc(c.name)}</span>`)));   // a channel is nobody: no effect to wear
        }
        o.counts.forEach((c) => tiles.push(row(c)));
        o.items.forEach((i) => tiles.push(row(i)));
        // 4.249.0 (the owner, 11-14: "the view count should go to the analytics … on .report, and the number of sites
        // should go to .network"): every count opens the page that has all of it.
        if (o.sites > 0) tiles.push(tile(`${NETWORK_URL}/sites`, '', `${icon('sites')}<b>${fmtN(o.sites)}</b><span>sites, one account</span>`));
        if (o.views_7d > 0) tiles.push(tile(STATS_URL, '', `${icon('chart')}<b>${fmtN(o.views_7d)}</b><span>page views this week</span>`));
        const more = o.counts.length || o.items.length;
        // A read that knows nothing draws nothing (not an empty strip): the old line is asked instead.
        if (!who && !tiles.length) return '';
        return `<div class="ovf-now">${who}${tiles.length ? `<div class="ovf-tiles${more ? ' ovf-online-actions' : ''}">${tiles.join('')}</div>` : ''}</div>`;
    }
    // Reserved responsive dimensions keep late and missing counts from shifting the page.
    function pulseFailed() {
        if (!_mounted || _online || _pulse) return;
        for (const el of _mounted.querySelectorAll('[data-ovf-pulse]')) { el.classList.remove('is-waiting'); el.removeAttribute('aria-busy'); el.hidden = false; el.classList.add('is-empty'); }
    }
    /** What the strip shows: the newer of the two reads (a fresh fallback is not covered by an old answer), else the other. */
    function pulseNow() {
        const online = _online ? onlineHTML(_online, true) : '', line = _pulse ? pulseHTML(_pulse) : '';
        return _pulse && _pulseAt > _onlineAt ? (line || online) : (online || line);
    }
    function paintPulse() {
        if (!_mounted) return;
        const html = pulseNow();
        // Answered, but nothing known (every count null): the waiting box is not left busy; it goes, as on a failure.
        if (!html) { for (const el of _mounted.querySelectorAll('[data-ovf-pulse].is-waiting')) { el.classList.remove('is-waiting'); el.removeAttribute('aria-busy'); el.hidden = false; el.classList.add('is-empty'); } return; }
        for (const el of _mounted.querySelectorAll('[data-ovf-pulse]')) {
            // Keep an open box open across the 60 s repaint (it used to snap shut under a reading finger).
            const wasOpen = !!el.querySelector('details.ovf-who[open]');
            el.innerHTML = html; el.hidden = false; el.classList.remove('is-waiting', 'is-empty'); el.removeAttribute('aria-busy');
            if (wasOpen) { const d = el.querySelector('details.ovf-who'); if (d) { d.dataset.counted = '1'; d.open = true; } }
            const box = el.querySelector('details.ovf-who');
            if (box) box.addEventListener('toggle', () => { if (!box.open) { delete box.dataset.counted; return; } if (box.dataset.counted) return; box.dataset.counted = '1'; countUp(el); });
            el.querySelectorAll('[data-grow]').forEach((seg) => { seg.style.flexGrow = String(Number(seg.getAttribute('data-grow')) || 1); });
            try { const L = typeof window !== 'undefined' && window.OpenVibeThemeLoader; if (L && L.time) L.time.upgrade(el); } catch { /* the UTC fallback stays */ }
            el.parentElement?.classList.toggle('is-live', !!el.querySelector('.ovf-live-note'));
            try { if (typeof window !== 'undefined' && typeof window.ovMarkMount === 'function') window.ovMarkMount(el); } catch { /* links keep their names */ }
        }
    }
    /**
     * 4.422.0 (the owner, 12-13: "needs anim numbers"): the numbers in the open box count up from zero once, quick and
     * eased (Calm half as long, Off not at all). A number keeps its own form ("1,043", "60k").
     */
    function countUp(root) {
        const motion = (typeof document !== 'undefined' && document.documentElement.getAttribute('data-ov-motion')) || '';
        if (motion === 'off' || typeof requestAnimationFrame !== 'function') return;
        const ms = motion === 'reduced' ? 350 : 750;
        root.querySelectorAll('.ovf-who-facts b, .ovf-split-l b, .ovf-tiles .ovf-tile > b').forEach((b, i) => {
            const m = /^([\d,]+(?:\.\d+)?)([kKmM]?)$/.exec(String(b.textContent || '').trim());
            if (!m) return;
            const end = Number(m[1].replace(/,/g, '')), suffix = m[2], dec = (m[1].split('.')[1] || '').length, comma = m[1].includes(',');
            if (!(end > 0)) return;
            const show = (v) => { const n = dec ? v.toFixed(dec) : String(Math.round(v)); b.textContent = (comma ? Number(n).toLocaleString('en-US') : n) + suffix; };
            const start = performance.now() + i * 40;
            show(0);
            const step = (now) => { const p = Math.min(1, Math.max(0, (now - start) / ms)); show(end * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); else b.textContent = m[1] + suffix; };
            requestAnimationFrame(step);
        });
    }
    function readPulse() {
        if (typeof fetch === 'undefined' || (typeof document !== 'undefined' && document.hidden)) return;
        if (_pulse && Date.now() - _pulseAt < PULSE_MS - 1000) { paintPulse(); return; }
        if (CRAWLER) return;
        ovFetch(PULSE_URL, { credentials: 'omit' }).then(r => (r.ok ? r.json() : null)).then((p) => {
            if (!p || typeof p !== 'object') { pulseFailed(); return; }
            const n = (v) => (Number.isFinite(Number(v)) && v !== null ? Math.max(0, Math.floor(Number(v))) : null);
            _pulse = { live_now: n(p.live_now), watching: n(p.watching), sites: n(p.sites), views_7d: n(p.views_7d) };
            _pulseAt = Date.now();
            paintPulse();
        }).catch(() => { pulseFailed(); });
    }
    /** The strip's one read; the old pulse endpoint only when it does not answer, until the design lands. */
    function readNetwork() {
        if (typeof fetch === 'undefined' || (typeof document !== 'undefined' && document.hidden)) return;
        if (_online && Date.now() - _onlineAt < PULSE_MS - 1000) { paintPulse(); return; }
        // This site's own items come back only when it asks as itself (its service id, or its site id).
        const site = (_cfg.service || detectService() || '');
        if (CRAWLER) return;
        const url = site ? `${ONLINE_URL}?site=${encodeURIComponent(site)}` : ONLINE_URL;
        ovFetch(url, { credentials: 'omit' }).then(r => (r.ok ? r.json() : null)).then((o) => {
            const clean = cleanOnline(o);
            if (!clean || !onlineHTML(clean, true)) { readPulse(); return; }
            _online = clean;
            _onlineAt = Date.now();
            paintPulse();
        }).catch(() => { readPulse(); });
    }
    function watchPulse() {
        if (!_mounted || _cfg.pulse === false || typeof window === 'undefined') return;
        if (_online || _pulse) paintPulse();
        if (_pulseObserver) return;
        // 4.439.0: the slot says it is busy only while it is being read. It waits below the fold until the reader nears
        // it, and said aria-busy from the first paint: a screen reader heard a loading region that was not loading, and
        // the desk agent's "is the page ready" check waited out every page (143 of 400 page loads held 5 s).
        const reading = () => { for (const el of _mounted.querySelectorAll('[data-ovf-pulse].is-waiting')) el.setAttribute('aria-busy', 'true'); };
        if (typeof IntersectionObserver !== 'function') { reading(); readNetwork(); return; }
        _pulseObserver = new IntersectionObserver((entries) => {
            const seen = entries.some(e => e.isIntersecting);
            clearInterval(_pulseTimer);
            _pulseTimer = null;
            if (!seen) return;
            reading();
            readNetwork();
            _pulseTimer = setInterval(readNetwork, PULSE_MS);
        }, { rootMargin: '200px 0px' });
        _pulseObserver.observe(_mounted);
    }

    /**
     * The live dots rest (heroes-hold-still; 12-28, openvibe.tips: two unseen footer dots ran every frame). They move only
     * while the footer is on the screen and someone is there: it comes into view, or a pointer, touch, scroll, wheel or key
     * within the last few seconds. Then each ring finishes the round it is in and stops on its last frame (faded out, as
     * the footer's CSS draws it at rest); off the screen they stop at once, unseen. Any of those wakes them again at once.
     * Without an IntersectionObserver they move as before. Motion Off and Calm are the CSS's, as before.
     */
    const AWAKE_MS = 5000;
    const DOT_LOOPS = ['ovf-on', 'ovfLive'];
    let _dotsEl = null, _dotsIO = null, _dotsSeen = false, _dotsHere = 0, _dotsTimer = 0, _dotsResting = 0, _dotsAgain = false, _dotsRound = 0;
    function dotsAwake(on) { if (_dotsEl) _dotsEl.toggleAttribute('data-ovf-awake', on); }
    function dotsWake() {
        if (!_dotsSeen || !_dotsEl) return;
        _dotsHere = Date.now();
        if (!_dotsTimer) _dotsTimer = setTimeout(dotsIdle, AWAKE_MS);
        // A ring finishing its last round plays that round out, then starts again.
        if (_dotsResting) { _dotsAgain = true; return; }
        if (!_dotsEl.hasAttribute('data-ovf-awake')) dotsAwake(true);
    }
    function dotsIdle() {
        _dotsTimer = 0;
        const left = _dotsHere + AWAKE_MS - Date.now();
        if (left > 50) { _dotsTimer = setTimeout(dotsIdle, left); return; }
        dotsRest();
    }
    function dotsRest() {
        const el = _dotsEl;
        if (!el || !el.hasAttribute('data-ovf-awake') || _dotsResting) return;
        const loops = typeof el.getAnimations === 'function' ? el.getAnimations({ subtree: true }).filter((a) => DOT_LOOPS.includes(a.animationName) && a.playState === 'running') : [];
        if (!loops.length) { dotsAwake(false); return; }
        const round = _dotsResting = ++_dotsRound;
        Promise.all(loops.map((a) => {
            try { a.effect.updateTiming({ iterations: Math.floor(a.effect.getComputedTiming().currentIteration || 0) + 1 }); } catch { a.cancel(); }
            return a.finished.catch(() => {});
        })).then(() => {
            if (_dotsResting !== round || el !== _dotsEl) return;
            _dotsResting = 0;
            if (!_dotsAgain) { dotsRest(); return; }   // rings drawn anew meanwhile (the minute's repaint) finish theirs too
            // Woken while the round finished: start them afresh, from the frame they rest on (the styles are read once
            // between, so the finished rings go and new ones begin).
            _dotsAgain = false;
            dotsAwake(false);
            const one = el.querySelector('.ovf-dot, .ovf-who-dot');
            if (one) getComputedStyle(one, '::after').animationName;
            dotsAwake(true);
        });
    }
    function watchDots() {
        if (!_mounted || typeof window === 'undefined' || _dotsEl === _mounted) return;
        if (typeof IntersectionObserver !== 'function') { _mounted.setAttribute('data-ovf-awake', ''); return; }
        if (_dotsIO) { _dotsIO.disconnect(); if (_dotsEl) _dotsEl.removeAttribute('data-ovf-awake'); }
        _dotsEl = _mounted; _dotsSeen = false; _dotsResting = 0; _dotsAgain = false;
        if (!_dotsIO) for (const ev of ['pointermove', 'pointerdown', 'touchstart', 'wheel', 'scroll', 'keydown']) window.addEventListener(ev, dotsWake, { capture: true, passive: true });
        _dotsIO = new IntersectionObserver((es) => {
            _dotsSeen = es[es.length - 1].isIntersecting;
            if (_dotsSeen) { dotsWake(); return; }
            clearTimeout(_dotsTimer); _dotsTimer = 0; _dotsResting = 0; _dotsAgain = false;
            dotsAwake(false);
        });
        _dotsIO.observe(_dotsEl);
    }

    // shipped.js mounts every [data-ov-shipped] element when it loads; loaded once, lazily, after the footer.
    let _shippedLoading = false;
    // shipped.js's content hash (scripts/sibling-revs.js writes it), and the footer's "shipped" line is fetched only when the
    // footer comes near the screen (4.138.0): most visits never scroll there, and it is 12 KB.
    const FOOTER_REV = { 'shipped.js': '029c8d869597', 'footer.css': '55fb3843f93a' };
    let _shippedSeen = null;
    function shippedWhenNear(el) {
        if (typeof IntersectionObserver !== 'function' || !el || !el.getBoundingClientRect) { loadShipped(); return; }
        if (_shippedSeen) return;
        _shippedSeen = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { _shippedSeen.disconnect(); _shippedSeen = null; loadShipped(); } }, { rootMargin: '900px 0px' });
        _shippedSeen.observe(el);
    }
    function loadShipped() {
        if (typeof document === 'undefined' || CRAWLER) return;
        if (root.OpenVibeShipped && typeof root.OpenVibeShipped.scan === 'function') { try { root.OpenVibeShipped.scan(document); } catch { /* */ } return; }
        if (_shippedLoading || document.querySelector('script[data-ov-shipped-src]')) return;
        _shippedLoading = true;
        const sc = document.createElement('script');
        let src = ovNetworkAsset(`${NETWORK_URL}/shared/shipped.js`);
        try { if (OWN_SRC) src = new URL('shipped.js', OWN_SRC).href; } catch { /* */ }
        sc.src = src + (FOOTER_REV['shipped.js'] ? `?v=${FOOTER_REV['shipped.js']}` : '');
        sc.defer = true;
        sc.setAttribute('data-ov-shipped-src', '');
        (document.head || document.documentElement).appendChild(sc);
    }

    function init(cfg = {}) {
        ovConfigureNetwork(cfg.apiBase);
        _cfg = withDefaults(_cfg, cfg);
        _cfg.service = _cfg.service || detectService();
        injectCSS();
        const el = typeof _cfg.mount === 'string' ? document.querySelector(_cfg.mount) : _cfg.mount;
        if (!el) return null;
        _mounted = el;
        // Started: shell.page's own start (after the site's scripts) leaves a footer the site started alone.
        try { el.setAttribute('data-ovf-live', ''); } catch { /* */ }
        // The structured data, when neither the server wrote it (a page that mounts the footer with no SSR) nor the page's
        // own JSON-LD names OpenVibe and the site.
        try {
            const said = [...document.querySelectorAll('script[type="application/ld+json"]')].some(s => s.textContent.includes(`"${ORG_ID}"`) && s.textContent.includes('"WebSite"'));
            if (_cfg.structuredData !== false && !said && !document.querySelector('[data-ovf-ld]')) el.insertAdjacentHTML('afterend', structuredData(_cfg));
        } catch { /* a page without the DOM API needed: no structured data */ }
        // A footer the shared fold keeps folded (ov-fold-first.js; docs/fold.md) is drawn again as it opens, near the screen, a
        // Tab, a find or an #anchor: until then its printed links stand as the server wrote them, and nothing in it is read,
        // rewritten or styled (12-29: its style alone was 90 to 240 ms of a slow phone's start on Blog, Tools and Wiki).
        const F = root.OVFold;
        _asleep = !!(F && typeof F.isOpen === 'function' && document.documentElement.hasAttribute('data-ov-folding') && !F.isOpen(el));
        if (_asleep) F.opened(el).then(() => { if (!_asleep || _mounted !== el) return; _asleep = false; render(); floor(el); });
        else render();
        if (!_authWatch) {
            _authWatch = true;
            document.addEventListener('openvibe-navbar-auth', e => {
                _cfg.user = e.detail?.user || null;
                const member = _cfg.user && !_cfg.user.is_anon && _cfg.user.username;
                _mounted?.querySelectorAll('[data-ovf-guest]').forEach(g => { g.hidden = !!member; });
            });
        }
        if (!_asleep) floor(el);
        // 'auto' on a single-page site follows its routes: back and forward re-read the path (a route the site pushes
        // itself calls setVariant or render).
        if (_cfg.variant === 'auto' && !_routeWatch && typeof window !== 'undefined' && window.addEventListener) {
            _routeWatch = true;
            window.addEventListener('popstate', () => { if (_cfg.variant === 'auto' && _mounted) render(); });
        }
        return el;
    }
    let _routeWatch = false, _authWatch = false, _asleep = false;

    /**
     * 4.386.0 (the owner, 12-09, on OpenRestream's "Stream not found": "kinda ugly if the page height isnt tall enough …
     * the footer aint out here looking weird"): on a page shorter than the window, the footer sits at the window's
     * bottom and the room goes above it. A top margin of exactly the missing height, measured again whenever the page
     * or the window changes size; a page taller than the window is left as it is.
     */
    let _floorEl = null;
    let _floorBase = null;
    let _floorRaf = 0;
    let _floorWatch = null;
    let _floorRo = null;
    // 12-29: once bottom.js is on the page, the floor is worked out there, with the bar's room, in one read and written
    // with it (alone, each undid the other: a short page scrolled into nothing, its footer under the bar). The footer is
    // named on OpenVibeFrame.footer for it; here a change only asks it to look.
    const handed = () => {
        const b = root.OpenVibeBottom;
        if (!b || typeof b.floor !== 'function') return false;
        b.floor();
        return true;
    };
    function floor(el) {
        if (!el || typeof window === 'undefined' || typeof el.getBoundingClientRect !== 'function' || typeof getComputedStyle !== 'function') return;
        const prevEl = _floorEl;
        _floorEl = el;
        _floorBase = null;
        OVFrame.footer = el;
        // 4.388.0 (the owner, 12-10, a viewer's "Page Unresponsive" on a live channel; a 3-minute profile there had this
        // function first among our own): it cleared its margin, read the layout and wrote the margin back, so every
        // resize anywhere on a 5,000-element page cost an extra full layout. It reads only now (what it added is known),
        // and writes only when the answer changes. The stylesheet's own margin is read once, and again after a resize.
        // 12-29: it reads in the Frame's read phase (OpenVibeFrame.measure, navbar.js) and answers its one write; the first
        // look is in the next frame too (before its paint), not while the page is still being built.
        const fit = () => {
            _floorRaf = 0;
            const cur = _floorEl;
            if (!cur || !cur.isConnected || handed()) return null;
            if (_floorBase === null) {
                if (cur.style.marginTop) cur.style.marginTop = '';   // only after a resize: the stylesheet's own margin
                _floorBase = parseFloat(getComputedStyle(cur).marginTop) || 0;
            }
            const set = parseFloat(cur.style.marginTop);
            const added = Number.isFinite(set) ? set - _floorBase : 0;
            // The page's real end: the footer's own bottom plus what the body keeps under it (the app bar's room on a
            // phone). The document's scrollHeight is never less than the window, so it cannot tell a short page.
            const bs = document.body ? getComputedStyle(document.body) : null;
            const under = bs ? (parseFloat(bs.paddingBottom) || 0) + (parseFloat(bs.marginBottom) || 0) : 0;
            const gap = Math.floor(window.innerHeight - (cur.getBoundingClientRect().bottom - added + window.scrollY + under));
            const want = gap > 0 ? `${_floorBase + gap}px` : '';
            return cur.style.marginTop === want ? null : () => { cur.style.marginTop = want; };
        };
        const soon = () => {
            if (_floorRaf || handed()) return;
            _floorRaf = 1;
            const frame = root.OpenVibeFrame;
            if (frame && typeof frame.measure === 'function') frame.measure('footer-floor', fit);
            else requestAnimationFrame(() => { const w = fit(); if (w) w(); });
        };
        soon();
        if (_floorRo && prevEl && prevEl !== el) {
            try { _floorRo.unobserve(prevEl); } catch { /* */ }
            try { _floorRo.observe(el); } catch { /* */ }
        }
        if (_floorWatch) return;
        _floorWatch = soon;
        // A new window size can bring a breakpoint with another margin: read the stylesheet's again.
        window.addEventListener('resize', () => { _floorBase = null; soon(); }, { passive: true });
        if (typeof ResizeObserver === 'function' && document.body) {
            // The page's own content changing height (a list loading, a route): the body's box, not the footer's margin.
                    // so setting it never wakes this observer.
            const main = Array.from(document.body.children).filter((c) => c !== el);
            _floorRo = new ResizeObserver(() => soon());
            main.concat(el).forEach((c) => { try { _floorRo.observe(c); } catch { /* */ } });
        }
    }

    /** The page's own variant (an SPA route's); a claim still wins while it holds. */
    function setVariant(variant) {
        if (variant !== 'full' && variant !== 'compact' && variant !== 'auto') return;
        if (_cfg.variant === variant) return;
        const before = shownVariant(_cfg.variant);
        _cfg.variant = variant;
        if (shownVariant(variant) !== before) render();
    }

    /**
     * A part of the page asks for a variant while it needs it: Live's channel claims 'compact' while its stream plays and
     * releases it when the stream ends or the route changes, and the page's own variant comes back. Same key twice
     * replaces. → release()
     */
    function claim(variant, key = 'default') {
        if (variant !== 'full' && variant !== 'compact') return () => {};
        const k = String(key);
        const before = shownVariant(_cfg.variant);
        _claims.set(k, variant);
        if (shownVariant(_cfg.variant) !== before) render();
        return function release() {
            if (_claims.get(k) !== variant) return;
            const was = shownVariant(_cfg.variant);
            _claims.delete(k);
            if (shownVariant(_cfg.variant) !== was) render();
        };
    }

    /**
     * Server-side render: the complete footer as HTML + its CSS, so every page carries the network's links for
     * crawlers and for visitors without JavaScript. In the browser, init() renders into the same element.
     *   ssr({ service, variant, links, mountId }) → '<style>…</style><footer id="ov-footer" …>…</footer>'
     */
    function ssr(cfg = {}) {
        const c = withDefaults(cfg);
        if (c.variant === 'auto') c.variant = autoFor(cfg.path, c.fullOn);   // the request's path, on the server
        const id = String(cfg.mountId || 'ov-footer').replace(/[^\w-]/g, '');
        // The look comes from the browser's cache too (28 KB that every page carried): a stylesheet right before the footer holds back only what
        // stands after it, so nothing shows undressed. footer.js finds it by its id and loads no second one.
        const sheet = String(cfg.sharedBase || '/shared/').replace(/\/*$/, '/') + 'footer.css?v=' + FOOTER_REV['footer.css'];
        // The full footer is a block of the shared fold of its own (docs/fold.md): on a page with ov-fold-first.js in its head,
        // it is drawn when somebody comes near it; without that line these attributes do nothing. fold: false prints none. The
        // compact one is left alone: it cost less than a run's own noise (12-29, a Blog post at 390 px, CPU 4x).
        const fold = c.fold === false || c.variant === 'compact' ? '' : ' data-ov-fold-root data-ov-fold="ov-footer"';
        return `<link id="ovf-css" rel="stylesheet" href="${esc(sheet)}"><footer id="${id}" class="ovf" data-variant="${c.variant === 'compact' ? 'compact' : 'full'}"${fold}>${buildHTML(c)}</footer>${c.structuredData === false ? '' : structuredData(c)}`;
    }

    return { forServer(given) { onServer = given; }, init, ssr, setVariant, claim, buildHTML, render, structuredData, siteUrlOf, get CSS() { return footerCSS(); }, NETWORK, LEGAL, SOCIAL, detectService, pulseHTML, onlineHTML, cleanOnline, accountHTML, autoFor, get config() { return { ..._cfg }; }, get variant() { return shownVariant(_cfg.variant); } };
});
