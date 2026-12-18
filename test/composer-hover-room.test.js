'use strict';
// The composer's tool row scrolls sideways (overflow-x auto), so it clips up and down too: a button's hover (a 1 px
// lift, its shadow, the + growing) and its focus ring were cut flat (the owner, 11-29: "on hovering … cut off"). The
// row has room on every side, given back by the same negative margin, so nothing moves (4.350.0).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'ov-composer.css'), 'utf8');
assert.ok(src.includes('.ovc-v2 .ovt-c-tools { flex: 1; min-width: 0; display: flex; align-items: center; gap: 2px; flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }'), 'the row still scrolls sideways');
const room = /\.ovc-v2 \.ovt-c-tools \{ padding: (\d+)px (\d+)px; margin: -(\d+)px -(\d+)px; \}/.exec(src);
assert.ok(room, 'the row has room around its buttons');
assert.strictEqual(room[1], room[3], 'given back up and down');
assert.strictEqual(room[2], room[4], 'given back at the sides');
assert.ok(Number(room[1]) >= 6 && Number(room[2]) >= 3, 'enough for the lift, the shadow and a focus ring');
console.log(`composer-hover-room: ${room[1]}px up and down, ${room[2]}px at the sides, given back by the margin`);
