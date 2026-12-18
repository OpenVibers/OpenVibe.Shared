'use strict';
// A site's link in the menu wraps onto a second line before it loses words (4.388.0; UI note #376, Codex's 360 px walk
// of 12-09: "Browser extension" in Coupons' menu had 117 px for 125 px of text and read "Browser extensi…").
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'search.css'), 'utf8');
const rule = src.match(/\.ovs-link span \{([^}]*)\}/);
assert.ok(rule, 'the menu link label is styled');
assert.ok(!/white-space:\s*nowrap/.test(rule[1]), 'it is not held to one line');
assert.match(rule[1], /-webkit-line-clamp:\s*2/, 'two lines at most');
assert.match(rule[1], /white-space:\s*normal/, 'it wraps');
console.log('menu-link-wraps: a menu link wraps to two lines before it loses words: passed');
