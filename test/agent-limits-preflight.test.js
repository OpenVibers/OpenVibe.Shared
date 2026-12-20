'use strict';
const assert = require('node:assert/strict');
const express = require('express');
const { createAgentLimits } = require('../agent-limits');
const { mount } = require('../agent-layer');
const descriptor = { home: 'https://fixture.example', forAgents: false };
const html = '<html><head><title>Fixture</title></head><body><main>Public source</main></body></html>';

async function serve(app, check) {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
        await check(async (path, status, method = 'GET', headers = {}) => {
            const response = await fetch('http://127.0.0.1:' + server.address().port + path, { method, headers });
            const body = await response.text();
            assert.equal(response.status, status, method + ' ' + path + ': ' + body);
            return { body, headers: response.headers };
        });
    } finally { await new Promise(resolve => server.close(resolve)); }
}

async function beforeRender(mode) {
    const app = express();
    const router = express.Router();
    const prefix = mode === 'custom' ? '/fixture' : '';
    const limit = createAgentLimits({ anonymousBytes: 1, maxParams: 3 });
    let work = 0;
    let classifyCalls = 0;
    const seen = new Set();
    router.use((req, _res, next) => {
        if (req.headers['x-fixture-subject'] === 'yes') req.viewer = { subject: 'fixture-subject' };
        next();
    });
    router.use(limit);
    const native = () => {
        router.get('/author.md', (_req, res) => res.type('text/markdown').send('# Authored'));
        router.get('/timeline', (_req, res) => res.type('application/atom+xml').send('<feed>Native timeline</feed>'));
    };
    if (mode === 'custom') native();
    mount(router, {
        descriptor,
        classifyTwin(path, { query, requestedPath, named, method }) {
            classifyCalls++;
            assert.ok(!query.has('format'));
            if (path === '/form') return method === 'GET' || method === 'HEAD';
            if (path !== '/public' || query.get('view') === 'native') return null;
            seen.add([requestedPath, named].join(':'));
            return Promise.resolve(true);
        },
        ...(mode === 'custom' ? {
            auto: false,
            render(path, { query }) {
                if (path === '/form') return { html };
                if (path !== '/public' || query.get('view') === 'native') return null;
                work++;
                return { html };
            },
        } : {}),
    });
    if (mode === 'auto') native();
    router.post('/form', (_req, res) => res.type('html').send('<main>Form answer</main>'));
    router.get('/form', (_req, res) => res.set('Cache-Control', 'public').type('html').send(html));
    router.options('/public', (_req, res) => res.status(204).end());
    router.get('/public', (req, res) => {
        if (req.query.view === 'native') return res.type('application/atom+xml').send('<feed>Native variant</feed>');
        work++;
        return res.set('Cache-Control', 'public').type('html').send(html);
    });
    app.use(prefix || '/', router);
    const selectors = [
        ['/public.md', {}], ['/public?format=markdown', {}], ['/public', { Accept: 'text/markdown' }],
    ];
    const over = '/public.md?a=1&b=2&c=3&d=4';
    const bucket = (id) => JSON.stringify(['twin:' + prefix + '/public', id]);
    await serve(app, async request => {
        const call = (path, ...args) => request(prefix + path, ...args);
        const rounds = async (spent) => {
            for (const [path, headers] of selectors) {
                const before = work;
                for (const method of ['POST', 'QUERY']) {
                    const denied = await call(path, 405, method, headers);
                    assert.equal(denied.headers.get('allow'), 'GET, HEAD');
                    assert.equal(work, before, mode + ' method refusal skipped rendering');
                }
                for (const method of ['GET', 'HEAD']) {
                    const excess = path.includes('?') ? path + '&' + over.split('?')[1] : path + '?' + over.split('?')[1];
                    await call(excess, 400, method, headers);
                    assert.equal(work, before, mode + ' parameter refusal skipped rendering');
                    if (spent) {
                        const denied = await call(path, 429, method, headers);
                        assert.ok(Number(denied.headers.get('retry-after')) > 0);
                        assert.equal(denied.headers.get('cache-control'), 'no-store');
                        assert.equal(work, before, mode + ' quota refusal skipped rendering');
                    }
                }
                if (!spent) {
                    const head = await call(path, 200, 'HEAD', headers);
                    assert.equal(head.body, '');
                    assert.match(head.headers.get('content-type'), /^text\/markdown/);
                    assert.ok(work > before, mode + ' accepted HEAD rendered');
                    assert.equal(limit.buckets.size, 0, 'HEAD and refusals never allocate a bucket');
                }
            }
        };
        await rounds(false);
        const served = await call('/public.md', 200);
        assert.match(served.body, /Public source/);
        const bytes = Buffer.byteLength(served.body);
        assert.equal(limit.buckets.get(bucket('ip:127.0.0.1'))?.bytes, bytes);
        await rounds(true);
        assert.deepEqual([...seen].sort(), ['/public.md:true', '/public:false', '/public:true']);
        const calls = classifyCalls;
        await call('/public?format=markdown', 204, 'OPTIONS', { Accept:'text/markdown' });
        assert.equal(classifyCalls, calls);
        const md = await call('/author.md?a=1&b=2&c=3&d=4', 200);
        assert.equal(md.body, '# Authored');
        const form = await call('/form?a=1&b=2&c=3&d=4', 200, 'POST', { Accept:'text/markdown' });
        assert.match(form.body, /Form answer/);
        const feed = await call('/timeline?a=1&b=2&c=3&d=4', 200, 'GET', { Accept:'text/markdown' });
        assert.match(feed.headers.get('content-type'), /^application\/atom\+xml/);
        const variant = await call('/public?view=native&a=1&b=2&c=3&d=4', 200, 'GET', { Accept:'text/markdown' });
        assert.match(variant.headers.get('content-type'), /^application\/atom\+xml/);
        assert.equal(limit.buckets.size, 1);
        assert.equal(limit.buckets.get(bucket('ip:127.0.0.1'))?.bytes, bytes, 'only the accepted body is charged, exactly once');
        const subject = await call('/public.md', 200, 'GET', { 'x-fixture-subject':'yes' });
        assert.equal(limit.buckets.get(bucket('subject:fixture-subject'))?.bytes, Buffer.byteLength(subject.body));
    });
}

async function recheck() {
    const app = express();
    const limit = createAgentLimits({ anonymousBytes: 1 });
    let started, finish;
    const entered = new Promise(resolve => { started = resolve; });
    const waiting = new Promise(resolve => { finish = resolve; });
    app.use(limit);
    mount(app, {
        descriptor, auto: false, classifyTwin: () => true,
        async render(path, { query }) {
            if (path === '/gone') return null;
            if (query.has('hold')) { started(); await waiting; }
            return { html };
        },
    });
    await serve(app, async request => {
        await request('/gone.md', 404);
        assert.equal(limit.buckets.size, 0);
        const pending = request('/race.md?hold', 429);
        try {
            await Promise.race([entered, pending.then(() => { throw new Error('renderer never started'); })]);
            const first = await request('/race.md', 200);
            assert.equal(limit.buckets.values().next().value.bytes, Buffer.byteLength(first.body));
        } finally { finish(); }
        const denied = await pending;
        assert.ok(Number(denied.headers.get('retry-after')) > 0);
    });
}

(async () => {
    await beforeRender('custom');
    await beforeRender('auto');
    await recheck();
    console.log('agent-limits preflight: custom and automatic selectors, zero-work refusals, native fallbacks and send-time recheck passed');
})().catch(err => { console.error(err); process.exitCode = 1; });
