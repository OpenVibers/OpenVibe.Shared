'use strict';
/**
 * The site's glossary in llms.txt (plan-link-graph-1218.md, piece 7: "the glossary in each site's llms.txt"): the
 * network's term registry turned into the one section every site uses, and one registry version always gives one
 * llms.txt.
 */
const assert = require('assert');
const seo = require('../seo');

const terms = [
    { id: 'tunnel', label: 'Tailscale Funnel', url: 'https://openvibe.wiki/t/tailscale-funnel', summary: 'Expose a service to the internet', site: 'wiki', kind: 'concept' },
    { id: 'live', label: 'Live', url: 'https://openvibe.live/', summary: 'Streams and channels', site: 'live', kind: 'site' },
    { id: 'connect', label: 'Connect', url: '/connect/', summary: 'Install OpenVibe\non your own devices', site: 'network', kind: 'tool' },
    { id: 'no-page', label: 'Nowhere', summary: 'no page to link to', site: 'live' },
    { id: 'no-label', url: 'https://openvibe.live/x', site: 'live' },
];

// The site's own terms only; a term without a page and a term without a name are left out.
const sec = seo.glossarySection(terms, { site: 'live' });
assert.strictEqual(sec.title, 'Glossary');
assert.deepStrictEqual(sec.links.map((l) => l.title), ['Live']);
assert.strictEqual(sec.links[0].url, 'https://openvibe.live/');
assert.strictEqual(sec.links[0].note, 'Streams and channels');

// Every site's terms: sorted by label, the summary on one line, a relative url made absolute.
const all = seo.glossarySection(terms, { base: 'https://openvibe.network' });
assert.deepStrictEqual(all.links.map((l) => l.title), ['Connect', 'Live', 'Tailscale Funnel']);
assert.strictEqual(all.links[0].url, 'https://openvibe.network/connect/');
assert.strictEqual(all.links[0].note, 'Install OpenVibe on your own devices');
assert.strictEqual(all.links[1].note, 'Streams and channels');

// The same registry version gives the same glossary, and the same page under two names is one link.
assert.deepStrictEqual(seo.glossarySection(terms), seo.glossarySection(terms));
assert.deepStrictEqual(
    seo.glossarySection([{ label: 'Live', url: 'https://openvibe.live/' }, { label: 'Live again', url: 'https://openvibe.live/' }]).links.map((l) => l.title),
    ['Live']);

// The registry carries hundreds of terms; the list stays readable.
assert.strictEqual(seo.glossarySection(terms, { limit: 2 }).links.length, 2);
assert.strictEqual(seo.glossarySection(terms, { limit: 0 }).links.length, 0);

// The registry's answer is { version, terms: [...] }; a site hands over the whole answer or the list in it.
assert.deepStrictEqual(seo.glossarySection({ version: 'v1', terms }).links, seo.glossarySection(terms).links);
assert.deepStrictEqual(seo.glossarySection({ version: 'v1' }).links, []);

// The site's llms.txt carries the glossary, after its own sections.
const txt = seo.llmsTxt({
    agents: false, name: 'Example', summary: 'An example site.', base: 'https://openvibe.network',
    sections: [{ title: 'Pages', links: [{ title: 'Home', url: '/' }] }],
    glossary: terms,
});
assert.match(txt, /## Glossary\n\n- \[Connect\]\(https:\/\/openvibe\.network\/connect\/\): Install OpenVibe on your own devices/, 'the glossary is a section');
assert.ok(txt.indexOf('## Pages') < txt.indexOf('## Glossary'), "the site's own sections come first");

// Without terms there is no glossary section at all.
const plain = seo.llmsTxt({ agents: false, name: 'Example', summary: 'An example site.', sections: [{ title: 'Pages', links: [{ title: 'Home', url: '/' }] }] });
assert.ok(!plain.includes('Glossary'), 'no glossary section without terms');
assert.strictEqual(seo.llmsTxt({ agents: false, name: 'Example', summary: 's', glossary: [] }), seo.llmsTxt({ agents: false, name: 'Example', summary: 's' }), 'an empty registry changes nothing');

// A registry page keeps its own url: a Markdown twin of it is not what the registry named.
const md = seo.llmsTxt({ agents: false, name: 'Example', summary: 's', markdown: true, base: 'https://openvibe.live', glossary: [{ label: 'Live', url: 'https://openvibe.live/channels/one' }] });
assert.match(md, /- \[Live\]\(https:\/\/openvibe\.live\/channels\/one\)/, 'the registry url is kept');
assert.ok(!md.includes('.md)'), 'no twin of a registry page');

// A site that built the section itself hands it over as it is.
const built = seo.llmsTxt({ agents: false, name: 'Example', summary: 's', glossary: seo.glossarySection(terms, { site: 'wiki' }) });
assert.match(built, /## Glossary\n\n- \[Tailscale Funnel\]\(https:\/\/openvibe\.wiki\/t\/tailscale-funnel\): Expose a service to the internet/);

console.log('llms glossary: ok');
