'use strict';
// A starter reached with Tab comes fully into sight (4.388.0; UI note #402, Codex's keyboard walk of 12-09 on Chat's
// Vibe page: the focused starter in the sideways strip showed only its leftmost 59 px, the rest under the fade). The
// strip keeps the faded edge out of a focus scroll (scroll-padding), and a focused chip scrolls itself into view.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'ov-run.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'ov-run.css'), 'utf8');
assert.match(css, /\.ovr-starters \{[^}]*scroll-padding-inline: 4px 12%/, 'the faded edge is outside what a focus scroll counts as in sight');
assert.match(src, /st\.addEventListener\('focusin',[^\n]*closest\('\.ovr-starter'\)[^\n]*scrollIntoView\(\{ block: 'nearest', inline: 'nearest' \}\)/, 'a focused chip scrolls into view');
console.log('run-starters-focus: a starter reached with Tab comes fully into sight: passed');
