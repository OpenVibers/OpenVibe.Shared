'use strict';
// One description of a page gives every representation (4.463.0; the owner, 2026-12-16: "a shared unified SEO type
// system"): head, JSON-LD, the Link header, the sitemap entry, the feed item, the llms.txt line, and the rules a page
// is held to (problems), so a site's own test can assert `describe(page).problems` is empty.
const assert = require('node:assert/strict');
const seo = require('../seo');
const { describe, readingEase, TYPES } = require('../seo-types');

const live = describe({ type: 'live', site: 'live', path: '/@alex', title: 'Alex is live: building a robot',
    answer: 'Alex is live now, building a small robot and taking questions in chat.', image: 'https://openvibe.media/o/thumb.jpg',
    author: { name: 'Alex', url: 'https://openvibe.live/@alex' }, media: { started: '2026-12-17T07:00:00Z', embed: 'https://openvibe.live/embed/alex' },
    facts: [{ label: 'Watching now', value: 12, at: '2026-12-17T07:30:00Z' }] });
assert.deepEqual(live.problems, [], 'a complete live page passes');
assert.equal(live.url, 'https://openvibe.live/@alex');
const v = live.jsonLd[0];
assert.equal(v['@type'], 'VideoObject');
assert.equal(v.publication['@type'], 'BroadcastEvent');
assert.equal(v.publication.isLiveBroadcast, true);
assert.equal(v.publisher['@id'], 'https://openvibe.network/#org', 'one OpenVibe publisher everywhere');
assert.ok(live.head.includes('<title>Alex is live: building a robot · OpenVibe.Live</title>'), live.head.slice(0, 200));
assert.ok(live.head.includes('<link rel="canonical" href="https://openvibe.live/@alex">') && live.head.includes('og:type" content="video.other"'));
assert.ok(live.head.includes('"@type":"BroadcastEvent"'), 'JSON-LD is in the head');
assert.ok(/@alex\.md>; rel="alternate"; type="text\/markdown"/.test(live.linkHeader), live.linkHeader);
const xml = seo.sitemapXml([live.sitemap]);
assert.ok(xml.includes('<video:live>yes</video:live>') && xml.includes('<video:uploader>Alex</video:uploader>'), 'the live video reaches the sitemap');
assert.equal(live.feedItem.link, 'https://openvibe.live/@alex');
assert.deepEqual(live.llms, { title: 'Alex is live: building a robot', url: 'https://openvibe.live/@alex', note: 'Alex is live now, building a small robot and taking questions in chat.' });
assert.deepEqual(live.facts, [{ label: 'Watching now', value: 12, at: '2026-12-17T07:30:00.000Z' }]);
assert.ok(live.share && live.share.url === live.url && live.share.agents === 'https://openvibe.network/agents');
assert.ok(live.share.text.includes(live.answer) && live.share.text.includes(live.url) && live.share.text.includes('https://openvibe.network/agents'), 'share text carries the answer, canonical URL and the network front door');
assert.equal(live.shareText, live.share.text);
const untitled = describe({ type: 'item', site: 'live', path: '/x', answer: '', title: 'A page without an answer' });
assert.ok(untitled.share && untitled.share.text.includes(untitled.title) && untitled.share.text.includes('https://openvibe.network/agents'), 'share text falls back to the title');

// The canonical is parsed once and normalized in both share fields: root URLs with a query or explicit
// default port are valid, spaces are encoded and copied links stay intact.
const portRoot = describe({ type: 'item', site: 'live', url: 'https://openvibe.live:443', title: 'Root page', answer: 'One clear sentence explains this page to a reader.' });
assert.ok(!portRoot.problems.some((p) => p.startsWith('canonical ')), 'explicit default port is a valid canonical');
assert.equal(portRoot.share.url, 'https://openvibe.live/');
assert.ok(portRoot.share.text.includes('https://openvibe.live/'));
const queryRoot = describe({ type: 'item', site: 'live', url: 'https://openvibe.live?q=open vibe', title: 'Root query', answer: 'One clear sentence explains this page to a reader.' });
assert.ok(!queryRoot.problems.some((p) => p.startsWith('canonical ')), 'root URL with a query is a valid canonical');
assert.equal(queryRoot.share.url, 'https://openvibe.live/?q=open%20vibe', 'normalized URL');
assert.ok(queryRoot.share.text.includes(queryRoot.share.url), 'both share fields carry the same normalized URL');
assert.ok(!queryRoot.share.text.includes('open vibe'), 'no raw space in shared link');
const spacedPath = describe({ type: 'item', site: 'live', url: 'https://openvibe.live/a b', title: 'Spaced path', answer: 'One clear sentence explains this page to a reader.' });
assert.equal(spacedPath.share.url, 'https://openvibe.live/a%20b');
assert.ok(spacedPath.share.text.includes('https://openvibe.live/a%20b'));

