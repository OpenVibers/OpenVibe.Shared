'use strict';
// A person who turned off "Use my public posts for AI training" (the owner, 12-23): /llms-full.txt leaves their pages out,
// and the /.well-known/search facade marks their passages ai-train=no and says no for the whole answer in its headers.
// A page or hit that says nothing keeps the default (yes); one whose lookup failed (train: undefined) says no.
const assert = require('node:assert/strict');
const express = require('express');
const seo = require('../seo');
const agent = require('../agent-layer');

const NO = 'search=yes, ai-input=yes, ai-train=no';

// llms-full: the pages that said no (or could not be read) are not in the file, the others are, in order.
const full = seo.llmsFull({ site: 'Example', summary: 'Docs', base: 'https://example.test/', sections: [
    { title: 'Posts', pages: [
        { title: 'Ann post', url: '/ann', text: 'Ann words.' },
        { title: 'Bob post', url: '/bob', text: 'Bob words.', train: false },
        { title: 'Cat post', url: '/cat', text: 'Cat words.', train: undefined },
        { title: 'Dan post', url: '/dan', text: 'Dan words.', train: true },
    ] },
    { title: 'Only Bob', pages: [{ title: 'Bob again', url: '/bob2', text: 'More Bob.', train: false }] },
    { title: 'Bob section', train: false, pages: [{ title: 'In a no section', url: '/s', text: 'Section words.' }] },
    { title: 'Old shape', url: '/old', body: 'Old body.', train: null },
    { title: 'Old kept', url: '/kept', body: 'Kept body.' },
] });
for (const gone of ['Bob words', 'Cat words', 'More Bob', 'Only Bob', 'Section words', 'Bob section', 'Old body', 'Old shape']) {
    assert.ok(!full.includes(gone), `left out of llms-full: ${gone}`);
}
for (const kept of ['Ann words.', 'Dan words.', 'URL: https://example.test/ann', 'Kept body.']) assert.ok(full.includes(kept), `kept: ${kept}`);
assert.ok(full.indexOf('### Ann post') < full.indexOf('### Dan post'), 'order kept');
// A left-out page is not one of the "more pages" a size limit cut.
const cut = seo.llmsFull({ site: 'Example', summary: 'Docs', base: 'https://example.test/', maxBytes: 1, sections: [
    { title: 'Posts', pages: [{ title: 'A', url: '/a', text: 'a' }, { title: 'B', url: '/b', text: 'b', train: false }] }] });
assert.match(cut, /\(truncated: 1 more page at /);

// The search facade.
let answer;
const fetchImpl = async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => answer });
const app = express();
agent.mount(app, { descriptor: { id: 'blog', name: 'Blog', home: 'https://openvibe.blog/', site: 'openvibe.blog' }, render: () => null,
    search: { url: 'http://search.test', fetchImpl } });
const hit = (name, extra = {}) => ({ title: `${name} post`, url: `https://openvibe.blog/p/${name}`, snippet: `${name} words.`, score: 0.9, site: 'openvibe.blog', ...extra });
const parts = (text) => text.split('\n---\n');

(async () => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const ask = async () => { const r = await fetch(`${base}/.well-known/search?q=words`); return { r, text: await r.text() }; };
    try {
        // Hits made before Search carried `train` say nothing: the answer is as it was, no mark and no header.
        answer = { results: [hit('ann'), hit('dan', { train: true })] };
        let { r, text } = await ask();
        assert.equal(r.status, 200);
        assert.ok(!text.includes('ai-train'), 'no mark when nobody said no');
        assert.equal(r.headers.get('content-signal'), null);
        assert.equal(r.headers.get('x-robots-tag'), null);
        const yesTag = r.headers.get('etag');

        // Bob said no, Cat's lookup failed, Eve's nested document said no: each passage is marked, Ann's is not.
        answer = { results: [hit('ann'), hit('bob', { train: false }), hit('cat', { train: undefined }), hit('eve', { document: { train: false } })] };
        ({ r, text } = await ask());
        assert.equal(r.status, 200);
        const [ann, bob, cat, eve] = parts(text);
        assert.ok(ann.includes('ann words.') && !ann.includes('ai-train'), 'a yes passage has no mark');
        for (const [who, part] of [['bob', bob], ['cat', cat], ['eve', eve]]) {
            assert.ok(part.includes(`${who} words.`), `${who} stays searchable`);
            assert.ok(part.includes(`> Content-Signal: ${NO}`), `${who} is marked ai-train=no`);
        }
        assert.equal(r.headers.get('content-signal'), NO, 'one no makes the whole answer say no');
        assert.equal(r.headers.get('x-robots-tag'), 'noai, noimageai');

        // Changed while it waited: Ann turns it off between two asks; the second answer and its tag follow.
        answer = { results: [hit('ann', { train: false }), hit('dan', { train: true })] };
        ({ r, text } = await ask());
        assert.ok(parts(text)[0].includes(`> Content-Signal: ${NO}`));
        assert.notEqual(r.headers.get('etag'), yesTag, 'a cached yes answer is not reused');
        const noTag = r.headers.get('etag');
        const again = await fetch(`${base}/.well-known/search?q=words`, { headers: { 'if-none-match': yesTag } });
        assert.equal(again.status, 200, 'the old yes copy is not confirmed');
        assert.equal(again.headers.get('content-signal'), NO);
        assert.equal(again.headers.get('etag'), noTag);
        await again.text();
    } finally {
        await new Promise((r) => server.close(r));
    }

    // The twin path (noTraining) keeps what the site set: a site whose middleware says noindex before the layer still
    // says noindex on a no answer, with noai, noimageai beside it (it was replaced by 'noai, noimageai' alone).
    for (const [had, want] of [['noindex', 'noindex, noai, noimageai'], ['googlebot: noindex', 'googlebot: noindex, noai, noimageai'],
        ['index, noai, noimageai', 'index, noai, noimageai']]) {
        const site = express();
        site.use((req, res, next) => { res.setHeader('X-Robots-Tag', had); next(); });
        agent.mount(site, { descriptor: { id: 'blog', name: 'Blog', home: 'https://openvibe.blog/', site: 'openvibe.blog' }, render: () => null,
            search: { url: 'http://search.test', fetchImpl } });
        const kept = site.listen(0, '127.0.0.1');
        await new Promise((r) => kept.once('listening', r));
        try {
            answer = { results: [hit('bob', { train: false })] };
            const r = await fetch(`http://127.0.0.1:${kept.address().port}/.well-known/search?q=words`);
            await r.text();
            assert.equal(r.headers.get('x-robots-tag'), want, `the site's ${had} stays`);
            assert.equal(r.headers.get('content-signal'), NO);
            answer = { results: [hit('ann')] };
            const yes = await fetch(`http://127.0.0.1:${kept.address().port}/.well-known/search?q=words`);
            await yes.text();
            assert.equal(yes.headers.get('x-robots-tag'), had, 'a yes answer leaves the site header alone');
            assert.equal(yes.headers.get('content-signal'), null);
        } finally {
            await new Promise((r) => kept.close(r));
        }
    }
    console.log('no-train llms-full and search: ok');
})().catch((err) => { console.error(err); process.exit(1); });
