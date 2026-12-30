'use strict';
// Plan 46 (12-23): a new Shared release must not lazy-load a sibling an edge cached before it. A sibling goes by its
// content hash only when the file that loads it names it in a table scripts/sibling-revs.js refreshes at each release.
// This test closes that loop: (1) every hash table in a browser file is one the release refreshes (OVFloat.ui's was not,
// and kept a sheet two releases old), (2) every browser file a script names is in its table, or on the short list of
// loads not yet moved (which may only shrink), and (3) the footer's devblog card really asks for the current bytes.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const files = require('../files');
const { hashAsset } = require('../assets');
const { FILES, OWN, table } = require('../scripts/sibling-revs');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SERVED = new Set([...files.BROWSER, ...files.STYLES, ...(files.FONTS || [])]);
const SCRIPTS = files.BROWSER.filter((f) => f.endsWith('.js'));

// Tables refreshed elsewhere: navbar.js's own two (this script and NAV_ICONS_REV's), and ov-glyphs.js, which
// scripts/build-glyphs.js writes whole.
const ELSEWHERE = { 'navbar.js': ['SIBLING_REV', 'NAV_ICONS_REV'], 'ov-glyphs.js': ['CSS_REV', 'BRANDS_REV'] };
// (1) No hash table the release forgets.
for (const f of SCRIPTS) {
    for (const [, name] of read(f).matchAll(/^\s*const ([A-Z_]*_REV) = [{']/gm)) {
        const kept = (OWN[f] && OWN[f].name === name) || (ELSEWHERE[f] || []).includes(name);
        assert.ok(kept, `${f}'s ${name} is refreshed by no release: add it to OWN in scripts/sibling-revs.js`);
    }
}

// (2) What each script names beside itself. Comments are not loads.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(])\/\/[^\n]*/g, '$1');
// Scripts whose sibling() is the navbar's (navbar.js hands them siblingV): its SIBLING_REV is their table.
const VIA_NAVBAR = new Set(['navbar.js', 'search.js', 'ov-session.js', 'ov-run.js']);
const tableOf = (f) => new Set([...(OWN[f] ? OWN[f].files : []), ...(VIA_NAVBAR.has(f) ? FILES : []),
    ...(f === 'navbar.js' ? ['nav-icons.js'] : []), ...(f === 'ov-glyphs.js' ? ['brands.js', 'ov-glyphs.css'] : [])]);
// The service worker is registered at a fixed address on purpose (a new address would be a second worker); its own
// list of names is what it may cache, not what it loads.
const NOT_LOADS = new Set(['openvibe-sw.js']);
// Loads not yet by their own hash (12-23). Some ride their loader's query (a new address only when the loader itself
// changes), some carry none. Each is a later slice; this list may only shrink.
const NOT_YET = {
    'dock-code.js': ['agent-session.js', 'ov-window.js'],
    'ov-labels.js': ['ov-gate.js'],
    'ov-forms.js': ['ov-forms.css'],
    'ov-upload.js': ['ov-upload.css'],
    'ov-locker.js': ['ov-locker-core.js', 'ov-locker.css'],
    'ov-share.js': ['brands.js', 'ov-locker.js', 'ov-qr.js', 'ov-share.css'],
    'messages.js': ['ov-linkcard.js'],
    'island.js': ['ov-icons.js'],
    'ov-home.js': ['items.css', 'items.js', 'ov-composer.js'],
    'web-runtime.js': ['route-transition.js'],
    'kit-web.js': ['ov-share.css', 'ov-share.js', 'surfaces.js'],
    'agent-session.js': ['agent-session.css', 'ov-composer.js'],
};
const open = {};
for (const f of SCRIPTS.filter((n) => !NOT_LOADS.has(n))) {
    const table = tableOf(f);
    const named = new Set([...code(read(f)).matchAll(/['"`/]([a-z0-9-]+\.(?:js|css|woff2))(?=['"`?$])/g)].map((m) => m[1]));
    const left = [...named].filter((n) => n !== f && SERVED.has(n) && !NOT_LOADS.has(n) && !table.has(n)).sort();
    if (left.length) open[f] = left;
}
for (const [f, left] of Object.entries(open)) {
    const known = new Set(NOT_YET[f] || []);
    for (const n of left) assert.ok(known.has(n), `${f} loads ${n} without its content hash: name it in ${f}'s table in scripts/sibling-revs.js`);
}
for (const [f, known] of Object.entries(NOT_YET)) {
    for (const n of known) assert.ok((open[f] || []).includes(n), `${f} now loads ${n} by hash: take it off NOT_YET`);
}

// A table only helps when the load reads it: the Dock asks through siblingRev(), never a bare sibling('file').
const dock = code(read('dock.js'));
assert.deepStrictEqual(dock.match(/[^V\w]sibling\('[a-z0-9-]+\.(?:js|css)'\)/g), null, 'the Dock loads every named sibling by its hash (siblingRev)');
assert.ok(dock.includes("const siblingRev = (name) => sibling(name) + (DOCK_REV[name] ? `?v=${DOCK_REV[name]}` : '');"), 'siblingRev adds DOCK_REV');

// (3) The footer's devblog card asks for devblog.js and devblog.css by their current bytes, on the site's own host.
// The hashes are the release's to write (#1056): a pull request leaves shipped.js's CSS_REV line alone, so between two
// releases it may name older bytes. Only a tag is served, so the card is tested as the release writes shipped.js: its
// CSS_REV line made by scripts/sibling-revs.js from OWN, run for real.
const SHIPPED = path.join(ROOT, 'shipped.js');
const released = table(OWN['shipped.js'].name, OWN['shipped.js'].files).trimStart();
const shippedSrc = read('shipped.js').replace(/^( *)const CSS_REV = \{[^\n]*\};$/m, (m, indent) => indent + released);
assert.ok(shippedSrc.includes(released), 'shipped.js keeps the CSS_REV line a release rewrites');
const { window, document } = parseHTML('<!doctype html><html><head><script src="https://live.example/shared/shipped.js?v=0123456789ab"></script></head><body><div id="s"></div></body></html>');
globalThis.window = window; globalThis.document = document; globalThis.location = new URL('https://live.example/');
globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
const Module = require('module');
const shippedMod = new Module(SHIPPED, module); shippedMod.filename = SHIPPED; shippedMod.paths = Module._nodeModulePaths(ROOT);
shippedMod._compile(shippedSrc, SHIPPED);
const shipped = shippedMod.exports;
shipped.render(document.getElementById('s'), { entries: [], latest_devblog: { title: 'A post', url: 'https://openvibe.blog/@openvibe/a-post' } }, {});
const js = [...document.querySelectorAll('script')].map((s) => s.getAttribute('src')).find((s) => /devblog\.js/.test(s));
const css = [...document.querySelectorAll('link')].map((l) => l.getAttribute('href')).find((h) => /devblog\.css/.test(h));
assert.strictEqual(js, `https://live.example/shared/devblog.js?v=${hashAsset(fs.readFileSync(path.join(ROOT, 'devblog.js')))}`, 'devblog.js by its content hash');
assert.strictEqual(css, `https://live.example/shared/devblog.css?v=${hashAsset(fs.readFileSync(path.join(ROOT, 'devblog.css')))}`, 'devblog.css by its content hash');

console.log(`sibling closure: every hash table is refreshed by a release; ${Object.values(NOT_YET).flat().length} loads are left to move`);
