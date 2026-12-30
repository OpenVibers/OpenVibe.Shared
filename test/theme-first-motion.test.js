'use strict';
// Reduced motion from the first frame, and the legal and numbers pages in the right colours (12-29, the reviews of #1398):
//   - theme-first.js returned early for a look from no choice (f: 0) and did nothing on a first visit, so a person whose
//     system asks for less motion saw the full animation until the deferred theme-loader.js set data-ov-motion=reduced.
//     Now it sets it itself, as the loader derives it; a kept or carried choice (Full, Off, Calm) still wins.
//   - legal.js and open-stats.js drew their own <head> with only the deferred loader, so their pages painted the
//     default colours first. Both now start with shell.firstPaint().
// What the system decided is never kept as a choice (12-29, the review of #1402): theme-loader.js kept the look it
// applied in ov_paint, attributes included, so with motion on Auto it kept the Calm it had only derived from the system,
// and the next visit's first frame was Calm (and loaded the display styles) after the system had changed back. The same
// for Light and Dark on Auto: the half the system asked for last time. Now the record keeps no derived motion and both
// halves under Auto, and theme-first.js reads the display settings (ov_display), so an older record is told apart too.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const shell = require('../shell');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'theme-first.js'), 'utf8');
const NOW = new Date(2026, 11, 29, 12).getTime();
const K = Array.from({ length: 12 }, (_, i) => `#${String(i).repeat(6)}`);

/** theme-first.js as a browser runs it, the system asking for less motion (`reduce`) and dark (`dark`); neither: no matchMedia. */
function first({ store = {}, reduce, dark, season = true, display = false, now = NOW, search = '', referrer = '' } = {}) {
    const attrs = {}, props = {}, links = [];
    const html = { style: { setProperty: (k, v) => { props[k] = v; } }, setAttribute: (k, v) => { attrs[k] = String(v); } };
    const win = { addEventListener() {} };
    const sandbox = {
        document: { documentElement: html, referrer, head: { appendChild: (l) => links.push(l) }, currentScript: null,
            getElementById: (id) => (display && id === 'ov-display-css' ? {} : null),
            querySelector: (q) => (season && q.includes('theme-season.css') ? {} : null),
            createElement: () => ({ setAttribute(k, v) { this[k] = v; } }) },
        location: { search },
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        URL, JSON, Date: { now: () => now }, String, addEventListener() {}, atob: (x) => Buffer.from(x, 'base64').toString('binary'),
    };
    if (reduce !== undefined || dark !== undefined) {
        win.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' ? !!reduce : q === '(prefers-color-scheme: dark)' && dark !== false });
        sandbox.matchMedia = win.matchMedia;
    }
    sandbox.window = win;
    vm.runInNewContext(SRC, sandbox);
    return { attrs, props, links };
}
const paint = (a = {}, extra = {}) => ({ ov_paint: JSON.stringify({ k: K, a, ts: '', at: NOW - 1000, ...extra }) });

// ── A look from no choice (f: 0), on a page with the season sheet: colours are the sheet's, motion is the system's ──
let r = first({ store: paint({ 'data-theme': 'frost', 'data-ov-motion': 'reduced' }, { f: 0 }), reduce: true });
assert.strictEqual(r.attrs['data-ov-motion'], 'reduced', 'Calm in the first frame, not when the loader runs');
assert.deepStrictEqual(Object.keys(r.props), [], 'no colour written: theme-season.css has them');
assert.strictEqual(r.attrs['data-theme'], undefined, 'the rest of the look stays the sheet\'s');
assert.strictEqual(r.links.length, 1, 'the display styles (--ov-move under Calm) come in');
assert.deepStrictEqual([r.links[0].id, r.links[0].blocking], ['ov-display-css', 'render'], 'and hold the first paint');
r = first({ store: paint({ 'data-theme': 'frost', 'data-ov-motion': 'reduced' }, { f: 0 }), reduce: true, display: true });
assert.strictEqual(r.links.length, 0, 'a page that links the display styles already (shell.firstPaint()) gets no second copy');
r = first({ store: paint({ 'data-ov-motion': 'reduced' }, { f: 0 }), reduce: false });
assert.deepStrictEqual([r.attrs, r.links.length], [{}, 0], 'the system changed back since: full motion, nothing more loaded');

