'use strict';
// A page sets the no-training signals per person (the owner, 12-23): a person who turned off "Use my public posts for AI
// training" has a Markdown copy that says ai-train=no, and HTML with X-Robots-Tag and robots meta "noai, noimageai".
// A page that says nothing keeps the site's default (yes); one whose lookup failed (train: undefined) says no.
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../agent-layer');
const seo = require('../seo');
const shell = require('../shell');

const YES = 'search=yes, ai-input=yes, ai-train=yes';
const NO = 'search=yes, ai-input=yes, ai-train=no';
const descriptor = { id: 'example', name: 'Example', home: 'https://example.com/' };
const page = (title, head = '') => `<!doctype html><html><head><title>${title}</title>${head}</head><body><main><h1>${title}</h1><p>Hello</p></main></body></html>`;
const people = { ann: true, bob: false };
const app = express();
// A site that says no itself, before it renders: the header is set by a route ahead of the layer.
app.use((req, res, next) => { if (/^\/guarded(\.md)?$/.test(req.path)) agent.noTraining(res); next(); });
agent.mount(app, {
    descriptor,
    render: async (path) => {
        const m = path.match(/^\/@(\w+)$/);
        if (m && m[1] in people) return { html: page(m[1], '<meta name="robots" content="index, follow">'), train: people[m[1]] };
        if (path === '/@failed') return { html: page('failed'), train: undefined };   // the switch could not be read
        if (path === '/@slow') { await new Promise((r) => setTimeout(r, 40)); return { html: page('slow'), train: false }; }
        if (path === '/guarded') return { html: page('guarded') };   // no `train`: the header already said no
        if (path === '/encoded') return { html: page('encoded', '<meta name="robots" content="index,&#32;noai">') };
        if (path === '/encoded-named') return { html: page('encoded named', '<meta name="robots" content="index&comma;&Tab;noai&comma; noimageai">') };
        if (path === '/plain') return { html: page('plain') };
        if (path === '/headless') return { html: '<!doctype html><html><title>headless</title><body><main><p>Hi</p></main></body></html>', train: false };
        if (path === '/framed') return { html: shell.page({ name: 'Example', title: 'Framed', canonical: 'https://example.com/framed', train: false, body: '<main><h1>Framed</h1></main>' }) };
        return null;
    },
});
const pub = (res) => res.set('Cache-Control', 'public, max-age=60').type('html');
app.get('/own/header', (_req, res) => { agent.noTraining(res); pub(res).send(page('By header')); });
app.get('/own/meta', (_req, res) => pub(res).send(page('By meta', `<meta name="robots" content="${seo.noAi('index, follow')}">`)));
app.get('/own/encoded', (_req, res) => pub(res).send(page('Encoded', '<meta name="robots" content="index,&#32;noai">')));
app.get('/own/open', (_req, res) => pub(res).send(page('Open')));

