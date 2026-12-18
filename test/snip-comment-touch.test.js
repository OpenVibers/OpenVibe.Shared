'use strict';
// Two small touch targets in the kit and the composer (4.388.0; Codex's walk of 12-09 on Pics): a snippet's Copy hit at
// 34 x 34 (UI note #395) and a comment's box at 302 x 35 (UI note #397).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const kit = fs.readFileSync(path.join(__dirname, '..', 'kit.css'), 'utf8');
const composer = fs.readFileSync(path.join(__dirname, '..', 'ov-composer.css'), 'utf8');
assert.match(kit, /@media \(pointer: coarse\) \{ \.ovk-snip > \.ovk-icon-btn::after \{ content: ""; position: absolute; inset: -5px;/, 'the snippet Copy hits at 44 px, drawn as before');
assert.match(composer, /@media \(pointer: coarse\) \{ \.ovc-v2\[data-preset=comment\] textarea \{ min-height: 44px; \} \}/, 'a comment box is 44 px on a touch screen');
console.log('snip-comment-touch: the snippet Copy and the comment box are 44 px on a touch screen: passed');
