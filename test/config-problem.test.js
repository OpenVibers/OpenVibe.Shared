'use strict';
// /api/admin/config error answers: openvibe-contracts' titles for every status (401, 429, 502 and 503 too), the
// request and trace ids from req.ov (openvibe-contracts' request context) when there is one, the validation errors
// kept, and Cache-Control: no-store on every answer. No database: the store is a stand-in with the two names
// adminRoutes checks.
const assert = require('assert');
const { adminRoutes, problem, ConfigError } = require('../config');

let contracts = null;
try { contracts = require('openvibe-contracts'); } catch { /* optional: the parity checks below need it */ }

const USER = { type: 'user', id: 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ' };
const TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const OV = { requestId: 'req_0123456789abcdef', traceId: TRACE, spanId: '00f067aa0ba902b7' };

let summaryError = null;
const store = {
    namespace: 'live',
    async summary() { if (summaryError) throw summaryError; return { namespace: 'live', values: {} }; },
    async changes() { return ['provider']; },
    async classes() { return { provider: 'public' }; },
    classify() { return 'public'; },
    isDanger() { return false; },
    async apply() { throw new ConfigError('config.invalid', 'the values do not match the schema', { status: 422, errors: [{ path: '/provider', message: 'must be a string' }] }); },
};
const routes = adminRoutes([store], { requireAdmin: (req, res, next) => next(), log: () => {} });

function call(method, url, { ov, body } = {}) {
    return new Promise((resolve) => {
        const headers = {};
        const res = {
            statusCode: 200, headersSent: false,
            setHeader(k, v) { headers[k.toLowerCase()] = v; },
            end(text) { resolve({ status: this.statusCode, headers, body: JSON.parse(text) }); },
        };
        const req = { method, url, headers: {}, user: { subject: USER }, body };
        if (ov !== undefined) req.ov = ov;
        routes.handle(req, res);
    });
}

function assertProblem(r, status, code, title) {
    assert.strictEqual(r.status, status);
    assert.strictEqual(r.headers['content-type'], 'application/problem+json');
    assert.strictEqual(r.headers['cache-control'], 'no-store', `${code} is not stored`);
    assert.strictEqual(r.body.status, status);
    assert.strictEqual(r.body.code, code);
    assert.strictEqual(r.body.title, title);
    if (contracts) assert.ok(contracts.validate('errors.problem@1', r.body).valid, JSON.stringify(r.body));
}
const assertIds = (body) => { assert.strictEqual(body.request_id, OV.requestId); assert.strictEqual(body.trace_id, TRACE); };
const assertNoIds = (body) => { assert.ok(!('request_id' in body) && !('trace_id' in body), JSON.stringify(body)); };

(async () => {
    // The titles openvibe-contracts gives, the four that were missing included.
    const want = { 401: 'Unauthorized', 429: 'Too Many Requests', 502: 'Bad Gateway', 503: 'Service Unavailable', 409: 'Conflict', 500: 'Internal Server Error' };
    for (const [status, title] of Object.entries(want)) assert.strictEqual(problem(Number(status), 'config.x').title, title, `title for ${status}`);
    if (contracts) {
        for (let status = 400; status <= 599; status++) {
            assert.strictEqual(problem(status, 'config.x').title, contracts.http.problem(status, 'config.x').title, `title for ${status} matches openvibe-contracts`);
        }
        const ctx = contracts.http.requestContext({ traceparent: `00-${TRACE}-00f067aa0ba902b7-01`, 'x-openvibe-request-id': OV.requestId });
        const ours = problem(403, 'config.forbidden', { detail: 'no', ctx });
        const theirs = contracts.http.problem(403, 'config.forbidden', { detail: 'no', ctx });
        assert.deepStrictEqual(ours, theirs, 'the same body as openvibe-contracts for the same context');
    }

    // An unknown namespace (404), with and without the request context.
    let r = await call('GET', '/api/admin/config/nope', { ov: OV });
    assertProblem(r, 404, 'config.namespace_not_found', 'Not Found');
    assertIds(r.body);
    r = await call('GET', '/api/admin/config/nope');
    assertProblem(r, 404, 'config.namespace_not_found', 'Not Found');
    assertNoIds(r.body);

    // A route that is not one of the eight, answered by handle() itself.
    r = await call('GET', '/api/admin/config/live/what/now', { ov: OV });
    assertProblem(r, 404, 'config.route_not_found', 'Not Found');
    assertIds(r.body);

    // Validation errors stay next to the ids.
    r = await call('POST', '/api/admin/config/live', { ov: OV, body: { values: { provider: 5 }, reason: 'try' } });
    assertProblem(r, 422, 'config.invalid', 'Unprocessable Content');
    assert.deepStrictEqual(r.body.errors, [{ path: '/provider', message: 'must be a string' }]);
    assertIds(r.body);

    // A ConfigError with a status the old table did not know.
    summaryError = new ConfigError('config.unavailable', 'the store is not reachable', { status: 503 });
    r = await call('GET', '/api/admin/config/live', { ov: OV });
    assertProblem(r, 503, 'config.unavailable', 'Service Unavailable');
    assertIds(r.body);

    // An unexpected failure: 500 with the ids, and nothing of the cause.
    summaryError = new Error('db password=hunter2 refused');
    r = await call('GET', '/api/admin/config/live', { ov: OV });
    assertProblem(r, 500, 'config.internal', 'Internal Server Error');
    assertIds(r.body);
    assert.ok(!JSON.stringify(r.body).includes('hunter2'));
    summaryError = null;

    // Ids that do not have the contract's shape are left out, never echoed.
    r = await call('GET', '/api/admin/config/nope', { ov: { requestId: 'bad id <script>', traceId: 'not-a-trace' } });
    assertProblem(r, 404, 'config.namespace_not_found', 'Not Found');
    assertNoIds(r.body);

    console.log('config-problem: ok');
})().catch((e) => { console.error(e); process.exit(1); });
