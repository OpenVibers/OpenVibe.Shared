'use strict';
// feed-source says what a list can prove (12-21). A short list never proves it is whole: a site's query may filter, and
// Network removing what such a list left out lost public rows (Network #1600). So `complete: true` comes only from the
// site's own claim ({ items, complete: true }), fewer rows than the limit and every row read whole; `coverage` tells
// legacy, continued, malformed and complete apart, and unavailable is a 503, never an empty list. One thing is one
// type:id: a private twin withholds it whatever the order, and twins that disagree are malformed. The answer is
// stateless (no session read, never Set-Cookie, also for HEAD) and its ETag covers coverage and the flag.
// The wire is the contract the feed's reader keys on (review of 6698e670): a whole list carries total (Network #1600 believes
// complete only with total equal to its items), any continuation (next, cursor, more: 'yes' …) or a disagreeing total
// defeats the claim, continued and malformed answers say complete: false (the reader removes nothing by silence on it), and
// a bare array is inert: the same keys as before, so the reader's rules for today's sites are unchanged.
const assert = require('assert');
const express = require('express');
const { createFeedSource, FEED_PATH } = require('../feed-source');

(async () => {
    const at = '2026-12-21T10:00:00.000Z';
    const row = (id, more = {}) => ({ id, type: 'tool', title: `Tool ${id}`, url: `https://openvibe.tools/${id}`, at, ...more });
    let answer = [];
    let asked = null;
    let sessionRead = false;
    const app = express();
    app.use((req, res, next) => {
        // A session layer in front: a cookie written before the handler, one written as the headers go out, and a
        // session the handler must never touch.
        Object.defineProperty(req, 'session', { get() { sessionRead = true; return {}; } });
        Object.defineProperty(req, 'cookies', { get() { sessionRead = true; return {}; } });
        res.cookie('sid', 'before');
        const writeHead = res.writeHead;
        res.writeHead = function (...args) { this.setHeader('Set-Cookie', 'sid=late'); return writeHead.apply(this, args); };
        next();
    });
    app.get(FEED_PATH, createFeedSource({
        site: 'tools', origin: 'https://openvibe.tools', log: null,
        list: async ({ limit }) => { asked = limit; if (answer instanceof Error) throw answer; return answer; },
    }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}${FEED_PATH}`;
    const get = async (q, init) => {
        const r = await fetch(`${base}${q}`, init);
        assert.strictEqual(r.headers.get('set-cookie'), null, 'a public list never sets a cookie');
        return r;
    };
    const read = async (q) => { const r = await get(q); assert.strictEqual(r.status, 200, q); return r.json(); };
    // The paired reader, as Network server/feed/site-feeds.js reads an answer: a whole list (#1600) and a list that says
    // it is not whole (markedPartial, SRC-01: nothing is removed by silence on it).
    const CONTINUED = ['next', 'next_cursor', 'cursor', 'more', 'has_more', 'partial', 'truncated'];
    const readerWhole = (d) => d.complete === true && Number.isSafeInteger(d.total) && d.total === d.items.length && d.items.length < 50
        && !CONTINUED.some((k) => d[k] !== undefined && d[k] !== null && d[k] !== false) && !(Array.isArray(d.restored) && d.restored.length);
    const readerPartial = (d) => d.partial === true || d.complete === false || d.truncated === true
        || !!(d.sources && typeof d.sources === 'object' && Object.values(d.sources).some((v) => v !== 'ok'));
    const LEGACY_KEYS = ['site', 'site_name', 'items', 'coverage', 'generated_at'];
    const notWhole = (d, coverage, why) => {
        assert.strictEqual(d.coverage, coverage, why);
        assert.ok(!readerWhole(d), `${why}: the reader never takes it as whole`);
        if (coverage === 'legacy' || answerIsArray()) {
            // Inert: a bare array answers what it always did, so neither reader changes what it does for it.
            assert.deepStrictEqual(Object.keys(d), LEGACY_KEYS, `${why}: a bare array keeps today's answer`);
        } else {
            assert.strictEqual(d.complete, false, `${why}: says it is not whole`);
            assert.ok(readerPartial(d), `${why}: the reader removes nothing by silence`);
            assert.ok(!('total' in d), `${why}: no total`);
        }
    };
    const answerIsArray = () => Array.isArray(answer);
    const whole = (d, n, why) => {
        assert.deepStrictEqual([d.coverage, d.complete, d.total, d.items.length], ['complete', true, n, n], why);
        assert.deepStrictEqual(Object.keys(d), ['site', 'site_name', 'items', 'coverage', 'complete', 'total', 'generated_at'], `${why}: nothing beside the claim`);
        assert.ok(readerWhole(d), `${why}: the reader believes it`);
        assert.ok(!readerPartial(d), why);
    };
    try {
        // Legacy: a bare array says nothing about what is missing, however short (a filtered query is short too).
        answer = [row('a'), row('b')];
        let d = await read('?limit=3');
        assert.strictEqual(asked, 3);
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a', 'b']);
        notWhole(d, 'legacy', 'a short bare array is not proof the list is whole');
        answer = [];
        d = await read('');
        assert.deepStrictEqual(d.items, []);
        notWhole(d, 'legacy', 'an empty bare array is not truly empty');

        // Continued: the site said nothing, said there is more, or gave as many rows as the limit.
        answer = { items: [row('a')] };
        notWhole(await read('?limit=5'), 'continued', '{ items } without a claim');
        answer = { items: [row('a')], complete: true, more: true };
        notWhole(await read('?limit=5'), 'continued', 'more: true beats complete');
        answer = { items: [row('a')], complete: 'yes' };
        notWhole(await read('?limit=5'), 'continued', 'only complete: true is a claim');
        // Any continuation beside the claim, affirmative or invalid, defeats it; so does a total other than the rows given.
        for (const goesOn of [{ more: 'yes' }, { more: 1 }, { more: 0 }, { more: 'false' }, { has_more: true }, { next: '/api/v1/feed/public?page=2' },
            { next_cursor: 'c2' }, { cursor: '' }, { partial: true }, { truncated: true }, { total: 5 }, { total: 0 }, { total: '1' }, { total: 1.5 },
            // What the reader takes as not whole but this answer never serves: restored things, a part that did not answer.
            { restored: [row('b')] }, { restored: 'b' }, { sources: { tools: 'ok', search: 'timeout' } }, { sources: 'degraded' }]) {
            answer = { items: [row('a')], complete: true, ...goesOn };
            notWhole(await read('?limit=5'), 'continued', `complete with ${JSON.stringify(goesOn)}`);
        }
        for (const ends of [{ more: false }, { more: null }, { next: null }, { has_more: false }, { total: 1 }, { total: null },
            { restored: [] }, { restored: null }, { sources: { tools: 'ok' } }, { sources: null }]) {
            answer = { items: [row('a')], complete: true, ...ends };
            whole(await read('?limit=5'), 1, `complete with ${JSON.stringify(ends)}`);
        }
        answer = { items: [row('a'), row('b')], complete: true };
        notWhole(await read('?limit=2'), 'continued', 'a claimed list cut at the limit proves nothing');
        answer = { items: [row('a'), row('b'), row('c')], complete: true };
        d = await read('?limit=2');
        assert.strictEqual(d.items.length, 2);
        notWhole(d, 'continued', 'more rows than the limit');

        // Complete: the site's claim, fewer rows than the limit, every row read whole. Truly empty is only this.
        answer = { items: [row('a'), row('b')], complete: true };
        whole(await read('?limit=3'), 2, 'a whole list carries its total');
        answer = { items: [], complete: true };
        d = await read('');
        whole(d, 0, 'truly empty carries total 0');
        assert.deepStrictEqual(d.items, []);

        // Malformed: a dropped row may be a real public thing, so a claim does not make the list whole.
        answer = { items: [row('a'), { id: 'b', type: 'tool', title: 'No address', at }], complete: true };
        let r = await get('?limit=5');
        d = await r.json();
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a']);
        notWhole(d, 'malformed', 'a row dropped as malformed');
        const tagWithout = r.headers.get('etag');
        for (const bad of [null, row('x', { url: 'http://openvibe.tools/x' }), row('x', { url: 'https://example.com/x' }), row('x', { at: 'never' }), row('has/slash')]) {
            answer = { items: [row('a'), bad], complete: true };
            notWhole(await read('?limit=5'), 'malformed', `malformed ${JSON.stringify(bad)}`);
        }
        answer = [row('a'), null];
        notWhole(await read('?limit=5'), 'malformed', 'a legacy list with a malformed row says so, on today\'s wire');
        answer = [row('a'), row('a', { title: 'Renamed' })];
        notWhole(await read('?limit=5'), 'malformed', 'legacy twins that disagree, on today\'s wire');

        // Unavailable: a failing list() or one that gives no list is a 503, never an empty list that looks real.
        for (const gone of [new Error('db down'), 'not a list', null, { items: 'x' }, { complete: true }]) {
            answer = gone;
            r = await get('');
            assert.strictEqual(r.status, 503, `unavailable: ${String(gone && gone.message || JSON.stringify(gone))}`);
            assert.strictEqual(r.headers.get('cache-control'), 'no-store');
            assert.strictEqual((await r.json()).code, 'feed.unavailable');
        }

        // Twins: one thing is one type:id. A private twin withholds it whichever copy comes first, and also past the limit.
        answer = { items: [row('a'), row('p'), row('p', { visibility: 'private' })], complete: true };
        d = await read('?limit=5');
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a'], 'a public copy of a private thing is withheld');
        whole(d, 1, 'a withheld private thing does not stop a whole list; total counts what is served');
        answer = [row('p', { visibility: 'private' }), row('p'), row('a')];
        assert.deepStrictEqual((await read('?limit=5')).items.map((x) => x.id), ['a'], 'private first, public twin after');
        answer = [row('p', { at: '2026-12-21T11:00:00.000Z' }), row('a'), row('p', { visibility: 'private' })];
        assert.deepStrictEqual((await read('?limit=1')).items.map((x) => x.id), ['a'], 'a private twin past the limit still withholds');
        // Twins that agree are one thing; twins that disagree make the list contradict itself.
        answer = { items: [row('a'), row('a')], complete: true };
        d = await read('?limit=5');
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a'], 'identical twins are one thing');
        whole(d, 1, 'identical twins count once in total');
        answer = { items: [row('a'), row('a', { title: 'Renamed' })], complete: true };
        d = await read('?limit=5');
        assert.deepStrictEqual(d.items.map((x) => x.title), ['Tool a'], 'the first copy is served');
        notWhole(d, 'malformed', 'twins that disagree');

        // A list() that ignores limit (Tools gives every tool it has) costs a public GET a privacy scan, not a read of every
        // row: only the first 1000 are read whole. A private twin anywhere still withholds, and such a list is never whole.
        let reads = 0;
        const counted = (id, more) => {
            const x = row(id, more);
            const url = x.url;
            delete x.url;
            Object.defineProperty(x, 'url', { enumerable: true, get() { reads++; return url; } });
            return x;
        };
        const table = Array.from({ length: 20000 }, (_, i) => counted(`t${i}`, { at: new Date(Date.parse(at) - i * 1000).toISOString() }));
        table.push(row('t1', { visibility: 'private' }));
        for (const shape of [table, { items: table, complete: true }]) {
            answer = shape;
            reads = 0;
            d = await read('?limit=3');
            assert.ok(reads <= 1000, `a 20000-row list() reads at most 1000 rows whole, read ${reads}`);
            assert.deepStrictEqual(d.items.map((x) => x.id), ['t0', 't2', 't3'], 'the newest, and a private twin past every limit withholds');
            notWhole(d, Array.isArray(shape) ? 'legacy' : 'continued', 'a list longer than the limit');
        }

        // The ETag covers coverage and the flag: the same items, whole or not, are two answers.
        answer = { items: [row('a')], complete: true };
        r = await get('?limit=5');
        const tagWith = r.headers.get('etag');
        assert.deepStrictEqual((await r.json()).items.map((x) => x.id), ['a']);
        assert.ok(tagWith && tagWithout && tagWith !== tagWithout, 'the flag changes the ETag');
        assert.strictEqual((await get('?limit=5', { headers: { 'If-None-Match': tagWithout } })).status, 200, 'a tag from the unflagged list does not match');
        assert.strictEqual((await get('?limit=5', { headers: { 'If-None-Match': tagWith } })).status, 304);
        answer = { items: [row('a')] };
        assert.notStrictEqual((await get('?limit=5')).headers.get('etag'), tagWith, 'continued and complete differ');

        // HEAD: the same headers, no body, no cookie.
        answer = { items: [row('a')], complete: true };
        r = await get('?limit=5', { method: 'HEAD' });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.headers.get('etag'), tagWith);
        assert.strictEqual(await r.text(), '');

        // 200 → 304: a validator stands for one answer, coverage and total included. The same items with other coverage,
        // or an outage, never answer 304 for the whole list the reader last took.
        assert.strictEqual((await get('?limit=5', { method: 'HEAD', headers: { 'If-None-Match': tagWith } })).status, 304, 'HEAD revalidates too');
        r = await get('?limit=5', { headers: { 'If-None-Match': `W/${tagWith}` } });
        assert.strictEqual(r.status, 304);
        assert.strictEqual(await r.text(), '', 'a 304 carries no body');
        assert.strictEqual(r.headers.get('etag'), tagWith);
        for (const [other, coverage] of [[{ items: [row('a')], complete: true, more: 'yes' }, 'continued'], [{ items: [row('a')] }, 'continued'],
            [{ items: [row('a'), null], complete: true }, 'malformed'], [[row('a')], 'legacy']]) {
            answer = other;
            r = await get('?limit=5', { headers: { 'If-None-Match': tagWith } });
            assert.strictEqual(r.status, 200, `the whole list's tag does not stand for ${coverage}`);
            d = await r.json();
            assert.deepStrictEqual(d.items.map((x) => x.id), ['a']);
            notWhole(d, coverage, `after a 304, ${JSON.stringify(other)}`);
        }
        answer = { items: [row('a'), row('b')], complete: true };
        r = await get('?limit=5', { headers: { 'If-None-Match': tagWith } });
        assert.strictEqual(r.status, 200, 'a new total is a new answer');
        whole(await r.json(), 2, 'the new whole list');
        answer = new Error('db down');
        r = await get('?limit=5', { headers: { 'If-None-Match': tagWith } });
        assert.strictEqual(r.status, 503, 'an outage never answers 304 for the last whole list');
        assert.strictEqual(r.headers.get('cache-control'), 'no-store');

        assert.strictEqual(sessionRead, false, 'the handler never reads a session or cookies');
    } finally { server.close(); }
    console.log('feed-source: complete only on the site\'s verified claim; legacy, continued, malformed and unavailable told apart; a private twin withholds');
})().catch((e) => { console.error(e); process.exit(1); });
