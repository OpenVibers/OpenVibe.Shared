'use strict';
// The theme catalog and the browser loader's copy of it must agree, every theme must define a
// complete token set once defaults are merged, and the default is the blue Vibe.
const assert = require('assert');
const { execFileSync } = require('child_process');
const path = require('path');
const { BUILTIN_THEMES, DEFAULT_THEME, DEFAULT_VARS } = require('../builtin-themes');
const { CSS_VARIABLES } = (() => { try { return require('../theme-sync'); } catch { return { CSS_VARIABLES: null }; } })();

// 1. Loader copy is generated from the catalog and not stale.
execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'build-theme-loader.js'), '--check'], { stdio: 'pipe' });

// 2. Default and the three themes this round is about.
assert.strictEqual(DEFAULT_THEME.id, 'vibe');
const by = Object.fromEntries(BUILTIN_THEMES.map((t) => [t.id, t]));
assert.ok(by['violet-hour'], 'the original violet look is kept as Violet Hour');
assert.strictEqual(by['violet-hour'].variables['--accent'], '#8b5cf6');
assert.notStrictEqual(by.vibe.variables['--accent'], by.arctic.variables['--accent'], 'Vibe and Arctic are different blues');
assert.notStrictEqual(by.vibe.variables['--bg-primary'], by.arctic.variables['--bg-primary']);

