'use strict';
// ov-captions' pure core (M25): the rolling pair selection and speaker colours. The DOM
// rendering is ov-captions-chrome.test.js.
const assert = require('assert');
const C = require('../ov-captions');

const cues = [
    { from: 1000, to: 3000, text: 'one' },
    { from: 3000, to: 6000, text: 'two' },
    { from: 9000, to: 11000, text: 'three' },
];
let r = C.cueAt(cues, 0);
assert.strictEqual(r.cur, null, 'before the first cue: nothing');
assert.strictEqual(r.prev, null);
r = C.cueAt(cues, 1500);
assert.strictEqual(r.cur.text, 'one');
assert.strictEqual(r.prev, null, 'inside the first cue there is no previous line');
r = C.cueAt(cues, 3500);
assert.strictEqual(r.cur.text, 'two');
assert.strictEqual(r.prev.text, 'one', 'the just-finished cue rolls above as the previous line');
r = C.cueAt(cues, 7000);
assert.strictEqual(r.cur, null, 'in the gap between cues: no current');
assert.strictEqual(r.prev.text, 'two', 'the last cue stays warm for 2.5 s');
r = C.cueAt(cues, 9000);
assert.strictEqual(r.prev, null, 'past the warm window the previous line is gone');
assert.strictEqual(r.cur.text, 'three');
r = C.cueAt([], 1000);
assert.strictEqual(r.cur, null, 'no cues, no cards');
r = C.cueAt(null, 1000);
assert.strictEqual(r.cur, null, 'a missing cue list is safe');

assert.strictEqual(C.speakerColor('Ana'), C.speakerColor('Ana'), 'a speaker keeps one colour');
assert.notStrictEqual(C.speakerColor('Ana'), C.speakerColor('Bruno'), 'different speakers draw different colours (by name hash)');
assert.ok(/^#[0-9a-f]{6}$/.test(C.speakerColor('')), 'the empty speaker still gets a palette colour');
assert.ok(/^#[0-9a-f]{6}$/.test(C.speakerColor('A very long speaker name with spaces')), 'long names are safe');

console.log('ov-captions: rolling pair selection, speaker colours');
