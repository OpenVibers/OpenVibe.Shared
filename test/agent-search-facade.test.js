'use strict';
// Search for agents (plan-agent-web item 04): every site mounted with the shared agent layer answers
// GET|QUERY /.well-known/search with Markdown passages from public pages, delegating to OpenVibe.Search's fabric
// scoped to its own host. Anonymous GET answers keep a body-derived ETag; HEAD is local metadata for every caller
// with no upstream call and no invented validator; QUERY strictly honours the declared media type and 64 KiB UTF-8
// boundary; empty/skipped explanations and private hits stay distinct; auth/throttling statuses and Retry-After
// (including HTTP-dates and zero) are preserved. A host's own /.well-known/search route keeps its methods; the 64 KiB
// boundary holds whichever parser reads the body; the person's own token (Bearer or ov_token) is what goes upstream;
// a twin is used only when the result names it; and only a verified identity leaves the anonymous rate budget.
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const express = require('express');
const agent = require('../agent-layer');

const descriptor = { id: 'blog', name: 'Blog', purpose: 'Public writing', home: 'https://openvibe.blog/', site: 'openvibe.blog' };
assert.equal(agent.agentManifest(descriptor).search, 'https://openvibe.blog/.well-known/search', 'manifest advertises the search endpoint for SDK discovery');

const defaultAnswer = {
    results: [
        { title: 'Solar guide', url: 'https://openvibe.blog/p/solar', markdown_url: 'https://openvibe.blog/p/solar.md', snippet: 'Make solar work at home.', score: 0.95, site: 'openvibe.blog' },
        { title: 'Other site', url: 'https://elsewhere.example/x', snippet: 'Not this host.', score: 0.5, site: 'elsewhere.example' },
    ],
};
let calls = [];
let upstreamStatus = 200;
let upstreamHeaders = {};
let upstreamJson = {};
let answer = defaultAnswer;
const resetUpstream = () => {
    upstreamStatus = 200;
    upstreamHeaders = {};
    upstreamJson = {};
    answer = defaultAnswer;
};
const fetchImpl = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers || {} });
    if (upstreamStatus !== 200) {
        return {
            ok: false,
            status: upstreamStatus,
            headers: { get: (k) => {
                const key = String(k).toLowerCase();
                return Object.prototype.hasOwnProperty.call(upstreamHeaders, key) ? upstreamHeaders[key] : null;
            } },
            json: async () => upstreamJson,
            text: async () => JSON.stringify(upstreamJson),
        };
    }
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => answer };
};

const makeApp = (search = {}, desc = descriptor) => {
    const app = express();
    agent.mount(app, { descriptor: desc, render: () => null, search: { url: 'http://search.test', fetchImpl, ...search } });
    app.use((req, res) => res.status(404).end());
    return app;
};
const startApp = async (app) => {
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    return { server, base: `http://127.0.0.1:${server.address().port}` };
};
const stopApp = (server) => new Promise((resolve) => server.close(resolve));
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
    else if (body === undefined || body === null) req.end();
    else req.end(body);
});

const ENCODERS = { gzip: zlib.gzipSync, deflate: zlib.deflateSync, br: zlib.brotliCompressSync };
const queryRaw = (base, path, body, { headers = {}, chunked = false, gzip = false, encoding = gzip ? 'gzip' : null } = {}) => new Promise((resolve, reject) => {
    const u = new URL(path, base);
    let payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    const hs = { 'content-type': 'text/plain', ...headers };
    if (encoding) { payload = ENCODERS[encoding](payload); hs['content-encoding'] = encoding; }
    if (chunked) hs['transfer-encoding'] = 'chunked';
    else hs['content-length'] = String(payload.length);
    const req = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname + u.search, method: 'QUERY', headers: hs }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { text += c; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (chunked) {
        const mid = Math.floor(payload.length / 2);
        req.write(payload.subarray(0, mid));
        req.write(payload.subarray(mid));
        req.end();
    } else req.end(payload);
});

