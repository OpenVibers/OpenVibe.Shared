'use strict';
// feed-source says when a list is whole (12-21): `complete: true` when list() gave fewer rows than the limit it was asked
// for and none was dropped as malformed, so Network can remove what a complete list no longer holds and a site writes
// only list(). The answer is stateless (no session read, never Set-Cookie, also for HEAD) and its ETag covers the flag.
const assert = require('assert');
const express = require('express');
const { createFeedSource, FEED_PATH } = require('../feed-source');

(async () => {
    const at = '2026-12-21T10:00:00.000Z';
    const row = (id) => ({ id, type: 'tool', title: `Tool ${id}`, url: `https://openvibe.tools/${id}`, at });
    let rows = [];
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
    app.get(FEED_PATH, createFeedSource({ site: 'tools', origin: 'https://openvibe.tools', list: async ({ limit }) => { asked = limit; return rows; }, log: null }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}${FEED_PATH}`;
    const get = async (q, init) => {
        const r = await fetch(`${base}${q}`, init);
        assert.strictEqual(r.headers.get('set-cookie'), null, 'a public list never sets a cookie');
        return r;
    };
    try {
        // A short list is whole.
        rows = [row('a'), row('b')];
        let r = await get('?limit=3');
        assert.strictEqual(r.status, 200);
        assert.strictEqual(asked, 3);
        let d = await r.json();
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a', 'b']);
        assert.strictEqual(d.complete, true, 'fewer rows than asked for: the list is whole');

        // A full list may have more behind it: no flag.
        r = await get('?limit=2');
        d = await r.json();
        assert.strictEqual(d.items.length, 2);
        assert.ok(!('complete' in d), 'as many rows as the limit: maybe more, so no flag');
        rows = [row('a'), row('b'), row('c')];
        d = await (await get('?limit=2')).json();
        assert.ok(!('complete' in d), 'more rows than the limit: no flag');

        // An empty list is whole: the site has nothing public.
        rows = [];
        d = await (await get('')).json();
        assert.deepStrictEqual(d.items, []);
        assert.strictEqual(d.complete, true, 'an empty list is whole');

        // A malformed row may be a real thing the feed cannot read: never whole.
        rows = [row('a'), { id: 'b', type: 'tool', title: 'No address', at }];
        r = await get('?limit=5');
        d = await r.json();
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a']);
        assert.ok(!('complete' in d), 'a row dropped as malformed: no flag');
        const tagWithout = r.headers.get('etag');
        for (const bad of [null, { ...row('x'), url: 'http://openvibe.tools/x' }, { ...row('x'), url: 'https://example.com/x' }, { ...row('x'), at: 'never' }, { ...row('x'), id: 'has/slash' }]) {
            rows = [row('a'), bad];
            assert.ok(!('complete' in await (await get('?limit=5')).json()), `malformed ${JSON.stringify(bad)}: no flag`);
        }
        rows = 'not a list';
        d = await (await get('')).json();
        assert.ok(!('complete' in d), 'list() not giving a list: no flag');

        // A private row or a twin is left out on purpose, not malformed: still whole.
        rows = [row('a'), { ...row('p'), visibility: 'private' }, row('a')];
        r = await get('?limit=5');
        d = await r.json();
        assert.deepStrictEqual(d.items.map((x) => x.id), ['a']);
        assert.strictEqual(d.complete, true, 'private rows and twins do not stop a whole list');

        // The ETag covers the flag: the same items, whole or not, are two answers.
        const tagWith = r.headers.get('etag');
        assert.ok(tagWith && tagWithout && tagWith !== tagWithout, 'the flag changes the ETag');
        assert.strictEqual((await get('?limit=5', { headers: { 'If-None-Match': tagWithout } })).status, 200, 'a tag from the unflagged list does not match');
        assert.strictEqual((await get('?limit=5', { headers: { 'If-None-Match': tagWith } })).status, 304);

        // HEAD: the same headers, no body, no cookie.
        r = await get('?limit=5', { method: 'HEAD' });
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.headers.get('etag'), tagWith);
        assert.strictEqual(await r.text(), '');

        assert.strictEqual(sessionRead, false, 'the handler never reads a session or cookies');
    } finally { server.close(); }
    console.log('feed-source: a whole list says complete, a full or malformed one does not, and the answer is stateless');
})().catch((e) => { console.error(e); process.exit(1); });
