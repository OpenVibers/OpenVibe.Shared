'use strict';
// Every public page has a Markdown twin (4.368.0), made from the page itself when the site did not list it: openvibe.trade's pages
// named 21,000 twins in nine days that answered 404 (2026-12-06). What is private never gets one, and no session is ever passed on.
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../agent-layer');
const descriptor = { id: 'example', name: 'Example', home: 'https://example.com/' };
const page = (title, body = '') => `<!doctype html><html><head><title>${title}</title></head><body><nav>menu</nav><main><h1>${title}</h1><p>Hello ${body}</p></main></body></html>`;
const seen = [];
const app = express();
agent.mount(app, { descriptor, render: (path) => (path === '/listed' ? { html: page('Listed') } : null) });
app.use((req, res, next) => { seen.push({ path: req.path, cookie: req.headers.cookie, auth: req.headers.authorization, from: req.headers['x-forwarded-for'], twin: req.headers['x-ov-twin'] }); next(); });
const pub = (res, html) => res.set('Cache-Control', 'public, max-age=60').type('html').send(html);
app.get('/p/:id', (req, res) => pub(res, page(`Person ${req.params.id}`, req.headers.cookie ? 'SIGNED IN' : 'visitor')));
let open = 0; let most = 0;
app.get('/slow/:id', (req, res) => { open += 1; most = Math.max(most, open); setTimeout(() => { open -= 1; pub(res, page(`Slow ${req.params.id}`)); }, 60); });
app.get('/mine', (_req, res) => res.set('Cache-Control', 'private, no-store').type('html').send(page('Only mine')));
app.get('/unsaid', (_req, res) => res.type('html').send(page('Says nothing about caching')));
app.get('/api/people', (_req, res) => pub(res, page('An API page')));
app.get('/internal/state', (_req, res) => pub(res, page('SECRET STATE')));
app.get('/data', (_req, res) => res.set('Cache-Control', 'public').json({ a: 1 }));
app.get('/old/:id', (req, res) => res.redirect(301, `/p/${req.params.id}`));
app.get('/away', (_req, res) => res.redirect(302, 'https://elsewhere.example/x'));
const robots = (title, content) => page(title).replace('</head>', `<meta name="robots" content="${content}"></head>`);
app.get('/open', (_req, res) => res.set('Cache-Control', 'private, no-store').type('html').send(robots('Open to search', 'index, follow')));
app.get('/closed', (_req, res) => res.set('Cache-Control', 'private, no-store').type('html').send(robots('Closed to search', 'noindex, nofollow')));
app.get('/hushed', (_req, res) => res.set('Cache-Control', 'private').set('X-Robots-Tag', 'noindex').type('html').send(robots('Hushed', 'index, follow')));
app.get('/account', (_req, res) => res.redirect(303, '/auth/login?next=%2Faccount'));
app.get('/members', (_req, res) => res.redirect(302, 'https://openvibe.network/login?next=x'));
app.get('/sister', (_req, res) => res.redirect(301, 'https://openvibe.chat/vibe?a=1'));
app.get('/file', (_req, res) => res.redirect(301, 'https://openvibe.report/data.json'));
app.get('/gone', (_req, res) => res.status(410).set('Cache-Control', 'public').type('html').send(page('Gone')));
app.get('/', (_req, res) => pub(res, page('Home')));
app.use((_req, res) => res.status(404).type('html').send(page('No such page')));

