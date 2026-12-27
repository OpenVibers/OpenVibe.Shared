'use strict';
// A page kept out of search indexes (X-Robots-Tag or a robots meta: noindex or none) has no Markdown copy made from it, however it is
// cached; a copy render() makes of such a page says noindex in its header.
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../agent-layer');
const descriptor = { id: 'example', name: 'Example', home: 'https://example.com/' };
const page = (title, head = '') => `<!doctype html><html><head><title>${title}</title>${head}</head><body><main><h1>${title}</h1><p>Hello</p></main></body></html>`;
const meta = (name, content) => `<meta name="${name}" content="${content}">`;
const app = express();
agent.mount(app, {
    descriptor,
    render: (path) => (path === '/rendered-hidden' ? { html: page('Rendered hidden', meta('robots', 'noindex, follow')) }
        : path === '/rendered-none' ? { html: page('Rendered none', meta('robots', 'none')) }
            : path === '/rendered-open' ? { html: page('Rendered open', meta('robots', 'index, follow')) }
                : path === '/rendered-commented' ? { html: page('Rendered commented', `<!-- ${meta('robots', 'noindex')} -->`) } : null),
});
const pub = (res, html) => res.set('Cache-Control', 'public, max-age=60').type('html').send(html);
app.get('/open', (_req, res) => pub(res, page('Open')));
app.get('/header', (_req, res) => { res.set('X-Robots-Tag', 'noindex'); pub(res, page('Header hidden')); });
app.get('/header-none', (_req, res) => { res.set('X-Robots-Tag', 'none'); pub(res, page('Header none')); });
app.get('/header-bot', (_req, res) => { res.set('X-Robots-Tag', 'googlebot: noindex'); pub(res, page('Header bot')); });
app.get('/meta', (_req, res) => pub(res, page('Meta hidden', meta('robots', 'noindex, follow'))));
app.get('/meta-none', (_req, res) => pub(res, page('Meta none', meta('ROBOTS', 'none'))));
app.get('/meta-bot', (_req, res) => pub(res, page('Meta bot', meta('googlebot', 'noindex'))));
app.get('/meta-encoded', (_req, res) => pub(res, page('Meta encoded', meta('robots', 'follow,&#32;noindex'))));
// Robots markup that is not the page's active robots meta: a comment, script text, a <template>, an <svg> child.
const inert = {
    '/commented': `<!-- ${meta('robots', 'noindex')} -->`,
    '/scripted': `<script>const tag = '${meta('robots', 'noindex')}';</script>`,
    '/templated': `<template>${meta('googlebot', 'none')}</template>`,
    '/svg': `<svg><meta name="robots" content="noindex"/></svg>`,
};
for (const [path, head] of Object.entries(inert)) app.get(path, (_req, res) => pub(res, page(`Inert ${path.slice(1)}`, head)));
app.get('/commented-and-active', (_req, res) => pub(res, page('Commented and active', `<!-- ${meta('robots', 'index')} -->${meta('robots', 'noindex')}`)));
app.get('/noscript', (_req, res) => pub(res, page('Noscript', `<noscript>${meta('robots', 'noindex')}</noscript>`)));
app.get('/meta-other', (_req, res) => pub(res, page('Meta other', '<meta name="description" content="noindex none">')));
app.use((_req, res) => res.status(404).type('html').send(page('No such page')));

(async () => {
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const get = (path, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers, redirect: 'manual' });
    try {
        // a public page with nothing against indexing keeps its copy, and a description that happens to hold the words is not a robots meta
        for (const [path, title] of [['/open.md', 'Open'], ['/meta-other.md', 'Meta other']]) {
            const res = await get(path);
            assert.equal(res.status, 200, path); assert.ok((await res.text()).includes(`# ${title}`), path);
            assert.equal(res.headers.get('x-robots-tag'), null, `${path} says nothing about indexing`);
        }

        // commented-robots-is-not-active: robots markup in a comment, script text, a <template> or an <svg> is not the page's robots
        // meta, so an otherwise public page keeps its ordinary copy
        for (const path of Object.keys(inert)) {
            const res = await get(`${path}.md`);
            assert.equal(res.status, 200, `${path}.md`); assert.ok((await res.text()).includes(`# Inert ${path.slice(1)}`), `${path}.md has the title`);
            assert.equal(res.headers.get('x-robots-tag'), null, `${path}.md says nothing about indexing`);
        }
        const renderedCommented = await get('/rendered-commented.md');
        assert.equal(renderedCommented.status, 200); assert.ok((await renderedCommented.text()).includes('# Rendered commented'));
        assert.equal(renderedCommented.headers.get('x-robots-tag'), null, 'a render() page with a commented noindex is not told noindex');

        // a cacheable page that says noindex or none, in its header or its robots meta, has no copy, by name or by Accept; a commented
        // index beside an active noindex does not undo it, and a <noscript> meta is read by a crawler that runs no script
        for (const path of ['/header', '/header-none', '/header-bot', '/meta', '/meta-none', '/meta-bot', '/meta-encoded', '/commented-and-active', '/noscript']) {
            const named = await get(`${path}.md`); const text = await named.text();
            assert.equal(named.status, 404, `${path}.md`); assert.ok(!/hidden|none|bot|encoded|active|noscript/i.test(text.replace('# Not found', '')), `${path}.md says nothing of the page`);
            assert.ok(!/public/.test(named.headers.get('cache-control') || ''), `${path}.md is not kept by caches as a copy`);
            const byAccept = await get(path, { accept: 'text/markdown' });
            assert.match(byAccept.headers.get('content-type'), /^text\/html/, `${path} by Accept is the page itself`);
            await byAccept.text();
        }

        // a copy render() makes of a page that says noindex or none says noindex in its header; an open one says nothing
        for (const path of ['/rendered-hidden.md', '/rendered-none.md']) {
            const res = await get(path);
            assert.equal(res.status, 200, path); await res.text();
            assert.match(res.headers.get('x-robots-tag') || '', /(?:^|,\s*)noindex(?:,|$)/, `${path} says noindex`);
        }
        const open = await get('/rendered-open.md'); await open.text();
        assert.equal(open.status, 200); assert.equal(open.headers.get('x-robots-tag'), null);

        // the reader alone
        assert.equal(agent.saysNoIndex(page('x', meta('robots', 'index, follow'))), false);
        assert.equal(agent.saysNoIndex(page('x', "<meta content='noindex' name='bingbot'>")), true);
        assert.equal(agent.saysNoIndex('', ['index', 'googlebot: none']), true);
        assert.equal(agent.saysNoIndex(page('x', '<meta data-name="robots" name="viewport" content="noindex">')), false);
        assert.equal(agent.saysNoIndex(page('x', `<!-- ${meta('robots', 'noindex')} -->`)), false);
        assert.equal(agent.saysNoIndex(page('x', `<textarea>${meta('robots', 'noindex')}</textarea>`)), false);
        assert.equal(agent.saysNoIndex(page('x', meta('robots', 'follow,&#32;none'))), true);
        assert.equal(agent.saysNoIndex(page('x', meta(' Robots ', 'NOINDEX'))), true);
        console.log('agent-layer-noindex: ok');
    } finally {
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
