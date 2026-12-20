'use strict';
// Search for agents (plan-agent-web item 04): every site mounted with the shared agent layer answers
// GET|QUERY /.well-known/search with Markdown passages from public pages, delegating to OpenVibe.Search's fabric
// scoped to its own host. Anonymous responses cache publicly with an ETag; an Authorization header is forwarded and
// never cached; empty/huge queries are handled locally; unavailable search answers 503 + Retry-After.
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const agent = require('../agent-layer');

const descriptor = { id: 'blog', name: 'Blog', purpose: 'Public writing', home: 'https://openvibe.blog/', site: 'openvibe.blog' };
let calls = [];
let upstreamStatus = 200;
let answer = {
    results: [
        { title: 'Solar guide', url: 'https://openvibe.blog/p/solar', snippet: 'Make solar work at home.', score: 0.95, site: 'openvibe.blog' },
        { title: 'Other site', url: 'https://elsewhere.example/x', snippet: 'Not this host.', score: 0.5, site: 'elsewhere.example' },
    ],
};
const fetchImpl = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (upstreamStatus !== 200) return { ok: false, status: upstreamStatus, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => answer };
};
const app = express();
agent.mount(app, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
app.use((req, res) => res.status(404).end());

const server = app.listen(0, '127.0.0.1');
const ready = new Promise((resolve) => server.once('listening', resolve));
const queryHttp = (base, path, body, headers = {}) => new Promise((resolve, reject) => {
    const u = new URL(path, base);
    const req = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method: 'QUERY', headers: { 'content-type': 'text/plain', ...headers } }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { text += c; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end(body);
});

(async () => {
    await ready;
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const first = await fetch(`${base}/.well-known/search?q=solar&limit=50`);
        assert.equal(first.status, 200);
        assert.equal(first.headers.get('content-type'), 'text/markdown; charset=utf-8');
        assert.equal(first.headers.get('cache-control'), 'public, max-age=60');
        assert.match(first.headers.get('vary'), /Accept/);
        assert.match(first.headers.get('vary'), /Authorization/);
        const text = await first.text();
        assert.match(text, /^# Search results for: "solar"/);
        assert.match(text, /## https:\/\/openvibe\.blog\/p\/solar\.md \(score: 0\.95\)/);
        assert.match(text, /\*\*Solar guide\*\*/);
        assert.match(text, /Make solar work at home\./);
        assert.ok(!text.includes('Not this host'), 'only this site host is returned');
        const target = new URL(calls[0].url);
        assert.equal(`${target.origin}${target.pathname}`, 'http://search.test/api/v1/query');
        assert.equal(target.searchParams.get('q'), 'solar');
        assert.equal(target.searchParams.get('scopes'), 'network');
        assert.equal(target.searchParams.get('site'), 'openvibe.blog');
        assert.equal(target.searchParams.get('limit'), '10', 'at most ten passages');
        assert.equal(calls[0].headers.Authorization, undefined, 'anonymous request forwards no bearer');

        const etag = first.headers.get('etag');
        assert.match(etag, /^W\/"search-/);
        const cached = await fetch(`${base}/.well-known/search?q=solar&limit=50`, { headers: { 'if-none-match': etag } });
        assert.equal(cached.status, 304);
        assert.equal(await cached.text(), '');

        calls = [];
        const signed = await fetch(`${base}/.well-known/search?q=solar`, { headers: { authorization: 'Bearer person-token' } });
        assert.equal(signed.status, 200);
        assert.equal(calls[0].headers.Authorization, 'Bearer person-token', 'signed-in caller keeps fabric rules');
        assert.equal(signed.headers.get('cache-control'), 'no-store', 'personalised answers are never cached');

        calls = [];
        const plainQuery = await queryHttp(base, '/.well-known/search', 'solar');
        assert.equal(plainQuery.status, 200);
        assert.match(plainQuery.headers.vary, /Accept/);
        assert.match(plainQuery.headers.vary, /Authorization/);
        assert.equal(new URL(calls[0].url).searchParams.get('q'), 'solar');
        assert.match(plainQuery.text, /Solar guide/);

        calls = [];
        const jsonQuery = await queryHttp(base, '/.well-known/search', JSON.stringify({ q: 'solar', limit: 2 }), { 'content-type': 'application/json' });
        assert.equal(jsonQuery.status, 200);
        assert.equal(new URL(calls[0].url).searchParams.get('q'), 'solar');
        assert.equal(new URL(calls[0].url).searchParams.get('limit'), '2');

        calls = [];
        const empty = await fetch(`${base}/.well-known/search?q=`);
        assert.equal(empty.status, 200);
        assert.match(await empty.text(), /No query was given/);
        const huge = await fetch(`${base}/.well-known/search?q=${'x'.repeat(201)}`);
        assert.equal(huge.status, 400);
        assert.match(await huge.text(), /too long/);
        assert.equal(calls.length, 0, 'empty and huge queries never call the fabric');

        const wrongSite = await fetch(`${base}/.well-known/search?q=solar&site=elsewhere.example`);
        assert.equal(wrongSite.status, 400, 'a per-site facade cannot be widened with a query site');
        assert.match(await wrongSite.text(), /site does not match/);

        upstreamStatus = 503;
        const down = await fetch(`${base}/.well-known/search?q=solar`);
        assert.equal(down.status, 503);
        assert.equal(down.headers.get('retry-after'), '30');
        assert.match(await down.text(), /unavailable/i);

        // A cross-site mount defaults to network+web and accepts a site filter.
        upstreamStatus = 200;
        calls = [];
        const network = express();
        agent.mount(network, { descriptor: { id: 'network', name: 'Network', home: 'https://openvibe.network/' }, render: () => null, search: { url: 'http://search.test', fetchImpl, crossSite: true } });
        const netServer = network.listen(0, '127.0.0.1');
        await new Promise((resolve) => netServer.once('listening', resolve));
        try {
            const netBase = `http://127.0.0.1:${netServer.address().port}`;
            const cross = await fetch(`${netBase}/.well-known/search?q=solar&site=elsewhere.example`);
            assert.equal(cross.status, 200);
            const u = new URL(calls[0].url);
            assert.equal(u.searchParams.get('scopes'), 'network,web');
            assert.equal(u.searchParams.get('site'), 'elsewhere.example');
            assert.match(await cross.text(), /Other site/);
        } finally { await new Promise((resolve) => netServer.close(resolve)); }

        console.log('agent-search-facade: GET/QUERY Markdown passages, twin/score/source, public cache + ETag, auth forwarding, empty/huge/site guards, 503 Retry-After and cross-site defaults pass');
    } finally { await new Promise((resolve) => server.close(resolve)); }
})().catch((err) => { console.error(err); process.exitCode = 1; });
