'use strict';
// ov-tv.js (plan 178): TV mode for every site. navbar.js loads it only where a site said init({ tv: true }) AND the
// browser opted in with ?tv=1 (remembered; ?tv=0 ends it). Then the remote's arrows move focus, Back goes back, and
// ov-tv.css makes text readable from across a room, every rule scoped to :root.ov-tv.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const NAVBAR_PATH = path.join(ROOT, 'navbar.js');
const tv = require('../ov-tv.js');
const Module = require('module');
const { hashAsset } = require('../assets');
const { revs, line } = require('../scripts/sibling-revs');

// ── The navbar's gate: nothing loads unless the site and the browser both said yes ───────────────────────────────
function stubElement(tag) {
    const el = {
        tag, style: { setProperty() {} }, textContent: '', className: '', id: '', innerHTML: '', dataset: {}, attrs: {}, children: [],
        classes: new Set(),
        setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] ?? null; },
        appendChild(c) { this.children.push(c); return c; }, prepend(c) { this.children.unshift(c); }, remove() {}, addEventListener() {},
        querySelector() { return null; }, querySelectorAll() { return []; },
    };
    el.classList = { add: (c) => el.classes.add(c), remove: (c) => el.classes.delete(c), toggle() {}, contains: (c) => el.classes.has(c) };
    return el;
}

