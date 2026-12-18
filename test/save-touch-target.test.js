'use strict';
// The shared Save button is a finger's target on a touch screen (4.388.0; UI note #377, Codex's 360 px walk of 12-09:
// Save on a wiki article measured 88 x 40 px). Its own stylesheet carries the rule, so every site that draws one has it.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'ov-save.css'), 'utf8');
assert.match(src, /@media \(pointer:coarse\)\{\.ov-save\{min-height:44px\}\}/, 'Save is at least 44 px tall on a touch screen');
assert.match(src, /\.ov-save\{display:inline-flex;align-items:center;gap:7px;min-height:40px/, 'and keeps its 40 px with a mouse');
console.log('save-touch-target: the shared Save button is 44 px on a touch screen: passed');
