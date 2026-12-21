'use strict';
/**
 * The estate checker helper (plan-agent-web-1220 item 01, Shared half): against a fixture host that has
 * every file the matrix asks for, every row passes; against a bare host missing each file, every
 * file row is flagged by name — the test the item asks for ("checker flags a fixture host missing
 * each file"). MCP is probed with initialize/tools-list only, and only when advertised; no tool is
 * ever invoked.
 */
const assert = require('node:assert/strict');
const { checkHost, PROBE_PATH } = require('../agent-check');
const home = u => '<html><head><title>Home</title><link rel="canonical" href="' + u.origin +
    '/"></head><body><main><h1>Home</h1><p>Welcome to the public home.</p></main></body></html>';
const sitemap = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>';
const manifest = '{"name":"Example","docs":"/developers"}';
const llms = '# Example\n\n> Public documentation for this site.';
const markdown = '# Home\n\nWelcome to the public home.';
const init = (name) => ({ protocolVersion: '2025-03-26', serverInfo: { name, version: '1' }, capabilities: { tools: {} } });
const tool = { name: 'search', inputSchema: { type: 'object' } };

const res = (status, { type = 'text/plain', body = '', headers = {} } = {}) => ({
    status,
    headers: { 'content-type': type, ...headers },
    text: async () => body,
});

function fixtureHost({ bare = false, mcp = true } = {}) {
    const rpcMethods = [];
    const fetch = async (url, opts = {}) => {
        const u = new URL(url);
        const method = (opts.method || 'GET').toUpperCase();
        if (u.protocol === 'http:') {
            return bare ? res(200, { body: 'home' }) : res(301, { headers: { location: `https://${u.host}/` } });
        }
        const path = u.pathname;
        if (method === 'POST') {
            const parsed = JSON.parse(opts.body || '{}');
            rpcMethods.push(parsed.method);
            if (parsed.method === 'initialize') return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: init('fixture') }) });
            if (parsed.method === 'tools/list') return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { tools: [tool] } }) });
            if (parsed.method === 'notifications/initialized') return res(202);
            throw new Error('fixture must never invoke a tool');
        }
        if (path === PROBE_PATH) return bare ? res(200, { body: 'soft 404' }) : res(404, { body: 'nope' });
        if (path === '/' ) {
            const accept = String((opts.headers && opts.headers.accept) || '');
            return accept.includes('text/markdown') && !bare
                ? res(200, { type: 'text/markdown; charset=utf-8', body: markdown })
                : res(200, { type: 'text/html', body: home(u) });
        }
        if (path === '/robots.txt') return bare ? res(404) : res(200, { body: 'User-agent: *\nAllow: /' });
        if (path === '/sitemap.xml') return bare ? res(404) : res(200, { type: 'application/xml', body: sitemap });
        if (path === '/llms.txt') return bare ? res(404) : res(200, { body: llms });
        if (path === '/llms.txt/') return bare ? res(404) : res(200, { body: llms });
        if (path === '/.well-known/agent.json') return bare ? res(404) : res(200, { type: 'application/json', body: manifest });
        if (path === '/.well-known/mcp.json') {
            if (bare || !mcp) return res(404);
            return res(200, { type: 'application/json', body: JSON.stringify({ servers: [{ name: 'fixture-mcp', url: 'https://good.example/mcp' }] }) });
        }
        return res(404);
    };
    return { fetch, rpcMethods };
}

