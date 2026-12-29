'use strict';
// Reduced motion from the first frame, and the legal and numbers pages in the right colours (12-29, the reviews of #1398):
//   - theme-first.js returned early for a look from no choice (f: 0) and did nothing on a first visit, so a person whose
//     system asks for less motion saw the full animation until the deferred theme-loader.js set data-ov-motion=reduced.
//     Now it sets it itself, as the loader derives it; a kept or carried choice (Full, Off, Calm) still wins.
//   - legal.js and open-stats.js drew their own <head> with only the deferred loader, so their pages painted the
//     default colours first. Both now start with shell.firstPaint().
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const shell = require('../shell');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'theme-first.js'), 'utf8');
const NOW = new Date(2026, 11, 29, 12).getTime();
const K = Array.from({ length: 12 }, (_, i) => `#${String(i).repeat(6)}`);

/** theme-first.js as a browser runs it, with the system's motion setting `reduce` (undefined: no matchMedia at all). */
function first({ store = {}, reduce, season = true, display = false } = {}) {
    const attrs = {}, props = {}, links = [];
    const html = { style: { setProperty: (k, v) => { props[k] = v; } }, setAttribute: (k, v) => { attrs[k] = String(v); } };
    const win = { addEventListener() {} };
    const sandbox = {
        document: { documentElement: html, referrer: '', head: { appendChild: (l) => links.push(l) }, currentScript: null,
            getElementById: (id) => (display && id === 'ov-display-css' ? {} : null),
            querySelector: (q) => (season && q.includes('theme-season.css') ? {} : null),
            createElement: () => ({ setAttribute(k, v) { this[k] = v; } }) },
        location: { search: '' },
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        URL, JSON, Date: { now: () => NOW }, String, addEventListener() {},
    };
    if (reduce !== undefined) {
        win.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' && reduce });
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
