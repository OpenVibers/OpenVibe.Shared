'use strict';
// The player's step-over for a stalled video (4.466.0; 12-17: a recording whose first video frame lasts 8 s left Firefox
// 162 at 0:00 with 16 s buffered): where it steps to, from the buffered ranges.
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'player.js'), 'utf8');
const m = src.match(/\n {4}function stallTarget\(buffered, t, step\) \{[\s\S]*?\n {4}\}\n/);
assert.ok(m, 'player.js has stallTarget');
const stallTarget = new Function(`${m[0]}; return stallTarget;`)();
const ranges = (...r) => ({ length: r.length, start: (k) => r[k][0], end: (k) => r[k][1] });
assert.strictEqual(stallTarget(ranges([0, 16.12]), 0, 0.25), 0.25, 'steps forward inside the buffer');
assert.strictEqual(stallTarget(ranges([0, 16.12]), 0, 8), 8, 'and further on a later try');
assert.strictEqual(stallTarget(ranges([0, 1]), 0.9, 0.25), null, 'never past the end of the buffer');
assert.strictEqual(stallTarget(ranges([0.4, 10]), 0, 0.25), 0.45, 'jumps a small gap to the next range');
assert.strictEqual(stallTarget(ranges([30, 40]), 0, 0.25), null, 'a far range is the browser\'s to fetch');
assert.strictEqual(stallTarget(null, 0, 0.25), null);
console.log('player-stall: steps inside the buffer, grows the step, stops at the end, jumps small gaps');
