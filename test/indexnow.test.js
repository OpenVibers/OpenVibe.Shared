'use strict';
// openvibe-shared/indexnow: one POST per publish, batched, host-filtered, never fatal.
const assert = require('assert');
const { createIndexNow, KEY_RE } = require('../indexnow');

// A fake fetch that records what was posted and answers with `status`.
function recorder(status = 200) {
    const calls = [];
    const fetchImpl = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return { status }; };
    return { calls, fetch: fetchImpl };
}

(async () => {
    // The key rule: 8-128 hex or alphanumeric, and nothing else.
    assert.ok(KEY_RE.test('a1b2c3d4') && KEY_RE.test('9f8e7d6c5b4a3928') && KEY_RE.test('k'.repeat(128)));
    assert.ok(!KEY_RE.test('short') && !KEY_RE.test('has-a-dash') && !KEY_RE.test('k'.repeat(129)));
    assert.throws(() => createIndexNow({ host: 'openvibe.wiki', key: 'short' }), /8–128/);
    assert.throws(() => createIndexNow({ host: 'openvibe.wiki', key: 'not hex!' }), /8–128/);

    // No key: nothing is ever sent, and the caller is told why.
    const off = recorder();
    const none = createIndexNow({ host: 'openvibe.wiki', key: '', fetch: off.fetch });
    assert.strictEqual(none.enabled, false);
    assert.deepStrictEqual(await none.ping(['https://openvibe.wiki/a']), { sent: 0, status: 0, skipped: 'no key' });
    assert.strictEqual(off.calls.length, 0, 'no request without a key');
    assert.strictEqual(none.pingSoon(['https://openvibe.wiki/a']), 0);

    // The batch: one POST, host/key/keyLocation, deduped, https-only, this host only.
    const r1 = recorder();
    const inw = createIndexNow({ host: 'https://openvibe.wiki/', key: 'a1b2c3d4', fetch: r1.fetch });
    const out = await inw.ping([
        'https://openvibe.wiki/wiki/Mars',
        'https://openvibe.wiki/wiki/Mars',          // duplicate
        'https://openvibe.wiki/a', 'https://openvibe.wiki/a/', // distinct URLs, both kept
        'http://openvibe.wiki/insecure',            // not https
        'https://other.example/x',                  // another host's key
        '/wiki/Mars',                               // relative, no host
        'not a url',
    ]);
    assert.strictEqual(r1.calls.length, 1, 'exactly one request');
    assert.strictEqual(r1.calls[0].url, 'https://api.indexnow.org/indexnow');
    assert.strictEqual(r1.calls[0].init.method, 'POST');
    assert.match(r1.calls[0].init.headers['Content-Type'], /application\/json/);
    assert.deepStrictEqual(r1.calls[0].body, {
        host: 'openvibe.wiki',
        key: 'a1b2c3d4',
        keyLocation: 'https://openvibe.wiki/a1b2c3d4.txt',
        urlList: ['https://openvibe.wiki/wiki/Mars', 'https://openvibe.wiki/a', 'https://openvibe.wiki/a/'],
    });
    assert.deepStrictEqual(out, { sent: 3, status: 200 });
    assert.deepStrictEqual(await inw.ping([]), { sent: 0, status: 0, skipped: 'nothing to send' });
    assert.deepStrictEqual(await inw.ping(['https://elsewhere.example/a']), { sent: 0, status: 0, skipped: 'nothing to send' });

    // keyLocation and endpoint are overridable (self-hosted engines, tests).
    const r2 = recorder(202);
    const custom = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', keyLocation: 'https://cdn.example/k.txt', endpoint: 'https://engine.example/api', fetch: r2.fetch });
    assert.deepStrictEqual(await custom.ping(['https://openvibe.wiki/a']), { sent: 1, status: 202 }, '202 is an accepted answer');
    assert.strictEqual(r2.calls[0].url, 'https://engine.example/api');
    assert.strictEqual(r2.calls[0].body.keyLocation, 'https://cdn.example/k.txt');

    // A failed POST is logged once and never thrown; a rejected status reports sent 0.
    const logs = [];
    const r3 = recorder(422);
    const bad = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: r3.fetch, log: (m) => logs.push(m) });
    assert.deepStrictEqual(await bad.ping(['https://openvibe.wiki/a']), { sent: 0, status: 422 });
    assert.deepStrictEqual(await bad.ping(['https://openvibe.wiki/b']), { sent: 0, status: 422 });
    assert.strictEqual(logs.length, 2, 'one line per failed attempt, nothing else');
    assert.match(logs[0], /status 422/);

    const boom = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: async () => { throw new Error('network down'); }, log: (m) => logs.push(m) });
    assert.deepStrictEqual(await boom.ping(['https://openvibe.wiki/a']), { sent: 0, status: 0 }, 'a dead network is not an exception');
    assert.match(logs[2], /network down/);

    // pingSoon debounces: everything published in the window is one batch, sent once.
    const r4 = recorder();
    const soon = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: r4.fetch });
    assert.strictEqual(soon.pingSoon(['https://openvibe.wiki/one']), 1);
    soon.pingSoon(['https://openvibe.wiki/two', 'https://openvibe.wiki/one']);
    assert.strictEqual(r4.calls.length, 0, 'nothing is sent synchronously');
    assert.deepStrictEqual(await soon.flush(), { sent: 2, status: 200 });
    assert.deepStrictEqual(r4.calls[0].body.urlList, ['https://openvibe.wiki/one', 'https://openvibe.wiki/two']);
    assert.strictEqual(r4.calls.length, 1, 'one batch');
    assert.deepStrictEqual(await soon.flush(), { sent: 0, status: 0, skipped: 'empty' }, 'the timer is cleared');
    soon.pingSoon(['https://openvibe.wiki/three']);
    await new Promise((res) => setTimeout(res, 40)); // the debounce timer is unref'd, so it cannot keep us alive

    // The key file: GET /<key>.txt serves the key, anything else falls through.
    const headers = {};
    let body = null;
    const res = { setHeader: (k, v) => { headers[k] = v; }, end: (b) => { body = b; }, statusCode: 200 };
    inw.keyFile({ url: '/a1b2c3d4.txt' }, res);
    assert.strictEqual(body, 'a1b2c3d4');
    assert.match(headers['Content-Type'], /text\/plain/);
    assert.strictEqual(headers['Cache-Control'], 'public, max-age=3600');
    let fell = false;
    inw.keyFile({ url: '/wiki/Mars' }, { setHeader() {}, end() {} }, () => { fell = true; });
    assert.ok(fell, 'a different path is not the key file');

    // A big list goes out 100 URLs a request (api.indexnow.org refused a 939-URL list), the results summed; the first
    // refusal is the status.
    const big = recorder(200);
    const many = Array.from({ length: 250 }, (_, i) => `https://openvibe.wiki/p/${i}`);
    const bigOut = await createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: big.fetch, chunkGapMs: 0 }).ping(many);
    assert.deepStrictEqual(big.calls.map((c) => c.body.urlList.length), [100, 100, 50]);
    assert.deepStrictEqual(bigOut, { sent: 250, status: 200 });
    let n = 0;
    const mixed = { fetch: async () => ({ status: ++n === 2 ? 403 : 200 }) };
    const mixedOut = await createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: mixed.fetch, chunkGapMs: 0, log: () => {} }).ping(many);
    assert.deepStrictEqual(mixedOut, { sent: 150, status: 403 });
    // ── M16 (12-17): retry with backoff, the 10-minute cooldown, test/drill silence, ping/keyRoute ──
    const { ping, keyRoute, pgCooldown, indexnowSchema, COOLDOWN_MS } = require('../indexnow');
    assert.strictEqual(COOLDOWN_MS, 600000);
    const noSleep = async () => {};

    // 429 then accepted: one retry after the first backoff, then sent.
    {
        const delays = []; let n = 0;
        const c = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', sleep: async (ms) => delays.push(ms),
            fetch: async () => ({ status: ++n === 1 ? 429 : 200 }) });
        assert.deepStrictEqual(await c.ping(['https://openvibe.wiki/r']), { sent: 1, status: 200 });
        assert.strictEqual(n, 2); assert.deepStrictEqual(delays, [1000]);
    }
    // 5xx twice then accepted; Retry-After wins over the backoff table.
    {
        let n = 0; const delays = [];
        const c = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', sleep: async (ms) => delays.push(ms),
            fetch: async () => (++n < 3 ? { status: 503, headers: { get: () => '7' } } : { status: 202 }) });
        assert.deepStrictEqual(await c.ping(['https://openvibe.wiki/r2']), { sent: 1, status: 202 });
        assert.deepStrictEqual(delays, [7000, 7000]);
    }
    // A network error retries too; exhaustion reports the last status/0 and warns once.
    {
        let n = 0; const logs2 = [];
        const c = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', sleep: noSleep, log: (m) => logs2.push(m),
            fetch: async () => { if (++n < 3) throw new Error('down'); return { status: 200 }; } });
        assert.deepStrictEqual(await c.ping(['https://openvibe.wiki/r3']), { sent: 1, status: 200 });
        assert.strictEqual(logs2.length, 0, 'no warning when a retry lands');
        let m = 0;
        const dead = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', sleep: noSleep, log: (x) => logs2.push(x),
            fetch: async () => { m++; return { status: 500 }; } });
        assert.deepStrictEqual(await dead.ping(['https://openvibe.wiki/r4']), { sent: 0, status: 500 });
        assert.strictEqual(m, 3, 'initial try plus the two retries');
        assert.strictEqual(logs2.length, 1, 'one warning at exhaustion');
    }
    // Cooldown (memory): the same URL is not pinged twice inside the window, then is again.
    {
        let tnow = 1_000_000; const rec = recorder();
        const c = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: rec.fetch, now: () => tnow, sleep: noSleep });
        assert.deepStrictEqual(await c.ping(['https://openvibe.wiki/c']), { sent: 1, status: 200 });
        assert.deepStrictEqual(await c.ping(['https://openvibe.wiki/c']), { sent: 0, status: 0, skipped: 'cooldown' });
        assert.strictEqual(rec.calls.length, 1);
        assert.strictEqual((await c.ping(['https://openvibe.wiki/c2'])).sent, 1, 'a different URL still pings');
        tnow += COOLDOWN_MS;
        assert.strictEqual((await c.ping(['https://openvibe.wiki/c'])).sent, 1, 'after the window it pings again');
    }
    // Cooldown (PostgreSQL option): a second client over the same store is held back; a failed ping marks nothing.
    {
        assert.match(indexnowSchema(), /CREATE TABLE IF NOT EXISTS indexnow_pings/);
        const table = new Map();
        const fakeDb = { prepare: () => ({
            all: async (cutoff) => [...table].filter(([, at]) => at > cutoff).map(([url]) => ({ url })),
            run: async (url, at) => { table.set(url, at); },
        }) };
        const store = pgCooldown(fakeDb);
        let tnow = 5_000_000;
        const rec = recorder();
        const a = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: rec.fetch, now: () => tnow, sleep: noSleep, cooldownStore: store });
        assert.strictEqual((await a.ping(['https://openvibe.wiki/pg'])).sent, 1);
        const b = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: rec.fetch, now: () => tnow, sleep: noSleep, cooldownStore: store });
        assert.deepStrictEqual(await b.ping(['https://openvibe.wiki/pg']), { sent: 0, status: 0, skipped: 'cooldown' }, 'another process is held back by the store');
        assert.strictEqual(rec.calls.length, 1);
        const failRec = recorder(422);
        const f = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: failRec.fetch, now: () => tnow, sleep: noSleep, cooldownStore: store, log: () => {} });
        assert.strictEqual((await f.ping(['https://openvibe.wiki/pg2'])).sent, 0);
        assert.ok(!table.has('https://openvibe.wiki/pg2'), 'a refused ping marks nothing');
    }
    // Silence: NODE_ENV=test without an injected fetch, and any drill flag; force overrides the test half.
    {
        const prevEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'test';
        const silentClient = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4' });
        assert.strictEqual(silentClient.enabled, false, 'no real fetch in tests');
        assert.deepStrictEqual(await silentClient.ping(['https://openvibe.wiki/x']), { sent: 0, status: 0, skipped: 'test-or-drill' });
        assert.strictEqual(silentClient.pingSoon(['https://openvibe.wiki/x']), 0);
        if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
        const rec = recorder();
        const forced = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: rec.fetch, force: true });
        assert.strictEqual(forced.enabled, true);
        process.env.LIVE_DRILL = '1';
        try {
            const drilled = createIndexNow({ host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: rec.fetch });
            assert.strictEqual(drilled.enabled, false, 'a drill sends nothing even with a fetch');
            assert.strictEqual((await drilled.ping(['https://openvibe.wiki/x'])).skipped, 'test-or-drill');
        } finally { delete process.env.LIVE_DRILL; }
    }
    // ping() one-shot and keyRoute().
    {
        const rec = recorder();
        assert.deepStrictEqual(await ping(['https://openvibe.wiki/one-shot'], { host: 'openvibe.wiki', key: 'a1b2c3d4', fetch: rec.fetch, sleep: noSleep }), { sent: 1, status: 200 });
        assert.strictEqual(rec.calls.length, 1);
        const routes = [];
        const client = keyRoute({ get: (path, handler) => routes.push([path, handler]) }, 'a1b2c3d4', { host: 'openvibe.wiki', fetch: rec.fetch });
        assert.strictEqual(client.enabled, true);
        assert.deepStrictEqual(routes.map(([p]) => p), ['/a1b2c3d4.txt']);
        let served = null;
        routes[0][1]({ url: '/a1b2c3d4.txt' }, { setHeader() {}, statusCode: 200, end: (b) => { served = b; } });
        assert.strictEqual(served, 'a1b2c3d4');
        assert.throws(() => keyRoute({ get() {} }, 'short'), /8–128/);
    }

    console.log('indexnow: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
