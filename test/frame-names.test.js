'use strict';
// One name for the Frame on every layer (the owner, 2026-09-24: "the OpenVibe Frame", never "chrome"; renaming only
// one surface "looks like ignoring him"). frame.NAMES holds the current names and the old ones kept as compatibility
// aliases; this file holds the package to it: the browser globals the navbar and footer really set, the key they save
// under, the route they ask, the package's subpaths and files, the README's table, and no old name anywhere else.
//   node test/frame-names.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const { NAMES } = require('../frame');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ── The record itself ────────────────────────────────────────────────────────────
assert.ok(NAMES && Object.isFrozen(NAMES) && Object.isFrozen(NAMES.aliases), 'frame.NAMES is exported and frozen');
assert.strictEqual(NAMES.term, 'OpenVibe Frame');
assert.strictEqual(NAMES.module, 'openvibe-shared/frame');
assert.ok(require('../package.json').exports['./' + NAMES.module.split('/')[1]], 'the module name is a real subpath');
for (const a of NAMES.aliases) {
    assert.ok(Object.isFrozen(a), `${a.old}: frozen`);
    for (const k of ['layer', 'old', 'current', 'owner', 'since', 'why']) assert.ok(a[k], `${a.old}: has ${k}`);
    assert.ok(a.until || a.removed, `${a.old}: says when it goes`);
    assert.ok(!/frame/i.test(a.old) && /frame/i.test(a.current), `${a.old}: an old name points at a Frame name`);
}
const liveGlobals = NAMES.aliases.filter(a => a.layer === 'global' && !a.removed);
assert.deepStrictEqual(liveGlobals.map(a => a.current), liveGlobals.map(() => NAMES.global));

// ── The globals, key and route the browser files really use ─────────────────────
// navbar.js and footer.js each carry the same Frame data block; whichever loads first defines it for both.
function frameBlock(file) {
    const m = read(file).match(/\n( {4}const OVFrame = [\s\S]*?\n {4}\}\)\(\)\);)/);
    assert.ok(m, `${file}: has the Frame data block`);
    return m[1];
}
function run(blocks, root = {}) {
    const box = { root, out: [] };
    vm.runInNewContext(blocks.map(b => `out.push((function () { ${b}; return OVFrame; })());`).join('\n'), box);
    return box;
}
for (const file of ['navbar.js', 'footer.js']) {
    const block = frameBlock(file);
    assert.ok(block.includes(`'${NAMES.storage}'`), `${file}: saves under ${NAMES.storage}`);
    assert.ok(block.includes(`'${NAMES.api}?host=`), `${file}: asks ${NAMES.api}`);
    const { root, out } = run([block]);
    assert.deepStrictEqual(Object.keys(root).sort(), [NAMES.global, ...liveGlobals.map(a => a.old)].sort(),
        `${file}: sets exactly the Frame global and its listed aliases, nothing else`);
    assert.strictEqual(typeof root[NAMES.global].get, 'function');
    for (const a of liveGlobals) assert.strictEqual(root[a.old], root[NAMES.global], `${file}: ${a.old} is the same object`);
    assert.strictEqual(out[0], root[NAMES.global]);
    // A page that already has an older release's object (only the old global) keeps that one.
    const old = { get() { return null; }, refresh() { return Promise.resolve(null); } };
    for (const a of liveGlobals) assert.strictEqual(run([block], { [a.old]: old }).out[0], old, `${file}: reuses an existing ${a.old}`);
}
{
    const { root, out } = run([frameBlock('navbar.js'), frameBlock('footer.js')]);
    assert.strictEqual(out[0], out[1], 'the footer reuses the navbar\'s Frame object');
    assert.strictEqual(root[NAMES.global], out[0]);
}

// ── The package's surface: no subpath, bin or served file is named "chrome" ──────
const pkg = require('../package.json');
for (const k of [...Object.keys(pkg.exports), ...Object.keys(pkg.bin || {})]) assert.ok(!/chrome/i.test(k), `package subpath/bin ${k}`);
for (const f of require('../files').BROWSER || []) assert.ok(!/chrome/i.test(f), `served file ${f}`);
for (const f of fs.readdirSync(ROOT)) assert.ok(!/chrome/i.test(f), `package file ${f}`);

