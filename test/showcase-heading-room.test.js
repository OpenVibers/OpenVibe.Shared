'use strict';
// A section's heading never sits on what it heads (4.438.0; openvibe.design rule section-heading-room). The owner on
// openvibe.cam's Questions: "bad spacing cluttered": the shared FAQ's first question touched its heading, because the
// room was the heading's own 6 px margin and the site sets its headings' margins to 0. The room is the content's now:
// 16 px after a heading with no lede, and after a heading row.
//   node test/showcase-heading-room.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'showcase.css'), 'utf8');
assert.match(css, /\.sc-sec>h2\+:not\(\.sc-lede\),\.sc-sec>\.sc-head-row\+\*\{margin-top:16px\}/, 'the content keeps 16 px of its own');
// It does not reach past the lede: a lede keeps its own 18 px under it.
assert.match(css, /\.sc-lede\{[^}]*margin:0 0 18px/);
// And the FAQ is still drawn as a heading, then the list (the rule's selector matches it).
const sc = require('../showcase');
const html = sc.faq({ items: [['Is my camera public?', 'No.']] });
assert.ok(/<\/h2><div class="sc-faq">/.test(html), 'the FAQ list follows its heading directly');
console.log('showcase: 16 px between a section heading and what it heads, whatever the site does to headings');
