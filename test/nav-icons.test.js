'use strict';
// navbar.js ships only the glyphs it draws itself; the rest of the Font Awesome set is nav-icons.js,
// fetched after first paint. Covers: the size budget, the generated block being in sync, every
// built-in icon drawn inline with no fetch, lazy slots sized then filled, the Font Awesome fallback
// when nav-icons.js cannot load, and where nav-icons.js is fetched from.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { brotli } = require('../scripts/size-report');

const ROOT = path.join(__dirname, '..');
const NAVBAR_PATH = path.join(ROOT, 'navbar.js');
const ICONS = require('../nav-icons');
// 56.4 KB since 4.248.0 (2026-11-14): rows that scroll sideways peek, the Sign in wait on its rim, a stored guest answer that
// no longer keeps a person signed out (the owner's asks of 11-14; budgets grow for a feature).
// 56.9 KB since 4.250.0 (2026-11-14): the bar holds still (the same bar is never redrawn, the mark carries over) and
// same-site links are prefetched on hover.
// 57.4 KB (4.260.0, 2026-11-15): the bar keeps a renewed sign-in and renews a refused one (the owner: "All my chat
// messages disappeared").
// 68.3 KB (4.434.0, 2026-12-13): focus rings on the bar's nine unset controls and the skip link kept first after a
// redraw (UI notes #963 #964); measured 68.2.
// 68.0 KB (4.430.0, 2026-12-13): the skip link's theme ink and the regenerated sibling hashes (ov-wallet.css changed);
// CI's brotli measured just over 67.9. Was 67.9 KB (4.426.0, 2026-12-13: ov-capture.js's hashes).
// 70.3 KB (4.454.0, 2026-12-16): every scrollbar themed and thin, and ov-scroll.js loaded where a page asks; measured 69.8.
// 69.7 KB (4.453.0, 2026-12-16): site chips (a link to another OpenVibe site drawn as that site) and OpenRe.Stream's own core in a compact bar; CI measured 69.4.
// 68.7 KB (4.437.0, 2026-12-15): the bar solid while a menu is open (4.436.0) and the site word 2 px from the mark on a phone; CI measured 68.3.
// 70.8 KB (4.457.0, 2026-12-16): names wear their items everywhere, added later or known by username (the owner: "applies
// to user's names everywhere across all sites"), and ov-views.js loaded where a page marks views; measured 70.5.
// 73.5 KB (4.463.0, 2026-12-17: Task W — the adopted icon set and bar glyphs are cached in localStorage, nav-icons.js is preloaded and started at init, and the common bar-link icons are built in; measured 72.8, budgets grow for a feature). Was 70.8 KB (4.457.0).
// 74.8 KB (2027-01-02: the form kit also loads for a date, a time, a password, a one-time code, a long text and input[data-ov]; measured 74.75, was 74.7).
// 74.7 KB (2027-01-01: the menu's button is a hand of three app tiles with their glyphs and colours; measured 74.55, was 73.1).
// 74.2 KB (2026-12-17: subject-bound session/name updates merged with 4.465.0's icon cache; measured 74.0 here).
const NAVBAR_BROTLI_BUDGET = require('../scripts/size-budgets').BUDGETS['navbar.js'];   // 74.2 KB: 74.0 measured + 0.2 headroom after merging main into oc-shared-dock; was 73.7 (4.463.0 + brand gap); 70.8 KB (4.457.0); 70.3 KB (4.454.0); 69.7 KB (4.453.0); 68.7 KB (4.437.0); 68.3 KB (4.434.0); before that 67.8 KB (4.418.0, 2026-12-12: the navbar loads ov-gate.js (18+ and other one-time confirmations), hands out sibling addresses and rescues avatars that do not load (UI: "broken avatar images"); measured 67.6; budgets grow for a feature)
// Before: NAVBAR_BROTLI_BUDGET = 67.0 * 1024;   // 67.0 KB (4.393.0, 2026-12-11: Vibes keep their cents in the folded pill at par, 4.00 never 4; CI measured 66.7; budgets grow for a feature)
// Before: NAVBAR_BROTLI_BUDGET = 66.6 * 1024;   // 66.6 KB (4.388.0, 2026-12-09: "Skip to content" as the first Tab on every page (UI notes #365-#367); measured 66.2; budgets grow for a feature)
// Before: NAVBAR_BROTLI_BUDGET = 65.6 * 1024;   // 65.6 KB (4.383.0, 2026-12-09: navbar.js loads kit-web.js for kit markup and ov-emotes.js for emote words; measured 65.1; budgets grow for a feature)
// Before: NAVBAR_BROTLI_BUDGET = 65.0 * 1024;   // 65.0 KB (4.369.0, 2026-12-06: a crawler gets the bar without its extras; CI measured 64.64. 64.6: 4.360.0, 2026-12-04: one currency, Vibes read at their scale in the menu and chips; CI measured 64.3. 4.352.0: 64.3, 2026-11-29: field rings read after layout; CI measured 64.1. 4.351.0: 64.0, 4.347.0: 63.6; budgets grow for a feature)
// Before: 62.8 * 1024;   // 62.8 KB (4.343.0, 2026-11-28: the watchers read only what changed and let go of what left the page; CI measured 62.6; budgets grow for a feature)
// Before: 62.2 * 1024;   // 62.2 KB (4.334.0, 2026-11-21: the links and the More menu polished, a drawn chevron and its styles (the owner: "make it look nicer … using our icons"); CI measured 61.4+; budgets grow for a feature)
// Before: 61.4 * 1024;   // 61.4 KB (4.322.0, 2026-11-19: the bar batches its reads before its writes so a page load forces fewer layouts (the owner's "optimize loading"); the forge runner measured 61.0; budgets grow for a feature)
// Before: 60.6 * 1024;   // 60.6 KB (4.293.0, 2026-11-17: the bar keeps its own token live (4.292.0) and the Dock's new content hash; CI measured 60.3; budgets grow for a feature)
// Before: 60.2 * 1024;   // 60.2 KB with the agent button's loader and OVAgent stub (4.288.0, 2026-11-16: plan §AD.15 "a button … across all sites … that will start an agent"; measured 59.6 here; budgets grow for a feature).
// Before: 59.6 * 1024;   // 59.6 KB with OpenVibe's own running-text links and site-search-only trending (4.283.0, 2026-11-16: the owner's "a completely custom link style … across all sites"; measured 59.3 here).
// Before: 58.6 * 1024;   // 58.6 KB with one ring per field (4.274.0, 2026-11-15: the owner's "make sure that input double border shit is fixed for all element types"; CI's brotli measured 58.3; budgets grow for a feature); before: 57.4 KB: 54.4 KB with the content hash of search.js's close that goes home (4.246.0, 2026-11-13: CI's brotli measured 54.4 against 54.4; budgets grow for a feature); before: 54.2 KB with the names wearing what their people wear (4.244.0, 2026-11-13, plan §Z.3: OV.names(scope) and the items loader); before: 53.3 KB with the viewer model (4.243.0, 2026-11-13, plan §Z.2: OV.viewer(), data-ov-viewer and the openvibe-viewer event); before, 52.3 KB with the menu button drawn from the menu (4.240.0, 2026-11-13: the owner's "regenerate this icon … based on what the menu actually looks like … glow"); before:   // 51.6 KB with menu addresses (data-ov-menu, #ov-menu=, menuAddress; 4.229.0, 2026-11-12: the owner's "other tools and buttons open specific areas of the menu"; budgets grow for a feature); before that: 50.9 KB with Back to the menu, the links' warm-up and token() (4.229.0, 2026-11-12: the owner's back button and fast links; budgets grow for a feature); before that: 50.1 KB with the app icon's squares held at their size before ov-icons.js (4.227.0, 2026-11-12: design rule 142; budgets grow for a feature); before that: 49.9 KB with the content hashes of 4.211.0's siblings (2026-11-11: no new code in the bar; the agent sheet is a sibling); 49.8 KB with the page view a guest sends at once (4.191.0, 2026-11-10); 49.7 KB with the links that step out when the bar is too narrow (4.190.0, 2026-11-10: it lays out the first paint, so it cannot be a sibling; a diet of the bar is owed); 49.3 KB with Sign In's drawn icon and the menu button's idle hop (4.191.0, 2026-11-10; a signed-out first paint, so it cannot be a sibling); 49.0 KB with the press on the site name that opens its pages (4.191.0, 2026-11-10: the list itself is ov-drop.js); 48.7 KB with the page-view beacon's signed-in marker (4.189.0, 2026-11-10); 48.6 KB with the wallet's cookie mode and its two content hashes (4.173.0, 2026-11-09); 48.2 KB with the same-site prerender rule, cross-site prefetch and the file-cache worker registration (4.165.0, 2026-11-09); 47.6 KB with the six glyph styles' refined paths and the sheets' surface loader (4.162.0, 2026-11-09); 47.1 KB with the shared pop motion every site's menus use and the account menu's Wallet and Profile (4.161.0, 2026-11-09); 46.6 KB with the keyboard watcher every site needs and the slots' loader (4.160.0, 2026-11-09; the slots themselves are a sibling, nav-slots.js); 45.0 KB with the floating cards' loader and link warming (4.152.0, 2026-11-08; the cards themselves are a sibling, overlay.js); 44.3 KB with the phone's menu button drawn as the orb (4.148.0, 2026-11-08); 43.5 KB with the menu warmed at idle and on intent (4.137.0); 43.2 KB with every sibling's ?v= content hash (4.137.0, 2026-11-07: the owner's menu was a day stale without them); 42.8 KB keeping the menu's Frame fields (4.132.0, 2026-11-07); 42.6 KB with Messages and the balances on every site (4.130.0, 2026-11-07); 42.1 KB with the featured link's phone button (4.119.0, 2026-11-06); 41.4 KB with the page-move code (4.70.0: busy(), the mark on plain links, prefetch rules on unboosted sites); was 41 KB with the Dock's loader (4.51.0)

