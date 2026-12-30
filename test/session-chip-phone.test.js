'use strict';
// The blank view now shows one complete, wrapping settings summary below the composer, not tiles.
const assert = require('assert/strict');
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-session.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'ov-session.css'), 'utf8');
const minified = new (require('clean-css'))().minify(css);
assert.deepEqual(minified.errors, []);
assert.deepEqual(minified.warnings, [], 'desktop and touch both see the complete stylesheet');
assert.ok(!src.includes("el('div', 'ovse-how is-tiles')"), 'no duplicate choice tiles');
assert.match(src, /ctxB\.dataset\.summaryBase = `How it runs:/);
for (const id of ['agent','model','where','setup']) assert.ok(src.includes("id: '"+id+"'"), id+' remains in the explained sheet');
assert.match(css, /\.ovse\.is-blank \.ovse-ctx > span \{[^}]*overflow-wrap: anywhere;[^}]*white-space: normal;/);
assert.match(css, /\.ovse\.is-blank \.ovse-ctx > span :is\(em\), \.ovse\.is-blank \.ovse-ctx > span :is\(i\) \{ display: inline !important;/);
assert.match(src, /m\.setAttribute\('aria-label', label\); m\.title = label;/);
console.log('session chip on a phone: one wrapping summary, every choice stays accessible, stylesheet valid');