(async () => {
    const good = fixtureHost();
    const report = await checkHost('good.example', { fetch: good.fetch });
    assert.deepStrictEqual(report.missing, [], `a complete host flags nothing (${report.rows.filter((r) => !r.ok).map((r) => `${r.item}: ${r.detail}`).join('; ')})`);
    assert.strictEqual(report.score.passed, report.score.total);
    assert.deepStrictEqual(good.rpcMethods, ['initialize', 'notifications/initialized', 'tools/list'], 'MCP handshake completes (initialize, initialized notification, tools/list) and no tool is ever invoked');

    const bare = fixtureHost({ bare: true });
    const bareReport = await checkHost('bare.example', { fetch: bare.fetch });
    for (const item of ['robots', 'sitemap', 'llms', 'agent-json', 'markdown', 'not-found', 'https', 'trailing-slash']) {
        assert.ok(bareReport.missing.includes(item), `a host missing ${item} is flagged for ${item} (missing: ${bareReport.missing.join(', ')})`);
    }
    const mcpRow = bareReport.rows.find((r) => r.item === 'mcp');
    assert.ok(mcpRow && mcpRow.ok && /not advertised/.test(mcpRow.detail), 'an unadvertised MCP is recorded, not failed (no false advertising)');
    assert.deepStrictEqual(bare.rpcMethods, [], 'no MCP probe is sent to a host that does not advertise MCP');

    // A host that throws instead of answering fails rows with reasons, never crashes the matrix.
    const down = await checkHost('down.example', { fetch: async () => { throw new Error('ECONNREFUSED'); } });
    assert.ok(down.missing.includes('robots') && down.missing.includes('markdown'), 'unreachable hosts fail rows, not the checker');
    assert.ok(down.rows.every((r) => typeof r.detail === 'string' && r.detail.length > 0), 'every row carries its evidence');

    // Positive evidence: HTML placeholders, a 503 Markdown home and a 503 card are failures, not passes.
    {
        const soft = fixtureHost({});
        const inner = soft.fetch;
        const placeholderFetch = async (url, opts = {}) => {
            const u = new URL(url);
            if (u.pathname === '/robots.txt') return res(200, { type: 'text/html', body: '<html><body>placeholder</body></html>' });
            if (u.pathname === '/.well-known/agent.json') return res(200, { type: 'application/json', body: 'not json' });
            if (u.pathname === '/' && String((opts.headers || {}).accept || '').includes('text/markdown')) {
                return res(503, { type: 'text/markdown', body: '# down' });
            }
            if (u.pathname === '/.well-known/mcp.json') return res(503, { body: 'down' });
            return inner(url, opts);
        };
        const softReport = await checkHost('soft.example', { fetch: placeholderFetch });
        for (const item of ['robots', 'agent-json', 'markdown', 'mcp']) {
            assert.ok(softReport.missing.includes(item), `a placeholder/503 ${item} is flagged (missing: ${softReport.missing.join(', ')})`);
        }
    }

    // servers[] card: the checker posts to the advertised HTTPS server (not the card URL), keeps the
    // session id, and validates JSON and SSE replies by matching id — errors and mismatches fail.
    {
        const posts = [];
        const sessionFetch = async (url, opts = {}) => {
            const u = new URL(url);
            const method = (opts.method || 'GET').toUpperCase();
            if (u.protocol === 'http:') return res(301, { headers: { location: `https://${u.host}/` } });
            if (method === 'POST') {
                const parsed = JSON.parse(opts.body || '{}');
                posts.push({ url: String(url), method: parsed.method, session: (opts.headers || {})['Mcp-Session-Id'] || null });
                if (parsed.method === 'initialize') {
                    return {
                        status: 200,
                        headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 'sess-42' },
                        text: async () => `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: init('sse') })}\n\n`,
                    };
                }
                if (parsed.method === 'tools/list') {
                    if (!opts.headers || opts.headers['Mcp-Session-Id'] !== 'sess-42') {
                        return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, error: { code: -32001, message: 'no session' } }) });
                    }
                    return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { tools: [tool] } }) });
                }
                return res(202, { body: '' });
            }
            if (u.pathname === '/.well-known/mcp.json') {
                return res(200, { type: 'application/json', body: JSON.stringify({ servers: [{ name: 'remote', url: 'https://mcp.example/rpc' }] }) });
            }
            if (u.pathname === PROBE_PATH) return res(404);
            if (u.pathname === '/') {
                const accept = String((opts.headers && opts.headers.accept) || '');
                return accept.includes('text/markdown')
                    ? res(200, { type: 'text/markdown', body: markdown })
                    : res(200, { type: 'text/html', body: home(u) });
            }
            if (u.pathname === '/robots.txt') return res(200, { body: 'User-agent: *' });
            if (u.pathname === '/sitemap.xml') return res(200, { type: 'application/xml', body: sitemap });
            if (u.pathname === '/llms.txt') return res(200, { body: llms });
            if (u.pathname === '/llms.txt/') return res(301, { headers: { location: '/llms.txt' } });
            if (u.pathname === '/.well-known/agent.json') return res(200, { type: 'application/json', body: manifest });
            return res(404);
        };
        const r = await checkHost('sess.example', { fetch: sessionFetch, approvedOrigins: ['https://mcp.example'] });
        assert.deepStrictEqual(r.missing, [], `SSE + session host flags nothing (${r.rows.filter((x) => !x.ok).map((x) => `${x.item}: ${x.detail}`).join('; ')})`);
        assert.ok(posts.length >= 2 && posts.every((p) => p.url === 'https://mcp.example/rpc'), 'every MCP post goes to the advertised servers[] endpoint, never the card URL');
        assert.deepStrictEqual(posts.map((p) => p.method), ['initialize', 'notifications/initialized', 'tools/list']);
        assert.strictEqual(posts[2].session, 'sess-42', 'the session id from initialize is retained for tools/list');

        // Error and mismatched-id replies fail even when they mention a result.
        const errFetch = async (url, opts = {}) => {
            const u = new URL(url);
            if ((opts.method || 'GET').toUpperCase() === 'POST') {
                const parsed = JSON.parse(opts.body || '{}');
                return res(200, { type: 'application/json', body: JSON.stringify(
                    parsed.method === 'initialize'
                        ? { jsonrpc: '2.0', id: 999, result: { serverInfo: {} } }
                        : { jsonrpc: '2.0', id: parsed.id, error: { code: -32601, message: 'nope' } }) });
            }
            if (u.pathname === '/.well-known/mcp.json') return res(200, { type: 'application/json', body: '{"servers":[{"url":"https://mcp.example/rpc"}]}' });
            return sessionFetch(url, opts);
        };
        const er = await checkHost('err.example', { fetch: errFetch, approvedOrigins: ['https://mcp.example'] });
        assert.ok(er.missing.includes('mcp') && er.missing.includes('mcp-tools'), 'mismatched-id and error replies are flagged, not waved through');

        // An advertised non-HTTPS endpoint is reported, never probed.
        let postCount = 0;
        const httpFetch = async (url, opts = {}) => {
            const u = new URL(url);
            if ((opts.method || 'GET').toUpperCase() === 'POST') { postCount += 1; return res(200, { body: '{}' }); }
            if (u.pathname === '/.well-known/mcp.json') return res(200, { type: 'application/json', body: '{"servers":[{"url":"http://mcp.example/rpc"}]}' });
            return sessionFetch(url, opts);
        };
        const hr = await checkHost('http.example', { fetch: httpFetch });
        const mcpRow2 = hr.rows.find((x) => x.item === 'mcp');
        assert.ok(mcpRow2 && !mcpRow2.ok && /no independently approved HTTPS/.test(mcpRow2.detail), 'an http advertised endpoint is flagged');
        assert.strictEqual(postCount, 0, 'nothing was posted to the unapproved endpoint');
    }

    // Canonical equivalence: an https upgrade to another host, and a trailing-slash redirect elsewhere, fail.
    {
        const f = fixtureHost({});
        const inner = f.fetch;
        const elsewhereFetch = async (url, opts = {}) => {
            const u = new URL(url);
            if (u.protocol === 'http:') return res(301, { headers: { location: 'https://elsewhere.example/' } });
            if (u.pathname === '/llms.txt/') return res(301, { headers: { location: '/somewhere-else' } });
            return inner(url, opts);
        };
        const r = await checkHost('canon.example', { fetch: elsewhereFetch });
        assert.ok(r.missing.includes('https'), 'an upgrade to a foreign host is not this host\'s canonical');
        assert.ok(r.missing.includes('trailing-slash'), 'a trailing-slash redirect away from the canonical file is flagged');
    }

    // Round 2: maintenance text, login redirects and unrelated landings are not evidence; an
    // interrupted body fails its row without aborting the report; a card with no endpoint is not probed.
    {
        const f = fixtureHost({});
        const inner = f.fetch;
        const maintFetch = async (url, opts = {}) => {
            const u = new URL(url);
            if (u.pathname === '/robots.txt') return res(200, { body: 'Down for maintenance, back soon.' });
            if (u.pathname === '/llms.txt') return res(200, { body: 'Down for maintenance, back soon.' });
            if (u.pathname === '/' && String((opts.headers || {}).accept || '').includes('text/markdown')) {
                return res(302, { headers: { location: 'https://good.example/login?next=/' } });
            }
            if (u.pathname === '/' && String(u.search || '').includes('utm_source')) {
                return res(302, { headers: { location: 'https://elsewhere.example/landing' } });
            }
            if (u.pathname === '/sitemap.xml') {
                return { status: 200, headers: { 'content-type': 'application/xml' }, text: async () => { throw new Error('stream reset'); } };
            }
            return inner(url, opts);
        };
        const r = await checkHost('maint.example', { fetch: maintFetch });
        for (const item of ['robots', 'llms', 'markdown', 'utm', 'sitemap']) {
            assert.ok(r.missing.includes(item), `maintenance/redirect ${item} is flagged (missing: ${r.missing.join(', ')})`);
        }
        assert.ok(r.rows.find((x) => x.item === 'sitemap').detail.includes('unreadable'), 'the interrupted sitemap body fails its row with the reason');
        assert.ok(r.rows.length >= 10, 'the report completed despite the interrupted body');

        // A card naming no endpoint: nothing is posted anywhere.
        let posts = 0;
        const noEndpointFetch = async (url, opts = {}) => {
            const u = new URL(url);
            if ((opts.method || 'GET').toUpperCase() === 'POST') { posts += 1; return res(200, { body: '{}' }); }
            if (u.pathname === '/.well-known/mcp.json') return res(200, { type: 'application/json', body: '{"servers":[{"name":"no-url-here"}]}' });
            return inner(url, opts);
        };
        const ne = await checkHost('noep.example', { fetch: noEndpointFetch });
        assert.ok(ne.missing.includes('mcp') && posts === 0, 'a card with no usable endpoint is flagged and never posted to');
    }

    // Round 2 MCP: envelope/result validation, notification acceptance, complete SSE events,
    // and approved-origin redirects.
    {
        const baseFetch = async (url, opts = {}) => {
            const u = new URL(url);
            const method = (opts.method || 'GET').toUpperCase();
            if (u.protocol === 'http:') return res(301, { headers: { location: `https://${u.host}/` } });
            if (u.pathname === '/.well-known/mcp.json') return res(200, { type: 'application/json', body: '{"servers":[{"url":"https://mcp.example/rpc"}]}' });
            if (u.pathname === PROBE_PATH) return res(404);
            if (u.pathname === '/') {
                const accept = String((opts.headers && opts.headers.accept) || '');
                return accept.includes('text/markdown') ? res(200, { type: 'text/markdown', body: markdown }) : res(200, { type: 'text/html', body: home(u) });
            }
            if (u.pathname === '/robots.txt') return res(200, { body: 'User-agent: *' });
            if (u.pathname === '/sitemap.xml') return res(200, { type: 'application/xml', body: sitemap });
            if (u.pathname === '/llms.txt') return res(200, { body: llms });
            if (u.pathname === '/llms.txt/') return res(200, { body: llms });
            if (u.pathname === '/.well-known/agent.json') return res(200, { type: 'application/json', body: manifest });
            return res(404);
        };
        const withPost = (handler) => async (url, opts = {}) => {
            if ((opts.method || 'GET').toUpperCase() === 'POST') return handler(url, opts);
            return baseFetch(url, opts);
        };
        const initOk = (id) => res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id, result: init('x') }) });

        // Envelope: reply without jsonrpc field fails even with a result.
        const noEnvelope = await checkHost('env.example', { approvedOrigins: ['https://mcp.example'], fetch: withPost(async (url, opts) => {
            const p = JSON.parse(opts.body || '{}');
            return res(200, { type: 'application/json', body: JSON.stringify({ id: p.id, result: { protocolVersion: '2025-03-26', serverInfo: {} } }) });
        }) });
        assert.ok(noEnvelope.missing.includes('mcp'), 'a reply without the 2.0 envelope is flagged');

        // Incomplete initialize result (no serverInfo) fails.
        const incomplete = await checkHost('inc.example', { approvedOrigins: ['https://mcp.example'], fetch: withPost(async (url, opts) => {
            const p = JSON.parse(opts.body || '{}');
            return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: p.id, result: { protocolVersion: '2025-03-26' } }) });
        }) });
        assert.ok(incomplete.missing.includes('mcp'), 'an initialize result without serverInfo is flagged');

        // Notification not accepted (500): no credit for mcp or mcp-tools, tools/list never probed.
        let listProbed = false;
        const noteFail = await checkHost('note.example', { approvedOrigins: ['https://mcp.example'], fetch: withPost(async (url, opts) => {
            const p = JSON.parse(opts.body || '{}');
            if (p.method === 'initialize') return initOk(p.id);
            if (p.method === 'notifications/initialized') return res(500, { body: 'no' });
            listProbed = true;
            return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: p.id, result: { tools: [] } }) });
        }) });
        assert.ok(noteFail.missing.includes('mcp') && noteFail.missing.includes('mcp-tools') && !listProbed,
            'a rejected initialized notification earns no credit and tools/list is not probed');

        // Complete SSE events: one JSON payload split across two data lines validates.
        const multiline = await checkHost('sse2.example', { approvedOrigins: ['https://mcp.example'], fetch: withPost(async (url, opts) => {
            const p = JSON.parse(opts.body || '{}');
            if (p.method === 'initialize') {
                const lines = ['{"jsonrpc":"2.0",', `"id":${p.id},`, '"result":' + JSON.stringify(init('x')) + '}'];
                return { status: 200, headers: { 'content-type': 'text/event-stream' },
                    text: async () => lines.map((l) => `data: ${l}`).join('\n') + '\n\n' };
            }
            if (p.method === 'tools/list') return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: p.id, result: { tools: [] } }) });
            return res(202, { body: '' });
        }) });
        assert.ok(!multiline.missing.includes('mcp'), 'a multiline SSE initialize event validates');

        // Redirect to an unapproved origin is not followed; nothing reaches the foreign origin.
        let foreignPosts = 0;
        const redir = await checkHost('redir.example', { approvedOrigins: ['https://mcp.example'], fetch: withPost(async (url, opts) => {
            if (String(url).includes('elsewhere.example')) { foreignPosts += 1; return initOk(1); }
            return res(307, { headers: { location: 'https://elsewhere.example/rpc' } });
        }) });
        assert.ok(redir.missing.includes('mcp') && foreignPosts === 0, 'a redirect off the approved origins is refused, never followed');
    }

    console.log(`agent-check: good host ${report.score.passed}/${report.score.total}, bare host flags ${bareReport.missing.join(', ')}`);
    console.log('all passed');
})().catch((err) => { console.error(err); process.exit(1); });
