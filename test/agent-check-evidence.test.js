'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { checkHost, PROBE_PATH } = require('../agent-check');
const { agentManifest, markdownTwin } = require('../agent-layer');
const seo = require('../seo');

const origin = 'https://site.example';
const main = '<main><h1>Fixture home</h1><p>Browse the public catalog.</p></main>';
const page = (content = main, canonical = origin + '/', title = 'Fixture home') =>
    '<!doctype html><html><head><title>' + title + '</title>' +
    (canonical == null ? '' : '<link rel="canonical" href="' + canonical + '">') +
    '</head><body><nav><a href="/sign-in">Sign in</a></nav>' + content + '</body></html>';
const manifest = agentManifest({ name: 'Fixture', home: origin + '/', docs: '/developers' });
const llms = seo.llmsTxt({ name: 'Fixture', summary: 'Browse the public catalog.', base: origin, agents: false,
    sections: [{ title: 'Pages', links: [{ title: 'Home', url: '/' }] }] });
const reply = (body, type = 'text/plain', status = 200, headers = {}) =>
    ({ status, headers: { 'Content-Type': type, ...headers }, text: async () => body });
const json = value => reply(JSON.stringify(value), 'application/json');
const normalSitemap = seo.sitemapXml([{ loc: origin + '/?a=1&b=2', alternates: [{ hreflang: 'en', href: origin + '/' }] }]);
const init = { protocolVersion: '2025-03-26', serverInfo: { name: 'Café fixture', version: '1' }, capabilities: { tools: {} } };
const listed = { tools: [{ name: 'catalog-summary', inputSchema: { type: 'object' } }] };
const result = (id, value) => ({ jsonrpc: '2.0', id, result: value });
const ordinaryTwin = () => markdownTwin({ html: page(), canonical: origin + '/' });

function fixture({ documents, rpc, mcp = false } = {}) {
    const calls = [];
    const fetch = async (address, options) => {
        const url = new URL(address);
        const headers = options.headers || {};
        const post = options.method === 'POST' ? JSON.parse(options.body) : null;
        calls.push(post?.method || url.pathname);
        if (post) {
            assert.ok(mcp && url.origin === origin && url.pathname === '/mcp');
            assert.ok(['initialize', 'notifications/initialized', 'tools/list'].includes(post.method));
            if (post.method === 'notifications/initialized') return reply('', 'text/plain', 202);
            const payload = post.method === 'initialize' ? init : listed;
            return rpc ? rpc(post, payload) : json(result(post.id, payload));
        }
        if (url.protocol === 'http:') return reply('', 'text/plain', 308, { Location: origin + '/' });
        if (url.pathname === PROBE_PATH) return reply('', 'text/plain', 404);
        const supplied = documents?.(url, headers.accept);
        if (supplied) return supplied;
        if (url.pathname === '/.well-known/mcp.json') return json({ servers: [{ url: origin + '/mcp' }] });
        if (url.pathname === '/.well-known/agent.json') return json(manifest);
        if (url.pathname === '/robots.txt') return reply(seo.robotsTxt({ sitemaps: [origin + '/sitemap.xml'] }));
        if (url.pathname === '/sitemap.xml') return reply(normalSitemap, 'application/xml');
        if (url.pathname === '/llms.txt' || url.pathname === '/llms.txt/') return reply(llms);
        if (url.pathname === '/' && headers.accept === 'text/markdown') return reply(ordinaryTwin(), 'text/markdown');
        return reply(page(), 'text/html');
    };
    return { calls, run: options => checkHost('site.example', { fetch, mcp, timeoutMs: 200, ...options }) };
}

