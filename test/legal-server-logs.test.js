'use strict';
// The privacy table's "Server logs" row says how long production keeps them (12-24): nginx's logrotate rotates daily and
// keeps 14 archives after the current day's file, so a request logged just after a rotation is deleted by the 15th
// rotation: about 15 days, not 14. The systemd journal has a 1 GB size cap and no day limit. The row says it on every
// site profile, once, and the page's date moves with it (the 12-23 words were already released in v4.504.0).
//   node test/legal-server-logs.test.js
const assert = require('assert');
const legal = require('../legal');

const ROW = 'Web server logs: about 15 days (the current day’s file and 14 daily archives), then deleted. Our services’ own logs: up to 1 GB in all, and the oldest are deleted first.';

for (const profile of legal.PROFILES) {
    const site = { id: 'x', service: 'x', host: 'x.openvibe.network', name: 'OpenVibe.X', profile };
    let body = null;
    legal.handler(site)({ path: '/privacy' }, { set() {}, send: (b) => { body = String(b); } }, () => { throw new Error('/privacy fell through'); });
    assert.ok(body, `${profile}: /privacy answers`);
    const rows = [...body.matchAll(/<tr><th scope="row">Server logs<\/th><td>([^<]*)<\/td><\/tr>/g)].map((m) => m[1]);
    assert.deepStrictEqual(rows, [ROW], `${profile}: one Server logs row with the number of days`);
    assert.ok(!/rolling window/i.test(body), `${profile}: no vague "rolling window" left`);
    assert.ok(!/Web server logs: 14 days/.test(body), `${profile}: the page does not promise 14 days for logs kept about 15`);
    // A reader (or two sites on two releases side by side) can tell this text from the released 12-23 one.
    assert.ok(body.includes('Last updated <time datetime="2026-12-31">December 31, 2026</time>'), `${profile}: /privacy is dated the day its words last changed (12-31, the chat log)`);
    assert.strictEqual(legal.build('privacy', site).updated, '2026-12-31', `${profile}: build() carries the same date`);
    assert.strictEqual(legal.build('terms', site).updated, '2026-12-24', `${profile}: the terms carry the day their own words changed`);
}
console.log('legal-server-logs: ok');
