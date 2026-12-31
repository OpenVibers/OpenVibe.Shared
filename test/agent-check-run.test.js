'use strict';
/**
 * One run over the estate asks the shared Network MCP server once, not once per host: the Network server allows
 * 60 requests a minute, and 55 hosts × 3 MCP requests went far over it. checkHosts (and checkHost with one
 * mcpProbes Map) reuse the answer per endpoint; two hosts at once share the probe in flight; a failure is
 * reused as a failure; and a host whose trust, transport or timeout differs is probed for itself, with every
 * variant kept so a later host of any of them reuses its own.
 */
const assert = require('node:assert/strict');
const { checkHost, checkHosts } = require('../agent-check');

const NETWORK = 'https://openvibe.network';
const res = (status, { type = 'text/plain', body = '', headers = {} } = {}) => ({
    status, headers: { 'content-type': type, ...headers }, text: async () => body,
});
const json = (body) => res(200, { type: 'application/json', body: JSON.stringify(body) });
const init = { protocolVersion: '2025-03-26', serverInfo: { name: 'network', version: '1' }, capabilities: { tools: {} } };

/** Every host points its MCP card at `endpoint`; `server(url, rpc)` answers the MCP POSTs, which are counted. */
function estate({ endpoint = NETWORK + '/mcp', server, delay = 0 } = {}) {
    const posts = [];
    const fetch = async (url, opts = {}) => {
        const u = new URL(url);
        if ((opts.method || 'GET') === 'POST') {
            const rpc = JSON.parse(opts.body);
            posts.push(u.origin + ' ' + rpc.method);
            if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
            if (server) return server(u, rpc);
            if (rpc.method === 'initialize') return json({ jsonrpc: '2.0', id: rpc.id, result: init });
            if (rpc.method === 'notifications/initialized') return res(202);
            if (rpc.method === 'tools/list') return json({ jsonrpc: '2.0', id: rpc.id, result: { tools: [{ name: 'search', inputSchema: { type: 'object' } }] } });
            throw new Error('no tool is ever invoked');
        }
        if (u.pathname === '/.well-known/mcp.json') return json({ servers: [{ url: typeof endpoint === 'function' ? endpoint(u) : endpoint }] });
        return res(404);
    };
    return { fetch, posts };
}
const mcpRows = (report) => report.rows.filter((r) => r.item.startsWith('mcp')).map((r) => `${r.item} ${r.ok ? 'ok' : 'FAIL'}`);
const HOSTS = ['openvibe.tools', 'openvibe.chat', 'openvibe.games'];
const approvedOrigins = [NETWORK];