function loadNavbar({ search = '', store = {}, src = null } = {}) {
    global.location = { hostname: 'openvibe.cam', href: 'https://openvibe.cam/' + search, pathname: '/', search, protocol: 'https:', origin: 'https://openvibe.cam' };
    global.window = { location: global.location, isSecureContext: true, addEventListener() {} };
    try { Object.defineProperty(global, 'navigator', { value: { userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV)' }, configurable: true }); } catch { /* */ }
    const head = stubElement('head');
    global.document = {
        cookie: '', head, body: stubElement('body'), documentElement: stubElement('html'), title: 'T', readyState: 'complete',
        getElementById: () => null, createElement: (tag) => stubElement(tag),
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    };
    global.HTMLScriptElement = { supports: () => false };
    global.CustomEvent = class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } };
    global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    global.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    delete global.OVTv;
    delete require.cache[require.resolve(NAVBAR_PATH)];
    if (src == null) return { navbar: require(NAVBAR_PATH), head, store };
    const m = new Module(NAVBAR_PATH, module);
    m.filename = NAVBAR_PATH; m.paths = Module._nodeModulePaths(ROOT);
    m._compile(src, NAVBAR_PATH);
    return { navbar: m.exports, head, store };
}
// navbar.js as a release writes it: node scripts/sibling-revs.js puts line(revs()) in place of the SIBLING_REV line.
function releasedNavbar() {
    const src = fs.readFileSync(NAVBAR_PATH, 'utf8');
    const out = src.replace(/^ {4}const SIBLING_REV = \{[^\n]*\};$/m, line(revs()));
    assert.ok(out.includes(line(revs())), 'navbar.js has the SIBLING_REV line a release rewrites');
    return out;
}
const tvScript = (head) => head.children.find((c) => c.tag === 'script' && c.id === 'ov-tv-loader');
const LINKS = [{ label: 'Cameras', href: '/' }];

{   // A site that never said tv: true loads nothing, even with ?tv=1 (every site today: off by default).
    const { navbar, head } = loadNavbar({ search: '?tv=1' });
    navbar.init({ service: 'cam', links: LINKS });
    assert.strictEqual(tvScript(head), undefined, 'no TV mode where the site did not turn it on');
}
{   // The site allows it, but this browser never opted in: a phone or desktop loads nothing new.
    const { navbar, head } = loadNavbar();
    navbar.init({ service: 'cam', tv: true, links: LINKS });
    assert.strictEqual(tvScript(head), undefined, 'no TV mode without ?tv=1');
}
{   // ?tv=1 on a site that allows it: ov-tv.js loads beside the navbar, through siblingV (the path that adds a hash).
    // The hash is the release's to write (#1056): a pull request leaves navbar.js's SIBLING_REV line alone, and a merge
    // of main takes main's line, so between two releases the line may not name ov-tv.js yet. Only a tag is served, and
    // the release writes the line from scripts/sibling-revs.js FILES: there ov-tv.js must load at its own content hash,
    // or a TV keeps an edge-cached copy after the release.
    const { navbar, head } = loadNavbar({ search: '?tv=1' });
    navbar.init({ service: 'surf', tv: true, links: LINKS });
    const sc = tvScript(head);
    assert.ok(sc, 'ov-tv.js loads');
    assert.ok(/^[^?]*\/ov-tv\.js(\?v=[0-9a-f]{12})?$/.test(sc.src), 'beside the navbar, with a hash or none until the release: ' + sc.src);
    assert.strictEqual(sc.async, true);
    const rev = hashAsset(fs.readFileSync(path.join(ROOT, 'ov-tv.js')));
    const rel = loadNavbar({ search: '?tv=1', src: releasedNavbar() });
    rel.navbar.init({ service: 'surf', tv: true, links: LINKS });
    const relSc = tvScript(rel.head);
    assert.ok(relSc, 'ov-tv.js loads from the released navbar.js');
    assert.ok(relSc.src.endsWith('/ov-tv.js?v=' + rev), 'the release loads it at its current content hash: ' + relSc.src);
}
{   // Remembered: the next page without ?tv loads it too; ?tv=0 forgets it and loads nothing.
    const { navbar, head } = loadNavbar({ store: { ov_tv: '1' } });
    navbar.init({ service: 'cam', tv: true, links: LINKS });
    assert.ok(tvScript(head), 'the stored choice turns it on');
    const off = loadNavbar({ search: '?tv=0', store: { ov_tv: '1' } });
    off.navbar.init({ service: 'cam', tv: true, links: LINKS });
    assert.strictEqual(tvScript(off.head), undefined, '?tv=0 loads nothing');
    assert.ok(!('ov_tv' in off.store), '?tv=0 forgets the choice');
}

{   // desktop-menu-hash-aria-expanded: a menu opened with no button pressed (#ov-menu=feed, a script) marks the menu
    // button on screen as open, as main does. On a computer #openvibe-search-btn has no box and the burger is the
    // menu's button; a merge of this branch once marked the hidden one, and a screen reader heard the burger closed.
    const { navbar } = loadNavbar();
    let nav = null;
    const make = global.document.createElement;
    global.document.createElement = (tag) => { const el = make(tag); if (tag === 'nav' && !nav) nav = el; return el; };
    navbar.init({ service: 'cam', links: LINKS });
    global.document.createElement = make;
    assert.ok(nav, 'the bar was drawn');
    const btn = (width, ...cls) => { const el = stubElement('button'); cls.forEach((c) => el.classes.add(c)); el.getBoundingClientRect = () => ({ width, height: width, top: 0, left: 0, bottom: width }); return el; };
    const search = btn(0, 'ovnav-search', 'ovnav-orb');
    const burger = btn(40, 'ovnav-burger', 'ovnav-orb');
    const at = { '#openvibe-search-btn': search, '#openvibe-burger': burger, '.ovnav-burger': burger };
    nav.querySelector = (q) => (q === '.ovnav-orb' ? [search, burger].find((b) => b.getBoundingClientRect().width > 0) : at[q] || null);
    nav.querySelectorAll = (q) => (/openvibe-burger|openvibe-search-btn/.test(q) ? [burger, search] : []);
    nav.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 56, width: 1280, height: 56 });
    nav.contains = (el) => el === search || el === burger;
    let opened = null;
    global.OpenVibeSearch = { open: (o) => { opened = o; } };
    try {
        navbar.openMenu('feed');
        assert.ok(opened, 'the menu opened');
        assert.strictEqual(burger.getAttribute('aria-expanded'), 'true', 'the visible burger reports the menu open');
        assert.notStrictEqual(search.getAttribute('aria-expanded'), 'true', 'not the hidden search button');
    } finally { delete global.OpenVibeSearch; }
}

// ── OVTv.sync: the class every rule and the key handler require─────────────────────────────────────────────────
function fakeWin(search, store = {}) {
    const classes = new Set();
    return {
        store, classes,
        location: { search },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        document: { documentElement: { classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) } } },
    };
}
{
    const store = {};
    let w = fakeWin('', store);
    assert.strictEqual(tv.sync(w), false, 'off by default');
    assert.ok(!w.classes.has('ov-tv'));
    w = fakeWin('?x=2&tv=1', store);
    assert.strictEqual(tv.sync(w), true, '?tv=1 turns it on');
    assert.ok(w.classes.has('ov-tv') && store.ov_tv === '1', 'and remembers it');
    w = fakeWin('', store);
    assert.strictEqual(tv.sync(w), true, 'still on on the next page');
    w.location.search = '?tv=0';
    assert.strictEqual(tv.sync(w), false, 'an in-app ?tv=0 ends it');
    assert.ok(!w.classes.has('ov-tv') && !('ov_tv' in store), 'class and stored choice gone');
    const noStore = fakeWin('?tv=1');
    noStore.localStorage = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); }, removeItem() {} };
    assert.strictEqual(tv.sync(noStore), true, 'storage off: this page\'s ?tv=1 still works');
}

