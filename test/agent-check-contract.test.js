'use strict';

// Estate readiness tests. Every request goes to the in-memory transport below.
// MCP wire expectations: https://modelcontextprotocol.io/specification/2025-03-26/basic/transports
const assert = require('node:assert/strict');
const { checkHost, PROBE_PATH } = require('../agent-check');

const site = 'https://site.example';
const separate = 'https://metadata.example';
const other = 'https://other.example';
const version = '2025-03-26';
const initResult = { protocolVersion: version, serverInfo: { name: 'sample', version: '1' }, capabilities: { tools: {} } };
const goodTool = { name: 'public-summary', inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } };
const html = (title = 'Public home', subtitle = 'Our home') =>
    '<!doctype html><html><head><title>' + title + '</title><link rel="canonical" href="' + site + '/"></head><body><main><h1>' + subtitle + '</h1><p>Welcome.</p></main></body></html>';
const f = (status, text = '', type = 'text/plain', headers = {}) =>
    ({ status, headers: { 'content-type': type, ...headers }, text: async () => text });
const redirect = (loc, status = 307) => f(status, '', 'text/plain', loc === undefined ? {} : { location: loc });
const rpc = (id, result, mime = 'application/json') => f(200, JSON.stringify({ jsonrpc: '2.0', id, result }), mime);
const ack = () => f(202);
const card = (url = '/mcp') => f(200, JSON.stringify({ servers: [{ url }] }), 'application/json');
const success = {
    '/robots.txt': ['User-agent: *\nAllow: /', 'text/plain'],
    '/sitemap.xml': ['<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>', 'application/xml'],
    '/llms.txt': ['# Public docs\n\n- [Home](/)', 'text/plain'],
    '/llms.txt/': ['# Public docs\n\n- [Home](/)', 'text/plain'],
    '/.well-known/agent.json': ['{"name":"Public","home":"https://site.example/","docs":"/developers"}', 'application/json'],
};

function fixture(overrides = {}) {
    const calls = [];
    const fetch = async (url, opts) => {
        const u = new URL(url);
        const p = opts.method === 'POST' ? JSON.parse(opts.body) : null;
        calls.push({ url, method: opts.method, rpc: p?.method, redirect: opts.redirect, credentials: opts.credentials, headers: opts.headers });
        if (overrides.route) {
            const answer = await overrides.route(u, p);
            if (answer) return answer;
        }
        if (p) {
            if (p.method === 'initialize') return rpc(p.id, initResult);
            if (p.method === 'notifications/initialized') return ack();
            if (p.method === 'tools/list') return rpc(p.id, { tools: [goodTool] });
            throw new Error('a readiness check never invokes a tool');
        }
        if (u.protocol === 'http:') return redirect(site + '/', 301);
        if (u.pathname === PROBE_PATH) return f(404);
        if (u.pathname === '/.well-known/mcp.json') return card();
        if (u.pathname === '/') return opts.headers.accept === 'text/markdown'
            ? f(200, '# Public home\n\nWelcome.', 'text/markdown; charset=UTF-8') : f(200, html(), 'text/html');
        if (success[u.pathname]) return f(200, ...success[u.pathname]);
        return f(404);
    };
    return { fetch, calls };
}
async function check(overrides = {}, options = {}) {
    const { fetch, calls } = fixture(overrides);
    const report = await checkHost('site.example', { ...options, fetch });
    return { report, calls, posts: calls.filter((c) => c.method === 'POST') };
}
const ok = (report, key) => report.rows.find((r) => r.item === key)?.ok;
const resultFor = (phase, override) => async (_u, p) => {
    if (p?.method === phase) return override(p);
};

async function canonCases() {
    const good = await check();
    assert.deepEqual(good.report.missing, []);
    const cases = [
        ['relative HTTP redirect is not HTTPS', u => u.protocol === 'http:' && redirect('/login', 302), 'https'],
        ['empty HTTP Location', u => u.protocol === 'http:' && redirect(undefined, 302), 'https'],
        ['HTTP redirect to another page', u => u.protocol === 'http:' && redirect(site + '/docs', 302), 'https'],
        ['HTTP redirect is not to HTTPS port', u => u.protocol === 'http:' && redirect('https://site.example:8443/', 302), 'https'],
        ['canonical HTTPS home is unavailable', u => u.protocol === 'https:' && u.pathname === '/' && !u.search && f(503), 'https'],
        ['trailing slash HTML placeholder', u => u.pathname === '/llms.txt/' && f(200, html(), 'text/html'), 'trailing-slash'],
        ['trailing slash unrelated Markdown', u => u.pathname === '/llms.txt/' && f(200, '# Some other docs'), 'trailing-slash'],
        ['trailing slash with same path on another origin', u => u.pathname === '/llms.txt/' && redirect(other + '/llms.txt'), 'trailing-slash'],
        ['trailing slash to missing canonical file', u => u.pathname === '/llms.txt/' ? redirect('/llms.txt') : u.pathname === '/llms.txt' && f(404), 'trailing-slash'],
        ['UTM unrelated HTML response', u => u.search && f(200, html('Other page', 'Other'), 'text/html'), 'utm'],
        ['UTM home-like HTML with a different canonical path', u => u.search && f(200, html().replace(site + '/', site + '/other'), 'text/html'), 'utm'],
        ['UTM missing Location', u => u.search && redirect(undefined, 302), 'utm'],
        ['UTM goes off-origin', u => u.search && redirect(other + '/', 302), 'utm'],
        ['UTM canonical redirect with dead home', u => u.search ? redirect('/') : u.protocol === 'https:' && u.pathname === '/' && f(503), 'utm'],
    ];
    for (const [name, route, key] of cases) {
        const { report } = await check({ route });
        assert.equal(ok(report, key), false, name);
    }
    const all = await check({ route: u => u.pathname === '/llms.txt/' ? redirect('/llms.txt') : u.search && redirect('/') });
    assert.deepEqual(all.report.missing, [], 'true canonical redirects pass');
    const utm = await check({ route: u => u.search && f(200, html().replace('Welcome.', 'Welcome to our updated home.'), 'text/html') });
    assert.equal(ok(utm.report, 'utm'), true, 'matching positive canonical and heading evidence survives normally changing page copy');
}

