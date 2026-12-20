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
    app.get('/.well-known/agent.json', (req, res) => res.type('application/json').send(JSON.stringify({ name: 'fixture', pad: body100 })));
    app.delete('/.well-known/security.txt', (req, res) => res.type('text/plain').send('sibling surface, not locked'));
    app.get('/guide', (req, res) => res.type('text/plain').send(body100));
    app.get('/guide.md', (req, res) => res.type('text/markdown').send(body100));
    app.head('/guide.md', (req, res) => { res.setHeader('Content-Length', '10000'); res.type('text/markdown').send(body100); });
    app.get('/typed', (req, res) => { res.type('text/markdown').end(new Uint8Array(100)); });
    app.all('/.well-known/search', (req, res) => res.type('text/markdown').send(body100));
    app.get('/.well-known/mcp.json', (req, res) => res.type('application/json').send(JSON.stringify({ name: 'fixture-mcp' })));
    app.get('/guide-204.md', (req, res) => { res.status(204).end(body100); });
    app.get('/failtype.md', (req, res) => { try { res.write({}); } catch { /* the write itself failed: nothing accepted */ } res.end(); });
    app.get('/api/agent/search', (req, res) => res.type('text/markdown').send(body100));
    app.get('/api/agent/other', (req, res) => res.type('text/plain').send(body100));
    const mounted = express.Router();
    mounted.use(createAgentLimits({ windowMs: 60_000, anonymousBytes: 250, signedInBytes: 1000, maxParams: 4, routes: ['/mounted/declared'], now: () => now }));
    mounted.get('/declared', (req, res) => res.type('text/plain').send(body100));
    mounted.get('/guide.md', (req, res) => res.type('text/markdown').send(body100));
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
            const fakeRes = () => ({ statusCode: 200, setHeader() {}, write(c, ...r) { const cb = r.find((f) => typeof f === 'function'); if (cb) cb(); return true; }, end(c, ...r) { const cb = r.find((f) => typeof f === 'function'); if (cb) cb(); } });
            const driveKeyed = (extra) => {
                const res = fakeRes();
                keyed({ method: 'GET', path: '/guide.md', url: '/guide.md', headers: {}, ip: '198.51.100.7', query: {}, ...extra }, res, () => res.end(body100));
                return res.statusCode;
            };
            assert.equal(driveKeyed({}), 200); assert.equal(driveKeyed({}), 200); assert.equal(driveKeyed({}), 200);
            assert.equal(driveKeyed({}), 429, 'no key + no viewer = anonymous IP budget');
            assert.equal(driveKeyed({ viewer: { subject: 'usr_via_viewer' } }), 200, 'viewer identity still verified when key() says nothing');
            assert.equal(driveKeyed({ headers: { 'x-key': 'agent-1' } }), 200, 'key identity signed in');
            // In-flight charging follows the current window, not the retired bucket object.
            const res = fakeRes();
            const req = { method: 'GET', path: '/guide.md', url: '/guide.md', headers: {}, ip: '198.51.100.8', query: {} };
            keyed(req, res, () => {});
            now += 61_000;
            res.write(body100);
            const charged = keyed.buckets.get('twin|ip:198.51.100.8');
            assert.equal(charged.start, now, 'a write after the window rolled charges the current bucket');
            assert.equal(charged.bytes, 100);
            now -= 61_000;
        }

        // The window resets: after it passes, the anonymous bucket serves again.
        now += 61_000;
        assert.equal((await fetch(base + '/guide.md', { headers: ip1 })).status, 200, 'a fresh window resets the budget');

        // Expired bucket records are swept as state grows (unit drive, no HTTP): 1100 stale IPs,
        // one window passes, the next request sweeps them instead of growing without bound.
        const fakeRes = () => ({ setHeader() {}, end() {}, write() { return true; } });
        const drive = (ip) => limits({ method: 'GET', path: '/guide.md', url: '/guide.md', headers: {}, ip, query: {} }, fakeRes(), () => {});
        for (let i = 0; i < 1100; i++) drive(`198.51.100.${i % 250}.${i}`);
        assert.ok(limits.buckets.size > 1024, `state grew past the sweep threshold (${limits.buckets.size})`);
        now += 61_000;
        drive('203.0.113.99');
        assert.ok(limits.buckets.size < 100, `expired buckets swept on the next request (size ${limits.buckets.size})`);

        console.log('agent-limits: surface scope, verified identity, per-surface budgets, occurrence params, typed/HEAD accounting and expiry sweep passed');
    } finally { await new Promise((resolve) => server.close(resolve)); }
})().catch((err) => { console.error(err); process.exitCode = 1; });