// ── Directions ───────────────────────────────────────────────────────────────────────────────────────────────
const R = (left, top, w = 100, h = 40) => ({ left, top, right: left + w, bottom: top + h });
{   // A 3 × 2 grid of cards.
    const grid = [];
    for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) grid.push({ rect: R(col * 120, row * 60), item: `${row}${col}` });
    const at = (id) => grid.find((c) => c.item === id).rect;
    const others = (id) => grid.filter((c) => c.item !== id);
    assert.strictEqual(tv.pick(at('00'), others('00'), 'right'), '01');
    assert.strictEqual(tv.pick(at('00'), others('00'), 'down'), '10');
    assert.strictEqual(tv.pick(at('11'), others('11'), 'left'), '10');
    assert.strictEqual(tv.pick(at('11'), others('11'), 'up'), '01');
    assert.strictEqual(tv.pick(at('02'), others('02'), 'right'), null, 'nothing beyond the edge: the page scrolls as usual');
    assert.strictEqual(tv.pick(at('00'), others('00'), 'up'), null);
}
{   // Straight ahead beats a nearer control off to the side.
    const from = R(0, 0);
    const ahead = { rect: R(0, 200), item: 'ahead' };
    const aside = { rect: R(300, 60), item: 'aside' };
    assert.strictEqual(tv.pick(from, [aside, ahead], 'down'), 'ahead');
}

// ── Fields keep only the arrows they use ─────────────────────────────────────────────────────────────────────────
const field = (tag, props = {}, attrs = {}) => ({ tagName: tag, getAttribute: (k) => attrs[k] ?? null, ...props });
{
    const ALL = ['left', 'right', 'up', 'down'];
    const keeps = (el) => ALL.filter((d) => tv.keepsArrow(el, d));
    assert.deepStrictEqual(keeps(field('BUTTON')), [], 'a button keeps none');
    assert.deepStrictEqual(keeps(field('INPUT', { type: 'checkbox' })), [], 'a checkbox keeps none');
    assert.deepStrictEqual(keeps(field('INPUT', { type: 'range' })), ['left', 'right'], 'a slider keeps its own axis');
    assert.deepStrictEqual(keeps(field('INPUT', { type: 'range' }, { 'aria-orientation': 'vertical' })), ['up', 'down']);
    assert.deepStrictEqual(keeps(field('SELECT', { size: 0 })), [], 'a closed select: Enter opens it');
    assert.deepStrictEqual(keeps(field('VIDEO', { controls: true })), ['left', 'right'], 'a player seeks');
    // A text field with the caret in the middle keeps left and right; at the end, right leaves; one line never keeps up/down.
    const mid = field('INPUT', { type: 'text', value: 'hello', selectionStart: 2, selectionEnd: 2 });
    assert.deepStrictEqual(keeps(mid), ['left', 'right']);
    const end = field('INPUT', { type: 'text', value: 'hello', selectionStart: 5, selectionEnd: 5 });
    assert.deepStrictEqual(keeps(end), ['left']);
    assert.deepStrictEqual(keeps(field('INPUT', { type: 'search', value: '', selectionStart: 0, selectionEnd: 0 })), [], 'an empty box lets go of every arrow');
    // No field keeps all four, so the remote is never stuck.
    for (const el of [mid, end, field('TEXTAREA', { value: 'a\nb', selectionStart: 0, selectionEnd: 0 }), field('INPUT', { type: 'number', value: '3' })]) {
        assert.ok(keeps(el).length < 4, `${el.tagName} ${el.type || ''} lets go of an arrow`);
    }
    assert.ok(tv.isEditor(mid) && !tv.isEditor(field('BUTTON')), 'Back lets go of a field first, not a button');
}
{
    assert.ok(tv.isBackKey({ key: 'GoBack' }) && tv.isBackKey({ keyCode: 461 }) && tv.isBackKey({ keyCode: 10009 }));
    assert.ok(!tv.isBackKey({ key: 'Escape', keyCode: 27 }) && !tv.isBackKey({ key: 'BrowserBack', keyCode: 166 }));
}

