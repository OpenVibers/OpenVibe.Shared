/*!
 * openvibe-shared/shipped — what shipped, on every OpenVibe site, from one feed: the network changelog
 * OpenVibe.Blog keeps (every deployed commit of every site) and serves through OpenVibe.Network at
 * GET https://openvibe.network/api/v1/changelog, which every site's CSP already allows.
 *
 * Three views, the same on every site:
 *   latest  the one-liner "🚀 shipped 5m ago: <newest change>", linking to the site's updates page
 *   list    the newest few changes, each linked to its commit, plus the latest "Patch notes" post
 *   log     the full updates page: changes grouped by day, "Load more", this site or the whole
 *           network (with a filter per site), and the patch notes posts
 *
 * Markup only (the script mounts every element on the page, and the shared footer loads it):
 *   <a data-ov-shipped="latest" data-service="wiki" href="/updates"></a>
 *   <section data-ov-shipped="list" data-service="wiki" data-limit="8" data-more="/updates"></section>
 *   <div data-ov-shipped="log" data-service="wiki"></div>        data-service="" = the whole network
 *   <script src="https://openvibe.network/shared/shipped.js" defer></script>
 *
 * Or from code: OpenVibeShipped.latest(el, opts), .list(el, opts) (alias mount), .log(el, opts),
 * .scan(root). Options: service (a registry id; 'auto' = from the hostname; omitted = every site),
 * limit, title ('' = no heading), href / more (links), api (the feed URL, for tests). DOM nodes only
 * (commit text is never parsed as HTML), https links only; a failed or empty feed hides the element,
 * never an error on the page. Styles follow the theme's CSS variables. A classic script, no modules.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') {
        window.OpenVibeShipped = api;
        if (typeof document !== 'undefined') {
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => api.scan(document));
            else api.scan(document);
        }
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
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
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    const CSS_REV = { 'shipped.css': 'fd4372ec15db', 'devblog.js': '0297b9faa9d2', 'devblog.css': '5db871682e13' };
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

    const API = 'https://openvibe.network/api/v1/changelog';
    // Every OpenVibe service's display name (openvibe-contracts site.name). A service missing here still reads as a name
    // (siteName capitalises its id), never as a lowercase id next to capitalised ones.
    const SITE_NAMES = {
        live: 'Live', network: 'Network', tools: 'Tools', media: 'Media', community: 'Community', chat: 'Chat', games: 'Games',
        blog: 'Blog', wiki: 'Wiki', news: 'News', reviews: 'Reviews', deals: 'Deals', coupons: 'Coupons', trade: 'Trade',
        codes: 'Codes', host: 'Host', ai: 'AI', search: 'Search', sources: 'Sources', events: 'Events', billing: 'Billing',
        tips: 'Tips', vip: 'VIP', openre: 'OpenRe.Stream', bot: 'Bot', sites: 'Sites', realtime: 'Realtime', space: 'Space',
        services: 'Services', actor: 'Actor', run: 'Run', watch: 'Watch', link: 'Link', zone: 'Zone', download: 'Download',
        video: 'Video', pics: 'Pics', rent: 'Rent', connect: 'Connect', homes: 'Homes', work: 'Work', food: 'Food', help: 'Help', quest: 'Quest',
        website: 'Website', fund: 'Fund', 'media-hub': 'Video', extensions: 'Extensions', contracts: 'Contracts', sdk: 'SDK',
        shared: 'Shared', examples: 'Examples', publishing: 'Publishing', play: 'Play', inventory: 'Inventory',
        bench: 'Bench', cam: 'Cam', casino: 'Casino', design: 'Design', domains: 'Domains', exchange: 'Exchange', fun: 'Fun',
        meme: 'Meme', report: 'Report', surf: 'Surf', today: 'Today', tours: 'Tours', vision: 'Vision', shoes: 'Shoes',
        compare: 'Compare', computer: 'Computer', directory: 'Directory', git: 'Git', locker: 'Locker', mail: 'Email',
        studio: 'Studio', markets: 'Markets', finance: 'Finance',
    };
    const STYLE_ID = 'ov-shipped-style';
    const ROCKET = 'M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09zM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2zM9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5';

    // ── helpers ─────────────────────────────────────────────────
    function ago(iso, now) {
        const t = Date.parse(iso);
        if (!t) return '';
        const s = Math.max(0, ((now || Date.now()) - t) / 1000);
        if (s < 45) return 'just now';
        if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
        if (s < 86400) return `${Math.round(s / 3600)}h ago`;
        if (s < 86400 * 45) return `${Math.round(s / 86400)}d ago`;
        return `${Math.round(s / (86400 * 30))}mo ago`;
    }
    function el(tag, attrs, text) {
        const n = document.createElement(tag);
        for (const k of Object.keys(attrs || {})) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
        if (text != null) n.textContent = text;
        return n;
    }
    function style() { cssLink(STYLE_ID, 'shipped.css', CSS_REV['shipped.css']); }
    function safeUrl(u) { return /^https:\/\//.test(String(u || '')) ? String(u) : null; }
    function localHref(u) { const s = String(u || ''); return /^\/(?!\/)/.test(s) || /^https:\/\//.test(s) ? s : null; }
    function clamp(n, lo, hi, d) { const v = parseInt(n, 10); return Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : d; }
    const siteName = (id) => SITE_NAMES[id] || String(id || '').replace(/(^|-)([a-z])/g, (m, d, c) => `${d ? ' ' : ''}${c.toUpperCase()}`);
    // The tooltip's local time is formatted on first hover (4.322.0): a page's first Intl date format was this line's
    // cost on every load (89 ms on a throttled phone) for a title nobody had asked for yet.
    function timeEl(iso) {
        const t = el('time', { datetime: iso, 'data-ov-ago': '' }, ago(iso));
        const title = () => { if (!t.title) { try { t.title = new Date(iso).toLocaleString(); } catch { /* */ } } };
        t.addEventListener('pointerenter', title, { once: true });
        t.addEventListener('focus', title, { once: true });
        return t;
    }
    function chevron() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        for (const [k, v] of Object.entries({ class: 'ov-shipped-go', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', 'M9 6l6 6-6 6');
        svg.appendChild(p);
        return svg;
    }
    function rocket() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        for (const [k, v] of Object.entries({ width: '14', height: '14', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', ROCKET);
        svg.appendChild(p);
        return svg;
    }

    /** The registry id for a hostname (or an id already): openvibe.wiki → wiki, pdf.openvibe.tools → tools. */
    function serviceFor(value) {
        const v = String(value || '').toLowerCase().trim();
        if (SITE_NAMES[v]) return v;
        const h = v.replace(/:\d+$/, '').replace(/^www\./, '');
        if (/(^|\.)openre\.stream$/.test(h)) return 'openre';
        if (/(^|\.)openvibe\.tools$/.test(h)) return 'tools';
        if (/(^|\.)openvibe\.network$/.test(h)) {
            const sub = h.replace(/\.?openvibe\.network$/, '');
            return SITE_NAMES[sub] && sub !== 'network' ? sub : 'network';
        }
        // The Services family lives on its subdomains (ai., bench.openvibe.services), like the Network's.
        if (/(^|\.)openvibe\.services$/.test(h)) {
            const sub = h.replace(/\.?openvibe\.services$/, '');
            return SITE_NAMES[sub] && sub !== 'services' ? sub : 'services';
        }
        if (/(^|\.)open\.shoes$/.test(h)) return 'shoes';
        const m = /(?:^|\.)openvibe\.([a-z]+)$/.exec(h);
        return m && SITE_NAMES[m[1]] ? m[1] : null;
    }
    /** 'auto' = this page's host; a site id that is not a registry id (a Tools satellite's 'dev') also falls back to the host; '' = the whole network. */
    function resolveService(s) {
        const host = () => (typeof location !== 'undefined' ? serviceFor(location.hostname) : null);
        if (s === 'auto') return host();
        return s ? (serviceFor(s) || host()) : null;
    }

    // One request per feed URL for 30 s, shared by the footer line, the pill and the list on a page.
    const _feeds = new Map();
    function feed({ service = null, kind = null, limit = 5, before = null, api = null } = {}) {
        const url = new URL(api || API);
        if (service) url.searchParams.set('service', String(service));
        if (kind) url.searchParams.set('kind', String(kind));
        url.searchParams.set('limit', String(clamp(limit, 1, 100, 5)));
        if (before) url.searchParams.set('before', String(before));
        return readFeed(url.toString());
    }
    function readFeed(key, timeoutMs) {
        const hit = _feeds.get(key);
        if (hit && Date.now() - hit.at < 30000) return hit.promise;
        const init = { headers: { Accept: 'application/json' }, credentials: 'omit' };
        if (timeoutMs && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') init.signal = AbortSignal.timeout(timeoutMs);
        const promise = Promise.resolve().then(() => ovFetch(key, init))
            .then((r) => (r.ok ? r.json() : null)).catch(() => null);
        _feeds.set(key, { at: Date.now(), promise });
        return promise;
    }

    // "5m ago" stays true while the page is open.
    let _ticker = null;
    // A block that appears late keeps the focused control where it was on the screen (4.388.0; UI note #421, Codex's
    // keyboard walk of 12-09: Tab reached Services' footer link, then the shipped list above it filled in and pushed the
    // link 361 px below the window). Scroll anchoring does not help: the block lands between the window's top and the
    // focus. Only the focus moves the page; a reader's scroll position is the browser's business.
    function keepFocusPlace(show) {
        const doc = typeof document !== 'undefined' ? document : null;
        const f = doc && doc.activeElement;
        const watch = f && f !== doc.body && typeof f.getBoundingClientRect === 'function' ? f : null;
        const before = watch ? watch.getBoundingClientRect().top : 0;
        show();
        if (!watch || !watch.isConnected || typeof window === 'undefined' || typeof window.scrollBy !== 'function') return;
        const moved = watch.getBoundingClientRect().top - before;
        if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
    }
    function tick() {
        if (_ticker || typeof setInterval === 'undefined' || typeof document === 'undefined') return;
        _ticker = setInterval(() => {
            for (const t of document.querySelectorAll('time[data-ov-ago]')) t.textContent = ago(t.getAttribute('datetime'));
        }, 60000);
        if (_ticker.unref) _ticker.unref();
    }

    // ── what a visitor reads ────────────────────────────────────
    // A library pin bump ("openvibe-shared v4.1.0 (was v4.0.0) (#34)", opened by pin-bump.js on every repo at once)
    // says nothing to a visitor: the one-liner and the short list pass over them, while the full log keeps library and workshop
    // history, but never announces a feature still switched off. If nothing real shipped, the visitor's card stays hidden.
    const PIN_BUMP = /^openvibe-[a-z][a-z0-9-]* v\d+\.\d+\.\d+ \(was v\d+\.\d+\.\d+\)/;
    // BEGIN switched-off title rule
    // A feature behind an operator's switch is not visitor news yet. Lettered media-plane steps count too.
    function isSwitchedOff(entry) {
        const titles = typeof entry === 'string' ? [entry] : [entry?.subject, entry?.plain];
        return titles.some((title) => {
            const s = String(title || '').trim();
            return /\bbehind\s+(?:the\s+)?(?:switch\s+)?[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b|\((?:still|switched)\s+off(?:\s+for\s+now)?\)/.test(s)
                || /^(?:(?:OpenVibe[. ])?[A-Z][\w.-]*:\s+)?Media plane step \d+[a-z]?\b/.test(s);
        });
    }
    // END switched-off title rule
    function isHousekeeping(e) { return Boolean(e && (e.kind === 'internal' || PIN_BUMP.test(String(e.subject || '')) || isSwitchedOff(e))); }
    // "Pin Shared to 4.547.0", "Pin openvibe-sdk v0.512.0": a pin, one library, a version and nothing else. A change
    // that only has a version somewhere in its words ("Pin your favorite creator on client 2.3.4") is a feature.
    const PIN_LINE = /^pin\s+(?:openvibe[-.\s])?(?:shared|sdk|contracts|publishing|sw|codes-cli)(?:\s+library)?\s+(?:(?:to|at)\s+)?v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?(?:\s*\(was\s+v?\d+\.\d+\.\d+\))?$/i;
    function versionLine(title) {
        const s = String(title || '').trim().replace(/(?:\s*\(#\d+\))+$/, '').replace(/\s*:$/, '');
        // Keep changes named "Pin your favorite creator" or "Release a clearer receipt": only version lines.
        return /^openvibe-[a-z][a-z0-9-]*\s+v?\d+\.\d+\.\d+\s*\(was\s+v?\d+\.\d+\.\d+\)/i.test(s)
            || /^release\s+v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/i.test(s)
            || /^merge (?:remote-tracking )?branch\b/i.test(s)
            || PIN_LINE.test(s);
    }
    function forVisitors(entries, n) {
        const all = Array.isArray(entries) ? entries : [];
        return all.filter(e => e && words(e) && !isHousekeeping(e)
            && !versionLine(plainSubject(e)) && !versionLine(e.plain)).slice(0, n);
    }

    // ── latest: the one-liner ───────────────────────────────────
    /** Render the newest entry into `node` (exported for tests). A node that is an <a> keeps its own href. */
    function renderLatest(node, data, opts) {
        const o = opts || {};
        const e = forVisitors(data && data.entries, 1)[0] || null;
        node.textContent = '';
        if (!e) { node.hidden = true; node.removeAttribute('title'); return node; }
        node.classList.add('ov-shipped-latest');
        const href = localHref(o.href) || (node.tagName === 'A' && node.getAttribute('href')) || null;
        if (node.tagName === 'A' && href) node.setAttribute('href', href);
        const subject = plainSubject(e) || words(e);   // no "(#580)", no leading site name (4.410.0)
        const ic = el('span', { class: 'ov-shipped-ic' });
        ic.appendChild(rocket());
        const when = el('span', { class: 'ov-shipped-when' }, o.service ? 'Shipped · ' : `${siteName(e.service)} shipped · `);
        when.appendChild(timeEl(e.deployed_at));
        const txt = el('span', { class: 'ov-shipped-txt' });
        txt.append(when, el('b', {}, subject));
        node.append(ic, txt, chevron());
        node.title = subject;
        keepFocusPlace(() => {
            node.hidden = false;
            if (node.style && node.style.display === 'none') node.style.display = '';
        });
        tick();
        return node;
    }
    async function latest(target, opts) {
        const o = { ...(opts || {}) };
        const node = typeof target === 'string' ? document.querySelector(target) : target;
        if (!node) return null;
        o.service = resolveService(o.service);
        style();
        // A few more than one, so a run of pin bumps does not hide the newest real change.
        return renderLatest(node, await feed({ service: o.service, limit: 12, api: o.api }), o);
    }

    // ── list: the newest few (the "What's new" card) ─────────────
    // Opus's design (11-09, the owner: "show the latest blog post… rich content… with the image… elegant… use AI for
    // tags or topics"): the site's newest devblog post leads with its picture, then the last changes as rows, each with
    // what kind of change it is (New, Better, Fixed: Blog's blog.changelog.tag task), its plain words and up to two
    // areas. Entries without those fields (before the task ran) read as before: their subject, no kind, no areas.
    const KINDS = { new: 'New', better: 'Improved', fixed: 'Fixed' };
    function kindTag(e) { const k = e && KINDS[e.kind]; return k && e.kind !== 'better' ? el('span', { class: `ov-shipped-kind is-${e.kind}` }, k) : null; }
    function areaChips(e, n) {
        const areas = Array.isArray(e && e.areas) ? e.areas.filter((a) => typeof a === 'string' && a).slice(0, n) : [];
        if (!areas.length) return null;
        const box = el('span', { class: 'ov-shipped-areas' });
        for (const a of areas) box.appendChild(el('span', {}, a));
        return box;
    }
    function words(e) { return typeof (e && e.plain) === 'string' && e.plain.trim() ? e.plain.trim() : plainSubject(e); }
    // 4.348.0: the lead is drawn by the devblog kit (devblog.js, the same card as openvibe.blog's: the title as poster
    // art over the post's picture), fetched beside this script once a lead exists; until then, and without it, the plain
    // card below stands. 12-23 (plan 46): by its content hash (CSS_REV), so a release's card is never a day-old edge copy.
    let kitLoad = null;
    function sibling(name) {
        if (typeof document === 'undefined') return null;
        const s = document.querySelector('script[src*="/shipped.js"]');
        if (!s) return null;
        try { const u = new URL(s.getAttribute('src'), location.href); u.pathname = u.pathname.replace(/shipped\.js$/, name); u.search = CSS_REV[name] ? `?v=${CSS_REV[name]}` : ''; return u.href; } catch { return null; }
    }
    function loadKit() {
        if (typeof window === 'undefined') return Promise.resolve(null);
        if (window.OVDevblog) return Promise.resolve(window.OVDevblog);
        if (kitLoad) return kitLoad;
        const js = sibling('devblog.js'), css = sibling('devblog.css');
        if (!js) return Promise.resolve(null);
        kitLoad = new Promise((ok) => {
            if (css && !document.querySelector('link[data-ov-devblog]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = css; l.setAttribute('data-ov-devblog', ''); document.head.appendChild(l); }
            const sc = document.createElement('script'); sc.src = js; sc.async = true;
            sc.onload = () => ok(window.OVDevblog || null); sc.onerror = () => ok(null);
            document.head.appendChild(sc);
        });
        return kitLoad;
    }
    function upgradeLead(card, post) {
        loadKit().then((D) => {
            if (!D || !card.isConnected) return;
            const box = el('div', { class: 'ov-shipped-dev-kit' });
            // The kit escapes every text and keeps only https and same-site addresses (devblog.test.js).
            box.innerHTML = D.grid([{ title: String(post.title), url: safeUrl(post.url), summary: post.summary ? String(post.summary) : '', date: post.date || null,
                category: { name: 'Devblog' }, image: safeUrl(post.figure), art: post.art && typeof post.art === 'object' ? post.art : null, site: post.site ? String(post.site) : null }]);
            card.replaceWith(box);
        }).catch(() => {});
    }
    function devblogCard(post) {
        const href = post && safeUrl(post.url);
        if (!href || !post.title) return null;
        const a = el('a', { class: 'ov-shipped-dev', href });
        const fig = safeUrl(post.figure);
        if (fig) { const img = el('img', { src: fig, alt: '', loading: 'lazy', decoding: 'async' }); a.appendChild(img); }
        const text = el('span', { class: 'ov-shipped-dev-text' });
        text.appendChild(el('small', {}, 'Devblog'));
        text.appendChild(el('b', {}, String(post.title)));
        if (post.summary) text.appendChild(el('span', {}, String(post.summary)));
        a.appendChild(text);
        return a;
    }

    // The Network home already mounts this exact widget. Keep the other sites' compact lists and /updates unchanged.
    function isSplitHome(node, o) {
        return !o.service && node.id === 'ov-shipped' && o.more === '/updates'
            && node.parentElement && node.parentElement.classList.contains('shipped-strip');
    }
    const splitMounts = new WeakMap();
    let splitCounter = 0;
    const BLOG_API = 'https://openvibe.blog/api/v1/blogs/openvibe/posts?limit=2';
    const BLOG_ARCHIVE = 'https://openvibe.blog/#posts';

    function httpsOn(value, hosts) {
        if (typeof value !== 'string' || !value) return null;
        try {
            const u = new URL(value);
            return u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.includes(u.hostname) ? u : null;
        } catch { return null; }
    }
    function blogPost(post) {
        const u = post && httpsOn(post.url, ['openvibe.blog']);
        const title = post && typeof post.title === 'string' ? post.title.trim() : '';
        if (!u || !/^\/@openvibe\/[^/]+\/?$/.test(u.pathname) || !title) return null;
        return { title, url: u.href, summary: typeof post.summary === 'string' ? post.summary.trim() : '', date: post.published_at };
    }
    function blogCard(post, next) {
        const a = el('a', { class: 'ov-shipped-blog-card' + (next ? ' ov-shipped-blog-next' : ''), href: post.url });
        const meta = el('span', { class: 'ov-shipped-blog-meta' });
        meta.appendChild(el('span', { class: 'ov-shipped-site' }, next ? 'Up next' : 'OpenVibe.Blog'));
        if (post.date && Number.isFinite(Date.parse(post.date))) meta.appendChild(timeEl(post.date));
        a.append(meta, el('strong', { class: 'ov-shipped-blog-title' }, post.title));
        if (post.summary) a.appendChild(el('span', { class: 'ov-shipped-blog-summary' }, post.summary));
        return a;
    }
    function drawSplitBlog(box, data) {
        const source = data && Array.isArray(data.posts) ? data.posts : null;
        const total = source && Number.isSafeInteger(data.total) && data.total >= source.length ? data.total : null;
        const posts = (source || []).map(blogPost).filter(Boolean).slice(0, 2);
        box.textContent = '';
        if (posts.length) {
            box.appendChild(blogCard(posts[0], false));
            if (posts[1] && posts[1].url !== posts[0].url) box.appendChild(blogCard(posts[1], true));
        } else {
            box.appendChild(el('p', { class: 'ov-shipped-split-note' },
                total === 0 ? 'No posts have been published yet.' : 'The latest posts are unavailable right now.'));
        }
        const caption = total === null ? 'Visit OpenVibe.Blog' : 'See all ' + total.toLocaleString() + ' ' + (total === 1 ? 'post' : 'posts');
        box.appendChild(el('a', { class: 'ov-shipped-split-more', href: BLOG_ARCHIVE }, caption));
        return total === 0;
    }
    function splitSite(id) {
        // These used the same Video site in the registry before and after its repository rename.
        return id === 'media-hub' ? 'video' : id;
    }
    function splitCodeRow(e, areaNames) {
        const service = splitSite(e.service);
        const kind = KINDS[e.kind] || (e.kind === 'internal' ? 'Internal' : null);
        const title = words(e) || 'Code update';
        const item = el('li', { class: 'ov-shipped-code-row', 'data-service': service });
        const stamp = el('div', { class: 'ov-shipped-code-stamp' });
        stamp.appendChild(el('span', { class: 'ov-shipped-site' }, siteName(service)));
        if (kind) stamp.appendChild(el('span', { class: 'ov-shipped-kind is-' + e.kind }, kind));
        if (e.deployed_at && Number.isFinite(Date.parse(e.deployed_at))) stamp.appendChild(timeEl(e.deployed_at));

        const details = el('div', { class: 'ov-shipped-code-details' });
        const tags = Array.isArray(e.areas) ? [...new Set(e.areas.filter((a) => typeof a === 'string' && a))].slice(0, 4) : [];
        if (tags.length) {
            const chips = el('span', { class: 'ov-shipped-areas' });
            for (const id of tags) chips.appendChild(el('span', {}, areaNames.get(id) || siteName(id)));
            details.appendChild(chips);
        }
        const sourceHosts = ['github.com', 'git.openvibe.codes'];
        const pr = httpsOn(e.pr_url, sourceHosts), commit = httpsOn(e.url, sourceHosts);
        if (pr || commit) {
            const n = Number(e.pr);
            const short = /^[0-9a-f]{7,12}$/i.test(String(e.short || '')) ? e.short : '';
            const label = pr ? (Number.isSafeInteger(n) && n > 0 ? 'PR #' + n : 'Pull request') : (short ? 'Commit ' + short : 'Commit');
            const href = (pr || commit).href;
            details.appendChild(el('a', { class: 'ov-shipped-code-link', href, 'aria-label': label + ': ' + title }, label));
        }
        item.append(stamp, el('strong', { class: 'ov-shipped-code-title' }, title));
        if (details.childNodes.length) item.appendChild(details);
        return item;
    }
    function drawSplitCode(box, data, o) {
        box.textContent = '';
        const all = data && Array.isArray(data.entries) ? data.entries : null;
        const entries = forVisitors(all && all.filter((e) => e && typeof e.service === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(e.service)),
            clamp(o.limit, 1, 20, 5));
        const empty = !!all && !entries.length;
        box.parentElement.hidden = empty;
        if (empty) return true;
        if (!entries.length) {
            box.appendChild(el('p', { class: 'ov-shipped-split-note' }, 'Code updates are unavailable right now.'));
        } else {
            const values = data.vocabulary && Array.isArray(data.vocabulary.areas) ? data.vocabulary.areas : [];
            const areaNames = new Map(values.filter((v) => v && typeof v.id === 'string' && typeof v.label === 'string').map((v) => [v.id, v.label]));
            const rows = entries.map((e) => splitCodeRow(e, areaNames));
            const listId = 'ov-shipped-code-list-' + ++splitCounter;
            const list = el('ul', { id: listId, class: 'ov-shipped-code-list' });
            list.append(...rows);
            const bar = el('div', { class: 'ov-shipped-bar ov-shipped-site-filters', role: 'group', 'aria-label': 'Filter code updates by site' });
            const status = el('p', { class: 'ov-shipped-split-status', role: 'status' });
            const sites = [...new Set(entries.map((e) => splitSite(e.service)))];
            const buttons = new Map();
            for (const service of ['', ...sites]) {
                const b = el('button', { type: 'button', class: 'ov-shipped-chip', 'aria-controls': listId, 'aria-pressed': String(!service) },
                    service ? siteName(service) : 'All');
                b.addEventListener('click', () => {
                    for (const [id, chip] of buttons) chip.setAttribute('aria-pressed', String(id === service));
                    let shown = 0;
                    for (const row of rows) { row.hidden = Boolean(service && row.getAttribute('data-service') !== service); if (!row.hidden) shown++; }
                    status.textContent = shown + (shown === 1 ? ' update' : ' updates') + (service ? ' for ' + siteName(service) : ' across all sites');
                });
                buttons.set(service, b);
                bar.appendChild(b);
            }
            box.append(bar, status, list);
        }
        const more = localHref(o.more);
        if (more) box.appendChild(el('a', { class: 'ov-shipped-split-more', href: more }, 'All code updates'));
        return false;
    }
    function splitMount(node, o) {
        const existing = splitMounts.get(node);
        if (existing && Date.now() - existing.at < 30000) return existing.promise;
        const grid = el('div', { class: 'ov-shipped-split-grid' });
        const section = (className, title, waiting) => {
            const block = el('section', { class: 'ov-shipped-split-panel ' + className, 'aria-label': title });
            const box = el('div');
            box.appendChild(el('p', { class: 'ov-shipped-split-note' }, waiting));
            block.append(el('h3', {}, title), box);
            grid.appendChild(block);
            return box;
        };
        const blog = section('ov-shipped-blog', 'From the blog', 'Loading posts…');
        const code = section('ov-shipped-code', 'Code updates', 'Loading updates…');
        keepFocusPlace(() => {
            node.textContent = '';
            node.classList.add('ov-shipped', 'ov-shipped-split');
            node.append(el('h2', { class: 'ov-shipped-split-title' }, o.title || 'Recently shipped across OpenVibe'), grid);
            node.hidden = false;
        });
        let emptyCode = false, emptyBlog = false;
        const [entries, posts] = [
            feed({ limit: Math.min(50, clamp(o.limit, 1, 20, 5) * 3), api: o.api })
                .then((data) => keepFocusPlace(() => { emptyCode = drawSplitCode(code, data, o); })),
            readFeed(BLOG_API, 4500)
                .then((data) => keepFocusPlace(() => { emptyBlog = drawSplitBlog(blog, data); })),
        ];
        const promise = Promise.all([entries, posts]).then(() => {
            if (emptyCode && emptyBlog) keepFocusPlace(() => { node.hidden = true; });
            tick(); return node;
        });
        splitMounts.set(node, { at: Date.now(), promise });
        return promise;
    }


    // A page can give the shipped block a heading of its own (Tips uses a fold's summary).
    // Only an exact adjacent heading is reused; never remove a heading from some other block.
    function listHost(node, title) {
        const wrap = node.parentElement?.classList.contains('ov-shipped-home') ? node.parentElement : null;
        const outer = wrap?.parentElement;
        const summary = outer?.tagName === 'DETAILS' && Array.from(outer.children).find(c => c.tagName === 'SUMMARY');
        const same = h => !!h && !!title && h.textContent.trim() === title.trim();
        const heading = summary && summary.querySelector('h1,h2,h3,h4,h5,h6');
        if (same(heading) && Array.from(outer.children).every(c => c === summary || c === wrap)) {
            outer.setAttribute('data-ov-shipped-host', '');
            return { wrap, fold: outer, heading };
        }
        const previous = (wrap || node).previousElementSibling;
        return { wrap, fold: null, heading: previous && /^H[1-6]$/.test(previous.tagName) && same(previous) ? previous : null };
    }
    function showList(node, host, show) {
        node.hidden = !show;
        if (host.wrap) host.wrap.hidden = !show;
        if (host.fold) host.fold.hidden = !show;
        else if (host.heading) host.heading.hidden = !show;
    }
    /** Render a changelog answer into `node` (exported for tests). */
    function render(node, data, opts) {
        const o = opts || {};
        const entries = forVisitors(data && data.entries, clamp(o.limit, 1, 20, 5));
        const lead = devblogCard(data && data.latest_devblog);
        const title = o.title === '' ? '' : o.title || "What's new";
        const host = listHost(node, title);
        if (typeof document !== 'undefined') style();
        // Rows the server printed (frame.shipped, data-ov-ssr) stay when the feed cannot be read: a failed request
        // must not empty a page that already shows the changes.
        const drawn = node.querySelector(':scope > .ov-shipped[data-ov-ssr]');
        const ssr = drawn ? drawn.outerHTML : '';
        node.textContent = '';
        if (!entries.length && !lead) {
            if (ssr && !Array.isArray(data && data.entries)) { node.innerHTML = ssr; keepFocusPlace(() => showList(node, host, true)); } else keepFocusPlace(() => showList(node, host, false));
            return node;
        }
        node.classList.add('ov-shipped');
        if (title && !host.heading) node.appendChild(el('h3', {}, title));
        if (lead) { node.appendChild(lead); if (typeof document !== 'undefined' && !o.plain) upgradeLead(lead, data.latest_devblog); }
        const ul = el('ul', { class: 'ov-shipped-rows' });
        const showSite = o.showSite != null ? o.showSite : !o.service;
        for (const e of entries) {
            const li = el('li', { class: 'ov-shipped-row' });
            const k = kindTag(e); if (k) li.appendChild(k);
            if (showSite) li.appendChild(el('span', { class: 'ov-shipped-site' }, siteName(e.service)));
            const href = safeUrl(e.url);
            const text = words(e);
            const a = el(href ? 'a' : 'span', href ? { href, class: `ov-shipped-subject${e.major ? ' ov-shipped-major' : ''}`, rel: 'noopener', target: '_blank', title: e.subject || text } : { class: `ov-shipped-subject${e.major ? ' ov-shipped-major' : ''}` }, text);
            li.appendChild(a);
            const chips = areaChips(e, 2); if (chips) li.appendChild(chips);
            if (e.deployed_at) li.appendChild(timeEl(e.deployed_at));
            ul.appendChild(li);
        }
        if (entries.length) node.appendChild(ul);
        const links = el('div', { class: 'ov-shipped-links' });
        const more = localHref(o.more);
        const go = (a) => { a.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14" style="margin-left:5px;vertical-align:-2px"><path d="M3.2 12h16.7M13.7 5.7l6.3 6.3l-6.3 6.3"/></svg>'); return a; };
        if (more) links.appendChild(go(el('a', { href: more }, 'All updates')));
        const post = data.latest_post && safeUrl(data.latest_post.url) ? data.latest_post : null;
        if (post) links.appendChild(go(el('a', { class: 'ov-shipped-notes', href: post.url }, `Patch notes: ${String(post.title || 'latest').replace(/^Patch notes:\s*/, '')}`)));
        if (links.childNodes.length) node.appendChild(links);
        keepFocusPlace(() => showList(node, host, true));
        tick();
        return node;
    }
    async function list(target, opts) {
        const o = { ...(opts || {}) };
        const node = typeof target === 'string' ? document.querySelector(target) : target;
        if (!node) return null;
        o.service = resolveService(o.service);
        style();
        if (isSplitHome(node, o)) return splitMount(node, o);
        return render(node, await feed({ service: o.service, limit: Math.min(50, clamp(o.limit, 1, 20, 5) * 3), api: o.api }), o);
    }

    // ── grouping (4.47.2): one row for the same change on many sites ──
    // A pin round lands the same commit line on thirty sites within a minute, and a fleet fix ("Touch targets on
    // phones") on a dozen: shown one by one they bury everything else. Entries of one day with the same change fold
    // into one row: a pin bump by package and version, anything else by its subject without the PR number.
    const PIN_KEY = /^(openvibe-[a-z][a-z0-9-]*) v(\d+\.\d+\.\d+)(?: \(was v\d+\.\d+\.\d+\))?/;
    const PKG = { 'openvibe-shared': ['Shared', 'OpenVibe.Shared'], 'openvibe-sdk': ['SDK', 'OpenVibe.SDK'], 'openvibe-contracts': ['Contracts', 'OpenVibe.Contracts'] };
    // The subject without its PR number, and without a leading "Play: " naming the entry's own site, so "Play: sign-in
    // on …" and "Help: sign-in on …" are the same change.
    const squash = (x) => String(x || '').replace(/[\s.-]/g, '').toLowerCase();
    function plainSubject(e) {
        let s = String((e && e.subject) || '').replace(/\s*\(#\d+\)\s*$/, '').trim();
        const m = /^([A-Za-z][\w .-]{0,24}):\s+(.+)$/.exec(s);
        if (m && e) {
            const p = squash(m[1]).replace(/^openvibe/, '');
            if (p && (p === squash(e.service) || p === squash(siteName(e.service)))) s = m[2].charAt(0).toUpperCase() + m[2].slice(1);
        }
        return s;
    }
    function pinOf(e) {
        const m = PIN_KEY.exec(plainSubject(e));
        if (!m) return null;
        const k = PKG[m[1]] || [m[1].replace(/^openvibe-/, ''), null];
        return { pkg: m[1], version: m[2], name: k[0], repo: k[1] };
    }
    function groupKey(e) { const p = pinOf(e); return p ? `pin:${p.pkg}@${p.version}` : `s:${plainSubject(e).toLowerCase()}`; }
    /** Entries in their order, the same change on many sites folded into one group (exported: the server page uses it). */
    function groupEntries(entries, dayKey) {
        const out = [], at = new Map();
        for (const e of entries || []) {
            const k = `${dayKey ? dayKey(e) : ''}|${groupKey(e)}`;
            const g = at.get(k);
            if (g) g.entries.push(e);
            else { const ng = { key: k, entries: [e], pin: pinOf(e) }; at.set(k, ng); out.push(ng); }
        }
        return out;
    }
    /** What a group's row says: "Shared 4.45.0 reached 31 sites", or the shared subject. */
    function groupTitle(g) {
        const sites = new Set(g.entries.map((e) => e.service)).size;
        if (g.pin) return `${g.pin.name} ${g.pin.version} reached ${sites} ${sites === 1 ? 'site' : 'sites'}`;
        return plainSubject(g.entries[0]);
    }
    function groupNotes(g) { return g.pin && g.pin.repo ? `https://github.com/OpenVibers/${g.pin.repo}/blob/v${g.pin.version}/CHANGELOG.md` : null; }

    // ── log: the updates page ───────────────────────────────────
    function dayOf(iso) { return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }); }
    function entryRow(e, showSite) {
        const row = el('div', { class: 'ov-shipped-entry' });
        const sha = String(e.sha || '');
        const repo = String(e.repo || '').split('/').pop();
        const href = repo && /^[A-Za-z0-9_.-]+$/.test(repo) && /^[0-9a-f]{7,40}$/i.test(sha)
            ? `https://git.openvibe.codes/OpenVibers/${repo}/commit/${sha}` : safeUrl(e.url);
        row.appendChild(el(href ? 'a' : 'span', href ? { class: 'ov-shipped-hash', href, target: '_blank', rel: 'noopener', title: 'The change on OpenVibers Git' } : { class: 'ov-shipped-hash' }, e.short || sha.slice(0, 7)));
        if (showSite) row.appendChild(el('span', { class: 'ov-shipped-site' }, siteName(e.service)));
        const text = el('span', { class: `ov-shipped-text${e.major ? ' ov-shipped-major' : ''}`, title: String(e.subject || '') });
        const kind = kindTag(e);
        if (kind) text.appendChild(kind);
        text.appendChild(document.createTextNode(words(e)));
        const areas = areaChips(e, 2);
        if (areas) text.appendChild(areas);
        row.appendChild(text);
        if (e.kind) row.setAttribute('data-kind', String(e.kind));
        const meta = el('span', { class: 'ov-shipped-meta' });
        const time = new Date(e.deployed_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
        // Every commit is the OpenVibers account's: naming it on each row says nothing.
        meta.textContent = `${e.author && e.author !== 'OpenVibers' ? `${e.author} · ` : ''}${time}`;
        row.appendChild(meta);
        return row;
    }
    const hhmm = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    function groupRow(g, open) {
        const row = el('div', { class: 'ov-shipped-entry ov-shipped-group' });
        const sites = [...new Set(g.entries.map((e) => e.service))];
        row.appendChild(el('span', { class: 'ov-shipped-count', title: `${g.entries.length} changes` }, String(sites.length)));
        const text = el('span', { class: 'ov-shipped-text' }, groupTitle(g));
        const notes = groupNotes(g);
        if (notes) { text.appendChild(document.createTextNode(' ')); text.appendChild(el('a', { class: 'ov-shipped-notes', href: notes, target: '_blank', rel: 'noopener' }, "What's in it")); }
        row.appendChild(text);
        const first = hhmm(g.entries[g.entries.length - 1].deployed_at), last = hhmm(g.entries[0].deployed_at);
        row.appendChild(el('span', { class: 'ov-shipped-meta' }, first === last ? last : `${first}–${last}`));
        const fold = el('details', { class: 'ov-shipped-fold' });
        if (open) fold.open = true;
        const names = sites.map(siteName);
        fold.appendChild(el('summary', {}, names.length > 7 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ')));
        const list = el('div', { class: 'ov-shipped-entries' });
        for (const e of g.entries) list.appendChild(entryRow(e, true));
        fold.appendChild(list);
        row.appendChild(fold);
        return row;
    }
    /** Append entries under day headings, continuing the last day already shown (exported for tests). */
    function appendDays(box, entries, showSite) {
        let day = box.lastElementChild && box.lastElementChild.classList.contains('ov-shipped-day') ? box.lastElementChild : null;
        for (const e of entries) {
            if (isSwitchedOff(e)) continue;
            const d = dayOf(e.deployed_at);
            if (!day || day.getAttribute('data-day') !== d) {
                day = el('section', { class: 'ov-shipped-day', 'data-day': d });
                day.appendChild(el('h3', {}, d));
                day.appendChild(el('div', { class: 'ov-shipped-entries' }));
                box.appendChild(day);
            }
            // The same change again on this day: it joins that row (across "Load more" pages too).
            if (!day._groups) day._groups = new Map();
            const k = groupKey(e), hit = day._groups.get(k);
            if (hit) {
                hit.g.entries.push(e);
                const det = hit.node.querySelector && hit.node.querySelector('details');
                const fresh = groupRow(hit.g, Boolean(det && det.open));
                hit.node.replaceWith(fresh);
                hit.node = fresh;
            } else if (e.kind === 'internal' && !pinOf(e)) {
                let fold = day.querySelector(':scope > .ov-shipped-house');
                if (!fold) {
                    fold = el('details', { class: 'ov-shipped-house' });
                    fold.appendChild(el('summary', {}, ''));
                    fold.appendChild(el('div', { class: 'ov-shipped-entries' }));
                    day.appendChild(fold);
                }
                fold.lastElementChild.appendChild(entryRow(e, showSite));
                const n = fold.lastElementChild.children.length;
                fold.firstElementChild.textContent = `${n} housekeeping ${n === 1 ? 'change' : 'changes'} (library updates and internal work)`;
            } else {
                const node = entryRow(e, showSite);
                day._groups.set(k, { g: { key: k, entries: [e], pin: pinOf(e) }, node });
                day.querySelector(':scope > .ov-shipped-entries').appendChild(node);
            }
        }
    }
    async function log(target, opts) {
        const o = { ...(opts || {}) };
        const node = typeof target === 'string' ? document.querySelector(target) : target;
        if (!node) return null;
        style();
        const own = resolveService(o.service);
        const pageSize = clamp(o.limit, 10, 100, 50);
        const params = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
        // ?site= picks the site on the whole-network page (and "all" on a site's own page).
        let current = own;
        const asked = params.get('site');
        if (asked === 'all') current = null;
        else if (asked && serviceFor(asked)) current = serviceFor(asked);

        // The log the server printed (frame.updatesBody) sits just before this box, with its stylesheet before it: it stays
        // until this log has loaded, and stays for good when the feed cannot be read.
        const prev = node.previousElementSibling;
        let printed = prev && prev.matches && prev.matches('.ov-shipped-days[data-ov-ssr="log"]') ? prev : null;
        node.textContent = '';
        node.classList.add('ov-shipped-log');
        const bar = el('div', { class: 'ov-shipped-bar', role: 'group', 'aria-label': 'Which site' });
        const kinds = el('div', { class: 'ov-shipped-bar ov-shipped-kinds', role: 'group', 'aria-label': 'Which kind of change' });
        let kindNow = KINDS[params.get('kind')] ? params.get('kind') : '';
        let facets = null;
        const posts = el('aside', { class: 'ov-shipped-posts', hidden: '' });
        const days = el('div', { class: 'ov-shipped-days' });
        days.style.cssText = 'display:flex;flex-direction:column;gap:24px;min-width:0';
        const more = el('button', { type: 'button', class: 'ov-shipped-more', hidden: '' }, 'Load more');
        // The first load shows one "Loading…" line on its own (and a site's own chips, known up front), so the chips,
        // the patch notes and the days arrive together instead of pushing a visible line down the page (layout shift).
        const loading = el('p', { class: 'ov-shipped-empty' }, 'Loading…');
        function drawKinds() {
            kinds.textContent = '';
            for (const [k, label] of [['', 'All changes'], ['new', 'New'], ['better', 'Improved'], ['fixed', 'Fixed']]) {
                const count = k && facets && facets.kinds ? Number(facets.kinds[k]) || 0 : null;
                const b = el('button', { type: 'button', class: 'ov-shipped-chip', 'aria-pressed': String(kindNow === k) }, label);
                if (count != null) b.appendChild(el('span', { class: 'ov-shipped-n' }, ` ${count.toLocaleString()}`));
                b.addEventListener('click', () => {
                    kindNow = k;
                    if (o.syncUrl !== false && typeof history !== 'undefined' && history.replaceState) {
                        const u = new URL(location.href);
                        if (k) u.searchParams.set('kind', k); else u.searchParams.delete('kind');
                        history.replaceState(history.state, '', u.pathname + u.search + u.hash);
                    }
                    drawKinds();
                    load(true);
                });
                kinds.appendChild(b);
            }
        }
        drawKinds();
        if (kindNow) days.setAttribute('data-kind', kindNow);
        node.append(bar, kinds, posts, ...(printed ? [] : [loading]), days, more);
        let next = null;
        let seq = 0;

        function setUrl(svc) {
            if (o.syncUrl === false || typeof history === 'undefined' || !history.replaceState) return;
            const u = new URL(location.href);
            if (own ? svc === own : !svc) u.searchParams.delete('site'); else u.searchParams.set('site', svc || 'all');
            history.replaceState(history.state, '', u.pathname + u.search + u.hash);
        }
        function chip(label, svc) {
            const b = el('button', { type: 'button', class: 'ov-shipped-chip', 'aria-pressed': String((svc || null) === (current || null)) }, label);
            b.addEventListener('click', () => { current = svc || null; setUrl(current); load(true); });
            return b;
        }
        function drawBar(sites) {
            bar.textContent = '';
            if (own) { bar.append(chip(siteName(own), own), chip('All of OpenVibe', null)); return; }
            bar.append(chip('Everything', null));
            for (const s of (sites || []).slice(0, 30)) bar.appendChild(chip(siteName(s.service), s.service));
        }
        function drawPosts(list) {
            posts.textContent = '';
            const good = (list || []).filter((p) => safeUrl(p.url)).slice(0, 5);
            if (!good.length || o.posts === false) { posts.hidden = true; return; }
            posts.appendChild(el('h3', {}, 'Patch notes'));
            const ul = el('ul');
            for (const p of good) {
                const li = el('li');
                li.appendChild(el('a', { href: p.url }, p.title || 'Patch notes'));
                if (p.published_at) li.appendChild(el('small', {}, `${new Date(p.published_at).toLocaleDateString()}${p.entries ? ` · ${p.entries} changes` : ''}`));
                ul.appendChild(li);
            }
            posts.appendChild(ul);
            posts.hidden = false;
        }
        let sitesSeen = null;
        async function load(reset) {
            const mine = ++seq;
            if (reset) {
                next = null;
                days.textContent = '';
                if (!loading.parentNode && !printed) days.appendChild(el('p', { class: 'ov-shipped-empty' }, 'Loading…'));
                for (const b of bar.querySelectorAll('.ov-shipped-chip')) b.setAttribute('aria-pressed', 'false');
            }
            more.disabled = true;
            const data = await feed({ service: current, kind: kindNow || null, limit: pageSize, before: reset ? null : next, api: o.api });
            if (mine !== seq) return;
            if (reset) {
                days.textContent = '';
                loading.remove();
                if (data && data.sites) sitesSeen = data.sites;
                if (!own && !sitesSeen) {
                    const all = await feed({ service: null, limit: 1, api: o.api });
                    sitesSeen = all && all.sites;
                }
                drawBar(sitesSeen);
                for (const b of bar.querySelectorAll('.ov-shipped-chip')) if (b.textContent === (current ? siteName(current) : (own ? 'All of OpenVibe' : 'Everything'))) b.setAttribute('aria-pressed', 'true');
                drawPosts(data && data.posts);
                facets = (data && data.facets) || null;
                drawKinds();
            }
            if (data && printed) { printed.remove(); printed = null; }
            if (!data) {
                if (reset && !printed) days.appendChild(el('p', { class: 'ov-shipped-empty' }, 'The update history could not be loaded just now.'));
                more.hidden = true;
                return;
            }
            const entries = (Array.isArray(data.entries) ? data.entries : []).filter((e) => !isSwitchedOff(e));
            next = data.next || null;
            if (entries.length) days.querySelector('.ov-shipped-empty')?.remove();
            appendDays(days, entries, !current);
            if (!days.querySelector('.ov-shipped-day')) {
                days.querySelector('.ov-shipped-empty')?.remove();
                days.appendChild(el('p', { class: 'ov-shipped-empty' }, next ? 'No visitor updates in this batch.'
                    : kindNow ? `Nothing marked ${KINDS[kindNow]} in this history yet.` : 'Nothing has shipped here for visitors yet.'));
            }
            more.hidden = !next;
            more.disabled = false;
            tick();
        }
        more.addEventListener('click', () => load(false));
        if (own) drawBar(null);
        await load(true);
        return node;
    }

    // ── markup ──────────────────────────────────────────────────
    const VIEWS = { latest, list, log };
    /** Mount every [data-ov-shipped] element under `root` once. */
    function scan(rootEl) {
        const r = rootEl || (typeof document !== 'undefined' ? document : null);
        if (!r || !r.querySelectorAll) return [];
        const out = [];
        // One in a block the shared fold keeps folded (ov-fold-first.js; docs/fold.md) is read and drawn as its block opens.
        const F = typeof window !== 'undefined' ? window.OVFold : null;
        const asleep = (n) => !!F && typeof F.isOpen === 'function' && document.documentElement.hasAttribute('data-ov-folding') && !F.isOpen(n);
        const mount = (n, view) => {
            if (n.hasAttribute('data-ov-shipped-mounted')) return null;
            n.setAttribute('data-ov-shipped-mounted', '');
            const d = n.dataset || {};
            return view(n, { service: d.service || null, limit: d.limit, title: d.title, href: d.href, more: d.more, api: d.api, posts: d.posts === 'off' ? false : undefined }).catch(() => null);
        };
        for (const n of r.querySelectorAll('[data-ov-shipped]')) {
            if (n.hasAttribute('data-ov-shipped-mounted')) continue;
            const view = VIEWS[n.getAttribute('data-ov-shipped')];
            if (!view) continue;
            if (!asleep(n)) out.push(mount(n, view));
            else if (!n._ovShippedWaits) { n._ovShippedWaits = true; out.push(F.opened(n).then(() => mount(n, view))); }
        }
        return out;
    }

    return { latest, list, mount: list, log, scan, render, renderLatest, appendDays, groupEntries, groupTitle, groupNotes, serviceFor, ago, API, SITE_NAMES, siteName, isHousekeeping, isSwitchedOff, forVisitors };
}));
