/**
 * openvibe-shared/ov-trending.js — every search box shows what people are searching for (4.277.0; plan 2026-11-13 §AD.13
 * (1); the owner, 11-15: "it scrolls thru what's trending with a cool animation/effects in the search input itself …
 * across all sites").
 *
 *   a site's own search: <form action="/search"><input type="search" name="q"> (or inside role="search")
 *                                                the navbar loads this file when a page has one, and it attaches to every
 *                                                such box, now and added later, with what people search on OpenVibe
 *   <input data-ov-trending …>                   any other box that wants the same
 *   data-ov-trending="off"                       leaves a box alone (a box that is not a search, a password, a code)
 *   data-ov-trending="own"                       waits for its page to attach it with its own list (below)
 *   data-ov-trending="people|streams|tools|docs" what the box is for: the page's own items of that kind are suggested
 *                                                (people: profile links; streams, tools: [data-ov-stream], [data-ov-tool];
 *                                                docs: the main headings). Without it, the main content's headings and
 *                                                card titles ([data-ov-title] wins).
 *   data-ov-trending-site="openvibe.exchange"    the site whose trending lead (default: the page's host)
 *   data-ov-trending-items='["GPT-5 nano","DeepSeek"]'   on the box or its form: the page's OWN list, with no script
 *                                                (4.284.0): what this page is about rotates, never the network's
 *                                                trending people (the owner, 11-16: "curated based on the content on
 *                                                the page"); with chips on focus
 *   the shared composer's search (<textarea name="q"> in a GET form, ov-composer.js) is a search box too (4.284.0;
 *                                                the owner: "the suggestions … animated … shared with the other sites
 *                                                … the same composer across sites"): the line sits on its first line
 *   OVTrending.attach(input, { items, prefix, chips, dive, count, head })   a box with its OWN list: items is an array
 *                                                or a function returning one, of strings or { query, pre }; it rotates
 *                                                those, not the network's. chips, dive and count are off unless asked
 *   OVTrending.update(input)                     the box's context changed: its list is read again
 *   OVTrending.detach(input) / .refresh()
 *
 * Content first (the owner, 11-16: "it's not content aware … try GraveGateKeeper, that's a person … dumb to have it here
 * in the vibe"): what people search across OpenVibe belongs only in a site's own search. A box that filters something of
 * the person's (their sessions, their inbox, their chats) never shows it: it stays plain, or its page gives it its own
 * list (the menu: what you can ask and open; the sessions drawer: your sessions). A placeholder its page changes later
 * is taken up at once, so two lines are never drawn on top of each other, and the line sits on the box's own text line.
 *
 * While a box is empty, its placeholder gives way to the trending searches, one at a time in the box itself, the suggestion
 * alone (no "Try"): the line rolls up and out as the next rolls up and in (never an empty box between), every few seconds, and holds while the box
 * is focused (current(input) gives it to the page's own list) (Calm: slower; Off: the
 * first one, still). Tab takes the line shown (on a keyboard), and the box's hint says so on focus. Typing hides it at
 * once; clearing the box brings it back. A box that reads nothing gets its placeholder back as its accessible name.
 *
 * Typing a question opens "Deep dive this" under the box (4.279.0; the owner, 11-15: Exchange's deep dive, "added to
 * all of em using an interconnected system"): OpenVibe Exchange's general deep dive of what is typed, every source read
 * and cited. Arrow Down reaches it, Escape closes it. OV_DEEP_DIVE_URL points elsewhere; data-ov-deep-dive="off" (or
 * Exchange's own search and deep dive pages, which have their own) leaves it out.
 *
 * Focus on an empty box opens the list under it as chips (4.278.0): "Trending" (or "Try" while the list is the site's
 * own pages), up to six, each a button that fills the box and searches. Arrow Down moves into them, the arrows between
 * them, Escape closes; typing closes them. A box with its own suggestions (a datalist, aria-autocomplete, a combobox)
 * or data-ov-trending-chips="off" gets no chips.
 *
 * Counting: a search sent from a box (its form's submit, or Enter in a box without a form) goes to
 * https://openvibe.network/api/frame/searched as a beacon ({ q, site }, text/plain: no preflight), never with Do Not Track
 * or Global Privacy Control on, once per query per ten seconds. The list comes from /api/frame/trending (kept 5 minutes
 * in this tab). Nothing is drawn when the list is empty: the box keeps its own placeholder.
 *
 * Waits its turn (12-30: on a phone at 4x, this file cost a home about 100 style passes and 360 ms in its first 8 s): a box
 * this file finds keeps the placeholder its server wrote until the page has loaded and been idle, or until someone touches
 * or focuses it; only then is the list asked for and the line drawn. A turn moves the lines on the compositor and reads no
 * layout: the box is measured when it is drawn, resized or moved, a long line by its text (a canvas), never by the page.
 * The line holds still while its box is off the screen and while someone scrolls it.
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
    function ovNetworkBeacon(input, ...args) {
        const url = ovNetworkUrl(input);
        return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
            ? navigator.sendBeacon(url, ...args) : false;
    }
    function ovFetch(...args) { return ovNetworkFetch((...xs) => fetch(...xs), ...args); }
    // END network origin policy
    const CSS_REV = { 'ov-trending.css': '44deb24e3b41' };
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

    if (typeof document === 'undefined' || root.OVTrending) return;
    const API = root.OV_TRENDING_API || 'https://openvibe.network/api/frame';
    const DIVE = root.OV_DEEP_DIVE_URL || 'https://openvibe.exchange/deep-dive';
    const CANDIDATES = 'input[type="search"], input[name="q"], input[name="query"], input[name="search"], input[data-ov-trending], textarea[name="q"], textarea[data-ov-trending]';
    /** A site's own search (a GET form that goes somewhere, or role="search"), or a box that asked: never a filter. */
    function siteSearch(i) {
        const own = i.getAttribute('data-ov-trending');
        if (own != null) return own !== 'off' && own !== 'own';
        if (i.type === 'hidden' || i.type === 'password' || i.readOnly || i.disabled) return false;
        if (i.type !== 'search' && !/^(q|query|search)$/.test(i.name || '')) return false;
        if (i.closest('[data-ov-trending="off"]')) return false;
        if (i.closest('[role="search"]')) return true;
        const f = i.form;
        if (!f) return false;
        const a = (f.getAttribute('action') || '').trim();
        return !!a && !/^(#|javascript:)/i.test(a) && String(f.method || 'get').toLowerCase() === 'get';
    }
    const KEEP_MS = 5 * 60_000;
    const host = (location.hostname || '').replace(/^www\./, '');
    const boxes = new Map();   // input → { ghost, line, ro, mo, placeholder, labelled, own, i }
    // 4.446.0 (UI notes #1287, #1422: search.openvibe.network's box is focused on load, and its "On this page" chips
    // opened over the examples and the page title before anyone touched the page): chips open only once the visitor
    // has pressed, clicked, touched or typed; a box focused by the page itself waits for them.
    let interacted = false;
    ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { interacted = true; }, { capture: true, passive: true, once: true }));
    let list = null;           // [{ query }]
    let timer = 0;
    let loading = null;
    let panel = null;          // the open chips: { el, input, kind }
    let taking = false;        // a chip being taken fills the box: not a question being typed
    let idled = false;         // the page has loaded and been idle: a box found from now on is drawn at once
    let idling = false;
    let scrolled = 0;          // when a scroll last moved a box: the line holds still for a moment after
    /** Once the page has loaded and is idle, every box still waiting is drawn. Idle: a whole idle stretch (40 ms or more:
     *  no frame on its way), or ten frames in a row that each left 8 ms or more free (the page draws, but little), or 6 s
     *  after the load at the latest. */
    function whenIdle() {
        if (idling) return;
        idling = true;
        let gone = false;
        const go = () => { if (gone) return; gone = true; idled = true; boxes.forEach((b) => { if (b.wake) b.wake(); }); };
        const later = () => {
            if (typeof root.requestIdleCallback !== 'function') { setTimeout(go, 300); return; }
            const end = Date.now() + 6000;
            let calm = 0;
            const ask = () => root.requestIdleCallback((d) => {
                if (gone) return;   // drawn already (the latest time came first)
                const free = d.timeRemaining();
                calm = free >= 8 ? calm + 1 : 0;
                if (free >= 40 || calm >= 10 || Date.now() >= end) go(); else ask();
            }, { timeout: Math.max(1, end - Date.now()) });
            ask();
        };
        if (document.readyState === 'complete') later(); else root.addEventListener('load', later, { once: true });
        setTimeout(go, 15000);   // a page whose load never ends
    }

    const motion = () => {
        const m = document.documentElement.getAttribute('data-ov-motion');
        if (m === 'off') return 'off';
        return m === 'calm' || m === 'reduced' ? 'calm' : 'full';
    };
    // The line is drawn once its stylesheet applies (place()): its load draws every box that waited for it.
    let cssWait = false;
    const css = () => {
        const l = cssLink('ov-trending-css', 'ov-trending.css', CSS_REV['ov-trending.css']);
        if (!l || cssWait) return;
        cssWait = true;
        l.addEventListener('load', () => boxes.forEach((_b, i) => show(i)), { once: true });
    };

    function load() {
        if (list) return Promise.resolve(list);
        if (loading) return loading;
        const named = document.querySelector('[data-ov-trending-site]');
        const site = (named && named.getAttribute('data-ov-trending-site')) || host;
        const key = `ov_trending:${site}`;
        try {
            const kept = JSON.parse(sessionStorage.getItem(key) || 'null');
            if (kept && Date.now() - kept.at < KEEP_MS && Array.isArray(kept.list)) { list = kept.list; return Promise.resolve(list); }
        } catch { /* storage off: ask */ }
        loading = ovFetch(`${API}/trending?site=${encodeURIComponent(site)}&limit=8`, { credentials: 'omit' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
                list = (d && Array.isArray(d.trending) ? d.trending : []).map((x) => ({ query: String(x.query || '').slice(0, 80), suggested: !!x.suggested })).filter((x) => x.query);
                try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), list })); } catch { /* */ }
                return list;
            })
            .catch(() => { list = []; return list; });
        return loading;
    }

    // ── What a site's box suggests while empty (4.287.0) ──
    // Your recent searches on this site: kept on this device only, recorded when you search from a box here.
    const RECENT_KEY = `ov_trending_recent:${host}`;
    function recentGet() {
        try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, 8) : []; }
        catch { return []; }
    }
    function recentAdd(q) {
        const t = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (t.length < 2) return;
        try { localStorage.setItem(RECENT_KEY, JSON.stringify([t, ...recentGet().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8))); } catch { /* storage off */ }
        // Each site box's mix is read again now, as someone searches, not at its next turn: the chips that open as the box
        // is cleared lead with this search (review of 3455f7e9: a kept mix left it out).
        boxes.forEach((b) => { if (!b.own && b.mix) remix(b); });
    }
    // The page's own items: what the box is for picks them; otherwise its main content's titles.
    const PURPOSE = {
        people: 'a[href^="/@"], a[href*="/u/"], [data-ov-person]',
        streams: '[data-ov-stream], [data-ov-title][data-kind="stream"]',
        tools: '[data-ov-tool], [data-ov-title][data-kind="tool"]',
        docs: 'main h1, main h2, main h3, article h1, article h2',
    };
    const PAGE_TITLES = '[data-ov-title], main h2, main h3, article h2, article h3, [role="main"] h2, [role="main"] h3';
    // The attributes the selectors above and NOT_CONTENT read: a change to any of them changes the page's items (start()).
    const PAGE_ATTRS = ['hidden', 'class', 'style', 'aria-hidden', 'data-ov-title', 'open', 'href', 'role', 'data-ov-person', 'data-ov-stream', 'data-ov-tool', 'data-kind', 'data-ov-trending', 'data-ov-open'];
    // A heading's own words, without the badges beside them: Exchange's "The engines" with its count became
    // "The engines35" in a search box (2026-11-20).
    const BADGES = '.ovk-count, .ovk-badge, .badge, .count, [aria-hidden="true"]';
    function ownText(e) {
        let s = '';
        for (const n of e.childNodes) {
            if (n.nodeType === 3) s += n.nodeValue;
            // A count beside a title is not part of it (12-11: Network's "Latest recordings <em>4</em>" became the search
            // suggestion "Latest recordings 4"): a child that is only a number is left out, whatever its class.
            else if (n.nodeType === 1 && !(n.matches && n.matches(BADGES)) && !/^\s*[+\-]?[\d.,]+\s*[kKmM%+]?\s*$/.test(n.textContent || '')) s += ` ${ownText(n)}`;
        }
        return s;
    }
    const NOT_CONTENT = 'nav, header, footer, aside, dialog, [role="navigation"], [role="dialog"], [aria-hidden="true"], .ovs, .ovt-chips, .ovt-ghost, [hidden]';
    const CHROME_WORDS = /^(sign in|log in|sign up|menu|more|loading|search|settings|share|close|back)\b/i;
    // A box in a folded block (ov-fold-first.js, docs/fold.md) is attached as the block opens, and a heading there is not
    // one of the page's items yet: nothing in it is measured or added to before, as its insides are not styled (park).
    const asleep = (el) => !!root.OVFold && document.documentElement.hasAttribute('data-ov-folding') && !root.OVFold.isOpen(el);
    function pageItems(input) {
        const purpose = String(input && input.getAttribute('data-ov-trending') || '');
        const sel = PURPOSE[purpose] || PAGE_TITLES;
        const seen = new Set(), out = [];
        let nodes = [];
        try { nodes = Array.prototype.slice.call(document.querySelectorAll(sel), 0, 200); } catch { nodes = []; }
        for (const e of nodes) {
            if (out.length >= 4) break;
            if (e.closest(NOT_CONTENT) || (input && (e === input || e.contains(input))) || asleep(e)) continue;
            if (!e.getClientRects().length) continue;   // not shown
            const t = String(e.getAttribute('data-ov-title') || ownText(e) || '').replace(/\s+/g, ' ').trim().replace(/^@/, '');
            const k = t.toLowerCase();
            if (t.length < 2 || t.length > 48 || CHROME_WORDS.test(t) || seen.has(k)) continue;
            seen.add(k); out.push(t);
        }
        return out;
    }
    /** A site box's mix: two of your recent searches here, two of the page's own items, then the site's trending. */
    function mixed(b) {
        const seen = new Set();
        const take = (arr, from, n) => arr.filter((x) => { const k = String(x.query || '').toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; })
            .slice(0, n).map((x) => ({ ...x, from }));
        const yours = take(recentGet().map((q) => ({ query: q })), 'recent', 2);
        const page = take(pageItems(b.input).map((q) => ({ query: q })), 'page', 2);
        const tr = take(list || [], 'trending', 8);
        return [...yours, ...page, ...tr].slice(0, 8);
    }

    /** A box's list, as [{ query, pre, from }]: its own (its page's), or for a site's search, the mix above. */
    function itemsOf(b) {
        // A site box's mix is read once, then kept until focus, the list's arrival or update(): the page's own items are
        // measured (getClientRects), and a turn must not lay the page out.
        if (!b.own) return b.mix || (b.mix = mixed(b));
        let v = b.own.items;
        try { if (typeof v === 'function') v = v(); } catch { v = null; }
        return (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? { query: x } : x && { query: String(x.query || ''), pre: x.pre }))
            .filter((x) => x && x.query).map((x) => ({ query: x.query.slice(0, 80), pre: x.pre == null ? null : String(x.pre).slice(0, 24) })).slice(0, 24);
    }
    /** What the box's line shows now: what → and Tab put in the box, and what current() names (review of 3455f7e9: the
     *  line showed one heading and → put in another once the mix was read again). */
    function shownItem(b) {
        if (b.item && b.line.textContent) return b.item;
        const items = itemsOf(b);
        return items.length ? items[b.i % items.length] : null;
    }
    /** A site box's mix read again, its place kept on the line it shows, so the next turn follows it. */
    function remix(b) {
        b.stale = false;
        if (b.own) return;
        const at = b.item && b.line.textContent ? b.item.query.toLowerCase() : null;
        b.mix = mixed(b);
        const k = at == null ? -1 : b.mix.findIndex((x) => x.query.toLowerCase() === at);
        if (k >= 0) b.i = k;
    }
    // The page changed (a heading hidden, added, renamed) or was resized: each site box's mix is read again, but never in
    // a turn (review of 3455f7e9: a heading hidden before the first turn was still shown, as the mix kept it). It is read
    // a moment later, when the page is idle and its layout is already done; a turn due meanwhile waits for it (b.due).
    let freshing = false;
    function staleSoon() {
        let any = false;
        boxes.forEach((b) => { if (!b.own && b.mix) { b.stale = true; any = true; } });
        if (!any || freshing) return;
        freshing = true;
        const run = () => {
            freshing = false;
            boxes.forEach((b, input) => {
                if (b.stale) remix(b);
                if (b.due) { b.due = false; if (motion() !== 'off' && !document.hidden) turn(b, input); }
            });
        };
        setTimeout(() => { if (typeof root.requestIdleCallback === 'function') root.requestIdleCallback(run, { timeout: 1000 }); else run(); }, 200);
    }

    /** Where the ghost sits: exactly over the box's text, measured on screen (a scrolled row, a table cell or a box in a
     *  sheet all come out right), its line as tall as the box's text line so the words sit where typing would. */
    const rgbOf = (c) => {
        const m = /rgba?\(([^)]+)\)/.exec(String(c || ''));
        if (!m) return null;
        const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        return p.length >= 3 && p.slice(0, 3).every(Number.isFinite) ? { r: p[0], g: p[1], b: p[2], a: p.length > 3 && Number.isFinite(p[3]) ? p[3] : 1 } : null;
    };
    /** The colour behind a box: its own background, else the nearest one behind it that is mostly opaque; white at worst. */
    function backgroundOf(el) {
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = rgbOf(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; }
        return { r: 255, g: 255, b: 255, a: 1 };
    }
    const luminance = (c) => { const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    /** The ghost's opacity: .62 when that reads at 4.5:1 on the background, else the least that does, else 1. */
    function legibleOpacity(color, bg) {
        const fg = rgbOf(color);
        if (!fg || !bg) return 0.62;
        for (let o = 0.62; o < 1; o += 0.02) {
            const seen = { r: fg.r * o + bg.r * (1 - o), g: fg.g * o + bg.g * (1 - o), b: fg.b * o + bg.b * (1 - o) };
            if (contrast(seen, bg) >= 4.5) return Math.round(o * 100) / 100;
        }
        return 1;
    }
    function place(input, b) {
        const g = b.ghost;
        if (!input.isConnected || !input.offsetParent) { g.hidden = true; return false; }
        const cs = getComputedStyle(input);
        const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
        const pt = parseFloat(cs.paddingTop) || 0, pb = parseFloat(cs.paddingBottom) || 0;
        // The box's own size from its layout box less its border and padding (Chrome 157 counts an input's padding out of
        // clientWidth and into clientLeft, so client* is never read for the box).
        const bl = parseFloat(cs.borderLeftWidth) || 0, br = parseFloat(cs.borderRightWidth) || 0;
        const bt = parseFloat(cs.borderTopWidth) || 0, bb = parseFloat(cs.borderBottomWidth) || 0;
        const w = input.offsetWidth - bl - br - pl - pr, h = input.offsetHeight - bt - bb - pt - pb;
        if (w < 64 || h < 12) return false;   // a folded or tiny box keeps its own placeholder
        // Until ov-trending.css applies, the line would sit outside the box: the box keeps its placeholder (12-23).
        const gs = getComputedStyle(g);
        if (gs.position !== 'absolute') return false;
        // What the line takes from around it, not from the box: the space between its words (the Readable font gives the
        // page some) and its case. Kept for its width (textWidth), as a turn reads no style.
        b.words = /px$/.test(gs.wordSpacing) ? gs.wordSpacing : '0px'; b.caps = gs.textTransform;
        const was = g.hidden;
        g.hidden = false;
        const at = spot(input, g.offsetParent, pl + bl, pt + bt);
        g.style.left = `${at.x}px`;
        g.style.top = `${at.y}px`;
        // What it was placed for: follow() places the line again when the box has moved or changed since.
        b.at = { x: at.x, y: at.y, w: input.offsetWidth, h: input.offsetHeight };
        g.style.width = `${w}px`;
        const one = input.tagName === 'TEXTAREA' ? Math.min(h, parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.4) : h;
        g.style.height = `${one}px`;
        // The line is drawn in the box's own typing font and colour, bolder than a browser's dim placeholder, with its
        // shimmer (the owner, 11-16: "I liked the bolder font … thicker and … had a cool animation"). A box that wants
        // its own words to match styles its placeholder after it (the menu does: search.js `.ovs-input::placeholder`).
        g.style.font = cs.font;
        b.font = cs.font; b.size = parseFloat(cs.fontSize) || 16; b.room = w;
        b.spacing = /px$/.test(cs.letterSpacing) ? cs.letterSpacing : '0px';
        g.style.lineHeight = `${one}px`;
        g.style.letterSpacing = cs.letterSpacing;
        g.style.color = cs.color;
        // UI note #506 (12-11, Trade's company search: 2.4:1): the line is its box's colour at .62, and a box whose words
        // are already muted gets as much more as reaches 4.5:1 on the box's own background (never past its own colour).
        g.style.opacity = String(legibleOpacity(cs.color, backgroundOf(input)));
        // 4.286.0: always from where typing starts (a centred line floated away from the box's icon: "Plan my week").
        g.style.textAlign = cs.direction === 'rtl' ? 'right' : 'left';
        g.hidden = was;
        return true;
    }

    /**
     * Where typing starts in `input`, as `left`/`top` inside `cb` (the line's containing block), from layout offsets:
     * offsetLeft/offsetTop up the offsetParent chain, which no transform changes. 4.286.0: measured boxes are
     * transformed, and the menu opens with a transform animation; a line placed and "corrected" from them mid-animation
     * sat 30 px right of its words once the menu settled (CI's Chrome, the owner's phone: "still inconsistent").
     * A box outside `cb`'s chain (a fixed box, a portal) falls back to the boxes' rectangles.
     * `inL`/`inT`: from the box's border edge to where typing starts (its border and padding, from its computed style:
     * Chrome 157 reports an input's clientLeft as its padding, so clientLeft is never used for the box itself).
     */
    function spot(input, cb, inL, inT) {
        let x = inL, y = inT, n = input;
        while (n && n !== cb) {
            x += n.offsetLeft; y += n.offsetTop;
            const p = n.offsetParent;
            // An offsetParent on the way (not the line's own block, whose scroll moves the line with the box) adds its
            // border and shifts by its scroll.
            if (p && p !== cb) { x += p.clientLeft - p.scrollLeft; y += p.clientTop - p.scrollTop; }
            n = p;
        }
        if (n === cb && cb) {
            // offsetLeft skips the scroll of ancestors between the box and its offsetParent: count those too.
            for (let a = input.parentElement; a && a !== cb; a = a.parentElement) {
                if (a.scrollLeft || a.scrollTop) { x -= a.scrollLeft; y -= a.scrollTop; }
            }
            return { x, y };
        }
        const r = input.getBoundingClientRect();
        let ox = -root.scrollX, oy = -root.scrollY;
        if (cb && !(cb === document.body && getComputedStyle(cb).position === 'static')) {
            const c = cb.getBoundingClientRect(); ox = c.left + cb.clientLeft - cb.scrollLeft; oy = c.top + cb.clientTop - cb.scrollTop;
        }
        return { x: r.left - ox + inL, y: r.top - oy + inT };
    }

    function show(input) {
        const b = boxes.get(input);
        if (!b || b.wake) return;   // still waiting its turn: the server's placeholder stands
        const items = itemsOf(b);
        if (input.value || !items.length || !place(input, b)) {
            b.ghost.hidden = true;
            input.removeAttribute('data-ovt-on');
            // Only the placeholder this file emptied comes back; one the page set since is the page's, and is kept.
            const now = input.getAttribute('placeholder');
            if (now) b.placeholder = now;
            else if (b.placeholder != null) input.setAttribute('placeholder', b.placeholder);
            return;
        }
        // A placeholder the page set since the line last showed is its newest words: keep them as the box's name.
        const now = input.getAttribute('placeholder');
        if (now && now !== b.placeholder) { b.placeholder = now; if (b.labelled) input.setAttribute('aria-label', now); }
        if (input.getAttribute('placeholder')) input.setAttribute('placeholder', '');
        b.ghost.hidden = false;
        followSoon();
        if (!input.hasAttribute('data-ovt-on')) input.setAttribute('data-ovt-on', '');   // ov-composer's own examples stand down while the line owns the box
        if (!b.line.textContent) fill(b.line, items[b.i % items.length], b);
    }

    function fill(line, item, b) {
        line.textContent = '';
        line.classList.remove('is-long');
        const run = document.createElement('span');
        run.className = 'ovt-run';
        const pre = document.createElement('span');
        pre.className = 'ovt-pre';
        pre.textContent = item.pre != null ? item.pre : b.prefix;
        const t = document.createElement('span');
        t.className = 'ovt-term';
        t.textContent = item.query;
        t.setAttribute('data-t', item.query);   // 4.345.0: the shine is an accent copy of the words that fades (::after)
        run.append(pre, t);
        line.append(run);
        b.item = item;
        requestAnimationFrame(() => fitLine(line, b));
    }
    // 12-30: a line's width is its text's, read from a canvas in the box's font (what place() kept), so a turn never makes
    // the browser lay the page out; without a canvas the line itself is measured, as before. { glyphs, extra }: the letters
    // grow with the type's size, the space added between letters and words does not. That space is counted here, never
    // left to the canvas alone: Safari's canvas has no letterSpacing and none has the page's word spacing.
    let pen;
    function textWidth(text, b) {
        if (pen === undefined) { try { pen = document.createElement('canvas').getContext('2d') || null; } catch { pen = null; } }
        if (!pen || !b.font || !b.room || (b.caps && b.caps !== 'none')) return null;
        pen.font = '10px sans-serif';
        pen.font = b.font;
        if (pen.font === '10px sans-serif') return null;   // a font the canvas does not take: measured on the page
        const letter = parseFloat(b.spacing) || 0, word = parseFloat(b.words) || 0;
        const spaced = 'letterSpacing' in pen && 'wordSpacing' in pen;
        if (spaced) { pen.letterSpacing = '0px'; pen.wordSpacing = '0px'; }
        const glyphs = pen.measureText(text).width;
        if (!letter && !word) return { glyphs, extra: 0 };
        if (spaced) {
            pen.letterSpacing = `${letter}px`; pen.wordSpacing = `${word}px`;
            const extra = pen.measureText(text).width - glyphs;
            pen.letterSpacing = '0px'; pen.wordSpacing = '0px';
            return { glyphs, extra };
        }
        return { glyphs, extra: letter * Array.from(text).length + word * (text.match(/[ \u00a0]/g) || []).length };
    }
    /** A line wider than its box slides (4.317.0): to its end and back, at a reading pace, and the box keeps it until one
     *  pass is over (b.hold), so the next line never cuts it short. */
    function fitLine(line, b) {
        if (!line.isConnected || b.line !== line) return;
        const run = line.firstElementChild;
        if (!run) return;
        const drawn = textWidth(run.textContent, b);
        const room = drawn == null ? line.clientWidth : b.room;
        const extra = drawn == null ? 0 : drawn.extra;
        const glyphs = drawn == null ? run.getBoundingClientRect().width : drawn.glyphs;
        let over = Math.ceil(glyphs + extra - room);
        // 4.410.0: smaller type first. A line that fits at down to 14 px is shown whole and still; only a longer one slides
        // (the owner's phone, 12-12, Tips: the slide's end "…ecklist" read as cut off). Letters grow with their size and
        // the spacing between them does not, so the size that fits is worked out from the letters at the box's own size.
        const cur = (drawn == null ? parseFloat(getComputedStyle(run).fontSize) : b.size) || 16;
        if (over > 4 && glyphs > 0) {
            const size = Math.max(14, Math.floor((cur * Math.max(0, room - 2 - extra) / glyphs) * 10) / 10);
            if (size < cur) { run.style.fontSize = `${size}px`; over = Math.ceil((glyphs * size) / cur + extra - room); }
        }
        if (over <= 4 || motion() === 'off') { line.classList.remove('is-long'); b.hold = 0; return; }
        const pass = Math.min(14, Math.max(3.2, (over / 42) / 0.56)) * (motion() === 'calm' ? 1.4 : 1);
        line.classList.add('is-long');
        // 4.345.0: the slide is a Web Animation with the distance in pixels. As CSS keyframes it read its distance from a variable, which the
        // compositor cannot take: a long line repainted the whole page every frame for as long as it showed.
        const x = `translateX(${-(over + 6)}px)`, e = 'cubic-bezier(.45,0,.55,1)';
        if (run.animate) {
            if (run._ovtSlide) run._ovtSlide.cancel();
            run._ovtSlide = run.animate([{ offset: 0, transform: 'translateX(0)', easing: e }, { offset: 0.22, transform: 'translateX(0)', easing: e }, { offset: 0.78, transform: x, easing: e }, { offset: 1, transform: x }],
                { duration: Math.round(pass * 1000), delay: 350, iterations: Infinity, direction: 'alternate', fill: 'both' });
        }
        b.hold = Date.now() + Math.round((pass + 0.35) * 1000);
    }

    /** The box's context changed (its page says so, or its placeholder did): its list is read again from the start. */
    function update(input) {
        const b = boxes.get(input);
        if (!b) return;
        b.i = 0;
        b.mix = null; b.stale = false;
        b.line.textContent = '';
        // Measured with the next frame: whoever calls this is in the middle of drawing (the menu opening), and measuring
        // there made the browser lay the page out twice.
        if (b.wait) return;
        b.wait = (root.requestAnimationFrame || ((fn) => setTimeout(fn, 16)))(() => { b.wait = 0; if (boxes.get(input) === b) show(input); });
    }

    function tick() {
        if (motion() === 'off' || document.hidden) return;
        boxes.forEach((b, input) => turn(b, input));
    }
    function turn(b, input) {
        // A focused box holds the line it showed (the owner, 11-16: "if you open the box it should stay on whatever one
        // it was on … put it into the list so you can click it"): its page lists it (current()).
        if (!input.isConnected) { detach(input); return; }
        if (b.seen === false || b.wake) return;   // off screen, or not drawn yet: holding still
        if (Date.now() - scrolled < 1500) return;   // someone is scrolling: the line waits for them
        if (b.ghost.hidden || input.value || document.activeElement === input) return;
        if (b.hold && Date.now() < b.hold) return;   // a long line finishes its pass first (4.317.0)
        if (b.stale) { b.due = true; return; }   // the page changed: this turn comes once its mix is read again (staleSoon)
        const items = itemsOf(b);
        if (items.length < 2) return;
        // The box was measured when it was drawn, resized or moved (show()); a turn only reads it again after the page's
        // theme changed (b.at cleared), so the line keeps its box's colour.
        if (!b.at) place(input, b);
        b.i = (b.i + 1) % items.length;
        const old = b.line;
        const next = old.cloneNode(false);
        fill(next, items[b.i], b);
        next.classList.add('is-in');
        b.ghost.append(next);
        // One frame later both move together, the old line up and out as the new one comes up and in: the box is never
        // without words (the owner, 12-23: open.shoes' and openvibe.deals' boxes stood empty between two lines). The
        // old line goes only once both have moved: a page whose frames never came kept it, not an invisible new one.
        requestAnimationFrame(() => requestAnimationFrame(() => {
            old.classList.add('is-out'); next.classList.remove('is-in');
            setTimeout(() => old.remove(), 700);
        }));
        b.line = next;
    }
    function rotate() {
        clearInterval(timer);
        if (motion() === 'off') return;
        timer = setInterval(tick, motion() === 'calm' ? 5200 : 3200);
    }

    // ── Deep dive this: a typed question, researched in full on OpenVibe Exchange ──
    const diveAllowed = (input) => input.getAttribute('data-ov-deep-dive') !== 'off' && root.OV_DEEP_DIVE !== false
        && !((boxes.get(input) || {}).own && !boxes.get(input).own.dive)
        && !(host === 'openvibe.exchange' && /^\/(search|deep-dive)(\/|$)/.test(location.pathname));
    const diveHref = (q) => `${DIVE}?q=${encodeURIComponent(String(q).trim().slice(0, 500))}`;
    function openDive(input) {
        const q = String(input.value || '').trim();
        if (q.length < 3 || document.activeElement !== input || !chipsAllowed(input) || !diveAllowed(input)) { if (panel && panel.kind === 'dive') closeChips(); return; }
        if (panel && panel.input === input && panel.kind === 'dive') {
            panel.link.href = diveHref(q);
            panel.text.textContent = `Deep dive \u201c${q.slice(0, 80)}\u201d`;
            placeChips();
            return;
        }
        closeChips();
        css();
        const el = document.createElement('div');
        el.className = 'ovt-chips';
        el.setAttribute('role', 'group');
        el.setAttribute('aria-label', 'Deep dive this');
        const a = document.createElement('a');
        a.className = 'ovt-chip ovt-dive';
        a.href = diveHref(q);
        const icon = document.createElement('b');
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '\u2726';
        const text = document.createElement('span');
        text.textContent = `Deep dive \u201c${q.slice(0, 80)}\u201d`;
        const sub = document.createElement('small');
        sub.textContent = 'Every source read and cited, on OpenVibe Exchange';
        a.append(icon, text, sub);
        a.addEventListener('pointerdown', (e) => e.preventDefault()); // the box keeps its focus until the link is taken
        a.addEventListener('keydown', (e) => chipKey(e, input));
        el.append(a);
        el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget) && e.relatedTarget !== input) closeChips(); });
        document.body.append(el);
        panel = { el, input, kind: 'dive', link: a, text };
        placeChips();
    }

    // ── The chips: the list under a focused, empty box ──
    const chipsAllowed = (input) => !((boxes.get(input) || {}).own && !boxes.get(input).own.chips) && !input.hasAttribute('list') && !input.getAttribute('aria-autocomplete')
        && input.getAttribute('role') !== 'combobox' && input.getAttribute('data-ov-trending-chips') !== 'off';
    function openChips(input) {
        const b = boxes.get(input);
        const items = b ? itemsOf(b) : [];
        if (!items.length || input.value || document.activeElement !== input || !chipsAllowed(input) || !interacted) { closeChips(); return; }
        if (panel && panel.input === input && panel.kind !== 'dive' && !panel.stale) { placeChips(); return; }
        closeChips();
        css();
        const el = document.createElement('div');
        el.className = 'ovt-chips';
        el.setAttribute('role', 'group');
        const tryOnly = !!(b && b.own) || items.every((x) => x.suggested);
        el.setAttribute('aria-label', b && b.own ? (b.own.head || 'Try') : tryOnly ? 'Searches to try' : 'Trending searches');
        const head = document.createElement('span');
        head.className = 'ovt-chips-head';
        head.setAttribute('aria-hidden', 'true');
        head.textContent = b && b.own ? (b.own.head || 'Try') : tryOnly ? 'Try' : 'Trending';
        // 4.287.0: a site's box shows where each came from: Yours (your searches here), On this page, Trending.
        const FROM = { recent: 'Yours', page: 'On this page', trending: tryOnly ? 'Try' : 'Trending' };
        const sources = new Set(items.slice(0, 6).map((x) => x.from).filter(Boolean));
        const labelled = !(b && b.own) && (sources.size > 1 || (sources.size === 1 && !sources.has('trending')));
        if (labelled) el.setAttribute('aria-label', 'Suggestions');
        else el.append(head);
        let last = null;
        items.slice(0, 6).forEach((x, n) => {
            if (labelled && x.from !== last) {
                last = x.from;
                const h = document.createElement('span');
                h.className = 'ovt-chips-head';
                h.setAttribute('aria-hidden', 'true');
                h.textContent = FROM[x.from] || 'Try';
                el.append(h);
            }
            const c = document.createElement('button');
            c.type = 'button';
            c.className = 'ovt-chip';
            c.textContent = x.query;
            c.style.setProperty('--ovt-n', String(n));
            c.addEventListener('pointerdown', (e) => e.preventDefault()); // the box keeps its focus
            c.addEventListener('click', () => take(input, x.query));
            c.addEventListener('keydown', (e) => chipKey(e, input));
            el.append(c);
        });
        el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget) && e.relatedTarget !== input) closeChips(); });
        document.body.append(el);
        panel = { el, input, kind: 'chips' };
        placeChips();
    }
    function placeChips() {
        if (!panel) return;
        const r = panel.input.getBoundingClientRect();
        if (!r.width || r.bottom < 0 || r.top > innerHeight) { closeChips(); return; }
        const w = Math.min(Math.max(r.width, 240), innerWidth - 16);
        panel.el.style.width = `${w}px`;
        panel.el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
        panel.el.style.top = `${r.bottom + 6}px`;
    }
    function closeChips() {
        if (!panel) return;
        // Let go of it first: a focused chip taken off the page fires its panel's focusout, which closes it again, and a
        // second remove throws (review of 3912a34f: Enter on a chip threw and the box never got it).
        const was = panel;
        panel = null;
        was.el.remove();
    }
    /** A chip taken: the box gets it and searches (its form's submit, or Enter for a box without one). */
    function take(input, q) {
        input.focus();   // a chip taken by its keys gives the focus back first, so the box does not take it for a fresh visit
        closeChips();
        input.value = q;
        taking = true;
        try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { taking = false; }
        input.focus();
        if (input.form) {
            if (typeof input.form.requestSubmit === 'function') input.form.requestSubmit();
            else input.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        } else {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
        }
    }
    function chipKey(e, input) {
        const chips = panel ? [...panel.el.querySelectorAll('.ovt-chip')] : [];
        const at = chips.indexOf(e.target);
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); (chips[at + 1] || chips[0]).focus(); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); if (at <= 0) input.focus(); else chips[at - 1].focus(); }
        else if (e.key === 'Escape') { e.preventDefault(); input.focus(); closeChips(); } // focus first: a removed chip would drop it
    }

    const ownOf = (o) => (o && (o.items != null) ? { items: o.items, prefix: o.prefix, chips: !!o.chips, dive: !!o.dive, count: !!o.count, head: o.head ? String(o.head) : '' } : null);
    // The page's own list in markup (data-ov-trending-items, JSON strings, on the box or around it): chips on focus.
    function markupList(input) {
        const at = input.closest('[data-ov-trending-items]');
        if (!at) return tryList(input) || typedList(input);
        try {
            const v = JSON.parse(at.getAttribute('data-ov-trending-items'));
            const items = Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 80)).slice(0, 24) : [];
            return items.length ? { items, chips: true } : null;
        } catch { return null; }
    }
    // 4.451.0 (UI note #1254: open.shoes' "Search shoes" box rotated "Nike NSW Air Max Loose Tee", a trending search,
    // while the page gave it its own hints): a box's own typed hints (data-ov-typed="a|b|c", showcase.js's hero search,
    // typed by motion.js) are its list, with chips on focus as for data-ov-trending-items.
    function typedList(input) {
        const raw = input.getAttribute('data-ov-typed');
        if (!raw) return null;
        const items = [...new Set(String(raw).split('|').map((x) => x.trim().slice(0, 80)).filter(Boolean))].slice(0, 24);
        return items.length ? { items, chips: true } : null;
    }
    // 4.448.0 (UI note #1440: dig.openvibe.tools' Domain box rotated "Nike Dri-FIT Indy Bra", the network's trending
    // searches, while its Try chips under it were real domains): a box the kit gives Try examples (data-ovk-try, aimed at
    // it by data-ovk-for or in its own form) rotates those. They are on the page already, so no chips on focus.
    function tryList(input) {
        const aimed = input.id ? [...document.querySelectorAll('[data-ovk-try][data-ovk-for]')].filter((a) => a.getAttribute('data-ovk-for') === `#${input.id}`) : [];
        const scope = input.form || input.closest('form, .ovk-tool-card');
        const near = scope ? [...scope.querySelectorAll('[data-ovk-try]:not([data-ovk-for])')] : [];
        const found = aimed.concat(near);
        const items = [...new Set(found.map((a) => String(a.getAttribute('data-ovk-try') || '').trim()).filter(Boolean))].map((x) => x.slice(0, 80)).slice(0, 24);
        return items.length ? { items, chips: false } : null;
    }
    // A box in a folded block waits for it to open. What was asked while it waited is done then, in order, as it would
    // have been with nothing folded: a later call without a list (this file's scan) never drops the list its page gave,
    // a detach while it waited is the last word, and a box taken off the page is not attached (review of #1413).
    const parked = new Map();
    function park(input, opts) {
        let calls = parked.get(input);
        if (!calls) {
            parked.set(input, calls = []);
            root.OVFold.later(input, input, () => {
                if (parked.get(input) !== calls) return;
                parked.delete(input);
                if (input.isConnected) for (const o of calls) attach(input, o);
            })();
        }
        if (opts || !calls.length || calls[calls.length - 1]) calls.push(opts);
        if (calls.length > 16) calls.splice(1, 1);
    }
    function attach(input, opts) {
        if (!input || input.getAttribute('data-ov-trending') === 'off' || input.type === 'password') return;
        if (asleep(input)) { park(input, opts); return; }
        const own = ownOf(opts || markupList(input));
        if (boxes.has(input)) {
            if (own) { const b = boxes.get(input); b.own = own; if (own.prefix != null) b.prefix = String(own.prefix); if (b.wake && opts) b.wake(); else update(input); }
            return;
        }
        if (!own && input.getAttribute('data-ov-trending') === 'own') return;   // its page attaches it with its own list
        css();
        const ghost = document.createElement('span');
        ghost.className = 'ovt-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.hidden = true;
        const line = document.createElement('span');
        line.className = 'ovt-line';
        ghost.append(line);
        input.insertAdjacentElement('afterend', ghost);
        const placeholder = input.getAttribute('placeholder');
        // A box named only by its placeholder keeps that name while the line shows.
        const named = input.getAttribute('aria-label') || input.getAttribute('aria-labelledby') || (input.id && document.querySelector(`label[for="${CSS.escape(input.id)}"]`)) || input.closest('label');
        if (!named && placeholder) input.setAttribute('aria-label', placeholder);
        // No "Try" (the owner, 11-16: "remove the text try … just use the extra space to have whatever the recommendation is").
        const b = { input, ghost, line, placeholder, prefix: own && own.prefix != null ? String(own.prefix) : '', ro: null, mo: null, own, i: 0, labelled: !named && !!placeholder, sent: new Map() };
        if (typeof ResizeObserver === 'function') { b.ro = new ResizeObserver(() => show(input)); b.ro.observe(input); }
        // Its page changes the placeholder later (the menu does, tab by tab): take the new one up and read the list again,
        // so the page's words and the line are never drawn over each other.
        if (typeof MutationObserver === 'function') {
            b.mo = new MutationObserver(() => {
                const now = input.getAttribute('placeholder');
                if (!now) return;
                // 4.286.0 (the owner, 11-16, a third time: "still duplicated like labels at times in the search bar"): the
                // same words put back while the line shows (a composer fitting its placeholder to the box, a page redrawing
                // its tab) are taken out again, so the box's words and the line are never drawn over each other.
                if (now === b.placeholder) { if (!b.ghost.hidden) input.setAttribute('placeholder', ''); return; }
                b.placeholder = now;
                if (b.labelled) input.setAttribute('aria-label', now);
                update(input);
            });
            b.mo.observe(input, { attributes: true, attributeFilter: ['placeholder'] });
        }
        boxes.set(input, b);
        watchGhost(b);
        // Your searches here are remembered on this device (4.287.0): the empty box suggests them first next time.
        if (!own) {
            input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && input.value.trim()) recentAdd(input.value); });
            if (input.form) input.form.addEventListener('submit', () => recentAdd(input.value));
        }
        input.addEventListener('input', () => { show(input); if (input.value) { if (panel && panel.kind === 'chips') closeChips(); if (!taking) openDive(input); } else openChips(input); });
        // 4.386.0 (UI note #202, Codex 12-09 on Reviews: "Tab … focuses the search input; another Tab stays on the exact
        // same input"): someone who Tabs into the box is moving through the page, so Tab goes on; the suggestion is theirs
        // with → (its hint says so). Clicked into, the box is where they mean to search, and Tab takes it as before.
        // A press on a box the page focused by itself: no focus event follows, so the chips open from here.
        input.addEventListener('pointerdown', () => { b.byPointer = true; if (b.wake || b.pending) { if (b.wake) b.wake(); return; } if (document.activeElement === input && !input.value) setTimeout(() => openChips(input), 0); });
        input.addEventListener('focus', () => {
            b.viaKeys = !b.byPointer; b.byPointer = false;
            // Drawn, chips and all, once its list is here; a question typed already needs no list: its deep dive opens now,
            // as it always did, and the list's arrival never opens it again (review of 3455f7e9: Escape closed it, and it
            // came back by itself when the list arrived).
            if (b.wake || b.pending) { if (b.wake) b.wake(); hint(input, true); if (input.value) openDive(input); return; }
            remix(b);   // focus reads the page's items and your searches again, the line it shows kept
            show(input); hint(input, true); if (input.value) openDive(input); else openChips(input);
        });
        input.addEventListener('blur', () => {
            hint(input, false);
            setTimeout(() => { if (panel && panel.input === input && !panel.el.contains(document.activeElement) && document.activeElement !== input) closeChips(); }, 0);
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown' && panel && panel.input === input) {
                const first = panel.el.querySelector('.ovt-chip');
                if (first) { e.preventDefault(); first.focus(); }
            } else if (e.key === 'Escape' && panel && panel.input === input) {
                closeChips();
            } else if (((e.key === 'Tab' && !e.shiftKey && !b.viaKeys) || (e.key === 'ArrowRight' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey)) && !input.value && !b.ghost.hidden && itemsOf(b).length) {
                e.preventDefault();
                input.value = shownItem(b).query;   // what the line shows, whatever the page did since
                input.dispatchEvent(new Event('input', { bubbles: true }));
            } else if (e.key === 'Enter' && !input.form && input.value.trim() && (!b.own || b.own.count)) {
                count(input);
            }
        });
        if (input.form) input.form.addEventListener('submit', () => { if (!b.own || b.own.count) count(input); }, true);
        // A box this file found waits its turn (the header): touched, focused, or the page loaded and idle. A box its page
        // attaches with a list, or one already focused, is drawn at once.
        b.wake = () => {
            b.wake = null; b.pending = true;
            (b.own ? Promise.resolve() : load()).then(() => {
                b.pending = false; b.mix = null;
                show(input); rotate();
                // Chips opened while the list was on its way (the box typed in and cleared) were drawn without it: they are
                // drawn again with it (review of fa23f0f3: "Yours" stood alone, without Trending, until the box was refocused).
                // A chip someone moved onto with the keys stays where it is, still theirs to take, and the chips are drawn
                // again when they come back to the box (review of 3912a34f: the focused chip was taken away with its panel).
                if (panel && panel.input === input && panel.kind === 'chips') {
                    if (panel.el.contains(document.activeElement)) panel.stale = true;
                    else closeChips();
                }
                if (document.activeElement === input && !input.value) openChips(input);
            });
        };
        if (opts || idled || document.activeElement === input) b.wake(); else whenIdle();
    }
    function hint(input, on) {
        const b = boxes.get(input);
        if (!b) return;
        const old = b.ghost.querySelector('.ovt-tab');
        if (old) old.remove();
        if (on && !(root.matchMedia && root.matchMedia('(pointer: coarse)').matches)) {
            const k = document.createElement('span');
            k.className = 'ovt-tab';
            if (b.viaKeys) {
                // The right-arrow key, drawn (never a text arrow).
                const NS = 'http://www.w3.org/2000/svg';
                const svg = document.createElementNS(NS, 'svg');
                svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '1.1em'); svg.setAttribute('height', '1.1em');
                svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2.4');
                svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
                svg.style.verticalAlign = '-0.2em';
                const path = document.createElementNS(NS, 'path');
                path.setAttribute('d', 'M5 12h13M13 6.5l5.5 5.5-5.5 5.5');
                svg.append(path);
                k.append(svg);
                k.setAttribute('aria-label', 'Right arrow');
            } else {
                k.textContent = 'Tab';
            }
            b.ghost.append(k);
        }
    }
    function detach(input) {
        parked.delete(input);
        const b = boxes.get(input);
        if (!b) return;
        if (b.ro) b.ro.disconnect();
        if (b.mo) b.mo.disconnect();
        if (ghostIO) try { ghostIO.unobserve(b.ghost); } catch (e) {}
        b.ghost.remove();
        if (panel && panel.input === input) closeChips();
        if (b.placeholder != null) input.setAttribute('placeholder', b.placeholder);
        input.removeAttribute('data-ovt-on');
        boxes.delete(input);
    }

    /** The beacon: one search, never with DNT or GPC, once per query per ten seconds. */
    function count(input) {
        const q = String(input.value || '').trim().slice(0, 200);
        if (!q || navigator.doNotTrack === '1' || navigator.globalPrivacyControl === true || typeof navigator.sendBeacon !== 'function') return;
        const b = boxes.get(input);
        const k = q.toLowerCase();
        if (b && b.sent.get(k) > Date.now() - 10_000) return;
        if (b) b.sent.set(k, Date.now());
        try { ovNetworkBeacon(`${API}/searched`, new Blob([JSON.stringify({ q, site: host })], { type: 'text/plain' })); } catch { /* */ }
    }

    function scan() { document.querySelectorAll(CANDIDATES).forEach((i) => { if (!boxes.has(i) && siteSearch(i)) attach(i); }); }
    let placing = 0;
    const replace = () => { if (placing) return; placing = requestAnimationFrame(() => { placing = 0; boxes.forEach((b, i) => { if (!b.ghost.hidden) show(i); }); }); };
    /**
     * A box that moves without resizing or animating (a picture loading beside it, a neighbour appearing, fonts arriving)
     * takes its line along (4.286.0: on CI's Chrome and the owner's phone the menu's line sat 30 px right of its words, the
     * width of what moved after it was placed). A few times a second, while a line shows, each box is measured; one that
     * moved has its line placed again. Nothing runs while no line shows (a hidden tab's timers are slowed anyway).
     */
    var following = 0, followUntil = 0;   // var: show() may run before this line does
    function follow(once) {
        // The poll is a backstop, not a heartbeat: it runs only for a short window after something that can move
        // a box (show, scroll, resize, an animation or transition ending), then stops, so an idle page pays no
        // forced style read 4 times a second per box. Every trigger calls followSoon() again.
        if (document.hidden || (once !== true && Date.now() > followUntil)) { clearInterval(following); following = 0; return; }
        let any = false;
        boxes.forEach((b, input) => {
            if (b.ghost.hidden || !input.isConnected) return;
            any = true;
            // Where the line belongs now, from layout (no transform, so a menu still opening counts as settled).
            const cs = getComputedStyle(input);
            const at = spot(input, b.ghost.offsetParent, (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.borderLeftWidth) || 0), (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.borderTopWidth) || 0));
            const a = b.at;
            if (!a || Math.abs(a.x - at.x) > 0.5 || Math.abs(a.y - at.y) > 0.5 || a.w !== input.offsetWidth || a.h !== input.offsetHeight) show(input);
        });
        if (!any) { clearInterval(following); following = 0; }
    }
    // 12-30: where the browser reports layout shifts (Chrome), a box that moves is one of them (heard in start()): each
    // trigger takes one look, in the next frame, and nothing polls. The poll's looks came from a timer between two frames,
    // and each made the browser style the page once more, a home's falling leaves and every running animation with it
    // (about 30 style passes in a phone's first 8 s while its pictures loaded). Elsewhere, the short poll as before.
    var SHIFTS = typeof PerformanceObserver === 'function' && (PerformanceObserver.supportedEntryTypes || []).includes('layout-shift') && typeof requestAnimationFrame === 'function';
    var looking = 0;
    function followSoon() {
        let shown = false;
        boxes.forEach((b) => { if (!b.ghost.hidden) shown = true; });
        if (!shown) return;   // no line on the page: nothing to take along
        if (SHIFTS) { if (!looking) looking = requestAnimationFrame(() => { looking = 0; follow(true); }); return; }
        followUntil = Date.now() + 2500; if (!following) following = setInterval(follow, 250);
    }

    // The hints turn only while their box can be seen (heroes-hold-still): one shared observer marks each ghost
    // seen or not, and the tick skips a box it has marked unseen. A box never observed (no IntersectionObserver)
    // behaves as seen, exactly as before.
    let ghostIO = null;
    function watchGhost(b) {
        if (b.watched || typeof IntersectionObserver !== 'function') return;
        b.watched = true; b.seen = true; b.ghost.__ovtBox = b;
        if (!ghostIO) ghostIO = new IntersectionObserver((es) => { for (const e of es) if (e.target.__ovtBox) e.target.__ovtBox.seen = e.isIntersecting; }, { threshold: 0 });
        try { ghostIO.observe(b.ghost); } catch (e) {}
    }

    function start() {
        scan();
        let soon = 0;
        new MutationObserver(() => { if (soon) return; soon = setTimeout(() => { soon = 0; scan(); boxes.forEach((_b, i) => { if (!i.isConnected) detach(i); }); }, 400); })
            .observe(document.body, { childList: true, subtree: true });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) boxes.forEach((_b, i) => show(i)); });
        root.addEventListener('resize', () => { boxes.forEach((_b, i) => show(i)); placeChips(); staleSoon(); }, { passive: true });
        root.addEventListener('storage', (e) => { if (e.key === RECENT_KEY) staleSoon(); });   // a search made here in another tab
        // What the page shows changed: its own items may have (staleSoon). This file's own lines and chips are not the page.
        const ours = (n) => !!n && (n.nodeType === 1 ? !!n.closest('.ovt-ghost, .ovt-chips') : !!(n.parentElement && n.parentElement.closest('.ovt-ghost, .ovt-chips')));
        // Every attribute that picks or rules out an item is heard (review of a7d4a20e: a profile link that lost its href
        // before the first turn was still shown and taken): what shows it (hidden, class, style, aria-hidden, open), what
        // names it (data-ov-title), what selects it (PURPOSE, PAGE_TITLES, NOT_CONTENT: href, role, data-ov-person,
        // data-ov-stream, data-ov-tool, data-kind), what the box is for (data-ov-trending) and a folded block opening
        // (data-ov-open, asleep()).
        new MutationObserver((rs) => {
            for (const r of rs) {
                if (ours(r.target) || (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(ours))) continue;
                staleSoon(); return;
            }
        }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: PAGE_ATTRS });
        // Only a scroll that can move a box (the page, or a scroller that holds one or the open chips' box) places the lines
        // again (4.444.0): a sideways strip that drifts by itself (kit-web data-ovk-scroll="drift") scrolls 60 times a
        // second, and each scroll measured and placed every line on the page (openvibe.tools' home, idle: 2.2 s of script
        // and 4,000 style recalcs a half-minute).
        const moves = (t) => !t || t.nodeType !== 1 || t === document.documentElement || t === document.body
            || (panel && t.contains(panel.input)) || Array.from(boxes.keys()).some((i) => t.contains(i));
        root.addEventListener('scroll', (e) => { if (!moves(e.target)) return; scrolled = Date.now(); placeChips(); replace(); }, { passive: true, capture: true });
        // 4.286.0: a line is measured where its box is; a box that moves without resizing (a menu sliding in, a panel
        // settling, an icon arriving at the box's start) leaves its line behind, floated off its words (the owner, 11-16,
        // the menu's Vibe beside its Alerts: "still inconsistent"). Every animation or transition that ends re-measures
        // the lines that show, once a frame.
        // 12-30: not this file's own: each turn's lines and shine ended there, and each end measured every box again.
        const others = (e) => { const t = e.target; if (!(t && t.closest && t.closest('.ovt-ghost, .ovt-chips'))) replace(); };
        document.addEventListener('animationend', others, { passive: true, capture: true });
        document.addEventListener('transitionend', others, { passive: true, capture: true });
        // The watch above ends a moment after the last trigger, so whatever moves a box later must start it again
        // (review of e2a470e8: with motion Off nothing else re-places a line, and a picture that loaded beside a box
        // after the watch left its line at the old place). A picture or frame arriving or failing (its words take room;
        // neither event bubbles: heard on the way down), a font arriving, and, where the browser reports it, any layout
        // shift on the page each start the watch again; with no line showing it stops at its first look.
        document.addEventListener('load', followSoon, { passive: true, capture: true });
        document.addEventListener('error', followSoon, { passive: true, capture: true });
        if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', followSoon);
        try { if (typeof PerformanceObserver === 'function' && (PerformanceObserver.supportedEntryTypes || []).includes('layout-shift')) new PerformanceObserver(followSoon).observe({ type: 'layout-shift' }); } catch { /* */ }
        new MutationObserver(rotate).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ov-motion'] });
        // A theme changed on the page (light, dark, another): each line takes its box's colour again at its next turn.
        // The page's folding ending (ov-fold-first.js drops data-ov-folding) wakes every folded heading at once: the mixes are
        // read again (asleep()).
        // What a box looks like is set on <html> by more than its theme: each of the Display settings the theme loader paints
        // there (its PAINT_ATTRS: the Readable font, More contrast, the text size, OLED black, colour-blind safe colours),
        // a body's class or style, and the device's own light or dark (a page's prefers-color-scheme). Main placed every
        // turn and so took each of them; a turn here places only after one of them (review of fa23f0f3: a reader who chose
        // the Readable font, or More contrast, kept the old font and colour in the line).
        const restyle = () => boxes.forEach((b) => { b.at = null; });
        new MutationObserver((rs) => {
            if (rs.some((r) => r.attributeName !== 'data-ov-folding')) restyle();
            if (rs.some((r) => r.attributeName === 'data-ov-folding')) staleSoon();
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-mode', 'class', 'style', 'data-ov-season', 'data-ov-text', 'data-ov-contrast', 'data-ov-font', 'data-ov-colors', 'data-ov-oled', 'data-ov-folding'] });
        new MutationObserver(restyle).observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
        try {
            const dark = root.matchMedia && root.matchMedia('(prefers-color-scheme: dark)');
            if (dark && dark.addEventListener) dark.addEventListener('change', restyle);
            else if (dark && dark.addListener) dark.addListener(restyle);
        } catch { /* no media queries */ }
    }

    /** What people search on OpenVibe, for a page's own list (the menu over the feed); its boxes update when it arrives. */
    function trending() {
        if (!list && !loading) load().then(() => boxes.forEach((b, i) => { if (b.own) update(i); }));
        return list || [];
    }
    /** The suggestion a box shows now ({ query, pre }), or null: a page lists it with its own choices. */
    function current(input) {
        const b = boxes.get(input);
        if (!b || b.ghost.hidden || input.value) return null;
        return shownItem(b);
    }
    root.OVTrending = { attach, detach, update, trending, current, pageItems, refresh: () => { list = null; loading = null; load().then(() => boxes.forEach((b, i) => { remix(b); show(i); })); }, count, siteSearch };
    try { document.dispatchEvent(new CustomEvent('ov-trending-ready')); } catch { /* */ }
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);
