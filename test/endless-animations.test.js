'use strict';
// openvibe-shared/endless-animations on stylesheets of its own: what it finds, what it lets through, and that a site's
// test of three lines fails on a pulsing box-shadow, on a stale list and on a shared ring that drifted.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ends = require('openvibe-shared/endless-animations');

function site(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-endless-'));
    for (const [f, css] of Object.entries(files)) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
        fs.writeFileSync(path.join(dir, f), css);
    }
    return dir;
}
const quiet = { quiet: true };

// A box-shadow that pulses without end is found, in a list, in @media, and when its keyframes live in another file.
const heavy = site({
    'a.css': '.dot { animation: pulse 2s ease-in-out infinite; }\n@keyframes pulse { 50% { box-shadow: 0 0 0 5px red; } }',
    'b.css': '@media (min-width: 1px) { .x { animation: rise .3s both, glow 1s 2s infinite; } }\n@keyframes rise { from { transform: none; } }',
    'css/c.css': '@keyframes glow { 50% { filter: brightness(1.2); } }\n.y { animation-name: pulse; animation-iteration-count: infinite; }',
    'node_modules/x.css': '.z { animation: pulse 1s infinite; }',
    'd.min.css': '.z { animation: pulse 1s infinite; }',
});
assert.deepStrictEqual(ends.scan(heavy).heavy, ['a.css pulse: box-shadow', 'b.css glow: filter', 'css/c.css pulse: box-shadow']);
assert.throws(() => ends.check(heavy, [], quiet), /moves or fades only/, 'a new one fails');
assert.deepStrictEqual(ends.check(heavy, ['a.css pulse: box-shadow', 'b.css glow: filter', 'css/c.css pulse: box-shadow'], quiet).length, 3, 'on the list it passes');
assert.throws(() => ends.check(heavy, ['a.css pulse: box-shadow', 'b.css glow: filter', 'css/c.css pulse: box-shadow', 'e.css gone: filter'], quiet), /take it off the list/, 'the list may only shrink');

// In one block the later declaration wins, as in the browser: a shorthand without a count is made endless by the
// count after it, a count before a shorthand is reset by it, and a count after an endless shorthand ends it.
// !important wins over a later plain one.
const cascade = site({
    'a.css': '.dot { animation: pulse 1s; animation-iteration-count: infinite; }\n@keyframes pulse { 50% { box-shadow: 0 0 0 5px red; } }',
    'b.css': '.dot { animation: pulse 1s infinite; animation-iteration-count: 1; }',
    'c.css': '.dot { animation-iteration-count: infinite; animation: pulse 1s; }',
    'd.css': '.dot { animation-name: glow; animation: pulse 1s infinite; }\n@keyframes glow { 50% { filter: blur(1px); } }',
    'e.css': '.dot { animation: pulse 1s; animation-name: glow; animation-iteration-count: 2, infinite; animation-name: glow, pulse; }',
    'f.css': '.dot { animation-iteration-count: infinite !important; animation: pulse 1s; }',
    'g.css': '.dot { animation: pulse 1s infinite !important; animation-iteration-count: 1; }',
});
assert.deepStrictEqual(ends.scan(cascade).heavy, ['a.css pulse: box-shadow', 'd.css pulse: box-shadow', 'e.css pulse: box-shadow', 'f.css pulse: box-shadow', 'g.css pulse: box-shadow']);

// What Chrome plays endlessly in other spellings: the -webkit- names (aliases, in the same order as the plain ones) and
// the keyword in capitals. A name that only contains the word plays once.
const spelled = site({
    'a.css': '.dot { -webkit-animation: pulse 1s infinite; }\n@keyframes pulse { 50% { box-shadow: 0 0 0 5px red; } }',
    'b.css': '.dot { animation: pulse 1s; -webkit-animation-iteration-count: infinite; }',
    'c.css': '.dot { -webkit-animation-name: pulse; -webkit-animation-iteration-count: infinite; }',
    'd.css': '.dot { animation: pulse 1s INFINITE; }',
    'e.css': '.dot { animation: glow-infinite 1s; }\n@keyframes glow-infinite { 50% { box-shadow: 0 0 0 5px red; } }',
    'f.css': '.dot { -webkit-animation: pulse 1s infinite; animation-iteration-count: 1; }',
});
assert.deepStrictEqual(ends.scan(spelled).heavy, ['a.css pulse: box-shadow', 'b.css pulse: box-shadow', 'c.css pulse: box-shadow', 'd.css pulse: box-shadow']);

// Once, or moving and fading only: nothing to say. The shared ring passes with its one text and fails without it.
const light = site({
    'a.css': `.dot::after { animation: ov-ring 2s ease-in-out infinite; }\n.b { animation: flash .4s; }\n@keyframes flash { 50% { box-shadow: 0 0 4px red; } }\n${ends.KEYFRAMES['ov-ring']}`,
    'b.css': `.c::after{animation:ov-ripple 1.8s ease-out infinite}@keyframes ov-ripple{from{opacity:1}70%,to{opacity:0;transform:scale(var(--ov-ring-s,1))}}`,
    // A loading shimmer: the band drawn once in a ::after and moved (12-28).
    'c.css': `.skel::after { animation: ov-band 1.4s ease-in-out infinite; }\n${ends.KEYFRAMES['ov-band']}`,
});
assert.deepStrictEqual(ends.check(light, [], quiet), []);
const drift = site({
    'a.css': '.dot::after { animation: ov-ring 2s infinite; }\n@keyframes ov-ring { 50% { opacity: 1; } }',
    'b.css': '.dot::after { animation: ov-ripple 2s infinite; }',
    'c.css': '.skel::after { animation: ov-band 1s linear infinite; }\n@keyframes ov-band { to { transform: translateX(100%); } }',
});
assert.deepStrictEqual(ends.scan(drift).faults.map((f) => f.split(':')[0]), ['a.css ov-ring', 'b.css ov-ripple', 'c.css ov-band']);
assert.throws(() => ends.check(drift, [], quiet), /carries its one text/);
// Keyframes are the page's: another ov-ring in a sheet that does not use it still replaces the ring of every sheet that does.
const elsewhere = site({
    'a.css': `.dot::after { animation: ov-ring 2s infinite; }\n${ends.KEYFRAMES['ov-ring']}`,
    'b.css': '@keyframes ov-ring { 50% { opacity: .2; } }',
    'c.css': ends.KEYFRAMES['ov-ripple'],
});
assert.deepStrictEqual(ends.scan(elsewhere).faults.map((f) => f.split(':')[0]), ['b.css ov-ring']);

// The shared keyframes themselves only fade and scale.
for (const [name, text] of Object.entries(ends.KEYFRAMES)) {
    const props = [...text.matchAll(/([\w-]+)\s*:/g)].map((m) => m[1]);
    assert.ok(props.length && props.every((p) => ends.LIGHT.has(p)), `${name} moves or fades only`);
}
console.log('endless-animations: finds a pulsing box-shadow, keeps the list from growing, holds the shared ring to one text');
