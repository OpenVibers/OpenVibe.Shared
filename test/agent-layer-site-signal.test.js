'use strict';
// A site sets its own Content-Signal per page (the owner, 12-24): render() → { signal }, a header a route set before the
// layer, or the header of the site's own page a copy is made from. The layer no longer writes its fixed words over it, so
// OpenVibe.Network can drop the setHeader/front-matter rewrite it wraps around /@name. A "no" from any source wins, a page
// that says no to training says ai-train=no whatever the site wrote, and a value that cannot be read is not a yes.
const assert = require('node:assert/strict');
const express = require('express');
const agent = require('../agent-layer');

const YES = 'search=yes, ai-input=yes, ai-train=yes';
const NO_TRAIN = 'search=yes, ai-input=yes, ai-train=no';
const NO_AI = 'search=yes, ai-input=no, ai-train=no';
const descriptor = { id: 'example', name: 'Example', home: 'https://example.com/' };
const page = (title) => `<!doctype html><html><head><title>${title}</title></head><body><main><h1>${title}</h1><p>Hello</p></main></body></html>`;
const signals = { dee: NO_AI };
const app = express();
// Network's case: a route ahead of the layer says what /@carl and its copy send.
app.use((req, res, next) => { if (/^\/@carl(\.md)?$/.test(req.path)) res.setHeader('Content-Signal', NO_AI); next(); });
app.use((req, res, next) => { if (/^\/preset-yes(\.md)?$/.test(req.path)) res.setHeader('Content-Signal', YES); next(); });
agent.mount(app, {
    descriptor,
    render: async (path) => {
        if (path === '/@carl') return { html: page('carl') };
        if (path === '/@dee') return { html: page('dee'), signal: signals.dee };
        if (path === '/@slow') { await new Promise((r) => setTimeout(r, 40)); return { html: page('slow'), signal: NO_AI }; }
        if (path === '/custom') return { html: page('custom'), signal: 'Search=YES, ai-input=no,ai-train=yes, x-use=yes' };
        if (path === '/no-train') return { html: page('no train'), train: false, signal: YES };
        if (path === '/preset-yes') return { html: page('preset'), signal: 'search=yes, ai-input=no, ai-train=yes' };
        if (path === '/garbled') return { html: page('garbled'), signal: 'search=yes\nai-train: yes' };
        if (path === '/empty') return { html: page('empty'), signal: '' };
        if (path === '/failed') return { html: page('failed'), signal: undefined };   // the site's lookup failed
        if (path === '/plain') return { html: page('plain') };
        return null;
    },
});
const pub = (res) => res.set('Cache-Control', 'public, max-age=60').type('html');
app.get('/own/signal', (_req, res) => { res.setHeader('Content-Signal', NO_AI); pub(res).send(page('Own signal')); });
app.get('/own/open', (_req, res) => pub(res).send(page('Open')));

