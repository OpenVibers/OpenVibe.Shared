'use strict';
const assert = require('assert');
const seo = require('../seo');

for (const name of ['llmsFull', 'pageSummary', 'feedXml', 'feedLinkTags']) assert.strictEqual(typeof seo[name], 'function', `${name} resolves`);

const full = seo.llmsFull({ site: { name: 'Example', url: 'https://example.test/' }, summary: '  A useful  site ',
    sections: [
        { title: 'Guide', url: '/guide', body: 'First paragraph.\n\nSecond paragraph.' },
        { title: 'Short', url: '/short', body: 'abcdefghijklmnop', maxChars: 7 },
    ] });
assert.ok(full.startsWith(seo.llmsTxt({ name: 'Example', summary: '  A useful  site ', agents: false })), 'reuses the llms.txt header');
assert.match(full, /## Guide\n\nhttps:\/\/example\.test\/guide\n\nFirst paragraph\.\n\nSecond paragraph\./);
assert.match(full, /## Short\n\nhttps:\/\/example\.test\/short\n\nabcdef…/);
assert.strictEqual(seo.llmsFull({ site: 'X', maxTotal: 0 }), '');
assert.strictEqual(seo.llmsFull({ site: 'X', summary: 'text', maxTotal: 12 }).length, 12);
assert.ok(!full.includes('abcdefghijklmnop'), 'per-section limit applies');

const page = seo.pageSummary({ title: '<Guide & More>', summary: 'A "short" <script>alert(1)</script> & guide',
    facts: [['<Topic>', 'A & B']], url: 'https://example.test/?a=1&b=2', updated: '2026-10-01' });
assert.strictEqual(page.meta, 'A &quot;short&quot; &lt;script&gt;alert(1)&lt;/script&gt; &amp; guide');
assert.deepStrictEqual(page.jsonLd, { '@context': 'https://schema.org', '@type': 'WebPage',
    name: '<Guide & More>', url: 'https://example.test/?a=1&b=2',
    abstract: 'A "short" <script>alert(1)</script> & guide', dateModified: '2026-10-01' });
assert.match(page.html, /^<section data-ov-summary hidden>/);
assert.match(page.html, /<dt>&lt;Topic&gt;<\/dt><dd>A &amp; B<\/dd>/);
assert.match(page.html, /href="https:\/\/example\.test\/\?a=1&amp;b=2"/);
assert.ok(!page.html.includes('<script>'), 'HTML fields are escaped');
assert.ok(seo.jsonLdTag(page.jsonLd).includes('\\u003cscript>'), 'JSON-LD tag safely serializes raw data');

const item = { title: 'One & <Two>', url: '/one?a=1&b=2', id: 'urn:example:one',
    published: '2026-10-01T12:34:56Z', updated: '2026-10-02T10:00:00Z',
    summary: 'A <b>summary</b> & more', author: 'A & B' };
const feed = { title: 'News & Notes', link: 'https://example.test/', description: 'A <feed>',
    updated: '2026-10-02T10:00:00Z', items: [item] };
const rss = seo.feedXml(feed, { format: 'rss' });
assert.match(rss, /<rss version="2\.0"><channel>/);
assert.match(rss, /<link>https:\/\/example\.test\/one\?a=1&amp;b=2<\/link>/);
assert.match(rss, /<guid isPermaLink="false">urn:example:one<\/guid>/);
assert.match(rss, /<pubDate>Thu, 01 Oct 2026 12:34:56 GMT<\/pubDate>/);
assert.match(rss, /<lastBuildDate>Fri, 02 Oct 2026 10:00:00 GMT<\/lastBuildDate>/);
assert.match(rss, /<description>A &lt;b&gt;summary&lt;\/b&gt; &amp; more<\/description>/);
assert.match(rss, /<author>A &amp; B<\/author>/);
assert.ok(!rss.includes('<b>summary</b>'));
assert.match(seo.feedXml({ ...feed, items: [{ title: 'A & B', url: '/plain' }] }), /<guid isPermaLink="true">https:\/\/example\.test\/plain<\/guid>/);
assert.match(seo.feedXml({ ...feed, items: [{ ...item, id: 'urn:one&two' }] }), /<guid isPermaLink="false">urn:one&amp;two<\/guid>/);
const atom = seo.feedXml(feed, { format: 'atom' });
assert.match(atom, /<feed xmlns="http:\/\/www\.w3\.org\/2005\/Atom">/);
assert.match(atom, /<link href="https:\/\/example\.test\/one\?a=1&amp;b=2"\/>/);
assert.match(atom, /<id>urn:example:one<\/id>/);
assert.match(atom, /<published>2026-10-01T12:34:56\.000Z<\/published>/);
assert.match(atom, /<updated>2026-10-02T10:00:00\.000Z<\/updated>/);
assert.match(atom, /<summary>A &lt;b&gt;summary&lt;\/b&gt; &amp; more<\/summary>/);
assert.match(atom, /<author><name>A &amp; B<\/name><\/author>/);
// Item images (M60): RSS media:thumbnail (namespace only when used) and Atom enclosure; absent images
// leave both formats byte-identical.
const rssImage = seo.feedXml({ ...feed, items: [{ ...item, image: 'https://example.test/t/1.jpg?w=480&fmt=webp' }] }, { format: 'rss' });
assert.match(rssImage, /xmlns:media="http:\/\/search\.yahoo\.com\/mrss\//);
assert.match(rssImage, /<media:thumbnail url="https:\/\/example\.test\/t\/1\.jpg\?w=480&amp;fmt=webp"\/>/);
assert.ok(!rss.includes('media:thumbnail') && !rss.includes('xmlns:media'), 'no image, no media namespace');
const atomImage = seo.feedXml({ ...feed, items: [{ ...item, image: '/t/1.webp' }] }, { format: 'atom' });
assert.match(atomImage, /<link rel="enclosure" type="image\/webp" href="https:\/\/example\.test\/t\/1\.webp"\/>/);
// The full MediaHub URL shape: a .jpg path asking for fmt=webp is WebP, never labelled JPEG.
const atomFmtImage = seo.feedXml({ ...feed, items: [{ ...item, image: 'https://example.test/t/1.jpg?w=480&fmt=webp' }] }, { format: 'atom' });
assert.match(atomFmtImage, /<link rel="enclosure" type="image\/webp" href="https:\/\/example\.test\/t\/1\.jpg\?w=480&amp;fmt=webp"\/>/);
assert.ok(!atomFmtImage.includes('image\/jpeg'), 'fmt=webp is not mislabelled jpeg');
// An unknown fmt proves nothing: the enclosure stays, the unverified type is omitted.
const atomUnknownFmt = seo.feedXml({ ...feed, items: [{ ...item, image: 'https://example.test/t/1.jpg?fmt=xyz' }] }, { format: 'atom' });
assert.match(atomUnknownFmt, /<link rel="enclosure" href="https:\/\/example\.test\/t\/1\.jpg\?fmt=xyz"\/>/);
// Non-HTTP(S) image URLs are rejected outright in both formats.
for (const bad of ['data:image/png;base64,AAAA', 'ftp://example.test/t/1.png']) {
    assert.ok(!seo.feedXml({ ...feed, items: [{ ...item, image: bad }] }, { format: 'atom' }).includes('enclosure'), `atom rejects ${bad}`);
    const badRss = seo.feedXml({ ...feed, items: [{ ...item, image: bad }] }, { format: 'rss' });
    assert.ok(!badRss.includes('media:thumbnail') && !badRss.includes('xmlns:media'), `rss rejects ${bad}`);
}
assert.ok(!atom.includes('enclosure'), 'no image, no enclosure');
// Feed-level Atom author (RFC 4287 §4.1.1): from publisher or default site name/url; escaped.
const pubAtom = seo.feedXml({ ...feed, publisher: { name: 'Example & <Co>', url: '/about' } }, { format: 'atom' });
assert.match(pubAtom, /<updated>2026-10-02T10:00:00\.000Z<\/updated><author><name>Example &amp; &lt;Co&gt;<\/name><uri>https:\/\/example\.test\/about<\/uri><\/author><link rel="alternate"/);
assert.match(seo.feedXml({ ...feed, publisher: 'Plain Publisher' }, { format: 'atom' }), /<author><name>Plain Publisher<\/name><uri>https:\/\/example\.test\/<\/uri><\/author>/);
assert.match(atom, /<author><name>News &amp; Notes<\/name><uri>https:\/\/example\.test\/<\/uri><\/author>/, 'default feed author is the title and feed URL');
// No clock in feeds: an empty feed without `updated` uses the fixed epoch, so its ETag is stable.
const emptyFeed = { title: 'Empty', link: 'https://example.test/', description: 'Nothing yet', items: [] };
const emptyAtomA = seo.feedXml(emptyFeed, { format: 'atom' });
const emptyAtomB = seo.feedXml(emptyFeed, { format: 'atom' });
assert.strictEqual(emptyAtomA, emptyAtomB, 'empty feed is byte-identical between calls');
assert.ok(emptyAtomA.includes('<updated>1970-01-01T00:00:00.000Z</updated>'), 'empty feed fixed epoch (Atom)');
assert.ok(seo.feedXml(emptyFeed, { format: 'rss' }).includes('<lastBuildDate>Thu, 01 Jan 1970 00:00:00 GMT</lastBuildDate>'), 'empty feed fixed epoch (RSS)');
assert.ok(seo.feedXml({ ...emptyFeed, updated: '2026-12-01T00:00:00Z' }, { format: 'atom' }).includes('<updated>2026-12-01T00:00:00.000Z</updated>'), 'explicit updated wins on an empty feed');
assert.match(seo.feedXml(emptyFeed, { format: 'atom' }), /<author><name>Empty<\/name><uri>https:\/\/example\.test\/<\/uri><\/author>/, 'empty feed still has its feed-level author');
// Publisher text is normalized for XML 1.0: forbidden controls, lone surrogates and U+FFFE/U+FFFF are dropped before
// escaping, and the parsed Atom tree carries the clean author name and URI.
const { DOMParser } = require('linkedom');
const dirtyPublisher = seo.feedXml({ ...feed, publisher: { name: 'Open\u0001Vibe\u000B & Co\uFFFE', url: 'https://example.test/\u0002about' } }, { format: 'atom' });
const parsed = new DOMParser().parseFromString(dirtyPublisher, 'text/xml');
const authorName = parsed.querySelector('author name');
const authorUri = parsed.querySelector('author uri');
assert.strictEqual(authorName && authorName.textContent, 'OpenVibe & Co', 'publisher name parsed clean from Atom');
assert.strictEqual(authorUri && authorUri.textContent, 'https://example.test/about', 'publisher URI parsed clean from Atom');
assert.ok(!/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(dirtyPublisher), 'no XML 1.0 forbidden characters in the feed');
const parsedClean = new DOMParser().parseFromString(pubAtom, 'text/xml');
assert.strictEqual(parsedClean.querySelector('author name').textContent, 'Example & <Co>', 'escaped publisher name parses back');
const jsonFeed = seo.feedXml({ ...feed, selfUrl: 'https://example.test/feed.json' }, { format: 'json' });
const jf = JSON.parse(jsonFeed);
assert.strictEqual(jf.version, 'https://jsonfeed.org/version/1.1');
assert.strictEqual(jf.title, 'News & Notes');
assert.strictEqual(jf.home_page_url, 'https://example.test/');
assert.strictEqual(jf.feed_url, 'https://example.test/feed.json');
assert.strictEqual(jf.description, 'A <feed>');
assert.deepStrictEqual(jf.authors, [{ name: 'News & Notes', url: 'https://example.test/' }]);
assert.deepStrictEqual(jf.items[0], {
    id: 'urn:example:one', url: 'https://example.test/one?a=1&b=2', title: 'One & <Two>',
    content_text: 'A <b>summary</b> & more',
    date_published: '2026-10-01T12:34:56.000Z', date_modified: '2026-10-02T10:00:00.000Z',
    authors: [{ name: 'A & B' }],
});
assert.strictEqual(seo.feedJson(feed), seo.feedXml(feed, { format: 'json' }), 'feedJson and feedXml agree');
const jfImage = JSON.parse(seo.feedXml({ ...feed, items: [{ ...item, image: '/t/1.webp' }] }, { format: 'json' }));
assert.strictEqual(jfImage.items[0].image, 'https://example.test/t/1.webp');
const jfBadImage = JSON.parse(seo.feedXml({ ...feed, items: [{ ...item, image: 'data:image/png;base64,AAAA' }] }, { format: 'json' }));
assert.ok(!Object.hasOwn(jfBadImage.items[0], 'image'), 'non-HTTP image omitted from JSON Feed');
const jfEmpty = seo.feedXml(emptyFeed, { format: 'json' });
assert.strictEqual(jfEmpty, seo.feedXml(emptyFeed, { format: 'json' }), 'empty JSON feed is deterministic');
const jfTitleOnly = JSON.parse(seo.feedXml({ ...feed, items: [{ title: 'Only a title', url: '/t' }] }, { format: 'json' }));
assert.strictEqual(jfTitleOnly.items[0].content_text, 'Only a title', 'title is the content_text fallback');
const jfZero = JSON.parse(seo.feedXml({ ...feed, items: [{ title: 'Zero id', link: '/zero', id: 0 }] }, { format: 'json' }));
assert.strictEqual(jfZero.items[0].id, '0', 'explicit numeric id 0 is preserved');
const jfLinkless = JSON.parse(seo.feedXml({ ...feed, items: [{ title: 'No link', id: 'stable-1', published: '2026-10-01T00:00:00Z', updated: '2026-10-02T00:00:00Z' }] }, { format: 'json' }));
assert.strictEqual(jfLinkless.items[0].id, 'stable-1');
assert.ok(!Object.hasOwn(jfLinkless.items[0], 'url'), 'linkless item omits url');
assert.strictEqual(jfLinkless.items[0].date_published, '2026-10-01T00:00:00.000Z');
assert.strictEqual(jfLinkless.items[0].date_modified, '2026-10-02T00:00:00.000Z');
const jfUpdatedOnly = JSON.parse(seo.feedXml({ ...feed, items: [{ title: 'Updated only', id: 'u1', updated: '2026-10-02T00:00:00Z' }] }, { format: 'json' }));
assert.ok(!Object.hasOwn(jfUpdatedOnly.items[0], 'date_published'), 'updated does not become date_published');
assert.strictEqual(jfUpdatedOnly.items[0].date_modified, '2026-10-02T00:00:00.000Z');
assert.throws(() => seo.feedXml({ ...feed, items: [{ title: 'No id', link: '' }, { title: 'Still none' }] }, { format: 'json' }), /stable id or url/);
assert.throws(() => seo.feedXml({ ...feed, items: [{ title: 'A', id: 'same' }, { title: 'B', id: 'same' }] }, { format: 'json' }), /duplicate JSON Feed item id/);
const jfBadLinks = JSON.parse(seo.feedXml({ ...feed, link: 'https://[', selfUrl: '   ', items: [
    { title: 'Keep id', link: 'https://[', id: 'keep-id' }, { title: 'Whitespace link', link: '   ', id: 'space-id' },
] }, { format: 'json' }));
assert.ok(!Object.hasOwn(jfBadLinks, 'home_page_url'), 'malformed feed link omitted');
assert.ok(!Object.hasOwn(jfBadLinks, 'feed_url'), 'whitespace self URL omitted');
assert.strictEqual(jfBadLinks.items[0].id, 'keep-id');
assert.ok(!Object.hasOwn(jfBadLinks.items[0], 'url'), 'malformed item permalink omitted');
assert.strictEqual(jfBadLinks.items[1].id, 'space-id');
assert.ok(!Object.hasOwn(jfBadLinks.items[1], 'url'), 'whitespace item link omitted');
assert.throws(() => seo.feedXml({ ...feed, link: '   ', items: [{ title: 'No id', link: '   ' }] }, { format: 'json' }), /stable id or url/);
const jfAbsLink = JSON.parse(seo.feedXml({ ...feed, link: '   ', items: [{ title: 'Absolute', link: 'https://example.test/ok', id: 'abs' }] }, { format: 'json' }));
assert.ok(!Object.hasOwn(jfAbsLink, 'home_page_url'));
assert.strictEqual(jfAbsLink.items[0].url, 'https://example.test/ok');
const jfBadPub = JSON.parse(seo.feedXml({ ...feed, link: '   ', publisher: { name: 'P', url: 'https://[' }, items: [{ title: 'X', id: 'x' }] }, { format: 'json' }));
assert.ok(!Object.hasOwn(jfBadPub.authors[0], 'url'));
const badLinks = seo.feedLinkTags({ rss: 'https://[', atom: 'javascript:alert(1)', json: '   ' });
assert.strictEqual(badLinks, '', 'malformed or non-HTTP feed discovery links are omitted');
const rootLinks = seo.feedLinkTags({ rss: '/feed.xml', atom: '/feeds/main.atom', json: '/feed.json', title: 'X' });
assert.ok(rootLinks.includes('href="/feed.xml"') && rootLinks.includes('href="/feeds/main.atom"') && rootLinks.includes('href="/feed.json"'), 'root-relative discovery links are preserved');
const relativeLinks = seo.feedLinkTags({ rss: 'feeds/rss.xml', atom: 'https://[', json: 'javascript:alert(1)' });
assert.ok(relativeLinks.includes('href="feeds/rss.xml"') && !relativeLinks.includes('https://[') && !relativeLinks.includes('javascript:'));
const mixedLinks = seo.feedLinkTags({ rss: 'https://[', atom: 'https://example.test/atom' });
assert.match(mixedLinks, /application\/atom\+xml/);
assert.ok(!mixedLinks.includes('https://['));
assert.throws(() => seo.feedXml(feed, { format: 'xml' }), /rss, atom or json/);
const links = seo.feedLinkTags({ rss: 'https://example.test/feed?a=1&b=2', atom: 'https://example.test/atom',
    json: 'https://example.test/feed.json', title: 'News "A"' });
assert.match(links, /type="application\/rss\+xml" title="News &quot;A&quot;" href="https:\/\/example\.test\/feed\?a=1&amp;b=2"/);
assert.match(links, /type="application\/atom\+xml"/);
assert.match(links, /type="application\/feed\+json" title="News &quot;A&quot;" href="https:\/\/example\.test\/feed\.json"/);

const rating = seo.jsonLd.aggregateRating({ ratingValue: 4.5, ratingCount: 20 });
assert.deepStrictEqual([rating['@type'], rating.ratingValue, rating.ratingCount], ['AggregateRating', 4.5, 20]);
const review = seo.jsonLd.review({ reviewBody: 'Useful', author: 'Ada', rating: 5, itemReviewed: { '@type': 'Product', name: 'Kit' } });
assert.strictEqual(review.reviewRating.ratingValue, 5);
assert.deepStrictEqual(review.author, { '@type': 'Person', name: 'Ada' });
const product = seo.jsonLd.product({ name: 'Kit', url: 'https://example.test/kit', brand: 'Example', aggregateRating: rating, review });
assert.strictEqual(product['@type'], 'Product');
assert.deepStrictEqual(product.brand, { '@type': 'Brand', name: 'Example' });
assert.strictEqual(product.aggregateRating, rating);
assert.strictEqual(product.review, review);
assert.deepStrictEqual(seo.jsonLd.imageGallery(['https://example.test/a.jpg', { url: 'https://example.test/b.jpg', caption: 'Second', width: 800 }]).map((x) => x['@type']), ['ImageObject', 'ImageObject']);
assert.strictEqual(seo.jsonLd.imageGallery([{ url: 'https://example.test/b.jpg', caption: 'Second' }])[0].caption, 'Second');
assert.deepStrictEqual(seo.jsonLd.videoObject({ name: 'Demo', thumbnailUrl: 'https://example.test/demo.jpg', uploadDate: '2026-10-01' }), seo.jsonLd.video({ name: 'Demo', thumbnailUrl: 'https://example.test/demo.jpg', uploadDate: '2026-10-01' }));

// Video sitemaps (Google's sitemap-video/1.1): the namespace only when a video is listed; an entry missing a required
// part (thumbnail, title, description, a file or a player) is left out; text is escaped and clipped.
const plain = seo.sitemapXml([{ loc: 'https://example.test/' }]);
assert.ok(!plain.includes('xmlns:video'), 'no video namespace without videos');
const vmap = seo.sitemapXml([
    { loc: 'https://example.test/v/1', lastmod: '2026-10-20', videos: [{
        thumbnail_loc: 'https://cdn.test/1.jpg', title: 'Tom & Jerry <live>', description: 'A "stream" recording', content_loc: 'https://cdn.test/1.mp4',
        player_loc: 'https://example.test/v/1', duration: 600.4, view_count: 12, publication_date: '2026-10-20T13:26:38.000Z',
        uploader: 'Ada', uploader_info: 'https://example.test/@ada', live: false }] },
    { loc: 'https://example.test/v/2', videos: [{ thumbnail_loc: 'https://cdn.test/2.jpg', title: 'No file', description: 'x' }] },
    { loc: 'https://example.test/v/3', videos: [{ thumbnail_loc: 'https://cdn.test/3.jpg', title: 'Long', description: 'y', player_loc: 'https://example.test/v/3', duration: 40000 }] },
]);
assert.ok(vmap.includes('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"'));
assert.ok(vmap.includes('<url><loc>https://example.test/v/1</loc><lastmod>2026-10-20</lastmod><video:video><video:thumbnail_loc>https://cdn.test/1.jpg</video:thumbnail_loc>'
    + '<video:title>Tom &amp; Jerry &lt;live&gt;</video:title><video:description>A &quot;stream&quot; recording</video:description>'
    + '<video:content_loc>https://cdn.test/1.mp4</video:content_loc><video:player_loc>https://example.test/v/1</video:player_loc>'
    + '<video:duration>600</video:duration><video:view_count>12</video:view_count><video:publication_date>2026-10-20T13:26:38.000Z</video:publication_date>'
    + '<video:uploader info="https://example.test/@ada">Ada</video:uploader><video:live>no</video:live></video:video></url>'), vmap);
assert.ok(vmap.includes('<url><loc>https://example.test/v/2</loc></url>'), 'an entry with no file or player is dropped, the page stays');
assert.ok(/<loc>https:\/\/example\.test\/v\/3<\/loc><video:video>(?:(?!<video:duration>).)*<\/video:video>/.test(vmap), 'a duration over 8 hours is left out');
assert.ok(seo.sitemapXml([{ loc: 'https://example.test/', videos: [{ thumbnail_loc: 'https://cdn.test/t.jpg', title: 'T', description: 'D'.repeat(3000), player_loc: 'https://example.test/' }] }]).includes(`${'D'.repeat(2048)}</video:description>`), 'descriptions are clipped to 2,048');

// Rich-result nodes for the content surfaces that already exist: only the properties a page really has are written.
const ev = seo.jsonLd.event({ name: 'A channel went live', startDate: '2026-10-29T10:00:00.000Z', url: 'https://example.test/#event-live.stream.started', organizer: 'OpenVibe.Live' });
assert.strictEqual(ev['@type'], 'Event');
assert.strictEqual(ev.name, 'A channel went live');
assert.strictEqual(ev.startDate, '2026-10-29T10:00:00.000Z');
assert.deepStrictEqual(ev.organizer, { '@type': 'Organization', name: 'OpenVibe.Live' });
assert.ok(!('endDate' in ev) && !('eventStatus' in ev) && !('location' in ev), 'fields the page lacks are left out');

const job = seo.jsonLd.jobPosting({ title: 'Engineer', url: 'https://example.test/jobs/1', description: 'Build things', datePosted: '2026-10-01', hiringOrganization: 'Acme', jobLocationType: 'TELECOMMUTE' });
assert.deepStrictEqual([job['@type'], job.title, job.datePosted, job.jobLocationType], ['JobPosting', 'Engineer', '2026-10-01', 'TELECOMMUTE']);
assert.deepStrictEqual(job.hiringOrganization, { '@type': 'Organization', name: 'Acme' });
assert.ok(!('jobLocation' in job) && !('baseSalary' in job));

const recipe = seo.jsonLd.recipe({ name: 'Beans', recipeIngredient: ['Beans', 'Rice'], recipeInstructions: ['Cook.', { '@type': 'HowToStep', text: 'Eat.' }], image: 'https://example.test/beans.jpg' });
assert.deepStrictEqual([recipe['@type'], recipe.name, recipe.recipeIngredient, recipe.image], ['Recipe', 'Beans', ['Beans', 'Rice'], 'https://example.test/beans.jpg']);
assert.deepStrictEqual(recipe.recipeInstructions, [{ '@type': 'HowToStep', text: 'Cook.' }, { '@type': 'HowToStep', text: 'Eat.' }]);

const dataset = seo.jsonLd.dataset({ name: 'Design page arena', description: 'Blind votes', creator: 'OpenVibe.Bench', distribution: { '@type': 'DataDownload', contentUrl: 'https://example.test/d.jsonl' } });
assert.deepStrictEqual([dataset['@type'], dataset.name, dataset.creator.name], ['Dataset', 'Design page arena', 'OpenVibe.Bench']);
assert.ok(!('license' in dataset), 'no license claim when the site states none');
// One script per node, plus the Organization every page carries (a page that names neither its site nor OpenVibe gets it).
assert.strictEqual(seo.headTags({ title: 'T', canonical: 'https://example.test/', jsonLd: [ev, job, recipe, dataset] }).match(/application\/ld\+json/g).length, 5, 'one script per node');
assert.strictEqual(seo.headTags({ title: 'T', canonical: 'https://example.test/', siteNodes: false, jsonLd: [ev, job, recipe, dataset] }).match(/application\/ld\+json/g).length, 4, 'and none added for a page that opts out');

console.log('seo: all checks passed');

// A title that already names the site gets no " · Site" suffix ("What shipped on OpenVibe.Work · OpenVibe.Work", 11-02).
{
    const seoMod = require('../seo');
    const t = (o) => seoMod.headTags(o).match(/<title>([^<]*)/)[1];
    assert.strictEqual(t({ title: 'What shipped on OpenVibe.Work', titleSuffix: ' · OpenVibe.Work' }), 'What shipped on OpenVibe.Work');
    assert.strictEqual(t({ title: 'Jobs in Berlin', titleSuffix: ' · OpenVibe.Work' }), 'Jobs in Berlin · OpenVibe.Work');
}