(async () => {
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const get = (path, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers });
    const twin = async (path) => { const res = await get(path); return { res, text: await res.text() }; };
    const frontmatter = (text) => (text.match(/\nsignal: (.*)\n/) || [])[1];
    try {
        // An opted-out person's Markdown copy says no, in the header, the frontmatter and X-Robots-Tag.
        let { res, text } = await twin('/@bob.md');
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-signal'), NO);
        assert.equal(frontmatter(text), NO);
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        // Their HTML page: the header, and the page's own robots meta gets the words once, not a second meta.
        res = await get('/@bob', { accept: 'text/html' }); text = await res.text();
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        assert.equal((text.match(/<meta name="robots"/g) || []).length, 1);
        assert.match(text, /<meta name="robots" content="index, follow, noai, noimageai">/);

        // Someone who left the switch on, and a page that says nothing: yes, as before, and no noai anywhere.
        for (const path of ['/@ann', '/plain']) {
            ({ res, text } = await twin(`${path}.md`));
            assert.equal(res.headers.get('content-signal'), YES, path); assert.equal(frontmatter(text), YES, path);
            assert.equal(res.headers.get('x-robots-tag'), null, path);
            res = await get(path, { accept: 'text/html' }); text = await res.text();
            assert.equal(res.headers.get('x-robots-tag'), null, path); assert.ok(!/noai/.test(text), path);
        }

        // A lookup that failed is not a yes.
        ({ res, text } = await twin('/@failed.md'));
        assert.equal(res.headers.get('content-signal'), NO); assert.equal(frontmatter(text), NO);
        res = await get('/@failed', { accept: 'text/html' }); text = await res.text();
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        assert.match(text, /<meta name="robots" content="noai, noimageai">\n<link rel="alternate" type="text\/markdown"/, 'a page with no robots meta gets one');

        // A page made with shell.page({ train: false }) says no in its meta, so its copy says no without render saying it.
        ({ res, text } = await twin('/framed.md'));
        assert.equal(res.headers.get('content-signal'), NO); assert.equal(frontmatter(text), NO);
        res = await get('/framed', { accept: 'text/html' }); text = await res.text();
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        assert.match(text, /<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, noai, noimageai">/);

        // The twin made from the site's own page (no render for it) reads the page's own header or meta.
        for (const [path, signal] of [['/own/header.md', NO], ['/own/meta.md', NO], ['/own/open.md', YES]]) {
            ({ res, text } = await twin(path));
            assert.equal(res.status, 200, path);
            assert.equal(res.headers.get('content-signal'), signal, path); assert.equal(frontmatter(text), signal, path);
        }

        // The robots meta is HTML: content="index,&#32;noai" says noai, however it is spelled.
        for (const path of ['/encoded', '/encoded-named', '/own/encoded']) {
            ({ res, text } = await twin(`${path}.md`));
            assert.equal(res.headers.get('content-signal'), NO, path); assert.equal(frontmatter(text), NO, path);
        }
        res = await get('/encoded', { accept: 'text/html' }); text = await res.text();
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        assert.match(text, /<meta name="robots" content="index,&#32;noai, noimageai">/, 'only what is missing is added');
        res = await get('/encoded-named', { accept: 'text/html' }); text = await res.text();
        assert.match(text, /<meta name="robots" content="index&comma;&Tab;noai&comma; noimageai">/, 'a page that said both keeps its meta as it is');
        assert.equal(agent.saysNoAi('<meta name="robots" content="index,&#32;noai">'), true);
        assert.equal(agent.saysNoAi('<meta name="robots" content="index,&#32;follow">'), false);
        assert.equal(agent.noTrainingMeta('<head><meta name="robots" content="index,&#x20;noai,&#32;noimageai"></head>'), '<head><meta name="robots" content="index,&#x20;noai,&#32;noimageai"></head>');

        // A route that called noTraining(res) before an explicit render: the twin says no too, not a second answer.
        ({ res, text } = await twin('/guarded.md'));
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        assert.equal(res.headers.get('content-signal'), NO); assert.equal(frontmatter(text), NO);
        res = await get('/guarded', { accept: 'text/html' }); text = await res.text();
        assert.equal(res.headers.get('x-robots-tag'), 'noai, noimageai');
        assert.match(text, /<meta name="robots" content="noai, noimageai">/);

        // Turned off between two visits: the copy kept from the first visit is not confirmed with a 304.
        people.ann = true;
        res = await get('/@ann.md'); await res.text();
        const tag = res.headers.get('etag');
        people.ann = false;
        res = await get('/@ann.md', { 'if-none-match': tag });
        assert.equal(res.status, 200); assert.equal(res.headers.get('content-signal'), NO); assert.equal(frontmatter(await res.text()), NO);
        people.ann = true;

        // Two people asked at once each get their own answer, a slow one included.
        const both = await Promise.all(['/@slow.md', '/@ann.md', '/@bob.md'].map(twin));
        assert.deepEqual(both.map((b) => b.res.headers.get('content-signal')), [NO, YES, NO]);

        // The helpers a site uses on its own pages.
        assert.equal(seo.noAi('noindex, NoAI'), 'noindex, NoAI, noimageai');
        assert.match(seo.headTags({ title: 'x', train: false }), /<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, noai, noimageai">/);
        assert.match(seo.headTags({ title: 'x', robots: 'noindex', train: null }), /<meta name="robots" content="noindex, noai, noimageai">/);
        assert.ok(!/noai/.test(seo.headTags({ title: 'x' })) && !/noai/.test(seo.headTags({ title: 'x', train: true })));
        assert.ok(!/noai/.test(shell.page({ name: 'Example', title: 'Open' })));
        const typed = (o) => require('../seo-types').describe({ type: 'profile', title: 'Bob', answer: 'Bob makes things.', author: { name: 'Bob' }, url: 'https://example.com/@bob', siteName: 'Example', ...o }).head;
        assert.match(typed({ train: false }), /<meta name="robots" content="[^"]*, noai, noimageai">/);
        assert.ok(!/noai/.test(typed({})));
        const headers = {};
        const fake = { getHeader: (k) => headers[k], setHeader: (k, v) => { headers[k] = v; } };
        fake.setHeader('X-Robots-Tag', 'googlebot: noindex');
        agent.noTraining(fake); agent.noTraining(fake);
        assert.deepEqual(headers['X-Robots-Tag'], ['googlebot: noindex', 'noai, noimageai'], 'a bot-scoped value stays scoped, and the words go in once');
        assert.equal(agent.saysNoAi('<meta name="robots-extra" content="noai">'), false);
        assert.equal(agent.saysNoAi('<meta content=\'index, noimageai\' name=robots>'), true);
        // HTML may leave out </head> and <head>: the new meta still goes inside the head, never in front of <!doctype html>
        // (that would put the person's page in quirks mode).
        assert.equal(agent.noTrainingMeta('<!doctype html><html lang="en"><title>t</title><p>hi'),
            '<!doctype html><html lang="en"><meta name="robots" content="noai, noimageai"><title>t</title><p>hi');
        assert.equal(agent.noTrainingMeta('<!doctype html><title>t</title><p>hi'), '<!doctype html><meta name="robots" content="noai, noimageai"><title>t</title><p>hi');
        assert.equal(agent.noTrainingMeta('<!DOCTYPE html><html><head><title>t</title><body>'), '<!DOCTYPE html><html><head><meta name="robots" content="noai, noimageai"><title>t</title><body>');
        res = await get('/headless', { accept: 'text/html' }); text = await res.text();
        assert.ok(text.startsWith('<!doctype html><html><meta name="robots" content="noai, noimageai">'), text.slice(0, 80));
        // The value is kept as the page wrote it: &amp; is not encoded a second time, $& is not a replacement pattern,
        // and its own quotes stay.
        assert.equal(agent.noTrainingMeta('<head><meta name="robots" content="a &amp; b"></head>'), '<head><meta name="robots" content="a &amp; b, noai, noimageai"></head>');
        assert.equal(agent.noTrainingMeta('<head><meta name="robots" content="x$&"></head>'), '<head><meta name="robots" content="x$&, noai, noimageai"></head>');
        assert.equal(agent.noTrainingMeta('<head><meta name=robots content=\'say "no"\'></head>'), '<head><meta name=robots content=\'say "no", noai, noimageai\'></head>');
        // data-name="robots" and data-content are not the robots meta: the page gets a real one, and saysNoAi does not read them.
        assert.equal(agent.noTrainingMeta('<head><meta data-name="robots" content="index"></head>'),
            '<head><meta data-name="robots" content="index"><meta name="robots" content="noai, noimageai">\n</head>');
        assert.equal(agent.noTrainingMeta('<head><meta name="robots" data-content="x" content="index"></head>'),
            '<head><meta name="robots" data-content="x" content="index, noai, noimageai"></head>');
        assert.equal(agent.saysNoAi('<meta data-name="robots" content="noai"><meta name="robots" content="index">'), false);
        console.log('agent-layer-no-train: ok');
    } finally { server.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
