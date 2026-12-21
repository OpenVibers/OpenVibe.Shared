'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createAgentLimits } = require('../agent-limits');
const { mount } = require('../agent-layer');
const descriptor = { home: 'https://fixture.example', forAgents: false };
const html = '<html><head><title>Fixture</title></head><body><main>Public source</main></body></html>';

async function serve(app, check) {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
        await check(async (path, status, method = 'GET', headers = {}, payload) => {
            const response = await fetch('http://127.0.0.1:' + server.address().port + path, { method, headers, body: payload });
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
    let nativeWrites = 0;
    let loopback = 0;
    let classifyCalls = 0;
    const seen = new Set();
    router.use((req, _res, next) => {
        if (req.headers['x-ov-twin']) loopback++;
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
            if (query.get('view') === 'ordinary' || requestedPath === '/editor.md' || path === '/ordinary-feed') return false;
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
    // Mount these after the agent layer so coming through this stack is observable.
    router.get('/editor.md', (_req, res) => res.type('text/markdown').send('# Native document'));
    router.get('/ordinary-feed', (_req, res) => res.type('application/atom+xml').send('<feed>Native content</feed>'));
    router.post(['/public', '/public.md'], (req, res) => {
        assert.equal(req.query.view, 'ordinary');
        nativeWrites++;
        res.status(201).json({ path: req.path, format: req.query.format || null });
    });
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
        const checkNative = async () => {
            const before = { work, loopback, nativeWrites, buckets: [...limit.buckets].map(([key, value]) => [key, value.bytes]) };
            const writes = [
                ['/public.md?view=ordinary&a=1&b=2&c=3', {}, '/public.md', null],
                ['/public?format=markdown&view=ordinary&a=1&b=2&c=3', {}, '/public', 'markdown'],
                ['/public?view=ordinary&a=1&b=2&c=3', { Accept: 'text/markdown' }, '/public', null],
            ];
            for (const [url, headers, path, format] of writes) {
                const answer = await call(url, 201, 'POST', headers);
                assert.deepEqual(JSON.parse(answer.body), { path, format }, 'preserve the native method, path and query');
                assert.equal(answer.headers.get('allow'), null);
            }
            const doc = await call('/editor.md?a=1&b=2&c=3&d=4', 200);
            assert.equal(doc.body, '# Native document');
            for (const [url, headers] of [
                ['/ordinary-feed?format=markdown&a=1&b=2&c=3&d=4', {}],
                ['/ordinary-feed?a=1&b=2&c=3&d=4', { Accept: 'text/markdown' }],
            ]) {
                const feed = await call(url, 200, 'GET', headers);
                assert.match(feed.headers.get('content-type'), /^application\/atom\+xml/);
            }
            assert.equal(nativeWrites - before.nativeWrites, 3);
            assert.equal(work, before.work, 'explicit false does not run custom or automatic page rendering');
            assert.equal(loopback, before.loopback, 'explicit false does not probe a native route by HTTP');
            assert.deepEqual([...limit.buckets].map(([key, value]) => [key, value.bytes]), before.buckets);
        };
        await checkNative();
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
        await checkNative();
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

async function writeMatrix() {
    const failures = [];
    const authored = 'ordinary authored Markdown';
    for (const mode of ['auto', 'custom']) {
        for (const classification of ['absent', null, false, true, 'failed']) {
            const app = express();
            const limit = createAgentLimits({ anonymousBytes: 1, maxParams: 1 });
            let renders = 0, probes = 0, writes = 0;
            app.use((req, _res, next) => {
                if (req.headers['x-ov-twin']) probes++;
                next();
            });
            app.use(limit);
            app.use(express.text());
            mount(app, {
                descriptor,
                ...(classification === 'absent' ? {} : {
                    async classifyTwin(_path, { query }) {
                        if (query.has('seed')) return true;
                        if (classification === 'failed') throw new Error('fixture eligibility lookup unavailable');
                        return classification;
                    },
                }),
                ...(mode === 'custom' ? {
                    auto: false,
                    render(path) {
                        if (path !== '/authoring') return null;
                        renders++;
                        return { html };
                    },
                } : {}),
            });
            app.get('/authoring', (_req, res) => {
                renders++;
                res.set('Cache-Control', 'public').type('html').send(html);
            });
            app.post(['/authoring.md', '/authoring'], (req, res) => {
                writes++;
                res.status(201).json({ path: req.path, format: req.query.format || null, accept: req.headers.accept, body: req.body });
            });
            app.use((_error, _req, res, _next) => res.status(500).send('fixture classifier error'));
            const selectors = [
                ['/authoring.md?x=1&y=2', {}, '/authoring.md', null],
                ['/authoring?format=markdown&x=1&y=2', {}, '/authoring', 'markdown'],
                ['/authoring?x=1&y=2', { Accept: 'text/markdown' }, '/authoring', null],
            ];
            await serve(app, async request => {
                for (const spent of [false, true]) {
                    if (spent) await request('/authoring.md?seed=1', 200);
                    const charged = [...limit.buckets].map(([key, value]) => [key, value.bytes]);
                    assert.equal(charged.length, Number(spent));
                    for (const [url, headers, path, format] of selectors) {
                        const description = mode + ' ' + classification + ' ' + (spent ? 'exhausted' : 'fresh') + ' ' + url;
                        const before = { renders, probes, writes };
                        try {
                            const confirmed = classification === true;
                            const reply = await request(url, confirmed ? 405 : 201, 'POST', { 'Content-Type': 'text/plain', ...headers }, authored);
                            assert.equal(reply.headers.get('allow'), confirmed ? 'GET, HEAD' : null);
                            if (!confirmed) {
                                const body = JSON.parse(reply.body);
                                assert.equal(body.path, path);
                                assert.equal(body.format, format);
                                assert.equal(body.body, authored);
                                if (headers.Accept) assert.equal(body.accept, headers.Accept);
                            }
                            assert.equal(writes - before.writes, confirmed ? 0 : 1);
                        } catch (error) { failures.push(description + ': ' + error.message); }
                        for (const [activity, count] of [['rendered', renders - before.renders], ['probed', probes - before.probes]]) {
                            if (count) failures.push(description + ': ' + activity + ' ' + count + ' times');
                        }
                        assert.deepEqual([...limit.buckets].map(([key, value]) => [key, value.bytes]), charged,
                            description + ': no twin charge for a write');
                    }
                }
            });
        }
    }
    assert.equal(failures.length, 0, failures.join('\n'));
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

async function disconnect(mode) {
    const app = express();
    const limit = createAgentLimits({ anonymousBytes: 1 });
    let rendering = 0, loopback = 0, native = 0, errors = 0, current;
    app.use((req, res, next) => {
        if (req.headers['x-ov-twin']) loopback++;
        if (current && req.headers['x-fixture-disconnect'] === 'yes') res.once('close', current.closed);
        next();
    });
    app.use(limit);
    mount(app, {
        descriptor,
        classifyTwin(path) {
            if (path !== '/cancel') return null;
            current.entered();
            return current.classification;
        },
        ...(mode === 'custom' ? {
            auto: false,
            render(path) {
                if (path !== '/cancel') return null;
                rendering++;
                return { html };
            },
        } : {}),
    });
    app.get('/cancel', (req, res) => {
        if (req.headers['x-ov-twin']) rendering++;
        else native++;
        res.set('Cache-Control', 'public').type('html').send(html);
    });
    app.post(['/cancel', '/cancel.md'], (_req, res) => { native++; res.status(201).end(); });
    app.use((_error, _req, res, _next) => { errors++; res.status(500).end(); });
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    try {
        const open = 'http://127.0.0.1:' + server.address().port;
        for (const spent of [false, true]) {
            if (spent) {
                current = { entered() {}, classification: true };
                const seed = await fetch(open + '/cancel.md');
                assert.equal(seed.status, 200);
                assert.ok(await seed.text());
                assert.equal(limit.buckets.size, 1);
            }
            const buckets = [...limit.buckets].map(([key, value]) => [key, value.bytes]);
            const before = { rendering, loopback, native, errors };
            const selectors = [['/cancel.md', {}], ['/cancel?format=markdown', {}], ['/cancel', { Accept: 'text/markdown' }]];
            for (const [path, headers] of selectors) {
                for (const method of ['GET', 'POST']) {
                    for (const decision of [true, false, null, new Error('synthetic classifier failure')]) {
                        let entered, closed, resolve, reject;
                        const inClassifier = new Promise(r => { entered = r; });
                        const serverClosed = new Promise(r => { closed = r; });
                        const classification = new Promise((yes, no) => { resolve = yes; reject = no; });
                        current = { entered, closed, classification };
                        const req = http.request(open + path, {
                            method, headers: { ...headers, 'x-fixture-disconnect': 'yes' }, agent: false,
                        });
                        req.on('error', () => {}); // The test deliberately closes the ordinary client socket.
                        req.end();
                        await inClassifier;
                        req.destroy();
                        await serverClosed;
                        if (decision instanceof Error) reject(decision); else resolve(decision);
                        await new Promise(r => setImmediate(r));
                        assert.deepEqual({ rendering, loopback, native, errors }, before,
                            mode + ' ' + method + ' ' + path + ' closed client: no rendering, probing, native fallback or error handler');
                        assert.deepEqual([...limit.buckets].map(([key, value]) => [key, value.bytes]), buckets,
                            'closed client does not allocate or charge a bucket');
                    }
                }
            }
        }
    } finally { await new Promise(resolve => server.close(resolve)); }
}

(async () => {
    const only = process.argv[2];
    if (only === 'writes') { await writeMatrix(); return; }
    if (only !== 'disconnect') {
        await writeMatrix();
        await beforeRender('custom');
        await beforeRender('auto');
        await recheck();
    }
    if (only !== 'native') {
        await disconnect('custom');
        await disconnect('auto');
    }
    console.log('agent-limits preflight: named/query/Accept, custom and automatic rendering, native reads and writes, send-time recheck and disconnected classifiers passed');
})().catch(err => { console.error(err); process.exitCode = 1; });
