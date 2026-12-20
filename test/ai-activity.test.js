'use strict';
// The "AI at work" card for the shared feed (plan-ai-activity-1217.md, piece 4): one card, counts only, a count
// under three is "a few", and a site that cannot read the aggregate simply has no card.
const assert = require('assert');
const { snapshot, entry, buckets, PATH, FEW, FLOOR } = require('../ai-activity');

const HOUR = '2026-12-20T08:00:00Z';
const snap = (bucketsList) => ({ as_of: '2026-12-20T09:00:00Z', window_hours: 24, timezone: 'UTC', buckets: bucketsList });

(async () => {
    // ── the aggregate ─────────────────────────────────────────────────────
    let asked = null;
    const fetchOk = async (url, opts) => { asked = { url, opts }; return { status: 200, json: async () => snap([{ site: 'blog', kind: 'blog_draft', hour: HOUR, count: 12 }]) }; };
    const got = await snapshot({ url: 'https://openvibe.network', fetchImpl: fetchOk });
    assert.ok(got && Array.isArray(got.buckets), 'the aggregate is read');
    assert.equal(asked.url, 'https://openvibe.network' + PATH, 'the public aggregate is the one path');
    assert.equal(asked.opts.headers.accept, 'application/json', 'it asks for json');

    assert.equal(await snapshot({ url: 'https://openvibe.network', fetchImpl: async () => ({ status: 404, json: async () => ({}) }) }), null, 'a missing aggregate is no card');
    assert.equal(await snapshot({ url: 'https://openvibe.network', fetchImpl: async () => { throw new Error('network down'); } }), null, 'an unreachable network is no card');
    assert.equal(await snapshot({ url: 'https://openvibe.network', fetchImpl: async () => ({ status: 200, json: async () => { throw new Error('not json'); } }) }), null, 'an unreadable answer is no card');
    assert.equal(await snapshot({ url: '', fetchImpl: fetchOk }), null, 'no address is no card');
    assert.equal(await snapshot({ url: 'not a url', fetchImpl: fetchOk }), null, 'a broken address is no card');

    let called = false;
    assert.equal(await snapshot({ url: 'http://openvibe.network', fetchImpl: async () => { called = true; return { status: 200, json: async () => ({}) }; } }), null, 'plain http is not read');
    assert.equal(called, false, 'a refused address is never asked for');
    assert.ok(await snapshot({ url: 'http://127.0.0.1:4000', fetchImpl: async () => ({ status: 200, json: async () => ({ buckets: [] }) }) }), 'loopback is read, for the local network');

    // ── the card ──────────────────────────────────────────────────────────
    const card = entry(snap([
        { site: 'blog', kind: 'blog_draft', hour: HOUR, count: 12 },
        { site: 'codes', kind: 'coding_task', hour: HOUR, count: 40 },
    ]));
    assert.ok(card, 'the card is built');
    assert.equal(card.who, 'OpenVibe.Codes', 'the busiest work is the card');
    assert.equal(card.what, 'coding tasks run', 'the card says what happened');
    assert.equal(card.count, 40, 'the card carries the count');
    assert.equal(card.at, HOUR, 'the card carries the hour');
    assert.equal(card.href, '/ai', 'the card links to the page that explains it');
    assert.equal(card.actor, undefined, 'the card names nobody');
    assert.equal(Object.keys(card).includes('text'), false, 'the card carries no free text');

    const few = entry(snap([{ site: 'blog', kind: 'blog_draft', hour: HOUR, count: 2 }]));
    assert.equal(few.count, undefined, 'a count under three is not published');
    assert.equal(few.what, 'a few blog drafts', 'a small count says a few');
    const literal = entry(snap([{ site: 'blog', kind: 'blog_draft', hour: HOUR, count: FEW }]));
    assert.equal(literal.count, undefined, 'the literal a few is not a number');
    assert.equal(literal.what, 'a few blog drafts', 'the literal a few stays a few');
    assert.equal(entry(snap([{ site: 'blog', kind: 'blog_draft', hour: HOUR, count: FLOOR }])).count, FLOOR, 'three is a number');
    assert.equal(entry(snap([{ site: 'blog', kind: 'blog_draft', hour: HOUR, count: 0 }])).count, undefined, 'nothing is a few');

    assert.equal(entry(snap([])), null, 'no work is no card');
    assert.equal(entry(null), null, 'no aggregate is no card');
    assert.equal(entry(snap([{ site: 'blog', kind: 'something_new', hour: HOUR, count: 9 }])), null, 'a kind the card cannot name is left out');
    assert.equal(entry(snap([{ site: 'blog', kind: 'blog_draft', count: 9 }])), null, 'a bucket without an hour is left out');
    assert.equal(entry(snap([{ site: 'blog', kind: 'blog_draft', hour: HOUR, count: -3 }])), null, 'a negative count is left out');

    // one card, never a flood
    const many = snap([
        { site: 'blog', kind: 'blog_draft', hour: HOUR, count: 12 },
        { site: 'codes', kind: 'coding_task', hour: HOUR, count: 40 },
        { site: 'live', kind: 'ai_clip', hour: HOUR, count: 30 },
    ]);
    assert.equal(buckets(many).length, 3, 'every bucket the card can name is ranked');
    assert.equal(entry(many) && typeof entry(many), 'object', 'the card is one entry');
    assert.equal(Object.keys(entry(many)).includes('entries'), false, 'the card is never a list');

    // the link can point at the site's own page
    assert.equal(entry(snap([{ site: 'live', kind: 'ai_clip', hour: HOUR, count: 30 }]), { href: '/ai/live' }).href, '/ai/live', 'the card can link elsewhere');

    console.log('ai activity card: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
