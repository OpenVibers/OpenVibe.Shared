'use strict';
const assert = require('node:assert/strict');
const H = require('../title-hand');
const D = require('../devblog');
const scene = 'boarding';
const words = { passenger: 'Sample Traveller', from: 'SEA', to: 'SFO', gate: 'B4', seat: '12A' };
assert.ok(H.SCENES[scene], 'the boarding pass scene is offered');
assert.deepEqual(Object.keys(H.SCENES[scene].slots), ['passenger', 'from', 'to', 'gate', 'seat']);
assert.deepEqual(H.clean(scene, { ...words, passenger: ' Sample  Traveller ', from: 'SEA|North', extra: 'ignored' }),
    { ...words, from: 'SEA North' });
for (const key of ['passenger', 'from', 'to']) {
    assert.equal(H.clean(scene, { ...words, [key]: '||' }), null);
    assert.equal(H.clean(scene, { ...words, [key]: '你好' }), null);
}
assert.deepEqual(H.clean(scene, { ...words, gate: '你好', seat: '|' }), { passenger: words.passenger, from: words.from, to: words.to });
const long = Object.fromEntries(Object.entries(H.SCENES[scene].slots).map(([k,v]) => [k, 'W'.repeat(v.max + 2)]));
for (const [k,v] of Object.entries(H.SCENES[scene].slots)) assert.equal(H.clean(scene,long)[k].length, v.max);
const draw = (over = {}) => H.art({ scene, words, title: 'A fictional journey', ...over });
const still = draw(), live = draw({ live: true });
assert.ok(still.includes('ovth-boarding') && still.includes('NOT VALID') && still.includes('data-ovth-decoration="barcode"'));
for (const key of Object.keys(words)) {
    assert.ok(still.includes('data-ovth-slot="' + key + '"'), key);
    assert.notEqual(draw({ words: { ...words, [key]: 'X8' } }), still, key + ' changes its own drawing');
}
assert.equal(draw(), still);
assert.notEqual(draw({ seed: 'different' }), still);
assert.equal(draw({ words: { ...words, passenger: '' } }), '');
const ends = [...live.matchAll(/--t:([\d.]+)s;--l:([\d.]+)s/g)].map(m=>+m[1]+ +m[2]);
assert.ok(ends.length > 20 && Math.max(...ends) <= 1.6 && Math.max(...ends) > 1.2);
assert.ok(!/NaN|undefined|Infinity|\u0001|\u0002/.test(live));
assert.equal(draw(), still);
const post = { title: 'A fictional journey', url: '/p/sample', art: { scene, words } };
assert.match(D.postHead(post), /ovth-boarding ovth-live/);
assert.ok(D.card(post).includes('ovth-boarding') && !D.card(post).includes('ovth-live'));
assert.ok(D.postHead({ ...post, art: { scene, words: { passenger: 'Sample' } } }).includes('ovdb-art-svg'), 'plain title fallback');
console.log('title-hand-boarding: slots, torn stub, decorative barcode, deterministic hand and live/card entry points passed');