async function negotiationCases() {
    for (const [label, value, mime] of [
        ['unsupported version', { ...initResult, protocolVersion: 'not-supported' }],
        ['bad serverInfo', { ...initResult, serverInfo: [] }],
        ['empty name', { ...initResult, serverInfo: { name: ' ', version: '1' } }],
        ['empty version', { ...initResult, serverInfo: { name: 'sample', version: '' } }],
        ['bad capabilities', { ...initResult, capabilities: [] }],
        ['bad tools capability', { ...initResult, capabilities: { tools: { listChanged: 'yes' } } }],
        ['wrong response type', initResult, 'text/plain'],
    ]) {
        const { report, posts } = await check({ route: resultFor('initialize', p => rpc(p.id, value, mime)) });
        assert.equal(ok(report, 'mcp'), false, label);
        assert.equal(ok(report, 'mcp-tools'), false, label);
        assert.deepEqual(posts.map(x => x.rpc), ['initialize'], label);
    }

    const noTools = await check({ route: resultFor('initialize', p => rpc(p.id, { ...initResult, capabilities: {} })) });
    assert.equal(ok(noTools.report, 'mcp'), true);
    assert.equal(ok(noTools.report, 'mcp-tools'), false);
    assert.deepEqual(noTools.posts.map(x => x.rpc), ['initialize', 'notifications/initialized']);

    for (const reply of [f(200, '<h1>Login</h1>', 'text/html'), f(202, '<h1>Login</h1>', 'text/html'),
        f(202, '', 'text/html'), f(202, ' ', 'application/json'), f(204), f(401)]) {
        const { report, posts } = await check({ route: resultFor('notifications/initialized', () => reply) });
        assert.equal(ok(report, 'mcp'), false);
        assert.equal(ok(report, 'mcp-tools'), false);
        assert.deepEqual(posts.map(x => x.rpc), ['initialize', 'notifications/initialized']);
    }

    for (const [desc, payload, type] of [
        ['empty tool name', { tools: [{ ...goodTool, name: ' ' }] }],
        ['missing input schema', { tools: [{ name: 'example' }] }],
        ['tool must accept object input', { tools: [{ ...goodTool, inputSchema: { type: 'array' } }] }],
        ['schema properties must be a map', { tools: [{ ...goodTool, inputSchema: { type: 'object', properties: [] } }] }],
        ['wrong cursor type', { tools: [goodTool], nextCursor: 1 }],
        ['wrong media type', { tools: [goodTool] }, 'text/html'],
    ]) {
        const { report } = await check({ route: resultFor('tools/list', p => rpc(p.id, payload, type)) });
        assert.equal(ok(report, 'mcp'), true, desc);
        assert.equal(ok(report, 'mcp-tools'), false, desc);
    }
    const empty = await check({ route: resultFor('tools/list', p => rpc(p.id, { tools: [] })) });
    assert.equal(ok(empty.report, 'mcp-tools'), true);
}