// ── size budget and generated block ──────────────────────────
{
    const size = brotli(fs.readFileSync(NAVBAR_PATH));
    assert.ok(size <= NAVBAR_BROTLI_BUDGET, `navbar.js is ${(size / 1024).toFixed(1)} KB brotli, budget ${NAVBAR_BROTLI_BUDGET / 1024} KB — keep glyphs in nav-icons.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-navbar-icons.js'), '--check'], { stdio: 'pipe' });
}

function stubElement(tag) {
    const el = {
        tag, style: {}, textContent: '', className: '', id: '', innerHTML: '', dataset: {}, attrs: {}, children: [],
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; }, removeAttribute(k) { delete this.attrs[k]; },
        appendChild(c) { this.children.push(c); }, prepend(c) { this.children.unshift(c); }, remove() {}, addEventListener() {},
        querySelector() { return stubElement(); }, querySelectorAll() { return []; },
    };
    return el;
}

/** Fresh navbar.js with stubbed globals. `slots` are what document.querySelectorAll('svg[data-ovnav-ic]') finds. */
function load(opts = {}) {
    const hostname = opts.hostname || 'openvibe.live';
    global.location = { hostname, href: `https://${hostname}/`, pathname: '/', protocol: 'https:' };
    global.window = { location: global.location };
    try { Object.defineProperty(global, 'navigator', { value: { userAgent: 'test' }, configurable: true }); } catch { /* */ }
    const created = [];
    const slots = opts.slots || [];
    global.document = {
        cookie: '', head: stubElement('head'), body: stubElement('body'), title: 'T',
        currentScript: opts.src ? { src: opts.src } : null,
        getElementById: () => null, createElement: (tag) => { const e = stubElement(tag); created.push(e); return e; },
        querySelectorAll: (sel) => (sel === 'svg[data-ovnav-ic]' ? slots.filter(s => s.attrs['data-ovnav-ic']) : []),
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    global.CustomEvent = class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } };
    const store = opts.storage || {};
    global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    delete global.OpenVibeNavIcons;
    delete global.OVGlyphs;
    if (opts.preloaded) global.OpenVibeNavIcons = ICONS;
    delete require.cache[require.resolve(NAVBAR_PATH)];
    const navbar = require(NAVBAR_PATH);
    return { navbar, created, store, loaders: () => created.filter(e => e.tag === 'script' && e.id === 'ov-nav-icons-loader'), preloads: () => created.filter(e => e.tag === 'link' && e.id === 'ov-nav-icons-preload') };
}
// [0, line, solid] is an OpenVibe glyph (4.71.0: one hand in the bar); [w, path] a Font Awesome one the set lacks.
const ovg = (g) => `<svg class="ovnav-ic ovnav-ovg${g[2] ? ' has-s' : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${g[1]}${g[2] ? `<g class="ovg-s">${g[2]}</g>` : ''}</svg>`;
const coarseMarkup = (markup) => markup.replace(/ d="([^"]*)"/g, (m, body) => {
    let out = '', cmd = '', n = 0, lastNumber = false;
    for (const tok of body.match(/[AaCcSsQqTtLlHhVvMmZz]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || []) {
        if (/[A-Za-z]/.test(tok)) { out += tok; cmd = tok; n = 0; lastNumber = false; continue; }
        const keep = /[Aa]/.test(cmd) && (n % 7) >= 2 && (n % 7) <= 4;
        n++;
        const value = keep ? tok : (Object.is(Math.round(Number(tok) * 2) / 2, -0) ? '0' : (Math.round(Number(tok) * 2) / 2).toString());
        if (lastNumber && value[0] !== '-') out += ' ';
        out += value; lastNumber = true;
    }
    return ` d="${out}"`;
});
const rawGlyph = (name) => (ICONS[name][0] === 0 ? ovg(ICONS[name]) : `<svg class="ovnav-ic" viewBox="0 0 ${ICONS[name][0]} 512" style="width:${(ICONS[name][0] / 512).toFixed(3)}em" aria-hidden="true" focusable="false"><path fill="currentColor" d="${ICONS[name][1]}"/></svg>`);
const glyph = (name) => (ICONS[name][0] === 0 ? ovg([0, coarseMarkup(ICONS[name][1]), coarseMarkup(ICONS[name][2] || '')]) : rawGlyph(name));
const html = (created) => created.map(e => e.innerHTML).join('\n');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const admin = { id: 1, username: 'alex', display_name: 'Alex', role: 'admin' };

