'use strict';
// OVFlow.plan (ov-flow.js, 2027-01-01): what would happen at an upload limit, before anything is changed. Places go in
// the person's order with the OpenVibe feed always first; from the first place that does not fit, every later one waits
// (the last in the order waits first), and the feed goes even over the limit. One pure function, no page.
const assert = require('assert');
require('../ov-flow.js');
const { plan } = globalThis.OVFlow;

const p = (id, name, mbps, extra) => Object.assign({ id, name, icon: id, state: 'live', mbps, wants: mbps }, extra);
const four = [p('twitch', 'Twitch', 2), p('kick', 'Kick', 2), p('youtube', 'YouTube', 2), p('tiktok', 'TikTok', 2)];

// the owner's sentence, word for word
assert.deepStrictEqual(plan(four, 6), { fit: ['twitch', 'kick', 'youtube'], wait: ['tiktok'], used: 6, over: false, words: '6 Mbit/s: Twitch, Kick and YouTube fit, TikTok waits' });
assert.strictEqual(plan(four, 8).words, '8 Mbit/s: Twitch, Kick, YouTube and TikTok fit');
assert.strictEqual(plan(four, null).words, 'No limit: Twitch, Kick, YouTube and TikTok fit');
assert.strictEqual(plan(four.slice(0, 2), 3).words, '3 Mbit/s: Twitch fits, Kick waits');

// the feed first, wherever it stands in the list; it goes even when it alone is over the limit
const feed = { id: 'f', name: 'OpenVibe', icon: 'openvibe', state: 'live', mbps: 4, wants: 4 };
const withFeed = [four[0], four[1], feed];
assert.deepStrictEqual(plan(withFeed, 6).fit, ['f', 'twitch'], 'the feed is counted first');
assert.deepStrictEqual(plan(withFeed, 6).wait, ['kick']);
const tight = plan(withFeed, 3);
assert.deepStrictEqual([tight.fit, tight.wait, tight.over], [['f'], ['twitch', 'kick'], true]);
assert.strictEqual(tight.words, '3 Mbit/s: only the OpenVibe feed goes (over the limit), Twitch and Kick wait');
assert.strictEqual(plan([feed], 10).words, '10 Mbit/s: only the OpenVibe feed goes');

// order holds: a small place after one that does not fit waits too (the last in the person's order waits first)
const order = plan([p('a', 'A', 5), p('b', 'B', 4), p('c', 'C', 1)], 8);
assert.deepStrictEqual([order.fit, order.wait], [['a'], ['b', 'c']]);

// an off place takes nothing and is in neither list; wants before mbps (a waiting place uses 0 but needs its rate)
const mixed = plan([p('a', 'A', 3), p('b', 'B', 0, { state: 'off', wants: 3 }), p('c', 'C', 0, { state: 'waits', wants: 3 })], 6);
assert.deepStrictEqual([mixed.fit, mixed.wait, mixed.used], [['a', 'c'], [], 6]);
assert.strictEqual(plan([], 6).words, '6 Mbit/s: nothing to send');
assert.strictEqual(plan(undefined, 0).words, '0 Mbit/s: nothing to send');

// many places: three names, then how many more
const many = Array.from({ length: 40 }, (_, i) => p('x' + i, 'Place ' + (i + 1), 1));
const m = plan(many, 12.5);
assert.strictEqual(m.fit.length, 12);
assert.strictEqual(m.wait.length, 28);
assert.strictEqual(m.words, '12.5 Mbit/s: Place 1, Place 2, Place 3 and 9 more fit, Place 13, Place 14, Place 15 and 25 more wait');
// what fits exactly is not over, whatever the decimals add up to
const exact = plan([p('a', 'A', 0.1), p('b', 'B', 0.2)], 0.3);
assert.deepStrictEqual([exact.fit, exact.over], [['a', 'b'], false]);
// pure: the input is not changed
const before = JSON.stringify(many);
plan(many, 3);
assert.strictEqual(JSON.stringify(many), before);
console.log('flow plan: the person\'s order, the feed first, the last waits, plain words');