(async () => {
    resetUpstream();
    const core = await startApp(makeApp());
    try {
        const { base } = core;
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
        resetUpstream();

        // Anonymous GET keeps its body-derived ETag; HEAD is local metadata for everyone, cold or warm, and
        // never invents an ETag or calls Search (so no hybrid embedding or provider work can start).
        calls = [];
        const getHead = await fetch(`${base}/.well-known/search?q=solar`);
        assert.equal(getHead.status, 200);
        assert.match(getHead.headers.get('etag'), /^W\/"search-/);
        assert.equal(calls.length, 1);
        const headSame = await fetch(`${base}/.well-known/search?q=solar`, { method: 'HEAD' });
        assert.equal(headSame.status, 200);
        assert.equal(await headSame.text(), '');
        assert.equal(headSame.headers.get('cache-control'), 'no-store');
        assert.equal(headSame.headers.get('content-type'), getHead.headers.get('content-type'));
        assert.equal(headSame.headers.get('vary'), getHead.headers.get('vary'));
        assert.equal(headSame.headers.get('etag'), null, 'HEAD does not fabricate a GET body validator');
        assert.equal(calls.length, 1, 'warm anonymous HEAD never calls upstream');
        const signedHead = await fetch(`${base}/.well-known/search?q=solar`, { method: 'HEAD', headers: { authorization: 'Bearer person-token' } });
        assert.equal(signedHead.status, 200);
        assert.equal(await signedHead.text(), '');
        assert.equal(signedHead.headers.get('cache-control'), 'no-store');
        assert.equal(signedHead.headers.get('etag'), null);
        assert.equal(calls.length, 1, 'authenticated HEAD never calls upstream or dispatches paid web work');
        const cookieHead = await fetch(`${base}/.well-known/search?q=solar`, { method: 'HEAD', headers: { cookie: 'ov_token=session' } });
        assert.equal(cookieHead.status, 200);
        assert.equal(await cookieHead.text(), '');
        assert.equal(cookieHead.headers.get('etag'), null);
        assert.equal(calls.length, 1, 'cookie HEAD never calls upstream');

        // Split UTF-8, malformed JSON and a body over 64 KiB are refused/decoded correctly; plain text behind a
        // global JSON middleware is not discarded.
        const utf = Buffer.from('caf\u00e9 \u65e5\u672c', 'utf8');
        const splitQuery = await queryHttp(base, '/.well-known/search', null, {}, [utf.subarray(0, 4), utf.subarray(4, 5), utf.subarray(5)]);
        assert.equal(splitQuery.status, 200);
        assert.match(splitQuery.text, /"caf\u00e9 \u65e5\u672c"/);
        assert.equal((await queryHttp(base, '/.well-known/search', '{"q":', { 'content-type': 'application/json' })).status, 400, 'malformed JSON is refused, not searched as text');
        assert.equal((await queryHttp(base, '/.well-known/search', 'x'.repeat(65537))).status, 413, 'a body over 64 KiB is refused');

        // Cold HEAD on a fresh facade with a fetch that would fail loudly proves zero dispatch for any caller.
        const coldCalls = [];
        const coldApp = express();
        agent.mount(coldApp, { descriptor, render: () => null, search: {
            url: 'http://search.test',
            fetchImpl: async (url, opts = {}) => { coldCalls.push({ url: String(url), headers: opts.headers || {} }); throw new Error('HEAD must not call upstream'); },
        } });
        coldApp.use((req, res) => res.status(404).end());
        const cold = await startApp(coldApp);
        try {
            for (const headers of [{}, { authorization: 'Bearer person-token' }, { cookie: 'ov_token=session' }]) {
                const r = await fetch(`${cold.base}/.well-known/search?q=solar&scopes=network,web`, { method: 'HEAD', headers });
                assert.equal(r.status, 200);
                assert.equal(await r.text(), '');
                assert.equal(r.headers.get('cache-control'), 'no-store');
                assert.equal(r.headers.get('content-type'), 'text/markdown; charset=utf-8');
                assert.equal(r.headers.get('etag'), null);
            }
            assert.equal(coldCalls.length, 0, 'cold HEAD (anonymous, bearer, cookie, web fallback) never calls Search');
        } finally { await stopApp(cold.server); }

        // Raw QUERY bodies: declared type decides JSON parsing, explicit JSON objects validate q, and exact
        // 64 KiB UTF-8 byte boundaries are enforced.
        resetUpstream();
        const raw = await startApp(makeApp());
        try {
            for (const [body, contentType, expected] of [
                ['[solar]', 'text/plain', '[solar]'],
                ['{"q":"plain text"}', 'text/plain', '{"q":"plain text"}'],
                ['{"q":', 'text/plain', '{"q":'],
            ]) {
                calls = [];
                const r = await queryHttp(raw.base, '/.well-known/search', body, { 'content-type': contentType });
                assert.equal(r.status, 200, `plain body ${body} is searched as text`);
                assert.equal(new URL(calls[0].url).searchParams.get('q'), expected);
            }
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '[1,2]', { 'content-type': 'application/json' })).status, 400, 'declared JSON arrays are refused');
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '123', { 'content-type': 'application/json' })).status, 400, 'declared JSON primitive is refused');
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '{"q":123}', { 'content-type': 'application/json' })).status, 400, 'numeric q is refused');
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '{"q":{"text":"solar"}}', { 'content-type': 'application/json' })).status, 400, 'object q is refused');
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '{"q":', { 'content-type': 'application/json' })).status, 400, 'malformed declared JSON is refused');
            calls = [];
            const missingQ = await queryHttp(raw.base, '/.well-known/search', '{"limit":2}', { 'content-type': 'application/json' });
            assert.equal(missingQ.status, 200);
            assert.match(missingQ.text, /No query was given/);
            assert.equal(calls.length, 0, 'missing q is an empty query');
            calls = [];
            const plusJson = await queryHttp(raw.base, '/.well-known/search', '{"q":"plus"}', { 'content-type': 'application/vnd.openvibe.test+json; charset=utf-8' });
            assert.equal(plusJson.status, 200);
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'plus');
            const jsonUtf = Buffer.from('{"q":"caf\u00e9 \u65e5\u672c"}', 'utf8');
            calls = [];
            const splitJson = await queryHttp(raw.base, '/.well-known/search', null, { 'content-type': 'application/json' }, [jsonUtf.subarray(0, 9), jsonUtf.subarray(9, 11), jsonUtf.subarray(11)]);
            assert.equal(splitJson.status, 200, 'split UTF-8 JSON is decoded after the whole body is read');
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'caf\u00e9 \u65e5\u672c');
            calls = [];
            const exact64 = await queryHttp(raw.base, '/.well-known/search', ' '.repeat(65535) + 'x');
            assert.equal(exact64.status, 200, 'exactly 65536 bytes is accepted');
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'x');
            const callsBefore413 = calls.length;
            assert.equal((await queryHttp(raw.base, '/.well-known/search', ' '.repeat(65536) + 'x')).status, 413, '65537 bytes is refused');
            assert.equal(calls.length, callsBefore413, 'oversized body never calls Search');
            calls = [];
            const whitespaceText = await queryHttp(raw.base, '/.well-known/search', '   \n\t ');
            assert.equal(whitespaceText.status, 200);
            assert.match(whitespaceText.text, /No query was given/);
            const emptyText = await queryHttp(raw.base, '/.well-known/search', '');
            assert.equal(emptyText.status, 200);
            assert.match(emptyText.text, /No query was given/);
            assert.equal(calls.length, 0, 'empty/whitespace text bodies never call Search');
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '   ', { 'content-type': 'application/json' })).status, 400, 'whitespace-only declared JSON is refused');
            const emptyJson = await queryHttp(raw.base, '/.well-known/search', '', { 'content-type': 'application/json' });
            assert.equal(emptyJson.status, 200, 'an empty declared-JSON body with no bytes is still an empty query');
            assert.match(emptyJson.text, /No query was given/);
            assert.equal((await queryHttp(raw.base, '/.well-known/search', '{"q":null}', { 'content-type': 'application/json' })).status, 400, 'JSON q:null is refused');
            assert.equal((await queryRaw(raw.base, '/.well-known/search', '{"q":null}', { headers: { 'content-type': 'application/json' } })).status, 400, 'raw q:null is refused');
            const rawExactGzip = await queryRaw(raw.base, '/.well-known/search', ' '.repeat(65536 - 1) + 'g', { headers: { 'content-type': 'text/plain' }, gzip: true });
            assert.equal(rawExactGzip.status, 200, 'gzip-decoded 65536 bytes accepted on the raw stream path');
            const rawOverGzip = await queryRaw(raw.base, '/.well-known/search', ' '.repeat(65536) + 'g', { headers: { 'content-type': 'text/plain' }, gzip: true });
            assert.equal(rawOverGzip.status, 413, 'gzip-decoded 65537 bytes refused on the raw stream path');
            const rawChunkedExact = await queryRaw(raw.base, '/.well-known/search', ' '.repeat(65535) + 'c', { headers: { 'content-type': 'text/plain' }, chunked: true });
            assert.equal(rawChunkedExact.status, 200, 'chunked 65536 bytes accepted');
            const rawChunkedOver = await queryRaw(raw.base, '/.well-known/search', ' '.repeat(65536) + 'c', { headers: { 'content-type': 'text/plain' }, chunked: true });
            assert.equal(rawChunkedOver.status, 413, 'chunked 65537 bytes refused');
        } finally { await stopApp(raw.server); }

        // Parsed req.body from express.json: arrays/primitives/numeric q refused, and padded JSON over 64 KiB
        // refused by declared content-length even though Express strips the padding when re-serializing.
        const jsonApp = express();
        jsonApp.use(express.json({ limit: '1mb' }));
        agent.mount(jsonApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
        const json = await startApp(jsonApp);
        try {
            calls = [];
            const behindParser = await queryHttp(json.base, '/.well-known/search', 'solar');
            assert.equal(behindParser.status, 200, 'plain text survives a global JSON parser');
            assert.equal(new URL(calls[calls.length - 1].url).searchParams.get('q'), 'solar');
            calls = [];
            const bracketBehind = await queryHttp(json.base, '/.well-known/search', '[solar]');
            assert.equal(bracketBehind.status, 200, 'text/plain brackets survive a global JSON parser as text');
            assert.equal(new URL(calls[calls.length - 1].url).searchParams.get('q'), '[solar]');
            assert.equal((await queryHttp(json.base, '/.well-known/search', '[1,2]', { 'content-type': 'application/json' })).status, 400, 'parsed JSON arrays are refused');
            assert.equal((await queryHttp(json.base, '/.well-known/search', '{"q":123}', { 'content-type': 'application/json' })).status, 400, 'parsed numeric q is refused');
            assert.equal((await queryHttp(json.base, '/.well-known/search', JSON.stringify({ q: 'x'.repeat(65537) }), { 'content-type': 'application/json' })).status, 413, 'oversized parsed JSON is refused');
            const paddedJson = ' '.repeat(65536 - Buffer.byteLength('{"q":"x"}')) + '{"q":"x"}';
            assert.equal(Buffer.byteLength(paddedJson), 65536);
            calls = [];
            const exactPadded = await queryHttp(json.base, '/.well-known/search', paddedJson, {
                'content-type': 'application/json', 'content-length': String(Buffer.byteLength(paddedJson)),
            });
            assert.equal(exactPadded.status, 200, '65536-byte padded JSON is accepted through express.json');
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'x');
            const overPadded = ' ' + paddedJson;
            assert.equal(Buffer.byteLength(overPadded), 65537);
            const callsBeforePadded413 = calls.length;
            const overPaddedRes = await queryHttp(json.base, '/.well-known/search', overPadded, {
                'content-type': 'application/json', 'content-length': String(Buffer.byteLength(overPadded)),
            });
            assert.equal(overPaddedRes.status, 413, '65537-byte whitespace-padded JSON is refused before trusting req.body');
            assert.equal(calls.length, callsBeforePadded413);
            // Chunked and gzip framing hide the decoded length from Content-Length; the captured decoded byte count
            // still enforces the exact 65,536/65,537 boundary through express.json.
            calls = [];
            const chunkedExact = await queryRaw(json.base, '/.well-known/search', paddedJson, { headers: { 'content-type': 'application/json' }, chunked: true });
            assert.equal(chunkedExact.status, 200, '65536 decoded chunked JSON is accepted');
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'x');
            const chunkedOver = await queryRaw(json.base, '/.well-known/search', overPadded, { headers: { 'content-type': 'application/json' }, chunked: true });
            assert.equal(chunkedOver.status, 413, '65537 decoded chunked JSON is refused');
            calls = [];
            const gzipExact = await queryRaw(json.base, '/.well-known/search', paddedJson, { headers: { 'content-type': 'application/json' }, gzip: true });
            assert.equal(gzipExact.status, 200, '65536 decoded gzip JSON is accepted');
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'x');
            const gzipOver = await queryRaw(json.base, '/.well-known/search', overPadded, { headers: { 'content-type': 'application/json' }, gzip: true });
            assert.equal(gzipOver.status, 413, '65537 decoded gzip JSON is refused');
            const chunkedGzipExact = await queryRaw(json.base, '/.well-known/search', paddedJson, { headers: { 'content-type': 'application/json' }, gzip: true, chunked: true });
            assert.equal(chunkedGzipExact.status, 200, '65536 decoded chunked+gzip JSON is accepted');
            const chunkedGzipOver = await queryRaw(json.base, '/.well-known/search', overPadded, { headers: { 'content-type': 'application/json' }, gzip: true, chunked: true });
            assert.equal(chunkedGzipOver.status, 413, '65537 decoded chunked+gzip JSON is refused');
            const plainGzipExact = await queryRaw(json.base, '/.well-known/search', ' '.repeat(65535) + 'p', { headers: { 'content-type': 'text/plain' }, gzip: true, chunked: true });
            assert.equal(plainGzipExact.status, 200, '65536 decoded gzip plain text behind express.json is accepted');
            const plainGzipOver = await queryRaw(json.base, '/.well-known/search', ' '.repeat(65536) + 'p', { headers: { 'content-type': 'text/plain' }, gzip: true, chunked: true });
            assert.equal(plainGzipOver.status, 413, '65537 decoded gzip plain text behind express.json is refused');
            assert.equal((await queryHttp(json.base, '/.well-known/search', '{"q":null}', { 'content-type': 'application/json' })).status, 400, 'parsed JSON q:null is refused');
            assert.equal((await queryHttp(json.base, '/.well-known/search', '   ', { 'content-type': 'application/json' })).status, 400, 'whitespace-only JSON behind express.json is refused');
        } finally { await stopApp(json.server); }

        // Parsed string/Buffer bodies (a text parser or middleware) also keep exact byte bounds and declared JSON.
        const textApp = express();
        textApp.use(express.text({ type: '*/*', limit: '1mb' }));
        agent.mount(textApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
        const textMounted = await startApp(textApp);
        try {
            calls = [];
            const stringBody = await queryHttp(textMounted.base, '/.well-known/search', '{"q":"from text parser"}', { 'content-type': 'application/json' });
            assert.equal(stringBody.status, 200);
            assert.equal(new URL(calls[0].url).searchParams.get('q'), 'from text parser');
            const exactText = ' '.repeat(65535) + 'y';
            assert.equal((await queryHttp(textMounted.base, '/.well-known/search', exactText, { 'content-type': 'text/plain' })).status, 200);
            assert.equal((await queryHttp(textMounted.base, '/.well-known/search', ' '.repeat(65536) + 'y', { 'content-type': 'text/plain' })).status, 413);
            const bufferApp = express();
            bufferApp.use((req, res, next) => {
                if (req.method !== 'QUERY') return next();
                const chunks = [];
                req.on('data', (c) => chunks.push(c));
                req.on('end', () => { req.body = Buffer.concat(chunks); req._body = true; next(); });
            });
            agent.mount(bufferApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            const bufferMounted = await startApp(bufferApp);
            try {
                calls = [];
                const stringBuffer = await queryHttp(bufferMounted.base, '/.well-known/search', '{"q":"from buffer"}', { 'content-type': 'application/json' });
                assert.equal(stringBuffer.status, 200);
                assert.equal(new URL(calls[0].url).searchParams.get('q'), 'from buffer');
                assert.equal((await queryHttp(bufferMounted.base, '/.well-known/search', ' '.repeat(65536) + 'z', { 'content-type': 'text/plain' })).status, 413);
            } finally { await stopApp(bufferMounted.server); }
        } finally { await stopApp(textMounted.server); }

        // Result headings preserve canonical URLs when no twin is known, omit unknown scores, and distinguish unindexed scopes.
        const md = agent.searchMarkdown('q', [
            { title: 'External', url: 'https://example.com/page', snippet: 'Outside.', score: null },
            { title: 'Wiki', url: 'https://openvibe.wiki/p/x', markdown_url: 'https://openvibe.wiki/p/x.md', snippet: 'Inside.', score: 0.5 },
            { title: 'Pic', url: 'https://openvibe.pics/i/cat', snippet: 'A picture.' },
        ]);
        assert.ok(md.includes('## https://example.com/page\n') && !md.includes('example.com/page.md'), 'external canonical URL kept');
        assert.ok(md.includes('## https://openvibe.wiki/p/x.md (score: 0.50)'), 'a twin the result names is used');
        assert.ok(md.includes('## https://openvibe.pics/i/cat\n'), 'Pics picture keeps canonical URL (no 404 twin)');
        assert.ok(!md.includes('score: 0.00'), 'missing score is not fabricated');

        // Private/authorized hits and private-looking paths keep canonical URLs; public hits still twin.
        const publicMarkers = agent.searchMarkdown('q', [
            { title: 'Public vis', url: 'https://openvibe.wiki/p/public-vis', markdown_url: 'https://openvibe.wiki/p/public-vis.md', snippet: 'ok', visibility: 'public' },
            { title: 'Public network', url: 'https://openvibe.blog/p/public-network', markdown_url: 'https://openvibe.blog/p/public-network.md', snippet: 'ok', scope: 'network', visibility: 'public' },
            { title: 'Public vertical', url: 'https://openvibe.video/v/public-vod', markdown_url: 'https://openvibe.video/v/public-vod.md', snippet: 'ok', scope: 'video', kind: 'document', public: true },
            { title: 'Public flag', url: 'https://openvibe.news/p/public-flag', markdown_url: 'https://openvibe.news/p/public-flag.md', snippet: 'ok', owner: 'news', type: 'article', id: 'n1', isPublic: true },
            { title: 'Public indexable', url: 'https://openvibe.wiki/p/public-index', markdown_url: 'https://openvibe.wiki/p/public-index.md', snippet: 'ok', scope: 'network', indexable: true },
            { title: 'Pics legal', url: 'https://openvibe.pics/terms', markdown_url: 'https://openvibe.pics/terms.md', snippet: 'ok' },
        ]);
        assert.ok(publicMarkers.includes('## https://openvibe.wiki/p/public-vis.md\n'));
        assert.ok(publicMarkers.includes('## https://openvibe.blog/p/public-network.md\n'));
        assert.ok(publicMarkers.includes('## https://openvibe.video/v/public-vod.md\n'));
        assert.ok(publicMarkers.includes('## https://openvibe.news/p/public-flag.md\n'));
        assert.ok(publicMarkers.includes('## https://openvibe.wiki/p/public-index.md\n'));
        assert.ok(publicMarkers.includes('## https://openvibe.pics/terms.md\n'));
        const privateCases = [
            ['mine scope', { scope: 'mine' }, 'https://openvibe.wiki/p/secret'],
            ['mine public marker', { scope: 'mine', visibility: 'public' }, 'https://openvibe.wiki/p/secret-public'],
            ['network hit without visibility', { scope: 'network', kind: 'document', owner: 'wiki', type: 'article', id: 'p1' }, 'https://openvibe.wiki/p/private-network'],
            ['vertical hit without visibility', { scope: 'video', kind: 'document', owner: 'live', type: 'vod', id: 'v1' }, 'https://openvibe.live/v/private-vertical'],
            ['vertical kind without visibility', { kind: 'video' }, 'https://openvibe.video/v/private-kind'],
            ['news hit without visibility', { scope: 'news', kind: 'document' }, 'https://openvibe.news/p/private-news'],
            ['web hit without visibility', { scope: 'web' }, 'https://openvibe.wiki/p/private-web'],
            ['document without visibility', { kind: 'document' }, 'https://openvibe.blog/p/private-doc'],
            ['nested document without visibility', { document: { owner: 'wiki', type: 'article', id: 'p2' } }, 'https://openvibe.blog/p/nested-unknown'],
            ['private visibility', { visibility: 'private' }, 'https://openvibe.blog/p/vis'],
            ['unlisted visibility', { visibility: 'unlisted' }, 'https://openvibe.blog/p/unlisted'],
            ['private flag', { private: true }, 'https://openvibe.blog/p/private'],
            ['not indexable', { indexable: false }, 'https://openvibe.blog/p/noindex'],
            ['ACL object', { acl: { subjects: ['usr_1'] } }, 'https://openvibe.blog/p/acl'],
            ['ACL subject list', { allowed_subjects: ['usr_1'] }, 'https://openvibe.blog/p/acl2'],
            ['restricted', { restricted: true }, 'https://openvibe.blog/p/restricted'],
            ['nested document visibility', { document: { visibility: 'private' } }, 'https://openvibe.blog/p/nested'],
            ['Pics picture even if public', { visibility: 'public' }, 'https://openvibe.pics/i/cat'],
            ['account path', {}, 'https://openvibe.blog/account/settings'],
            ['settings path', {}, 'https://openvibe.blog/settings/privacy'],
            ['api path', {}, 'https://openvibe.blog/api/v1/people'],
            ['auth path', {}, 'https://openvibe.blog/auth/login'],
            ['well-known path', {}, 'https://openvibe.blog/.well-known/agent.json'],
            ['sign-in path', {}, 'https://openvibe.blog/login'],
            ['signup path', {}, 'https://openvibe.blog/signup'],
        ];
        for (const [label, marker, url] of privateCases) {
            const rendered = agent.searchMarkdown('q', [{ title: label, url, snippet: 'private', ...marker }]);
            assert.ok(rendered.includes(`## ${url}\n`), `${label} keeps canonical URL`);
            assert.ok(!rendered.includes(`${url}.md`), `${label} never invents a .md twin`);
        }

        // Explanations distinguish searched-empty, unindexed, signed-out mine, signed-in mine empty, mixed
        // partial results and failed provider rows (never silently dropping failures).
        const unindexed = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' }] } });
        assert.match(unindexed, /not indexed yet/i);
        assert.ok(!unindexed.includes('No public passages matched'));
        const indexedEmpty = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'network', step: 'index', ok: true, count: 0 }] } });
        assert.match(indexedEmpty, /No public passages matched this query\./);
        const signedOutMine = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'mine', step: 'index', ok: false, count: 0, skipped: 'needs a signed-in person' }] } });
        assert.match(signedOutMine, /mine needs a signed-in person/);
        assert.match(signedOutMine, /Sign in/i);
        assert.ok(!signedOutMine.includes('No public passages matched this query.'));
        const signedInMineEmpty = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'mine', step: 'index', ok: true, count: 0 }] } });
        assert.match(signedInMineEmpty, /mine matched nothing/i);
        assert.ok(!signedInMineEmpty.includes('No public passages matched this query.'));
        assert.ok(!signedInMineEmpty.includes('only public, published pages are searchable'));
        const signedInNetworkMineEmpty = agent.searchMarkdown('q', [], { results: [], route: { explain: [
            { scope: 'network', step: 'index', ok: true, count: 0 },
            { scope: 'mine', step: 'index', ok: true, count: 0 },
        ] } }, { scopes: ['network', 'mine'], signedIn: true });
        assert.match(signedInNetworkMineEmpty, /the searched scopes \(network, mine\) matched nothing/i);
        assert.ok(!signedInNetworkMineEmpty.includes('No public passages matched this query.'));
        assert.ok(!signedInNetworkMineEmpty.includes('only public, published pages are searchable'));
        const mixedEmpty = agent.searchMarkdown('q', [], { results: [], route: { explain: [
            { scope: 'network', step: 'index', ok: true, count: 0 },
            { scope: 'mine', step: 'index', ok: false, count: 0, skipped: 'needs a signed-in person' },
        ] } });
        assert.match(mixedEmpty, /No public passages matched this query\./);
        assert.match(mixedEmpty, /> Skipped: mine \(needs a signed-in person\)\./);
        assert.match(mixedEmpty, /sign-in|sign in/i);
        const partial = agent.searchMarkdown('q', [{ title: 'Hit', url: 'https://openvibe.blog/p/hit', snippet: 'Body.', score: 0.8 }], { results: [], route: { explain: [
            { scope: 'network', step: 'index', ok: true, count: 1 },
            { scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' },
            { scope: 'mine', step: 'index', ok: false, count: 0, skipped: 'needs a signed-in person' },
        ] } });
        assert.match(partial, /> Skipped: images \(not indexed yet\); mine \(needs a signed-in person\)\./);
        assert.match(partial, /\*\*Hit\*\*/);
        const failedEmpty = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'web', step: 'exchange', ok: false, count: 0, error: 'AI answered 500' }] } });
        assert.match(failedEmpty, /AI answered 500/);
        assert.ok(!failedEmpty.includes('No public passages matched this query.'));
        const failedPartial = agent.searchMarkdown('q', [{ title: 'Hit', url: 'https://openvibe.blog/p/hit', snippet: 'Body.' }], { results: [], route: { explain: [
            { scope: 'network', step: 'index', ok: true, count: 1 },
            { scope: 'web', step: 'exchange', ok: false, count: 0 },
        ] } });
        assert.match(failedPartial, /> Failed: web\./);

        // HTTP: explanations through the facade, Retry-After dates/zero/body fallback, private hit canonical URL.
        resetUpstream();
        const feature = await startApp(makeApp());
        try {
            const setAnswer = (value) => { answer = value; };
            setAnswer({ results: [], route: { explain: [{ scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' }] } });
            const httpUnindexed = await (await fetch(`${feature.base}/.well-known/search?q=none&scopes=images`)).text();
            assert.match(httpUnindexed, /not indexed yet/i);
            assert.ok(!httpUnindexed.includes('No public passages matched'));

            setAnswer({ results: [], route: { explain: [{ scope: 'network', step: 'index', ok: true, count: 0 }] } });
            const httpIndexedEmpty = await (await fetch(`${feature.base}/.well-known/search?q=none&scopes=network`)).text();
            assert.match(httpIndexedEmpty, /No public passages matched this query\./);

            setAnswer({ results: [], route: { explain: [{ scope: 'mine', step: 'index', ok: false, count: 0, skipped: 'needs a signed-in person' }] } });
            const httpSignedOutMine = await (await fetch(`${feature.base}/.well-known/search?q=mine&scopes=mine`)).text();
            assert.match(httpSignedOutMine, /mine needs a signed-in person/);
            assert.ok(!httpSignedOutMine.includes('No public passages matched this query.'));

            setAnswer({ results: [], route: { explain: [{ scope: 'mine', step: 'index', ok: true, count: 0 }] } });
            const httpSignedInMine = await (await fetch(`${feature.base}/.well-known/search?q=mine&scopes=mine`, { headers: { authorization: 'Bearer person-token' } })).text();
            assert.match(httpSignedInMine, /mine matched nothing/i);
            assert.ok(!httpSignedInMine.includes('No public passages matched this query.'));
            assert.ok(!httpSignedInMine.includes('only public, published pages are searchable'));
            setAnswer({ results: [], route: { explain: [
                { scope: 'network', step: 'index', ok: true, count: 0 },
                { scope: 'mine', step: 'index', ok: true, count: 0 },
            ] } });
            const httpSignedInNetworkMine = await (await fetch(`${feature.base}/.well-known/search?q=none&scopes=network,mine`, { headers: { authorization: 'Bearer person-token' } })).text();
            assert.match(httpSignedInNetworkMine, /the searched scopes \(network, mine\) matched nothing/i);
            assert.ok(!httpSignedInNetworkMine.includes('No public passages matched this query.'));
            assert.ok(!httpSignedInNetworkMine.includes('only public, published pages are searchable'));
            setAnswer({ results: [], route: { explain: [{ scope: 'network', step: 'index', ok: true, count: 0 }] } });
            const httpSignedInNetworkMineOmitted = await (await fetch(`${feature.base}/.well-known/search?q=none&scopes=network,mine`, { headers: { authorization: 'Bearer person-token' } })).text();
            // Search reported network only: mine is never claimed as searched, whatever the caller sent.
            assert.doesNotMatch(httpSignedInNetworkMineOmitted, /searched scopes \(network, mine\)|mine matched nothing/i, 'an unreported scope is not claimed as searched');
            assert.match(httpSignedInNetworkMineOmitted, /No public passages matched this query\./);
            assert.match(httpSignedInNetworkMineOmitted, /> Not reported by Search: mine\./);

            setAnswer({
                results: [
                    { title: 'Private Network hit', url: 'https://openvibe.blog/p/private-network', snippet: 'Private wiki.', score: 0.9, site: 'openvibe.blog', scope: 'network', kind: 'document', owner: 'wiki', type: 'article', id: 'p1' },
                    { title: 'Private vertical hit', url: 'https://openvibe.blog/v/private-vod', snippet: 'Private video.', score: 0.8, site: 'openvibe.blog', scope: 'video', kind: 'document', owner: 'media-hub', type: 'video', id: 'v1' },
                    { title: 'Private mine hit', url: 'https://openvibe.blog/p/private-mine', snippet: 'Private mine.', score: 0.7, site: 'openvibe.blog', scope: 'mine' },
                ],
                route: { explain: [{ scope: 'network', step: 'index', ok: true, count: 1 }, { scope: 'mine', step: 'index', ok: true, count: 1 }] },
            });
            const httpUnknownPrivate = await (await fetch(`${feature.base}/.well-known/search?q=hit&scopes=network,mine`, { headers: { authorization: 'Bearer person-token' } })).text();
            assert.ok(httpUnknownPrivate.includes('## https://openvibe.blog/p/private-network (score: 0.90)\n'), 'Network hit without visibility keeps canonical URL');
            assert.ok(!httpUnknownPrivate.includes('private-network.md'));
            assert.ok(httpUnknownPrivate.includes('## https://openvibe.blog/v/private-vod (score: 0.80)\n'), 'vertical hit without visibility keeps canonical URL');
            assert.ok(!httpUnknownPrivate.includes('private-vod.md'));
            assert.ok(httpUnknownPrivate.includes('## https://openvibe.blog/p/private-mine (score: 0.70)\n'));
            assert.ok(!httpUnknownPrivate.includes('private-mine.md'));

            setAnswer({
                results: [
                    { title: 'Public hit', url: 'https://openvibe.blog/p/hit', markdown_url: 'https://openvibe.blog/p/hit.md', snippet: 'Public body.', score: 0.8, site: 'openvibe.blog' },
                    { title: 'Private hit', url: 'https://openvibe.blog/p/private', snippet: 'Private body.', score: 0.9, site: 'openvibe.blog', scope: 'mine', visibility: 'private' },
                ],
                route: { explain: [
                    { scope: 'network', step: 'index', ok: true, count: 1 },
                    { scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' },
                    { scope: 'web', step: 'exchange', ok: false, count: 0, error: 'AI answered 500' },
                ] },
            });
            const httpPartialRes = await fetch(`${feature.base}/.well-known/search?q=hit&scopes=network,images,web`, { headers: { authorization: 'Bearer person-token' } });
            assert.equal(httpPartialRes.status, 200);
            const httpPartial = await httpPartialRes.text();
            assert.match(httpPartial, /Public hit/);
            assert.match(httpPartial, /> Skipped: images \(not indexed yet\)\./);
            assert.match(httpPartial, /> Failed: web \(AI answered 500\)\./);
            assert.ok(httpPartial.includes('## https://openvibe.blog/p/hit.md'), 'public hit still gets its twin');
            assert.match(httpPartial, /## https:\/\/openvibe\.blog\/p\/private(?: \(score: 0\.90\))?\n/, 'private hit keeps its canonical URL');
            assert.ok(!httpPartial.includes('p/private.md'), 'private hit never gets a .md twin');

            setAnswer(defaultAnswer);
            upstreamStatus = 429;
            upstreamHeaders = { 'retry-after': 'Wed, 21 Oct 2099 07:28:00 GMT' };
            const dateRetry = await fetch(`${feature.base}/.well-known/search?q=solar`);
            assert.equal(dateRetry.status, 429);
            assert.equal(dateRetry.headers.get('retry-after'), 'Wed, 21 Oct 2099 07:28:00 GMT', 'valid HTTP-date Retry-After preserved verbatim');
            upstreamHeaders = { 'retry-after': '0' };
            const zeroRetry = await fetch(`${feature.base}/.well-known/search?q=solar`);
            assert.equal(zeroRetry.status, 429);
            assert.equal(zeroRetry.headers.get('retry-after'), '0', 'zero Retry-After is preserved');
            upstreamHeaders = { 'retry-after': 'not a date' };
            upstreamJson = { retry_after_seconds: 42 };
            const bodyRetry = await fetch(`${feature.base}/.well-known/search?q=solar`);
            assert.equal(bodyRetry.headers.get('retry-after'), '42', 'invalid header falls back to the body backoff');
            upstreamJson = { retry_after_seconds: 0 };
            const zeroBodyRetry = await fetch(`${feature.base}/.well-known/search?q=solar`);
            assert.equal(zeroBodyRetry.headers.get('retry-after'), '0', 'zero body backoff is preserved');
            upstreamStatus = 503;
            upstreamHeaders = { 'retry-after': 'Wed, 21 Oct 2099 07:28:00 GMT' };
            upstreamJson = {};
            const date503 = await fetch(`${feature.base}/.well-known/search?q=solar`);
            assert.equal(date503.status, 503);
            assert.equal(date503.headers.get('retry-after'), 'Wed, 21 Oct 2099 07:28:00 GMT');
            upstreamHeaders = {};
            const fallback503 = await fetch(`${feature.base}/.well-known/search?q=solar`);
            assert.equal(fallback503.headers.get('retry-after'), '30');
        } finally { await stopApp(feature.server); }

        // A cross-site mount defaults to network+web and accepts a site filter.
        resetUpstream();
        const network = makeApp({ crossSite: true }, { id: 'network', name: 'Network', home: 'https://openvibe.network/' });
        const net = await startApp(network);
        try {
            calls = [];
            const cross = await fetch(`${net.base}/.well-known/search?q=solar&site=elsewhere.example`);
            assert.equal(cross.status, 200);
            const u = new URL(calls[0].url);
            assert.equal(u.searchParams.get('scopes'), 'network,web');
            assert.equal(u.searchParams.get('site'), 'elsewhere.example');
            assert.match(await cross.text(), /Other site/);
            calls = [];
            const netHead = await fetch(`${net.base}/.well-known/search?q=solar&site=elsewhere.example`, { method: 'HEAD', headers: { authorization: 'Bearer person-token' } });
            assert.equal(netHead.status, 200);
            assert.equal(netHead.headers.get('etag'), null);
            assert.equal(calls.length, 0, 'cross-site HEAD with web fallback never calls Search');
        } finally { await stopApp(net.server); }

        // Review of a9717557, point 1: a route the host declared for /.well-known/search owns it, for every method it
        // declares (GET, HEAD, QUERY), here or in a nested router, before or after the agent layer; a wildcard does not.
        resetUpstream();
        {
            const app = express();
            agent.mount(app, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            app.query('/.well-known/search', (req, res) => res.json({ owner: 'host', method: req.method }));
            app.get('*', (_req, res) => res.type('html').send('<main>SPA fallback</main>'));
            const nestedApp = express();
            const wellKnown = express.Router();
            wellKnown.all('/search', (req, res) => res.json({ owner: 'nested', method: req.method }));
            agent.mount(nestedApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            nestedApp.use('/.well-known', wellKnown);
            const outer = express();
            const site = express.Router();
            agent.mount(site, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            outer.use('/site', site);
            outer.get('/site/.well-known/search', (req, res) => res.json({ owner: 'outer', method: req.method }));
            const owned = await startApp(app);
            const nested = await startApp(nestedApp);
            const outerApp = await startApp(outer);
            try {
                calls = [];
                const hostQuery = await queryHttp(owned.base, '/.well-known/search', 'solar');
                assert.equal(hostQuery.status, 200);
                assert.match(hostQuery.headers['content-type'], /^application\/json/, 'the host QUERY route answers, not the facade');
                assert.deepEqual(JSON.parse(hostQuery.text), { owner: 'host', method: 'QUERY' });
                // The SPA wildcard is not a claim on the path: GET and HEAD are still the facade's.
                const spaGet = await fetch(`${owned.base}/.well-known/search?q=solar`);
                assert.match(spaGet.headers.get('content-type'), /^text\/markdown/);
                assert.equal(calls.length, 1, 'only the facade GET reached Search');
                calls = [];
                for (const [method, body] of [['GET', null], ['HEAD', null], ['QUERY', 'solar']]) {
                    const res = method === 'QUERY' ? await queryHttp(nested.base, '/.well-known/search', body)
                        : await fetch(`${nested.base}/.well-known/search?q=solar`, { method });
                    const status = res.status;
                    const type = method === 'QUERY' ? res.headers['content-type'] : res.headers.get('content-type');
                    assert.equal(status, 200, method);
                    assert.match(type, /^application\/json/, `the nested router owns ${method}`);
                    if (method !== 'HEAD') assert.deepEqual(JSON.parse(method === 'QUERY' ? res.text : await res.text()), { owner: 'nested', method });
                }
                const outerGet = await fetch(`${outerApp.base}/site/.well-known/search?q=solar`);
                assert.deepEqual(await outerGet.json(), { owner: 'outer', method: 'GET' }, 'a route on the app above the mounted router owns GET');
                const outerQuery = await queryHttp(outerApp.base, '/site/.well-known/search', 'solar');
                assert.match(outerQuery.headers['content-type'], /^text\/markdown/, 'QUERY, which the host did not declare, stays the facade\'s');
                assert.equal(calls.length, 1, 'owned requests never call Search');
            } finally { await stopApp(owned.server); await stopApp(nested.server); await stopApp(outerApp.server); }
        }

        // Review of a9717557, point 2: 65,536 decoded bytes are accepted and 65,537 refused whichever parser read the
        // body first: in a Router (direct), in the app above the mounted Router (nested), bound or called from inside
        // another middleware (wrapped), for identity, chunked, gzip and deflate bodies, and on the raw path with br too.
        resetUpstream();
        {
            const pad = (n) => ' '.repeat(n - Buffer.byteLength('{"q":"x"}')) + '{"q":"x"}';
            const json = { 'content-type': 'application/json' };
            const boundary = async (base, path, label, encodings = [null, 'gzip', 'deflate']) => {
                for (const encoding of encodings) {
                    for (const chunked of [false, true]) {
                        const tag = `${label} ${encoding || 'identity'}${chunked ? ' chunked' : ''}`;
                        const exact = await queryRaw(base, path, pad(65536), { headers: json, encoding, chunked });
                        assert.equal(exact.status, 200, `${tag}: 65536 decoded bytes accepted`);
                        const over = await queryRaw(base, path, pad(65537), { headers: json, encoding, chunked });
                        assert.equal(over.status, 413, `${tag}: 65537 decoded bytes refused`);
                    }
                }
            };
            const routerApp = express();
            const direct = express.Router();
            direct.use(express.json({ limit: '1mb' }));
            agent.mount(direct, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            routerApp.use(direct);
            const parentApp = express();
            parentApp.use(express.json({ limit: '1mb' }));
            const child = express.Router();
            agent.mount(child, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            parentApp.use('/site', child);
            const wrappedApp = express();
            const parser = express.json({ limit: '1mb' });
            wrappedApp.use((req, res, next) => parser(req, res, next));
            const boundApp = express();
            boundApp.use(express.json({ limit: '1mb' }).bind(null));
            const innerRouter = express.Router();
            innerRouter.use(express.urlencoded({ extended: false, limit: '1mb' }), express.json({ limit: '1mb' }));
            const nestedRouterApp = express();
            nestedRouterApp.use(innerRouter);
            for (const a of [wrappedApp, boundApp, nestedRouterApp]) agent.mount(a, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            const rawApp = express();
            agent.mount(rawApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            const servers = await Promise.all([routerApp, parentApp, wrappedApp, boundApp, nestedRouterApp, rawApp].map(startApp));
            const [routerS, parentS, wrappedS, boundS, nestedS, rawS] = servers;
            try {
                // The first request through a parser this layer could not see yet: an unverifiable size is refused, never trusted.
                const unseen = await queryRaw(parentS.base, '/site/.well-known/search', pad(65537), { headers: json, chunked: true });
                assert.notEqual(unseen.status, 200, '65537 chunked bytes read by a not-yet-seen parent parser are refused');
                await boundary(routerS.base, '/.well-known/search', 'parser in the mounted Router');
                await boundary(parentS.base, '/site/.well-known/search', 'parser in the app above the Router');
                await boundary(wrappedS.base, '/.well-known/search', 'parser called from a wrapper');
                await boundary(boundS.base, '/.well-known/search', 'bound parser');
                await boundary(nestedS.base, '/.well-known/search', 'parser in a nested router');
                await boundary(rawS.base, '/.well-known/search', 'raw path', [null, 'gzip', 'deflate', 'br']);
            } finally { for (const x of servers) await stopApp(x.server); }
        }

        // Review of a9717557, point 3: a cookie-signed-in caller's own token (ov_token) goes on to Search as Bearer and no
        // other cookie does; a scope is said to be searched only when Search reports it ran, and empty, skipped, failed
        // and unreported scopes are told apart.
        resetUpstream();
        {
            const identity = await startApp(makeApp());
            try {
                calls = [];
                await fetch(`${identity.base}/.well-known/search?q=solar`, { headers: { cookie: 'sid=site-session; ov_token=person%2Etoken' } });
                assert.equal(calls[0].headers.Authorization, 'Bearer person.token', 'the session token is forwarded for Search to verify');
                assert.equal(calls[0].headers.Cookie, undefined, 'site cookies are never forwarded');
                answer = { results: [] };
                calls = [];
                const siteOnly = await (await fetch(`${identity.base}/.well-known/search?q=mine&scopes=mine`, { headers: { cookie: 'sid=site-session' } })).text();
                assert.equal(calls[0].headers.Authorization, undefined, 'a cookie without a person token is anonymous upstream');
                assert.doesNotMatch(siteOnly, /mine matched nothing|searched scopes/i, 'a cookie alone never claims mine was searched');
                assert.match(siteOnly, /> Not reported by Search: mine\./);
            } finally { await stopApp(identity.server); }
            const claimed = agent.searchMarkdown('q', [], { results: [] }, { scopes: ['network', 'mine'], signedIn: true });
            assert.doesNotMatch(claimed, /mine matched nothing|searched scopes/i, 'a signed-in hint is not evidence that mine ran');
            const statuses = agent.searchMarkdown('q', [], { results: [], route: { explain: [
                { scope: 'network', step: 'index', ok: true, count: 0 },
                { scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' },
                { scope: 'web', step: 'exchange', ok: false, count: 0, error: 'AI answered 500' },
            ] } }, { scopes: ['network', 'images', 'web', 'mine'] });
            assert.match(statuses, /No public passages matched this query\./, 'network ran and was empty');
            assert.match(statuses, /> Skipped: images \(not indexed yet\)\./);
            assert.match(statuses, /> Failed: web \(AI answered 500\)\./);
            assert.match(statuses, /> Not reported by Search: mine\./);
        }

        // Review of a9717557, point 4: a canonical URL is rewritten only to a twin the result names; downloads, files and
        // unnamed pages keep their address.
        {
            const canonical = [
                { url: 'https://openvibe.software/downloads/OpenVibe-Setup.exe', visibility: 'public' },
                { url: 'https://openvibe.software/download/linux', visibility: 'public' },
                { url: 'https://openvibe.blog/p/no-twin-named' },
                { url: 'https://openvibe.blog/p/cross-origin', markdown_url: 'https://openvibe.wiki/p/cross-origin.md' },
                { url: 'https://openvibe.blog/p/not-markdown', markdown_url: 'https://openvibe.blog/p/not-markdown.html' },
                { url: 'https://example.com/p/external', markdown_url: 'https://example.com/p/external.md' },
            ];
            for (const r of canonical) {
                const rendered = agent.searchMarkdown('q', [{ title: 't', snippet: 's', ...r }]);
                assert.ok(rendered.includes(`## ${r.url}\n`), `${r.url} keeps its canonical URL`);
                assert.ok(!rendered.includes('.md\n'), `${r.url} gets no invented twin`);
            }
            const named = agent.searchMarkdown('q', [{ title: 't', url: 'https://openvibe.blog/p/named', markdown_url: '/p/named.md' }]);
            assert.ok(named.includes('## https://openvibe.blog/p/named.md\n'), 'a same-origin twin the result names is used');
        }

        // Review of a9717557, point 5: the anonymous budget (30 a minute) holds until the host has verified an identity;
        // a forged Authorization or a bare cookie does not lift it, a verified viewer does.
        resetUpstream();
        {
            const verifiedApp = express();
            verifiedApp.use((req, _res, next) => { if (req.headers['x-test-viewer']) req.viewer = { subject: 'usr_verified' }; next(); });
            agent.mount(verifiedApp, { descriptor, render: () => null, search: { url: 'http://search.test', fetchImpl } });
            const verified = await startApp(verifiedApp);
            try {
                // 61 requests: even if a minute boundary falls inside the run, one window holds more than 30.
                for (const headers of [{ authorization: 'Bearer forged' }, { cookie: 'ov_token=forged' }]) {
                    const limited = await startApp(makeApp());
                    try {
                        let refused = null;
                        for (let i = 0; i < 61 && !refused; i++) {
                            const res = await fetch(`${limited.base}/.well-known/search?q=solar`, { headers });
                            await res.text();
                            if (res.status === 429) refused = res;
                        }
                        assert.ok(refused, `${Object.keys(headers)[0]} alone does not lift the anonymous budget`);
                        assert.ok(Number(refused.headers.get('retry-after')) > 0);
                    } finally { await stopApp(limited.server); }
                }
                let ok = 0;
                for (let i = 0; i < 31; i++) {
                    const res = await fetch(`${verified.base}/.well-known/search?q=solar`, { headers: { 'x-test-viewer': '1' } });
                    if (res.status === 200) ok += 1;
                    await res.text();
                }
                assert.equal(ok, 31, 'a host-verified viewer is not held to the anonymous budget');
            } finally { await stopApp(verified.server); }
        }

        console.log('agent-search-facade: GET/QUERY Markdown passages, strict QUERY bodies, local nonbillable HEAD, canonical/private results, scope explanations, Retry-After dates/zero and cross-site defaults pass');
    } finally {
        await stopApp(core.server);
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
