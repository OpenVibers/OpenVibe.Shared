'use strict';
// Search for agents (plan-agent-web item 04): every site mounted with the shared agent layer answers
// GET|QUERY /.well-known/search with Markdown passages from public pages, delegating to OpenVibe.Search's fabric
// scoped to its own host. Anonymous GET answers keep a body-derived ETag; HEAD is local metadata for every caller
// with no upstream call and no invented validator; QUERY strictly honours the declared media type and 64 KiB UTF-8
// boundary; empty/skipped explanations and private hits stay distinct; auth/throttling statuses and Retry-After
// (including HTTP-dates and zero) are preserved.
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const express = require('express');
const agent = require('../agent-layer');

const descriptor = { id: 'blog', name: 'Blog', purpose: 'Public writing', home: 'https://openvibe.blog/', site: 'openvibe.blog' };
assert.equal(agent.agentManifest(descriptor).search, 'https://openvibe.blog/.well-known/search', 'manifest advertises the search endpoint for SDK discovery');

const defaultAnswer = {
    results: [
        { title: 'Solar guide', url: 'https://openvibe.blog/p/solar', snippet: 'Make solar work at home.', score: 0.95, site: 'openvibe.blog' },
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

const queryRaw = (base, path, body, { headers = {}, chunked = false, gzip = false } = {}) => new Promise((resolve, reject) => {
    const u = new URL(path, base);
    let payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    const hs = { 'content-type': 'text/plain', ...headers };
    if (gzip) { payload = zlib.gzipSync(payload); hs['content-encoding'] = 'gzip'; }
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
            { title: 'Wiki', url: 'https://openvibe.wiki/p/x', snippet: 'Inside.', score: 0.5 },
            { title: 'Pic', url: 'https://openvibe.pics/i/cat', snippet: 'A picture.' },
        ]);
        assert.ok(md.includes('## https://example.com/page\n') && !md.includes('example.com/page.md'), 'external canonical URL kept');
        assert.ok(md.includes('## https://openvibe.wiki/p/x.md (score: 0.50)'), 'known OpenVibe twin keeps .md');
        assert.ok(md.includes('## https://openvibe.pics/i/cat\n'), 'Pics picture keeps canonical URL (no 404 twin)');
        assert.ok(!md.includes('score: 0.00'), 'missing score is not fabricated');

        // Private/authorized hits and private-looking paths keep canonical URLs; public hits still twin.
        const publicMarkers = agent.searchMarkdown('q', [
            { title: 'Public vis', url: 'https://openvibe.wiki/p/public-vis', snippet: 'ok', visibility: 'public' },
            { title: 'Public network', url: 'https://openvibe.blog/p/public-network', snippet: 'ok', scope: 'network', visibility: 'public' },
            { title: 'Public vertical', url: 'https://openvibe.video/v/public-vod', snippet: 'ok', scope: 'video', kind: 'document', public: true },
            { title: 'Public flag', url: 'https://openvibe.news/p/public-flag', snippet: 'ok', owner: 'news', type: 'article', id: 'n1', isPublic: true },
            { title: 'Public indexable', url: 'https://openvibe.wiki/p/public-index', snippet: 'ok', scope: 'network', indexable: true },
            { title: 'Pics legal', url: 'https://openvibe.pics/terms', snippet: 'ok' },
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
        assert.match(mixedEmpty, /mine: needs a signed-in person/);
        assert.match(mixedEmpty, /sign-in|sign in/i);
        const partial = agent.searchMarkdown('q', [{ title: 'Hit', url: 'https://openvibe.blog/p/hit', snippet: 'Body.', score: 0.8 }], { results: [], route: { explain: [
            { scope: 'network', step: 'index', ok: true, count: 1 },
            { scope: 'images', step: 'index', ok: false, count: 0, skipped: 'not indexed yet' },
            { scope: 'mine', step: 'index', ok: false, count: 0, skipped: 'needs a signed-in person' },
        ] } });
        assert.match(partial, /> Note: images: not indexed yet; mine: needs a signed-in person\./);
        assert.match(partial, /\*\*Hit\*\*/);
        const failedEmpty = agent.searchMarkdown('q', [], { results: [], route: { explain: [{ scope: 'web', step: 'exchange', ok: false, count: 0, error: 'AI answered 500' }] } });
        assert.match(failedEmpty, /AI answered 500/);
        assert.ok(!failedEmpty.includes('No public passages matched this query.'));
        const failedPartial = agent.searchMarkdown('q', [{ title: 'Hit', url: 'https://openvibe.blog/p/hit', snippet: 'Body.' }], { results: [], route: { explain: [
            { scope: 'network', step: 'index', ok: true, count: 1 },
            { scope: 'web', step: 'exchange', ok: false, count: 0 },
        ] } });
        assert.match(failedPartial, /> Note: web: failed\./);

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
            assert.match(httpSignedInNetworkMineOmitted, /the searched scopes \(network, mine\) matched nothing/i, 'requested scopes fill in a missing explain row');
            assert.ok(!httpSignedInNetworkMineOmitted.includes('No public passages matched this query.'));
            assert.ok(!httpSignedInNetworkMineOmitted.includes('only public, published pages are searchable'));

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
                    { title: 'Public hit', url: 'https://openvibe.blog/p/hit', snippet: 'Public body.', score: 0.8, site: 'openvibe.blog' },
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
            assert.match(httpPartial, /> Note: images: not indexed yet; web: AI answered 500\./);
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

        console.log('agent-search-facade: GET/QUERY Markdown passages, strict QUERY bodies, local nonbillable HEAD, canonical/private results, scope explanations, Retry-After dates/zero and cross-site defaults pass');
    } finally {
        await stopApp(core.server);
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
