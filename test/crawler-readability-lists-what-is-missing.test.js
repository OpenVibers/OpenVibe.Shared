'use strict';
// The crawler check lists what a page is missing (the owner, 12-27: "improve agent parsing and readability"): a good page
// has no problems, a broken one is named problem by problem, the Markdown twin must carry the page's words and links,
// and a running site is read one request a second.
//   node test/crawler-readability-lists-what-is-missing.test.js
const assert = require('node:assert/strict');
const audit = require('../scripts/crawler-readability');

const words = 'The recording of the stream, its clips, the chat log and the Rundown are all here. '.repeat(12);
const ld = (list) => list.map((n) => '<script type="application/ld+json">' + JSON.stringify(n) + '</script>').join('\n');
const good = '<!doctype html><html><head><title>A recording</title>'
    + '<link rel="canonical" href="https://openvibe.video/watch?v=1">'
    + '<link rel="alternate" type="text/markdown" href="/watch.md?v=1">'
    + '<link rel="alternate" type="application/rss+xml" href="/feed.xml">'
    + ld([
        { '@context': 'https://schema.org', '@type': 'Organization', '@id': 'https://openvibe.network/#org', name: 'OpenVibe', sameAs: ['https://github.com/OpenVibers', 'https://openvibe.live'] },
        { '@context': 'https://schema.org', '@type': 'WebSite', '@id': 'https://openvibe.video/#site', name: 'OpenVibe.Video', url: 'https://openvibe.video/', publisher: { '@id': 'https://openvibe.network/#org' } },
        { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Home', item: 'https://openvibe.video/' }, { '@type': 'ListItem', position: 2, name: 'A recording', item: 'https://openvibe.video/watch?v=1' }] },
        { '@context': 'https://schema.org', '@type': 'VideoObject', name: 'A recording of the stream', description: 'The recording of the stream, its clips, the chat log and the Rundown are all here.', thumbnailUrl: 'https://openvibe.media/t.jpg', uploadDate: '2026-12-01T10:00:00Z', duration: 'PT3600S', transcript: 'The recording of the stream', contentUrl: 'https://openvibe.media/v.mp4', clip: [{ '@type': 'Clip', name: 'A clip', startOffset: 10, endOffset: 40 }], author: { '@type': 'Person', name: 'Ada' } },
    ])
    + '</head><body><main><h1>A recording of the stream</h1><p>' + words + '</p>'
    + '<p>Published <time datetime="2026-12-01T10:00:00Z">1 December 2026</time> by Ada.</p>'
    + '<table><caption>Parts</caption><tr><th>Part</th><th>Length</th></tr><tr><td>One</td><td>10 s</td></tr></table>'
    + '<img src="/t.jpg" alt="The stream">'
    + '<a href="https://openvibe.community/p/abc">The post about it</a></main></body></html>';

const clean = audit.page(good, { url: 'https://openvibe.video/watch?v=1', type: 'video' });
assert.deepStrictEqual(clean.problems, [], 'a page that has everything is clean: ' + JSON.stringify(clean.problems));
assert.equal(clean.found, 'video');

const broken = audit.page('<html><head><title>x</title></head><body><h1>One</h1><h1>Two</h1><h3>Skipped</h3>'
    + '<p>Short.</p><p>Written on 3 March 2026.</p><table><tr><td>a</td><td>b</td></tr></table><img src="/a.png">'
    + '<script type="application/ld+json">{ not json </script>'
    + ld([{ '@context': 'https://schema.org', '@type': 'Product', name: 'A thing nobody can see here', offers: { price: '1', priceCurrency: 'USD' } }])
    + '</body></html>', { url: 'https://openvibe.deals/x', type: 'video' });
const codes = new Set(broken.problems.map((p) => p.code));
for (const code of ['many-h1', 'heading-order', 'no-main', 'thin', 'img-no-alt', 'date-not-time', 'table-no-headers', 'no-canonical', 'no-markdown-link', 'no-feed-link', 'structured-data-broken', 'no-website', 'no-organization', 'no-breadcrumbs', 'wrong-type', 'schema-not-on-page', 'no-related-links']) {
    assert.ok(codes.has(code), 'the check names ' + code);
}
assert.ok(broken.problems.every((p) => typeof p.message === 'string' && p.message.length > 5), 'every problem says what is wrong');

// A page states its own title and description in its head: a node that repeats them is on the page.
const summary = audit.page('<html><head><title>A short page</title><meta name="description" content="What this page is about.">'
    + '<link rel="canonical" href="https://openvibe.wiki/x">'
    + ld([{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'A short page', description: 'What this page is about.' }])
    + '</head><body><main><h1>A short page</h1><p>' + words + '</p></main></body></html>', { url: 'https://openvibe.wiki/x' });
assert.ok(!summary.problems.some((p) => p.code === 'schema-not-on-page'), 'the title and description count as words the page shows');

// A page that states its summary for agents in its own head shows it; a post with no picture is not asked for an image, a
// post that shows one is.
const summaryPage = '<html><head><title>A page</title><meta name="ai-summary" content="A summary written for agents.">'
    + '<link rel="canonical" href="https://openvibe.wiki/x">'
    + ld([{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'A page', description: 'A summary written for agents.' }])
    + '</head><body><main><h1>A page</h1><p>' + words + '</p></main></body></html>';
assert.ok(!audit.page(summaryPage, { url: 'https://openvibe.wiki/x' }).problems.some((p) => p.code === 'schema-not-on-page'), 'the summary a page writes for agents counts as words the page shows');
const textOnly = '<html><head><title>A post</title><link rel="canonical" href="https://openvibe.blog/x">'
    + ld([{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: 'A post', datePublished: '2026-12-01T10:00:00Z', dateModified: '2026-12-02T10:00:00Z', author: { '@type': 'Person', name: 'Ada' } }])
    + '</head><body><main><article><h1>A post</h1><p>' + words + '</p></article></main></body></html>';
assert.ok(!audit.page(textOnly, { url: 'https://openvibe.blog/x', type: 'blog' }).problems.some((p) => p.code === 'schema-incomplete'), 'a post with no picture is not asked for an image');
const withPicture = textOnly.replace('<h1>A post</h1>', '<h1>A post</h1><img src="/p.jpg" alt="A picture">');
assert.ok(audit.page(withPicture, { url: 'https://openvibe.blog/x', type: 'blog' }).problems.some((p) => p.code === 'schema-incomplete' && /image/.test(p.message)), 'a post that shows a picture names it');

// A tool may be said as a SoftwareApplication as well as a WebApplication (an AI model served over an API is the first).
const toolPage = (type) => '<html><head><title>A model</title><link rel="canonical" href="https://openvibe.exchange/models/a">'
    + ld([{ '@context': 'https://schema.org', '@type': type, name: 'A model', url: 'https://openvibe.exchange/models/a' }])
    + '</head><body><main><h1>A model</h1><p>' + words + '</p></main></body></html>';
assert.ok(!audit.page(toolPage('SoftwareApplication'), { url: 'https://openvibe.exchange/models/a', type: 'tool' }).problems.some((p) => p.code === 'wrong-type'), 'a SoftwareApplication is a tool');
assert.ok(!audit.page(toolPage('WebApplication'), { url: 'https://openvibe.exchange/models/a', type: 'tool' }).problems.some((p) => p.code === 'wrong-type'), 'so is a WebApplication');
assert.ok(audit.page(toolPage('Product'), { url: 'https://openvibe.exchange/models/a', type: 'tool' }).problems.some((p) => p.code === 'wrong-type'), 'a product is not');

// A date inside a person's own words or code is theirs: only a short line the site writes is asked to be a <time>.
const theirs = audit.page('<html><head><title>x</title></head><body><main><h1>A paste</h1><p>' + words + '</p>'
    + '<pre>invite code 8AKKY5 (2026-12-28 published)</pre>'
    + '<p>This long paragraph mentions 3 March 2026 in the middle of a sentence that goes on and on, well past eighty characters, so it is the writer\'s date and not a line the site wrote.</p>'
    + '</main></body></html>', { url: 'https://openvibe.community/p/x' });
assert.ok(!theirs.problems.some((p) => p.code === 'date-not-time'), 'no date-not-time for a writer\'s own dates');
const ours = audit.page('<html><head><title>x</title></head><body><main><h1>A paste</h1><p>' + words + '</p><p>Published 3 March 2026</p></main></body></html>', { url: 'https://openvibe.community/p/x' });
assert.strictEqual(ours.problems.filter((p) => p.code === 'date-not-time').length, 1, 'one short line the site wrote is named once');
const titles = audit.page('<html><head><title>x</title></head><body><main><h1>The wire</h1><p>' + words + '</p>'
    + '<ul><li><a href="https://example.gov/x" rel="nofollow">PM Letter to NHS workers: 23 December 2026</a></li></ul>'
    + '<h2><a href="/p/1">My recap of 3 March 2026</a></h2><p class="meta">Published <a href="/u/ana">Ana</a> on 3 March 2026</p>'
    + '</main></body></html>', { url: 'https://openvibe.news/wire' });
assert.strictEqual(titles.problems.filter((p) => p.code === 'date-not-time').length, 1, 'a date inside a headline or a link is part of the title; the line around a name is the site\'s');

const md = '# A recording of the stream\n\n' + words + '\n\n[The post about it](https://openvibe.community/p/abc)\n';
assert.deepStrictEqual(audit.twin({ html: good, markdown: md, url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems, []);
const thinTwin = audit.twin({ html: good, markdown: '# A recording of the stream', url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems.map((p) => p.code);
assert.ok(thinTwin.includes('markdown-twin-thin') && thinTwin.includes('markdown-twin-links'), 'a twin with only the title is named');
assert.ok(audit.twin({ html: good, markdown: '', url: 'https://openvibe.video/watch?v=1' }).problems.some((p) => p.code === 'markdown-twin-missing'));

// A twin that writes the page's links relative to the page is read as a browser reads them; a page whose content moves is
// read twice, so one link gone is not a twin that drops links, while a twin with none of them is.
const relativePage = good.replace('https://openvibe.community/p/abc', '/p/abc');
const relativeTwin = md.replace('https://openvibe.community/p/abc', '/p/abc');
assert.deepStrictEqual(audit.twin({ html: relativePage, markdown: relativeTwin, url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems.filter((p) => p.code.startsWith('markdown-twin')), [], 'relative links on both sides are the same link');
const twoLinks = good.replace('<a href="https://openvibe.community/p/abc">The post about it</a>', '<a href="https://openvibe.community/p/abc">The post about it</a> <a href="https://openvibe.live/@ada">The channel</a>');
assert.ok(!audit.twin({ html: twoLinks, markdown: md, url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems.some((p) => p.code === 'markdown-twin-links'), 'one link gone out of two');
assert.ok(audit.twin({ html: twoLinks, markdown: '# A recording of the stream', url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems.some((p) => p.code === 'markdown-twin-links'), 'none of them');

// PR #1317 review (5): a malformed href is a link that goes nowhere, listed like any other page, never a TypeError.
const badHref = good.replace('</main>', '<a href="https://[bad">a broken link</a><a href="http://a b/">another</a></main>');
assert.deepStrictEqual(audit.page(badHref, { url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems, [], 'the page check reads past a malformed href');
assert.deepStrictEqual(audit.twin({ html: badHref, markdown: md, url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems, [], 'the twin check reads past a malformed href');
const onlyBad = good.replace('<a href="https://openvibe.community/p/abc">The post about it</a>', '<a href="https://[bad">a broken link</a>');
assert.ok(audit.page(onlyBad, { url: 'https://openvibe.video/watch?v=1', type: 'video' }).problems.some((p) => p.code === 'no-related-links'), 'a malformed link is not a link to another site');
(async () => {
    const asked = [];
    const files = {
        '/robots.txt': { type: 'text/plain', body: 'User-agent: *\nAllow: /\n' },
        '/llms.txt': { type: 'text/plain', body: '# OpenVibe.Video\n\n## The rest of OpenVibe\n' + Array.from({ length: 30 }, (_, i) => '- [Site ' + i + '](https://openvibe.s' + i + '.test/): x. Map: https://openvibe.s' + i + '.test/llms.txt').join('\n') + '\n\n## What an agent can do here\n' },
        '/sitemap.xml': { type: 'application/xml', body: '<urlset><url><loc>https://openvibe.video/</loc><lastmod>2026-12-27</lastmod></url><url><loc>https://openvibe.video/watch?v=1</loc></url></urlset>' },
        '/': { type: 'text/html', body: good, etag: '"a"' },
        '/watch?v=1': { type: 'text/html', body: good, etag: '"b"' },
    };
    const fake = async (url, opts) => {
        const u = new URL(url);
        asked.push(u.pathname + u.search);
        const file = files[u.pathname + u.search];
        if (!file) return { status: 404, url, headers: { get: () => null }, text: async () => '' };
        const markdown = opts && /text\/markdown/.test((opts.headers && opts.headers.accept) || '');
        return { status: 200, url, headers: { get: (h) => (h === 'content-type' ? (markdown ? 'text/markdown' : file.type) : h === 'etag' ? (file.etag || '') : null) }, text: async () => (markdown ? md : file.body) };
    };
    const result = await audit.site({ base: 'https://openvibe.video', pages: ['/', '/watch?v=1:video'], gapMs: 0, fetch: fake });
    assert.deepStrictEqual(result.problems, [], 'the site files are all there: ' + JSON.stringify(result.problems));
    const watch = result.pages[1];
    assert.deepStrictEqual(result.pages[0].problems, [], 'the home page is clean');
    assert.ok(watch.problems.some((p) => p.code === 'sitemap-no-lastmod'), 'the sitemap entry without a lastmod is named');
    assert.ok(asked.includes('/robots.txt') && asked.includes('/llms.txt') && asked.includes('/sitemap.xml'), 'every discovery file is read');
    files['/llms.txt'] = { type: 'text/plain', body: '# OpenVibe.Video\n' };
    const worse = await audit.site({ base: 'https://openvibe.video', pages: ['/'], gapMs: 0, fetch: async (url, opts) => {
        const r = await fake(url, opts);
        if (opts && /text\/markdown/.test((opts.headers && opts.headers.accept) || '')) return { ...r, headers: { get: (h) => (h === 'content-type' ? 'text/html' : '"a"') } };
        return r;
    } });
    const siteCodes = worse.problems.map((p) => p.code);
    assert.ok(siteCodes.includes('llms-no-tail') && siteCodes.includes('llms-no-account'), 'a thin llms.txt is named');
    assert.ok(worse.pages[0].problems.some((p) => p.code === 'markdown-twin-missing'), 'a page that answers HTML to Accept: text/markdown is named');
    // A sitemap index names the sitemaps: the pages in them are found there.
    files['/sitemap.xml'] = { type: 'application/xml', body: '<sitemapindex><sitemap><loc>https://openvibe.video/sitemaps/pages.xml</loc></sitemap><sitemap><loc>https://openvibe.video/sitemaps/videos.xml</loc></sitemap></sitemapindex>' };
    files['/sitemaps/pages.xml'] = { type: 'application/xml', body: '<urlset><url><loc>https://openvibe.video/</loc><lastmod>2026-12-27</lastmod></url></urlset>' };
    files['/sitemaps/videos.xml'] = { type: 'application/xml', body: '<urlset><url><loc>https://openvibe.video/watch?v=1</loc><lastmod>2026-12-26</lastmod></url></urlset>' };
    const indexed = await audit.site({ base: 'https://openvibe.video', pages: ['/', '/watch?v=1:video'], gapMs: 0, fetch: fake });
    assert.deepStrictEqual(indexed.pages.map((p) => p.problems.filter((x) => x.code.startsWith('sitemap'))), [[], []], 'a page in a sitemap the index names is found');
    assert.deepStrictEqual(indexed.sitemaps, ['https://openvibe.video/sitemaps/pages.xml', 'https://openvibe.video/sitemaps/videos.xml']);
    console.log('crawler readability: a good page is clean, a broken one is named problem by problem');
})().catch((e) => { console.error(e); process.exit(1); });