// ── A first visit (nothing kept) ──
r = first({ reduce: true });
assert.deepStrictEqual(r.attrs, { 'data-ov-motion': 'reduced' }, 'a first visit with less motion asked for is Calm too');
r = first({ reduce: false });
assert.deepStrictEqual([r.attrs, r.props, r.links.length], [{}, {}, 0], 'and with no such setting nothing changes');
r = first({ store: { ov_paint: '{broken' }, reduce: true });
assert.deepStrictEqual(r.attrs, {}, 'a broken record still throws nothing (the loader paints as before)');

// ── A chosen look keeps its own motion: Full, Off or Calm, whatever the system says ──
for (const m of ['full', 'off', 'reduced']) {
    r = first({ store: paint({ 'data-theme': 'nord', 'data-ov-motion': m }, { f: 1 }), reduce: true });
    assert.strictEqual(r.attrs['data-ov-motion'], m, `a kept ${m} wins`);
}
r = first({ store: paint({ 'data-theme': 'nord' }, { f: 1 }), reduce: true });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion'], r.props['--bg-primary']], ['nord', 'reduced', K[0]], 'a chosen theme with motion as it comes: the theme and Calm');
r = first({ store: paint({ 'data-theme': 'nord' }, { f: 1 }) });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion']], ['nord', undefined], 'a browser without matchMedia still gets its theme');

// ── What the system decided is not kept: theme-loader.js at the last visit, theme-first.js at this one ──
const LOADER = fs.readFileSync(path.join(__dirname, '..', 'theme-loader.js'), 'utf8');
/** theme-loader.js on a page with `store`, the system asking for less motion (`reduce`) and dark (`dark`). → the store.
 *  `on` collects the page's document listeners (the click that decorates a link to another OpenVibe site). */
function visit(store, { reduce = false, dark = true, on = {} } = {}) {
    const attrs = new Map(), props = new Map();
    const html = { style: { setProperty: (k, v) => props.set(k, String(v)), removeProperty: (k) => props.delete(k), getPropertyValue: (k) => props.get(k) || '' },
        setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k), classList: { add() {}, remove() {} } };
    const sandbox = {
        document: { documentElement: html, head: null, readyState: 'complete', cookie: '', querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
            createElement: () => ({ setAttribute() {}, appendChild() {}, style: {} }), addEventListener: (t, f) => { on[t] = f; }, getAnimations: () => [] },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
        location: { hostname: 'openvibe.live', protocol: 'https:', search: '', href: 'https://openvibe.live/' }, getComputedStyle: () => ({ getPropertyValue: () => '' }),
        matchMedia: (q) => ({ matches: /reduced-motion/.test(q) ? reduce : dark, addEventListener() {} }),
        btoa: (x) => Buffer.from(x, 'binary').toString('base64'), fetch: () => Promise.resolve({ ok: false }), CustomEvent: class {}, addEventListener() {}, dispatchEvent() {}, setTimeout: (fn) => { fn(); return 1; }, clearTimeout() {},
        URL, JSON, Object, String, Number, Math, Array, Promise, Error, Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } }, WeakSet,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(LOADER, sandbox);
    return store;
}
const kept = (store) => JSON.parse(store.ov_paint);
const nord = { ov_theme: JSON.stringify({ id: 'nord', slug: 'nord', at: NOW - 5000 }) };