// ── The key handler ──────────────────────────────────────────────────────────────────────────────────────────
function page({ on = true } = {}) {
    const els = [];
    const doc = {
        body: { tagName: 'BODY' }, activeElement: null, backs: 0,
        documentElement: { classList: { contains: (c) => on && c === 'ov-tv' } },
        querySelectorAll: (sel) => (/dialog/.test(sel) ? [] : els),
    };
    doc.activeElement = doc.body;
    doc.defaultView = { history: { length: 2, back: () => doc.backs++ }, getComputedStyle: () => ({ visibility: 'visible' }) };
    const add = (id, rect, extra = {}) => {
        const el = {
            id, tagName: 'BUTTON', attrs: {}, getAttribute(k) { return this.attrs[k] ?? null; }, matches: () => false, closest: () => null,
            contains: (x) => x === el, getBoundingClientRect: () => rect, focus: () => { doc.activeElement = el; }, ...extra,
        };
        els.push(el); return el;
    };
    return { doc, add };
}
const key = (k, more = {}) => { const e = { key: k, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...more }; return e; };
{
    const { doc, add } = page();
    const a = add('a', R(0, 0)), b = add('b', R(120, 0));
    add('gone', R(240, 0), { matches: (s) => s === ':disabled' });
    let e = key('ArrowDown');
    tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, a, 'with nothing focused, an arrow starts top-left');
    e = key('ArrowRight'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, b, 'right moves to the next control');
    assert.ok(e.defaultPrevented, 'and the page does not scroll');
    e = key('ArrowRight'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, b, 'a disabled control is skipped');
    assert.ok(!e.defaultPrevented, 'nothing that way: the arrow scrolls as usual');
    e = key('ArrowLeft', { shiftKey: true }); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, b, 'modifier keys are left alone');
    e = key('ArrowLeft'); e.defaultPrevented = true; tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, b, 'a widget that handled the key keeps it');
    e = key('GoBack'); tv.onKey(e, doc);
    assert.strictEqual(doc.backs, 1, 'the remote\'s Back goes back a page');
}
// ── An in-app move by boost.js follows ?tv=1 / ?tv=0 in a browser without the Navigation API (most TVs) ───────────
{
    const store = { ov_tv: '1' };
    const w = fakeWin('', store);
    const docOn = {};
    w.addEventListener = () => {};
    Object.assign(w.document, {
        head: { appendChild() {} }, getElementById: () => null,
        createElement: () => ({}), addEventListener: (t, f) => { docOn[t] = f; },
    });
    tv.boot(w);
    assert.ok(w.classes.has('ov-tv'), 'on from the stored choice');
    assert.ok(docOn['ov:boost:load'], 'TV mode follows a boosted move');
    w.location.search = '?tv=0';   // boost.js pushState()s the link's address, then sends ov:boost:load
    docOn['ov:boost:load']();
    assert.ok(!w.classes.has('ov-tv') && !('ov_tv' in store), 'a ?tv=0 link ends it without a reload');
}
// ── The navbar: a boosted move to a ?tv=1 link loads ov-tv.js, as a full load of that link would ────────────────────
{
    const { navbar, head } = loadNavbar();
    const on = {};
    global.document.addEventListener = (t, f) => { (on[t] = on[t] || []).push(f); };
    navbar.init({ service: 'surf', tv: true, links: LINKS });
    assert.strictEqual(tvScript(head), undefined, 'no TV mode on the first page');
    location.search = '?tv=1'; location.href = 'https://openvibe.cam/?tv=1';
    (on['ov:boost:load'] || []).forEach((f) => f());
    assert.ok(tvScript(head), 'a boosted move to ?tv=1 loads ov-tv.js');
}
{   // A site that never said tv: true still loads nothing after a boosted move to ?tv=1.
    const { navbar, head } = loadNavbar();
    const on = {};
    global.document.addEventListener = (t, f) => { (on[t] = on[t] || []).push(f); };
    navbar.init({ service: 'cam', links: LINKS });
    location.search = '?tv=1';
    (on['ov:boost:load'] || []).forEach((f) => f());
    assert.strictEqual(tvScript(head), undefined, 'no TV mode where the site did not turn it on');
}

{   // Out of TV mode the installed handler does nothing.
    const { doc, add } = page({ on: false });
    add('a', R(0, 0));
    const e = key('ArrowDown'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, doc.body);
    assert.ok(!e.defaultPrevented);
}