// Share only a valid absolute HTTPS canonical on our sites: off-network, http and relative URLs stay out of share fields.
for (const url of ['http://example.com/x', 'https://example.com/x', '/relative', '//example.com/x', '']) {
    const d = describe({ type: 'item', site: 'live', url: url || '/relative', title: 'A page title', answer: 'One clear sentence explains this page to a reader.' });
    assert.equal(d.share, null, `no share link for ${url || '(empty)'}`);
    assert.equal(d.shareText, '', `no share text for ${url || '(empty)'}`);
}

// The rules: each type's needs, the answer's length and plainness, internal words, our own canonical, dated facts.
const bad = describe({ type: 'live', url: 'http://example.com/x', title: 'X',
    answer: 'The comprehensive multidimensional streaming visualization infrastructure leverages heterogeneous computational methodologies for default_stream undefined.',
    facts: [{ label: 'Viewers', value: 3 }] });
const expected = [/live needs media\.started/, /live needs image/, /reads hard/, /internal word/, /not an absolute https address on an OpenVibe site/, /fact "Viewers" has no date/];
const missing = expected.filter((want) => !bad.problems.some((p) => want.test(p)));
assert.deepEqual(missing, [], `every rule fires: ${JSON.stringify(bad.problems)}`);
assert.ok(describe({ type: 'item', site: 'wiki', path: '/x', title: 'X', answer: 'a'.repeat(161) }).problems.some((p) => /161 characters/.test(p)));
assert.throws(() => describe({ type: 'livestream' }), /unknown type "livestream"/, 'a typo never ships');

// Every type renders, names OpenVibe where it publishes, and keeps a canonical on its site.
const base = { site: 'tools', path: '/qr', title: 'QR code maker', answer: 'Make a QR code for any link or text, free, in your browser.',
    image: 'https://openvibe.media/o/qr.png', author: { name: 'Ada' }, published: '2026-12-01', updated: '2026-12-16', starts: '2026-12-20T18:00:00Z',
    media: { started: '2026-12-17T07:00:00Z', uploaded: '2026-12-10', duration: 95, embed: 'https://openvibe.tools/embed/qr' },
    qa: [{ q: 'Is it free?', a: 'Yes.' }], items: [{ name: 'QR', url: 'https://openvibe.tools/qr' }] };
const failures = TYPES.map((type) => {
    const d = describe({ ...base, type });
    const wrong = [];
    if (d.problems.length) wrong.push(`problems ${JSON.stringify(d.problems)}`);
    if (!(d.jsonLd.length >= 1 && d.jsonLd.every((x) => x['@context'] === 'https://schema.org'))) wrong.push('no JSON-LD');
    if (!(d.head.includes('application/ld+json') && d.head.includes('rel="canonical"'))) wrong.push('head incomplete');
    if (!(d.share && d.share.text.includes(d.url) && d.share.text.includes('https://openvibe.network/agents'))) wrong.push('share text incomplete');
    return wrong.length ? `${type}: ${wrong.join('; ')}` : null;
}).filter(Boolean);
assert.deepEqual(failures, [], 'every type renders cleanly');
assert.equal(describe({ ...base, type: 'home', path: '/', searchUrl: 'https://openvibe.tools/search?q={q}' }).jsonLd[0].potentialAction['@type'], 'SearchAction');
assert.equal(describe({ ...base, type: 'article', news: true }).jsonLd[0]['@type'], 'NewsArticle');