(async () => {
    // ── the default navbar draws every one of its own icons inline; nav-icons.js is preloaded and started at init ──
    const own = [...new Set([...fs.readFileSync(NAVBAR_PATH, 'utf8').matchAll(/navIcon\('(fa-[a-z0-9-]+)'\)/g)].map(m => m[1]))];
    assert.ok(own.length >= 10, 'found the navbar\'s own icons');
    {
        const { navbar, created, loaders, preloads } = load();
        navbar.init({ service: 'network', user: admin, token: 't' });
        const out = html(created);
        for (const name of own) {
            if (name === 'fa-coins') continue;   // wallet chip, drawn when the menu first opens (below)
            if (name === 'fa-user-secret') continue;   // "Switch to Anonymous": only where openvibe.network's account switcher runs
            if (name === 'fa-chevron-down') continue;   // the account menu's More: only past eight places (4.23.0)
            if (name === 'fa-bell') continue;   // the Notifications place: only where the bar has no bell (4.23.0)
            if (name === 'fa-comment-dots') continue;   // messages beside the bell: only for a site that has them (4.25.0)
            if (name === 'fa-wallet') continue;   // the Vibes balance in the menu, drawn when it first opens (4.25.0)
            assert.ok(out.includes(glyph(name)), `${name} drawn inline by the default navbar`);
        }
        assert.ok(!/data-ovnav-ic|fa-solid/.test(out), 'no lazy slot or icon-font fallback in the default navbar');
        const rev = /NAV_ICONS_REV = '([0-9a-f]{12})'/.exec(fs.readFileSync(NAVBAR_PATH, 'utf8'))[1];
        assert.strictEqual(preloads().length, 1, 'nav-icons.js is preloaded as soon as the bar starts');
        assert.strictEqual(preloads()[0].href, `https://openvibe.network/shared/nav-icons.js?v=${rev}`);
        assert.strictEqual(loaders().length, 1, 'and its loader starts at init, before a lazy slot is asked for');
    }

    // ── every glyph in the set is available: built in, or lazy with the same width ──
    {
        const src = fs.readFileSync(NAVBAR_PATH, 'utf8');
        const lazy = {};
        const block = src.slice(src.indexOf('const NAV_ICONS_LAZY = {'), src.indexOf('const NAV_ICONS_REV'));
        for (const m of block.matchAll(/(\d+): '([^']+)'/g)) m[2].split(' ').forEach(n => { lazy[n] = Number(m[1]); });
        const builtBlock = src.slice(src.indexOf('const NAV_ICONS = {'), src.indexOf('const NAV_ICONS_LAZY'));
        const builtIn = new Set([...builtBlock.matchAll(/^        '([^']+)':/gm)].map(m => m[1]));
        assert.ok(own.every(n => builtIn.has(n)), 'every icon the bar draws itself is built in');
        assert.ok(builtIn.has('fa-house') && builtIn.has('fa-comments') && builtIn.has('chat'), 'common bar-link icons are built in');
        for (const [name, [w]] of Object.entries(ICONS)) {
            if (builtIn.has(name)) assert.ok(src.includes(w === 0 ? `'${name}': [0, '${coarseMarkup(ICONS[name][1])}', '${coarseMarkup(ICONS[name][2] || '')}']` : `'${name}': [${w}, '${ICONS[name][1]}']`), `${name} built in, same drawing as nav-icons.js`);
            else assert.strictEqual(lazy[name], w, `${name} listed as lazy with its width`);
        }
        const rev = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'nav-icons.js'))).digest('hex').slice(0, 12);
        assert.ok(src.includes(`const NAV_ICONS_REV = '${rev}';`), 'NAV_ICONS_REV is the content hash of nav-icons.js');
    }

    // ── a site's lazy icon: sized slot → loaded at init → filled in ──
    {
        const slot = stubElement('svg');
        const { navbar, created, loaders } = load({ src: 'https://openvibe.live/shared/navbar.js?v=abc123', slots: [slot] });
        navbar.init({ service: 'live', user: admin, token: 't', links: [{ id: 'home', label: 'Home', href: '/', icon: 'fa-camera' }, { id: 'x', label: 'X', href: '/x', icon: 'fa-not-a-glyph' }] });
        const out = html(created);
        assert.strictEqual(ICONS['fa-camera'][0], 0, 'the camera is the OpenVibe set\'s own');
        assert.ok(out.includes('<svg class="ovnav-ic ovnav-ovg" viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-ovnav-ic="fa-camera" data-ovnav-cls="fa-camera"></svg>'), 'lazy glyph renders as an empty slot of its exact size');
        assert.ok(out.includes('<i class="fa-solid fa-not-a-glyph"></i>'), 'names outside the set keep the icon-font fallback');
        assert.strictEqual(loaders().length, 1, 'nav-icons.js requested once, at init');
        const sc = loaders()[0];
        const rev = /NAV_ICONS_REV = '([0-9a-f]{12})'/.exec(fs.readFileSync(NAVBAR_PATH, 'utf8'))[1];
        assert.strictEqual(sc.src, `https://openvibe.live/shared/nav-icons.js?v=${rev}`, 'fetched next to navbar.js, content-hashed');
        assert.strictEqual(sc.async, true);
        Object.assign(slot.attrs, { 'data-ovnav-ic': 'fa-camera', 'data-ovnav-cls': 'fa-camera' });
        global.OpenVibeNavIcons = ICONS;   // what nav-icons.js does when it runs
        sc.onload();
        assert.strictEqual(slot.innerHTML, ICONS['fa-camera'][1] + (ICONS['fa-camera'][2] ? `<g class="ovg-s">${ICONS['fa-camera'][2]}</g>` : ''), 'slot filled with the glyph: its line and solid drawings');
        assert.strictEqual(slot.attrs['data-ovnav-ic'], undefined);
        created.length = 0;
        navbar.setLinks([{ id: 'home', label: 'Home', href: '/', icon: 'fa-camera' }]);
        assert.ok(html(created).includes(rawGlyph('fa-camera')), 'after loading, the glyph renders inline');
    }

    // ── nav-icons.js cannot load: lazy icons fall back to the page's Font Awesome ──
    {
        const slot = stubElement('svg');
        Object.assign(slot.attrs, { 'data-ovnav-ic': 'fa-video', 'data-ovnav-cls': 'fa-video extra' });
        const { navbar, created, loaders } = load({ slots: [slot] });
        navbar.init({ service: 'live', links: [{ label: 'VODs', href: '/vods', icon: 'fa-video' }] });
        assert.strictEqual(loaders().length, 1, 'nav-icons.js requested at init');
        assert.strictEqual(loaders()[0].src.split('?')[0], 'https://openvibe.network/shared/nav-icons.js', 'no navbar.js script URL: the network copy');
        loaders()[0].onerror();
        assert.strictEqual(slot.outerHTML, '<i class="fa-solid fa-video extra"></i>', 'slot replaced by the icon-font fallback');
        created.length = 0;
        navbar.setLinks([{ label: 'VODs', href: '/vods', icon: 'fa-video' }]);
        assert.ok(html(created).includes('<i class="fa-solid fa-video"></i>') && !html(created).includes('data-ovnav-ic'), 'later renders use the fallback directly');
    }

    // ── a page that loaded nav-icons.js itself gets every glyph from the first frame ──
    {
        const { navbar, created, loaders } = load({ preloaded: true });
        navbar.init({ service: 'live', links: [{ label: 'Chat', href: '/chat', icon: 'fa-comments' }] });
        assert.ok(html(created).includes(rawGlyph('fa-comments')), 'preloaded set used synchronously');
        await wait(350);
        assert.strictEqual(loaders().length, 0, 'no fetch when the set is already on the page');
    }

    // ── iconsUrl override ──
    {
        const { navbar, loaders, preloads } = load({ src: 'https://cdn.example/x/bundle.js' });
        navbar.init({ service: 'live', iconsUrl: '/assets/nav-icons.js', links: [{ label: 'Chat', href: '/chat', icon: 'fa-comments' }] });
        assert.strictEqual(preloads()[0].href, '/assets/nav-icons.js');
        assert.strictEqual(loaders()[0].src, '/assets/nav-icons.js');
    }

    // ── 4.71.0: every name the OpenVibe glyphs cover is drawn from them, and the bar's CSS honours the person's choice ──
    {
        const glyphs = require('../glyphs');
        const covered = Object.keys(ICONS).filter((n) => glyphs.fromFa(n));
        assert.ok(covered.length >= 100, 'nearly the whole set is the OpenVibe glyphs');
        covered.forEach((n) => assert.strictEqual(ICONS[n][0], 0, `${n} is an OpenVibe glyph`));
        assert.deepStrictEqual(ICONS['fa-bell'], [0, glyphs.path('bell'), glyphs.solid('bell')]);
        const src = fs.readFileSync(NAVBAR_PATH, 'utf8');
        const navCss = fs.readFileSync(path.join(ROOT, 'navbar.css'), 'utf8');
        assert.ok(navCss.includes('html[data-ov-icons=solid] .ovnav-ovg.has-s'), 'a person who prefers solid icons gets them in the bar');
        assert.ok(navCss.includes('.ovnav-ab.is-here .ovnav-ovg.has-s > .ovg-s { display: inline; }'), 'the app bar\'s tab you are on wears the solid one');
        assert.ok(!/LINE_ICONS|lineIcon/.test(src), 'no second icon set inside the navbar');
        const bell = fs.readFileSync(path.join(ROOT, 'notification-ui.js'), 'utf8');
        assert.ok(bell.includes('<svg class=\"ovnav-ovg has-s\"') || bell.includes('<svg class="ovnav-ovg has-s"'), 'the bell has both drawings too');
    }

    // ── the adopted icon set is cached under NAV_ICONS_REV and paints synchronously on the next load ──
    {
        const first = load({ src: 'https://openvibe.live/shared/navbar.js?v=abc123' });
        const rev = /NAV_ICONS_REV = '([0-9a-f]{12})'/.exec(fs.readFileSync(NAVBAR_PATH, 'utf8'))[1];
        first.navbar.init({ service: 'live', links: [{ label: 'VODs', href: '/vods', icon: 'fa-video' }] });
        global.OpenVibeNavIcons = ICONS;
        first.loaders()[0].onload();
        assert.ok(first.store[`ov_nav_icons_${rev}`], 'the adopted set is kept under its NAV_ICONS_REV');
        assert.ok(JSON.parse(first.store[`ov_nav_icons_${rev}`]).icons['fa-video'], 'the cache carries every adopted glyph');
        const second = load({ storage: first.store, src: 'https://openvibe.live/shared/navbar.js?v=abc123' });
        second.navbar.init({ service: 'live', links: [{ label: 'VODs', href: '/vods', icon: 'fa-video' }] });
        const out2 = html(second.created);
        assert.ok(out2.includes(rawGlyph('fa-video')), 'the next load paints the icon from the cache on its first frame');
        assert.ok(!out2.includes('data-ovnav-ic'), 'no empty slot waits for nav-icons.js');
        assert.strictEqual(second.loaders().length, 0, 'a complete cached set needs no fetch');
        assert.strictEqual(second.preloads().length, 0, 'nor a preload');
    }

    // ── a glyph the bar drew from ov-glyphs.js is cached too, and paints inline next time ──
    {
        const first = load();
        first.navbar.init({ service: 'site', links: [{ label: 'Look', href: '/look', icon: 'eye' }] });
        const glyphLoader = first.created.find(e => e.tag === 'script' && e.id === 'ov-glyphs-loader');
        assert.ok(glyphLoader, 'a bar glyph asks for ov-glyphs.js at once');
        global.OVGlyphs = { raw: (n) => (n === 'eye' ? ['<path d="M1 1"/>', ''] : null), fromFa: () => null };
        glyphLoader.onload();
        const rev = /NAV_ICONS_REV = '([0-9a-f]{12})'/.exec(fs.readFileSync(NAVBAR_PATH, 'utf8'))[1];
        assert.deepStrictEqual(JSON.parse(first.store[`ov_nav_icons_${rev}`] || '{}').glyphs, { eye: ['<path d="M1 1"/>', ''] }, 'the glyph drawing is kept with the icon cache');
        const second = load({ storage: first.store });
        second.navbar.init({ service: 'site', links: [{ label: 'Look', href: '/look', icon: 'eye' }] });
        const out2 = html(second.created);
        assert.ok(out2.includes('<svg class="ovnav-ic ovnav-ovg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M1 1"/></svg>'), 'the cached glyph paints inline on the next load');
        assert.ok(!out2.includes('data-ov-icon'), 'no glyph waits for ov-glyphs.js');
    }

    console.log('nav-icons: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
