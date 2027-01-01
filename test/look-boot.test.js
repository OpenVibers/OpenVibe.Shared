'use strict';
// The look before first paint (4.64.0, plan L42): look-boot's inline script paints what this browser last painted here
// (ov_paint) or what a link from another OpenVibe page carried (?ov_look=), colours only, and leaves an ended season
// to the loader. The Look panel (ov-look.js) offers only themes the loader has, and the navbar opens it in place.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { BOOT, tag, KEYS } = require('../look-boot');

const ROOT = path.join(__dirname, '..');
const NOW = new Date(2026, 10, 5, 12).getTime();

function boot({ store = {}, search = '', referrer = '', season = false } = {}) {
    const attrs = {}; const props = {}; const style = { setProperty: (k, v) => { props[k] = v; } };
    const html = { style, setAttribute: (k, v) => { attrs[k] = String(v); } };
    const links = [], reveal = [];
    const head = { appendChild: (l) => links.push(l) };
    const sandbox = {
        document: { documentElement: html, referrer, head, currentScript: null, getElementById: () => null,
            querySelector: (q) => (season && q.includes('theme-season.css') ? {} : null),
            createElement: () => ({ setAttribute(k, v) { this[k] = v; } }) },
        location: { search },
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        atob: (s) => Buffer.from(s, 'base64').toString('binary'),
        URL, JSON, Date: { now: () => NOW }, String,
        window: {}, addEventListener: (type) => { reveal.push(type); },
    };
    vm.runInNewContext(BOOT, sandbox);
    return { attrs, props, style, links, reveal };
}
const paint = (k, a = {}, extra = {}) => JSON.stringify({ k, a, ts: '', at: NOW - 1000, ...extra });
const nord = ['#2e3440', '#3b4252', '#434c5e', '#4c566a', '#3b4252', '#2e3440', '#eceff4', '#d8dee9', '#a3acbd', '#88c0d0', '#8fbcbb', '#5e81ac'];
const token = (p) => Buffer.from(JSON.stringify({ v: 1, d: {}, da: 0, t: 'nord', ta: NOW, p }), 'binary').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// OpenVibe.Chat's layout reads the colour test out of BOOT by this shape.
assert.ok(/,ok=(\/\^[^\n]*?\$\/i),m=/.test(BOOT), 'BOOT keeps ",ok=/…/i,m="');
// ── The order is theme-loader's own ──
const loader = fs.readFileSync(path.join(ROOT, 'theme-loader.js'), 'utf8');
assert.ok(KEYS.length > 20 && KEYS[0] === '--bg-primary', 'the token order comes from theme-loader.js');
assert.ok(loader.includes(`const THEME_KEYS = ${JSON.stringify(KEYS).replace(/"/g, "'").replace(/,/g, ', ')}`) || KEYS.every((k) => loader.includes(`'${k}'`)), 'every key is the loader\'s');
// 12-29: 2,850, it is theme-first.js's own code (the canvas as the loader writes it, the display styles, the season's sheet,
// theme-loader.js's view-transition guard); 3,030 with the system's reduced motion in the first frame; 3,470 when what the
// system decided is asked again (motion on Auto, Light or Dark on Auto; test/theme-first-motion.test.js). 01-01: 3,777 with
// Live mode's cover in the first frame (#1518: your own choice read apart from a carried look's, a first visit held).
assert.ok(BOOT.length < 3850, `small enough to inline (${BOOT.length} chars)`);

// ── Paints what this browser last painted here ──
let r = boot({ store: { ov_paint: paint(nord, { 'data-theme': 'nord', 'data-theme-mode': 'dark', 'data-ov-motion': 'reduced' }), ov_display: JSON.stringify({ motion: 'reduced' }) } });
assert.strictEqual(r.props['--bg-primary'], '#2e3440');
assert.strictEqual(r.props[KEYS[9]], '#88c0d0');
assert.strictEqual(r.attrs['data-theme'], 'nord');
assert.strictEqual(r.attrs['data-ov-motion'], 'reduced', 'a chosen Calm before first paint');
assert.strictEqual(r.props.background, 'var(--bg-primary, #2e3440)', 'the page background as theme-loader writes it, so nothing flashes and nothing is written again');
assert.strictEqual(r.props['color-scheme'], 'dark');
assert.strictEqual(r.links.length, 1, 'Calm brings the display styles in');
assert.deepStrictEqual([r.links[0].id, r.links[0].rel, r.links[0].blocking, /^\/shared\/theme-loader\.css(\?v=[0-9a-f]{12})?$/.test(r.links[0].href)], ['ov-display-css', 'stylesheet', 'render', true], 'as a stylesheet that holds the first paint');

// ── A look made from no choice is the season sheet's, where the page links it ──
r = boot({ store: { ov_paint: paint(nord, { 'data-theme': 'vibe' }, { f: 0 }) }, season: true });
assert.deepStrictEqual([Object.keys(r.props).length, Object.keys(r.attrs).length], [0, 0], 'theme-season.css says it');
r = boot({ store: { ov_paint: paint(nord, { 'data-theme': 'vibe' }, { f: 0 }) } });
assert.strictEqual(r.props['--bg-primary'], '#2e3440', 'a page without the sheet still paints it');

// ── Nothing kept: nothing painted, nothing thrown; a view transition's promises are still handled ──
r = boot();
assert.deepStrictEqual(r.reveal, ['pagereveal'], 'theme-loader.js\'s guard, before it loads');
assert.deepStrictEqual([Object.keys(r.props).length, Object.keys(r.attrs).length], [0, 0]);
r = boot({ store: { ov_paint: '{not json' } });
assert.strictEqual(Object.keys(r.props).length, 0, 'a broken record is ignored');

