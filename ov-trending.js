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
 * alone (no "Try"): the line slides up and out, the next slides up and in, every few seconds, and holds while the box
 * is focused (current(input) gives it to the page's own list) (Calm: slower and shorter; Off and reduced motion: the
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
 */
(function (root) {
    'use strict';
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

    const motion = () => {
        const m = document.documentElement.getAttribute('data-ov-motion');
        if (m === 'off') return 'off';
        return m === 'calm' || m === 'reduced' ? 'calm' : 'full';
    };
    const css = () => {
        if (document.getElementById('ov-trending-css')) return;
        const st = document.createElement('style');
        st.id = 'ov-trending-css';
        st.textContent = '.ovt-ghost{position:absolute;z-index:1;pointer-events:none;overflow:hidden;display:flex;align-items:center;white-space:nowrap;box-sizing:border-box;contain:layout paint}'
            + '.ovt-ghost[hidden]{display:none}'
            + '.ovt-line{position:absolute;left:0;right:0;top:0;height:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:transform var(--ovt-dur,.55s) cubic-bezier(.2,.8,.2,1),opacity var(--ovt-dur,.55s) ease}'
            // One line at a time (4.450.0, UI note #1260: under Calm the lines move a third as far, so the two crossed while
            // both faded): the old line leaves in the first half, the next one starts once it has gone.
            + '.ovt-line.is-out{transform:translateY(calc(-110% * var(--ov-move,1)));opacity:0;transition-duration:calc(var(--ovt-dur,.55s) * .5)}'
            + '.ovt-line.is-next{transition-delay:calc(var(--ovt-dur,.55s) * .45)}'
            + '.ovt-line.is-in{transform:translateY(calc(110% * var(--ov-move,1)));opacity:0}'
            + '.ovt-ghost{opacity:.62}.ovt-pre{opacity:.8}.ovt-term{position:relative;font-weight:inherit;min-width:0;overflow:hidden;text-overflow:ellipsis}.ovt-term::after{content:attr(data-t);position:absolute;left:0;top:0;line-height:normal;white-space:nowrap;color:var(--ovk-accent,var(--accent,#7aa2ff));pointer-events:none;opacity:0;animation:ovt-shine 1.6s ease-out .15s 1 both}'
            + '.ovt-tab{position:absolute;right:0;top:50%;transform:translateY(-50%);font-size:.72em;padding:1px 6px;border:1px solid currentColor;border-radius:6px;opacity:.55;font-weight:600}'
            + '@keyframes ovt-shine{from{opacity:1}to{opacity:0}}'
            + '.ovt-tab{opacity:.8}'
            // 4.391.0 (the owner's shot, 12-10: "ugly/weird border on this arrow … happens in other places too"): the hint
            // took the field's line height inside a ghost that clips, so it drew as a tall box with only its two side
            // borders. Now a small keycap of its own: fixed height, centred, a soft edge and fill.
            + '.ovt-tab{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:1.65em;max-height:calc(100% - 4px);min-width:1.9em;right:2px;padding:0 6px;line-height:1;border:1px solid color-mix(in srgb,currentColor 38%,transparent);border-radius:7px;background:color-mix(in srgb,currentColor 9%,transparent);opacity:.75}'
            + '.ovt-tab svg{display:block;vertical-align:0!important}'
            + 'html[data-ov-motion="off"] .ovt-line{transition:none}html[data-ov-motion="off"] .ovt-term::after{animation:none;display:none}'
            // 4.317.0 (the owner's phone, 11-18: "Deep dive the be…", "animate to see full"): a line longer than its box rests,
            // slides to show its end, rests, and only then makes way for the next (fitLine); Off keeps the ellipsis.
            + '.ovt-run{display:inline-block;white-space:nowrap}'
            + '.ovt-line.is-long{text-overflow:clip;-webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 22px),transparent);mask-image:linear-gradient(90deg,#000 calc(100% - 22px),transparent)}'
            + 'html[data-ov-motion="off"] .ovt-line.is-long{text-overflow:ellipsis;-webkit-mask-image:none;mask-image:none}html[data-ov-motion="off"] .ovt-line.is-long .ovt-run{display:inline;animation:none}'
            + '.ovt-chips{position:fixed;z-index:9000;display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px;box-sizing:border-box;border-radius:14px;'
            + 'background:var(--ovk-panel,var(--panel,Canvas));color:var(--ovk-text,var(--text,CanvasText));border:1px solid var(--ovk-line,var(--line,rgba(127,127,127,.3)));'
            + 'box-shadow:0 12px 32px rgba(0,0,0,.28);transform-origin:top center;animation:ovt-pop .22s cubic-bezier(.2,.8,.2,1) both}'
            + '.ovt-chips-head{flex:1 0 100%;font-size:.75rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.6;padding:0 2px 2px}'
            + '.ovt-chip{appearance:none;font:inherit;font-size:.9rem;line-height:1.2;min-height:40px;padding:8px 14px;border-radius:999px;color:inherit;cursor:pointer;max-width:100%;'
            + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:1px solid var(--ovk-line,rgba(127,127,127,.35));'
            + 'background:color-mix(in srgb,var(--ovk-accent,var(--accent,#7aa2ff)) 8%,transparent);'
            + 'animation:ovt-chip .32s cubic-bezier(.2,.8,.2,1) both;animation-delay:calc(var(--ovt-n,0) * 40ms);transition:background .15s,border-color .15s,transform .15s}'
            + '.ovt-chip:hover,.ovt-chip:focus-visible{background:color-mix(in srgb,var(--ovk-accent,var(--accent,#7aa2ff)) 20%,transparent);border-color:var(--ovk-accent,var(--accent,#7aa2ff));outline:none}'
            + '.ovt-chip:active{transform:scale(.97)}'
            + '.ovt-dive{display:grid !important;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:2px 10px;width:100%;border-radius:12px !important;text-align:left;text-decoration:none;white-space:normal !important}'
            + '.ovt-dive b{grid-row:span 2;display:grid;place-items:center;width:30px;height:30px;border-radius:9px;color:var(--ovk-accent,var(--accent,#7aa2ff));background:color-mix(in srgb,var(--ovk-accent,var(--accent,#7aa2ff)) 16%,transparent);font-size:1rem}'
            + '.ovt-dive span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:650}'
            + '.ovt-dive small{opacity:.7;font-size:.76rem}'
            + '@media (pointer:coarse){.ovt-chip{min-height:44px}}'
            + '@keyframes ovt-pop{from{opacity:0;transform:translateY(calc(-6px * var(--ov-move,1))) scale(.98)}}'
            + '@keyframes ovt-chip{from{opacity:0;transform:translateY(calc(4px * var(--ov-move,1)))}}'
            + 'html[data-ov-motion="off"] .ovt-chips,html[data-ov-motion="off"] .ovt-chip{animation:none}';
        document.head.appendChild(st);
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
        loading = fetch(`${API}/trending?site=${encodeURIComponent(site)}&limit=8`, { credentials: 'omit' })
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
    }
    // The page's own items: what the box is for picks them; otherwise its main content's titles.
    const PURPOSE = {
        people: 'a[href^="/@"], a[href*="/u/"], [data-ov-person]',
        streams: '[data-ov-stream], [data-ov-title][data-kind="stream"]',
        tools: '[data-ov-tool], [data-ov-title][data-kind="tool"]',
        docs: 'main h1, main h2, main h3, article h1, article h2',
    };
    const PAGE_TITLES = '[data-ov-title], main h2, main h3, article h2, article h3, [role="main"] h2, [role="main"] h3';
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
    function pageItems(input) {
        const purpose = String(input && input.getAttribute('data-ov-trending') || '');
        const sel = PURPOSE[purpose] || PAGE_TITLES;
        const seen = new Set(), out = [];
        let nodes = [];
        try { nodes = Array.prototype.slice.call(document.querySelectorAll(sel), 0, 200); } catch { nodes = []; }
        for (const e of nodes) {
            if (out.length >= 4) break;
            if (e.closest(NOT_CONTENT) || (input && (e === input || e.contains(input)))) continue;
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
        if (!b.own) return mixed(b);
        let v = b.own.items;
        try { if (typeof v === 'function') v = v(); } catch { v = null; }
        return (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? { query: x } : x && { query: String(x.query || ''), pre: x.pre }))
            .filter((x) => x && x.query).map((x) => ({ query: x.query.slice(0, 80), pre: x.pre == null ? null : String(x.pre).slice(0, 24) })).slice(0, 24);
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
        if (!b) return;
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
        requestAnimationFrame(() => fitLine(line, b));
    }
    /** A line wider than its box slides (4.317.0): to its end and back, at a reading pace, and the box keeps it until one
     *  pass is over (b.hold), so the next line never cuts it short. */
    function fitLine(line, b) {
        if (!line.isConnected || b.line !== line) return;
        const run = line.firstElementChild;
        let over = run ? Math.ceil(run.getBoundingClientRect().width - line.clientWidth) : 0;
        // 4.410.0: smaller type first. A line that fits at down to 14 px is shown whole and still; only a longer one slides
        // (the owner's phone, 12-12, Tips: the slide's end "…ecklist" read as cut off).
        for (let k = 0; k < 2 && over > 4 && run; k += 1) {
            const cur = parseFloat(getComputedStyle(run).fontSize) || 16;   // scaled from what it is now (fitLine runs again on a resize)
            const size = Math.max(14, Math.floor((cur * (line.clientWidth - 2) / run.getBoundingClientRect().width) * 10) / 10);
            if (size >= cur) break;
            run.style.fontSize = `${size}px`;
            over = Math.ceil(run.getBoundingClientRect().width - line.clientWidth);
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
        b.line.textContent = '';
        show(input);
    }

    function tick() {
        if (motion() === 'off' || document.hidden) return;
        boxes.forEach((b, input) => {
            // A focused box holds the line it showed (the owner, 11-16: "if you open the box it should stay on whatever one
            // it was on … put it into the list so you can click it"): its page lists it (current()).
            if (!input.isConnected) { detach(input); return; }
            if (b.ghost.hidden || input.value || document.activeElement === input) return;
            if (b.hold && Date.now() < b.hold) return;   // a long line finishes its pass first (4.317.0)
            const items = itemsOf(b);
            if (items.length < 2) return;
            place(input, b);   // each turn starts from where the box is now
            b.i = (b.i + 1) % items.length;
            const old = b.line;
            const next = old.cloneNode(false);
            fill(next, items[b.i], b);
            next.classList.add('is-in', 'is-next');
            b.ghost.append(next);
            setTimeout(() => next.classList.remove('is-next'), 1100);   // its own exit, a turn later, has no wait
            // One frame later both move: the old line up and out, the new one up and in.
            requestAnimationFrame(() => requestAnimationFrame(() => { old.classList.add('is-out'); next.classList.remove('is-in'); }));
            setTimeout(() => old.remove(), 700);
            b.line = next;
        });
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
        if (panel && panel.input === input && panel.kind !== 'dive') { placeChips(); return; }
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
        panel.el.remove();
        panel = null;
    }
    /** A chip taken: the box gets it and searches (its form's submit, or Enter for a box without one). */
    function take(input, q) {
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
    function attach(input, opts) {
        if (!input || input.getAttribute('data-ov-trending') === 'off' || input.type === 'password') return;
        const own = ownOf(opts || markupList(input));
        if (boxes.has(input)) {
            if (own) { const b = boxes.get(input); b.own = own; if (own.prefix != null) b.prefix = String(own.prefix); update(input); }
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
        input.addEventListener('pointerdown', () => { b.byPointer = true; if (document.activeElement === input && !input.value) setTimeout(() => openChips(input), 0); });
        input.addEventListener('focus', () => { b.viaKeys = !b.byPointer; b.byPointer = false; show(input); hint(input, true); if (input.value) openDive(input); else openChips(input); });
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
                const items = itemsOf(b);
                input.value = items[b.i % items.length].query;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            } else if (e.key === 'Enter' && !input.form && input.value.trim() && (!b.own || b.own.count)) {
                count(input);
            }
        });
        if (input.form) input.form.addEventListener('submit', () => { if (!b.own || b.own.count) count(input); }, true);
        (b.own ? Promise.resolve() : load()).then(() => { show(input); rotate(); if (document.activeElement === input) openChips(input); });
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
        const b = boxes.get(input);
        if (!b) return;
        if (b.ro) b.ro.disconnect();
        if (b.mo) b.mo.disconnect();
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
        try { navigator.sendBeacon(`${API}/searched`, new Blob([JSON.stringify({ q, site: host })], { type: 'text/plain' })); } catch { /* */ }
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
    var following = 0;   // var: show() may run before this line does
    function follow() {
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
    function followSoon() { if (!following) following = setInterval(follow, 250); }

    function start() {
        scan();
        let soon = 0;
        new MutationObserver(() => { if (soon) return; soon = setTimeout(() => { soon = 0; scan(); boxes.forEach((_b, i) => { if (!i.isConnected) detach(i); }); }, 400); })
            .observe(document.body, { childList: true, subtree: true });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) boxes.forEach((_b, i) => show(i)); });
        root.addEventListener('resize', () => { boxes.forEach((_b, i) => show(i)); placeChips(); }, { passive: true });
        // Only a scroll that can move a box (the page, or a scroller that holds one or the open chips' box) places the lines
        // again (4.444.0): a sideways strip that drifts by itself (kit-web data-ovk-scroll="drift") scrolls 60 times a
        // second, and each scroll measured and placed every line on the page (openvibe.tools' home, idle: 2.2 s of script
        // and 4,000 style recalcs a half-minute).
        const moves = (t) => !t || t.nodeType !== 1 || t === document.documentElement || t === document.body
            || (panel && t.contains(panel.input)) || Array.from(boxes.keys()).some((i) => t.contains(i));
        root.addEventListener('scroll', (e) => { if (!moves(e.target)) return; placeChips(); replace(); }, { passive: true, capture: true });
        // 4.286.0: a line is measured where its box is; a box that moves without resizing (a menu sliding in, a panel
        // settling, an icon arriving at the box's start) leaves its line behind, floated off its words (the owner, 11-16,
        // the menu's Vibe beside its Alerts: "still inconsistent"). Every animation or transition that ends re-measures
        // the lines that show, once a frame.
        document.addEventListener('animationend', replace, { passive: true, capture: true });
        document.addEventListener('transitionend', replace, { passive: true, capture: true });
        new MutationObserver(rotate).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ov-motion'] });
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
        const items = itemsOf(b);
        return items.length ? items[b.i % items.length] : null;
    }
    root.OVTrending = { attach, detach, update, trending, current, pageItems, refresh: () => { list = null; loading = null; load().then(() => boxes.forEach((_b, i) => show(i))); }, count, siteSearch };
    try { document.dispatchEvent(new CustomEvent('ov-trending-ready')); } catch { /* */ }
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})(typeof window !== 'undefined' ? window : globalThis);
