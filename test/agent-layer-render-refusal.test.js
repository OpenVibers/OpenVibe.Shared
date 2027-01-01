'use strict';
// A site with its own renderer can decline a named Markdown twin without an automatic page read.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const agent = require('../agent-layer');

(async () => {
    const app = express();
    let native = 0;
    agent.mount(app, {
        descriptor: { id: 'example', name: 'Example', home: 'https://example.invalid' },
        auto: false, search: false,
        async render(path) {
            if (path === '/one') return { status: 401 };
            if (path === '/two') return { status: 403, html: '<main>Ignored fixture</main>' };
            if (path === '/guide') return { html: '<main><h1>Public guide</h1></main>' };
            return null;
        },
    });
    app.use((req, res) => {
        native++;
        res.status(req.path === '/one' ? 401 : 403).type('text').send('Site response');
    });
    const server = app.listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const get = (suffix, opts) => fetch('http://127.0.0.1:' + server.address().port + suffix, opts);
        for (const [path, status, title] of [['/one', 401, 'Sign-in needed'], ['/two', 403, 'Not allowed']]) {
            for (const suffix of ['.md', '?format=markdown']) {
                for (const method of ['GET', 'HEAD']) {
                    const r = await get(path + suffix, { method });
                    assert.equal(r.status, status, method + ' ' + path + suffix);
                    assert.match(r.headers.get('content-type'), /^text\/markdown/);
                    assert.equal(r.headers.get('cache-control'), 'no-store');
                    assert.equal(await r.text(), method === 'HEAD' ? '' : '# ' + title + '\n\nThis page is not public.\n');
                }
            }
        }
        assert.equal((await get('/missing.md')).status, 404);
        const guide = await get('/guide.md');
        assert.equal(guide.status, 200);
        assert.match(await guide.text(), /Public guide/);
        assert.equal(native, 0, 'no automatic page reads');
        for (const accept of ['text/html', 'text/markdown']) {
            const r = await get('/one', { headers: { accept } });
            assert.equal(r.status, 401);
            assert.equal(await r.text(), 'Site response', 'without a named twin the site answers');
        }
        assert.equal(native, 2);
    } finally { server.close(); }
    console.log('agent layer: named twins keep explicit renderer refusals with auto off');
})().catch((e) => { console.error(e); process.exitCode = 1; });
