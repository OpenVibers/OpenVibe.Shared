'use strict';
// feed-source carries a view ref: a site that shows an item from /api/v1/feed/public can count and show its views
// under the item's own ref (news:story:12, meme:entry:7 …), the one ov-views.js reads. The ref is optional, an item
// without one is served as before, and a value that is not such a ref is dropped while the item stays.
const assert = require('assert');
const express = require('express');
const { createFeedSource, normaliseItem, FEED_PATH } = require('../feed-source');

(async () => {
    const at = '2026-12-31T10:00:00.000Z';
    const row = (id, extra) => ({ id, type: 'story', kind: 'news', title: `Story ${id}`, url: `https://openvibe.news/stories/${id}`, at, ...extra });
    const rows = [
        row('12', { view_ref: 'news:story:12' }),
        row('13'),
        row('14', { view_ref: 'news:story:' }),                       // no id
        row('15', { view_ref: 'News:Story:15' }),                     // not the ref's own shape
        row('16', { view_ref: 'news:story:16\n17' }),                 // a control character in the id
        row('17', { view_ref: { service: 'news', kind: 'story', id: '17' } }),
        row('18', { view_ref: `news:story:${'9'.repeat(201)}` }),    // an id longer than 200 characters
    ];
    const app = express();
    app.get(FEED_PATH, createFeedSource({ site: 'news', siteName: 'News', origin: 'https://openvibe.news', list: async () => rows, log: null }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try {
        const res = await fetch(`http://127.0.0.1:${server.address().port}${FEED_PATH}`);
        assert.strictEqual(res.status, 200);
        const { items } = await res.json();
        const refOf = (id) => { const it = items.find((x) => x.id === id); assert.ok(it, `story ${id} is listed`); return it.view_ref; };
        assert.strictEqual(refOf('12'), 'news:story:12', 'a story that names its ref is served with it');
        for (const id of ['13', '14', '15', '16', '17', '18']) assert.strictEqual(refOf(id), undefined, `story ${id} has no ref on the wire`);
        assert.strictEqual(items.length, rows.length, 'a ref that is not one never costs the list its item');
    } finally { server.close(); }

    // What a site may name: the item's own ref, an id of 1-200 characters, colons in the id after the first two.
    const item = (view_ref) => normaliseItem({ id: 'x', type: 'story', title: 'T', url: 'https://openvibe.news/s', at, view_ref }, { origin: 'https://openvibe.news' });
    assert.strictEqual(item('news:story:12').view_ref, 'news:story:12');
    assert.strictEqual(item('media:vod:a:b').view_ref, 'media:vod:a:b');
    assert.strictEqual(item('news:story:' + '9'.repeat(200)).view_ref, 'news:story:' + '9'.repeat(200), '200 characters of id');
    for (const bad of ['', 'news:story', 'news:story:', ':story:1', 'news::1', '1news:story:1', 'news:Story:1', 'news:story:' + '9'.repeat(201), 'news:story:1\n', 12, null, ['news:story:1']]) {
        assert.strictEqual(item(bad).view_ref, undefined, `not a view ref: ${JSON.stringify(bad)}`);
    }
    console.log('feed-source: an item may name its own view ref, and one that is not a ref is dropped, never the item');
})().catch((e) => { console.error(e); process.exit(1); });