{   // single-line-up-down: a one-line field never keeps up and down, even with text selected or no caret API (an email
    // field reports no caret). It once kept all four arrows there, and the remote could only leave it with Back.
    const ALL = ['left', 'right', 'up', 'down'];
    const keeps = (el) => ALL.filter((d) => tv.keepsArrow(el, d));
    const email = field('INPUT', { type: 'email', value: 'a@b.c', selectionStart: null, selectionEnd: null });
    assert.deepStrictEqual(keeps(email), ['left', 'right'], 'an email field with text lets go of up and down');
    const selected = field('INPUT', { type: 'text', value: 'hello', selectionStart: 0, selectionEnd: 5 });
    assert.deepStrictEqual(keeps(selected), ['left', 'right'], 'a selection in one line lets go of up and down');
    const area = field('TEXTAREA', { value: 'a\nb', selectionStart: 0, selectionEnd: 3 });
    assert.ok(tv.keepsArrow(area, 'down'), 'a textarea with a selection still keeps its lines');
}
{   // non-modal-dialog: a <dialog> opened with show() is part of the page (Tab leaves it); only a modal one holds the
    // remote. It once held every arrow in any open dialog, so a non-modal notice trapped the remote in it.
    const { doc, add } = page();
    const inside = add('inside', R(0, 500)), above = add('above', R(0, 100));
    const box = { ...R(0, 480, 300, 80), width: 300, height: 80 };   // drawn: a closed one has no box
    const dialog = (isModal) => ({ tagName: 'DIALOG', matches: (s) => s === ':modal' && isModal, getBoundingClientRect: () => box, contains: (x) => x === inside, querySelectorAll: () => [inside] });
    let open = dialog(false);
    doc.querySelectorAll = (sel) => (/dialog/.test(sel) ? [open] : [inside, above]);
    doc.activeElement = inside;
    let e = key('ArrowUp'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, above, 'up leaves a non-modal dialog for the page');
    open = dialog(true);
    doc.activeElement = inside;
    e = key('ArrowUp'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, inside, 'a modal dialog keeps focus inside');
    assert.ok(!e.defaultPrevented, 'nothing above inside it: the arrow does as usual');
    open = { tagName: 'DIALOG', matches: () => { throw new SyntaxError(':modal'); }, getBoundingClientRect: () => box, contains: (x) => x === inside, querySelectorAll: () => [inside] };
    e = key('ArrowUp'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, inside, 'a browser without :modal keeps every open dialog modal');
}
{   // back-nothing-behind: a new tab reports history.length 2 in Chrome with nothing behind it (navigation.canGoBack
    // false). Back there was swallowed (preventDefault, a back() that goes nowhere), so the TV's own Back did nothing.
    const { doc } = page();
    doc.defaultView.navigation = { canGoBack: false };
    let e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(!e.defaultPrevented && doc.backs === 0, 'nothing behind: the TV handles its Back key');
    doc.defaultView.navigation.canGoBack = true;
    e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(e.defaultPrevented && doc.backs === 1, 'a page behind: back a page');
    delete doc.defaultView.navigation;
    doc.defaultView.history.length = 1;
    e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(!e.defaultPrevented && doc.backs === 1, 'no Navigation API and one entry: the TV handles it');
}

// ── The files: served, scoped, theme tokens only ────────────────────────────────────────────────────────────────
{
    const files = require('../files');
    assert.ok(files.isBrowserFile('ov-tv.js') && files.isBrowserFile('ov-tv.css'), 'both are served at /shared/');
    const css = fs.readFileSync(path.join(ROOT, 'ov-tv.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = css.replace(/@media[^{]*\{/g, '').split('{').slice(0, -1).map((s) => s.split('}').pop().trim()).filter(Boolean);
    assert.ok(selectors.length >= 3);
    const topLevel = (s) => { const out = ['']; let depth = 0; for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) out.push(''); else out[out.length - 1] += ch; } return out; };
    for (const s of selectors) for (const part of topLevel(s)) assert.ok(part.trim().startsWith(':root.ov-tv'), 'scoped to TV mode: ' + part);
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css), 'theme tokens only, no fixed colours');
    const src = fs.readFileSync(path.join(ROOT, 'ov-tv.js'), 'utf8');
    const rev = /'ov-tv\.css': '([0-9a-f]{12})'/.exec(src);
    assert.ok(rev && rev[1] === hashAsset(fs.readFileSync(path.join(ROOT, 'ov-tv.css'))), 'ov-tv.js links ov-tv.css at its current hash');
}

console.log('ov-tv: ok');