// ── The README documents every alias, in its own section ─────────────────────────
const readme = read('README.md');
const sec = readme.match(/\n### Frame names and old aliases\n([\s\S]*?)(?=\n##)/);
assert.ok(sec, 'README has "Frame names and old aliases"');
for (const v of [NAMES.module, NAMES.global, NAMES.storage, NAMES.api, NAMES.sdk]) assert.ok(sec[1].includes(v), `README names ${v}`);
for (const a of NAMES.aliases) {
    const row = sec[1].split('\n').find(l => l.startsWith('| `') && l.includes(a.old));
    assert.ok(row, `README lists ${a.old}`);
    assert.ok(row.includes(a.current), `README: ${a.old} says to use ${a.current}`);
}

// ── No old name anywhere else ────────────────────────────────────────────────────
// Old Frame names: every listed alias, and the shapes a rename tends to leave behind. "Chrome" the browser (capital C,
// CHROME_BIN, *-chrome tests) is not the Frame and is not matched.
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const PROSE = /\b(?:the|shared|site's|our|Frame) chrome\b/g;
const OLD = new RegExp([...NAMES.aliases.map(a => esc(a.old)), 'chrome[-_]?ssr', 'chromeSsr', 'ChromeSSR', 'ov_chrome', 'chrome_(?:cache|hits)',
    'mountChrome', 'chromeTags', 'OVChrome', PROSE.source].join('|'), 'g');
// The floating players (mini.js, overlay.js, ov-float*.js and their tests) call their own controls, ov-float-ui.js, "the
// shared chrome" (#981): a window's chrome, not the Frame. There only the prose is let through; every Frame alias and
// identifier above is still an old name.
const FLOAT_UI = (f) => /^(?:test\/)?(?:mini|overlay|ov-float)[.-]/.test(f);
const oldName = (rel, line) => {
    OLD.lastIndex = 0;
    return OLD.test(FLOAT_UI(rel) ? line.replace(PROSE, '') : line);
};
assert.ok(!oldName('mini.js', ' * through openvibe-shared/ov-float.js and the one shared chrome, openvibe-shared/ov-float-ui.js'), 'a floating player\'s own chrome is not the Frame');
assert.ok(oldName('mini.js', 'root.OpenVibeChrome = x; // the shared chrome'), 'a Frame alias in a floating player is still an old name');
assert.ok(oldName('navbar.js', '// the shared chrome draws it'), '"the shared chrome" anywhere else is the Frame\'s old name');
// Records of what was: the changelog, decision records and dated reviews keep the names of their day.
const HISTORY = (f) => f === 'CHANGELOG.md' || f.startsWith('docs/adr/') || f === 'docs/divergence-2026-09-22.md' || f === 'docs/migration-plan.md';
const ALIAS_LINE = '    const OVFrame = root.OpenVibeFrame || root.OpenVibeChrome || (root.OpenVibeFrame = root.OpenVibeChrome = (function () {';
const frameSrc = read('frame.js');
const namesBlock = frameSrc.slice(frameSrc.indexOf('const NAMES = '), frameSrc.indexOf('\n});\n', frameSrc.indexOf('const NAMES = ')));
const allowed = {
    'navbar.js': (line) => line === ALIAS_LINE,
    'footer.js': (line) => line === ALIAS_LINE,
    'frame.js': (line) => namesBlock.includes(line) || /^\/\/ .*\(Formerly openvibe-shared\/chrome-ssr; the alias was removed in 2\.0\.0\.\)$/.test(line),
    'README.md': (line) => sec[1].includes(line),
    'test/frame.test.js': (line) => line.includes("require('../chrome-ssr')"),
    'test/frame-names.test.js': () => true,
};
const SKIP_DIRS = new Set(['node_modules', '.git', 'glyph-fonts', 'icons', 'social']);
const TEXT = /\.(?:js|mjs|cjs|css|md|json|html|txt|yml|yaml)$/;
const found = [];
(function walk(dir) {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(rel); continue; }
        if (!TEXT.test(e.name) || rel === 'package-lock.json' || HISTORY(rel)) continue;
        read(rel).split('\n').forEach((line, i) => {
            if (oldName(rel, line) && !(allowed[rel] && allowed[rel](line))) found.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
        });
    }
})('');
assert.deepStrictEqual(found, [], 'an old Frame name outside frame.NAMES and the README\'s alias table');

console.log(`frame-names: one Frame name on ${['module', 'global', 'storage', 'api', 'sdk'].length} layers; ${NAMES.aliases.length} documented aliases, none elsewhere`);