test('real Shared emitter representations qualify and ordinary sign-in navigation remains allowed', async () => {
    const f = fixture({ mcp: true });
    assert.deepEqual((await f.run()).missing, []);
    assert.deepEqual(f.calls.filter(c => !c.startsWith('/')), ['initialize', 'notifications/initialized', 'tools/list']);
    for (const [path, body] of [
        ['/sitemap.xml', reply(seo.sitemapIndexXml([{ loc: origin + '/index.xml' }]), 'text/xml')],
        ['/sitemap.xml', reply(seo.sitemapXml([]), 'application/xml')],
        ['/.well-known/agent.json', json({ name: 'Fixture', docs: '/developers' })],
        ['/.well-known/agent.json', reply(JSON.stringify(manifest), 'application/vnd.example+json')],
    ]) assert.deepEqual((await fixture({ documents: url => url.pathname === path && body }).run()).missing, []);
});

test('home and UTM require the canonical public page, not a shared sign-in/maintenance shell', async () => {
    const mistakenHome = [
        ['shared sign-in shell', page('<main><h1>Sign in</h1><form><input type="password"></form></main>')],
        ['maintenance shell', page('<main><h1>We’ll be right back</h1><p>Scheduled maintenance is in progress.</p></main>')],
        ['same branded heading with maintenance copy', page('<main><h1>Fixture home</h1><p>This site is temporarily unavailable.</p></main>')],
        ['missing canonical', page(main, null)],
        ['canonical elsewhere', page(main, origin + '/sign-in')],
        ['nonindexable shell', page().replace('</head>', '<meta name="robots" content="noindex, nofollow"></head>')],
    ];
    for (const [label, html] of mistakenHome) {
        const report = await fixture({ documents: (url, accept) => url.pathname === '/' && accept !== 'text/markdown' && reply(html, 'text/html') }).run();
        for (const name of ['https', 'utm', 'markdown']) assert.ok(report.missing.includes(name), label + ': ' + name);
    }
    const changed = await fixture({ documents: url => url.search && reply(page(main.replace('Browse', 'Explore')), 'text/html') }).run();
    assert.ok(!changed.missing.includes('utm'), 'normal changing copy on the same canonical home still qualifies');
    const utmGate = await fixture({ documents: url => url.search && reply(page('<main><h1>Sign in</h1><p>Continue to the member area.</p></main>'), 'text/html') }).run();
    assert.deepEqual(utmGate.missing, ['utm']);
});

test('sitemap uses a complete XML sitemap or index, not XML-looking strings', async () => {
    const ns = ' xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
    for (const value of [
        '<urlset' + ns + '><url><loc>' + origin + '/</loc></urlset>',
        '<urlset' + ns + '><!-- closed comment -->',
        '<doc><!-- <urlset/> --></doc>',
        '<urlset' + ns + '><unexpected/></urlset>',
        '<sitemapindex' + ns + '><sitemap><lastmod>2026-12-20</lastmod></sitemap></sitemapindex>',
        '<urlset' + ns + '><url><loc>/relative-only</loc></url></urlset>',
        '<urlset' + ns + '><url><loc>https:site.example/</loc></url></urlset>',
        '<urlset' + ns + '/><urlset' + ns + '/>',
        '<urlset xmlns="urn:wrong:sitemap"/>',
    ]) {
        const report = await fixture({ documents: url => url.pathname === '/sitemap.xml' && reply(value, 'application/xml') }).run();
        assert.deepEqual(report.missing, ['sitemap'], value);
    }
});

test('agent JSON contains an identity and usable discovery metadata', async () => {
    for (const value of [
        { status: 'ok' }, { name: 'Fixture' }, { name: 'Fixture', home: origin + '/' }, { name: 'Fixture', docs: [] },
        { ...manifest, home: origin + '/maintenance' },
        { name: 'Fixture', docs: 'https://other.example/developers' },
    ]) {
        const report = await fixture({ documents: url => url.pathname === '/.well-known/agent.json' && json(value) }).run();
        assert.deepEqual(report.missing, ['agent-json'], JSON.stringify(value));
    }
    const wrongType = await fixture({ documents: url => url.pathname === '/.well-known/agent.json' && reply(JSON.stringify(manifest)) }).run();
    assert.deepEqual(wrongType.missing, ['agent-json']);
});