(async () => {
    // Today, without a run: each host asks the shared server again — 3 requests a host.
    {
        const e = estate();
        for (const host of HOSTS) await checkHost(host, { fetch: e.fetch, approvedOrigins });
        assert.equal(e.posts.length, 9, 'checkHost alone still probes per host');
    }

    // One run: the shared server is asked once, every host gets its own copy of the same passing rows.
    {
        const e = estate();
        const reports = await checkHosts(HOSTS, { fetch: e.fetch, approvedOrigins });
        assert.deepEqual(e.posts, [NETWORK + ' initialize', NETWORK + ' notifications/initialized', NETWORK + ' tools/list'],
            'the shared MCP server hears one handshake for the whole run');
        for (const report of reports) assert.deepEqual(mcpRows(report), ['mcp ok', 'mcp-tools ok'], report.host + ' reports the shared server');
        reports[0].rows.find((r) => r.item === 'mcp').ok = false;
        assert.equal(reports[1].rows.find((r) => r.item === 'mcp').ok, true, 'a report\'s rows are its own, not shared objects');
        assert.deepEqual(reports.map((r) => r.host), HOSTS, 'reports come back in host order');
    }

    // A full estate run stays under 60 requests a minute to the shared server.
    {
        const e = estate();
        const many = Array.from({ length: 55 }, (_, i) => `site${i}.example`);
        await checkHosts(many, { fetch: e.fetch, approvedOrigins });
        assert.equal(e.posts.length, 3, '55 hosts, one handshake');
    }

    // Two hosts at once with one Map share the probe in flight instead of both sending it.
    {
        const e = estate({ delay: 20 });
        const mcpProbes = new Map();
        const reports = await Promise.all(HOSTS.map((host) => checkHost(host, { fetch: e.fetch, approvedOrigins, mcpProbes })));
        assert.equal(e.posts.length, 3, 'concurrent hosts share one in-flight handshake');
        for (const report of reports) assert.deepEqual(mcpRows(report), ['mcp ok', 'mcp-tools ok']);
    }

    // A refusal is reused as a refusal, never as a pass, and the limit is not hit again by every host.
    {
        const e = estate({ server: () => res(429, { body: 'slow down' }) });
        const reports = await checkHosts(HOSTS, { fetch: e.fetch, approvedOrigins });
        assert.equal(e.posts.length, 1, 'a limited server is asked once');
        for (const report of reports) {
            assert.deepEqual(mcpRows(report), ['mcp FAIL', 'mcp-tools FAIL'], report.host + ' reports the failure');
            assert.ok(report.missing.includes('mcp'));
        }
    }

    // A probe that throws fails its rows for every host of the run; it does not crash the run.
    {
        const e = estate({ server: () => { throw new Error('socket hang up'); } });
        const reports = await checkHosts(HOSTS, { fetch: e.fetch, approvedOrigins });
        for (const report of reports) assert.deepEqual(mcpRows(report), ['mcp FAIL', 'mcp-tools FAIL']);
    }

    // Trust differs: the shared server moves its endpoint to another origin with a 307.
    const moving = () => estate({
        server: (u, rpc) => u.origin === NETWORK ? res(307, { headers: { location: 'https://mcp.openvibe.network/mcp' } })
            : rpc.method === 'initialize' ? json({ jsonrpc: '2.0', id: rpc.id, result: init })
            : rpc.method === 'notifications/initialized' ? res(202)
            : json({ jsonrpc: '2.0', id: rpc.id, result: { tools: [] } }),
    });
    {
        // The first host does not trust the new origin and fails; the second does and must not inherit that refusal.
        const e = moving();
        const mcpProbes = new Map();
        const strict = await checkHost('openvibe.tools', { fetch: e.fetch, approvedOrigins, mcpProbes });
        assert.deepEqual(mcpRows(strict), ['mcp FAIL', 'mcp-tools FAIL'], 'a redirect to an unapproved origin is refused');
        const wide = await checkHost('openvibe.chat', { fetch: e.fetch, approvedOrigins: [NETWORK, 'https://mcp.openvibe.network'], mcpProbes });
        assert.deepEqual(mcpRows(wide), ['mcp ok', 'mcp-tools ok'], 'a host that trusts the new origin is probed for itself');
        const before = e.posts.length;
        const wideAgain = await checkHost('openvibe.games', { fetch: e.fetch, approvedOrigins: [NETWORK, 'https://mcp.openvibe.network'], mcpProbes });
        assert.deepEqual(mcpRows(wideAgain), ['mcp ok', 'mcp-tools ok']);
        assert.equal(e.posts.length, before, 'that second answer is kept too: the next host trusting alike reuses it');
        const strictAgain = await checkHost('openvibe.network', { fetch: e.fetch, approvedOrigins, mcpProbes });
        assert.deepEqual(mcpRows(strictAgain), ['mcp FAIL', 'mcp-tools FAIL']);
        assert.equal(e.posts.length, before, 'and the first refusal is still there for a host trusting like the first');
    }
    {
        // The other way round: a pass reached through an origin the next host does not trust is not reused for it.
        const e = moving();
        const mcpProbes = new Map();
        const wide = await checkHost('openvibe.chat', { fetch: e.fetch, approvedOrigins: [NETWORK, 'https://mcp.openvibe.network'], mcpProbes });
        assert.deepEqual(mcpRows(wide), ['mcp ok', 'mcp-tools ok']);
        const strict = await checkHost('openvibe.tools', { fetch: e.fetch, approvedOrigins, mcpProbes });
        assert.deepEqual(mcpRows(strict), ['mcp FAIL', 'mcp-tools FAIL'], 'a pass through an untrusted origin is not handed on');
        const before = e.posts.length;
        const again = await checkHost('openvibe.games', { fetch: e.fetch, approvedOrigins: [NETWORK, 'https://mcp.openvibe.network'], mcpProbes });
        assert.deepEqual(mcpRows(again), ['mcp ok', 'mcp-tools ok']);
        assert.equal(e.posts.length, before, 'the third host, trusting alike, reuses the first answer');
    }

    // Each host's own endpoint is its own probe.
    {
        const e = estate({ endpoint: (u) => u.origin + '/mcp' });
        await checkHosts(HOSTS, { fetch: e.fetch });
        assert.equal(e.posts.length, 9, 'different servers are each asked');
    }

    // A host that does not advertise MCP, or a run with mcp: false, asks nothing.
    {
        const e = estate();
        await checkHosts(HOSTS, { fetch: e.fetch, approvedOrigins, mcp: false });
        assert.equal(e.posts.length, 0);
    }

    // One Map, another transport: a host whose own fetch may not reach the shared server is not handed the pass
    // that another host's fetch earned. Its probe goes through its own transport.
    {
        const e = estate();
        const mcpProbes = new Map();
        const passed = await checkHost('openvibe.tools', { fetch: e.fetch, approvedOrigins, mcpProbes });
        assert.deepEqual(mcpRows(passed), ['mcp ok', 'mcp-tools ok']);
        const refusing = async (url, opts) => {
            if (new URL(url).origin === NETWORK) throw new Error('this transport is not authorized for the Network server');
            return e.fetch(url, opts);
        };
        const own = await checkHost('openvibe.chat', { fetch: refusing, approvedOrigins, mcpProbes });
        assert.deepEqual(mcpRows(own), ['mcp FAIL', 'mcp-tools FAIL'], 'another transport is probed for itself');
        const before = e.posts.length;
        await checkHost('openvibe.games', { fetch: e.fetch, approvedOrigins, mcpProbes });
        assert.equal(e.posts.length, before, 'the first transport still reuses its answer');
    }

    // One Map, another timeout: a host allowed 5 seconds is not handed a timeout made with 1 millisecond.
    {
        const e = estate({ delay: 15 });
        const mcpProbes = new Map();
        const hurried = await checkHost('openvibe.tools', { fetch: e.fetch, approvedOrigins, mcpProbes, timeoutMs: 1 });
        assert.deepEqual(mcpRows(hurried), ['mcp FAIL', 'mcp-tools FAIL']);
        const afterHurried = e.posts.length;
        const patient = await checkHost('openvibe.chat', { fetch: e.fetch, approvedOrigins, mcpProbes, timeoutMs: 5000 });
        assert.deepEqual(mcpRows(patient), ['mcp ok', 'mcp-tools ok'], 'a longer timeout is probed for itself');
        assert.equal(e.posts.length, afterHurried + 3, 'the first 5000 ms host after the 1 ms one runs its own handshake');
        // second-variant: both variants stay in the Map; neither replaces the other.
        const before = e.posts.length;
        const patientAgain = await checkHost('openvibe.games', { fetch: e.fetch, approvedOrigins, mcpProbes, timeoutMs: 5000 });
        assert.deepEqual(mcpRows(patientAgain), ['mcp ok', 'mcp-tools ok']);
        assert.equal(e.posts.length, before, 'a second 5000 ms host reuses the 5000 ms answer');
        const hurriedAgain = await checkHost('openvibe.network', { fetch: e.fetch, approvedOrigins, mcpProbes, timeoutMs: 1 });
        assert.deepEqual(mcpRows(hurriedAgain), ['mcp FAIL', 'mcp-tools FAIL']);
        assert.equal(e.posts.length, before, 'a second 1 ms host still reuses the first failure');
    }

    // The same with every host at once: a variant still in flight is kept and shared, not only a finished one.
    {
        const e = estate({ delay: 15 });
        const mcpProbes = new Map();
        const reports = await Promise.all([[1, 'openvibe.tools'], [5000, 'openvibe.chat'], [5000, 'openvibe.games'], [1, 'openvibe.network']]
            .map(([timeoutMs, host]) => checkHost(host, { fetch: e.fetch, approvedOrigins, mcpProbes, timeoutMs })));
        assert.deepEqual(reports.map(mcpRows), [['mcp FAIL', 'mcp-tools FAIL'], ['mcp ok', 'mcp-tools ok'],
            ['mcp ok', 'mcp-tools ok'], ['mcp FAIL', 'mcp-tools FAIL']]);
        assert.equal(e.posts.length, 1 + 3, 'one 1 ms attempt and one 5000 ms handshake for four hosts');
    }

    // A bad host anywhere in the list is refused before the run sends anything, not after it spent its requests.
    {
        let sent = 0;
        const e = estate();
        const counting = (url, opts) => { sent++; return e.fetch(url, opts); };
        await assert.rejects(checkHosts([...HOSTS, 'not a host/'], { fetch: counting, approvedOrigins }), /expected a host/);
        assert.equal(sent, 0, 'nothing is fetched for a run that will be refused');
    }

    await assert.rejects(checkHost('openvibe.tools', { fetch: estate().fetch, mcpProbes: {} }), /mcpProbes must be a Map/);
    await assert.rejects(checkHosts('openvibe.tools', { fetch: estate().fetch }), /list of hosts/);
    console.log('agent-check-run: ok');
})().catch((error) => { console.error(error); process.exit(1); });
