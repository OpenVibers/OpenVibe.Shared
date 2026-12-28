'use strict';
// The agent layer tells render() which host the reader asked for, so a service that answers for more than one site
// (openvibe.chat and openvibe.party) renders the twin of the site that was asked for.
//   node test/agent-layer-render-host.test.js
const assert = require('node:assert/strict');
const express = require('express');
const http = require('node:http');
const agent = require('../agent-layer');

(async () => {
    const app = express();
    const seen = [];
    agent.mount(app, {
        descriptor: { id: 'party', name: 'OpenVibe.Party', home: 'https://openvibe.party', search: false, llmsFull: false },
        render: async (path, options = {}) => { seen.push({ path, host: options.host, query: String(options.query || '') }); return { html: '<html><head><title>Watch together</title><meta name="robots" content="index, follow"></head><body><main><h1>Watch together</h1></main></body></html>' }; },
    });
    const server = app.listen(0);
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        // A reader that asks for the site by name: fetch() will not send a Host header of its own, so the request is made by hand.
        const ask = (path) => new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port: server.address().port, path, method: 'GET', headers: { host: 'openvibe.party', accept: 'text/markdown' } }, (res) => {
                let text = '';
                res.on('data', (c) => { text += c; });
                res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '' }));
            });
            req.on('error', reject);
            req.end();
        });
        const res = await ask('/index.md');
        assert.strictEqual(res.status, 200);
        assert.match(res.type, /text\/markdown/);
        assert.deepStrictEqual(seen, [{ path: '/', host: 'openvibe.party', query: '' }], 'render is told the host and the path of the page');
        const withQuery = await ask('/?format=markdown&a=1');
        assert.strictEqual(withQuery.status, 200);
        assert.strictEqual(seen[1].query, 'a=1', 'and the query the reader gave');
        // The site's own agent.json: a site with no full-text file and no search says so instead of naming what 404s.
        const card = await ask('/.well-known/agent.json');
        assert.strictEqual(card.status, 200);
        const manifest = JSON.parse(await new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port: server.address().port, path: '/.well-known/agent.json', headers: { host: 'openvibe.party' } }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => resolve(text)); });
            req.on('error', reject);
            req.end();
        }));
        assert.strictEqual(manifest.home, 'https://openvibe.party');
        assert.strictEqual(manifest.llmsFull, undefined, 'no full-text file is named');
        assert.strictEqual(manifest.search, undefined, 'no search address is named');
        assert.strictEqual(manifest.llms, 'https://openvibe.party/llms.txt');
    } finally { server.close(); }
    console.log('agent layer: render() is told which host the reader asked for');
})().catch((e) => { console.error(e); process.exit(1); });
