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
 * Why this exists: every property was hand-rolling its own footer, so the network links, the
 * legal links and the styling drifted apart, and a site that gained a new sibling had to be
 * edited by hand. Here the site passes only the links that are *its own*; the Network column,
 * the Legal column, the signed-in row and all the styling come from this module, so adding a
 * property or changing a policy link updates every site at once.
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
 * Signed-in visitors get a cross-site row: their account, their channel, themes and the tools
 * hub, so the network behaves like one product instead of a ring of separate sites. It reads
 * the shared ov_token the same way navbar.js does and never blocks rendering on it.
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
    function ovIsLocalPage(scope = globalThis) {
        const location = scope.location || (scope.window && scope.window.location);
        const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
        return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
    }
    function ovNetworkUrl(input, scope = globalThis) {
        if (!ovIsLocalPage(scope)) return input;
        const raw = typeof input === 'string' ? input : input && (input.url || input.href);
        // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
        if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
        const location = scope.location || scope.window.location;
        const doc = scope.document || (scope.window && scope.window.document);
        const html = doc && doc.documentElement;
        const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
        if (typeof named !== 'string' || !named.trim()) return null;
        try {
            const base = new URL(named.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
            const asked = new URL(raw, location.href || location.origin);
            const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
            if (typeof input === 'string') return next;
            if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
            return new URL(next);
        } catch { return null; }
    }
    function ovConfigureNetwork(value, scope = globalThis) {
        if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
        const doc = scope.document || (scope.window && scope.window.document);
        if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
        try {
            const location = scope.location || scope.window.location;
            const base = new URL(value.trim(), location.href || location.origin);
            if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
            scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
            return true;
        } catch { return false; }
    }
    function ovNetworkFetch(fetcher, input, ...args) {
        const url = ovNetworkUrl(input);
        if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
        return fetcher(url, ...args);
    }
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovNetworkAsset(input) {
        // Static shared files are available on a local fixture's own /shared path.
        return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
            ? input.slice('https://openvibe.network'.length) : input;
    }
    const fetch = typeof globalThis.fetch === 'function' ? (...args) => ovNetworkFetch((...xs) => globalThis.fetch(...xs), ...args) : undefined;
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
                    legal: https(lg.terms) && https(lg.privacy) && https(lg.dmca) ? { terms: lg.terms, privacy: lg.privacy, dmca: lg.dmca } : null } };
        }
        function cached() { try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); return c && c.host === host() && c.data ? c : null; } catch { return null; } }
        function refresh() {
            if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(null);   // server-side render: never call out
            if (inflight || typeof fetch === 'undefined') return inflight || Promise.resolve(null);
            inflight = fetch('https://openvibe.network/api/frame?host=' + encodeURIComponent(host()), { credentials: 'omit' })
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
    // Tool subdomains have no site of their own; brandFor names them "<Sub>.OpenVibe.Tools".
    const TOOL_FAMILIES = new Set(['dev', 'net', 'img', 'audio', 'docs', 'text', 'yt']);

    // How OpenVibe works, plainly (4.414.0): one page for the whole network, on openvibe.network.
    const HOW = '<a href="https://openvibe.network/how-it-works">How OpenVibe works</a>';
    const LEGAL = [
        { key: 'terms', name: 'Terms of Service', path: '/tos', fallback: 'https://openvibe.live/tos' },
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
    const ORG_ID = `${NETWORK_URL}/#organization`;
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
        const site = url ? `<div itemscope itemtype="https://schema.org/WebSite" itemid="${esc(url)}/#website"><meta itemprop="name" content="${esc(c.brandName || brandFor(c.service))}"><link itemprop="url" href="${esc(url)}/"><meta itemprop="inLanguage" content="en">${org(true)}</div>` : '';
        return `<div class="ovf-ld" data-ovf-ld hidden>${org(false)}${site}</div>`;
    }

    const DEFAULTS = {
        siteUrl: null,               // this site's https origin, for its structured data (else from the service id)
        structuredData: true,        // false: the site writes its own Organization/WebSite JSON-LD
        service: null,               // 'live' | 'tools' | 'dev' | … (auto-detected when omitted)
        brandName: null,
        tagline: 'Open source and community run. Built in the open by the people using it.',
        variant: 'full',             // 'full' | 'compact' | 'auto'
        fullOn: ['/'],               // with variant 'auto': the paths that get the full footer
        mount: '#ov-footer',
        links: [],                   // [{ heading, items: [{ name, url, onclick? }] }]
        legalBase: null,             // origin that hosts /tos, /privacy, /dmca for this site
        apiBase: NETWORK_URL,
        user: null,
        showNetwork: true,
        showAccount: true,
        sitemap: '/sitemap.xml',
        shipped: true,               // the "shipped X ago" line (openvibe-shared/shipped.js)
        pulse: true,                 // the network-right-now line (openvibe.network/api/frame/pulse)
        updates: null,               // this site's update log; default: openvibe.network/updates?site=<host>
    };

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
    // The footer ships its own icons. It used to borrow the page's Font Awesome, so on pages that do not
    // load that font (the server-rendered Tools and legal pages) every icon was an empty box.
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
        const c = { ...DEFAULTS, ...(cfg || {}) };
        const service = c.service || detectService();
        const brand = c.brandName || brandFor(service);
        const frame = c._frame = OVFrame.get(() => { try { render(); } catch { /* */ } });
        // The Frame's own groups, in its order, when it answers; the built-in eight otherwise. One column of groups,
        // not a head-list of sites, so the footer shows the same neighbourhoods as the launcher and the home pages.
        const network = frame && Array.isArray(frame.groups) && frame.groups.length
            ? frame.groups.map(g => ({ name: g.name, url: groupHref(g.id), desc: '' }))
            : NETWORK;
        // The ranked sites are still what the discover picks must not repeat.
        const nav = frame && frame.nav.length
            ? frame.nav.filter(n => n.id !== service && !(typeof location !== 'undefined' && new URL(n.url).hostname === location.hostname))
            : [];
        const tagline = (cfg && cfg.tagline) || (frame && frame.footer.blurb) || c.tagline;
        const popular = frame ? frame.footer.popular : [];
        const discover = frame ? frame.footer.discover.filter(d => !nav.slice(0, 8).some(n => n.url === d.url)) : [];
        const year = new Date().getFullYear();

        if (c.variant === 'compact') {
            return `<div class="ovf-inner ovf-inner--compact">
                <a class="ovf-brand ovf-brand--sm" href="/"><span class="ov-mark" data-size="28" data-wide></span><span>${esc(brand)}</span></a>
                <nav class="ovf-compact-links" aria-label="Site links">
                    ${(c.links[0] ? c.links[0].items.slice(0, 3) : []).map(linkTag).join('')}
                    <a href="${NETWORK_URL}" target="_blank" rel="noopener">Network</a>
                    ${c.shipped === false ? '' : `<a href="${esc(updatesHref(c))}">Updates</a>`}
                    ${HOW}${LEGAL.map(l => `<a href="${esc(legalHref(l, c))}">${esc(l.name.replace(' of Service', '').replace(' Policy', ''))}</a>`).join('')}
                    ${reportLink()}
                </nav>
                ${shippedLine(c)}
                <span class="ovf-compact-meta">Open source · ${year}</span>
            </div>
            <details class="ovf-expand"${c._open ? ' open' : ''}><summary>More from OpenVibe</summary>${fullBody(c, { network, popular, discover, brand, tagline, compact: true })}</details>`;
        }
        return fullBody(c, { network, popular, discover, brand, tagline });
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
    function fullBody(c, { network, popular, discover, brand, tagline, compact = false }) {
        // Each link column is a fold: open on a desktop (its heading reads and behaves as a heading), folded on a phone
        // (a 48 px row with a chevron), so a phone's footer is about one screen shorter. Every link stays in the page.
        // The fold's line carries its count ("9 links"), so a folded column still says how much it holds (#208).
        const fold = (label, heading, body, count) => `
            <nav class="ovf-col" aria-label="${esc(label)}"><details class="ovf-fold" open><summary><h2>${esc(heading)}</h2><span class="ovf-fold-n">${esc(String(count))} ${count === 1 ? 'link' : 'links'}</span></summary>
                <div class="ovf-fold-body">${body}</div></details></nav>`;
        // A column needs a name and at least one link: an untitled "0 links" fold is never drawn (4.202.0's screenshots
        // showed two when a site passed empty groups).
        const cols = (c.links || []).filter(group => group && String(group.heading || '').trim() && Array.isArray(group.items) && group.items.length)
            .map(group => fold(group.heading, group.heading, group.items.map(linkTag).join(''), group.items.length)).join('');
        const networkLinks = [...network.filter((x) => x.id !== AGENTS_LINK.id).slice(0, 8), AGENTS_LINK];   // 8 groups, then the agents door (12-17, M19)
        // The family's pages first, the one you are on marked (4.416.0).
        const fam = typeof location !== 'undefined' ? familyOf(location.hostname) : null;
        const here = typeof location !== 'undefined' ? String((location.origin || '') + (location.pathname || '')).replace(/\/+$/, '') : '';
        const famCol = fam ? fold(`OpenVibe ${fam.name}`, `OpenVibe ${fam.name}`, fam.pages.map(([label, url]) =>
            `<a href="${esc(url)}"${url.replace(/\/+$/, '') === here ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join(''), fam.pages.length) : '';

        return `<div class="ovf-inner${compact ? ' ovf-inner--expanded' : ''}">
            ${c.pulse === false ? '' : '<div class="ovf-pulse is-waiting" data-ovf-pulse></div>'}
            <div class="ovf-cols">
                <div class="ovf-col ovf-col--brand">
                    <a class="ovf-brand" href="/"><span class="ov-mark" data-size="38" data-wide></span><span>${esc(brand)}</span></a>
                    <p class="ovf-tagline">${esc(tagline)}</p>
                    <div class="ovf-social">
                        ${SOCIAL.map(s => `<a href="${s.url}" target="_blank" rel="noopener" aria-label="${s.name}" title="${s.name}">${icon(s.icon)}</a>`).join('')}
                        <a href="${esc(c.sitemap)}" aria-label="Sitemap" title="Sitemap">${icon('sitemap')}</a>
                    </div>
                </div>
                ${famCol}${cols}
                ${c.showNetwork ? fold('The OpenVibe network', 'Network', `${networkLinks.map(linkTag).join('')}
                    <a class="ovf-more" href="${NETWORK_URL}/sites" target="_blank" rel="noopener">Everything else ${icon('arrow')}</a>`, networkLinks.length + 1) : ''}
                ${popular.length ? fold('Popular tools', 'Popular tools', `${popular.slice(0, 6).concat(discover.slice(0, 2)).map(linkTag).join('')}
                    <a class="ovf-more" href="https://openvibe.tools/all-tools">All tools ${icon('arrow')}</a>`, Math.min(popular.length, 6) + Math.min(discover.length, 2) + 1) : ''}
                ${fold('Legal', 'Legal', `${HOW}${LEGAL.map(l => `<a href="${esc(legalHref(l, c))}">${esc(l.name)}</a>`).join('')}
                    ${reportLink()}`, LEGAL.length + 2)}
            </div>
            ${compact ? '' : `<div class="ovf-account" id="ovf-account" hidden></div>
            <div class="ovf-bar">
                <span class="ovf-copy">Open source &amp; community driven · built in the open</span>
                ${shippedLine(c)}
                <span class="ovf-legal-inline">
                    ${c.shipped === false ? '' : `<a href="${esc(updatesHref(c))}">Updates</a>`}
                    ${HOW}${LEGAL.map(l => `<a href="${esc(legalHref(l, c))}">${esc(l.name.replace(' of Service', '').replace(' Policy', ''))}</a>`).join('')}
                </span>
            </div>`}
        </div>`;
    }

    // ── Signed-in row: the same account, wherever you are ──────
    function accountHTML(user, service) {
        const name = esc(ovAccountLabel(user) || 'you');
        // An openvibe.media object picture comes in sizes (Media's /o/:id?w=&fmt=): 64 px as WebP for the 24 px avatar.
        // Without one in the record, the Network's /avatar/<username>: the picture the account has now (navbar.js, the same rule).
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

    async function fillAccount(cfg) {
        const host = document.getElementById('ovf-account');
        if (!host || !cfg.showAccount || cfg.variant === 'compact') return;
        let user = cfg.user;
        if (!user) {
            const token = storedToken();
            if (!token) return;
            try {
                const res = await fetch(`${cfg.apiBase}/api/auth/me`, { headers: { Authorization: 'Bearer ' + token }, credentials: 'include' });
                if (!res.ok) return;
                const data = await res.json();
                user = data.user || data;
            } catch { return; }
        }
        if (!user || !user.username) return;
        host.innerHTML = accountHTML(user, cfg.service || detectService());
        host.hidden = false;
        // §Z.3: the name in the signed-in row wears its effect, hat and badge.
        wearNames(host);
    }

    // ── Styles (injected once) ─────────────────────────────────
    const CSS = `
.ovf{background:var(--bg-secondary,#12131c);border-top:1px solid var(--border,rgba(255,255,255,.08));margin-top:32px;font-family:var(--ov-font,'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif);
  padding:clamp(24px,4vw,40px) clamp(14px,4vw,32px) calc(clamp(20px,3vw,28px) + env(safe-area-inset-bottom,0px));}
.ovf[data-variant="compact"]{margin-top:32px;padding:14px clamp(12px,3vw,24px) calc(14px + env(safe-area-inset-bottom,0px));}
.ovf-inner{max-width:1240px;margin:0 auto}
.ovf-inner--compact{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 18px;text-align:center}
.ovf-cols{display:grid;gap:clamp(20px,3vw,36px);grid-template-columns:minmax(230px,1.6fr) repeat(auto-fit,minmax(120px,1fr));align-items:start}
.ovf-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.ovf-col h2{margin:0 0 2px;font-size:.75rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--text-muted,#8b93ad)}
.ovf-fold>summary{list-style:none;cursor:default;pointer-events:none}
.ovf-fold>summary::-webkit-details-marker{display:none}
.ovf-fold-body{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.ovf-fold-n{display:none}
.ovf-col a{color:var(--text-secondary,#b6bdd2);font-size:.86rem;text-decoration:none;line-height:1.4;width:fit-content;min-width:44px;min-height:44px;display:inline-flex;align-items:center;transition:color .15s,transform .15s}
.ovf-col a:hover{color:var(--accent,#60a5fa);transform:translateX(2px)}
@media (pointer:coarse){.ovf-col a{display:inline-flex;align-items:center;min-height:44px}.ovf-col .ovf-social a{--t:44px}.ovf-legal-inline a,.ovf-compact-links a{position:relative}.ovf-legal-inline a::after,.ovf-compact-links a::after{content:'';position:absolute;left:-5px;right:-5px;top:-15px;bottom:-15px}}
.ovf-more{font-weight:600;opacity:.85}.ovf-ic{flex:none;vertical-align:-.14em}.ovf-more .ovf-ic{width:18px;height:18px;font-size:18px;margin-left:4px;transition:transform .15s}.ovf-more:hover .ovf-ic{transform:translateX(3px)}.ovf-social .ovf-ic{font-size:17px}.ovf-account-links .ovf-ic{font-size:1.05em;opacity:.85}
.ovf-brand{position:relative;display:inline-flex;align-items:center;min-height:44px;gap:9px;color:var(--text-primary,#f1f4fb);font-family:'OV Brand',Nunito,Inter,-apple-system,BlinkMacSystemFont,sans-serif;font-size:1.12rem;font-weight:800;letter-spacing:-.1px;text-decoration:none}
.ovf-brand--sm{font-size:.9rem}
.ovf-brand::after{content:'';position:absolute;inset:-6px 0}
.ovf-tagline{margin:0;font-size:.82rem;line-height:1.55;color:var(--text-muted,#8b93ad);max-width:46ch}
.ovf-social{display:flex;gap:8px;margin-top:4px}
.ovf-social a{--t:44px;width:var(--t);height:var(--t);border-radius:calc(var(--t) * .3);display:grid;place-items:center;place-content:center;color:var(--text-secondary,#b6bdd2);
  background:radial-gradient(130% 130% at 28% 18%,color-mix(in srgb,var(--text-secondary,#b6bdd2) 16%,transparent),color-mix(in srgb,var(--text-secondary,#b6bdd2) 6%,transparent) 72%);border:0;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--text-secondary,#b6bdd2) 16%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 10%,transparent);transition:color .15s,box-shadow .15s,transform .15s}
.ovf-social a svg,.ovf-social a .ovf-ic,.ovf-social a i{display:block;width:calc(var(--t) * .58);height:calc(var(--t) * .58);font-size:calc(var(--t) * .58)}
.ovf-social a:hover{color:var(--accent,#60a5fa);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent,#60a5fa) 55%,transparent),inset 0 1px 0 color-mix(in srgb,#fff 12%,transparent);transform:translateY(-2px)}
.ovf-account{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px 18px;
  margin-top:clamp(18px,2.5vw,26px);padding:10px 14px;border-radius:14px;
  background:color-mix(in srgb, var(--accent,#60a5fa) 8%, var(--bg-tertiary,#1a1b28));
  border:1px solid color-mix(in srgb, var(--accent,#60a5fa) 26%, var(--border,rgba(255,255,255,.08)));
  animation:ovfIn .4s ease-out both}
@keyframes ovfIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.ovf-account-who{display:inline-flex;align-items:center;gap:8px;font-size:.84rem;color:var(--text-secondary,#b6bdd2)}
.ovf-account-who strong{color:var(--text-primary,#f1f4fb)}
.ovf-avatar{width:24px;height:24px;border-radius:50%;overflow:hidden;display:grid;place-items:center;
  background:var(--accent-strong,var(--accent,#3472d8));color:var(--on-accent-strong,var(--on-accent,#fff));font-size:.75rem;font-weight:800;flex:none}
.ovf-avatar img{width:100%;height:100%;object-fit:cover}
.ovf-account-links{display:flex;flex-wrap:wrap;gap:6px}
.ovf-account-links a{display:inline-flex;align-items:center;gap:6px;min-height:44px;box-sizing:border-box;padding:5px 11px;border-radius:999px;font-size:.78rem;font-weight:600;
  color:var(--text-secondary,#b6bdd2);background:var(--bg-secondary,#12131c);border:1px solid var(--border,rgba(255,255,255,.08));
  text-decoration:none;transition:color .15s,border-color .15s,transform .15s}
.ovf-account-links a:hover{color:var(--accent,#60a5fa);border-color:var(--accent,#60a5fa);transform:translateY(-1px)}
.ovf-account-links i{font-size:.75rem;opacity:.8}
.ovf-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;
  margin-top:clamp(20px,3vw,30px);padding-top:16px;border-top:1px solid var(--border,rgba(255,255,255,.08));
  padding-inline:clamp(0px, calc(84px - (100vw - 1240px) / 2), 84px)}
.ovf-copy{color:var(--text-muted,#8b93ad);font-size:.78rem}
.ovf-legal-inline,.ovf-compact-links{display:flex;flex-wrap:wrap;gap:14px}
.ovf-compact-links{justify-content:center}
.ovf [hidden],.ovf-account[hidden]{display:none!important}
.ovf .ovf-shipped.ov-shipped-latest{max-width:min(520px,100%);background:transparent}
@media (pointer:coarse){.ovf .ovf-shipped.ov-shipped-latest{min-height:48px}}
/* A phone (12-09, UI note #384): the change's title shows whole, on up to two lines, under "Shipped · 4h ago" (the
   shipped card's own phone layout, 4.410.0). */
.ovf-legal-inline a,.ovf-compact-links a{color:var(--text-muted,#8b93ad);font-size:.78rem;text-decoration:none;min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;transition:color .15s}
.ovf-legal-inline a:hover,.ovf-compact-links a:hover{color:var(--accent,#60a5fa)}
.ovf-compact-meta{color:var(--text-muted,#8b93ad);font-size:.75rem}
.ovf-expand{max-width:1240px;margin:8px auto 0}
.ovf[data-variant="compact"]{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;column-gap:18px}
.ovf[data-variant="compact"]>.ovf-inner--compact{flex:0 1 auto;min-width:0;margin:0}
.ovf[data-variant="compact"]>.ovf-expand{margin:0}
.ovf[data-variant="compact"]>.ovf-expand:not([open])>summary{padding:0;border:0;border-radius:0;font-size:.78rem;font-weight:400;line-height:inherit}
.ovf[data-variant="compact"]>.ovf-expand[open]{flex:1 1 100%;margin:10px auto 0}
.ovf-expand>summary{list-style:none;cursor:pointer;width:fit-content;box-sizing:border-box;min-height:44px;display:flex;align-items:center;margin:0 auto;padding:4px 12px;border-radius:999px;font-size:.76rem;font-weight:600;color:var(--text-muted,#8b93ad);border:1px solid var(--border,rgba(255,255,255,.08));transition:color .15s,border-color .15s}
.ovf-expand>summary::-webkit-details-marker{display:none}
.ovf-expand>summary::after{content:"";display:inline-block;width:.42em;height:.42em;margin-left:.5em;border:solid currentColor;border-width:0 1.6px 1.6px 0;transform:translateY(-.15em) rotate(45deg);transition:transform .2s}
.ovf-expand[open]>summary::after{transform:translateY(.05em) rotate(-135deg)}
.ovf-expand>summary:hover{color:var(--accent,#60a5fa);border-color:var(--accent,#60a5fa)}
.ovf-expand[open]>summary{margin-bottom:clamp(16px,2.5vw,24px)}
.ovf-inner--expanded{animation:ovfIn .3s ease-out both}
.ovf-pulse{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 clamp(18px,2.5vw,24px);padding:9px 14px;border-radius:12px;font-size:.8rem;color:var(--text-secondary,#b6bdd2);
  background:color-mix(in srgb, var(--accent,#60a5fa) 6%, var(--bg-tertiary,#1a1b28));border:1px solid var(--border,rgba(255,255,255,.08));animation:ovfIn .4s ease-out both}
.ovf-pulse.is-waiting{min-height:var(--ovf-pulse-h,96px);box-sizing:border-box}
.ovf-pulse a{color:inherit;text-decoration:none;font-weight:600}
.ovf-now{flex:1 1 100%;min-width:0;display:grid;gap:8px}
.ovf-who>summary{list-style:none;display:flex;flex-wrap:wrap;align-items:center;gap:4px 9px;min-height:44px;color:var(--text-primary,#f1f4fb)}
.ovf-who>summary{cursor:pointer;border-radius:10px}
.ovf-who>summary::-webkit-details-marker{display:none}
.ovf-who>summary::after{content:"";width:.45em;height:.45em;margin:0 4px 3px auto;border:solid var(--text-muted,#8b93ad);border-width:0 1.8px 1.8px 0;transform:rotate(45deg);transition:transform .2s}
.ovf-who[open]>summary::after{transform:translateY(3px) rotate(-135deg)}
.ovf-who>summary:focus-visible{outline:2px solid var(--accent,#60a5fa);outline-offset:3px}
.ovf-who[open]{padding:10px 12px 12px;border:1px solid var(--border,rgba(255,255,255,.08));border-radius:14px;background:color-mix(in srgb,var(--text-primary,#f1f4fb) 3%,transparent)}
.ovf-who[open]>summary{margin-bottom:2px}
.ovf-who-dot{position:relative;flex:none;width:8px;height:8px;border-radius:50%;background:var(--success-text,#34d399);box-shadow:0 0 0 3px color-mix(in srgb,var(--success-text,#34d399) 22%,transparent)}
.ovf-who-dot::after{content:'';position:absolute;inset:-3px;border-radius:50%;border:2px solid color-mix(in srgb,var(--success-text,#34d399) 40%,transparent);pointer-events:none;animation:ovf-on 2.4s ease-out infinite}
@keyframes ovf-on{0%{transform:scale(1);opacity:1}100%{transform:scale(calc(1 + .6*var(--ov-move,1)));opacity:0}}
html[data-ov-motion=off] .ovf-who-dot::after{animation:none;opacity:0}
.ovf-who-n{font-weight:500}.ovf-who-n b{font-size:1.05em;font-weight:800;font-variant-numeric:tabular-nums}
.ovf-who-when{margin:6px 2px 0;color:var(--text-muted,#8b93ad)}
/* 4.390.0 (the owner, 12-10: "align nicely when there is space for it"): the last half hour and today share one row,
   one at each end, when the box is wide enough; on a phone they stack as before. */
.ovf-who-facts{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:2px 24px;margin:6px 2px 0}
.ovf-who-facts>p{margin:0}
.ovf-who-faces{display:inline-flex;padding-left:7px}
.ovf-who-faces img,.ovf-who-faces i{width:24px;height:24px;margin-left:-7px;border-radius:50%;box-shadow:0 0 0 2px var(--bg-secondary,#0f1420);object-fit:cover}
.ovf-who i{display:grid;place-items:center;font-style:normal;font-size:.75rem;font-weight:800;color:var(--text-primary,#f1f4fb);background:color-mix(in srgb,var(--accent,#3b82f6) 38%,var(--bg-secondary,#0f1420))}
/* Guests by number (12-11): smaller chips after the members, each opening the site the guest is on. */
.ovf-who-g{font-weight:500;color:var(--text-secondary,#a8b3c4)}.ovf-who-g b{font-variant-numeric:tabular-nums}
.ovf-who-gh{margin:12px 2px 0;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-muted,#8793a3)}
.ovf-who-gh+.ovf-who-list,.ovf-who-gh+.ovf-split{margin-top:6px}
/* #925: the chips' names never wrap (they end in an ellipsis), so the lists keep them out of the card's own min-content width
   (contain:inline-size): otherwise a long name widens the footer's grid and the open card runs past a 390 px window. */
.ovf-who-guests{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 0;padding:0;contain:inline-size}
.ovf-who-guests li{max-width:100%;min-width:0}
.ovf-who-guests a,.ovf-who-guests li>span{display:inline-flex;align-items:baseline;gap:6px;min-height:44px;max-width:100%;min-width:0;box-sizing:border-box;padding:7px 12px;border-radius:999px;color:var(--text-primary,#f1f4fb);background:color-mix(in srgb,var(--text-primary,#f1f4fb) 6%,transparent);text-decoration:none;font-size:13px}
.ovf-who-guests b{flex:none;font-variant-numeric:tabular-nums}.ovf-who-guests small{color:var(--text-muted,#8793a3);font-size:12px}
.ovf-who-guests a>span,.ovf-who-guests a>small,.ovf-who-guests li>span>span,.ovf-who-guests li>span>small{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ovf-who-guests a:hover{background:color-mix(in srgb,var(--accent,#3b82f6) 16%,transparent)}
.ovf-who-list{list-style:none;display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0;padding:0;min-width:0;max-width:100%;contain:inline-size;animation:ovf-list .3s cubic-bezier(.2,.9,.3,1.1) both}
.ovf-who-list li{max-width:100%;min-width:0}
@keyframes ovf-list{from{opacity:0;transform:translateY(calc(-6px*var(--ov-move,1)))}}
.ovf-who-list a{display:inline-flex;align-items:center;gap:7px;min-height:44px;max-width:100%;min-width:0;box-sizing:border-box;padding:3px 12px 3px 4px;border-radius:999px;color:var(--text-primary,#f1f4fb);background:color-mix(in srgb,var(--text-primary,#f1f4fb) 6%,transparent);transition:background-color .15s,transform .12s}
.ovf-who-list a>span{flex:0 1 auto;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ovf-who-list a:hover{background:color-mix(in srgb,var(--accent,#3b82f6) 16%,transparent);color:var(--text-primary,#f1f4fb)}
.ovf-who-list a:active{transform:scale(.96)}
.ovf-who-list img,.ovf-who-list i{flex:none;width:26px;height:26px;border-radius:50%;object-fit:cover}
.ovf-who-list small{flex:0 1 auto;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-secondary,#a8b3c4);font-weight:500;font-size:.75rem}
.ovf-who-more{margin:8px 2px 0;color:var(--text-muted,#8b93ad)}
/* 4.248.0 (the owner, 11-14): who is live wears red; where the guests are; today; open, everything stacks. */
.ovf-who img.is-live,.ovf-who i.is-live{box-shadow:0 0 0 2px var(--bg-secondary,#0f1420),0 0 0 4px var(--live-red-text,#ef4444)!important}
.ovf-who-list li.is-live a{background:color-mix(in srgb,var(--live-red-text,#ef4444) 14%,transparent)}
.ovf-who-live{flex:none;font-style:normal;font-size:.7rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;padding:2px 7px;border-radius:999px;color:#fff;background:var(--live-red,#dc2626)}
.ovf-who-today{margin:4px 2px 0;color:var(--text-secondary,#b6bdd2)}.ovf-who-today b{color:var(--text-primary,#f1f4fb);font-variant-numeric:tabular-nums}
.ovf-split{display:flex;gap:2px;height:10px;margin:12px 0 0;border-radius:999px;overflow:hidden;background:color-mix(in srgb,var(--text-primary,#f1f4fb) 6%,transparent)}
.ovf-split-s{flex:1 1 0;min-width:4px;transition:filter .15s,flex-grow .4s cubic-bezier(.2,.9,.3,1)}.ovf-split-s:hover{filter:brightness(1.25)}
.ovf-split-l{list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:4px 12px;margin:10px 0 0;padding:0}
.ovf-split-l a,.ovf-split-l li>span{display:flex;align-items:center;gap:7px;min-width:0;min-height:30px;padding:3px 8px;border-radius:9px;color:var(--text-secondary,#b6bdd2);text-decoration:none}
.ovf-split-l a:hover{background:color-mix(in srgb,var(--accent,#3b82f6) 12%,transparent);color:var(--text-primary,#f1f4fb)}
.ovf-who .ovf-split-l i{display:block;flex:none;width:10px;height:10px;border-radius:3px;align-self:center}
.ovf-split-l b{color:var(--text-primary,#f1f4fb);font-variant-numeric:tabular-nums}.ovf-split-l small{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-muted,#8b93ad)}
.ovf-who .ovf-c0{background:var(--accent,#60a5fa)}.ovf-who .ovf-c1{background:var(--success-text,#34d399)}.ovf-who .ovf-c2{background:var(--warning-text,#fbbf24)}.ovf-who .ovf-c3{background:#a78bfa}.ovf-who .ovf-c4{background:#f472b6}.ovf-who .ovf-c5{background:#22d3ee}.ovf-who .ovf-c6{background:#fb923c}.ovf-who .ovf-c7{background:#94a3b8}.ovf-who .ovf-c8{background:#64748b}
/* Open, the box is a column: the people one per line, the tiles stacked (11-14: "start stacking vertically"). */
/* 4.249.0 (the owner, 11-14: "compact … condensed on mobile … better on desktop"): open, the people stay chips that wrap
   (a name and its site, no full-width rows), the sites split into two tight columns, the tiles a dense grid. */
.ovf-who[open] .ovf-who-list{gap:5px}
.ovf-who[open] .ovf-who-list a{min-height:44px;padding:2px 10px 2px 3px}
.ovf-who[open] .ovf-who-list img,.ovf-who[open] .ovf-who-list i{width:24px;height:24px}
.ovf-who[open] .ovf-split-l{grid-template-columns:repeat(2,minmax(0,1fr));gap:0 8px;margin-top:6px}
.ovf-who[open] .ovf-split-l a,.ovf-who[open] .ovf-split-l li>span{min-height:26px;padding:1px 6px;font-size:12.5px}
.ovf-who[open] .ovf-split-l small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ovf-now>.ovf-who[open]~.ovf-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,168px),1fr));gap:8px;margin:6px 0 0;padding:0;overflow:visible}
/* 4.390.0 (the owner, 12-10: the tiles "look fucked up … not using full space"): open, the row is filled edge to edge
   (auto-fit: no empty columns kept) and each tile is a small card: its mark on the left, the number large, what it
   counts and its detail on their own lines, never a word broken across three. */
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile{display:grid;grid-template-columns:auto minmax(0,1fr);grid-auto-flow:row;align-items:center;align-content:center;column-gap:10px;row-gap:1px;min-width:0;min-height:64px;padding:10px 14px;border-radius:14px;white-space:nowrap}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>:is(.ovf-ic,.ovf-dot){grid-column:1;grid-row:1/span 3;align-self:center}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>:is(b,span,small){grid-column:2;min-width:0;overflow:hidden;text-overflow:ellipsis}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>:is(span,small){white-space:normal;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>b{font-size:1.3rem;line-height:1.1}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>span{line-height:1.25;color:var(--text-primary,#f1f4fb);font-weight:600}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>small{line-height:1.25}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>.ovf-pulse-watch{display:inline-flex}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile .ovf-ic{font-size:22px}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile.is-channel{grid-template-columns:minmax(0,1fr)}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile.is-channel>span{grid-column:1}
@media (max-width:480px){.ovf-now>.ovf-who[open]~.ovf-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile:last-child:nth-child(odd){grid-column:1/-1}.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile{min-height:58px;padding:8px 12px}}
@media (min-width:900px){.ovf-who[open] .ovf-split-l{grid-template-columns:repeat(4,minmax(0,1fr))}}
.ovf-tiles{display:flex;gap:6px;margin:0 -14px;padding:0 14px 2px;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none}
.ovf-tiles::-webkit-scrollbar{display:none}
.ovf-tiles.ovf-more{-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 44px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 44px),transparent)}
.ovf-now>.ovf-who[open]~.ovf-tiles.ovf-more{-webkit-mask-image:none;mask-image:none}
.ovf-tile{flex:none;display:inline-flex;align-items:center;gap:6px;min-height:44px;box-sizing:border-box;padding:0 12px 0 10px;border-radius:999px;white-space:nowrap;font-weight:500!important;color:var(--text-secondary,#b6bdd2);background:color-mix(in srgb,var(--text-primary,#f1f4fb) 5%,transparent);transition:background-color .15s,transform .12s}
a.ovf-tile:hover{color:var(--text-primary,#f1f4fb);background:color-mix(in srgb,var(--accent,#3b82f6) 15%,transparent)}
a.ovf-tile:active{transform:scale(.96)}
.ovf-tile b{color:var(--text-primary,#f1f4fb);font-weight:800;font-variant-numeric:tabular-nums}
.ovf-tile small{color:var(--text-secondary,#a8b3c4);font-size:.75rem}
.ovf-tile .ovf-ic{font-size:18px;color:var(--accent-light,var(--accent,#60a5fa))}
.ovf-tile.is-live{background:color-mix(in srgb,var(--live-red-text,#ef4444) 15%,transparent)}
.ovf-tile.is-channel{padding:0 12px;color:var(--text-primary,#f1f4fb)}
@media (pointer:coarse){.ovf-who>summary,.ovf-tile,.ovf-who-list a{min-height:44px}}
.ovf-pulse a:hover{color:var(--accent,#60a5fa)}
.ovf-pulse .ovf-sep{color:var(--text-muted,#8b93ad)}
.ovf-pulse-live{display:inline-flex;align-items:center;gap:7px;color:var(--text-primary,#f1f4fb)!important}
.ovf-pulse-watch{position:relative;display:inline-flex;align-items:center;gap:5px}
.ovf-pulse-watch svg{flex:none;vertical-align:middle}
.ovf-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.ovf-dot{width:8px;height:8px;border-radius:50%;background:#ef4444;box-shadow:0 0 0 0 rgba(239,68,68,.6);animation:ovfLive 1.8s ease-out infinite}
@keyframes ovfLive{0%{box-shadow:0 0 0 0 rgba(239,68,68,.55)}70%{box-shadow:0 0 0 7px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}
.ovf-pulse-quiet{font-weight:500!important;color:var(--text-secondary,#b6bdd2)!important}
@media (max-width:900px){.ovf-cols{grid-template-columns:repeat(2,minmax(0,1fr))}.ovf-col--brand{grid-column:1/-1}}
@media (max-width:760px){.ovf,.ovf[data-variant="compact"]{margin-top:24px}}
@media (max-width:560px){
  .ovf{padding-bottom:calc(20px + var(--ov-footer-clearance,0px) + env(safe-area-inset-bottom,0px))}
  .ovf[data-variant="compact"]{padding-bottom:calc(14px + var(--ov-footer-clearance,0px) + env(safe-area-inset-bottom,0px))}
  .ovf-cols{gap:0 16px}
  .ovf-col--brand{margin-bottom:14px}
  .ovf-col:not(.ovf-col--brand){grid-column:1/-1;border-top:1px solid var(--border,rgba(255,255,255,.08))}
  .ovf-col:not(.ovf-col--brand):last-child{border-bottom:1px solid var(--border,rgba(255,255,255,.08))}
  .ovf-fold>summary{pointer-events:auto;cursor:pointer;display:flex;align-items:center;justify-content:space-between;min-height:48px}
  .ovf-fold>summary h2{margin:0}
  .ovf-fold-n{display:inline;margin-left:auto;margin-right:10px;color:var(--text-muted,#8b93ad);font-size:.82rem;font-weight:600;font-variant-numeric:tabular-nums}
  .ovf-fold>summary::after{content:"";width:.5em;height:.5em;margin-right:4px;border:solid var(--text-muted,#8b93ad);border-width:0 1.8px 1.8px 0;transform:translateY(-.2em) rotate(45deg);transition:transform .2s}
  .ovf-fold[open]>summary::after{transform:translateY(.1em) rotate(-135deg)}
  .ovf-fold-body{margin-top:0;padding-bottom:14px}
  .ovf-bar{justify-content:center;text-align:center;padding-inline:0}
  .ovf-legal-inline{justify-content:center}
  .ovf-account{flex-direction:column;align-items:flex-start}
}
html[data-ov-motion=off] .ovf-col a:hover,html[data-ov-motion=off] .ovf-social a:hover,html[data-ov-motion=off] .ovf-account-links a:hover{transform:none}
.ovf{-webkit-tap-highlight-color:transparent}
:where(.ovf) :where(a):active, :where(.ovf) :where(button):active{scale:.97}
:where(.ovf) :where(a,button):focus-visible{outline:2px solid var(--accent-light,var(--accent,#3b82f6));outline-offset:2px;border-radius:4px}
html[data-ov-motion=off] :where(.ovf) :where(a):active, html[data-ov-motion=off] :where(.ovf) :where(button):active{scale:none;opacity:.82}
/* 4.422.0 (the owner's phone, 12-13: "compact and consolidate … transitions to all on expanded, add anims and effects"):
   the box glides open, its parts rise in turn and the guests' bar grows in; the stats are one compact row of three; each
   guest is folded under one line. Calm moves less, Off not at all. */
.ovf-who::details-content{block-size:0;overflow:clip;transition:block-size .38s cubic-bezier(.2,.8,.2,1),content-visibility .38s allow-discrete}
.ovf-who[open]::details-content{block-size:auto}
@supports (interpolate-size:allow-keywords){.ovf-now{interpolate-size:allow-keywords}}
.ovf-who[open] :is(.ovf-who-facts,.ovf-who-gh,.ovf-split,.ovf-split-l,.ovf-who-list,.ovf-who-more,.ovf-who-each){animation:ovf-rise .44s cubic-bezier(.2,.9,.3,1) both}
.ovf-who[open] .ovf-split{animation-delay:.04s}.ovf-who[open] .ovf-split-l{animation-delay:.08s}.ovf-who[open] .ovf-who-list{animation-delay:.12s}.ovf-who[open] .ovf-who-each{animation-delay:.16s}
@keyframes ovf-rise{from{opacity:0;transform:translateY(calc(8px * var(--ov-move,1)))}}
.ovf-who[open] .ovf-split-s{transform-origin:left center;animation:ovf-grow .7s cubic-bezier(.2,.9,.3,1) both}
@keyframes ovf-grow{from{transform:scaleX(0);opacity:.4}}
.ovf-now>.ovf-who[open]~.ovf-tiles{animation:ovf-rise .44s .18s cubic-bezier(.2,.9,.3,1) both;grid-template-columns:repeat(auto-fit,minmax(min(100%,104px),1fr));gap:6px}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile{min-height:52px;padding:8px 10px;column-gap:8px;transition:transform .2s ease,background-color .2s ease}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile:hover{transform:translateY(calc(-2px * var(--ov-move,1)))}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>b{font-size:1.12rem;font-variant-numeric:tabular-nums}
.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>span{font-size:12px}
@media (max-width:440px){.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile{grid-template-columns:minmax(0,1fr)}.ovf-now>.ovf-who[open]~.ovf-tiles>.ovf-tile>:is(.ovf-ic,.ovf-dot,b,span,small){grid-column:1;grid-row:auto}}
.ovf-who-each{margin:8px 0 0}
.ovf-who-each>summary{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 12px;border-radius:999px;cursor:pointer;list-style:none;font-size:13px;color:var(--text-secondary,#b4bfcf);background:color-mix(in srgb,var(--text-primary,#fff) 6%,transparent);transition:background-color .2s ease}
.ovf-who-each>summary::-webkit-details-marker{display:none}
.ovf-who-each>summary:hover{background:color-mix(in srgb,var(--accent,#3b82f6) 16%,transparent)}
.ovf-who-each>summary small{color:var(--text-muted,#8793a3)}
.ovf-who-each[open]>summary{background:color-mix(in srgb,var(--accent,#3b82f6) 18%,transparent)}
.ovf-who-each[open] .ovf-who-guests{animation:ovf-rise .36s cubic-bezier(.2,.9,.3,1) both}
html[data-ov-motion=reduced] .ovf-who[open] :is(.ovf-who-facts,.ovf-who-gh,.ovf-split,.ovf-split-l,.ovf-who-list,.ovf-who-more,.ovf-who-each),html[data-ov-motion=reduced] .ovf-now>.ovf-who[open]~.ovf-tiles{animation-duration:.24s}
html[data-ov-motion=off] .ovf-who::details-content{transition:none}
html[data-ov-motion=off] .ovf-who[open] :is(.ovf-who-facts,.ovf-who-gh,.ovf-split,.ovf-split-l,.ovf-who-list,.ovf-who-more,.ovf-who-each,.ovf-split-s),html[data-ov-motion=off] .ovf-now>.ovf-who[open]~.ovf-tiles,html[data-ov-motion=off] .ovf-who-each[open] .ovf-who-guests{animation:none}`;

    function injectCSS() {
        const l = cssLink('ovf-css', 'footer.css', FOOTER_REV['footer.css']);
        if (l && l.addEventListener && !l.__ovFloorHooked) {
            l.__ovFloorHooked = true;
            // The link loads on its own: when its margin arrives, measure the floor again.
            l.addEventListener('load', () => { try { window.dispatchEvent(new Event('resize')); } catch { /* */ } }, { once: true });
        }
    }

    // ── Phones: the columns fold ───────────────────────────────
    // The server and the first render write every column open (no script: everything shows). On a phone the client
    // folds them, except the ones the person opened themselves, which stay open through any later render.
    // Wider than a phone (a phone turned sideways too) every column opens again and its heading is only a heading.
    const _openFolds = new Set();
    let _phoneQuery = null;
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
                const d = sum.parentNode, nav = d.closest('nav'), key = nav ? nav.getAttribute('aria-label') : '';
                if (d.open) _openFolds.delete(key); else _openFolds.add(key);
            });
        }
        el.querySelectorAll('details.ovf-fold').forEach((d) => {
            const nav = d.closest('nav');
            d.open = !phone || _openFolds.has(nav && nav.getAttribute('aria-label'));
            const sum = d.querySelector('summary');
            if (sum) sum.tabIndex = phone ? 0 : -1;
        });
    }

    // ── Mount ──────────────────────────────────────────────────
    function render() {
        if (!_mounted) return;
        const variant = shownVariant(_cfg.variant);
        // An opened "More from OpenVibe" stays open through a re-render (a claim, the Frame's first answer).
        const open = !!(_mounted.querySelector && _mounted.querySelector('details.ovf-expand[open]'));
        _mounted.className = 'ovf ' + (_mounted.dataset.extraClass || '');
        _mounted.setAttribute('data-variant', variant);
        _mounted.innerHTML = buildHTML({ ..._cfg, variant, _open: open });
        foldOnPhones(_mounted);
        if (!_mounted._ovReport) {
            _mounted._ovReport = true;
            const fresh = (e) => { const a = e.target && e.target.closest && e.target.closest('a[data-ov-report]'); if (a) a.href = reportHref(); };
            _mounted.addEventListener('click', fresh);
            _mounted.addEventListener('auxclick', fresh);
        }
        try { if (typeof window !== 'undefined' && typeof window.ovMarkMount === 'function') window.ovMarkMount(_mounted); } catch { /* */ }
        fillAccount({ ..._cfg, variant });
        if (_cfg.shipped !== false) shippedWhenNear(_mounted);
        watchPulse();
    }

    // ── The pulse: the network right now ───────────────────────
    // Read once the footer is in view (nobody who never scrolls there costs a request), then every minute while it is.
    // One read fills the strip (owner, 2026-11-10): GET /api/frame/online says who was on the network in the last
    // thirty minutes (members by name only when their presence lets it, guests as a count), the live channels, a few
    // counts that open what they count, and this site's own items. The old /api/frame/pulse line is the fallback
    // until the main session's design lands, and its four facts are kept here from the same read.
    // Live numbers and "what shipped" are for people: a crawler reads the page without them (4.369.0).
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
    const fmtN = (n) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));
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
    const onlineN = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.floor(Number(v))));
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
            const out = { label, link, icon: onlineText(r.icon, 40) };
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
            today: o.today && typeof o.today === 'object' && onlineN(o.today.peak) > 0 ? { peak: onlineN(o.today.peak), peakAt: Number.isFinite(Date.parse(o.today.peak_at)) ? String(o.today.peak_at) : '', people: onlineN(o.today.people), signedIn: onlineN(o.today.signed_in) } : null,
        };
    }
    /** The strip from the one read: the old facts it carries, who is online, the counts and this site's own items. */
    function onlineHTML(o) {
        // Who is on the network, first: a count with a few faces, and (where anyone may be named) the list an old forum
        // had under its pages: every member by name, then how many more and how many guests. A guest is a number only.
        let who = '';
        if (o.total > 0) {
            // Someone live now wears a red ring (11-14, the owner: "detect if … a user's live and make them red").
            const face = (p, size) => (p.avatar ? `<img${p.live ? ' class="is-live"' : ''} src="${esc(p.avatar)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" data-ov-initial="${esc(p.name.charAt(0).toUpperCase())}">` : `<i${p.live ? ' class="is-live"' : ''} aria-hidden="true">${esc(p.name.charAt(0).toUpperCase())}</i>`);
            const parts = [o.members > 0 ? `${fmtN(o.members)} member${o.members === 1 ? '' : 's'}` : '', o.guests > 0 ? `${fmtN(o.guests)} guest${o.guests === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
            // Shorthand (the owner, 2026-11-10: "Make it like shorthand '3 online'. If you put your mouse over it, it says
            // 'last 30 minutes'"): the count and the faces. When, and how many are members and guests, are the tooltip's
            // and the first line of what a press opens (a finger never sees a tooltip).
            const head = `<span class="ovf-who-dot" aria-hidden="true"></span><span class="ovf-who-n" data-ov-tip="In the last 30 minutes"${parts ? ` data-ov-tip-sub="${esc(parts)}"` : ''}><b>${fmtN(o.total)}</b> online</span>${o.guests > 0 ? `<span class="ovf-who-g"> · <b>${fmtN(o.guests)}</b> guest${o.guests === 1 ? '' : 's'}</span>` : ''}${o.people.length ? `<span class="ovf-who-faces" aria-hidden="true">${o.people.slice(0, 5).map((p) => face(p, 24)).join('')}</span>` : ''}`;
            const when = `<p class="ovf-who-when">In the last 30 minutes${parts ? ` · ${parts}` : ''}</p>`;
            // Guests by number, after the members (12-11): a chip each, opening the site they are on.
            const gl = o.guestsList || [];
            // 4.422.0 (the owner, 12-13: "takes up hella space … compact and consolidate"): folded under one line; the bar and its
            // legend above already say where the guests are and what they do.
            const guestChips = gl.length ? `<details class="ovf-who-each"><summary>See each guest <b>${fmtN(o.guests)}</b>${gl.length < o.guests ? ` <small>the newest ${fmtN(gl.length)}</small>` : ''}</summary><ul class="ovf-who-guests">${gl.map((g) => {
                const inner = `<b>${esc(g.label.replace(/^Guest /, '#'))}</b><span>${esc(g.site || 'OpenVibe')}</span><small>${esc(g.doing)}</small>`;
                return `<li>${g.url ? `<a href="${esc(g.url)}" aria-label="${esc(`${g.label}, ${g.doing} on ${g.site || 'OpenVibe'}`)}">${inner}</a>` : `<span>${inner}</span>`}</li>`;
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
            const today = t ? `<p class="ovf-who-today">Today${t.people > 0 ? ` <b>${whole(t.people)}</b> people${t.signedIn > 0 ? ` (${whole(t.signedIn)} signed in)` : ''} ·` : ''} peak <b>${whole(t.peak)}</b>${t.peakAt ? ` at <time datetime="${esc(t.peakAt)}" data-ov-time="time">${esc(t.peakAt.slice(11, 16))} UTC</time>` : ''}</p>` : '';
            // Where the guests are: one bar split by site (hover or focus a part for what people do there), then the parts in
            // words. Counts only, never anything about a guest.
            const gs = o.guestSites || [];
            const gsum = gs.reduce((a, g) => a + g.n, 0);
            const split = gs.length && gsum > 0 ? `<div class="ovf-split" role="img" aria-label="Guests by site: ${esc(gs.map((g) => `${g.name} ${g.n}`).join(', '))}">${gs.map((g, i) => `<span class="ovf-split-s ovf-c${i}" data-grow="${g.n}" data-ov-tip="${esc(g.name)}: ${fmtN(g.n)} guest${g.n === 1 ? '' : 's'}" data-ov-tip-sub="${esc(g.doing)}"></span>`).join('')}</div>`
                + `<ul class="ovf-split-l">${gs.map((g, i) => { const inner = `<i class="ovf-c${i}" aria-hidden="true"></i><b>${fmtN(g.n)}</b><span>${esc(g.name)}</span><small>${esc(g.doing)}</small>`; return `<li>${g.url ? `<a href="${esc(g.url)}">${inner}</a>` : `<span>${inner}</span>`}</li>`; }).join('')}</ul>` : '';
            who = `<details class="ovf-who"><summary>${head}</summary><div class="ovf-who-facts">${when}${today}</div>${list ? `<p class="ovf-who-gh">Members here</p><ul class="ovf-who-list">${list}</ul>` : ''}${o.more > 0 ? `<p class="ovf-who-more">and ${fmtN(o.more)} more</p>` : ''}${split ? `<p class="ovf-who-gh">Guests by site</p>${split}` : ''}${guestChips}</details>`;
        }
        // Then a row of small tiles, each opening what it counts: live (only while someone is), the counts, this
        // site's own items, and the two facts the strip always had.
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
    // The strip at the footer's top was hidden until its read came back, and the read starts only when the footer nears
    // the screen: it appeared (about 100 px) while the person looked at the footer and pushed it down, the Live home's
    // narrow-window CLS of ~0.39 (11-28). Its place is kept from the start at the height it had last time on this
    // device; it fills in place, and only a read that fails takes the box away.
    const PULSE_H_KEY = 'ovf-pulse-h';
    function keptPulseHeight() { try { return Number(sessionStorage.getItem(PULSE_H_KEY)) || 0; } catch { return 0; } }
    function keepPulseHeight(el) {
        try {
            const h = Math.round(el.getBoundingClientRect().height);
            if (h > 20 && h < 600) sessionStorage.setItem(PULSE_H_KEY, String(h));
        } catch { /* private window: the default height */ }
    }
    function pulseFailed() {
        if (!_mounted || _online || _pulse) return;
        for (const el of _mounted.querySelectorAll('[data-ovf-pulse]')) { el.classList.remove('is-waiting'); el.removeAttribute('aria-busy'); el.hidden = true; }
    }
    /** What the strip shows: the newer of the two reads (a fresh fallback is not covered by an old answer), else the other. */
    function pulseNow() {
        const online = _online ? onlineHTML(_online) : '', line = _pulse ? pulseHTML(_pulse) : '';
        return _pulse && _pulseAt > _onlineAt ? (line || online) : (online || line);
    }
    function paintPulse() {
        if (!_mounted) return;
        const html = pulseNow();
        // Answered, but nothing known (every count null): the waiting box is not left busy; it goes, as on a failure.
        if (!html) { for (const el of _mounted.querySelectorAll('[data-ovf-pulse].is-waiting')) { el.classList.remove('is-waiting'); el.removeAttribute('aria-busy'); el.hidden = true; } return; }
        for (const el of _mounted.querySelectorAll('[data-ovf-pulse]')) {
            // Keep an open box open across the 60 s repaint (it used to snap shut under a reading finger).
            const wasOpen = !!el.querySelector('details.ovf-who[open]');
            el.innerHTML = html; el.hidden = false; el.classList.remove('is-waiting'); el.removeAttribute('aria-busy');
            if (wasOpen) { const d = el.querySelector('details.ovf-who'); if (d) { d.dataset.counted = '1'; d.open = true; } }
            const box = el.querySelector('details.ovf-who');
            if (box) box.addEventListener('toggle', () => { if (!box.open) { delete box.dataset.counted; return; } if (box.dataset.counted) return; box.dataset.counted = '1'; countUp(el); });
            el.querySelectorAll('[data-grow]').forEach((seg) => { seg.style.flexGrow = String(Number(seg.getAttribute('data-grow')) || 1); });
            try { const L = typeof window !== 'undefined' && window.OpenVibeThemeLoader; if (L && L.time) L.time.upgrade(el); } catch { /* the UTC fallback stays */ }
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { keepPulseHeight(el); el.querySelectorAll('.ovf-tiles').forEach(moreRight); });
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
    // 4.419.0 (UI note #643, Codex at 390 px on Community, 12-12: "Share a paste" cut off mid-word at the edge of the row,
    // with nothing saying it scrolls): while more of the row is out of sight its right edge fades; at the end it does not.
    function moreRight(row) {
        const mark = () => row.classList.toggle('ovf-more', row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
        mark();
        if (!row._ovfMore) { row._ovfMore = true; row.addEventListener('scroll', mark, { passive: true }); }
    }
    function readPulse() {
        if (typeof fetch === 'undefined' || (typeof document !== 'undefined' && document.hidden)) return;
        if (_pulse && Date.now() - _pulseAt < PULSE_MS - 1000) { paintPulse(); return; }
        if (CRAWLER) return;
        fetch(PULSE_URL, { credentials: 'omit' }).then(r => (r.ok ? r.json() : null)).then((p) => {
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
        fetch(url, { credentials: 'omit' }).then(r => (r.ok ? r.json() : null)).then((o) => {
            const clean = cleanOnline(o);
            if (!clean || !onlineHTML(clean)) { readPulse(); return; }
            _online = clean;
            _onlineAt = Date.now();
            paintPulse();
        }).catch(() => { readPulse(); });
    }
    function watchPulse() {
        if (!_mounted || _cfg.pulse === false || typeof window === 'undefined') return;
        { const h = keptPulseHeight(); if (h) for (const el of _mounted.querySelectorAll('[data-ovf-pulse].is-waiting')) el.style.setProperty('--ovf-pulse-h', `${h}px`); }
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

    // shipped.js mounts every [data-ov-shipped] element when it loads; loaded once, lazily, after the footer.
    let _shippedLoading = false;
    // shipped.js's content hash (scripts/sibling-revs.js writes it), and the footer's "shipped" line is fetched only when the
    // footer comes near the screen (4.138.0): most visits never scroll there, and it is 12 KB.
    const FOOTER_REV = { 'shipped.js': '1c9a28a0fdf7', 'footer.css': '23cd46ff42f5' };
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
        _cfg = { ...DEFAULTS, ..._cfg, ...cfg };
        _cfg.service = _cfg.service || detectService();
        injectCSS();
        const el = typeof _cfg.mount === 'string' ? document.querySelector(_cfg.mount) : _cfg.mount;
        if (!el) return null;
        _mounted = el;
        // Started: shell.page's own start (after the site's scripts) leaves a footer the site started alone.
        try { el.setAttribute('data-ovf-live', ''); } catch { /* */ }
        // The structured data, when the server did not write it (a page that mounts the footer with no SSR).
        try {
            if (_cfg.structuredData !== false && !document.querySelector('[data-ovf-ld]')) el.insertAdjacentHTML('afterend', structuredData(_cfg));
        } catch { /* a page without the DOM API needed: no structured data */ }
        render();
        floor(el);
        // 'auto' on a single-page site follows its routes: back and forward re-read the path (a route the site pushes
        // itself calls setVariant or render).
        if (_cfg.variant === 'auto' && !_routeWatch && typeof window !== 'undefined' && window.addEventListener) {
            _routeWatch = true;
            window.addEventListener('popstate', () => { if (_cfg.variant === 'auto' && _mounted) render(); });
        }
        return el;
    }
    let _routeWatch = false;

    /**
     * 4.386.0 (the owner, 12-09, on OpenRestream's "Stream not found": "kinda ugly if the page height isnt tall enough …
     * the footer aint out here looking weird"): on a page shorter than the window, the footer sits at the window's
     * bottom and the room goes above it. A top margin of exactly the missing height, measured again whenever the page
     * or the window changes size; a page taller than the window is left as it is.
     */
    let _floorWatch = null;
    function floor(el) {
        if (!el || typeof window === 'undefined' || typeof el.getBoundingClientRect !== 'function' || typeof getComputedStyle !== 'function') return;
        let raf = 0;
        // 4.388.0 (the owner, 12-10, a viewer's "Page Unresponsive" on a live channel; a 3-minute profile there had this
        // function first among our own): it cleared its margin, read the layout and wrote the margin back, so every
        // resize anywhere on a 5,000-element page cost an extra full layout. It reads only now (what it added is known),
        // and writes only when the answer changes. The stylesheet's own margin is read once, and again after a resize.
        let base = null;
        const fit = () => {
            raf = 0;
            if (!el.isConnected) return;
            if (base === null) {
                el.style.marginTop = '';
                base = parseFloat(getComputedStyle(el).marginTop) || 0;
            }
            const set = parseFloat(el.style.marginTop);
            const added = Number.isFinite(set) ? set - base : 0;
            // The page's real end: the footer's own bottom plus what the body keeps under it (the app bar's room on a
            // phone). The document's scrollHeight is never less than the window, so it cannot tell a short page.
            const bs = document.body ? getComputedStyle(document.body) : null;
            const under = bs ? (parseFloat(bs.paddingBottom) || 0) + (parseFloat(bs.marginBottom) || 0) : 0;
            const gap = Math.floor(window.innerHeight - (el.getBoundingClientRect().bottom - added + window.scrollY + under));
            const want = gap > 0 ? `${base + gap}px` : '';
            if (el.style.marginTop !== want) el.style.marginTop = want;
        };
        const soon = () => { if (!raf) raf = requestAnimationFrame(fit); };
        fit();
        if (_floorWatch) return;
        _floorWatch = soon;
        // A new window size can bring a breakpoint with another margin: read the stylesheet's again.
        window.addEventListener('resize', () => { base = null; soon(); }, { passive: true });
        if (typeof ResizeObserver === 'function' && document.body) {
            // The page's own content changing height (a list loading, a route): the body's box, not the footer's margin.
            // The footer's own box too (its pulse and its people load after it is drawn): its margin is outside that box,
            // so setting it never wakes this observer.
            const main = Array.from(document.body.children).filter((c) => c !== el);
            const ro = new ResizeObserver(() => soon());
            main.concat(el).forEach((c) => { try { ro.observe(c); } catch { /* */ } });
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
        const c = { ...DEFAULTS, ...cfg };
        if (c.variant === 'auto') c.variant = autoFor(cfg.path, c.fullOn);   // the request's path, on the server
        const id = String(cfg.mountId || 'ov-footer').replace(/[^\w-]/g, '');
        return `<style id="ovf-css">${CSS}</style><footer id="${id}" class="ovf" data-variant="${c.variant === 'compact' ? 'compact' : 'full'}">${buildHTML(c)}</footer>${c.structuredData === false ? '' : structuredData(c)}`;
    }

    return { init, ssr, setVariant, claim, buildHTML, render, structuredData, siteUrlOf, CSS, NETWORK, LEGAL, SOCIAL, detectService, pulseHTML, onlineHTML, cleanOnline, accountHTML, autoFor, get config() { return { ..._cfg }; }, get variant() { return shownVariant(_cfg.variant); } };
});
