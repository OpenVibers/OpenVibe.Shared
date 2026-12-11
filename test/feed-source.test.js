'use strict';
// feed-source (4.400.0; the owner, 12-11: the feed "is missing stuff and missing some sites … made more modular"): a site
// publishes its newest public things at /api/v1/feed/public with one function, and Network reads every site the same way.
// A bad row is left out, never the whole list; a private thing never leaves the site; an unchanged list answers 304.
const assert = require('assert');
const express = require('express');
const { createFeedSource, normaliseItem, FEED_PATH } = require('../feed-source');

(async () => {
    const at = '2026-12-11T10:00:00.000Z';
    let rows = [
        { id: 'tool_pdf', type: 'tool', kind: 'update', title: 'PDF to text', text: 'Turn a PDF into plain text.', url: 'https://openvibe.tools/pdf-to-text', picture: 'https://openvibe.tools/p/pdf.png', at, counts: { views: 12, bad: -1 } },
        { id: 'tool_new', type: 'tool', kind: 'nonsense', title: '  Image   resizer ', url: 'https://openvibe.tools/resize', at: '2026-12-11T11:00:00Z', actor: { subject: 'usr_01KKT9AC60KM7CRTB3WN1Z8P56', name: 'Alex' } },
        { id: 'secret', type: 'tool', title: 'Private', url: 'https://openvibe.tools/x', at, visibility: 'private' },
        { id: 'elsewhere', type: 'tool', title: 'Off site', url: 'https://example.com/x', at },
        { id: 'insecure', type: 'tool', title: 'Plain http', url: 'http://openvibe.tools/x', at },
        { id: 'has/slash', type: 'tool', title: 'Bad id', url: 'https://openvibe.tools/y', at },
        { id: 'no_time', type: 'tool', title: 'No time', url: 'https://openvibe.tools/z' },
        { id: 'tool_pdf', type: 'tool', title: 'A twin', url: 'https://openvibe.tools/pdf-to-text', at },
        null,
    ];
    let fail = false;
    const app = express();
    app.get(FEED_PATH, createFeedSource({ site: 'tools', siteName: 'Tools', origin: 'https://openvibe.tools', list: async () => { if (fail) throw new Error('db down'); return rows; }, log: null }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}${FEED_PATH}`;
    try {
        let r = await fetch(`${base}?limit=500`);
        assert.strictEqual(r.status, 200);
        assert.strictEqual(r.headers.get('access-control-allow-origin'), '*');
        const tag = r.headers.get('etag');
        const d = await r.json();
        assert.deepStrictEqual([d.site, d.site_name], ['tools', 'Tools']);
        assert.deepStrictEqual(d.items.map((x) => x.id), ['tool_new', 'tool_pdf'], 'newest first; private, off-site, http, bad ids, no time and twins left out');
        assert.strictEqual(d.items[0].title, 'Image resizer', 'spaces tidied');
        assert.strictEqual(d.items[0].kind, 'update', 'an unknown kind is an update');
        assert.deepStrictEqual(d.items[0].actor, { subject: 'usr_01KKT9AC60KM7CRTB3WN1Z8P56', name: 'Alex' });
        assert.deepStrictEqual(d.items[1].counts, { views: 12 }, 'only whole, non-negative counts');
        assert.ok(d.generated_at);
        // Unchanged: 304, also for a weak tag (gzip on the way).
        r = await fetch(base, { headers: { 'If-None-Match': `W/${tag}` } });
        assert.strictEqual(r.status, 304);
        rows = rows.slice(1);
        r = await fetch(base, { headers: { 'If-None-Match': tag } });
        assert.strictEqual(r.status, 200, 'a changed list answers again');
        assert.strictEqual((await fetch(`${base}?limit=1`).then((x) => x.json())).items.length, 1);
        fail = true;
        r = await fetch(base);
        assert.strictEqual(r.status, 503, 'a failing list says so, never an empty list that looks real');
    } finally { server.close(); }
    assert.strictEqual(normaliseItem({ id: 'a', type: 'b', title: 't', url: 'https://openvibe.news/s', at }, { origin: 'https://openvibe.news' }).kind, 'update');
    assert.strictEqual(normaliseItem({ id: 'a', type: 'b', title: 't', url: 'https://www.openvibe.news/s', at }, { origin: 'https://openvibe.news' }).url, 'https://www.openvibe.news/s', 'a subdomain of the origin is the site');
    assert.throws(() => createFeedSource({ site: 'Bad Site', list: () => [] }), /site/);
    console.log('feed-source: a site publishes its public things one way, and a bad row never breaks the list');
})().catch((e) => { console.error(e); process.exit(1); });