(async () => {
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const get = (path, headers = {}) => fetch(base + path, { headers, redirect: 'manual' });
    try {
        for (const [path, title] of [['/p/7.md', 'Person 7'], ['/p/7?format=markdown', 'Person 7'], ['/index.md', 'Home'], ['/listed.md', 'Listed']]) {
            const res = await get(path); const text = await res.text();
            assert.equal(res.status, 200, path); assert.match(res.headers.get('content-type'), /^text\/markdown/);
            assert.ok(text.includes(`# ${title}`) && !text.includes('menu'), `${path} is the page's content`);
            assert.match(res.headers.get('link'), /rel="canonical"/, 'the page itself is the one to index');
            assert.ok(Number(res.headers.get('x-markdown-tokens')) > 5); assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
        }
        // asked for by Accept on the page's own address: the same text, kept out of shared caches
        const byAccept = await get('/p/7', { accept: 'text/markdown, text/html;q=0.8' });
        assert.match(byAccept.headers.get('content-type'), /^text\/markdown/); assert.match(byAccept.headers.get('cache-control'), /^private/); assert.match(byAccept.headers.get('vary'), /Accept/);
        // a browser still gets the page
        assert.match((await get('/p/7', { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' })).headers.get('content-type'), /^text\/html/);

        // nobody's session is passed on, and the reader's own address is
        seen.length = 0;
        const signedIn = await (await get('/p/9.md', { cookie: 'session=abc', authorization: 'Bearer t', 'x-forwarded-for': '203.0.113.9' })).text();
        assert.ok(signedIn.includes('visitor') && !signedIn.includes('SIGNED IN'), 'a twin is what a visitor sees');
        assert.deepEqual(seen.at(-1), { path: '/p/9', cookie: undefined, auth: undefined, from: '203.0.113.9', twin: '1' });

        // private, unsaid, machine and non-HTML pages have no twin
        for (const path of ['/mine.md', '/unsaid.md', '/api/people.md', '/internal/state.md', '/data.md', '/nope.md']) {
            const res = await get(path); const text = await res.text();
            assert.equal(res.status, 404, path); assert.ok(!/SECRET|Only mine|API page|caching/.test(text), `${path} says nothing`);
        }
        seen.length = 0; await get('/internal/state.md'); assert.equal(seen.length, 0, 'an internal path is never even asked');

        // thirty readers at once: every one gets its page, four are read at a time, and nobody is told that it does not exist
        const many = await Promise.all(Array.from({ length: 30 }, (_, i) => get(`/slow/${i}.md`).then(async (r) => [r.status, (await r.text()).includes(`Slow ${i}`)])));
        assert.ok(many.every(([status, own]) => status === 200 && own), `all thirty are answered: ${JSON.stringify(many.filter((m) => m[0] !== 200).slice(0, 3))}`);
        assert.ok(most <= 4 && most >= 2, `at most four at once (${most})`);
        // a line that is full says come back, never 404
        const crowd = await Promise.all(Array.from({ length: 90 }, (_, i) => get(`/slow/${i}.md`).then((r) => [r.status, r.headers.get('retry-after')])));
        assert.deepEqual([...new Set(crowd.map((c) => c[0]))].sort(), [200, 503]);
        assert.ok(crowd.filter((c) => c[0] === 503).every((c) => Number(c[1]) > 0), 'a 503 says when to come back');

        // a page that says "index" is public however it is cached; its twin is kept private too. "noindex", in the page or the header, has none
        const open = await get('/open.md'); assert.equal(open.status, 200); assert.match(open.headers.get('cache-control'), /^private/); assert.ok((await open.text()).includes('# Open to search'));
        for (const path of ['/closed.md', '/hushed.md']) { const res = await get(path); assert.equal(res.status, 404, path); assert.ok(!/Closed|Hushed/.test(await res.text())); }

        // a moved page moves its twin; a page that is gone says so
        const moved = await get('/old/7.md'); assert.equal(moved.status, 301); assert.equal(moved.headers.get('location'), '/p/7.md');
        assert.equal((await get('/away.md')).headers.get('location'), 'https://elsewhere.example/x');
        assert.equal((await get('/gone.md')).status, 410);
        // a page that asks for a sign-in has no public page, so no twin; one that moved to a sister site moves its twin there
        for (const path of ['/account.md', '/members.md']) assert.equal((await get(path)).status, 404, `${path}: no crawler is sent to a sign-in`);
        assert.equal((await get('/sister.md')).headers.get('location'), 'https://openvibe.chat/vibe.md?a=1');
        assert.equal((await get('/file.md')).headers.get('location'), 'https://openvibe.report/data.json');

        // a second visit to an unchanged twin costs nothing
        const tag = (await get('/p/7.md')).headers.get('etag');
        const http = require('node:http');
        const again = await new Promise((ok) => http.get(`${base}/p/7.md`, { headers: { 'if-none-match': tag } }, (r) => { let n = 0; r.on('data', (c) => { n += c.length; }); r.on('end', () => ok([r.statusCode, n])); }));
        assert.deepEqual(again, [304, 0]);
    } finally { server.close(); }
    console.log('agent-layer auto: every public page has a twin, private and machine pages none, no session passed on');
})().catch((e) => { console.error(e); process.exit(1); });
