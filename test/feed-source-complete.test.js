'use strict';
// feed-source says what a list can prove (12-21). A short list never proves it is whole: a site's query may filter, and
// Network removing what such a list left out lost public rows (Network #1600). So `complete: true` comes only from the
// site's own claim ({ items, complete: true }), fewer rows than the limit and every row read whole; `coverage` tells
// legacy, continued, malformed and complete apart, and unavailable is a 503, never an empty list. One thing is one
// type:id: a private twin withholds it whatever the order, and twins that disagree are malformed. The answer is
// stateless (no session read, never Set-Cookie, also for HEAD) and its ETag covers coverage and the flag.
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
    const notWhole = (d, coverage, why) => {
        assert.strictEqual(d.coverage, coverage, why);
        assert.ok(!('complete' in d), `${why}: no complete flag`);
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
        answer = { items: [row('a'), row('b')], complete: true };
        notWhole(await read('?limit=2'), 'continued', 'a claimed list cut at the limit proves nothing');
        answer = { items: [row('a'), row('b'), row('c')], complete: true };
        d = await read('?limit=2');
        assert.strictEqual(d.items.length, 2);
        notWhole(d, 'continued', 'more rows than the limit');

        // Complete: the site's claim, fewer rows than the limit, every row read whole. Truly empty is only this.
        answer = { items: [row('a'), row('b')], complete: true };
        d = await read('?limit=3');
        assert.deepStrictEqual([d.coverage, d.complete, d.items.length], ['complete', true, 2]);
        answer = { items: [], complete: true };
        d = await read('');
        assert.deepStrictEqual([d.coverage, d.complete, d.items], ['complete', true, []], 'truly empty');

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
        notWhole(await read('?limit=5'), 'malformed', 'a legacy list with a malformed row says so');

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
        assert.strictEqual(d.complete, true, 'a withheld private thing does not stop a whole list');
        answer = [row('p', { visibility: 'private' }), row('p'), row('a')];
        assert.deepStrictEqual((await read('?limit=5')).items.map((x) => x.id), ['a'], 'private first, public twin after');
        answer = [row('p', { at: '2026-12-21T11:00:00.000Z' }), row('a'), row('p', { visibility: 'private' })];
        assert.deepStrictEqual((await read('?limit=1')).items.map((x) => x.id), ['a'], 'a private twin past the limit still withholds');
        // Twins that agree are one thing; twins that disagree make the list contradict itself.
        answer = { items: [row('a'), row('a')], complete: true };
        d = await read('?limit=5');
        assert.deepStrictEqual([d.items.map((x) => x.id), d.coverage], [['a'], 'complete'], 'identical twins are one thing');
        answer = { items: [row('a'), row('a', { title: 'Renamed' })], complete: true };
        d = await read('?limit=5');
        assert.deepStrictEqual(d.items.map((x) => x.title), ['Tool a'], 'the first copy is served');
        notWhole(d, 'malformed', 'twins that disagree');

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

        assert.strictEqual(sessionRead, false, 'the handler never reads a session or cookies');
    } finally { server.close(); }
    console.log('feed-source: complete only on the site\'s verified claim; legacy, continued, malformed and unavailable told apart; a private twin withholds');
})().catch((e) => { console.error(e); process.exit(1); });
