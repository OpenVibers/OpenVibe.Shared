'use strict';
// Codes on a phone (12-12, Codex's phone walk, UI notes 546 and 611: the hello's Runs on tile read "ov-node-0…" and the How
// it runs chip "Cod…", then "One…", for Codes · One model · ov-node-01 at 390 px).
// - The tile's value takes two lines. 4.412.0 added that rule ABOVE a later one with the same selector that set nowrap, so
//   it never applied and this test, which only looked for the words, passed anyway: it now checks the LAST rule wins.
// - The chip's pieces carry their kind; a phone leaves out the agent (its glyph says it), and a chip that says where it
//   runs shows only that.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-session.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'ov-session.css'), 'utf8');

// The cascade: every rule for the tile's value, in order; the last one decides.
const sel = '.ovse-how.is-tiles .ovse-how-t b {';
const rules = [];
for (let i = css.indexOf(sel); i >= 0; i = css.indexOf(sel, i + 1)) rules.push(css.slice(i, css.indexOf('}', i) + 1));
assert.ok(rules.length >= 1, 'the tile value has a rule');
// The base rule (16.5 px, outside the 380 px media query) is the one a 390 px phone gets: it must wrap, and no rule for
// the same selector outside a media query may set nowrap after it.
const base = rules.find((r) => /font-size: 16\.5px/.test(r));
assert.ok(base, 'the base rule is there');
assert.match(base, /white-space: normal;/, `the base rule lets it wrap: ${base}`);
assert.match(base, /overflow-wrap: anywhere;/);
assert.match(base, /-webkit-line-clamp: 2;/);
assert.ok(!rules.some((r) => /white-space: nowrap/.test(r)), 'no rule for the tile value sets nowrap');

// The chip.
assert.match(src, /const pieces = \[\['agent', [^\n]*\['where', p\.where === 'Auto' \? '' : p\.where\], \['works', p\.works\]\]\.filter\(\(\[, w\]\) => w\);/);
assert.match(src, /ctxB\.classList\.toggle\('has-where', pieces\.some\(\(\[k\]\) => k === 'where'\)\);/);
assert.match(src, /span\.append\(el\('em', `ovse-ctx-\$\{k\}\$\{k === 'agent' && pieces\.length > 1 \? ' ovse-ctx-agent' : ''\}`, w\)\);/);
assert.match(css, /@media \(max-width: 430px\) \{ \.ovse-ctx \.ovse-ctx-agent, \.ovse-ctx \.ovse-ctx-agent \+ \.ovse-ctx-sep \{ display: none; \}\n\s+\.ovse-ctx\.has-where em:not\(\.ovse-ctx-where\), \.ovse-ctx\.has-where \.ovse-ctx-sep \{ display: none; \} \}/);
assert.match(src, /ctxB\.setAttribute\('aria-label', `How it runs: \$\{said\.join\(', '\)\}\. Change it`\);/, 'the chip still says all of it aloud');
// 4.420.0 (UI note #639, Codes at 390 px: "ov-…" in 42 px beside the mode tabs): while the chip says where it runs, the chosen
// mode shows its glyph only on a narrow phone; every mode keeps its name for a screen reader.
assert.match(css, /@media \(max-width: 430px\) \{ \.ovse-ctxrow:has\(> \.ovse-ctx\.has-where:not\(\[hidden\]\)\) \.ovse-mode\[aria-checked="true"\] span \{ display: none; \} \}/, 'the chosen mode gives way');
assert.match(src, /m\.setAttribute\('aria-label', label\); m\.title = label;/, 'every mode has its name');
console.log('session chip on a phone: the tile wraps (the last rule wins), the chip shows where it runs');
