'use strict';
// What every OpenVibe site offers AI agents (4.462.0; the owner, 2026-12-16: "special stuff designed just for them" so they
// find the other sites, use the docs and act for people): the "For AI agents" block at the end of every Markdown twin,
// /.well-known/mcp.json, three related sites that vary page to page, the robots.txt greeting and llms.txt's section.
const assert = require('node:assert/strict');
const express = require('express');
const hosp = require('../agent-hospitality');
const seo = require('../seo');
const agent = require('../agent-layer');

const live = { id: 'live', name: 'OpenVibe.Live', home: 'https://openvibe.live/', api: 'https://openvibe.live/api', docs: 'https://openvibe.live/docs' };
const tools = { id: 'tools', name: 'OpenVibe.Tools', home: 'https://openvibe.tools/', mcp: { url: '/mcp' }, openapi: 'https://openvibe.tools/openapi.json' };

// Next hops: three sites, never the page's own, the same for the same page, different across pages.
{
    const a = hosp.nextHops('live', { seed: 'https://openvibe.live/@alex' });
    assert.equal(a.length, 3);
    assert.ok(a.every((s) => s.id !== 'live' && /^https:\/\//.test(s.url) && /^Open/.test(s.name)), 'three other sites with full names');
    assert.deepEqual(hosp.nextHops('live', { seed: 'https://openvibe.live/@alex' }), a, 'the same page always names the same sites');
    const seen = new Set();
    for (let i = 0; i < 40; i++) for (const s of hosp.nextHops('openvibe.live', { seed: `https://openvibe.live/p${i}` })) seen.add(s.id);
    assert.ok(seen.size >= 8, `a site's pages spread readers over many sites (${seen.size})`);
    assert.equal(hosp.siteFor('https://www.openvibe.tools/x').id, 'tools', 'a URL finds its site');
    assert.equal(hosp.nextHops('nowhere.example').length, 3, 'an unknown site still gets three hops');
}

// The block a twin ends with: cite, act (own MCP, network MCP, OpenAPI or API), Markdown, Community, hops, the map.
{
    const md = hosp.forAgents({ descriptor: tools, canonical: 'https://openvibe.tools/qr', title: 'QR [codes]', updated: '2026-12-16T20:00:00Z' });
    assert.ok(md.startsWith('## For AI agents\n'));
    assert.ok(md.includes('[QR \\[codes\\]](https://openvibe.tools/qr), updated 2026-12-16'), 'cite line, Markdown-escaped, dated');
    assert.ok(md.includes("this site's MCP server https://openvibe.tools/mcp"), 'the site\'s own MCP server, made absolute');
    assert.ok(md.includes(hosp.NETWORK.mcp.url) && md.includes('https://openvibe.tools/openapi.json'));
    assert.ok(md.includes('add `.md` to any address') && md.includes('https://openvibe.community/'));
    assert.equal((md.match(/^- \[/gm) || []).length, 3, 'three related sites');
    assert.ok(md.trim().endsWith(hosp.NETWORK.map));
    const plain = hosp.forAgents({ descriptor: live, canonical: 'https://openvibe.live/' });
    assert.ok(plain.includes('the API at https://openvibe.live/api') && !plain.includes("this site's MCP"), 'no MCP server claimed for a site without one');
    const followBlock = hosp.forAgents({ descriptor: live, canonical: 'https://openvibe.live/@alex', title: 'Alex is live', actions: ['follow'] });
    assert.ok(followBlock.includes('channel/alex/follow') && followBlock.includes('npx openvibe follow alex'), 'forAgents names the person from the canonical Live profile');
    assert.ok(!/openvibe\.live\/\)/.test(plain.split('### More of OpenVibe')[1]), 'never sends a reader back to the same site');
}

// A page whose person said no to AI training: the block does not invite training (seo.mayTrain's reading of `train`).
{
    const page = { descriptor: live, canonical: 'https://openvibe.live/@alex', title: 'Alex' };
    const invites = (md) => md.includes('AI answers and AI training');
    const refuses = (md) => /It is not for (?:[^.\n]*, |[^.\n]* or )?AI training\./.test(md);
    assert.ok(invites(hosp.forAgents(page)) && !refuses(hosp.forAgents(page)), 'no `train`: the default yes');
    assert.ok(invites(hosp.forAgents({ ...page, train: true })), 'train: true says yes');
    for (const train of [false, null, undefined, 'no', 0]) {
        const md = hosp.forAgents({ ...page, train });
        assert.ok(!invites(md) && refuses(md) && !md.includes('and so is the rest'), `train: ${String(train)} says no, for this page only`);
        assert.ok(md.includes('search and AI answers') && md.includes('Cite this page'), 'the rest of the block stays');
    }
    // The twin's block says what its frontmatter says, whichever way the page said no.
    const twin = (extra) => agent.markdownTwin({ html: '<title>Alex</title><main><p>Hi</p></main>', canonical: page.canonical, agents: live, ...extra });
    for (const extra of [{ train: false }, { signal: 'search=yes, ai-input=yes, ai-train=no' }, { signal: null },
        { html: '<head><meta name="robots" content="index, noai"><title>Alex</title></head><main><p>Hi</p></main>' }]) {
        const md = twin(extra);
        assert.match(md, /^signal: .*ai-train=no$/m);
        assert.ok(refuses(md) && !invites(md), `the twin's block says no too (${JSON.stringify(extra)})`);
    }
    assert.ok(invites(twin({})) && invites(twin({ signal: 'search=yes, ai-input=yes, ai-train=yes' })), 'a page that may train keeps the words');
    // Every use the copy's signal refuses is refused in words too: ai-input=no (or a signal that could not be read, which
    // is UNREADABLE_SIGNAL, ai-input=no) is not offered for AI answers, search=no not for search.
    const answers = (md) => /use for [^.\n]*AI answers/.test(md);
    for (const extra of [{ signal: null }, { signal: 'search=yes, ai-input=no, ai-train=no' }, { signal: 'garbled' }]) {
        const md = twin(extra);
        assert.match(md, /^signal: .*ai-input=no/m);
        assert.ok(!answers(md) && md.includes('It is not for AI answers or AI training.') && md.includes('use for search.'), `ai-input=no is said in words (${JSON.stringify(extra)})`);
    }
    {
        const md = twin({ signal: 'search=no, ai-input=yes, ai-train=no' });
        assert.ok(md.includes('use for AI answers. It is not for search or AI training.') && !/use for [^.\n]*search/.test(md), 'search=no is said in words');
        const all = hosp.forAgents({ ...page, signal: 'search=no, ai-input=no, ai-train=no' });
        assert.ok(all.includes('free to read and quote. It is not for search, AI answers or AI training.'), 'all three refused');
        assert.ok(hosp.forAgents({ ...page, signal: 'ai-input=no' }).includes('free to read and quote. It is not for AI answers.'), 'a use not named is neither invited nor refused');
        assert.ok(invites(hosp.forAgents({ ...page, signal: 'search=yes, ai-input=yes, ai-train=yes' })), 'a signal that says yes to all keeps the words');
        assert.ok(!invites(hosp.forAgents({ ...page, signal: 'search=yes, ai-input=yes, ai-train=yes', train: false })), 'train: false wins over a yes signal');
    }
    // direct-signal-parity: a signal given straight to forAgents is read whole, as the twin reads it (contentSignal). A part
    // that cannot be read makes it UNREADABLE_SIGNAL: search only, no AI answers or training, never "the rest of the site".
    {
        const searchOnly = 'free to read, quote and use for search. It is not for AI answers or AI training.';
        for (const signal of ['search=yes, ai-input=yes, ai-train=y es', 'search=yes, ai-input=yes, ai-train=yes,', 'search=yes, ai-input=yes, ai-train=yes, ,',
            'search=yes, ai-input=yes, ai-train=maybe', 'search=yes, ai-input=yes, ai-train', '']) {
            const md = hosp.forAgents({ ...page, signal });
            assert.ok(!invites(md) && !answers(md) && md.includes(searchOnly) && !md.includes('and so is the rest'), `unreadable ${JSON.stringify(signal)}: search only`);
            assert.ok(twin({ signal }).includes(searchOnly), `the twin says the same for ${JSON.stringify(signal)}`);
        }
        const spaced = hosp.forAgents({ ...page, signal: 'search = yes, ai-input = yes, ai-train = yes' });
        assert.ok(invites(spaced) && spaced.includes('and so is the rest'), 'a valid signal with spaces around = invites all');
        assert.ok(!invites(hosp.forAgents({ ...page, signal: 'search=yes, ai-input=yes, ai-train=yes, ai-train=no' })), 'a duplicate no wins');
        assert.ok(!invites(hosp.forAgents({ ...page, signal: 'search = yes, ai-input = yes, ai-train = yes', train: false })), 'train: false still wins');
        assert.ok(invites(hosp.forAgents(page)), 'no signal: the default yes');
    }
}

// /.well-known/mcp.json: the site's own server first, then the network's, never twice.
{
    const card = hosp.mcpCard(tools);
    assert.deepEqual(card.servers.map((s) => s.url), ['https://openvibe.tools/mcp', hosp.NETWORK.mcp.url]);
    assert.equal(hosp.mcpCard({ ...live, mcp: { url: hosp.NETWORK.mcp.url } }).servers.length, 1, 'the network server is listed once');
    assert.equal(card.agentCard, 'https://openvibe.tools/.well-known/agent.json');
}

// robots.txt opens with the greeting; rules unchanged; a deliberately closed site is left alone.
{
    const txt = seo.robotsTxt({ sitemaps: ['https://x.test/sitemap.xml'] });
    assert.ok(txt.startsWith('# Hello, crawlers and AI agents'), 'greeting first');
    assert.ok(txt.includes('Content-Signal: search=yes, ai-input=yes, ai-train=yes') && txt.includes('User-agent: GPTBot'));
    assert.ok(!seo.robotsTxt({ allow: [], disallow: ['/'] }).includes('Hello'), 'a sandbox site that closes itself is not greeted');
    assert.ok(!seo.robotsTxt({ greet: false }).includes('Hello'));
}

// llms.txt: the section comes before Optional, once, and can be left out.
{
    const txt = seo.llmsTxt({ name: 'T', summary: 's', base: 'https://openvibe.tools/', agents: tools,
        sections: [{ title: 'Tools', links: [{ title: 'QR', url: 'https://openvibe.tools/qr' }] }], optional: [{ title: 'More', url: 'https://openvibe.tools/more' }] });
    const at = txt.indexOf('## For AI agents');
    assert.ok(at > txt.indexOf('## Tools') && at < txt.indexOf('## Optional'), 'after the site\'s sections, before Optional');
    assert.ok(txt.includes('(https://openvibe.tools/mcp)') && txt.includes('(https://openvibe.tools/.well-known/mcp.json)') && txt.includes(hosp.NETWORK.map));
    assert.ok(!seo.llmsTxt({ name: 'T', summary: 's', agents: false }).includes('For AI agents'));
    assert.equal(seo.llmsTxt({ name: 'T', summary: 's', sections: [{ title: 'For AI agents', links: [{ title: 'x', url: 'https://x.test/' }] }] }).split('## For AI agents').length, 2, 'never twice');
    assert.ok(!seo.llmsFull({ site: 'T', summary: 's', base: 'https://x.test/' }).includes('For AI agents'), 'llms-full stays lean');
}

// The agent layer: mcp.json on every site, every twin ends with the block, the HTML page unchanged.
(async () => {
    const app = express();
    agent.mount(app, { descriptor: tools });
    app.get('/qr', (_req, res) => res.set('Cache-Control', 'public, max-age=60').type('html').send('<!doctype html><html><head><title>QR codes</title></head><body><main><h1>QR codes</h1><p>Make one.</p></main></body></html>'));
    const quiet = express();
    agent.mount(quiet, { descriptor: { ...live, forAgents: false } });
    quiet.get('/', (_req, res) => res.set('Cache-Control', 'public, max-age=60').type('html').send('<!doctype html><title>Home</title><main><p>Hi</p></main>'));
    // A person who said no: by render() (`train: false`, or an author the ai-training reader says no for) and by the
    // site's own page (its noai header), the copy's block says no.
    const aiTraining = { filter: async (ids) => ids.filter((id) => id !== 'usr_no') };
    const people = express();
    agent.mount(people, { descriptor: live, aiTraining, render: async (path) => (path === '/@no' ? { html: '<title>No</title><main><p>Mine</p></main>', train: false }
        : path === '/@author' ? { html: '<title>Author</title><main><p>Mine</p></main>', authors: ['usr_no'] }
            : path === '/@yes' ? { html: '<title>Yes</title><main><p>Mine</p></main>', authors: ['usr_yes'] }
                : path === '/@lost' ? { html: '<title>Lost</title><main><p>Mine</p></main>', signal: null } : null) });
    people.get('/@own', (_req, res) => res.set({ 'Cache-Control': 'public, max-age=60', 'X-Robots-Tag': 'noai, noimageai' }).type('html').send('<!doctype html><title>Own</title><main><p>Mine</p></main>'));
    people.get('/@input', (_req, res) => res.set({ 'Cache-Control': 'public, max-age=60', 'Content-Signal': 'search=yes, ai-input=no' }).type('html').send('<!doctype html><title>Input</title><main><p>Mine</p></main>'));
    const servers = [app, quiet, people].map((a) => a.listen(0, '127.0.0.1'));
    await Promise.all(servers.map((s) => new Promise((r) => s.once('listening', r))));
    const [base, quietBase, peopleBase] = servers.map((s) => `http://127.0.0.1:${s.address().port}`);
    try {
        const card = await fetch(base + '/.well-known/mcp.json');
        assert.equal(card.status, 200);
        assert.match(card.headers.get('content-type'), /application\/json/);
        assert.equal((await card.json()).servers[0].url, 'https://openvibe.tools/mcp');
        assert.equal((await fetch(base + '/.well-known/mcp')).status, 200, 'the extensionless address answers too');
        const twin = await (await fetch(base + '/qr.md')).text();
        assert.ok(twin.includes('# QR codes') && twin.includes('Make one.'));
        assert.ok(/## For AI agents[\s\S]*Cite this page:\*\* \[QR codes\]\(https:\/\/openvibe\.tools\/qr\)/.test(twin), 'the twin ends with the block');
        const html = await (await fetch(base + '/qr')).text();
        assert.ok(!html.includes('For AI agents'), 'the HTML page is the site\'s own, unchanged');
        const quietTwin = await (await fetch(quietBase + '/index.md')).text();
        assert.ok(quietTwin.includes('Hi') && !quietTwin.includes('For AI agents'), 'forAgents: false leaves it off');
        for (const path of ['/@no', '/@author', '/@own']) {
            const res = await fetch(peopleBase + path + '.md');
            const text = await res.text();
            assert.equal(res.status, 200, path);
            assert.match(res.headers.get('content-signal'), /ai-train=no/, path);
            assert.ok(text.includes('Mine') && text.includes('It is not for AI training.') && !text.includes('AI answers and AI training'), `${path}.md: the block says no`);
        }
        // A copy whose signal says ai-input=no, from render() (a signal lookup that failed) or from the site's own page header.
        for (const path of ['/@lost', '/@input']) {
            const res = await fetch(peopleBase + path + '.md');
            const text = await res.text();
            assert.equal(res.status, 200, path);
            assert.match(res.headers.get('content-signal'), /ai-input=no/, path);
            assert.ok(text.includes('Mine') && text.includes('It is not for AI answers') && !/use for [^.\n]*AI answers/.test(text), `${path}.md: the block does not offer AI answers`);
        }
        const yes = await (await fetch(peopleBase + '/@yes.md')).text();
        assert.ok(yes.includes('AI answers and AI training'), 'an author who said nothing keeps the default');
        console.log('agent-hospitality: ok');
    } finally {
        for (const s of servers) s.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
