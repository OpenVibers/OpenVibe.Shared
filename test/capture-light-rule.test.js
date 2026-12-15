'use strict';
// OVCapture.lightOf (4.441.0; the owner on Live's Go Live: "dark detector is too sensitive and imprecise": his dim room, with
// his face and a lit wall plainly visible, averaged under 28 and was called very dark): what is lit decides. Frames are
// 32 x 18 like the detector's copy.
//   node test/capture-light-rule.test.js
const assert = require('node:assert/strict');
const cap = require('../ov-capture.js');
// The detector's own reading of a frame's pixels, without a canvas: the same brightness per pixel and the same tenths.
const stats = (parts) => {
    const v = [];
    parts.forEach(([share, level]) => { const n = Math.round(share * 576); for (let i = 0; i < n; i++) v.push(level); });
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    v.sort((a, b) => a - b);
    const at = (q) => v[Math.min(v.length - 1, Math.floor(q * v.length))];
    return { mean, p90: at(0.9), p95: at(0.95) };
};
const his = stats([[0.82, 14], [0.08, 40], [0.06, 85], [0.04, 130]]);
assert.ok(his.mean < 28, 'his frame averaged under the old line');
assert.strictEqual(cap.lightOf(his), 'ok', 'a dim room with a lit face and wall is fine');
assert.strictEqual(cap.lightOf(stats([[0.84, 12], [0.1, 30], [0.06, 75]])), 'ok', 'his second frame: a face you can see is enough');
assert.strictEqual(cap.lightOf(stats([[0.92, 9], [0.08, 30]])), 'dark', 'nothing lit: very dark');
assert.strictEqual(cap.lightOf(stats([[1, 3]])), 'black', 'a covered lens');
assert.strictEqual(cap.lightOf(stats([[0.97, 2], [0.03, 40]])), 'black', 'a speck of light in black is still black');
assert.strictEqual(cap.lightOf(stats([[0.5, 60], [0.5, 150]])), 'ok');
assert.strictEqual(cap.lightOf(18), 'dark', 'an average alone keeps a line (20)');
assert.strictEqual(cap.lightOf(null), 'ok', 'nothing known is never dark');
// light() itself, drawing real frames, is checked in Chrome by capture-light-chrome.
assert.match(require('fs').readFileSync(require('path').join(__dirname, '..', 'ov-capture.js'), 'utf8'), /const state = parts\.lightOf\(st\);/, 'light() uses the rule');
console.log('capture light rule: very dark only when nothing in the picture is lit');
