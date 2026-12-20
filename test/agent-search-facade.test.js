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
assert.equal(agent.agentManifest(descriptor).search, 'https://openvibe.blog/.well-known/search', 'manifest advertises the search endpoint for SDK discovery');
let calls = [];
let upstreamStatus = 200;
let upstreamHeaders = {};
let answer = {
    results: [
        { title: 'Solar guide', url: 'https://openvibe.blog/p/solar', snippet: 'Make solar work at home.', score: 0.95, site: 'openvibe.blog' },
        { title: 'Other site', url: 'https://elsewhere.example/x', snippet: 'Not this host.', score: 0.5, site: 'elsewhere.example' },
    ],
};
const fetchImpl = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (upstreamStatus !== 200) {
        return { ok: false, status: upstreamStatus, headers: { get: (k) => upstreamHeaders[String(k).toLowerCase()] || null }, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => answer };
};
const app = express();
agent.mount(app, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
app.use((req, res) => res.status(404).end());

const server = app.listen(0, '127.0.0.1');
const ready = new Promise((resolve) => server.once('listening', resolve));
const queryHttp = (base, path, body, headers = {}, chunks = null) => new Promise((resolve, reject) => {
    const u = new URL(path, base);
    const req = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method: 'QUERY', headers: { 'content-type': 'text/plain', ...headers } }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { text += c; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (chunks) { for (const c of chunks) req.write(c); req.end(); }
    else req.end(body);
});

(async () => {
    await ready;
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        const first = await fetch(`${base}/.well-known/search?q=solar&limit=50`);
        assert.equal(first.status, 200);
        assert.equal(first.headers.get('content-type'), 'text/markdown; charset=utf-8');
        assert.equal(first.headers.get('cache-control'), 'no-store', 'facade does not override Search no-store policy');
        assert.match(first.headers.get('vary'), /Accept/);
        assert.match(first.headers.get('vary'), /Authorization/);
        assert.match(first.headers.get('vary'), /Cookie/);
        const text = await first.text();
        assert.match(text, /^# Search results for: "solar"/);
        assert.match(text, /## https:\/\/openvibe\.blog\/p\/solar\.md \(score: 0\.95\)/);
        assert.ok(!text.includes('elsewhere.example/x.md'), 'a non-OpenVibe URL keeps its canonical address');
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
        assert.ok(calls[0].headers['X-Forwarded-For'], 'caller address is forwarded so Search keeps a per-caller budget');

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
        assert.equal(plainQuery.headers['cache-control'], 'no-store');
        assert.match(plainQuery.headers.vary, /Accept/);
        assert.match(plainQuery.headers.vary, /Authorization/);
        assert.match(plainQuery.headers.vary, /Cookie/);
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
        for (const [status, retry] of [[401, null], [403, null], [429, '17']]) {
            upstreamStatus = status;
            upstreamHeaders = retry ? { 'retry-after': retry } : {};
            const r = await fetch(`${base}/.well-known/search?q=solar`);
            assert.equal(r.status, status, `upstream ${status} is preserved`);
            assert.equal(r.headers.get('cache-control'), 'no-store');
            if (retry) assert.equal(r.headers.get('retry-after'), retry, 'upstream backoff is preserved');
        }
        upstreamStatus = 200;
        upstreamHeaders = {};

        // GET/HEAD share validator metadata for anonymous answers; signed HEAD stays nonbillable.
        const getHead = await fetch(`${base}/.well-known/search?q=solar`);
        const headSame = await fetch(`${base}/.well-known/search?q=solar`, { method: 'HEAD' });
        assert.equal(headSame.status, 200);
        assert.equal(await headSame.text(), '');
        assert.equal(headSame.headers.get('cache-control'), 'no-store');
        assert.equal(headSame.headers.get('etag'), getHead.headers.get('etag'), 'GET and HEAD validators agree');
        calls = [];
        const signedHead = await fetch(`${base}/.well-known/search?q=solar`, { method: 'HEAD', headers: { authorization: 'Bearer person-token' } });
        assert.equal(signedHead.status, 200);
        assert.equal(signedHead.headers.get('cache-control'), 'no-store');
        assert.equal(new URL(calls[calls.length - 1].url).searchParams.get('depth'), 'quick', 'authenticated HEAD cannot dispatch paid web work');

        // Split UTF-8, malformed JSON and a body over 64 KiB are refused/decoded correctly; plain text behind a
        // global JSON middleware is not discarded.
        const utf = Buffer.from('caf\u00e9 \u65e5\u672c', 'utf8');
        const splitQuery = await queryHttp(base, '/.well-known/search', null, {}, [utf.subarray(0, 3), utf.subarray(3, 5), utf.subarray(5)]);
        assert.equal(splitQuery.status, 200);
        assert.match(splitQuery.text, /"caf\u00e9 \u65e5\u672c"/);
        assert.equal((await queryHttp(base, '/.well-known/search', '{"q":', { 'content-type': 'application/json' })).status, 400, 'malformed JSON is refused, not searched as text');
        assert.equal((await queryHttp(base, '/.well-known/search', 'x'.repeat(65537))).status, 413, 'a body over 64 KiB is refused');
        const jsonApp = express();
        jsonApp.use(express.json({ limit: '1mb' }));
        agent.mount(jsonApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
        const jsonServer = jsonApp.listen(0, '127.0.0.1');
        await new Promise((resolve) => jsonServer.once('listening', resolve));
        try {
            const jsonBase = `http://127.0.0.1:${jsonServer.address().port}`;
            calls = [];
            const behindParser = await queryHttp(jsonBase, '/.well-known/search', 'solar');
            assert.equal(behindParser.status, 200, 'plain text survives a global JSON parser');
            assert.equal(new URL(calls[calls.length - 1].url).searchParams.get('q'), 'solar');
            assert.equal((await queryHttp(jsonBase, '/.well-known/search', JSON.stringify({ q: 'x'.repeat(65537) }), { 'content-type': 'application/json' })).status, 413, 'oversized parsed JSON is refused');
        } finally { await new Promise((resolve) => jsonServer.close(resolve)); }

        // Result headings preserve canonical URLs when no twin is known, omit unknown scores, and distinguish unindexed scopes.
        const md = agent.searchMarkdown('q', [
            { title: 'External', url: 'https://example.com/page', snippet: 'Outside.', score: null },
            { title: 'Wiki', url: 'https://openvibe.wiki/p/x', snippet: 'Inside.', score: 0.5 },
            { title: 'Pic', url: 'https://openvibe.pics/i/cat', snippet: 'A picture.' },
        ]);
        assert.ok(md.includes('## https://example.com/page\n') && !md.includes('example.com/page.md'), 'external canonical URL kept');
        assert.ok(md.includes('## https://openvibe.wiki/p/x.md (score: 0.50)'), 'known OpenVibe twin keeps .md');
        assert.ok(md.includes('## https://openvibe.pics/i/cat\n'), 'Pics picture keeps canonical URL (no 404 twin)');
        assert.ok(!md.includes('score: 0.00'), 'missing score is not fabricated');
        const unindexed = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' }] } });
        assert.match(unindexed, /not indexed yet/i);
        assert.ok(!unindexed.includes('No public passages matched'));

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
