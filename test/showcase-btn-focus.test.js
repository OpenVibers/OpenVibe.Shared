'use strict';
// A showcase button shows a focus ring of its own, filled ones too (4.388.0; UI note #439, Codex's light-theme walk of
// 12-09: Tab to Help's Search showed nothing; .sc-btn:focus-visible set outline:0 and only a border colour).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'showcase.css'), 'utf8');
const ring = css.indexOf('.sc-btn:focus-visible{outline:2px solid var(--accent,#3b82f6);outline-offset:2px}');
assert.ok(ring > 0, 'a focused showcase button draws a ring');
assert.ok(ring > css.indexOf('.sc-btn:hover,.sc-btn:focus-visible{'), 'after the shared hover/focus rule, so it wins');
console.log('showcase-btn-focus: a showcase button shows a focus ring: passed');
