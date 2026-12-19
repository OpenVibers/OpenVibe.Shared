'use strict';
// Open numbers on every site (12-13, the owner: Network's and Report's /stats "should these not just be unified?", then
// "keep the .network one, just make them use the same data source … maybe even have each site have its own that's all
// pulling from the same data resource"). One renderer (open-stats.js) over Network's /api/v1/stats; every site that mounts
// legal.PATHS answers /stats with it; the canonical is Report's page unless a site names its own.
process.env.NODE_ENV = 'test';
const assert = require('node:assert/strict');
const os = require('../open-stats');
const legal = require('../legal');

const DATA = {
    generated_at: '2026-12-13T05:37:00.000Z', window_days: 30, note: 'Counted from the navbar.',
    totals: { pageviews: 692091, change_pct: 87, accounts: 608, services: { up: 59, checked: 60 }, requests_24h: 2900000, sites_open: 59 },
    accounts: { total: 608, new: 101, prev: 71, daily: [{ day: '2026-12-12', n: 4 }, { day: '2026-12-13', n: 3 }] },
    coins: { earned: 736000, earned_window: 1135, earned_prev: 2100, spent: 10, holders: 50, transactions: 900, daily: [{ day: '2026-12-12', n: 40 }, { day: '2026-12-13', n: 30 }] },
    live: { live_now: 0, watching: 0, streamers: 12, streams: 300 },
    pageviews_daily: [{ day: '2026-12-12', n: 20000 }, { day: '2026-12-13', n: 22000 }],
    sites: [{ name: 'OpenVibe.Deals', short: 'Deals', host: 'openvibe.deals', url: 'https://openvibe.deals/', icon: 'deals', pageviews: 1200, change_pct: 12, daily: [{ day: '2026-12-12', n: 600 }, { day: '2026-12-13', n: 600 }] }],
    busiest_pages_24h: [{ route: '/api/frame/pulse', service: 'network', requests: 9000 }],
};

(async () => {
    // The page on any site: every part, the chips, absolute links to Network's API, Report's canonical.
    const html = os.page(DATA, 30, { id: 'deals', service: 'deals', name: 'OpenVibe.Deals', host: 'openvibe.deals' });
    assert.match(html, /<h1>Every OpenVibe site's numbers<\/h1>/);
    assert.match(html, /<link rel="canonical" href="https:\/\/openvibe\.report\/stats">/, 'a mirror names Report\'s page');
    assert.match(html, /href="https:\/\/openvibe\.network\/api\/v1\/stats\?days=30">JSON<\/a>/, 'JSON is Network\'s API from any site');
    assert.match(html, /ovst-pill is-up[^>]*>▲ 42%/, 'the Accounts chip');
    assert.match(html, /ovst-pill is-down[^>]*>▼ 46%/, 'the OpenCoins chip');
    assert.match(html, /Busiest routes, 24 hours/);
    assert.match(html, /"@type":"Dataset"/, 'described as a dataset');
    assert.doesNotMatch(html, /class="os-/, 'its own class names, never a site\'s');
    // Network and Report keep their own canonical.
    assert.match(os.page(DATA, 7, { id: 'network', name: 'OpenVibe.Network', host: 'openvibe.network', canonical: 'self' }), /<link rel="canonical" href="https:\/\/openvibe\.network\/stats\?days=7">/);
    // Nothing answered: the page still renders, saying so.
    assert.match(os.page(null, 30, { id: 'deals', host: 'openvibe.deals' }), /The numbers are being gathered/);

    // The handler: Network's answer, held, served as HTML; another path passes on.
    let asked = 0;
    const fetchImpl = async (url) => { asked++; assert.match(url, /\/api\/v1\/stats\?days=7$/); return { ok: true, json: async () => DATA }; };
    const h = os.handler({ id: 'deals', host: 'openvibe.deals', name: 'OpenVibe.Deals' }, { fetchImpl, apiBase: 'https://network.test' });
    const res = () => { const r = { headers: {}, body: null, set(k, v) { this.headers[k] = v; return this; }, send(b) { this.body = b; return this; } }; return r; };
    const r1 = res();
    await new Promise((done) => { r1.send = function (b) { this.body = b; done(); return this; }; h({ path: '/stats', query: { days: '7' } }, r1, done); });
    assert.match(r1.body, /aria-current="page">7 days</);
    const r2 = res();
    await new Promise((done) => { r2.send = function (b) { this.body = b; done(); return this; }; h({ path: '/stats', query: { days: '7' } }, r2, done); });
    assert.strictEqual(asked, 1, 'held five minutes: Network asked once');
    let passed = false;
    h({ path: '/terms', query: {} }, res(), () => { passed = true; });
    assert.ok(passed, 'another path passes on');

    // The public cache, including stale-while-revalidate, ends at the quarter or midnight.
    let clock;
    const gate = os.handler({}, { fetchImpl, now: () => clock });
    for (const [fixed, expected] of [
        ['2026-12-13T05:59:50.000Z', 'public, max-age=10'],
        ['2026-12-13T06:00:00.000Z', 'public, max-age=60, stale-while-revalidate=300'],
        ['2026-12-13T23:58:30.000Z', 'public, max-age=60, stale-while-revalidate=30'],
        ['2026-12-13T23:59:59.999Z', 'public, max-age=0'],
    ]) {
        clock = fixed;
        const r = res();
        await new Promise((done, reject) => {
            r.send = (body) => { r.body = body; done(); return r; };
            gate({ path: '/stats', query: { days: 7 } }, r, reject);
        });
        assert.equal(r.headers['Cache-Control'], expected, 'cache cannot cross a UTC chart cutoff: ' + fixed);
    }
    assert.equal(asked, 1, 'cache cutoffs did not duplicate upstream reads');

    // Every site that mounts legal.PATHS answers /stats.
    assert.ok(legal.PATHS.includes('/stats'), 'legal.PATHS carries /stats');
    console.log('open-stats: one renderer over Network\'s numbers, on every site through legal.PATHS, Report\'s canonical for the mirrors');
})().catch((e) => { console.error(e); process.exit(1); });
