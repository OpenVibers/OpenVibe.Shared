'use strict';
// The navbar's chips show a focus ring (4.388.0; UI note #445, Codex's light-theme walk of 12-09: Tab reached Your balances
// with no indicator; the chip's all: unset took the browser's ring).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');
assert.match(src, /\.openvibe-navbar \.ovnav-chip \{ all: unset;/, 'the chip starts from all: unset');
assert.match(src, /\.openvibe-navbar \.ovnav-chip:focus-visible \{ outline: 2px solid var\(--accent, #3b82f6\); outline-offset: 2px; \}/, 'so it draws its own focus ring');
console.log('navbar-chip-focus: the navbar chips show a focus ring: passed');
