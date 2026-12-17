'use strict';
// 4.345.0: the trending line in a search box is drawn by the compositor. A sweep of all 61 homes (11-28) found it on most
// of them repainting the whole page while it sat still: every 3.2 s a new line arrived with a text shine (an animated
// background-position on clipped text, 1.6 s) and a blur, and a long line slid with var() in its keyframes, forever.
// - The shine is an accent copy of the words (::after, attr(data-t)) whose opacity alone changes.
// - The swap moves and fades (no blur filter).
// - A long line's slide is a Web Animation with its distance in pixels (no CSS keyframes reading a variable).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-trending.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'ov-trending.css'), 'utf8');

assert.ok(css.includes('@keyframes ovt-shine{from{opacity:1}to{opacity:0}}'), 'the shine only fades');
assert.ok(/\.ovt-term::after\{content:attr\(data-t\);[^}]*animation:ovt-shine /.test(css), 'on an accent copy of the words');
assert.ok(src.includes("t.setAttribute('data-t', item.query);"), 'the copy is the line\'s own words');
assert.ok(!/background-clip:text|-webkit-text-fill-color:transparent/.test(css), 'no clipped-text gradient left');
const line = /\.ovt-line\{[^}]*\}/.exec(css)[0];
assert.ok(!/filter/.test(line), `the swap moves and fades, no blur: ${line}`);
assert.ok(!/blur\(/.test(/\.ovt-line\.is-out\{[^}]*\}/.exec(css)[0] + /\.ovt-line\.is-in\{[^}]*\}/.exec(css)[0]), 'no blur on the way in or out');
assert.ok(!/@keyframes ovt-slide|--ovt-x|--ovt-sd/.test(css), 'no CSS slide reading a variable');
assert.ok(src.includes("run._ovtSlide = run.animate(") && src.includes("iterations: Infinity, direction: 'alternate'"), 'the slide is a Web Animation');
assert.ok(css.includes('html[data-ov-motion="off"] .ovt-term::after{animation:none;display:none}'), 'motion off: no shine');
// 4.355.0: the copy lies on the words. It inherited the box's line height (42 px) inside a 22 px inline box, so its words
// sat ~10 px under the term: every search box showed the term twice while the shine played (the Rundown, 11-29).
assert.ok(/\.ovt-term::after\{content:attr\(data-t\);position:absolute;left:0;top:0;line-height:normal;/.test(css), 'the shine sits on the words, not under them');
console.log('trending-composited: the shine fades on a copy, the swap moves and fades, the slide is a Web Animation');