// ── A season whose dates are over is left for the loader ──
r = boot({ store: { ov_paint: paint(nord, { 'data-ov-season': 'halloween', 'data-theme': 'halloween', 'data-ov-text': '125' }, { u: NOW - 1, ts: '1.25' }) } });
assert.deepStrictEqual(Object.keys(r.props), ['--ov-text-scale'], 'its colours are left; the text size stays, so nothing moves');
assert.deepStrictEqual(r.attrs, { 'data-ov-text': '125' });
r = boot({ store: { ov_paint: paint(nord, { 'data-ov-season': 'halloween' }, { u: NOW + 86400000 }) } });
assert.strictEqual(r.attrs['data-ov-season'], 'halloween', 'a running season paints');

// ── Only colours and known attributes pass ──
const bad = nord.slice(); bad[0] = 'url(https://evil.example/x.png)'; bad[6] = 'expression(alert(1))';
r = boot({ store: { ov_paint: paint(bad, { 'data-theme': 'x"><script>', onload: 'alert(1)', 'data-ov-text': 'lg' }) } });
assert.ok(!('--bg-primary' in r.props) && !r.props.background && !r.props.color, 'url() and expression() never reach the page');
assert.strictEqual(r.props['--bg-secondary'], '#3b4252', 'the colours beside them do');
assert.ok(!('data-theme' in r.attrs) && !('onload' in r.attrs), 'odd attributes and odd values are dropped');
assert.strictEqual(r.attrs['data-ov-text'], 'lg');

// ── A link from another OpenVibe page wins; from anywhere else it is ignored ──
const arriving = token({ k: ['#101010'].concat(nord.slice(1)), a: { 'data-theme': 'midnight' } });
r = boot({ store: { ov_paint: paint(nord, { 'data-theme': 'nord' }) }, search: `?tab=x&ov_look=${arriving}`, referrer: 'https://openvibe.network/themes' });
assert.deepStrictEqual([r.props['--bg-primary'], r.attrs['data-theme']], ['#101010', 'midnight'], 'the carried look paints first');
r = boot({ store: { ov_paint: paint(nord, { 'data-theme': 'nord' }) }, search: `?ov_look=${arriving}`, referrer: 'https://evil.example/' });
assert.deepStrictEqual([r.props['--bg-primary'], r.attrs['data-theme']], ['#2e3440', 'nord'], 'a link from elsewhere cannot set the look');
r = boot({ store: {}, search: `?ov_look=${arriving}`, referrer: 'https://openvibe.network.evil.example/' });
assert.strictEqual(Object.keys(r.props).length, 0, 'a look-alike host is elsewhere');

// ── The tag ──
assert.ok(tag().startsWith('<script>(function () {') && tag().endsWith('</script>'));
assert.ok(tag({ nonce: 'abc123' }).startsWith('<script nonce="abc123">'));
assert.ok(!tag({ nonce: '"><x' }).includes('"><x'), 'a nonce cannot break out of its attribute');

// ── The Look panel offers only real themes, and the navbar opens it in place ──
const sandbox = { window: { location: { href: 'https://openvibe.live/@goosely?tab=clips&ov_look=abc&ov-try=old#chat' } }, URL };
sandbox.window.window = sandbox.window;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'ov-look.js'), 'utf8'), sandbox);
const { PICKS } = sandbox.window.OVLook;
assert.ok(PICKS.length >= 8 && PICKS.every(([id]) => /^[a-z-]+$/.test(id)), 'picks are theme ids');
const loaderTheme = (id) => loader.includes(`\n        '${id}': ['`);
assert.ok(PICKS.every(([id]) => loaderTheme(id)), `every pick is one of theme-loader's themes: ${PICKS.filter(([id]) => !loaderTheme(id)).map(([id]) => id)}`);
assert.ok(!fs.readFileSync(path.join(__dirname, '..', 'ov-look.js'), 'utf8').split('\n').some((l) => !/^\s*(\/\*\*|\*)/.test(l) && /[^\x00-\x7f]/.test(l)), 'its text is ASCII (escapes), so a server without a charset still shows it right');
const nav = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
assert.ok(/data-ov-look-open/.test(nav) && nav.includes("siblingV('ov-look.js')"), 'the navbar loads the panel from beside itself');
assert.ok(!nav.includes('openvibe.network/themes"'), 'the menu no longer sends people to another site to change their look');
assert.ok(require('../files').BROWSER.includes('ov-look.js'), 'served');
// Share (4.67.0): this page in that theme, for anyone; the tried theme's own bar offers Use it / Stop.
const shared = new URL(sandbox.window.OVLook.shareLink('nord'));
assert.deepStrictEqual([shared.origin + shared.pathname, shared.searchParams.get('tab'), shared.searchParams.get('ov-try'), shared.searchParams.has('ov_look'), shared.hash], ['https://openvibe.live/@goosely', 'clips', 'nord', false, ''], 'the page, its own query, the theme to try; never a carried look or an anchor');
const lookSrc = fs.readFileSync(path.join(__dirname, '..', 'ov-look.js'), 'utf8');
assert.match(lookSrc, /L\.THEMES\[shareId\] \? \[el\('button'/, 'Share only for a built-in theme (custom colours cannot ride a link)');

console.log(`look boot: paints ov_paint or a carried look before first paint (${BOOT.length} chars), colours only, ended seasons left; the Look panel's ${PICKS.length} picks are real themes`);
