'use strict';
const assert = require('assert');
const seo = require('../seo');
const icons = require('../ov-icons');

const head = seo.headTags({ title: 'A very long title that certainly goes past the sixty character limit for titles', description: 'd', canonical: 'https://openvibe.tools/', jsonLd: [{ '@type': 'Thing', name: '</script><script>alert(1)' }] });
assert.ok(/<title>[^<]{1,62}<\/title>/.test(head), 'title is clipped');
assert.ok(!head.includes('</script><script>alert'), 'JSON-LD cannot close its script tag');
assert.ok(seo.robotsTxt({ sitemaps: ['https://x.test/sitemap.xml'] }).includes('GPTBot'), 'AI crawlers are named');
for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'ChatGPT-User', 'GPTBot', 'PerplexityBot', 'Perplexity-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'Applebot', 'DuckDuckBot']) {
    assert.ok(seo.robotsTxt({}).includes(`User-agent: ${bot}\n`), `${bot} is welcomed by name`);
}
assert.ok(seo.robotsTxt({}).includes('Content-Signal: search=yes, ai-input=yes, ai-train=yes'), 'AI use allowed in so many words');
assert.ok(seo.robotsTxt({ allowAI: false }).includes('Content-Signal'), 'every bot welcome: a site cannot opt AI out (4.336.0)');
assert.ok(!seo.robotsTxt({ allowAI: false, allow: [], disallow: ['/'] }).includes('Content-Signal'), 'only a deliberate close (a sandbox site) says nothing');
// Open by default (11-21): every page is crawlable; only sign-in plumbing, service-only routes and costly paths stay out.
{
    const txt = seo.robotsTxt({ disallow: ['/auth/', '/api/', '/drive', '/internal/', '/metrics', '/mine'], costly: ['/?'], allow: ['/$', '/docs'], allowAI: false, open: true });
    const dis = txt.split('User-agent: Googlebot')[0].match(/^Disallow: .*$/gm);
    assert.deepStrictEqual(dis, ['Disallow: /auth/', 'Disallow: /internal/', 'Disallow: /metrics', 'Disallow: /?', 'Disallow: /oauth/'], 'pages and the API open; sign-in, service routes and costly paths out');
    assert.ok(/User-agent: \*\nAllow: \/\n/.test(txt) && txt.includes('User-agent: GPTBot') && txt.includes('Content-Signal: search=yes'), 'everyone welcome, AI included, whatever the site passed');
    assert.ok(!/^Disallow: \/$/m.test(seo.robotsTxt({ allow: ['/$'], disallow: ['/'] })), 'a site-wide block no longer closes a site');
    // 4.336.0: a site's own list is kept (one person's links, sign-in screens), costly paths are added, every bot welcome.
    const kept = seo.robotsTxt({ disallow: ['/api/', '/s/', '/drive'], costly: ['/?'], allowAI: false, block: ['GPTBot'] });
    assert.ok(['/api/', '/s/', '/drive', '/?'].every((d) => kept.includes(`Disallow: ${d}\n`)), 'the site\'s own list and the costly paths');
    assert.ok(kept.includes('User-agent: GPTBot') && kept.includes('Content-Signal: search=yes') && !/User-agent: GPTBot\nDisallow: \/\n/.test(kept), 'AI welcome, no bot blocked');
    // 4.368.0: sign-in is kept from every crawler on every site, also one that lists nothing (openvibe.video, 12-06)
    const bare = seo.robotsTxt({ sitemaps: ['https://x.test/sitemap.xml'] });
    assert.strictEqual((bare.match(/^Disallow: \/auth\/$/gm) || []).length, 2, 'for everyone and for the bots welcomed by name');
    assert.ok(/^Disallow: \/oauth\/$/m.test(bare) && !/^Disallow: \/oauth\/$/m.test(seo.robotsTxt({ allow: ['/', '/oauth/docs'] })), 'unless a site opens a page there itself');
    const sandbox = seo.robotsTxt({ disallow: ['/'], allow: [], allowAI: false });
    assert.ok(/User-agent: \*\nDisallow: \/\n/.test(sandbox) && !sandbox.includes('GPTBot'), 'a deliberate close (a sandbox site) is written as given');
}
for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1)', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)', 'meta-externalagent/1.1', 'Mozilla/5.0 (compatible; Google-Extended)', 'facebookexternalhit/1.1', 'PerplexityBot/1.0', 'Mozilla/5.0 (compatible; YandexBot/3.0)']) assert.ok(seo.isCrawler(ua), ua);
for (const ua of ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1', '']) assert.ok(!seo.isCrawler(ua), `a browser is not a crawler: ${ua}`);
assert.ok(!seo.sitemapXml([{ loc: '/relative' }, { loc: 'https://ok.test/' }]).includes('/relative'), 'sitemaps hold absolute URLs only');
assert.ok(seo.llmsTxt({ name: 'X', summary: 's', sections: [] }).startsWith('# X'));

{
    const feed = { title: `News & <Notes> "A" 'B'`, link: 'https://x.test/', description: `Fresh & <new> "A" 'B'`, language: 'en',
        selfUrl: '/feed.xml', items: [
            { title: 'First', link: '/one', description: 'One & <b>', content: '<p>Full & body</p>', author: 'Ada',
                published: '2026-10-01T12:34:56Z', updated: new Date('2026-10-03T08:00:00Z') },
            { title: `T & <t> "q" 'a'`, link: `/two?a=1&b="2"'`, guid: 'urn:x:two', published: new Date('2026-10-02T09:00:00Z') },
        ] };
    const rss = seo.feedXml(feed);
    assert.ok(rss.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'));
    assert.ok(rss.includes(`<title>News &amp; &lt;Notes&gt; &quot;A&quot; &#39;B&#39;</title><link>https://x.test/</link><description>Fresh &amp; &lt;new&gt; &quot;A&quot; &#39;B&#39;</description><language>en</language><lastBuildDate>Sat, 03 Oct 2026 08:00:00 GMT</lastBuildDate><atom:link href="https://x.test/feed.xml" rel="self" type="application/rss+xml"/>`), 'channel elements, updated = newest item');
    assert.ok(rss.includes('<item><title>First</title><link>https://x.test/one</link><guid isPermaLink="true">https://x.test/one</guid><description>One &amp; &lt;b&gt;</description><pubDate>Thu, 01 Oct 2026 12:34:56 GMT</pubDate><author>Ada</author></item>'), 'guid defaults to the link');
    assert.ok(rss.includes('<item><title>T &amp; &lt;t&gt; &quot;q&quot; &#39;a&#39;</title><link>https://x.test/two?a=1&amp;b=%222%22%27</link><guid isPermaLink="false">urn:x:two</guid><pubDate>Fri, 02 Oct 2026 09:00:00 GMT</pubDate></item>'), 'explicit guid, escaped title and link');
    assert.ok(seo.feedXml({ ...feed, items: [{ title: 't', link: `https://x.test/two?a=1&b="2"'` }] }).includes('<link>https://x.test/two?a=1&amp;b=%222%22%27</link>'), 'a valid link is still escaped');
    assert.ok(!seo.feedXml({ ...feed, items: [{ title: 't', link: 'javascript:alert(1)' }] }).includes('javascript:'), 'a non-web link is omitted');
    assert.ok(rss.indexOf('<title>First</title>') < rss.indexOf('urn:x:two'), 'items keep their order');
    for (const m of rss.match(/<pubDate>[^<]*<\/pubDate>|<lastBuildDate>[^<]*<\/lastBuildDate>/g)) assert.match(m, />[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT</, 'RFC 822');

    const atom = seo.feedXml(feed, { format: 'atom' });
    assert.ok(atom.includes(`<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en"><id>https://x.test/</id><title>News &amp; &lt;Notes&gt; &quot;A&quot; &#39;B&#39;</title><subtitle>Fresh &amp; &lt;new&gt; &quot;A&quot; &#39;B&#39;</subtitle><updated>2026-10-03T08:00:00.000Z</updated><author><name>News &amp; &lt;Notes&gt; &quot;A&quot; &#39;B&#39;</name><uri>https://x.test/</uri></author><link rel="alternate" href="https://x.test/"/><link rel="self" href="https://x.test/feed.xml"/>`), 'feed elements, updated = newest item, default feed author');
    assert.ok(atom.includes('<entry><id>https://x.test/one</id><title>First</title><link href="https://x.test/one"/><published>2026-10-01T12:34:56.000Z</published><updated>2026-10-03T08:00:00.000Z</updated><summary>One &amp; &lt;b&gt;</summary><content type="html">&lt;p&gt;Full &amp; body&lt;/p&gt;</content><author><name>Ada</name></author></entry>'));
    assert.ok(atom.includes(`<entry><id>urn:x:two</id><title>T &amp; &lt;t&gt; &quot;q&quot; &#39;a&#39;</title><link href="https://x.test/two?a=1&amp;b=%222%22%27"/><published>2026-10-02T09:00:00.000Z</published><updated>2026-10-02T09:00:00.000Z</updated></entry>`), 'updated falls back to published');
    for (const m of atom.match(/<(published|updated)>[^<]*</g)) assert.match(m, />\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z</, 'RFC 3339');
    assert.ok(seo.feedXml({ ...feed, updated: '2026-09-01T00:00:00Z' }, { format: 'atom' }).includes('<updated>2026-09-01T00:00:00.000Z</updated><author>'), 'feed.updated wins');

    const empty = { title: 'E', link: 'https://x.test/', description: 'd', items: [] };
    assert.match(seo.feedXml(empty), /<channel><title>E<\/title><link>https:\/\/x\.test\/<\/link><description>d<\/description><lastBuildDate>[^<]+GMT<\/lastBuildDate>\n<\/channel><\/rss>\n$/);
    assert.ok(!seo.feedXml(empty).includes('<item>') && !seo.feedXml(empty).includes('atom:link'));
    const emptyAtom = seo.feedXml(empty, { format: 'atom' });
    assert.match(emptyAtom, /<updated>1970-01-01T00:00:00\.000Z<\/updated><author><name>E<\/name><uri>https:\/\/x\.test\/<\/uri><\/author><link rel="alternate" href="https:\/\/x\.test\/"\/>\n<\/feed>\n$/, 'empty feed has the fixed epoch, stable');
    assert.ok(!emptyAtom.includes('<entry>') && !emptyAtom.includes('rel="self"'));
    assert.throws(() => seo.feedXml(feed, { format: 'xml' }), /rss, atom or json/);
}

assert.ok(icons.names().length >= 40);
for (const n of icons.names()) assert.ok(/<(path|circle|rect)/.test(icons.svg(n)), `glyph: ${n}`);
assert.equal(icons.resolve('yt'), 'youtube');
assert.equal(icons.resolve('<img onerror=1>'), 'ov', 'unknown names fall back to the mark');
for (const f of ['../island.js', '../ui.js']) { const m = require(f); assert.equal(typeof (m.start || m.toast), 'function', `${f} loads without a DOM`); }
console.log('shared modules: all checks passed');

// The browser bundles must at least evaluate in a bare global (this caught a missing `root` once).
{
    const vm = require('vm'); const fs = require('fs'); const path = require('path');
    for (const f of ['footer.js', 'navbar.js', 'island.js', 'ui.js', 'ov-icons.js', 'history.js', 'sso-client.js', 'panels.js', 'shipped.js']) {
        const ctx = vm.createContext({ console });
        ctx.globalThis = ctx; ctx.window = ctx; ctx.self = ctx;
        ctx.localStorage = { getItem: () => null, setItem() {} }; ctx.location = { hostname: 'openvibe.tools', href: 'https://openvibe.tools/' };
        assert.doesNotThrow(() => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx), `${f} evaluates`);
    }
    const ctx = vm.createContext({ console }); ctx.globalThis = ctx; ctx.window = ctx; ctx.location = { hostname: 'openvibe.media', href: 'https://openvibe.media/' }; ctx.localStorage = { getItem: () => null, setItem() {} };
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8'), ctx);
    const html = ctx.OpenVibeFooter.buildHTML({ service: 'media', variant: 'full' });
    assert.ok(html.includes('Legal') && html.includes('ovf-brand'), 'footer renders without chrome data');
    // Every footer carries the "shipped X ago" line and an Updates link (the shared update system).
    assert.ok(html.includes('data-ov-shipped="latest"'), 'the shipped line is in the footer');
    assert.ok(html.includes('https://openvibe.network/updates?site=openvibe.media'), 'Updates defaults to the network log for this host');
    const own = ctx.OpenVibeFooter.buildHTML({ service: 'media', variant: 'compact', updates: '/updates' });
    assert.ok(own.includes('href="/updates"') && own.includes('data-ov-shipped="latest"'), 'a site with its own log links to it, compact too');
    const off = ctx.OpenVibeFooter.buildHTML({ service: 'media', variant: 'full', shipped: false });
    assert.ok(!off.includes('data-ov-shipped') && !off.includes('>Updates<'), 'shipped: false leaves it out');
    // "Report a problem" (4.10.0): a ticket on openvibe.help naming this site and page, the page without its query or
    // fragment (a sign-in code or a token can ride there); server-rendered, the plain form.
    assert.ok(html.includes('data-ov-report>Report a problem</a>'), 'the full footer has Report a problem');
    assert.ok(own.includes('data-ov-report>Report a problem</a>'), 'the compact footer has it too');
    const rp = vm.createContext({ console, URLSearchParams }); rp.globalThis = rp; rp.window = rp; rp.localStorage = { getItem: () => null, setItem() {} };
    rp.location = { protocol: 'https:', hostname: 'www.openvibe.live', origin: 'https://www.openvibe.live', pathname: '/@kim', href: 'https://www.openvibe.live/@kim?code=SECRET#t=1' };
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8'), rp);
    const rh = rp.OpenVibeFooter.buildHTML({ service: 'live', variant: 'compact' });
    assert.ok(rh.includes(`href="https://openvibe.help/tickets/new?site=openvibe.live&amp;page=${encodeURIComponent('https://www.openvibe.live/@kim')}"`), rh.match(/href="[^"]*tickets\/new[^"]*"/));
    assert.ok(!rh.includes('SECRET'), 'the query never reaches the link');
    const srv = require('../footer-server').ssr({ service: 'live', variant: 'full' });
    assert.ok(srv.includes('href="https://openvibe.help/tickets/new" data-ov-report'), 'server-rendered: the plain form');
    for (const [host, id] of [['openvibe.wiki', 'wiki'], ['openvibe.live', 'live'], ['pdf.openvibe.tools', 'pdf'], ['openvibe.tools', 'tools'], ['openre.stream', 'openre']]) {
        const c2 = vm.createContext({ console }); c2.globalThis = c2; c2.window = c2; c2.location = { hostname: host, href: `https://${host}/` }; c2.localStorage = { getItem: () => null, setItem() {} };
        vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8'), c2);
        assert.strictEqual(c2.OpenVibeFooter.detectService(), id, `detectService on ${host}`);
    }
    console.log('browser bundles evaluate: ok');
}

// A WebSite's publisher (@id OpenVibe's Organization) resolves on the page: headTags adds the Organization when it is missing.
{
    const withSite = seo.headTags({ title: 'Chat', canonical: 'https://openvibe.chat/', jsonLd: [seo.jsonLd.website({ name: 'Chat', url: 'https://openvibe.chat/' })] });
    assert.strictEqual((withSite.match(/"@type":"Organization"/g) || []).length, 1, 'the Organization joins a WebSite');
    const both = seo.headTags({ title: 'Live', jsonLd: [seo.jsonLd.website({ name: 'Live', url: 'https://openvibe.live/' }), seo.jsonLd.organization({ description: 'x' })] });
    assert.strictEqual((both.match(/"@type":"Organization"/g) || []).length, 1, 'never twice');
    // Every page carries the organization and its site now (the owner, 12-27); a page that opts out gets neither.
    assert.ok(seo.headTags({ title: 'T', canonical: 'https://openvibe.chat/x', jsonLd: [{ '@type': 'Thing' }] }).includes('Organization'), 'a page that names neither gets the Organization');
    assert.ok(!seo.headTags({ title: 'T', jsonLd: [{ '@type': 'Thing' }], siteNodes: false }).includes('Organization'), 'siteNodes: false adds none');
}
