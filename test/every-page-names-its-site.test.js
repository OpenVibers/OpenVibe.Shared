'use strict';
// Every page says which site it belongs to and that the site is part of OpenVibe (the owner, 12-27: "pages say what they
// belong to"): seo.headTags gives a page that names neither the Organization and the WebSite of its canonical address,
// read from the public directory. A page that says so itself is left alone.
//   node test/every-page-names-its-site.test.js
const assert = require('node:assert/strict');
const seo = require('../seo');

const types = (html) => [...html.matchAll(/"@type":"([A-Za-z]+)"/g)].map((m) => m[1]);
const wiki = seo.headTags({ title: 'Mars', description: 'A page about Mars.', canonical: 'https://openvibe.wiki/wiki/Mars', jsonLd: [{ '@context': 'https://schema.org', '@type': 'TechArticle', headline: 'Mars' }] });
assert.ok(types(wiki).includes('Organization'), 'the organization');
assert.ok(types(wiki).includes('WebSite'), 'the site');
assert.match(wiki, /"@id":"https:\/\/openvibe\.wiki\/#site"/, 'the site is the one the canonical names');
assert.match(wiki, /"name":"OpenVibe\.Wiki"/, 'by its name in the directory');
assert.match(wiki, /"publisher":\{"@id":"https:\/\/openvibe\.network\/#org"\}/, 'and it belongs to OpenVibe');
assert.match(wiki, /"sameAs":\[/, 'the organization carries its sameAs');

// A page that names its site keeps its own; one that names only a WebSite still gets the organization.
const own = seo.headTags({ title: 'Home', canonical: 'https://openvibe.wiki/', jsonLd: [seo.jsonLd.website({ name: 'Mine', url: 'https://openvibe.wiki/' })] });
assert.strictEqual((own.match(/"@type":"WebSite"/g) || []).length, 1, 'never twice');
assert.ok(types(own).includes('Organization'), 'a WebSite alone still gets its publisher');
// An address that is not one of our sites gets the organization and no invented site.
const other = seo.headTags({ title: 'X', canonical: 'https://example.test/x' });
assert.ok(types(other).includes('Organization') && !types(other).includes('WebSite'), 'no site is invented');
// A page kept out of the index is left as it was: no nodes are added to it.
const hidden = seo.headTags({ title: 'Page 2', canonical: 'https://openvibe.wiki/x?page=2', robots: 'noindex,follow' });
assert.ok(!types(hidden).includes('Organization') && !types(hidden).includes('WebSite'), 'a noindex page gets none');
// A page that opts out is left as it was.
const bare = seo.headTags({ title: 'X', canonical: 'https://openvibe.wiki/x', siteNodes: false });
assert.ok(!types(bare).includes('Organization') && !types(bare).includes('WebSite'), 'siteNodes: false');
// A page that writes one @graph keeps one script: the nodes join the graph.
const graph = seo.headTags({ title: 'Mars', canonical: 'https://openvibe.wiki/wiki/Mars', jsonLd: { '@context': 'https://schema.org', '@graph': [{ '@type': 'TechArticle', headline: 'Mars' }] } });
assert.strictEqual((graph.match(/application\/ld\+json/g) || []).length, 1, 'still one script');
const parsed = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(graph)[1]);
assert.ok(parsed['@graph'].some((n) => n['@type'] === 'WebSite') && parsed['@graph'].some((n) => n['@type'] === 'Organization'), 'both nodes are in the graph');
assert.strictEqual(parsed['@graph'][0]['@type'], 'TechArticle', "the page's own first node stays first");
assert.strictEqual(parsed['@graph'][parsed['@graph'].length - 1]['@type'], 'WebSite', 'and the two new nodes go last');

// A page that writes no structured data at all gets one graph of its own, never two scripts.
const none = seo.headTags({ title: 'X', canonical: 'https://openvibe.wiki/x' });
assert.strictEqual((none.match(/application\/ld\+json/g) || []).length, 1, 'one script when the page writes none');
const alone = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(none)[1]);
assert.strictEqual(alone['@context'], 'https://schema.org');
assert.ok(alone['@graph'].some((n) => n['@type'] === 'Organization') && alone['@graph'].some((n) => n['@type'] === 'WebSite'), 'the two nodes are in it');
// A page that writes one @graph naming its own site keeps one WebSite, and gets the organization in the same script.
const inGraph = seo.headTags({ title: 'Home', canonical: 'https://openvibe.wiki/', jsonLd: { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite', '@id': 'https://openvibe.wiki/#site', name: 'Mine', url: 'https://openvibe.wiki/', publisher: { '@id': 'https://openvibe.network/#org' } }] } });
assert.strictEqual((inGraph.match(/"@type":"WebSite"/g) || []).length, 1, 'a site named inside a graph is not named again');
assert.strictEqual((inGraph.match(/application\/ld\+json/g) || []).length, 1, 'one script');
assert.match(inGraph, /"@type":"Organization"/, 'the organization joins the graph');

console.log('every page names its site: site, organization and sameAs on every head');