test('maintenance markdown cannot count as llms.txt or as a canonical home twin', async () => {
    const maintenance = '# Scheduled maintenance\n\n> This site is temporarily unavailable.\n\n## Status\n\n- [Status](/status)';
    for (const value of [maintenance, maintenance.replace('# Scheduled maintenance', '# Fixture'), '# Fixture']) {
        const llmsWrong = await fixture({ documents: url => url.pathname.startsWith('/llms.txt') && reply(value) }).run();
        assert.deepEqual(llmsWrong.missing, ['llms', 'trailing-slash']);
    }
    for (const [body, headers] of [
        [maintenance],
        ['# Fixture home'],
        ['# Site status\n\nThe deployment is in progress.'],
        [ordinaryTwin().replace('canonical: "' + origin + '/"', 'canonical: "' + origin + '/different"')],
        [ordinaryTwin(), { Link: '<' + origin + '/different>; rel="canonical"' }],
    ]) {
        const report = await fixture({ documents: (url, accept) => url.pathname === '/' && accept === 'text/markdown' && reply(body, 'text/markdown', 200, headers) }).run();
        assert.deepEqual(report.missing, ['markdown'], body);
    }
    const manual = await fixture({ documents: (url, accept) => url.pathname === '/' && accept === 'text/markdown' &&
        reply('# Fixture home\n\nBrowse the public catalog.', 'text/markdown') }).run();
    assert.deepEqual(manual.missing, []);
});

test('SSE matches only responses in complete single events and batches, before EOF', async () => {
    const enc = new TextEncoder();
    const notice = { jsonrpc: '2.0', method: 'notifications/progress', params: { progress: 1 } };
    const event = (value, eol) => 'event: message' + eol + JSON.stringify(value, null, 2).split('\n').map(line => 'data: ' + line).join(eol) + eol + eol;
    for (const kind of ['single with ping before response', 'batch with ping before response', 'batch without ping']) {
        let closed = 0;
        const f = fixture({ mcp: true, rpc: ({ id }, value) => {
            const ping = { jsonrpc: '2.0', id, method: 'ping' };
            const eol = id === 1 ? '\r\n' : '\r';
            const message = result(id, value);
            const text = ': transport open' + eol + eol + (kind.startsWith('single')
                ? event(ping, eol) + event(notice, eol) + event(result(99, {}), eol) + event(message, eol)
                : event([notice, result(99, {}), ...(kind.endsWith('before response') ? [ping] : []), message], eol));
            const bytes = enc.encode(text);
            const split = bytes.indexOf(195) + 1 || bytes.length - 2;
            return new Response(new ReadableStream({
                start(c) {
                    c.enqueue(bytes.subarray(0, split));
                    c.enqueue(bytes.subarray(split, -1));
                    c.enqueue(bytes.subarray(-1));
                },
                cancel() { closed++; },
            }), { headers: { 'Content-Type': 'text/event-stream' } });
        } });
        assert.deepEqual((await f.run()).missing, [], kind);
        assert.equal(closed, 2, kind + ' cancels both streams without EOF');
        assert.deepEqual(f.calls.filter(c => !c.startsWith('/')), ['initialize', 'notifications/initialized', 'tools/list']);
    }
});

test('wrong-id, request-only, incomplete and error SSE never earn credit', async () => {
    const events = [
        id => 'data: ' + JSON.stringify([result(99, {}), { jsonrpc: '2.0', id, method: 'ping' }]) + '\n\n',
        id => 'data: ' + JSON.stringify([result(id, init)]) + '\n',
        id => 'data: ' + JSON.stringify([{ jsonrpc: '2.0', id, error: { code: -32603, message: 'Fixture refused' } }]) + '\n\n',
    ];
    for (const create of events) {
        const f = fixture({ mcp: true, rpc: ({ id }) => reply(create(id), 'text/event-stream') });
        assert.deepEqual((await f.run()).missing, ['mcp', 'mcp-tools']);
        assert.deepEqual(f.calls.filter(c => !c.startsWith('/')), ['initialize']);
    }
});
