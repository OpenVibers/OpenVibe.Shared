'use strict';
/**
 * Request lockdown + bandwidth budgets on agent surfaces (plan-agent-web item 14, Shared slice):
 * wrong methods and bloated parameter lists are refused before they cost anything; response bytes are
 * metered per bucket (signed-in subject, else IP) over a fixed window, and an exhausted budget answers
 * 429 with Retry-After — never a bot block: agents and crawlers share the same generous buckets.
 *
 *   node test/agent-limits.test.js
 */
const assert = require('node:assert/strict');
const express = require('express');
const { createAgentLimits } = require('../agent-limits');

(async () => {
    let now = 1_000_000;
    const app = express();
    app.set('trust proxy', true);
    app.use((req, res, next) => { if (req.headers['x-subject']) req.viewer = { subject: req.headers['x-subject'] }; next(); });
    app.use(createAgentLimits({
        windowMs: 60_000,
        anonymousBytes: 250,
        signedInBytes: 1000,
        maxParams: 4,
        methods: ['GET', 'HEAD', 'POST'],
        routes: ['/.well-known/', '/api/'],
        now: () => now,
    }));
    app.get('/api/doc', (req, res) => res.type('text/plain').send('x'.repeat(100)));
    app.post('/api/doc', (req, res) => res.type('text/plain').send('posted'));
    app.get('/other', (req, res) => res.type('text/plain').send('y'.repeat(5000)));

    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        // Wrong method on an agent surface: refused with Allow, before any handler runs.
        const del = await fetch(base + '/api/doc', { method: 'DELETE' });
        assert.equal(del.status, 405);
        assert.match(del.headers.get('allow'), /GET/);
        assert.equal((await del.json()).code, 'method_not_allowed');

        // Too many parameters: refused.
        const many = await fetch(base + '/api/doc?a=1&b=2&c=3&d=4&e=5');
        assert.equal(many.status, 400);
        assert.equal((await many.json()).code, 'bad_request');

        // Anonymous byte budget: 250 bytes per window, then 429 + Retry-After. Bots get the same bucket.
        const ip1 = { 'x-forwarded-for': '203.0.113.1' };
        assert.equal((await fetch(base + '/api/doc', { headers: ip1 })).status, 200);
        assert.equal((await fetch(base + '/api/doc', { headers: ip1 })).status, 200);
        assert.equal((await fetch(base + '/api/doc', { headers: ip1 })).status, 200, 'the crossing answer still serves (300 bytes spent)');
        const third = await fetch(base + '/api/doc', { headers: ip1 });
        assert.equal(third.status, 429, 'now over the 250-byte anonymous budget: 429');
        assert.ok(Number(third.headers.get('retry-after')) >= 1, 'Retry-After is set');
        assert.equal((await third.json()).code, 'rate_limited');

        // A different address has its own bucket.
        assert.equal((await fetch(base + '/api/doc', { headers: { 'x-forwarded-for': '203.0.113.2' } })).status, 200, 'another IP is another bucket');

        // Signed-in gets the larger bucket on the same address, keyed by subject not IP.
        const asKim = { ...ip1, 'x-subject': 'usr_kim' };
        for (let i = 0; i < 10; i++) assert.equal((await fetch(base + '/api/doc', { headers: asKim })).status, 200, `signed-in answer ${i + 1}`);
        const sixth = await fetch(base + '/api/doc', { headers: asKim });
        assert.equal(sixth.status, 429, 'the signed-in 1000-byte budget also ends in 429, later');

        // Routes outside the agent surfaces are neither refused nor metered.
        assert.equal((await fetch(base + '/other', { method: 'DELETE', headers: ip1 })).status, 404, 'DELETE /other reaches the app (404, not the lockdown 405)');

        // The window resets: after it passes, the anonymous bucket serves again.
        now += 61_000;
        assert.equal((await fetch(base + '/api/doc', { headers: ip1 })).status, 200, 'a fresh window resets the budget');
        console.log('agent-limits: method/param lockdown, anon+signed-in byte budgets, 429+Retry-After, window reset passed');
    } finally { await new Promise((resolve) => server.close(resolve)); }
})().catch((err) => { console.error(err); process.exitCode = 1; });
