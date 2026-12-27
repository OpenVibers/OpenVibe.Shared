'use strict';
/**
 * openvibe-shared/analytics/pg while its database is down: a failed flush keeps its rows, and the next one waits (5 s, then 10, 20, 40,
 * at most 60 s), so the database is not asked and no 'Flush error' is logged on every request. When the database is back, the rows go
 * in and a full buffer flushes at once again.
 */
const assert = require('assert');
const { AnalyticsTrackerPg } = require('../analytics/pg');

const T0 = Date.parse('2026-12-27T12:00:00Z');
const req = (i) => ({ path: `/p/${i}`, method: 'GET', ip: `203.0.113.${i % 250}`, headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36' }, user: null });
const res = { statusCode: 200 };
const settle = () => new Promise((r) => setImmediate(r));

(async () => {
    let down = true; let asked = 0; let written = 0;
    const db = {
        async query(sql) { asked += 1; if (down) throw new Error('connect ECONNREFUSED'); if (/INSERT INTO analytics_events/.test(sql)) written += 1; },
        async value() { if (down) throw new Error('connect ECONNREFUSED'); return 'salt'; },
        async tx(fn) { if (down) { asked += 1; throw new Error('connect ECONNREFUSED'); } return fn(); },
        async many() { return []; },
    };
    const errors = [];
    const realError = console.error;
    console.error = (...a) => { errors.push(a.join(' ')); };
    // The tracker's own 5 s timer, caught so the test can tick it.
    const ticks = [];
    const realSetInterval = global.setInterval;
    global.setInterval = (fn, ms) => { if (ms === 5000) ticks.push(fn); return { unref() {} }; };
    const realSetTimeout = global.setTimeout;
    global.setTimeout = (fn, ms) => (ms >= 1000 ? { unref() {} } : realSetTimeout(fn, ms));
    let now = T0;
    let t;
    try {
        t = new AnalyticsTrackerPg(db, 'example', { now: () => now, retention: false });
    } finally {
        global.setInterval = realSetInterval;
        global.setTimeout = realSetTimeout;
    }
    const tick = async () => { ticks[0](); await settle(); await settle(); };
    try {
        assert.strictEqual(ticks.length, 1, 'one 5 s timer');
        let n = 0;
        const visit = async () => { t.record(req(n), res, `/p/${n}`, 5); n += 1; await settle(); await settle(); };

        // The 100th request starts a flush; the database is down, so it fails once and keeps its rows.
        for (let i = 0; i < 100; i += 1) await visit();
        assert.strictEqual(errors.length, 1, 'one failed flush');
        const firstAsked = asked;
        assert.ok(firstAsked >= 1);

        // Fifty more requests in the next seconds: no flush starts, nothing is logged.
        for (let i = 0; i < 50; i += 1) { now += 60; await visit(); }
        assert.strictEqual(asked, firstAsked, 'the database is not asked again on every request');
        assert.strictEqual(errors.length, 1, 'no error line per request');
        await tick();
        assert.strictEqual(errors.length, 1, 'the timer waits too');

        // 5 s after the failure: one retry, and it fails. The next waits 10 s, by request or by timer.
        now = T0 + 5000 + 50 * 60;
        await visit();
        assert.strictEqual(errors.length, 2, 'the first retry after 5 s');
        const failedAt = now;
        now = failedAt + 9000; await visit(); await tick();
        assert.strictEqual(errors.length, 2, 'the second wait is longer');
        now = failedAt + 10000; await tick();
        assert.strictEqual(errors.length, 3, 'the timer retries after 10 s');
        // The wait doubles and stops at 60 s.
        let at = now;
        for (const [i, wait] of [20000, 40000, 60000, 60000].entries()) {
            now = at + wait - 1; await tick();
            assert.strictEqual(errors.length, 3 + i, `no retry before ${wait} ms`);
            now = at + wait; await tick();
            assert.strictEqual(errors.length, 4 + i, `a retry after ${wait} ms`);
            at = now;
        }
        assert.strictEqual(errors.length, 7);
        assert.ok(t._buffer.length >= 150, 'no row was lost while it waited');

        // The database is back: the next retry writes every row, and a full buffer flushes at once again.
        down = false;
        now = at + 60000; await tick();
        assert.strictEqual(errors.length, 7);
        assert.strictEqual(t._buffer.length, 0, 'the kept rows went in');
        assert.ok(written >= 1);
        const before = written;
        for (let i = 0; i < 100; i += 1) await visit();
        assert.ok(written > before, 'a full buffer flushes at once after the database is back');
        assert.strictEqual(t._buffer.length, 0);
    } finally {
        console.error = realError;
    }
    console.log('analytics-pg-outage: ok');
})().catch((e) => { console.error(e); process.exit(1); });
