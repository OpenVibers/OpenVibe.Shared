'use strict';
/**
 * openvibe-shared/analytics/pg on PGlite: request rows reach the database only at flush; the day's salt is shared
 * across trackers (two processes count one visitor once); rollups and dashboards keep their response shapes;
 * opted-out requests record nothing; retention prunes old rows. No IP ever reaches the database.
 */
const assert = require('assert');
let createDb;
try { ({ createDb } = require('openvibe-sdk/db')); } catch { console.log('analytics-pg: skipped (openvibe-sdk not installed)'); process.exit(0); }
const { AnalyticsTrackerPg, analyticsSchema, pruneRawEventsPg } = require('../analytics/pg');

const T0 = Date.parse('2026-09-28T12:10:00Z');
const req = (path, ip, extra = {}) => ({ path, method: 'GET', ip, headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36', ...(extra.headers || {}) }, user: extra.user || null });
const res = (status = 200) => ({ statusCode: status });

(async () => {
    const db = createDb({ pglite: true, service: 'analytics-test', log: { log() {}, warn() {}, error() {}, info() {} } });
    await db.query(analyticsSchema());
    let now = T0;
    const a = new AnalyticsTrackerPg(db, 'network', { timers: false, now: () => now });
    const b = new AnalyticsTrackerPg(db, 'network', { timers: false, now: () => now });

    assert.strictEqual(a.record(req('/about', '203.0.113.7'), res(), '/about', 12), true);
    assert.strictEqual(Number(await db.value('SELECT COUNT(*) FROM analytics_events')), 0, 'nothing written before the flush');
    b.record(req('/about', '203.0.113.7'), res(), '/about', 20);                      // the same visitor, another process
    a.record(req('/api/v1/x', '198.51.100.2', { user: { id: 1 } }), res(500), '/api/v1/x', 40);
    // A crawler's page view (4.397.0): a bot hit, never a page view.
    a.record(req('/about', '198.51.100.30', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)' } }), res(), '/about', 9);
    // A page that was not there: an error, never a page view (a scanner's 237,000 of them were, on 2026-11-18).
    a.record(req('/no-such-page', '203.0.113.7'), res(404), '/no-such-page', 3);
    assert.strictEqual(a.record(req('/about', '192.0.2.9', { headers: { dnt: '1' } }), res(), '/about', 5), false, 'DNT records nothing');
    await a.flush(); await b.flush();
    assert.strictEqual(Number(await db.value('SELECT COUNT(*) FROM analytics_events')), 5);
    assert.strictEqual(await db.value("SELECT bot_type FROM analytics_events WHERE is_bot = 1"), 'ai_crawler', 'recorded by its kind');
    assert.strictEqual(Number(await db.value("SELECT COUNT(*) FROM analytics_events WHERE ip IS NOT NULL OR user_id IS NOT NULL OR city IS NOT NULL")), 0, 'no personal columns');
    assert.strictEqual(Number(await db.value('SELECT COUNT(*) FROM analytics_visitor_days')), 2, 'one visitor across both processes, plus the signed-in one');
    assert.strictEqual(Number(await db.value('SELECT COUNT(*) FROM analytics_day_salts')), 1, 'one shared salt for the day');

    await a.aggregate();
    const h = await db.maybe("SELECT pageviews, api_calls, unique_visitors, unique_users, error_count FROM analytics_hourly WHERE service = 'network'");
    assert.deepStrictEqual([h.pageviews, h.api_calls, h.unique_visitors, h.unique_users, h.error_count].map(Number), [2, 1, 2, 1, 2]);
    const d = await db.maybe("SELECT pageviews, bot_hits FROM analytics_daily WHERE service = 'network'");
    assert.deepStrictEqual([d.pageviews, d.bot_hits].map(Number), [2, 1], 'the crawler is a bot hit, not a page view, by the day too');

    const stats = await a.getStats({ hours: 6 });
    assert.strictEqual(Number(stats.summary.total_pageviews), 2);
    assert.ok(stats.timeBuckets.length >= 1 && /^2026-09-28 12:\d+$/.test(stats.timeBuckets[0].bucket), JSON.stringify(stats.timeBuckets[0]));
    assert.strictEqual(stats.responsePercentiles.max, 40);
    assert.ok(Array.isArray(stats.peakHours) && stats.peakHours[0].hour_of_day === 12);
    // The reads that share a scan (4.10.0) give each list its own numbers: a session that signs in counts once in the
    // session total and once on each side of the signed-in split; no session id counts no visitor; bots stay out.
    const ev = (path, type, session, auth, status, ms, extra = {}) => db.query(`INSERT INTO analytics_events (service, event_type, path, method,
            status_code, response_time_ms, session_id, authenticated, is_bot, bot_type, device_type, created_at) VALUES ('probe', $1, $2, 'GET', $3, $4, $5, $6, $7, $8, $9, '2026-09-28 11:30:00')`,
    [type, path, status, ms, session, auth, extra.bot ? 1 : 0, extra.botType || null, extra.device || 'desktop']);
    await ev('/a', 'pageview', 's1', 0, 200, 10);
    await ev('/a', 'pageview', 's1', 1, 200, 20);
    await ev('/a', 'pageview', 's2', 0, 404, 30);
    await ev('/api/x', 'api_call', 's2', 0, 500, 40, { device: 'mobile' });
    await ev('/api/x', 'api_call', 's3', 1, 200, 50);
    await ev('/api/x', 'api_call', null, 0, 200, null);
    await ev('/a', 'pageview', 'b1', 0, 200, 5, { bot: true, botType: 'googlebot' });
    await ev('/robots.txt', 'pageview', 'b2', 0, 301, 5, { bot: true });
    const p = await a.getStats({ days: 7, service: 'probe' });
    const byKey = (rows, k) => Object.fromEntries(rows.map((r) => [r[k], r]));
    assert.deepStrictEqual(p.topPages.map((r) => [r.path, r.hits, r.visitors]).sort(), [['/a', 2, 1], ['/api/x', 2, 1]]);
    assert.deepStrictEqual(Object.fromEntries(p.statusCodes.map((r) => [r.group_code, r.cnt])), { '2xx': 5, '3xx': 1, '4xx': 1, '5xx': 1 });
    assert.deepStrictEqual(p.botBreakdown.map((r) => [r.bot_type, r.hits]).sort(), [[null, 1], ['googlebot', 1]]);
    assert.deepStrictEqual(p.deviceBreakdown, [{ device_type: 'desktop', cnt: 5 }, { device_type: 'mobile', cnt: 1 }]);
    assert.deepStrictEqual(p.authBreakdown, { authenticated: 2, anonymous: 4, unique_authenticated_users: 2, total_sessions: 3 });
    assert.strictEqual(p.sessionCount, 3);
    assert.deepStrictEqual(p.bandwidth, { total_requests: 6, page_requests: 3, api_requests: 3, estimated_bytes: 156000 });
    assert.deepStrictEqual(p.topApiEndpoints, [{ path: '/api/x', method: 'GET', hits: 3, avg_ms: 45, errors: 1 }]);
    assert.deepStrictEqual(p.slowestEndpoints, [{ path: '/a', method: 'GET', hits: 3, avg_ms: 20, max_ms: 30 }], 'two timed calls are too few to rank');
    assert.deepStrictEqual(p.peakHours, [{ hour_of_day: 11, hits: 6, visitors: 3, avg_ms: 30 }]);
    assert.deepStrictEqual(byKey(p.authTrend, 'bucket')['2026-09-28'], { bucket: '2026-09-28', auth_visitors: 2, anon_visitors: 2, auth_hits: 2, anon_hits: 4 });
    await db.query("DELETE FROM analytics_events WHERE service = 'probe'");
    const overview = await a.getOverview(7);
    assert.ok(Array.isArray(overview.services));
    const bots = await a.getBotAnalysis(7);
    assert.ok(Array.isArray(bots.botTypes));

    // Next day: yesterday's hashes and salt go at aggregation; retention prunes raw rows past the window.
    now = T0 + 86400000;
    await a.aggregate();
    assert.strictEqual(Number(await db.value('SELECT COUNT(*) FROM analytics_visitor_days')), 0);
    // botDays: a bot row goes after botDays, a person's after days.
    const ins = (isBot, at) => db.query(`INSERT INTO analytics_events (service, event_type, path, is_bot, created_at) VALUES ('botdays', 'pageview', '/', $1, $2)`, [isBot, at]);
    await ins(1, '2026-09-29 12:00:00'); await ins(0, '2026-09-29 12:00:00'); await ins(1, '2026-10-06 12:00:00');
    const bp = await pruneRawEventsPg(db, { days: 30, botDays: 7, now: () => Date.parse('2026-10-07T00:00:00Z') });
    assert.strictEqual(bp.removed, 2, 'only the bot rows older than 7 days (this one and the GPTBot page view of the first day)');
    assert.strictEqual(Number(await db.value("SELECT COUNT(*) FROM analytics_events WHERE service = 'botdays'")), 2);
    await db.query("DELETE FROM analytics_events WHERE service = 'botdays'");
    // An hour in which every page failed is written: no page views, and its errors.
    const down = new AnalyticsTrackerPg(db, 'down', { timers: false, now: () => now });
    now = T0 + 3600000;
    down.record(req('/', '203.0.113.9'), res(500), '/', 4);
    down.record(req('/about', '203.0.113.9'), res(503), '/about', 4);
    await down.flush(); await down.aggregate();
    for (const table of ['analytics_hourly', 'analytics_daily']) {
        const x = await db.maybe(`SELECT pageviews, unique_visitors, error_count, top_paths FROM ${table} WHERE service = 'down'`);
        assert.deepStrictEqual(x && [x.pageviews, x.unique_visitors, x.error_count].map(Number), [0, 1, 2], table);
        assert.deepStrictEqual(JSON.parse(x.top_paths), [], `${table}: no page was shown`);
    }
    await down.destroy();
    await db.query("DELETE FROM analytics_events WHERE service = 'down'");
    now = T0 + 31 * 86400000;
    const r = await pruneRawEventsPg(db, { days: 30, now: () => now });
    assert.strictEqual(r.removed, 4);
    // Top pages describe what was shown, not the paths that answered with errors. The errors
    // still belong to the error counts/diagnostics and the failed request's visitor still counts.
    const shown = new AnalyticsTrackerPg(db, 'shown', { timers: false, now: () => now });
    for (let i = 0; i < 10; i++) shown.record(req('/missing', '203.0.113.10'), res(404), '/missing', 4);
    for (let i = 0; i < 2; i++) shown.record(req('/shown', '203.0.113.11'), res(200), '/shown', 4);
    await shown.flush(); await shown.aggregate();
    const paths = (rows) => rows.map((x) => [x.path, Number(x.cnt)]).sort();
    const top = (rows) => rows.map((x) => [x.path, Number(x.hits), Number(x.visitors)]).sort();
    for (const table of ['analytics_hourly', 'analytics_daily']) {
        const x = await db.maybe(`SELECT pageviews, unique_visitors, error_count, top_paths FROM ${table} WHERE service = 'shown'`);
        assert.deepStrictEqual([x.pageviews, x.unique_visitors, x.error_count].map(Number), [2, 2, 10], table);
        assert.deepStrictEqual(paths(JSON.parse(x.top_paths)), [['/shown', 2]], table);
    }
    const live = await shown.getStats({ hours: 6 });
    assert.deepStrictEqual(top(live.topPages), [['/shown', 2, 1]]);
    assert.deepStrictEqual([live.summary.total_pageviews, live.summary.total_unique_visitors, live.summary.total_errors].map(Number), [2, 2, 10]);
    assert.strictEqual(live.statusCodes.find((x) => x.group_code === '4xx').cnt, 10);
    assert.strictEqual(live.errorTrend.reduce((n, x) => n + Number(x.errors), 0), 10);
    assert.deepStrictEqual(paths(await db.many("SELECT path, COUNT(*) AS cnt FROM analytics_events WHERE service = 'shown' AND status_code >= 400 GROUP BY path")), [['/missing', 10]]);

    // Preserve the successful API routes, the same 3xx/null compatibility as pageviews,
    // and the existing per-API error list. A bot, custom event, and failed-only route cannot rank.
    for (const [path, status] of [['/api/v1/shown', 204], ['/api/v1/shown', 500], ['/api/v1/missing', 404], ['/shown', 500], ['/redirected', 302]]) {
        shown.record(req(path, '203.0.113.11'), res(status), path, 4);
    }
    shown.record(req('/bot-only', '198.51.100.30', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.2)' } }), res(200), '/bot-only', 4);
    await shown.flush();
    for (const [type, path, status] of [['pageview', '/legacy', null], ['api_call', '/api/v1/legacy', null], ['custom_event', '/custom', 200]]) {
        await db.query("INSERT INTO analytics_events (service, event_type, path, status_code, is_bot, session_id, created_at) VALUES ('shown', $1, $2, $3, 0, NULL, $4)", [type, path, status, new Date(now).toISOString().slice(0, 19).replace('T', ' ')]);
    }
    await shown.aggregate();
    const expected = [['/api/v1/legacy', 1], ['/api/v1/shown', 1], ['/legacy', 1], ['/redirected', 1], ['/shown', 2]];
    for (const table of ['analytics_hourly', 'analytics_daily']) {
        const x = await db.maybe(`SELECT top_paths FROM ${table} WHERE service = 'shown'`);
        assert.deepStrictEqual(paths(JSON.parse(x.top_paths)), expected, table);
    }
    for (const window of [{ hours: 6 }, { days: 7 }]) {
        const view = await shown.getStats(window);
        assert.deepStrictEqual(top(view.topPages).map(([path, hits]) => [path, hits]), expected);
        assert.deepStrictEqual(view.topApiEndpoints.filter((x) => x.errors > 0).map((x) => [x.path, x.hits, x.errors]).sort(), [
            ['/api/v1/missing', 1, 1], ['/api/v1/shown', 2, 1],
        ]);
    }
    await shown.destroy();

    // The recount of older days stops where bot rows are pruned (Network keeps them 7 days): a day 10 days old keeps the
    // bot hits and API calls it was counted with, and a day 4 days old is still counted again.
    const raw = (svc, type, isBot, at) => db.query(`INSERT INTO analytics_events (service, event_type, path, status_code, is_bot, created_at)
        VALUES ($1, $2, '/', 200, $3, $4)`, [svc, type, isBot, at]);
    const daily = async (svc, date) => (await db.many('SELECT pageviews, api_calls, bot_hits FROM analytics_daily WHERE service = $1 AND date = $2', [svc, date]))
        .map((x) => [x.pageviews, x.api_calls, x.bot_hits].map(Number))[0];
    now = Date.parse('2026-09-20T12:00:00Z');
    const kept = new AnalyticsTrackerPg(db, 'recount', { timers: false, now: () => now, retention: { days: 30, botDays: 7 } });
    for (const day of ['2026-09-10', '2026-09-16']) {
        await raw('recount', 'pageview', 0, `${day} 09:00:00`); await raw('recount', 'pageview', 1, `${day} 09:00:00`);
        await raw('recount', 'api_call', 1, `${day} 09:00:00`);
        await kept._aggregateDay(day);
    }
    assert.deepStrictEqual(await daily('recount', '2026-09-10'), [1, 1, 2]);
    await pruneRawEventsPg(db, { days: 30, botDays: 7, service: 'recount', now: () => now });
    await raw('recount', 'pageview', 0, '2026-09-16 10:00:00');
    for (let i = 0; i < 31; i++) await kept.aggregate();
    assert.deepStrictEqual(await daily('recount', '2026-09-10'), [1, 1, 2], 'a day past bot retention keeps its bot hits and API calls');
    assert.deepStrictEqual(await daily('recount', '2026-09-16'), [2, 1, 2], 'a day within it is counted again');
    await kept.destroy();
    // With one retention for all rows, days up to 29 back are still counted again.
    const whole = new AnalyticsTrackerPg(db, 'recount30', { timers: false, now: () => now });
    await raw('recount30', 'pageview', 0, '2026-08-23 09:00:00'); await whole._aggregateDay('2026-08-23');
    await raw('recount30', 'pageview', 0, '2026-08-23 10:00:00');
    for (let i = 0; i < 31; i++) await whole.aggregate();
    assert.deepStrictEqual(await daily('recount30', '2026-08-23'), [2, 0, 0], 'a day 28 days old is counted again');
    await whole.destroy();

    // shortest-retention-keeps-yesterday: with botDays 1, at noon the bot rows of yesterday morning are already pruned,
    // yet every pass counts yesterday again (and its visitors' hours). The counts saved before the prune stay; rows
    // that came in after them still add.
    const four = async (table, col, svc, at) => (await db.many(`SELECT pageviews, api_calls, bot_hits, error_count FROM ${table} WHERE service = $1 AND ${col} = $2`, [svc, at]))
        .map((x) => [x.pageviews, x.api_calls, x.bot_hits, x.error_count].map(Number))[0];
    const at = (svc, type, isBot, status, when) => db.query(`INSERT INTO analytics_events (service, event_type, path, status_code, is_bot, created_at)
        VALUES ($1, $2, '/', $3, $4, $5)`, [svc, type, status, isBot, when]);
    for (const botDays of [1, null]) {
        const svc = botDays ? 'short' : 'short-all';
        const retention = botDays ? { days: 30, botDays } : { days: 1 };
        now = Date.parse('2026-09-20T12:00:00Z');
        const short = new AnalyticsTrackerPg(db, svc, { timers: false, now: () => now, retention });
        await at(svc, 'pageview', 0, 200, '2026-09-19 09:10:00');
        await at(svc, 'pageview', 1, 200, '2026-09-19 09:20:00');
        await at(svc, 'api_call', 1, 500, '2026-09-19 09:30:00');
        await short._aggregateHour('2026-09-19 09:00:00'); await short._aggregateDay('2026-09-19');
        assert.deepStrictEqual(await four('analytics_daily', 'date', svc, '2026-09-19'), [1, 1, 2, 1]);
        await db.query("INSERT INTO analytics_visitor_days (service, day, hour, vhash) VALUES ($1, '2026-09-19', '2026-09-19 09:00:00', 'v')", [svc]);
        await pruneRawEventsPg(db, { ...retention, service: svc, now: () => now });
        if (botDays) {                                                            // people's rows are kept 30 days: late ones still add
            await at(svc, 'pageview', 0, 200, '2026-09-19 22:00:00');
            await at(svc, 'pageview', 0, 200, '2026-09-19 09:40:00');
        }
        await short.aggregate();
        assert.deepStrictEqual(await four('analytics_daily', 'date', svc, '2026-09-19'), botDays ? [3, 1, 2, 1] : [1, 1, 2, 1],
            `${svc}: yesterday keeps the bot hits, API calls and errors saved before the prune`);
        assert.deepStrictEqual(await four('analytics_hourly', 'hour', svc, '2026-09-19 09:00:00'), botDays ? [2, 1, 2, 1] : [1, 1, 2, 1],
            `${svc}: so does yesterday's hour`);
        await short.destroy();
    }

    // shortest-retention-late-distinct-count: a row that comes in after the prune took the ones yesterday's counts were
    // saved from adds to them, once, of either kind: people and bots kept one day (C1), or only the bots one day (C2).
    const timed = (svc, type, isBot, status, when, ms) => db.query(`INSERT INTO analytics_events (service, event_type, path, status_code, is_bot,
        response_time_ms, created_at) VALUES ($1, $2, '/', $3, $4, $5, $6)`, [svc, type, status, isBot, ms, when]);
    const avg = async (svc) => Number(await db.value("SELECT avg_response_ms FROM analytics_daily WHERE service = $1 AND date = '2026-09-19'", [svc]));
    for (const [svc, retention, late, expected] of [
        ['late-c1', { days: 1 }, ['pageview', 0, 200], [2, 1, 2, 1]],
        ['late-c2', { days: 30, botDays: 1 }, ['api_call', 1, 500], [1, 2, 3, 2]],
    ]) {
        now = Date.parse('2026-09-20T12:00:00Z');
        const t = new AnalyticsTrackerPg(db, svc, { timers: false, now: () => now, retention });
        await timed(svc, 'pageview', 0, 200, '2026-09-19 09:10:00', 10);
        await timed(svc, 'pageview', 1, 200, '2026-09-19 09:20:00', 20);
        await timed(svc, 'api_call', 1, 500, '2026-09-19 09:30:00', 30);
        await t._aggregateHour('2026-09-19 09:00:00'); await t._aggregateDay('2026-09-19');
        assert.deepStrictEqual(await four('analytics_daily', 'date', svc, '2026-09-19'), [1, 1, 2, 1], `${svc}: saved before the prune`);
        const gone = await pruneRawEventsPg(db, { ...retention, service: svc, now: () => now });
        assert.strictEqual(gone.removed, retention.botDays ? 2 : 3, `${svc}: the prune took the oldest rows`);
        await timed(svc, ...late, '2026-09-19 22:00:00', 60);             // after the cutoff (09-19 12:00): it stays
        for (let pass = 0; pass < 2; pass++) {
            await t.aggregate();
            assert.deepStrictEqual(await four('analytics_daily', 'date', svc, '2026-09-19'), expected, `${svc}: the late row adds once (pass ${pass + 1})`);
        }
        assert.strictEqual(await avg(svc), 30, `${svc}: the average is over the pruned rows and the late one`);
        await t._aggregateHour('2026-09-19 09:00:00');
        assert.deepStrictEqual(await four('analytics_hourly', 'hour', svc, '2026-09-19 09:00:00'), [1, 1, 2, 1], `${svc}: the pruned hour keeps its counts`);
        await t._aggregateHour('2026-09-19 22:00:00');
        assert.deepStrictEqual(await four('analytics_hourly', 'hour', svc, '2026-09-19 22:00:00'), expected.map((n, i) => n - [1, 1, 2, 1][i]),
            `${svc}: the late row's hour counts it`);
        // The late row expires too: the next prune counts it as it goes, and yesterday reads the same.
        now = Date.parse('2026-09-20T23:30:00Z');
        assert.strictEqual((await pruneRawEventsPg(db, { ...retention, service: svc, now: () => now })).removed, 1, `${svc}: the late row expires`);
        await t.aggregate(); await t.aggregate();
        assert.deepStrictEqual(await four('analytics_daily', 'date', svc, '2026-09-19'), expected, `${svc}: no row counted twice after both expire`);
        assert.strictEqual(await avg(svc), 30);
        await t.destroy();
    }
    // recount-transition-does-not-double-count: a prune that lands while a recount reads (after the raw rows are
    // counted, before what the prune took is) moves rows from one count to the other. The recount reads both in one
    // snapshot, so it sees the rows once, on either side; the saved counts and the next pass stay exact.
    for (const span of ['hour', 'day']) {
        const svc = `transition-${span}`;
        const retention = { days: 1 };
        now = Date.parse('2026-09-20T12:00:00Z');
        const t = new AnalyticsTrackerPg(db, svc, { timers: false, now: () => now, retention });
        await timed(svc, 'pageview', 0, 200, '2026-09-19 09:10:00', 10);
        await timed(svc, 'pageview', 1, 200, '2026-09-19 09:20:00', 20);
        await timed(svc, 'api_call', 1, 500, '2026-09-19 09:30:00', 30);
        const recount = () => (span === 'hour' ? t._aggregateHour('2026-09-19 09:00:00') : t._aggregateDay('2026-09-19'));
        const saved = () => (span === 'hour' ? four('analytics_hourly', 'hour', svc, '2026-09-19 09:00:00') : four('analytics_daily', 'date', svc, '2026-09-19'));
        await recount();
        assert.deepStrictEqual(await saved(), [1, 1, 2, 1], `${svc}: saved before the prune`);
        let pruned = null;
        t.db = new Proxy(db, { get(target, key) {
            if (key === 'maybe') {
                return async (sql, params) => {
                    const row = await target.maybe(sql, params);
                    if (!pruned && /FROM analytics_events WHERE service = \$1 AND created_at >= \$2/.test(sql) && /response_ms_sum/.test(sql)) {
                        pruned = await pruneRawEventsPg(target, { ...retention, service: svc, now: () => now });
                    }
                    return row;
                };
            }
            const v = target[key];
            return typeof v === 'function' ? v.bind(target) : v;
        } });
        await recount();
        assert.strictEqual(pruned && pruned.removed, 3, `${svc}: the prune ran between the recount's reads`);
        assert.deepStrictEqual(await saved(), [1, 1, 2, 1], `${svc}: the rows are counted once across the prune`);
        t.db = db;
        await recount();
        assert.deepStrictEqual(await saved(), [1, 1, 2, 1], `${svc}: the next recount reads the same`);
        assert.strictEqual(Number(await db.value('SELECT COUNT(*) FROM analytics_events WHERE service = $1', [svc])), 0);
        await t.destroy();
    }
    // A service that has not added analytics_pruned_hourly yet: the prune still runs, and yesterday keeps what it saved.
    await db.query('DROP TABLE analytics_pruned_hourly');
    now = Date.parse('2026-09-20T12:00:00Z');
    const old = new AnalyticsTrackerPg(db, 'no-table', { timers: false, now: () => now, retention: { days: 1 } });
    await timed('no-table', 'pageview', 0, 200, '2026-09-19 09:10:00', 10); await old._aggregateDay('2026-09-19');
    assert.strictEqual((await pruneRawEventsPg(db, { days: 1, service: 'no-table', now: () => now })).removed, 1);
    await old.aggregate();
    assert.deepStrictEqual(await four('analytics_daily', 'date', 'no-table', '2026-09-19'), [1, 0, 0, 0], 'without the table the saved counts stay');
    await old.destroy();
    await a.destroy(); await b.destroy(); await db.close();
    console.log('analytics-pg: all checks passed');
})().catch((err) => { console.error(err); process.exit(1); });
