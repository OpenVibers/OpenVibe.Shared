'use strict';
/**
 * Request lockdown + bandwidth budgets on agent surfaces (plan-agent-web item 14, Shared slice):
 * only agent surfaces are locked/metered (well-known files, Markdown twins named/queried/
 * negotiated, the search endpoint, host-declared surfaces) — ordinary API writes pass untouched
 * and preflight is never refused. Wrong methods and bloated parameter lists (occurrences, not
 * distinct names) are refused before they cost anything; response bytes are metered per surface
 * per bucket — verified identity (viewer/actor) or the anonymous IP fallback, never a bare
 * Authorization claim — counting actual body bytes (typed arrays at face value, HEAD free).
 * An exhausted budget answers 429 with Retry-After. Expired buckets are swept as state grows.
 *
 *   node test/agent-limits.test.js
 */
const assert = require('node:assert/strict');
const express = require('express');
const { createAgentLimits } = require('../agent-limits');
const agentLayer = require('../agent-layer');
const { allowTwin, twinRequest } = require('../agent-routing');

async function testMountedLayer() {
    const limits = createAgentLimits({ anonymousBytes: 1, maxParams: 5 });
    const app = express();
    const router = express.Router();
    const render = (path, { query }) => {
        if (!['/', '/alpha', '/beta'].includes(path)) return null;
        const part = path === '/' ? 'Index' : path === '/alpha' ? 'Alpha' : 'Beta';
        const filter = query.get('topic') === 'local' ? ' Local topic.' : '';
        return { html: '<html><head><title>' + part + '</title></head><body><main><h1>' + part + '</h1><p>Fixture page.' + filter + '</p></main></body></html>' };
    };
    router.use(limits);
    // Ordinary resources resembling a Markdown request still have their own representation.
    router.all('/feed.xml', (_req, res) => res.type('application/rss+xml').send('<rss><channel><title>Fixture live feed</title></channel></rss>'));
    router.get('/unmarked.md', (_req, res) => res.type('text/markdown').send('# Independently authored Markdown'));
    router.get('/timeline-xml', (_req, res) => res.type('application/atom+xml').send('<feed><title>Standalone feed</title></feed>'));
    router.get('/.well-known/mcp.md', (_req, res) => res.type('text/markdown').send('# MCP discovery'));
    // Like an app registering its own API before the agent layer.
    router.all(['/api/doc.md', '/api', '/auth/help.md', '/assets/help.md'], (_req, res) => res.json({ fixture: 'ordinary route' }));
    agentLayer.mount(router, {
        descriptor: { name: 'Fixture site', home: 'https://fixture.example', forAgents: false },
        render, auto: false,
        // Only this fixture's POST is known to address a twin rather than a native route.
        classifyTwin: (path, { method }) => path === '/alpha' && method === 'POST' ? true : null,
    });
    router.all('/ordinary', (_req, res) => res.type('html').send('<main>HTML when no twin is published</main>'));
    router.all('/.well-known/search', (req, res) => res.json({ method: req.method }));
    const api = express.Router();
    const apiLimits = createAgentLimits({ anonymousBytes: 1, maxParams: 1, routes: ['/api/agent'] });
    api.use(apiLimits);
    api.all('/doc.md', (_req, res) => res.type('text/markdown').send('# API documentation, not a public page twin'));
    api.all('/.well-known/mcp.md', (_req, res) => res.type('text/markdown').send('# Internal API documentation'));
    api.get('/agent/status', (_req, res) => res.type('text/plain').send('declared'));
    app.use('/api', api);
    app.use('/first', router);
    app.use('/second', router);
    app.use(router);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const root = 'http://127.0.0.1:' + server.address().port;
    const get = (path, init) => fetch(root + path, init);
    const markdown = { Accept: 'text/markdown' };
    const status = async (path, expected, init) => {
        const res = await get(path, init);
        const body = await res.text();
        assert.equal(res.status, expected, path + ' unexpectedly answered ' + res.status);
        return { headers: res.headers, body };
    };
    try {
        for (let i = 0; i < 2; i++) {
            await status('/api/doc.md?format=markdown&a=1&b=2', 200, { headers: markdown });
            await status('/api/doc.md', 200, { method: 'POST', headers: markdown });
            await status('/api/.well-known/mcp.md', 200, { method: 'POST', headers: markdown });
        }
        assert.equal(apiLimits.buckets.size, 0, 'an ordinary Markdown response under the actual /api mount is not a bucket');
        await status('/api/agent/status', 200, { method: 'HEAD' });
        await status('/api/agent/status', 200);
        await status('/api/agent/status', 429);
        const firstDiscovery = await status('/.well-known/mcp.md', 200);
        assert.match(firstDiscovery.body, /MCP discovery/);
        for (const prefix of ['', '/first', '/second']) {
            const offered = await status(prefix + '/alpha?format=markdown&topic=local', 200);
            assert.match(offered.headers.get('content-type'), /^text\/markdown\b/);
            assert.match(offered.body, /# Alpha/);
            assert.match(offered.body, /Local topic/);
            await status(prefix + '/alpha.md', 429);
            await status(prefix + '/alpha?topic=another', 429, { headers: markdown });
            const beta = await status(prefix + '/beta.md', 200);
            assert.match(beta.body, /# Beta/);
            assert.doesNotMatch(beta.body, /Local topic/);
            await status(prefix + '/beta?format=markdown', 429);
            const index = await status(prefix + '/index.md', 200);
            assert.match(index.body, /# Index/);
            await status(prefix + '/?format=markdown', 429);
            for (const accept of ['*/*', 'text/*', 'text/html', 'text/markdown;q=0, */*', 'text/html;q=0.9, text/markdown;q=0.5']) {
                const html = await status(prefix + '/alpha', 200, { headers: { Accept: accept } });
                assert.match(html.headers.get('content-type'), /^text\/html\b/, accept);
            }
            const negotiation = await status(prefix + '/alpha', 429, { headers: { Accept: 'text/html;q=0.3, text/markdown;q=0.9' } });
            assert.ok(Number(negotiation.headers.get('retry-after')) > 0);
            for (let i = 0; i < 2; i++) {
                const fallback = await status(prefix + '/ordinary', 200, { headers: markdown });
                assert.match(fallback.headers.get('content-type'), /^text\/html\b/);
            }
            for (const path of ['/api/doc.md', '/api', '/auth/help.md', '/assets/help.md']) {
                await status(prefix + path + '?format=markdown', 200, { headers: markdown });
                await status(prefix + path, 200, { method: 'POST', headers: markdown });
            }

            for (let i = 0; i < 2; i++) {
                await status(prefix + '/feed.xml', 200, { headers: markdown });
                await status(prefix + '/feed.xml?format=markdown&a=1&b=2&c=3&d=4', 200, { headers: markdown });
                await status(prefix + '/unmarked.md', 200);
                await status(prefix + '/timeline-xml', 200, { headers: markdown });
            }
            const absentNames = new Set(['/feed.xml', '/unmarked', '/timeline-xml', '/ordinary'].map(path => 'twin:' + prefix + path));
            for (const key of limits.buckets.keys()) assert.ok(!absentNames.has(JSON.parse(key)[0]), 'responses with no actual twin leave no budget state');
            if (prefix) {
                const mcp = await status(prefix + '/.well-known/mcp', 200);
                assert.ok(Array.isArray(JSON.parse(mcp.body).servers));
            } else {
                // The published Markdown was served first and shares this JSON alias budget.
                await status('/.well-known/mcp', 429);
            }
            await status(prefix + '/.well-known/mcp.json', 429);
            await status(prefix + '/.well-known/mcp.md', 429);
            await status(prefix + '/.well-known/MCP.MD/', 429);
            const manifest = await status(prefix + '/.well-known/agent.json', 200);
            assert.equal(JSON.parse(manifest.body).name, 'Fixture site');
            for (const path of ['/alpha.md', '/alpha?format=markdown', '/.well-known/mcp.json', '/.well-known/mcp.md', '/.well-known/agent.json']) {
                const wrong = await status(prefix + path, 405, { method: 'POST' });
                assert.equal(wrong.headers.get('allow'), 'GET, HEAD');
            }
            await status(prefix + '/.well-known/search', 200, { method: 'HEAD' });
            const search = await status(prefix + '/.well-known/search', 200, { method: 'QUERY' });
            assert.equal(JSON.parse(search.body).method, 'QUERY');
            await status(prefix + '/.well-known/search', 429);
            for (const method of ['POST', 'DELETE']) {
                const wrongSearch = await status(prefix + '/.well-known/search', 405, { method });
                assert.equal(wrongSearch.headers.get('allow'), 'GET, HEAD, QUERY');
            }
        }
    } finally { await new Promise((resolve) => server.close(resolve)); }
}


// Same URLs can be actual automatic twins or native authored/HTML/feed responses.
// Verify every selector and both quota states against the actual automatic layer,
// not by guessing from MIME, suffix, token-looking headers, or a previously used bucket.
async function testAutomaticTwinSelection() {
    const limits = createAgentLimits({ anonymousBytes: 1, maxParams: 3 });
    const app = express();
    const router = express.Router();
    router.use(limits);
    agentLayer.mount(router, { descriptor: { home: 'https://fixture.example', forAgents: false } });
    const native = [
        ['/readme', 'text/markdown', '# Authored, not a twin'],
        ['/notes', 'text/markdown', '# Authored Markdown with a token header', true],
        ['/digest', 'text/html', '<main>HTML fallback, not a twin</main>'],
        ['/timeline', 'application/atom+xml', '<feed><title>Native feed</title></feed>'],
    ];
    for (const [path, type, body, tokenHeader] of native) {
        router.all([path, path + '.md'], (req, res, next) => {
            if (req.query.view === 'native') {
                if (tokenHeader) res.set('X-Markdown-Tokens', '90');
                return res.set('Cache-Control', 'private, no-store').type(type).send(body);
            }
            if (req.path === path) return res.set('Cache-Control', 'public').type('html').send('<main><h1>Public fixture</h1><p>Generated Markdown source.</p></main>');
            return next();
        });
    }
    app.use(router);
    app.use((_req, res) => res.status(404).type('text/plain').send('Native 404'));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const root = 'http://127.0.0.1:' + server.address().port;
    const cases = [
        ['named', '.md', '', '*/*'],
        ['query', '', 'format=markdown&', '*/*'],
        ['Accept', '', '', 'text/markdown'],
    ];
    const failures = [];
    try {
        for (const [path, type, body] of native) {
            for (const state of ['fresh', 'spent']) {
                if (state === 'spent') {
                    const served = await fetch(root + path + '.md');
                    assert.equal(served.status, 200, path + ' initially serves a genuine twin');
                    assert.match(await served.text(), /Generated Markdown source/);
                }
                for (const [label, suffix, prefix, Accept] of cases) {
                    for (const [method, extra] of [['GET', ''], ['GET', '&a=1&b=2&c=3&d=4'], ['HEAD', '&a=1&b=2&c=3&d=4'], ['POST', '&a=1&b=2&c=3&d=4']]) {
                        const res = await fetch(root + path + suffix + '?' + prefix + 'view=native' + extra, { method, headers: { Accept } });
                        const actual = [res.status, res.headers.get('content-type').split(';')[0], res.headers.get('cache-control'), await res.text()];
                        const expected = [200, type, 'private, no-store', method === 'HEAD' ? '' : body];
                        if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push([path, state, label, method, extra ? 'overlimit' : 'normal', actual[0], actual[1]]);
                    }
                }
                if (state === 'fresh') assert.ok(![...limits.buckets.keys()].some(key => JSON.parse(key)[0] === 'twin:' + path));
            }
            for (const [label, suffix, prefix, Accept] of cases) {
                const headers = { Accept };
                const response = await fetch(root + path + suffix + (prefix ? '?' + prefix.slice(0, -1) : ''), { headers });
                assert.equal(response.status, 429, label + ' still enforces the real twin budget');
                assert.ok(Number(response.headers.get('retry-after')) > 0);
                const tooMany = await fetch(root + path + suffix + '?' + prefix + 'a=1&b=2&c=3&d=4', { headers });
                assert.equal(tooMany.status, 400, label + ' still enforces the real twin parameter limit');
                const write = await fetch(root + path + suffix + (prefix ? '?' + prefix.slice(0, -1) : ''), { method: 'POST', headers });
                assert.equal(write.status, label === 'named' ? 404 : 200,
                    label + ' without a classifier reaches its native route even after a successful twin read');
                assert.equal(write.headers.get('allow'), null);
                assert.match(await write.text(), label === 'named' ? /Native 404/ : /Public fixture/);
            }
        }
        assert.deepEqual(failures, [], 'the native route must retain its status, media type, cache policy and body');
    } finally { await new Promise((resolve) => server.close(resolve)); }
}

function testHardBucketCap() {
    let now = 10_000;
    const limit = createAgentLimits({ windowMs: 20, anonymousBytes: 1000, routes: ['/cap'], now: () => now });
    const path = '/cap';
    const drive = (subject, next) => {
        const callbacks = [];
        const res = {
            statusCode: 200, setHeader() {},
            write(_chunk, ...rest) { callbacks.push(rest.find((f) => typeof f === 'function')); return true; },
            end(_chunk, ...rest) { callbacks.push(rest.find((f) => typeof f === 'function')); },
        };
        limit({ method: 'GET', path, url: path, headers: {}, viewer: { subject } }, res, () => next(res));
        assert.ok(limit.buckets.size <= 8192, 'all insertions respect the hard cap immediately');
        return callbacks;
    };
    const key = (subject) => JSON.stringify(['/cap', 'subject:' + subject]);
    const pending = drive('fixture-stream', (res) => res.write(new Uint8Array(7)));
    for (let i = 1; i < 8192; i++) drive('fixture-reader-' + i, () => {});
    assert.equal(limit.buckets.size, 8192, 'the exact cap is usable');
    drive('fixture-latest', () => {});
    assert.equal(limit.buckets.size, 8192, 'one more new entry stays at the cap in the same clock tick');
    assert.equal(limit.buckets.has(key('fixture-stream')), false, 'normal oldest-first eviction');
    now += 21; // a new quota window, still within the sweep throttle
    pending[0]();
    assert.equal(limit.buckets.size, 8192, 'a deferred accepted write also stays at the cap');
    assert.deepEqual(limit.buckets.get(key('fixture-stream')), { start: now, bytes: 7 }, 'only accepted bytes charge the current window');
    const denied = drive('fixture-failed', (res) => res.end('Unaccepted body'));
    denied[0](new Error('fixture transport did not accept the body'));
    assert.equal(limit.buckets.get(key('fixture-failed')).bytes, 0);
    assert.equal(limit.buckets.size, 8192);
}


(async () => {
    let now = 1_000_000;
    const limits = createAgentLimits({
        windowMs: 60_000,
        anonymousBytes: 250,
        signedInBytes: 1000,
        maxParams: 4,
        routes: ['/api/agent'],
        now: () => now,
    });
    const app = express();
    app.set('trust proxy', true);
    app.use((req, res, next) => { if (req.headers['x-subject']) req.viewer = { subject: req.headers['x-subject'] }; next(); });
    app.use(limits);
    const body100 = 'x'.repeat(100);
    // Exercise accepted-byte accounting with streaming/typed bodies without a Markdown converter.
    const asTwin = (req, res, send) => {
        if (allowTwin(res, twinRequest(req).path)) send(res.type('text/markdown').set('X-Markdown-Tokens', '25'));
    };
    app.get('/.well-known/agent.json', (req, res) => res.type('application/json').send(JSON.stringify({ name: 'fixture', pad: body100 })));
    app.delete('/.well-known/security.txt', (req, res) => res.type('text/plain').send('sibling surface, not locked'));
    app.get('/guide', (req, res) => asTwin(req, res, (out) => out.send(body100)));
    app.head('/guide.md', (req, res) => asTwin(req, res, (out) => {
        out.setHeader('Content-Length', '10000');
        out.end();
    }));
    app.get('/guide.md', (req, res) => asTwin(req, res, (out) => out.send(body100)));
    app.get('/typed', (req, res) => asTwin(req, res, (out) => out.end(new Uint8Array(100))));
    app.all('/.well-known/search', (req, res) => res.type('text/markdown').send(body100));
    app.get('/.well-known/mcp.json', (req, res) => res.type('application/json').send(JSON.stringify({ name: 'fixture-mcp' })));
    app.get('/guide-204.md', (req, res) => asTwin(req, res, (out) => out.status(204).end(body100)));
    app.get('/failtype.md', (req, res) => asTwin(req, res, (out) => { try { out.write({}); } catch { /* nothing accepted */ } out.end(); }));
    app.get('/api/agent/search', (req, res) => res.type('text/markdown').send(body100));
    app.get('/api/agent/other', (req, res) => res.type('text/plain').send(body100));
    const mounted = express.Router();
    mounted.use(createAgentLimits({ windowMs: 60_000, anonymousBytes: 250, signedInBytes: 1000, maxParams: 4, routes: ['/mounted/declared'], now: () => now }));
    mounted.get('/declared', (req, res) => res.type('text/plain').send(body100));
    mounted.get('/guide.md', (req, res) => asTwin(req, res, (out) => out.send(body100)));
    app.use('/mounted', mounted);
    app.get('/api/agents', (req, res) => res.type('text/plain').send(body100));
    app.post('/api/doc', (req, res) => res.type('text/plain').send('posted'));
    app.put('/api/doc', (req, res) => res.type('text/plain').send('put'));
    app.get('/api/doc', (req, res) => res.type('text/plain').send('y'.repeat(5000)));
    app.get('/other', (req, res) => res.type('text/plain').send('y'.repeat(5000)));

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const ip1 = { 'x-forwarded-for': '203.0.113.1' };
    try {
        // Wrong method on an agent surface: refused with Allow, before any handler runs.
        const del = await fetch(base + '/.well-known/agent.json', { method: 'DELETE' });
        assert.equal(del.status, 405);
        assert.match(del.headers.get('allow'), /GET/);
        assert.equal((await del.json()).code, 'method_not_allowed');

        // Sibling well-known files and ordinary API writes are not agent surfaces: untouched.
        assert.equal((await fetch(base + '/.well-known/security.txt', { method: 'DELETE' })).status, 200, 'a sibling well-known file is not locked');
        assert.equal((await fetch(base + '/api/doc', { method: 'PUT' })).status, 200, 'an ordinary API write is not blocked');
        assert.equal((await fetch(base + '/api/doc?a=1&b=2&c=3&d=4&e=5&f=6')).status, 200, 'ordinary API params are not limited here');
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/api/doc', { headers: ip1 })).status, 200, 'ordinary API bytes are not metered');
        assert.equal((await fetch(base + '/api/agents', { method: 'DELETE' })).status, 404, 'the sibling of a declared surface (/api/agents vs /api/agent) is not caught');

        // Preflight is never refused.
        const preflight = await fetch(base + '/.well-known/agent.json', { method: 'OPTIONS', headers: { Origin: 'https://x.example', 'Access-Control-Request-Method': 'GET' } });
        assert.notEqual(preflight.status, 405, 'OPTIONS preflight passes the lockdown');

        // Parameter occurrences count, not distinct names.
        const repeats = await fetch(base + '/.well-known/agent.json?a=1&a=2&a=3&a=4&a=5');
        assert.equal(repeats.status, 400, 'five occurrences of one name exceed maxParams=4');
        assert.equal((await repeats.json()).code, 'bad_request');

        // Twins are surfaces however reached: named .md, Accept negotiation, ?format=markdown.
        assert.equal((await fetch(base + '/guide.md', { headers: ip1 })).status, 200);
        assert.equal((await fetch(base + '/guide', { headers: { ...ip1, Accept: 'text/markdown' } })).status, 200);
        assert.equal((await fetch(base + '/guide?format=markdown', { headers: ip1 })).status, 200, 'three 100-byte twin answers spend the twin bucket (300 ≥ 250)');
        const twinSpent = await fetch(base + '/guide.md', { headers: ip1 });
        assert.equal(twinSpent.status, 429, 'the shared twin bucket is exhausted across all three reach paths');
        assert.ok(Number(twinSpent.headers.get('retry-after')) >= 1, 'Retry-After is set');
        assert.equal((await twinSpent.json()).code, 'rate_limited');

        // Budgets are per surface: the well-known bucket for the same IP is untouched by twin spend.
        assert.equal((await fetch(base + '/.well-known/agent.json', { headers: ip1 })).status, 200, 'well-known bucket is separate from the twin bucket');
        // And a host-declared surface has its own bucket too.
        assert.equal((await fetch(base + '/api/agent/search', { headers: ip1 })).status, 200, 'declared surface bucket is separate again');

        // HEAD answers are bodyless: charged nothing, however large the declared length.
        const ipHead = { 'x-forwarded-for': '203.0.113.9' };
        assert.equal((await fetch(base + '/guide.md', { headers: ipHead })).status, 200);
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/guide.md', { method: 'HEAD', headers: ipHead })).status, 200);
        assert.equal((await fetch(base + '/guide.md', { headers: ipHead })).status, 200, 'HEAD responses cost no budget (100 spent, still under 250)');
        assert.equal((await fetch(base + '/guide.md', { headers: ipHead })).status, 200, 'the crossing GET still serves (300 spent)');
        assert.equal((await fetch(base + '/guide.md', { headers: ipHead })).status, 429, 'then the budget ends it');

        // Typed arrays count at face value (100 bytes, not a "0,0,0…" string): 250 budget = 3 answers.
        const ipTyped = { 'x-forwarded-for': '203.0.113.10' };
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/typed', { headers: { ...ipTyped, Accept: 'text/markdown' } })).status, 200, `typed-array answer ${i + 1}`);
        assert.equal((await fetch(base + '/typed', { headers: { ...ipTyped, Accept: 'text/markdown' } })).status, 429, 'typed arrays were charged 100 bytes each');

        // Verified identity earns the signed-in bucket; a bare Authorization claim does not.
        const asKim = { ...ip1, 'x-subject': 'usr_kim' };
        for (let i = 0; i < 10; i++) assert.equal((await fetch(base + '/guide.md', { headers: asKim })).status, 200, `signed-in answer ${i + 1}`);
        assert.equal((await fetch(base + '/guide.md', { headers: asKim })).status, 429, 'the 1000-byte signed-in budget also ends, later');
        const ipAuth = { 'x-forwarded-for': '203.0.113.20', Authorization: 'Bearer unverified-token' };
        assert.equal((await fetch(base + '/guide.md', { headers: ipAuth })).status, 200);
        assert.equal((await fetch(base + '/guide.md', { headers: ipAuth })).status, 200);
        assert.equal((await fetch(base + '/guide.md', { headers: ipAuth })).status, 200);
        assert.equal((await fetch(base + '/guide.md', { headers: ipAuth })).status, 429, 'a bare Authorization header gets only the anonymous IP budget');

        // Search's QUERY method is supported there (and only there, by surface).
        assert.equal((await fetch(base + '/.well-known/search', { method: 'QUERY' })).status, 200, 'QUERY is accepted on the search surface');

        // Ordinary APIs stay unmetered whatever they ask for: negotiation/query twins never apply under /api/.
        const ipApi = { 'x-forwarded-for': '203.0.113.30' };
        for (let i = 0; i < 4; i++) assert.equal((await fetch(base + '/api/doc', { method: 'POST', headers: { ...ipApi, Accept: 'text/markdown' } })).status, 200, 'a Markdown-Accept API write is not twin-metered');
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/api/doc?format=markdown', { headers: ipApi })).status, 200, 'a format=markdown API read is not twin-metered');

        // Negotiation agrees with the mount: q=0 and html-preferred are NOT Markdown twins.
        const ipNeg = { 'x-forwarded-for': '203.0.113.31' };
        for (let i = 0; i < 4; i++) assert.equal((await fetch(base + '/guide', { headers: { ...ipNeg, Accept: 'text/markdown;q=0, */*' } })).status, 200, 'q=0 markdown is not negotiated');
        for (let i = 0; i < 4; i++) assert.equal((await fetch(base + '/guide', { headers: { ...ipNeg, Accept: 'text/html;q=0.9, text/markdown;q=0.5' } })).status, 200, 'html-preferred negotiation is not a twin');
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/guide', { headers: { ...ipNeg, Accept: 'text/markdown' } })).status, 200, 'true negotiation spends the twin bucket');
        assert.equal((await fetch(base + '/guide', { headers: { ...ipNeg, Accept: 'text/markdown' } })).status, 429);

        // Canonical well-known routes are isolated from each other.
        const ipWell = { 'x-forwarded-for': '203.0.113.32' };
        assert.equal((await fetch(base + '/.well-known/agent.json', { headers: ipWell })).status, 200);
        assert.equal((await fetch(base + '/.well-known/agent.json', { headers: ipWell })).status, 200);
        assert.equal((await fetch(base + '/.well-known/agent.json', { headers: ipWell })).status, 429, 'agent.json bucket spent (~260 of 250)');
        assert.equal((await fetch(base + '/.well-known/mcp.json', { headers: ipWell })).status, 200, 'mcp.json has its own bucket');

        // Aliases of a declared surface share its canonical bucket.
        const ipAlias = { 'x-forwarded-for': '203.0.113.33' };
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/api/agent/search', { headers: ipAlias })).status, 200);
        assert.equal((await fetch(base + '/api/agent/other', { headers: ipAlias })).status, 429, 'a sibling under the declared surface shares its bucket');

        // Parameters after a literal '?' inside a value still count as occurrences.
        assert.equal((await fetch(base + '/.well-known/agent.json?q=a?b&c=d&e=f&g=h&i=j')).status, 400, 'params after a literal ? in a value count');

        // Mounted limits see the full path: declared routes match inside a sub-router.
        assert.equal((await fetch(base + '/mounted/declared', { method: 'DELETE' })).status, 405, 'a declared route mounted under /mounted is locked');
        const ipMounted = { 'x-forwarded-for': '203.0.113.34' };
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/mounted/guide.md', { headers: ipMounted })).status, 200);
        assert.equal((await fetch(base + '/mounted/guide.md', { headers: ipMounted })).status, 429, 'mounted twins are metered by full path');

        // Bodyless and failed writes charge nothing (204s and a throwing write leave the budget intact).
        const ipBodyless = { 'x-forwarded-for': '203.0.113.35' };
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/guide-204.md', { headers: ipBodyless })).status, 204);
        assert.equal((await fetch(base + '/failtype.md', { headers: ipBodyless })).status, 200);
        for (let i = 0; i < 3; i++) assert.equal((await fetch(base + '/guide.md', { headers: ipBodyless })).status, 200, `budget intact after bodyless/failed writes (${i + 1})`);
        assert.equal((await fetch(base + '/guide.md', { headers: ipBodyless })).status, 429);

        // A key extractor that returns nothing falls back (viewer, then IP) instead of a shared signed bucket.
        {
            const keyed = createAgentLimits({ windowMs: 60_000, anonymousBytes: 250, signedInBytes: 1000, now: () => now, key: (req) => req.headers['x-key'] || undefined });
            const fakeRes = () => ({ statusCode: 200, setHeader() {}, getHeader(name) { return name === 'Content-Type' ? 'text/markdown' : '25'; }, write(c, ...r) { const cb = r.find((f) => typeof f === 'function'); if (cb) cb(); return true; }, end(c, ...r) { const cb = r.find((f) => typeof f === 'function'); if (cb) cb(); } });
            const driveKeyed = (extra) => {
                const res = fakeRes();
                keyed({ method: 'GET', path: '/guide.md', url: '/guide.md', headers: {}, ip: '198.51.100.7', query: {}, ...extra }, res, () => { if (allowTwin(res, '/guide')) res.end(body100); });
                return res.statusCode;
            };
            assert.equal(driveKeyed({}), 200); assert.equal(driveKeyed({}), 200); assert.equal(driveKeyed({}), 200);
            assert.equal(driveKeyed({}), 429, 'no key + no viewer = anonymous IP budget');
            assert.equal(driveKeyed({ viewer: { subject: 'usr_via_viewer' } }), 200, 'viewer identity still verified when key() says nothing');
            assert.equal(driveKeyed({ headers: { 'x-key': 'agent-1' } }), 200, 'key identity signed in');
            // In-flight charging follows the current window, not the retired bucket object.
            const res = fakeRes();
            const req = { method: 'GET', path: '/guide.md', url: '/guide.md', headers: {}, ip: '198.51.100.8', query: {} };
            keyed(req, res, () => { assert.ok(allowTwin(res, '/guide')); });
            now += 61_000;
            res.write(body100);
            const charged = keyed.buckets.get(JSON.stringify(['twin:/guide', 'ip:198.51.100.8']));
            assert.equal(charged.start, now, 'a write after the window rolled charges the current bucket');
            assert.equal(charged.bytes, 100);
            now -= 61_000;
        }

        // The window resets: after it passes, the anonymous bucket serves again.
        now += 61_000;
        assert.equal((await fetch(base + '/guide.md', { headers: ip1 })).status, 200, 'a fresh window resets the budget');

        // Expired bucket records are swept as state grows (unit drive, no HTTP): 1100 stale IPs,
        // one window passes, the next request sweeps them instead of growing without bound.
        const drive = (ip) => {
            const res = {
                statusCode: 200, setHeader() {},
                getHeader(name) { return name === 'Content-Type' ? 'text/markdown' : '1'; },
                write() { return true; },
                end(_body, callback) { if (callback) callback(); },
            };
            limits({ method: 'GET', path: '/guide.md', url: '/guide.md', headers: {}, ip, query: {} }, res, () => { if (allowTwin(res, '/guide')) res.end('fixture'); });
        };
        for (let i = 0; i < 1100; i++) drive(`198.51.100.${i % 250}.${i}`);
        assert.ok(limits.buckets.size > 1024, `state grew past the sweep threshold (${limits.buckets.size})`);
        now += 61_000;
        drive('203.0.113.99');
        assert.ok(limits.buckets.size < 100, `expired buckets swept on the next request (size ${limits.buckets.size})`);

        await testMountedLayer();
        await testAutomaticTwinSelection();
        testHardBucketCap();

        console.log('agent-limits: surface scope, verified identity, per-surface budgets, occurrence params, typed/HEAD accounting and expiry sweep passed');
    } finally { await new Promise((resolve) => server.close(resolve)); }
})().catch((err) => { console.error(err); process.exitCode = 1; });