// Follow on a person's own page names them: the username derives from supported canonical Live/Network
// /@handle routes, an explicit actionContext or action context username wins, and invalid hosts/routes/handles
// or non-person pages keep the {username} template.
const followPage = describe({ ...base, site: 'live', type: 'live', path: '/@alex', media: { started: '2026-12-17T10:00:00Z' }, image: 'https://openvibe.live/t.jpg', actions: ['follow'] });
assert.deepEqual(followPage.problems, []);
assert.ok(followPage.actions[0].api.includes('/channel/alex/follow'), `follow names the person: ${followPage.actions[0].api}`);
assert.ok(followPage.actions[0].cli.includes('npx openvibe follow alex'), `follow cli names the person: ${followPage.actions[0].cli}`);
const followOverride = describe({ ...base, site: 'network', type: 'profile', path: '/@alex', author: { name: 'Alex' }, actions: ['follow'], actionContext: { username: 'bob' } });
assert.ok(followOverride.actions[0].api.includes('/channel/bob/follow'), 'explicit actionContext username wins over the path');
const followEntryOverride = describe({ ...base, site: 'live', type: 'live', path: '/@alex', media: { started: '2026-12-17T10:00:00Z' }, image: 'https://openvibe.live/t.jpg', actions: [{ id: 'follow', context: { username: 'carol' } }] });
assert.ok(followEntryOverride.actions[0].api.includes('/channel/carol/follow'), 'explicit action entry username wins over the path');
const watchPage = describe({ ...base, site: 'live', type: 'live', path: '/watch', media: { started: '2026-12-17T10:00:00Z' }, image: 'https://openvibe.live/t.jpg', actions: ['follow'] });
assert.ok(watchPage.actions[0].api.includes('/channel/{username}/follow'), 'a non-person page keeps the fill-in template');
const foreignProfile = describe({ ...base, site: 'live', type: 'profile', url: 'https://example.org/@alex', author: { name: 'Alex' }, actions: ['follow'] });
assert.ok(foreignProfile.actions[0].api.includes('/channel/{username}/follow'), 'a foreign host cannot supply a person handle');
const shortHandle = describe({ ...base, site: 'live', type: 'live', path: '/@ab', media: { started: '2026-12-17T10:00:00Z' }, image: 'https://openvibe.live/t.jpg', actions: ['follow'] });
assert.ok(shortHandle.actions[0].api.includes('/channel/{username}/follow'), 'an invalid handle keeps the template');
const extraPath = describe({ ...base, site: 'live', type: 'live', path: '/@alex/extra', media: { started: '2026-12-17T10:00:00Z' }, image: 'https://openvibe.live/t.jpg', actions: ['follow'] });
assert.ok(extraPath.actions[0].api.includes('/channel/{username}/follow'), 'a route outside /@handle keeps the template');
const otherSite = describe({ ...base, site: 'tools', type: 'live', path: '/@alex', media: { started: '2026-12-17T10:00:00Z' }, image: 'https://openvibe.live/t.jpg', actions: ['follow'] });
assert.ok(otherSite.actions[0].api.includes('/channel/{username}/follow'), 'only supported Live/Network person hosts infer a handle');
// Reading ease: plain sentences score high, dense ones low.
assert.ok(readingEase('Make a QR code for any link. It is free.') > 70);
assert.ok(readingEase('Comprehensive multidimensional infrastructure leverages heterogeneous methodologies.') < 30);
// Question pages carry their words: natural {question, answer} items (and pairs) render into the FAQPage,
// and a qa item without both halves is a problem, never a silent empty Question.
const qaPage = describe({ ...base, type: 'question', qa: [
    { question: 'How do I go live?', answer: 'Open the studio and press live.' },
    ['Is it free?', 'Yes, streaming is free.'],
    { q: 'Do I need OBS?', a: 'No, the browser studio works.' },
] });
assert.deepEqual(qaPage.problems, []);
assert.deepEqual(qaPage.jsonLd[0].mainEntity.map((e) => [e.name, e.acceptedAnswer.text]), [
    ['How do I go live?', 'Open the studio and press live.'],
    ['Is it free?', 'Yes, streaming is free.'],
    ['Do I need OBS?', 'No, the browser studio works.'],
]);
assert.ok(describe({ ...base, type: 'question', qa: [{ question: 'How do I go live?' }] }).problems.length > 0, 'a question without an answer is a problem');
assert.ok(describe({ ...base, type: 'question', qa: [] }).problems.length > 0, 'an empty qa list is a problem');
console.log('seo-types: ok');