(async () => {
    const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
    const get = (path, headers = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers });
    const twin = async (path, headers) => { const res = await get(path, headers); return { res, text: await res.text() }; };
    const frontmatter = (text) => (text.match(/\nsignal: (.*)\n/) || [])[1];
    const says = async (path, signal) => {
        const { res, text } = await twin(`${path}.md`);
        assert.equal(res.status, 200, path);
        assert.equal(res.headers.get('content-signal'), signal, `${path}: header`);
        assert.equal(frontmatter(text), signal, `${path}: frontmatter`);
        const html = await get(path, { accept: 'text/html' });
        assert.equal(html.headers.get('content-signal'), signal, `${path}: the HTML page`);
        return text;
    };
    try {
        // render() gives the page's own words: the copy's header, its frontmatter and the HTML page all say them.
        await says('/@dee', NO_AI);
        // A route set the header before the layer (Network's /@name): it is kept, not written over with yes.
        await says('/@carl', NO_AI);
        // The same with Accept: text/markdown.
        assert.equal((await get('/@carl', { accept: 'text/markdown' })).headers.get('content-signal'), NO_AI);
        // Names are read without case, and a use the site added is kept.
        await says('/custom', 'search=yes, ai-input=no, ai-train=yes, x-use=yes');
        // A page that says no to training says ai-train=no, whatever the site wrote.
        await says('/no-train', NO_TRAIN);
        // Two sources: a "no" from either wins (the route said yes, render said ai-input=no).
        await says('/preset-yes', 'search=yes, ai-input=no, ai-train=yes');
        // A value that cannot be read, an empty one, and undefined from a lookup that failed are not a yes,
        // and a newline in it never becomes a line of the frontmatter.
        for (const path of ['/garbled', '/empty', '/failed']) {
            const text = await says(path, NO_AI);
            assert.ok(!/^ai-train:/m.test(text), path);
        }
        // A page that says nothing keeps today's answer: yes on the copy, no Content-Signal on the HTML.
        let { res, text } = await twin('/plain.md');
        assert.equal(res.headers.get('content-signal'), YES); assert.equal(frontmatter(text), YES);
        assert.equal((await get('/plain', { accept: 'text/html' })).headers.get('content-signal'), null);

        // The copy made from the site's own page reads that page's Content-Signal.
        ({ res, text } = await twin('/own/signal.md'));
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('content-signal'), NO_AI); assert.equal(frontmatter(text), NO_AI);
        ({ res, text } = await twin('/own/open.md'));
        assert.equal(res.headers.get('content-signal'), YES); assert.equal(frontmatter(text), YES);

        // Changed between two visits: the copy kept from the first one is not confirmed with a 304.
        signals.dee = YES;
        res = await get('/@dee.md'); await res.text();
        const tag = res.headers.get('etag');
        signals.dee = NO_AI;
        res = await get('/@dee.md', { 'if-none-match': tag });
        assert.equal(res.status, 200); assert.equal(res.headers.get('content-signal'), NO_AI); assert.equal(frontmatter(await res.text()), NO_AI);
        // The same for the HTML page render() answers: its body is the same, its signal is not, so its tag is not either.
        signals.dee = YES;
        res = await get('/@dee', { accept: 'text/html' }); await res.text();
        const htmlTag = res.headers.get('etag');
        signals.dee = NO_AI;
        res = await get('/@dee', { accept: 'text/html', 'if-none-match': htmlTag });
        assert.equal(res.status, 200, 'a changed signal on the HTML page is not a 304'); assert.equal(res.headers.get('content-signal'), NO_AI);
        assert.notEqual(res.headers.get('etag'), htmlTag); await res.text();
        // Unchanged, it is still a 304; and a page that sets no signal keeps the tag of its body alone, as before.
        assert.equal((await get('/@dee', { accept: 'text/html', 'if-none-match': res.headers.get('etag') })).status, 304);
        res = await get('/plain', { accept: 'text/html' });
        const plainBody = await res.text();
        assert.equal(res.headers.get('etag'), `W/"html-${require('node:crypto').createHash('sha1').update(plainBody).digest('base64url').slice(0, 22)}"`);

        // Asked at once, a slow one included: each page gets its own words.
        const all = await Promise.all(['/@slow.md', '/plain.md', '/@carl.md', '/no-train.md'].map((p) => twin(p)));
        assert.deepEqual(all.map((b) => b.res.headers.get('content-signal')), [NO_AI, YES, NO_AI, NO_TRAIN]);
        assert.deepEqual(all.map((b) => frontmatter(b.text)), [NO_AI, YES, NO_AI, NO_TRAIN]);

        // The rule itself, for a site's own routes.
        assert.equal(agent.contentSignal([], true), YES);
        assert.equal(agent.contentSignal([], false), NO_TRAIN);
        assert.equal(agent.contentSignal([['search=yes', 'ai-train=no']], true), 'search=yes, ai-train=no', 'a header set as a list');
        assert.equal(agent.contentSignal(['ai-train=yes, ai-train=no'], true), 'ai-train=no');
        assert.equal(agent.contentSignal([42], true), agent.UNREADABLE_SIGNAL);
        console.log('agent-layer-site-signal: ok');
    } finally { server.close(); }
})().catch((error) => { console.error(error); process.exit(1); });
