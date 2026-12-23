'use strict';
// ready.js: required vs optional checks, status/latency/checked_at on every check, timeouts,
// cached checks keep the time they really ran, failure reasons never leak secrets, and skipped checks
// never make a service green (roadmap WS-Q task 7).
const assert = require('assert');
const { createReadiness, safeReason, skip } = require('../ready');

(async () => {
    assert.throws(() => createReadiness({}), /service/);
    assert.throws(() => createReadiness({ service: 's', checks: [{ name: 'Bad Name', check: () => true }] }), /bad check name/);
    assert.throws(() => createReadiness({ service: 's', checks: [{ name: 'db', check: () => true }, { name: 'db', check: () => true }] }), /duplicate/);

    let dbUp = true; let mediaUp = true; let remoteCalls = 0;
    const ready = createReadiness({
        service: 'community',
        release: 'abc1234',
        checks: [
            { name: 'db', required: true, check: () => { if (!dbUp) throw new Error('SQLITE_CANTOPEN: unable to open database file'); return true; } },
            { name: 'network_jwks', required: true, check: () => ({ ok: true, detail: { kid: 'ov-network-1' } }) },
            { name: 'media', required: false, check: () => (mediaUp ? true : 'Media answered 502') },
            { name: 'remote_tier', required: false, cacheMs: 60000, check: async () => { remoteCalls++; return { ok: false, error: 'GET https://user:pw@b2.example/bucket?X-Amz-Signature=abc failed' }; } },
            { name: 'slow', required: false, timeoutMs: 30, check: () => new Promise((resolve) => setTimeout(resolve, 500)) },
        ],
        details: () => ({ queue: 3, ready: 'ignored: never overrides a computed field' }),
    });

    let body = await ready.run();
    assert.strictEqual(body.ready, true, 'optional failures keep the service ready');
    assert.strictEqual(body.status, 'degraded');
    assert.deepStrictEqual(body.failed, []);
    assert.deepStrictEqual(body.degraded, ['remote_tier', 'slow']);
    assert.strictEqual(body.service, 'community');
    assert.strictEqual(body.release, 'abc1234');
    assert.strictEqual(body.queue, 3);
    for (const [name, c] of Object.entries(body.checks)) {
        assert.ok(['ok', 'fail'].includes(c.status), name);
        assert.strictEqual(typeof c.latency_ms, 'number', `${name} latency`);
        assert.ok(!Number.isNaN(Date.parse(c.checked_at)), `${name} checked_at`);
        assert.strictEqual(typeof c.required, 'boolean');
    }
    assert.deepStrictEqual(body.checks.network_jwks.detail, { kid: 'ov-network-1' });
    assert.strictEqual(body.checks.slow.error, 'timeout');
    const leaked = body.checks.remote_tier.error;
    assert.ok(!/pw@|Signature=abc|\?/.test(leaked), `no credentials or query in reasons: ${leaked}`);
    assert.ok(leaked.includes('https://b2.example/bucket'));

    // Cached optional check: not re-run, and still reports when it actually ran.
    const firstAt = body.checks.remote_tier.checked_at;
    await new Promise((r) => setTimeout(r, 5));
    body = await ready.run();
    assert.strictEqual(remoteCalls, 1);
    assert.strictEqual(body.checks.remote_tier.checked_at, firstAt);

    // All healthy apart from the cached remote tier.
    mediaUp = false;
    body = await ready.run();
    assert.ok(body.degraded.includes('media'));
    assert.strictEqual(body.checks.media.error, 'Media answered 502');

    // A required failure is not ready, with the reason.
    dbUp = false;
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
    await ready.handler({}, res);
    assert.strictEqual(res.statusCode, 503);
    assert.strictEqual(res.headers['Cache-Control'], 'no-store');
    body = JSON.parse(res.body);
    assert.strictEqual(body.ready, false);
    assert.strictEqual(body.status, 'not_ready');
    assert.deepStrictEqual(body.failed, ['db']);
    assert.match(body.checks.db.error, /SQLITE_CANTOPEN/);

    dbUp = true; mediaUp = true;
    const ok = createReadiness({ service: 'x', checks: [{ name: 'db', check: () => 1 }, { name: 'falsey', required: false, check: () => false }] });
    const res2 = { setHeader() {}, end(b) { this.body = b; } };
    await ok.handler({}, res2);
    assert.strictEqual(res2.statusCode, 200);
    assert.strictEqual(JSON.parse(res2.body).checks.falsey.error, 'check returned false');

    // No fake green: nothing checked is not green.
    const none = await createReadiness({ service: 'x' }).run();
    assert.strictEqual(none.ready, true);
    assert.strictEqual(none.status, 'degraded', 'no check ran: not green');
    assert.deepStrictEqual(none.skipped, []);

    // Skipped checks: status skipped with the reason, never ok; an optional one leaves a verified service green,
    // a required one is yellow, and a service whose every check was skipped is yellow.
    const withSkips = createReadiness({ service: 'x', checks: [
        { name: 'db', check: () => true },
        { name: 'discord_bot', required: false, check: () => skip('not configured') },
        { name: 'legacy', required: false, check: () => ({ skipped: true }) },
    ] });
    body = await withSkips.run();
    assert.strictEqual(body.status, 'ready', 'optional skips do not turn a verified service yellow');
    assert.deepStrictEqual(body.skipped, ['discord_bot', 'legacy']);
    assert.deepStrictEqual(body.degraded, []);
    assert.deepStrictEqual([body.checks.discord_bot.status, body.checks.discord_bot.reason], ['skipped', 'not configured']);
    assert.strictEqual(body.checks.legacy.reason, 'not checked');
    assert.ok(!('error' in body.checks.discord_bot));
    const reqSkip = createReadiness({ service: 'x', checks: [
        { name: 'db', check: () => true },
        { name: 'storage', check: () => skip('bucket not configured', { bucket: null }) },
    ] });
    body = await reqSkip.run();
    assert.strictEqual(body.ready, true, 'a skip is not a failure');
    assert.strictEqual(body.status, 'degraded', 'a skipped required check is yellow');
    assert.deepStrictEqual(body.degraded, ['storage']);
    assert.deepStrictEqual(body.checks.storage.detail, { bucket: null });
    body = await createReadiness({ service: 'x', checks: [{ name: 'a', required: false, check: () => skip('off') }] }).run();
    assert.strictEqual(body.status, 'degraded', 'every check skipped: not green');
    assert.deepStrictEqual(skip(), { skipped: 'not checked' });

    // Synthetic checks (demo, QA, routing proofs): reported with their own status and time, listed in
    // `synthetic`, but never the evidence that turns a service green and never a reason for yellow or red.
    assert.throws(() => createReadiness({ service: 's', checks: [{ name: 'demo', synthetic: true, required: true, check: () => true }] }), /synthetic.*required/);
    const onlyDemo = createReadiness({ service: 'x', checks: [
        { name: 'demo_route', synthetic: true, check: () => true },
        { name: 'storage', required: false, check: () => skip('bucket not configured') },
    ] });
    assert.deepStrictEqual(onlyDemo.checks, [{ name: 'demo_route', required: false, synthetic: true }, { name: 'storage', required: false, synthetic: false }]);
    body = await onlyDemo.run();
    assert.strictEqual(body.ready, true);
    assert.strictEqual(body.status, 'degraded', 'a passing synthetic check is not evidence: still not green');
    assert.deepStrictEqual(Object.keys(body.synthetic), ['demo_route']);
    assert.deepStrictEqual(Object.keys(body.checks), ['storage'], 'a synthetic result is never in `checks`');
    assert.deepStrictEqual([body.synthetic.demo_route.status, body.synthetic.demo_route.synthetic, body.synthetic.demo_route.required], ['ok', true, false]);
    assert.ok(!Number.isNaN(Date.parse(body.synthetic.demo_route.checked_at)), 'a synthetic check keeps its own time');
    assert.ok(!('synthetic' in body.checks.storage), 'only synthetic checks carry the mark');

    let probeUp = false;
    const realAndDemo = createReadiness({ service: 'x', checks: [
        { name: 'db', check: () => true },
        { name: 'qa_probe', synthetic: true, check: () => (probeUp ? true : 'QA route answered 502') },
        { name: 'qa_off', synthetic: true, check: () => skip('demo data off') },
    ] });
    body = await realAndDemo.run();
    assert.strictEqual(body.status, 'ready', 'a failing synthetic check invents no outage');
    assert.deepStrictEqual([body.failed, body.degraded, body.skipped], [[], [], []]);
    assert.deepStrictEqual(Object.keys(body.synthetic), ['qa_probe', 'qa_off']);
    assert.deepStrictEqual(Object.keys(body.checks), ['db']);
    assert.deepStrictEqual([body.synthetic.qa_probe.status, body.synthetic.qa_probe.error], ['fail', 'QA route answered 502']);
    assert.strictEqual(body.synthetic.qa_off.status, 'skipped');
    const res3 = { setHeader() {}, end(b) { this.body = b; } };
    await realAndDemo.handler({}, res3);
    assert.strictEqual(res3.statusCode, 200);
    probeUp = true;
    body = await realAndDemo.run();
    assert.strictEqual(body.synthetic.qa_probe.status, 'ok', 'ordinary recovery shows on the check');
    assert.strictEqual(body.status, 'ready');
    assert.deepStrictEqual((await withSkips.run()).synthetic, {}, 'no synthetic checks: an empty map');

    // End to end: a reader of the body that knows nothing about `synthetic` (as `ovhost status` reads it: every
    // entry of `checks` by its status, required and checked_at; a required failure is not ready, an optional
    // failure or a required skip is degraded, a required check or the body older than 15 minutes is stale, and
    // only an `ok` check with a fresh time counts as the pass that makes it green) reaches the service's own
    // verdict, never one a synthetic check made.
    const STALE_MS = 900 * 1000;
    const reader = (b, nowMs) => {
        const fresh = (at) => nowMs - Date.parse(at) <= STALE_MS;
        let passed = false; const failed = []; const degraded = []; const stale = [];
        for (const [name, c] of Object.entries(b.checks)) {
            if (c.status === 'ok' && fresh(c.checked_at)) passed = true;
            if (c.required === false) { if (c.status !== 'ok' && c.status !== 'skipped') degraded.push(name); continue; }
            if (!fresh(c.checked_at)) stale.push(name);
            if (c.status === 'skipped') degraded.push(name);
            else if (c.status !== 'ok') failed.push(name);
        }
        if (!b.ready || b.failed.length || failed.length) return `not_ready(${failed})`;
        if (!fresh(b.checked_at) || stale.length) return `stale(${stale})`;
        if (b.degraded.length || degraded.length || b.status === 'degraded' || !passed) return `degraded(${degraded})`;
        return 'ready';
    };
    let clock = Date.parse('2026-12-22T10:00:00.000Z');
    const at = () => new Date(clock);
    const real = (name) => ({ name, check: () => true });
    // Real DB passes; the demo fails, throws or times out: the service is ready, to Shared and to the reader.
    for (const [kind, demo] of [
        ['fails', () => 'demo answered 502'],
        ['returns false', () => false],
        ['throws', () => { throw new Error('demo route down'); }],
        ['times out', () => new Promise(() => {})],
        ['is skipped', () => skip('demo data off')],
    ]) {
        const svc = createReadiness({ service: 'x', now: at, checks: [real('db'), { name: 'demo', synthetic: true, timeoutMs: 20, check: demo }] });
        body = JSON.parse(JSON.stringify(await svc.run()));
        assert.notStrictEqual(body.synthetic.demo.status, 'ok', `the demo ${kind}: its own result says so`);
        assert.strictEqual(body.status, 'ready', `the demo ${kind}: Shared says ready`);
        assert.strictEqual(reader(body, clock), 'ready', `the demo ${kind}: a reader of \`checks\` says ready, not degraded(demo)`);
    }
    // A fresh demo pass beside a real optional pass that is 16 minutes old (cached): the reader's only fresh pass
    // would be the demo, so the service is not green to it.
    clock = Date.parse('2026-12-22T10:00:00.000Z');
    const cachedSvc = createReadiness({ service: 'x', now: at, checks: [
        { name: 'search', required: false, cacheMs: 3600000, check: () => true },
        { name: 'demo', synthetic: true, check: () => true },
    ] });
    await cachedSvc.run();
    clock += 16 * 60 * 1000;
    body = JSON.parse(JSON.stringify(await cachedSvc.run()));
    assert.strictEqual(body.checks.search.checked_at, '2026-12-22T10:00:00.000Z', 'the real pass keeps its old time');
    assert.strictEqual(body.synthetic.demo.checked_at, '2026-12-22T10:16:00.000Z', 'the demo passed just now');
    assert.strictEqual(reader(body, clock), 'degraded()', 'a fresh synthetic pass does not make an old real pass green');
    // And in general: adding synthetic checks, whatever they answer, changes nothing a reader of the claim sees.
    const claim = (b) => JSON.stringify([b.ready, b.status, b.failed, b.degraded, b.skipped, Object.keys(b.checks)]);
    for (const demo of [() => true, () => 'down', () => skip('off')]) {
        const base = [real('db'), { name: 'media', required: false, check: () => 'Media answered 502' }];
        const without = await createReadiness({ service: 'x', now: at, checks: base }).run();
        const withDemo = await createReadiness({ service: 'x', now: at, checks: [...base, { name: 'demo', synthetic: true, check: demo }, { name: 'route_proof', synthetic: true, check: demo }] }).run();
        assert.strictEqual(claim(withDemo), claim(without));
        assert.strictEqual(reader(withDemo, clock), reader(without, clock));
    }

    // healthy/stale/failed real result with an optional demo beyond the deadline: Host's probe gives up after 5 s
    // (OpenVibe.Host lib/readiness.js), so a demo that takes longer must not hold the real answer. The response
    // carries the real verdict at once and reports the demo separately: pending, with its last finished result.
    const HOST_DEADLINE_MS = 5000;
    const withinDeadline = (p) => {
        let t;
        const late = new Promise((_, reject) => { t = setTimeout(() => reject(new Error('the readiness answer waited for the demo past the Host deadline')), HOST_DEADLINE_MS); });
        return Promise.race([p, late]).finally(() => clearTimeout(t));
    };
    const gates = [];
    const slowDemo = () => new Promise((resolve) => gates.push(resolve));   // answers only when the test lets it
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    for (const [kind, realCheck, expect] of [
        ['healthy', { name: 'db', check: () => true }, { status: 'ready', code: 200, reader: 'ready' }],
        ['failed', { name: 'db', check: () => 'SQLITE_BUSY' }, { status: 'not_ready', code: 503, reader: 'not_ready(db)' }],
        ['stale', { name: 'db', cacheMs: 3600000, check: () => true }, { status: 'ready', code: 200, reader: 'stale(db)' }],
    ]) {
        clock = Date.parse('2026-12-22T10:00:00.000Z');
        gates.length = 0;
        const svc = createReadiness({ service: 'x', now: at, checks: [realCheck, { name: 'demo', synthetic: true, timeoutMs: 60000, check: slowDemo }] });
        if (kind === 'stale') { await withinDeadline(svc.run()); gates.shift()(true); await settle(); clock += 16 * 60 * 1000; }
        const started = new Date(clock).toISOString();
        body = JSON.parse(JSON.stringify(await withinDeadline(svc.run())));
        assert.strictEqual(gates.length, 1, `${kind}: the demo is still running`);
        assert.strictEqual(body.status, expect.status, `${kind}: the real verdict, not held by the demo`);
        assert.strictEqual(reader(body, clock), expect.reader, `${kind}: a reader of \`checks\` sees the real verdict`);
        assert.deepStrictEqual(Object.keys(body.checks), ['db']);
        assert.strictEqual(body.synthetic.demo.pending, true, `${kind}: the demo is reported as pending`);
        assert.strictEqual(body.synthetic.demo.pending_since, started);
        if (kind === 'stale') {
            assert.strictEqual(body.checks.db.checked_at, '2026-12-22T10:00:00.000Z');
            assert.deepStrictEqual([body.synthetic.demo.status, body.synthetic.demo.checked_at], ['ok', '2026-12-22T10:00:00.000Z'], 'stale: the last finished demo, with its own time');
        } else {
            assert.deepStrictEqual([body.synthetic.demo.status, body.synthetic.demo.synthetic, body.synthetic.demo.required], ['pending', true, false], `${kind}: no demo finished yet`);
        }
        const res = { setHeader() {}, end(b) { this.body = b; } };
        await withinDeadline(svc.handler({}, res));
        assert.strictEqual(res.statusCode, expect.code, `${kind}: Host sees the real status code in time`);
        assert.strictEqual(gates.length, 1, `${kind}: one demo run at a time, however often the service is asked`);
        assert.strictEqual(JSON.parse(res.body).synthetic.demo.pending, true);
        // The demo finishes (here: it failed); the next answer reports it as its last result beside the new run.
        gates.shift()('demo answered 502');
        await settle();
        clock += 60 * 1000;
        body = await withinDeadline(svc.run());
        assert.strictEqual(body.status, expect.status, `${kind}: a failed demo changes nothing`);
        assert.deepStrictEqual([body.synthetic.demo.status, body.synthetic.demo.error, body.synthetic.demo.pending], ['fail', 'demo answered 502', true]);
        assert.strictEqual(body.synthetic.demo.pending_since, new Date(clock).toISOString(), `${kind}: a new demo run started`);
        gates.shift()(true);
        await settle();
    }

    // A demo that throws something without a readable reason (no prototype, an Error whose message is a number) is
    // a failed demo, nothing more: its run is never awaited, so a rejection there would stop the whole process.
    {
        const unhandled = [];
        const onUnhandled = (err) => unhandled.push(err);
        process.on('unhandledRejection', onUnhandled);
        const svc = createReadiness({
            service: 'odd-throws',
            checks: [
                { name: 'db', required: true, check: () => true },
                { name: 'demo_bare', synthetic: true, check: () => { throw Object.create(null); } },
                { name: 'demo_code', synthetic: true, check: async () => { throw Object.assign(new Error('x'), { message: 404 }); } },
                { name: 'opt_bare', required: false, check: () => { throw Object.create(null); } },
            ],
        });
        for (let i = 0; i < 2; i++) {
            const res = { setHeader() {}, end(b) { this.body = b; } };
            await svc.handler({}, res);
            await new Promise((resolve) => setTimeout(resolve, 0));
            const body = JSON.parse(res.body);
            assert.strictEqual(res.statusCode, 200, 'odd throws: the real DB passed, the service answers 200');
            assert.deepStrictEqual([body.ready, body.status, body.failed, body.degraded], [true, 'degraded', [], ['opt_bare']]);
            assert.deepStrictEqual([body.checks.opt_bare.status, body.checks.opt_bare.error], ['fail', 'failed']);
            assert.deepStrictEqual([body.synthetic.demo_bare.status, body.synthetic.demo_bare.error, body.synthetic.demo_bare.pending], ['fail', 'failed', undefined]);
            assert.deepStrictEqual([body.synthetic.demo_code.status, body.synthetic.demo_code.error, body.synthetic.demo_code.pending], ['fail', '404', undefined]);
        }
        process.removeListener('unhandledRejection', onUnhandled);
        assert.deepStrictEqual(unhandled.map(String), [], 'a demo run never rejects unhandled');
        assert.strictEqual(safeReason(Object.create(null)), 'failed');
    }

    assert.strictEqual(safeReason(Object.assign(new Error('x'), { name: 'AbortError' })), 'timeout');
    assert.strictEqual(safeReason('bad token=abc123&x=1'), 'bad token=…&x=1');
    console.log('ready: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
