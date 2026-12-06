'use strict';
// openvibe-shared/live-value (4.365.0): a battery sag is ignored, a real drain is followed (at most 3 points a minute),
// latency is the rolling median with p95, and nothing reported is null (never 0).
const assert = require('assert');
const { createSmoother, batterySmoother, createLatency } = require('../live-value');

const b = batterySmoother();
let t = 0;
const feed = (v) => { t += 2000; return b.push(v, t); };
Array.from({ length: 8 }).forEach(() => feed(0.66));
assert.ok(Math.abs(feed(0.2) - 0.66) < 0.01, 'a motor sag is a spike');
assert.ok(Math.abs(feed(0.21) - 0.66) < 0.01, 'two in a row are still spikes');

const fast = batterySmoother();
fast.push(0.9, 0); fast.push(0.9, 1000); fast.push(0.9, 2000);
assert.ok(fast.push(0.5, 62000) >= 0.86, 'a sudden fall is held to 3 points a minute');

assert.strictEqual(createSmoother().value, null);
assert.strictEqual(batterySmoother().push('x', 0), null);

const l = createLatency({ window: 15 });
const outs = [50, 52, 55, 49, 51, 900, 53, 50].map((ms) => l.push(ms));
assert.deepStrictEqual(outs[outs.length - 1], { median: 52, p95: 900 });
console.log('live-value: spikes ignored, drains followed, latency median and p95: passed');
