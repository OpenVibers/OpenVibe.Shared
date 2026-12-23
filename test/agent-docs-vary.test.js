'use strict';
// Ask 39 (12-20): pages ready for agents. HTML stays the default; every page that also answers Markdown says Vary: Accept,
// even when the site's own route answers it (Tools, Video and Help did not on 12-23); a private page refuses its twin the
// way it refuses its HTML; Markdown carries no script or style text; a site with an API answers /docs/agents.
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../agent-layer');
const hosp = require('../agent-hospitality');

const withApi = { id: 'tools', name: 'OpenVibe.Tools', home: 'https://openvibe.tools/', api: '/api/v1', openapi: '/api/v1/openapi.json', mcp: { url: '/mcp' }, policy: { rateLimit: { requestsPerMinute: 60 } } };
const page = (title, extra = '') => `<!doctype html><html><head><title>${title}</title><style>.x{color:red}</style></head><body><main><h1>${title}</h1><p>Hello</p>${extra}<script>window.secret = function () { return 1; };</script></main></body></html>`;
const pub = (res, html) => res.set('Cache-Control', 'public, max-age=60').type('html').send(html);

function site(descriptor, own) {
    const app = express();
    agent.mount(app, { descriptor });
    if (own) own(app);
    app.get('/', (_req, res) => { res.set('Vary', 'Cookie'); pub(res, page('Home', '<style>p{margin:0}</style><noscript>x</noscript>')); });
    app.get('/raw', (_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'public', Vary: 'Origin' }); res.end(page('Raw')); });
    app.get('/star', (_req, res) => { res.set('Vary', '*'); pub(res, page('Star')); });
    app.get('/api/v1/thing', (_req, res) => res.json({ ok: true }));
    app.get('/settings', (_req, res) => res.status(401).type('html').send(page('Sign in first')));
    app.get('/staff', (_req, res) => res.status(403).type('html').send(page('Staff only')));
    app.use((_req, res) => res.status(404).type('html').send(page('No such page')));
    return app;
}