// 3. Slugs unique, every theme complete after defaults.
const REQUIRED = CSS_VARIABLES || Object.keys(DEFAULT_VARS);
const seen = new Set();
for (const t of BUILTIN_THEMES) {
    assert.ok(!seen.has(t.id), `duplicate theme id ${t.id}`);
    seen.add(t.id);
    const merged = { ...DEFAULT_VARS, ...t.variables };
    for (const k of REQUIRED) assert.ok(merged[k], `${t.id} is missing ${k}`);
    for (const [k, v] of Object.entries(t.variables)) {
        assert.ok(k.startsWith('--'), `${t.id}: ${k} is not a CSS variable`);
        assert.ok(!/url\(|expression|javascript:|var\(/i.test(String(v)), `${t.id}: ${k} has a dangerous value`);
    }
}

// 4. Loader: full sets and stale-token clearing are present.
const loader = require('fs').readFileSync(path.join(__dirname, '..', 'theme-loader.js'), 'utf8');
// The loader writes rows of values against one list of names and expands them at load: run it and compare.
const vm = require('vm');
const sandbox = { document: { documentElement: { style: { setProperty() {}, removeProperty() {} }, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {} }, readyState: 'complete', cookie: '', head: null, querySelector: () => null, getElementById: () => null, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hostname: 'openvibe.live', protocol: 'https:' }, getComputedStyle: () => ({ getPropertyValue: () => '' }),
    fetch: () => Promise.resolve({ ok: false }), CustomEvent: class {}, addEventListener() {}, dispatchEvent() {}, setTimeout() {}, URL, JSON, Object, String, Number, Math, Array, Promise, Error, Date };
sandbox.window = sandbox;
vm.runInNewContext(loader, sandbox);
const LT = sandbox.OpenVibeThemeLoader.THEMES;
assert.ok(LT['violet-hour'], 'loader knows Violet Hour');
for (const t of BUILTIN_THEMES) {
    const want = { ...DEFAULT_VARS, ...t.variables };
    for (const k of Object.keys(want)) assert.strictEqual(LT[t.id][k], String(want[k]), `loader's ${t.id} carries ${k} as the catalog has it`);
}
assert.ok(LT.arctic['--success'], 'loader entries carry the full token set');
// 62,000 since 4.64.0: the look travels between sites (?ov_look=) and every copy is dated; brotli 15.45 KB (was 15.41) (2026-10-31).
// 63,500 since 4.111.1 (2026-11-05): the FAVICON block draws the Pair (about 1.2 KB raw) instead of the retired ring.
// 66,500 since 4.183.0 (2026-11-10): motion has four choices, --ov-move, and Calm paces endless loops (about 2.9 KB raw).
// 67,600 since 4.186.0 (2026-11-10): a control nobody styled wears the theme (three rules, about 0.9 KB raw with their note).
// 75,000 since 4.248.0 (2026-11-14): every time in the reader's own zone and clock (time.format, <time data-ov-time>,
// the clock and tz settings; about 7 KB raw with its notes; the owner: "show the time based on the users computer").
// 75,500 since 4.322.0 (2026-11-19): fewer forced layouts (the browser UI on the next frame; paceLoops skips listing every
// animation when nothing is calm), about 0.2 KB.
// 76,000 since 4.346.0 (2026-11-28): a view transition's promises handled on arrival (pagereveal), about 0.4 KB.
// 76,200 (4.354.0, 11-29: the colour reads wait for the frame to end; was 76,000).
// 76,700 (4.369.0, 12-06: a crawler is not asked for an account's look, about 0.3 KB; was 76,200).
// 77,400 (4.381.0, 12-09: the served tab icon keeps its fetchable address and the theme's tile is a second icon, about
// 0.6 KB with its note; was 76,700).
// 77,600 (4.432.0, 12-13: --text, --muted and --surface follow the theme on 19 sites, in the alias style, about 0.2 KB;
// was 77,400).
// 77,950 (4.439.0, 12-15: the theme-preview bar in the page's flow after the navbar, measured 77,912; was 77,600).
// 79,900 (4.441.0, 12-15: endless animations off screen pause, measured 79,812).
// 82,900 (4.442.0, 12-15: the try bar in the navbar's middle or floating above what is fixed at the bottom, measured 82,765).
// 79900 (4.460.0, 12-16: the try bar moved into theme-try.js, loaded only while trying; measured 78,973; was 85,200).
// 12-29: what is counted is what a visitor gets (minify.js, as /shared sends it), not the source with its notes: shaving words off
// comments to fit 79,900 characters bought nobody anything. 47,600 sent (measured 47,302; 4.573.0: 47,020; 4.459.0: 52,224).
// 48,100 (12-29: the kept look holds no motion or Light/Dark half the system decided, and keeps the other half under Auto;
// measured 47,973, was 47,523).
// 48,600 (12-30: New Year, a season of two days in winter's colours that may run past winter's end; measured 48,310, was 47,973).
// 49,300 (01-01: live mode, the cover kept with the display settings and on before the first paint; measured 49,020, was 48,310).
// 49,600 (01-02: a date in the reader's zone keeps the glyph beside it, and a long form of it; measured 49,428, was 49,300).
require('../minify').minifyJs(loader).then((sent) => assert.ok(sent.length < 49600, `theme-loader.js stays small for first paint (${sent.length} characters sent)`));
assert.ok(loader.includes('KNOWN_PROPS'), 'loader clears tokens the new theme does not set');

// 5. Derived tokens: text on the accent always reads, on every theme.
const { contrast, hexToRgb } = require('../builtin-themes');
for (const t of BUILTIN_THEMES) {
    const v = t.variables;
    assert.ok(v['--on-accent'] && v['--accent-rgb'] && v['--accent-glow'] && v['--color-scheme'], `${t.id} lacks derived tokens`);
    assert.ok(contrast(hexToRgb(v['--on-accent']), hexToRgb(v['--accent'])) >= 3, `${t.id}: --on-accent does not read on --accent`);
    assert.strictEqual(v['--color-scheme'], t.mode === 'light' ? 'light' : 'dark');
}
// 6. Text reads at 4.5:1 (WCAG AA) on every surface: muted and secondary text in every theme, and in the light themes
//    the accents too, which sites use for links and eyebrows (axe failed 50-155 nodes per home in light themes before
//    2026-10-22). Dark themes keep their accents exactly as designed.
const { TEXT_TOKENS, SURFACES } = require('../builtin-themes');
for (const t of BUILTIN_THEMES) {
    const v = t.variables;
    const surfaces = SURFACES.map((k) => hexToRgb(v[k])).filter(Boolean);
    for (const k of TEXT_TOKENS[t.mode === 'light' ? 'light' : 'dark']) {
        if (!v[k]) continue;
        const worst = Math.min(...surfaces.map((b) => contrast(hexToRgb(v[k]), b)));
        assert.ok(worst >= 4.5, `${t.id}: ${k} ${v[k]} reads at ${worst.toFixed(2)}:1 on its darkest/lightest surface`);
    }
}
// 7. Each status colour has a -text twin that reads at 4.5:1 on every surface.
const { STATUS_TOKENS } = require('../builtin-themes');
for (const t of BUILTIN_THEMES) {
    // What a page carries: the default theme's values under the theme's own (theme-loader merges them that way).
    const v = { ...DEFAULT_VARS, ...t.variables };
    const surfaces = SURFACES.map((k) => hexToRgb(t.variables[k] || v[k])).filter(Boolean);
    for (const k of STATUS_TOKENS) {
        if (!v[k]) continue;
        assert.ok(v[`${k}-text`], `${t.id}: ${k} has no -text twin`);
        const worst = Math.min(...surfaces.map((b) => contrast(hexToRgb(v[`${k}-text`]), b)));
        assert.ok(worst >= 4.5, `${t.id}: ${k}-text ${v[`${k}-text`]} reads at ${worst.toFixed(2)}:1`);
    }
}
const snow = BUILTIN_THEMES.find((t) => t.id === 'snow');
assert.ok(snow && snow.variables['--success-text'] && snow.variables['--success-text'] !== DEFAULT_VARS['--success'], 'snow carries Vibe\'s green, too light for text there, so its twin is darker');
assert.strictEqual(BUILTIN_THEMES.find((t) => t.id === 'vibe').variables['--accent'], '#3b82f6', 'the default blue is untouched');

console.log('theme parity: all checks passed');