// A chosen theme with motion on Auto: the system asked for Reduce at the last visit and asks for nothing now.
let s = visit({ ...nord }, { reduce: true });
assert.strictEqual(kept(s).a['data-theme'], 'nord', 'the chosen theme is kept');
assert.strictEqual(kept(s).a['data-ov-motion'], undefined, 'the Calm the system asked for is not kept as a choice');
r = first({ store: s, reduce: false });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion'], r.links.length], ['nord', undefined, 0], 'full motion in the first frame, no display styles');
r = first({ store: s, reduce: true });
assert.strictEqual(r.attrs['data-ov-motion'], 'reduced', 'and Calm again while the system still asks for it');

// An explicit Calm, Full or Off is a choice: kept, and in force whatever the system says now.
for (const m of ['reduced', 'full', 'off']) {
    s = visit({ ...nord, ov_display: JSON.stringify({ motion: m, at: NOW - 5000 }) }, { reduce: m === 'reduced' });
    assert.strictEqual(kept(s).a['data-ov-motion'], m === 'reduced' ? 'reduced' : m, `an explicit ${m} is kept`);
    r = first({ store: s, reduce: m !== 'reduced' });
    assert.strictEqual(r.attrs['data-ov-motion'], m, `and an explicit ${m} stays in the first frame`);
}

