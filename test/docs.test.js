'use strict';
// openvibe-shared/docs: the one docs system every site mounts.
// Covers: the safe Markdown renderer (anchors, code copy, tables, callouts, Media images, no raw HTML), shell + Kit
// layout (navbar/footer, grouped sidebar, search, contents, breadcrumbs, prev/next, edit link, updated date),
// connected pages (Help/Services links, embeds, related docs from nextHops), the API + /docs.json manifest, twins
// through agent-layer, and search over local docs plus OpenVibe.Search / Help's aggregate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const docs = require('../docs');
const serve = require('../serve');
const { slugify, rewriteHref, renderMarkdown, NETWORK } = docs;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-docs-'));
const write = (name, text) => fs.writeFileSync(path.join(tmp, name), text);

write('README.md', `# Example docs\n\nExample docs explain every part of the example product.\n\n## Start here\n\n- [Publishing](guide.md)\n- [Other](other.md)\n`);
write('guide.md', `# Publishing from a browser

Start a broadcast from a web browser, with no software to install.

## Setup

Use **bold** and \`code\`, <https://example.com/a>, [another doc](other.md#next), [setup](../SETUP.md) and
[the publisher](../public/pub.html). An image: ![logo](https://openvibe.media/o/med_abc).

> [!NOTE]
> A callout with **care**.

| A | B |
|---|---|
| 1 | \`x\\|y\` |

1. First item
   - Nested item
2. Second item

\`\`\`bash
echo "<hi>"
\`\`\`
`);
write('other.md', `# Other doc

Other answer for related docs.

## Next

Hello from the other doc.

{{doc:live/whip}}
`);
write('raw.md', `# Raw HTML

This has <script>alert(1)</script> and <div onclick="x">raw</div> text.

A [bad](javascript:alert(1)) link and a [safe](https://example.com/a) one.
`);
write('front.md', `---
title: Front matter title
answer: A front matter answer that says what this is.
group: Start
---
# Front matter title

Body text.
`);

// ── Slugify: GitHub-compatible anchors, stable across releases ──────────────
{
    const used = new Set();
    assert.strictEqual(slugify('Publishing from a browser', used), 'publishing-from-a-browser');
    assert.strictEqual(slugify('Cross-origin (CORS)', used), 'cross-origin-cors');
    assert.strictEqual(slugify('VODs & Clips', used), 'vods--clips');
    assert.strictEqual(slugify('Publishing from a browser', used), 'publishing-from-a-browser-1');
    assert.strictEqual(slugify('  ', used), 'section');
    const md = renderMarkdown('# Page\n\n## Setup\n## Setup\n');
    assert.ok(md.html.includes('id="setup"') && md.html.includes('id="setup-1"'), 'duplicate heading ids use -1');
}

// ── Links and images ───────────────────────────────────────────────────────
{
    const ctx = { docsBase: '/docs', repoUrl: 'https://github.com/OpenVibers/OpenVibe.Live', blobBase: 'https://github.com/OpenVibers/OpenVibe.Live/blob/main', repoDir: 'docs' };
    assert.strictEqual(rewriteHref('broadcasting.md', ctx), '/docs/broadcasting');
    assert.strictEqual(rewriteHref('whip.md#publishing-from-a-browser', ctx), '/docs/whip#publishing-from-a-browser');
    assert.strictEqual(rewriteHref('README.md#top', ctx), '/docs#top');
    assert.strictEqual(rewriteHref('../public/whip-publisher.html', ctx), '/whip-publisher.html');
    assert.strictEqual(rewriteHref('../SETUP.md', ctx), 'https://github.com/OpenVibers/OpenVibe.Live/blob/main/SETUP.md');
    assert.strictEqual(rewriteHref('hardware/README.md', ctx), 'https://github.com/OpenVibers/OpenVibe.Live/blob/main/docs/hardware/README.md');
    assert.strictEqual(rewriteHref('https://example.com/x', ctx), 'https://example.com/x');
    assert.strictEqual(rewriteHref('#endpoint', ctx), '#endpoint');
    assert.strictEqual(rewriteHref('/whip-publisher.html', ctx), '/whip-publisher.html');
    assert.strictEqual(rewriteHref('javascript:alert(1)', ctx), '#', 'dangerous schemes are dropped');
    const media = renderMarkdown('![Logo](https://openvibe.media/o/med_abc)').html;
    assert.match(media, /src="https:\/\/openvibe\.media\/o\/med_abc\?w=960"/);
    assert.match(media, /srcset="[^"]*\?w=320 320w[^"]*\?w=960 960w"/);
    assert.match(media, /loading="lazy" decoding="async"/);
}

