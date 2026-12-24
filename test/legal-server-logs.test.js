'use strict';
// The privacy table's "Server logs" row says how long production keeps them (12-24): nginx's logrotate keeps 14 daily
// files, and the systemd journal has a 1 GB size cap and no day limit. The row says it on every site profile, once.
//   node test/legal-server-logs.test.js
const assert = require('assert');
const legal = require('../legal');

const ROW = 'Web server logs: 14 days, then deleted. Our services’ own logs: up to 1 GB in all, and the oldest are deleted first.';

for (const profile of legal.PROFILES) {
    const site = { id: 'x', service: 'x', host: 'x.openvibe.network', name: 'OpenVibe.X', profile };
    let body = null;
    legal.handler(site)({ path: '/privacy' }, { set() {}, send: (b) => { body = String(b); } }, () => { throw new Error('/privacy fell through'); });
    assert.ok(body, `${profile}: /privacy answers`);
    const rows = [...body.matchAll(/<tr><th scope="row">Server logs<\/th><td>([^<]*)<\/td><\/tr>/g)].map((m) => m[1]);
    assert.deepStrictEqual(rows, [ROW], `${profile}: one Server logs row with the number of days`);
    assert.ok(!/rolling window/i.test(body), `${profile}: no vague "rolling window" left`);
}
console.log('legal-server-logs: ok');
