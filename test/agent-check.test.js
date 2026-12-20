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
            if (parsed.method === 'initialize') return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { serverInfo: { name: 'fixture' } } }) });
            if (parsed.method === 'tools/list') return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { tools: [{ name: 'search' }] } }) });
            return res(200, { type: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: parsed.id, result: { invoked: true } }) });
        }
        if (path === PROBE_PATH) return bare ? res(200, { body: 'soft 404' }) : res(404, { body: 'nope' });
        if (path === '/' ) {
            const accept = String((opts.headers && opts.headers.accept) || '');
            return accept.includes('text/markdown') && !bare
                ? res(200, { type: 'text/markdown; charset=utf-8', body: '# Home' })
                : res(200, { type: 'text/html', body: '<h1>Home</h1>' });
        }
        if (path === '/robots.txt') return bare ? res(404) : res(200, { body: 'User-agent: *\nAllow: /' });
        if (path === '/sitemap.xml') return bare ? res(404) : res(200, { type: 'application/xml', body: '<urlset/>' });
        if (path === '/llms.txt') return bare ? res(404) : res(200, { body: '# Example' });
        if (path === '/llms.txt/') return bare ? res(404) : res(200, { body: '# Example' });
        if (path === '/.well-known/agent.json') return bare ? res(404) : res(200, { type: 'application/json', body: '{"name":"Example"}' });
        if (path === '/.well-known/mcp.json') {
            if (bare || !mcp) return res(404);
            return res(200, { type: 'application/json', body: JSON.stringify({ serverInfo: { name: 'fixture-mcp', version: '1' } }) });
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
    assert.deepStrictEqual(good.rpcMethods, ['initialize', 'tools/list'], 'MCP is probed with initialize/tools-list only, never invoked');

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

    console.log(`agent-check: good host ${report.score.passed}/${report.score.total}, bare host flags ${bareReport.missing.join(', ')}`);
    console.log('all passed');
})().catch((err) => { console.error(err); process.exit(1); });