// ── Inline formatting and HTML escaping ────────────────────────────────────
{
    const inline = renderMarkdown('Text (CORS `*`) and `fetch()`. **bold**, `code **kept**`, <https://a.b/c>, and <script>x</script>.').html;
    assert.ok(inline.includes('(CORS <code>*</code>)'), 'code span with no stray placeholder spaces');
    assert.ok(inline.includes('<code>code **kept**</code>'), 'markdown inside code spans is left alone');
    assert.ok(inline.includes('<strong>bold</strong>'));
    assert.ok(inline.includes('<a href="https://a.b/c" rel="noopener">https://a.b/c</a>'), 'autolinks');
    assert.ok(inline.includes('&lt;script&gt;x&lt;/script&gt;'), 'raw HTML is escaped, never emitted');
    assert.ok(!inline.includes(String.fromCharCode(0)), 'no placeholder bytes leak into output');
    const em = renderMarkdown('*italic* and _also_ and ~~gone~~ and snake_case_word').html;
    assert.ok(em.includes('<em>italic</em>') && em.includes('<em>also</em>') && em.includes('<del>gone</del>'));
    assert.ok(em.includes('snake_case_word'), 'underscores inside words stay');
}

// ── Blocks: headings, callouts, tables, lists, code copy ───────────────────
{
    const blocks = renderMarkdown([
        '# Title', '',
        '> [!WARNING]', '> Watch **out**.', '',
        '> quoted line one', '> quoted line two', '',
        '| A | B |', '|---|---|', '| 1 | `2` |', '',
        '1. first', '   continued', '2. second', '',
        '- bullet', '  - nested', '',
        '```bash', 'curl -X POST "<url>"', '```',
    ].join('\n')).html;
    assert.ok(blocks.includes('id="title"') && blocks.includes('id="title"') && /<h1 id="title">/.test(blocks));
    assert.ok(blocks.includes('ov-docs-callout--warning') && blocks.includes('Watch <strong>out</strong>'));
    assert.ok(blocks.includes('<blockquote class="ov-docs-quote">') && blocks.includes('quoted line one quoted line two'));
    assert.ok(blocks.includes('<th>A</th>') && blocks.includes('<td><code>2</code></td>'), 'tables');
    assert.ok(blocks.includes('<li>first continued</li>') && blocks.includes('<li>second</li>'), 'ordered list with continuation line');
    assert.ok(blocks.includes('<ul><li>bullet<ul><li>nested</li></ul></li></ul>'), 'nested list');
    assert.ok(blocks.includes('ovk-snip ov-docs-code') && blocks.includes('data-lang="bash"'), 'code language label');
    assert.ok(blocks.includes('data-ovk-copy="#ov-docs-code-doc-0"'), 'copy button wired by kit-web');
    assert.ok(blocks.includes('<pre tabindex="0"') && blocks.includes('curl -X POST &quot;&lt;url&gt;&quot;'), 'fenced code escaped verbatim and keyboard reachable');
    assert.ok(!blocks.includes('<script'), 'no raw script tag');
}

// ── Tables: escaped pipes stay in their cell, as on GitHub ─────────────────
{
    const r = renderMarkdown('| Field | What it is |\n|---|---|\n| `task` | `{ source: codes\\|actor\\|desk }` — what |\n');
    const row = r.html.split('<tbody>')[1];
    assert.strictEqual((row.match(/<td>/g) || []).length, 2, 'two cells, as the header has');
    assert.ok(row.includes('<code>{ source: codes|actor|desk }</code>'), 'the pipes read as pipes');
    assert.ok(!row.includes('\\|'), 'no slash shows');
}

