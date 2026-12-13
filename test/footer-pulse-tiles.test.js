'use strict';
// 4.390.0 (the owner, 12-10, a screenshot of Live's footer: the open "online" box's tiles "look fucked up … not using
// full space", and the today line should "align nicely when there is space for it").
//   - open, the tiles fill the row (auto-fit: no empty columns kept) and each is a small card: its mark on the left, the
//     number large, what it counts and its detail on their own lines (two at most, never a word broken across three);
//   - on a phone two per row, and an odd last tile takes the whole row;
//   - the last half hour and today share one row, one at each end, and stack when there is no room.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const open = '.ovf-now:has(>.ovf-who[open])>.ovf-tiles';
const rule = (sel) => { const i = src.indexOf(`${sel}{`); assert.ok(i >= 0, `${sel} has a rule`); return src.slice(i + sel.length + 1, src.indexOf('}', i)); };

assert.match(rule(open), /grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,168px\),1fr\)\)/, 'auto-fit, not auto-fill: the row is filled');
assert.ok(!src.includes(`${open}{display:grid;grid-template-columns:repeat(auto-fill`), 'no empty columns kept');
const tile = rule(`${open}>.ovf-tile`);
assert.match(tile, /display:grid;grid-template-columns:auto minmax\(0,1fr\)/, 'a card: the mark, then the words');
assert.match(tile, /min-height:64px/);
assert.match(rule(`${open}>.ovf-tile>:is(.ovf-ic,.ovf-dot)`), /grid-row:1\/span 3/, 'the mark beside all three lines');
assert.match(rule(`${open}>.ovf-tile>b`), /font-size:1\.3rem/, 'the number large');
assert.match(rule(`${open}>.ovf-tile>:is(span,small)`), /-webkit-line-clamp:2/, 'two lines at most, never three broken words');
assert.match(src, /@media \(max-width:480px\)\{\.ovf-now:has\(>\.ovf-who\[open\]\)>\.ovf-tiles\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\.ovf-now:has\(>\.ovf-who\[open\]\)>\.ovf-tiles>\.ovf-tile:last-child:nth-child\(odd\)\{grid-column:1\/-1\}/, 'a phone: two per row, an odd last tile the whole row');

assert.match(src, /<summary>\$\{head\}<\/summary><div class="ovf-who-facts">\$\{when\}\$\{today\}<\/div>/, 'the two facts in one row');
assert.match(rule('.ovf-who-facts'), /display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between/, 'one at each end, stacking when narrow');
// 4.419.0 (UI note #643, Codex at 390 px on Community, 12-12): the closed strip's row cut "Share a paste" off at the edge with
// nothing saying it scrolls. Its right edge fades while more is out of sight (none once open, or at the end).
assert.match(src, /\.ovf-tiles\.ovf-more\{-webkit-mask-image:linear-gradient\(90deg,#000 calc\(100% - 44px\),transparent\)/, 'the edge fades');
assert.match(src, /\.ovf-now:has\(>\.ovf-who\[open\]\)>\.ovf-tiles\.ovf-more\{-webkit-mask-image:none/, 'not once open');
assert.match(src, /function moreRight\(row\)[\s\S]{0,200}row\.scrollLeft \+ row\.clientWidth < row\.scrollWidth - 4/, 'only while more is out of sight');
console.log('footer-pulse-tiles: the open box fills its row with cards; today sits beside the last half hour when there is room: passed');