async function serve(app, run) {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    try { await run((path, headers = {}) => fetch(base + path, { headers, redirect: 'manual' })); } finally { server.close(); }
}
const MD = { accept: 'text/markdown' };
const BROWSER = { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' };
const varies = (res) => String(res.headers.get('vary') || '').split(',').map((v) => v.trim().toLowerCase());

(async () => {
    await serve(site(withApi), async (get) => {
        // HTML stays the default, and the site's own HTML says it varies by Accept, whatever Vary the route set.
        for (const headers of [{}, BROWSER, { accept: '*/*' }]) {
            const res = await get('/', headers);
            assert.equal(res.status, 200);
            assert.match(res.headers.get('content-type'), /^text\/html/, `HTML for ${JSON.stringify(headers)}`);
            assert.deepEqual(varies(res), ['cookie', 'accept'], 'the route\'s own Vary is kept and Accept is added once');
        }
        assert.deepEqual(varies(await get('/raw')), ['origin', 'accept'], 'a Vary handed to writeHead gets Accept too');
        assert.deepEqual(varies(await get('/star')), ['*'], 'Vary: * is left alone');
        assert.ok(!varies(await get('/api/v1/thing')).includes('accept'), 'an API answer has no Markdown form and no Vary: Accept');

        // The Markdown form: same page, Vary: Accept, no script or style text.
        for (const [path, headers] of [['/', MD], ['/index.md', {}]]) {
            const res = await get(path, headers);
            assert.equal(res.status, 200);
            assert.match(res.headers.get('content-type'), /^text\/markdown/);
            assert.ok(varies(res).includes('accept'));
            const text = await res.text();
            assert.match(text, /# Home/);
            assert.doesNotMatch(text, /window\.secret|function \(|color:red|margin:0|<script|<style/, 'no script or style text in the Markdown');
        }

        // A private page refuses both forms with the same status.
        for (const [path, status] of [['/settings', 401], ['/staff', 403]]) {
            const html = await get(path);
            assert.equal(html.status, status);
            const byAccept = await get(path, MD);
            assert.equal(byAccept.status, status, `${path} by Accept refuses as its HTML does`);
            const named = await get(`${path}.md`);
            assert.equal(named.status, status, `${path}.md refuses as its HTML does`);
            assert.match(named.headers.get('content-type'), /^text\/markdown/);
            assert.equal(named.headers.get('cache-control'), 'no-store');
            const body = await named.text();
            assert.doesNotMatch(body, /Sign in first|Staff only/, 'the refusal shows nothing of the page');
            assert.match(body, /not public/);
        }

        // /docs/agents: a Frame page people can read, with the same facts in its Markdown form.
        const html = await get('/docs/agents');
        assert.equal(html.status, 200);
        assert.match(html.headers.get('content-type'), /^text\/html/);
        assert.ok(varies(html).includes('accept'));
        const doc = await html.text();
        assert.match(doc, /<h1>For AI agents<\/h1>/);
        assert.match(doc, /class="ovk-row"/, 'Kit rows (56 px targets)');
        assert.match(doc, /kit\.css/, 'drawn with the Kit stylesheet');
        assert.match(doc, /href="https:\/\/openvibe\.tools\/api\/v1\/openapi\.json"/);
        assert.match(doc, /rel="alternate" type="text\/markdown" href="\/docs\/agents\.md"/);
        for (const [path, headers] of [['/docs/agents.md', {}], ['/docs/agents', MD], ['/docs/agents/', MD]]) {
            const res = await get(path, headers);
            assert.equal(res.status, 200, path);
            assert.match(res.headers.get('content-type'), /^text\/markdown/);
            const md = await res.text();
            assert.match(md, /^## Act for a person$/m);
            for (const needle of ['https://openvibe.tools/api/v1/openapi.json', 'https://openvibe.tools/mcp', hosp.NETWORK.mcp.url, 'https://openvibe.tools/llms.txt', '60 requests a minute', 'Accept: text/markdown']) {
                assert.ok(md.includes(needle), `${path} names ${needle}`);
            }
            assert.doesNotMatch(md, /<script|<style|OpenVibeNavbar|function \(/, 'no Frame script in the Markdown');
        }
    });

    // A site with no API has no such page; a site's own /docs/agents route wins.
    await serve(site({ id: 'blog', name: 'OpenVibe.Blog', home: 'https://openvibe.blog/' }), async (get) => {
        assert.equal((await get('/docs/agents')).status, 404);
        assert.equal((await get('/docs/agents.md')).status, 404);
    });
    await serve(site(withApi, (app) => app.get('/docs/agents', (_req, res) => pub(res, page('Our own agents page')))), async (get) => {
        assert.match(await (await get('/docs/agents')).text(), /Our own agents page/);
        assert.match(await (await get('/docs/agents', MD)).text(), /# Our own agents page/, 'its Markdown is made from the site\'s own page');
    });
    await serve(site({ ...withApi, forAgents: false }), async (get) => {
        assert.equal((await get('/docs/agents')).status, 404, 'forAgents: false leaves it off');
    });

    // Headers handed to writeHead in Node's other forms keep working and get Accept (x-powered-by off, as helmet does:
    // then nothing is set before the route, and a setHeader in front of [[name, value]] made Node throw, a 500).
    const FROZEN = Object.freeze({ 'Content-Type': 'text/html', 'Cache-Control': 'public', Vary: 'Origin' });
    const FLAT = Object.freeze(['Content-Type', 'text/html', 'Vary', 'Origin']);
    await serve(site(withApi, (app) => {
        app.disable('x-powered-by');
        app.get('/pairs', (_req, res) => { res.writeHead(200, [['Content-Type', 'text/html'], ['Vary', 'Origin']]); res.end(page('Pairs')); });
        app.get('/pairs-plain', (_req, res) => { res.writeHead(200, [['Content-Type', 'text/html']]); res.end(page('Pairs')); });
        app.get('/flat', (_req, res) => { res.writeHead(200, FLAT); res.end(page('Flat')); });
        app.get('/flat-kept', (_req, res) => { res.setHeader('Vary', 'Cookie'); res.writeHead(200, ['Content-Type', 'text/html']); res.end(page('Flat')); });
        app.get('/frozen', (_req, res) => { res.writeHead(200, FROZEN); res.end(page('Frozen')); });
    }), async (get) => {
        for (const [path, want] of [['/pairs', ['origin', 'accept']], ['/pairs-plain', ['accept']], ['/flat', ['origin', 'accept']], ['/flat-kept', ['cookie', 'accept']], ['/frozen', ['origin', 'accept']]]) {
            const res = await get(path);
            assert.equal(res.status, 200, `${path} answers as it does without the layer`);
            assert.deepEqual(varies(res), want, `${path} keeps its Vary and gets Accept`);
        }
        assert.equal(FROZEN.Vary, 'Origin', 'the route\'s own headers object is not changed');
        assert.deepEqual(FLAT, ['Content-Type', 'text/html', 'Vary', 'Origin']);
    });

    // llms.txt names the page only on a site with an API, and only where the layer answers it.
    const links = (d) => hosp.llmsSection({ descriptor: d }).links.map((l) => l.url);
    assert.ok(links(withApi).includes('https://openvibe.tools/docs/agents'));
    assert.ok(!links({ id: 'blog', home: 'https://openvibe.blog/' }).some((u) => /docs\/agents/.test(u)));
    assert.ok(!links({ ...withApi, forAgents: false }).some((u) => /docs\/agents/.test(u)), 'forAgents: false: no page, no link to it');
    console.log('agent-docs-vary: ok');
})().catch((error) => { console.error(error); process.exit(1); });