// ── A mount with shell, Kit, groups, repo links and a stub network ─────────
const groups = [
    { id: 'start', title: 'Start', docs: ['README', 'guide', 'front'] },
    { title: 'More docs', docs: ['other', 'raw'] },
];
const site = { id: 'tools', name: 'OpenVibe.Tools', home: 'https://openvibe.tools', descriptor: { api: '/api', openapi: '/openapi.json' } };
const repo = { url: 'https://github.com/OpenVibers/OpenVibe.Tools', branch: 'main', dir: 'docs' };

const fetchCalls = [];
const stubFetch = async (url) => {
    fetchCalls.push(url);
    const u = new URL(url);
    if (u.pathname.endsWith('/api/v1/search')) {
        if (u.searchParams.get('q') === 'stream') return { ok: true, status: 200, json: async () => ({ results: [{ title: 'Streaming guide', summary: 'How to stream.', canonical_url: 'https://openvibe.wiki/docs/streaming', type: 'doc', owner: 'tools' }] }) };
        return { ok: false, status: 500, json: async () => ({}) };
    }
    if (u.hostname === 'openvibe.help' && u.pathname === '/api/v1/articles') {
        const q = u.searchParams.get('q') || '';
        return { ok: true, status: 200, json: async () => ({ articles: q === 'help' ? [{ question: 'How do I get help?', answer: 'Open a ticket.', site: 'help', url: '/sites/help#tickets' }] : [] }) };
    }
    if (u.hostname === 'openvibe.live' && u.pathname === '/api/v1/docs/whip') {
        return { ok: true, status: 200, json: async () => ({ title: 'WHIP Ingest API', markdown: '# WHIP Ingest API\n\nPublish from any browser. <script>bad()</script>\n\n## Endpoint\n\nPOST /whip.\n' }) };
    }
    if (u.pathname === '/docs.json') {
        return { ok: true, status: 200, json: async () => ({ docs: [{ slug: 'remote', title: 'Remote guide', url: `https://${u.hostname}/docs/remote`, answer: 'A remote doc.', updated: '2026-12-01' }] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
};

const mounted = express();
mounted.use('/shared', serve.handler());
const instance = docs.create({ dir: tmp, site, groups, repo, network: true, fetch: stubFetch, cacheMs: 1000 });
instance.mount(mounted);
const app = express();
app.use('/shared', serve.handler());
docs.mount(app, { dir: tmp, site, groups, repo, network: false });

async function listen(application) {
    const server = http.createServer(application);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { server, base: `http://127.0.0.1:${server.address().port}` };
}
async function get(base, pathname, headers = {}) {
    const res = await fetch(base + pathname, { headers });
    const text = await res.text();
    return { res, text };
}

(async () => {
    const { server, base } = await listen(app);
    const net = await listen(mounted);
    try {
        // ── Every fixture doc renders through shell + Kit ──
        for (const slug of ['', '/guide', '/other', '/raw', '/front']) {
            const { res, text } = await get(base, `/docs${slug}`);
            assert.equal(res.status, 200, `/docs${slug}`);
            assert.match(res.headers.get('content-type'), /^text\/html/);
            assert.ok(text.includes('id="navbar-mount"') && text.includes('openvibe-navbar'), 'the shell navbar is present');
            assert.ok(text.includes('<footer id="ov-footer"'), 'the shared footer is present');
            assert.ok(text.includes('class="ov-docs-body"'), 'the docs body class');
            assert.match(text, /\/shared\/kit\.css\?v=[0-9a-f]+/);
            assert.match(text, /\/shared\/kit-layout\.css\?v=[0-9a-f]+/);
            assert.match(text, /\/shared\/docs\.css\?v=[0-9a-f]+/);
            assert.match(text, /\/shared\/kit-web\.js\?v=[0-9a-f]+/);
            assert.match(text, /\/shared\/ov-docs\.js\?v=[0-9a-f]+/);
            assert.ok(text.includes('data-ovk-sidebar') && text.includes('ovk-sidebar-find'), 'grouped sidebar with search');
            assert.ok(text.includes('https://openvibe.help/docs') && text.includes('All OpenVibe docs'));
            assert.ok(text.includes('https://openvibe.services') && text.includes('Developer docs'));
        }

        // ── A doc page: answer-first header, contents, nav, edit, related, updated ──
        {
            const { res, text } = await get(base, '/docs/guide');
            assert.match(res.headers.get('link'), /<\/docs\/guide\.md>; rel="alternate"; type="text\/markdown"/);
            assert.match(res.headers.get('link'), /rel="canonical"/);
            assert.ok(text.includes('<title>Publishing from a browser — OpenVibe.Tools Docs</title>'), 'short title gets the docs suffix');
            assert.ok(text.includes('<meta name="description" content="Start a broadcast from a web browser, with no software to install.">'), 'answer is the description');
            assert.ok(text.includes('<link rel="canonical" href="https://openvibe.tools/docs/guide">'));
            assert.ok(text.includes('<link rel="alternate" type="text/markdown" href="/docs/guide.md">'));
            assert.ok(text.includes('<link rel="describedby" href="/llms.txt">'));
            assert.ok(text.includes('<link rel="icon"') && text.includes('/shared/favicon/'), 'site favicon through shell');
            assert.ok(text.includes('og:image" content="https://openvibe.tools/shared/social/tools.jpg'), 'site social card');
            // Answer-first header + title id + contents + breadcrumbs + meta
            assert.match(text, /<h1 class="ov-docs-title" id="publishing-from-a-browser">Publishing from a browser<\/h1>/);
            assert.ok(text.includes('<p class="ov-docs-answer">Start a broadcast from a web browser, with no software to install.</p>'));
            assert.ok(text.includes('ov-docs-crumbs') && text.includes('aria-current="page"'));
            assert.ok(text.includes('ov-docs-toc--side') && text.includes('ov-docs-toc--fold'), 'contents list follows scroll (desktop + phone fold)');
            assert.ok(text.includes('href="#setup"') && text.includes('id="setup"'));
            assert.ok(text.includes('Updated <time datetime='), 'updated date from git or the file');
            assert.ok(text.includes('Edit on GitHub') && text.includes('https://github.com/OpenVibers/OpenVibe.Tools/edit/main/docs/guide.md'));
            assert.ok(text.includes('ov-docs-pager') && text.includes('Next') && text.includes('/docs/front'), 'previous/next');
            // Sidebar groups, order and current item
            assert.ok(text.includes('<h2 class="ovk-sidebar-h">Start</h2>') && text.includes('<h2 class="ovk-sidebar-h">More docs</h2>'));
            assert.ok(text.includes('class="ovk-sidebar-item is-here" href="/docs/guide"'));
            assert.ok(!text.includes('href="/docs/raw" aria-current'), 'only the current doc is here');
            // Markdown details
            assert.ok(text.includes('<strong>bold</strong>') && text.includes('<code>code</code>'));
            assert.ok(text.includes('<a href="/docs/other#next">another doc</a>'));
            assert.ok(text.includes('href="https://github.com/OpenVibers/OpenVibe.Tools/blob/main/SETUP.md"'));
            assert.ok(text.includes('href="/pub.html"'));
            assert.ok(text.includes('ov-docs-callout--note') && text.includes('A callout with <strong>care</strong>'));
            assert.ok(text.includes('ov-docs-code') && text.includes('data-ovk-copy') && text.includes('echo &quot;&lt;hi&gt;&quot;'));
            assert.ok(text.includes('src="https://openvibe.media/o/med_abc?w=960"') && text.includes('srcset='));
            // JSON-LD from seo-types (type doc) / its identical fallback
            const ld = JSON.parse((/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(text) || [])[1]);
            assert.equal(ld['@type'], 'TechArticle');
            assert.equal(ld.headline, 'Publishing from a browser');
            assert.equal(ld.url, 'https://openvibe.tools/docs/guide');
            assert.equal(ld.description, 'Start a broadcast from a web browser, with no software to install.');
            assert.equal(ld.publisher['@id'], 'https://openvibe.network/#org');
            assert.ok(ld.dateModified);
            const described = docs.describeDoc({ site, path: '/docs/guide', canonical: 'https://openvibe.tools/docs/guide', title: 'Publishing from a browser', answer: 'Start a broadcast from a web browser, with no software to install.', updated: '2026-12-01' });
            assert.equal(described.jsonLd[0]['@type'], 'TechArticle');
        }

        // ── Front matter overrides title/answer and group ──
        {
            const { text } = await get(base, '/docs/front');
            assert.ok(text.includes('<h1 class="ov-docs-title" id="front-matter-title">Front matter title</h1>'));
            assert.ok(text.includes('A front matter answer that says what this is.'));
            assert.ok(text.includes('aria-current="page">Front matter title') || text.includes('Front matter title</li>'));
        }

        // ── Raw HTML never becomes markup; javascript: links are dropped ──
        {
            const { text } = await get(base, '/docs/raw');
            assert.ok(!text.includes('<script>alert(1)</script>'));
            assert.ok(!text.includes('<div onclick="x">raw</div>'));
            assert.ok(text.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
            assert.ok(text.includes('&lt;div onclick=&quot;x&quot;&gt;raw&lt;/div&gt;'));
            assert.ok(text.includes('<a href="#">bad</a>'));
            assert.ok(text.includes('<a href="https://example.com/a" rel="noopener">safe</a>'));
        }

        // ── The Markdown twin comes from agent-layer (front matter + For AI agents) ──
        {
            const res = await fetch(base + '/docs/guide.md');
            const twin = await res.text();
            assert.equal(res.status, 200);
            assert.match(res.headers.get('content-type'), /^text\/markdown/);
            assert.match(twin, /^---\ntitle: "Publishing from a browser"\ncanonical: "https:\/\/openvibe\.tools\/docs\/guide"\nupdated:/);
            assert.ok(twin.includes('# Publishing from a browser'));
            assert.ok(twin.includes('HTML: [Publishing from a browser](https://openvibe.tools/docs/guide)'));
            assert.ok(twin.includes('## For AI agents'));
            assert.ok(twin.includes('Cite this page:** [Publishing from a browser](https://openvibe.tools/docs/guide)'));
            assert.ok(twin.includes('Docs:** https://openvibe.tools/docs'));
            assert.ok(twin.includes('[another doc](/docs/other#next)'), 'relative links rewritten in the page HTML reach the twin');
            assert.match(res.headers.get('link'), /rel="canonical"/);
            assert.match(res.headers.get('link'), /\/llms\.txt>; rel="describedby"/);
            const index = await (await fetch(base + '/docs.md')).text();
            assert.ok(index.includes('Example docs explain every part of the example product.'));
            const accept = await fetch(base + '/docs/other', { headers: { accept: 'text/markdown' } });
            assert.match(accept.headers.get('content-type'), /^text\/markdown/);
            const missing = await fetch(base + '/docs/nope.md');
            assert.equal(missing.status, 404);
            assert.match(missing.headers.get('content-type'), /^text\/markdown/);
            assert.equal((await fetch(base + '/docs/..%2Fpackage')).status, 404, 'only docs from the folder');
        }

        // ── API and manifest shapes ──
        {
            const listRes = await fetch(base + '/api/v1/docs');
            assert.equal(listRes.status, 200);
            assert.equal(listRes.headers.get('access-control-allow-origin'), '*');
            const list = await listRes.json();
            assert.equal(list.site, 'tools');
            assert.equal(list.name, 'OpenVibe.Tools');
            assert.equal(list.count, list.docs.length);
            assert.ok(list.docs.length >= 5);
            for (const item of list.docs) {
                for (const key of ['title', 'answer', 'path', 'updated', 'group']) assert.ok(key in item && item[key] != null && item[key] !== '', `${key} on ${item.slug}`);
                assert.ok(item.slug && item.url.startsWith('https://openvibe.tools/'));
            }
            assert.equal(list.docs.find((d) => d.slug === 'guide').path, '/docs/guide');
            assert.equal(list.docs.find((d) => d.slug === 'guide').group, 'Start');
            assert.equal(list.docs.find((d) => d.slug === 'README').path, '/docs');
            const oneRes = await fetch(base + '/api/v1/docs/guide');
            const one = await oneRes.json();
            assert.equal(one.title, 'Publishing from a browser');
            assert.ok(one.markdown.startsWith('# Publishing from a browser'));
            assert.ok(one.html.includes('<h1 id="publishing-from-a-browser">'));
            assert.ok(one.html.includes('<h2 id="setup">'));
            assert.ok(one.answer && one.path === '/docs/guide' && one.updated && one.group === 'Start');
            assert.equal((await fetch(base + '/api/v1/docs/nope')).status, 404);

            const manifestRes = await fetch(base + '/docs.json');
            assert.equal(manifestRes.status, 200);
            assert.equal(manifestRes.headers.get('access-control-allow-origin'), '*');
            assert.match(manifestRes.headers.get('content-type'), /application\/json/);
            const manifest = await manifestRes.json();
            assert.equal(manifest.version, 1);
            assert.equal(manifest.id, 'tools');
            assert.equal(manifest.name, 'OpenVibe.Tools');
            assert.equal(manifest.home, 'https://openvibe.tools');
            assert.equal(manifest.site.id, 'tools');
            assert.equal(manifest.docs_url, 'https://openvibe.tools/docs');
            assert.equal(manifest.api, 'https://openvibe.tools/api/v1/docs');
            assert.equal(manifest.manifest, 'https://openvibe.tools/docs.json');
            assert.ok(manifest.updated);
            assert.ok(Array.isArray(manifest.docs));
            assert.equal(manifest.count, manifest.docs.length);
            for (const d of manifest.docs) {
                for (const key of ['slug', 'title', 'answer', 'path', 'url', 'markdown', 'api', 'updated', 'group']) assert.ok(key in d && d[key] != null, `manifest ${key}`);
            }
            const guide = manifest.docs.find((d) => d.slug === 'guide');
            assert.equal(guide.url, 'https://openvibe.tools/docs/guide');
            assert.equal(guide.markdown, 'https://openvibe.tools/docs/guide.md');
            assert.equal(guide.api, 'https://openvibe.tools/api/v1/docs/guide');
        }

        // ── Search: local docs plus the network's (Search, else Help aggregate) ──
        {
            const local = await get(base, '/docs?q=publishing');
            assert.ok(local.text.includes('Publishing from a browser'));
            assert.ok(local.text.includes('On OpenVibe.Tools'));
            assert.ok(local.text.includes('noindex, follow'), 'search result pages are not indexed');
            const search = await (await fetch(net.base + '/docs?q=stream')).text();
            assert.ok(search.includes('Streaming guide') && search.includes('https://openvibe.wiki/docs/streaming'), 'Search Fabric docs result on the page');
            assert.ok(search.includes('Across the OpenVibe network'));
            assert.ok(fetchCalls.some((u) => u.includes('search.openvibe.network/api/v1/search') && u.includes('type=doc')), 'Search asked for doc documents');
            const help = await (await fetch(net.base + '/docs?q=help')).text();
            assert.ok(help.includes('How do I get help?') && help.includes('https://openvibe.help/sites/help#tickets'), 'Help aggregate fallback');
            assert.ok(fetchCalls.some((u) => u.startsWith('https://openvibe.help/api/v1/articles?q=help')));
            const apiSearch = await (await fetch(net.base + '/api/v1/docs/search?q=stream')).json();
            assert.ok(apiSearch.local.length >= 0 && Array.isArray(apiSearch.network.results));
            assert.ok(apiSearch.network.results.some((r) => r.title === 'Streaming guide'));
        }

        // ── A doc embeds another site's doc by reference (rendered through the safe renderer) ──
        {
            const { text } = await get(net.base, '/docs/other');
            assert.ok(text.includes('From OpenVibe.Live'), 'the embed names its source site');
            assert.ok(text.includes('Publish from any browser.'));
            assert.ok(text.includes('POST /whip.'));
            assert.ok(!text.includes('<script>bad()</script>'), 'remote Markdown cannot inject HTML');
            assert.ok(text.includes('&lt;script&gt;bad()&lt;/script&gt;'));
            assert.ok(text.includes('https://openvibe.live/docs/whip'), 'the embed links to the original');
            assert.ok(fetchCalls.some((u) => u === 'https://openvibe.live/api/v1/docs/whip'), 'the embed read the API');
        }

        // ── Related docs come from the same topic graph as nextHops (network manifests) ──
        {
            const { text } = await get(net.base, '/docs/guide');
            assert.ok(text.includes('Related docs'));
            assert.ok(text.includes('Remote guide'), 'a related doc from a nextHops site');
            assert.ok(text.includes('https://openvibe.tools/docs/remote') || /https:\/\/openvibe\.[a-z]+\/docs\/remote/.test(text));
            assert.ok(fetchCalls.some((u) => u.endsWith('/docs.json')), 'a related site manifest was read');
            const hops = require('../agent-hospitality').nextHops('tools', { seed: 'https://openvibe.tools/docs/guide', count: 3 });
            assert.ok(hops.some((h) => fetchCalls.some((u) => u.startsWith(h.url.replace(/\/$/, '') + '/docs.json'))), 'fetch used nextHops sites');
        }

        // ── The 404 and search pages still wear the shell ──
        {
            const { res, text } = await get(base, '/docs/does-not-exist');
            assert.equal(res.status, 404);
            assert.ok(text.includes('openvibe-navbar') && text.includes('No such doc'));
        }

        // ── Renderer handles every Shared doc file without leaking raw Markdown ──
        {
            const sharedDocs = path.join(__dirname, '..', 'docs');
            for (const file of fs.readdirSync(sharedDocs).filter((f) => f.endsWith('.md'))) {
                const r = renderMarkdown(fs.readFileSync(path.join(sharedDocs, file), 'utf8'), { slug: file.slice(0, -3), repoUrl: 'https://github.com/OpenVibers/OpenVibe.Shared', blobBase: 'https://github.com/OpenVibers/OpenVibe.Shared/blob/main', repoDir: 'docs' });
                assert.ok(r.title, `${file}: title`);
                assert.ok(r.html.length > 0, `${file}: renders`);
                assert.ok(!r.html.includes('<script'), `${file}: no raw script`);
            }
        }

        // ── Hugging the local docs when a site has no README (generated index) ──
        {
            const bareDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-docs-bare-'));
            fs.writeFileSync(path.join(bareDir, 'alpha.md'), '# Alpha\n\nAlpha answers a question.\n');
            fs.writeFileSync(path.join(bareDir, 'beta.md'), '# Beta\n\nBeta answers another one.\n');
            const bare = express();
            docs.mount(bare, { dir: bareDir, site: { id: 'tools', name: 'OpenVibe.Tools', home: 'https://openvibe.tools' }, network: false });
            const srv = await listen(bare);
            try {
                const { res, text } = await get(srv.base, '/docs');
                assert.equal(res.status, 200);
                assert.ok(text.includes('Alpha') && text.includes('Beta') && text.includes('openvibe-navbar'));
            } finally { srv.server.close(); }
        }

        assert.equal(NETWORK.allDocs, 'https://openvibe.help/docs');
        assert.equal(NETWORK.developers, 'https://openvibe.services');
        console.log('docs: renderer, layout, API, manifest, twins, network search, embeds and related docs passed');
    } finally {
        server.close();
        net.server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