async function policyCases() {
    const remote = (u, p) => !p && u.pathname === '/.well-known/mcp.json' && card(separate + '/mcp');
    const ordinary = await check({ route: remote });
    assert.equal(ok(ordinary.report, 'mcp'), false);
    assert.equal(ordinary.calls.some(c => new URL(c.url).origin === separate), false);
    const explicitlyApproved = await check({ route: remote }, { approvedOrigins: [separate] });
    assert.deepEqual(explicitlyApproved.report.missing, []);
    assert.equal(explicitlyApproved.posts.every(c => c.url === separate + '/mcp'), true);
    assert.equal(explicitlyApproved.calls.every(c => c.redirect === 'manual' && c.credentials === 'omit'), true);

    const offCard = (u, p) => !p && u.pathname === '/.well-known/mcp.json' && redirect(separate + '/fixture-discovery');
    const unapproved = await check({ route: offCard });
    assert.equal(ok(unapproved.report, 'mcp'), false);
    assert.equal(unapproved.calls.some(c => new URL(c.url).origin === separate), false);
    const through = await check({ route: (u, p) => offCard(u, p)
        || (!p && u.pathname === '/fixture-discovery' && card('/mcp'))
        || (p?.method === 'initialize' && u.pathname === '/mcp' && redirect('/ready'))
        || (p?.method === 'initialize' && u.pathname === '/ready' && f(200, JSON.stringify({ jsonrpc: '2.0', id: p.id, result: initResult }), 'application/json', { 'mcp-session-id': 'session-1' })) },
    { approvedOrigins: [separate] });
    assert.deepEqual(through.report.missing, []);
    assert.deepEqual(through.posts.map(c => new URL(c.url).pathname), ['/mcp', '/ready', '/ready', '/ready']);
    assert.equal(through.posts[2].headers['Mcp-Session-Id'], 'session-1');
    assert.equal(through.posts[3].headers['MCP-Protocol-Version'], version);

    const noLocation = await check({ route: resultFor('initialize', () => redirect()) });
    assert.equal(ok(noLocation.report, 'mcp'), false);
    assert.equal(noLocation.posts.length, 1);
    const blocked = await check({ route: resultFor('initialize', () => redirect(other + '/ordinary-mcp')) });
    assert.equal(ok(blocked.report, 'mcp'), false);
    assert.equal(blocked.posts.length, 1);
    const migrated = await check({ route: resultFor('notifications/initialized', () => redirect(separate + '/mcp')) }, { approvedOrigins: [separate] });
    assert.equal(ok(migrated.report, 'mcp'), false);
    assert.equal(migrated.posts.length, 2, 'a negotiated session stays on its server even when another origin was approved for discovery');

    const ordinary404 = await check({ route: (u, p) => !p && u.pathname === '/.well-known/mcp.json' && f(404) });
    assert.equal(ok(ordinary404.report, 'mcp'), true);
    assert.equal(ordinary404.posts.length, 0);
    const absent = await check({ route: (u, p) => !p && u.pathname === '/.well-known/mcp.json' && card('') });
    assert.equal(ok(absent.report, 'mcp'), false);
    assert.equal(absent.posts.length, 0);
}

async function streamCases() {
    const enc = new TextEncoder();
    const result = { ...initResult, serverInfo: { name: 'café fixture', version: '1' } };
    const event = (id, data) => 'data: {"jsonrpc":"2.0",\r\ndata: "id":' + id + ',"result":' + JSON.stringify(data) + '}\r\n\r\n';
    let cancelled = 0;
    const both = await check({ route: (_u, p) => {
        if (p?.method !== 'initialize' && p?.method !== 'tools/list') return;
        const bytes = enc.encode(': running\r\n' + event(99, {}) + event(p.id, p.id === 1 ? result : { tools: [goodTool] }));
        const boundary = bytes.indexOf(195) + 1 || bytes.length - 2;
        return new Response(new ReadableStream({
            start(controller) {
                controller.enqueue(bytes.slice(0, boundary));
                controller.enqueue(bytes.slice(boundary, -1));
                controller.enqueue(bytes.slice(-1));
                // Remain open like a normal Streamable HTTP server until the matching event is read.
            },
            cancel() { cancelled++; },
        }), { status: 200, headers: { 'content-type': 'text/event-stream; charset=UTF-8' } });
    } }, { timeoutMs: 300 });
    assert.deepEqual(both.report.missing, []);
    assert.equal(cancelled, 2, 'each completed SSE exchange ends without waiting for its server to close');

    for (const reason of ['EOF before event delimiter', 'interrupted stream', 'only other ids', 'closed wrong media']) {
        const bad = await check({ route: resultFor('initialize', p => {
            if (reason === 'EOF before event delimiter') return f(200, event(p.id, result).slice(0, -2), 'text/event-stream');
            if (reason === 'only other ids') return f(200, event(99, result), 'text/event-stream');
            if (reason === 'closed wrong media') return f(200, event(p.id, result), 'text/plain');
            return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('data: {')); c.error(new Error('ordinary transport interruption')); } }), { headers: { 'content-type': 'text/event-stream' } });
        }) });
        assert.equal(ok(bad.report, 'mcp'), false, reason);
        assert.equal(bad.posts.length, 1, reason);
    }
    const stalled = await check({ route: resultFor('initialize', () => new Response(new ReadableStream({ cancel() { cancelled++; } }), { headers: { 'content-type': 'text/event-stream' } })) }, { timeoutMs: 100 });
    assert.equal(ok(stalled.report, 'mcp'), false);
    assert.equal(cancelled, 3, 'timed-out SSE body is cancelled');
}

(async () => {
    const groups = { canonical: canonCases, negotiation: negotiationCases, policy: policyCases, streaming: streamCases };
    for (const [name, run] of Object.entries(groups)) {
        await run();
        console.log('agent-check transport contract: ' + name + ' passed');
    }
})().catch(e => { console.error(e); process.exitCode = 1; });