// An old record (before this change) still has the derived Calm: the display settings tell it apart.
const old = paint({ 'data-theme': 'nord', 'data-theme-mode': 'dark', 'data-ov-motion': 'reduced' }, { f: 1 });
r = first({ store: old, reduce: false });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion'], r.links.length], ['nord', undefined, 0], 'an old record\'s derived Calm is dropped (no ov_display: motion is Auto)');
r = first({ store: { ...old, ov_display: JSON.stringify({ motion: 'auto' }) }, reduce: false });
assert.strictEqual(r.attrs['data-ov-motion'], undefined, 'Auto said in so many words: the same');
r = first({ store: { ...old, ov_display: JSON.stringify({ motion: 'reduced' }) }, reduce: false });
assert.strictEqual(r.attrs['data-ov-motion'], 'reduced', 'an old record with Calm chosen keeps it');
// malformed-display-keeps-first-paint (12-29, the review of #1405): a broken ov_display threw inside the one try, so the
// first frame lost a valid paint and the system's Reduce with it. Now it reads as the defaults, as theme-loader.js's
// readDisplay() does: motion and scheme Auto. The absent and the valid record are the controls.
const nordPaint = paint({ 'data-theme': 'nord', 'data-theme-mode': 'dark' }, { f: 1 });
for (const [name, display] of [['malformed', { ov_display: '{broken' }], ['absent', {}], ['valid', { ov_display: JSON.stringify({ motion: 'auto' }) }]]) {
    r = first({ store: { ...display }, reduce: true });
    assert.deepStrictEqual([r.attrs, r.links.length], [{ 'data-ov-motion': 'reduced' }, 1], `${name} display, no paint, system Reduce: Calm and the display styles`);
    r = first({ store: { ...nordPaint, ...display }, reduce: true });
    assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-theme-mode'], r.attrs['data-ov-motion'], r.props['--bg-primary'], r.props['--text-primary'], r.props['color-scheme'], r.links.length],
        ['nord', 'dark', 'reduced', K[0], K[6], 'dark', 1], `${name} display, Nord paint, system Reduce: Nord's colours and Calm`);
    r = first({ store: { ...nordPaint, ...display }, reduce: false });
    assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion'], r.props['--bg-primary'], r.links.length], ['nord', undefined, K[0], 0], `${name} display, Nord paint, full motion: Nord, nothing more`);
    r = first({ store: { ...old, ...display }, reduce: false });
    assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion']], ['nord', undefined], `${name} display: an old record's derived Calm is dropped (motion reads Auto)`);
}

// Light and Dark on Auto: the system was light at the last visit and is dark now.
const auto = { ...nord, ov_display: JSON.stringify({ scheme: 'auto', at: NOW - 5000 }) };
s = visit({ ...auto }, { dark: false });
assert.deepStrictEqual([kept(s).a['data-theme'], kept(s).a['data-theme-mode']], ['nord-light', 'light'], 'the light half was painted and kept');
assert.deepStrictEqual([kept(s).o.a['data-theme'], kept(s).o.a['data-theme-mode'], kept(s).o.k[0]], ['nord', 'dark', '#2e3440'], 'with the other half beside it');
r = first({ store: s, dark: true });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-theme-mode'], r.props['--bg-primary'], r.props['color-scheme']], ['nord', 'dark', '#2e3440', 'dark'], 'the dark half in the first frame');
r = first({ store: s, dark: false });
assert.deepStrictEqual([r.attrs['data-theme'], r.props['--bg-primary']], ['nord-light', '#eceff4'], 'and the light one while the system stays light');
s = visit({ ...auto }, { dark: true });
r = first({ store: s, dark: false });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-theme-mode'], r.props['--bg-primary']], ['nord-light', 'light', '#eceff4'], 'dark then, light now: the light half');
s = visit({ ...nord }, { dark: false });
assert.strictEqual(kept(s).o, undefined, 'a scheme set by hand keeps one half');
r = first({ store: s, dark: false });
assert.strictEqual(r.attrs['data-theme'], 'nord', 'and paints it whatever the system says');
// An old record under Auto has no other half: the stale one is not put in force, the loader paints the right one.
const oldAuto = { ...paint({ 'data-theme': 'nord-light', 'data-theme-mode': 'light', 'data-ov-text': '125' }, { f: 1, ts: '1.25' }), ov_display: JSON.stringify({ scheme: 'auto', text: '125' }) };
r = first({ store: oldAuto, dark: true });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-theme-mode'], r.props['--bg-primary'], r.props['color-scheme']], [undefined, undefined, undefined, undefined], 'no stale light half on a dark system');
assert.deepStrictEqual([r.attrs['data-ov-text'], r.props['--ov-text-scale']], ['125', '1.25'], 'the chosen text size still comes in');

// custom-theme-and-ended-season-halves (12-29, the review of #1405 at b5702e1b): theme-first.js told the kept half's mode
// by its data-theme-mode, which the loader never sets for a custom theme without --color-scheme, so after the system went
// from dark to light the first frame kept the custom dark colours. And the other half was painted by the kept half's
// season end (P.u), so a season that ended since came back from o. The record now says the mode it was picked for (m),
// and o carries its own season end (u).
const own = { ov_theme: JSON.stringify({ id: 'my-own', slug: 'my-own', variables: { '--bg-primary': '#101010', '--text-primary': '#eeeeee', '--accent': '#ff0000' }, custom: true, at: NOW - 5000 }),
    ov_display: JSON.stringify({ scheme: 'auto', at: NOW - 5000 }) };
s = visit({ ...own }, { dark: true });
assert.deepStrictEqual([kept(s).a['data-theme'], kept(s).a['data-theme-mode'], kept(s).m], ['my-own', undefined, 'dark'], 'a custom dark half sets no mode; the record says the one it was picked for');
r = first({ store: s, dark: false });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-theme-mode'], r.props['--bg-primary']], ['snowfall', 'light', '#f2f8fb'], 'custom dark then, light now: the light half (Winter\'s, on its days)');
r = first({ store: s, dark: true });
assert.deepStrictEqual([r.attrs['data-theme'], r.props['--bg-primary']], ['my-own', '#101010'], 'and the custom theme while the system stays dark');
s = visit({ ...own }, { dark: false });
r = first({ store: s, dark: true });
assert.deepStrictEqual([r.attrs['data-theme'], r.props['--bg-primary']], ['my-own', '#101010'], 'light then, dark now: the custom theme');
// The other half is Winter's (12-01 to 12-31), the kept one no season's: on 01-03 its colours are left to the loader.
s = visit({ ...own }, { dark: true });
assert.strictEqual(kept(s).o.a['data-ov-season'], 'winter');
r = first({ store: s, dark: false, now: new Date(2027, 0, 3, 12).getTime() });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-season'], r.props['--bg-primary'], r.props['color-scheme']], [undefined, undefined, undefined, undefined], 'an ended season is not painted from the other half');
r = first({ store: s, dark: false, now: new Date(2026, 11, 31, 12).getTime() });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-season']], ['snowfall', 'winter'], 'and is on its last day');

// link-keeps-motion-on-screen (12-29, the review of #1405 at b5702e1b): the record drops a Calm the system decided, and the
// link to another OpenVibe site was made from that record too, so a site on a release before 4.576.0 (no motion line in
// its theme-first.js, only the carried attributes) lost Calm in its first frame. A link is read at once: it carries the
// motion on screen, and this release's theme-first.js still asks the system itself (the link's display says Auto).
const on = {};
s = visit({ ...nord }, { reduce: true, on });
assert.strictEqual(kept(s).a['data-ov-motion'], undefined, 'the record still keeps no derived Calm');
const link = { href: 'https://openvibe.chat/', hasAttribute: () => false, closest() { return this; } };
on.click({ target: link });
const L = JSON.parse(Buffer.from(new URL(link.href).searchParams.get('ov_look'), 'base64').toString('binary'));
assert.deepStrictEqual([L.d.motion, L.p.a['data-theme'], L.p.a['data-ov-motion']], ['auto', 'nord', 'reduced'], 'the link carries the Calm on screen');
const carried = { search: new URL(link.href).search, referrer: 'https://openvibe.network/' };
r = first({ ...carried, reduce: false });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion']], ['nord', undefined], 'this release still asks the system (Auto carried)');
r = first({ ...carried, reduce: true });
assert.deepStrictEqual([r.attrs['data-theme'], r.attrs['data-ov-motion']], ['nord', 'reduced']);

// Contrast, data saver and the rest are only ever set by a choice (the loader derives none from the system): kept as is.
s = visit({ ...nord, ov_display: JSON.stringify({ contrast: 'more', data: 'saver', at: NOW - 5000 }) });
assert.deepStrictEqual([kept(s).a['data-ov-contrast'], kept(s).a['data-ov-data']], ['more', 'saver']);
s = visit({ ...nord });
assert.deepStrictEqual([kept(s).a['data-ov-contrast'], kept(s).a['data-ov-data']], [undefined, undefined], 'and nothing on Auto');

// ── The joined copy (look-boot.js, Chat and Live's legal pages) does the same ──
const { BOOT } = require('../look-boot');
assert.ok(BOOT.includes("matchMedia('(prefers-reduced-motion: reduce)')"), 'look-boot carries the motion line');

// ── The legal and numbers pages start with shell.firstPaint() before the deferred loader ──
const fp = shell.firstPaint();
const heads = {
    'legal.js': require('../legal').page('terms', { id: 'deals', service: 'deals', name: 'OpenVibe.Deals', host: 'openvibe.deals' }),
    'open-stats.js': require('../open-stats').page(null, 30, { id: 'deals', service: 'deals', name: 'OpenVibe.Deals', host: 'openvibe.deals' }),
};
for (const [file, html] of Object.entries(heads)) {
    const head = html.slice(0, html.indexOf('</head>'));
    const at = head.indexOf(fp), loader = head.indexOf('/shared/theme-loader.js');
    assert.ok(at > 0, `${file}: the season sheet, the display styles and theme-first.js in <head>`);
    assert.ok(loader > at, `${file}: before the deferred theme-loader.js`);
    assert.match(head, /<link rel="stylesheet" href="\/shared\/theme-season\.css\?v=[0-9a-f]{12}">/, `${file}: today's look at its hashed address`);
    assert.match(head, /<script src="\/shared\/theme-first\.js\?v=[0-9a-f]{12}"><\/script>/, `${file}: theme-first.js eager, from a file`);
    assert.strictEqual(html.split(fp).length, 2, `${file}: once`);
}

console.log('theme-first-motion: ok');
