'use strict';
// A site that mounts the layer for agent.json alone keeps its own Markdown (4.370.1): OpenVibe.AI's /index.md goes to Exchange's twin, and
// its creations.md is a list of its own. A page it has no Markdown for still gets a twin.
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../agent-layer');

const page = (title) => `<!doctype html><html><head><title>${title}</title></head><body><main><h1>${title}</h1><p>Words.</p></main></body></html>`;
const asked = [];
const app = express();
agent.mount(app, { descriptor: { id: 'example', name: 'Example', home: 'https://example.com/' } });
app.use((req, _res, next) => { asked.push({ url: req.url, cookie: req.headers.cookie, auth: req.headers.authorization, probe: Boolean(req.headers['x-ov-twin']) }); next(); });
app.get(['/', '/index.md'], (req, res, next) => (req.path.endsWith('.md') || req.accepts(['html', 'text/markdown']) === 'text/markdown' ? res.redirect(301, 'https://other.example/index.md') : next()));
app.get('/api/v1/list.md', (_req, res) => res.type('text/markdown').send('# The list\n'));
app.get('/guide.md', (req, res) => res.type('text/markdown').set('Cache-Control', 'private').send(`# Our own guide${req.headers.cookie ? ' for you' : ''}\n`));
app.get('/private.md', (_req, res) => res.status(401).type('text/plain').send('sign in'));
app.get(['/', '/guide', '/plain', '/app'], (req, res) => res.set('Cache-Control', 'public, max-age=60').type('html').send(page(`Page ${req.path}`)));
app.get('/app/*rest', (_req, res) => res.set('Cache-Control', 'public, max-age=60').type('html').send(page('One page for every address')));
app.get('/repo/README.md', (_req, res) => res.set('Cache-Control', 'public').type('html').send(page('The README, drawn')));
app.use((_req, res) => res.status(404).type('html').send(page('No such page')));

(async () => {
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = async (path, headers = {}) => { const r = await fetch(base + path, { headers, redirect: 'manual' }); return { status: r.status, type: r.headers.get('content-type') || '', to: r.headers.get('location'), text: await r.text() }; };
    try {
        assert.deepEqual([(await get('/index.md')).status, (await get('/index.md')).to], [301, 'https://other.example/index.md'], 'its own redirect, not the page behind it');
        assert.equal((await get('/', { accept: 'text/markdown' })).to, 'https://other.example/index.md', 'and by Accept');
        assert.equal((await get('/api/v1/list.md')).text, '# The list\n', 'its own list, under a path that never has a twin');
        assert.equal((await get('/guide.md', { cookie: 'a=b' })).text, '# Our own guide for you\n', 'its own file answers the reader, session and all');
        assert.equal((await get('/private.md')).status, 401, 'a refusal is an answer');
        const made = await get('/plain.md'); assert.equal(made.status, 200); assert.match(made.type, /^text\/markdown/); assert.ok(made.text.includes('# Page /plain'), 'a page without Markdown gets a twin');
        assert.match((await get('/plain', { accept: 'text/markdown' })).type, /^text\/markdown/);
        assert.match((await get('/plain', { accept: 'text/html' })).type, /^text\/html/);
        const missing = await get('/nothing.md'); assert.equal(missing.status, 404); assert.ok(missing.text.includes('No such page'), 'the site\'s own 404');
        const readme = await get('/repo/README.md'); assert.deepEqual([readme.status, readme.text.includes('The README, drawn')], [200, true], 'a page whose address ends in .md is that page');
        asked.length = 0; await get('/plain.md', { cookie: 'a=b', authorization: 'Bearer t' });
        assert.ok(asked.length >= 2 && asked.filter((a) => a.probe).every((a) => !a.cookie && !a.auth), 'the layer asks without a session');
        assert.equal(JSON.parse((await get('/.well-known/agent.json')).text).name, 'Example');
        console.log('agent-layer own: a site\'s own Markdown, redirects and refusals come first; the rest gets a twin');
    } finally { server.close(); }
})().catch((err) => { console.error(err); process.exit(1); });
