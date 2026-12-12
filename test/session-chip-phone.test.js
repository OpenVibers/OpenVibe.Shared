'use strict';
// Codes on a phone (12-12, Codex's phone walk, UI note 546: the hello's Runs on tile read "ov-node…" and the How it runs
// chip "Cod…" for Codes · ov-node-01 at 390 px): a tile's value takes two lines before it is cut; the chip's parts are
// pieces, and a phone leaves out the agent's name (its glyph says it) so where it runs shows.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-session.js'), 'utf8');
assert.match(src, /said\.forEach\(\(w, i\) => \{ if \(i\) span\.append\(el\('i', 'ovse-ctx-sep', ' · '\)\); span\.append\(el\('em', i === 0 && said\.length > 1 \? 'ovse-ctx-agent' : '', w\)\); \}\);/);
assert.match(src, /@media \(max-width: 430px\) \{ \.ovse-ctx \.ovse-ctx-agent, \.ovse-ctx \.ovse-ctx-agent \+ \.ovse-ctx-sep \{ display: none; \} \}/);
assert.match(src, /\.ovse-how\.is-tiles \.ovse-how-t b \{ max-width: none; white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2;/);
console.log('session chip on a phone: the tile wraps, the chip shows where it runs');
