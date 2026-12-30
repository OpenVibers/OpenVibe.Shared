'use strict';
// Every page says which site it belongs to and that the site is part of OpenVibe (the owner, 12-27: "pages say what they
// belong to"): seo.headTags gives a page that names neither the Organization and the WebSite of its canonical address,
// read from the public directory. A page that says so itself is left alone.
//   node test/every-page-names-its-site.test.js
const assert = require('node:assert/strict');
const seo = require('../seo');

const ldOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap((m) => { const j = JSON.parse(m[1]); return Array.isArray(j['@graph']) ? j['@graph'] : [j]; });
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

// 12-29 (the browser check on open.shoes and openre.stream): the site is called what the page calls it, and a WebSite
// the page names for the same address, even inside another node, is never joined by a second one.
const shoes = ldOf(seo.headTags({ title: 'Shoes', siteName: 'Open.Shoes', canonical: 'https://open.shoes/shoes' }));
const shoeSites = shoes.filter((n) => n['@type'] === 'WebSite');
assert.strictEqual(shoeSites.length, 1, 'one site');
assert.strictEqual(shoeSites[0].name, 'Open.Shoes', "named by the page's siteName, not the directory's OpenVibe.Shoes");
assert.strictEqual(ldOf(seo.headTags({ title: 'X', siteName: '  ', canonical: 'https://open.shoes/x' })).find((n) => n['@type'] === 'WebSite').name, 'OpenVibe.Shoes', 'a blank siteName keeps the directory name');
const nested = ldOf(seo.headTags({ title: 'Updates', siteName: 'OpenRe.Stream', canonical: 'https://openre.stream/updates', jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', '@id': 'https://openre.stream/updates#page', name: 'Updates', isPartOf: { '@type': 'WebSite', '@id': 'https://openre.stream/#site', name: 'OpenRe.Stream', url: 'https://openre.stream/' } }] }));
assert.ok(!nested.some((n) => n['@type'] === 'WebSite'), 'a WebSite inside a WebPage is not named again at the top');
assert.ok(nested.some((n) => n['@id'] === 'https://openvibe.network/#org'), 'and the page still gets its publisher');
const elsewhere = ldOf(seo.headTags({ title: 'X', siteName: 'OpenRe.Stream', canonical: 'https://openre.stream/x', jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebPage', isPartOf: { '@type': 'WebSite', url: 'https://example.test/' } }] }));
assert.strictEqual(elsewhere.filter((n) => n['@type'] === 'WebSite' && n['@id'] === 'https://openre.stream/#site').length, 1, 'a nested WebSite for another address does not stand in for this one');

// PR #1317 review (3): an Organization that is not OpenVibe (the maker a page is about) does not stand in for OpenVibe.
const maker = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Valve', url: 'https://www.valvesoftware.com/' };
const aboutMaker = ldOf(seo.headTags({ title: 'Valve', canonical: 'https://openvibe.wiki/wiki/Valve', jsonLd: [maker] }));
assert.ok(aboutMaker.some((n) => n['@id'] === 'https://openvibe.network/#org'), 'a page naming another organization still gets OpenVibe');
assert.ok(aboutMaker.some((n) => n['@type'] === 'WebSite' && n['@id'] === 'https://openvibe.wiki/#site'), 'and its own site');
assert.ok(aboutMaker.some((n) => n.name === 'Valve'), "the page's own organization stays");
const siteAndMaker = ldOf(seo.headTags({ title: 'Home', canonical: 'https://openvibe.wiki/', jsonLd: [seo.jsonLd.website({ name: 'OpenVibe.Wiki', url: 'https://openvibe.wiki/' }), maker] }));
const publisher = siteAndMaker.find((n) => n['@type'] === 'WebSite').publisher['@id'];
assert.ok(siteAndMaker.some((n) => n['@id'] === publisher), "the WebSite's publisher @id resolves to a node on the page");
// OpenVibe's own Organization, written by the page, is not named twice.
const ownOrg = ldOf(seo.headTags({ title: 'Home', canonical: 'https://openvibe.wiki/', jsonLd: [seo.jsonLd.website({ name: 'OpenVibe.Wiki', url: 'https://openvibe.wiki/' }), seo.jsonLd.organization()] }));
assert.strictEqual(ownOrg.filter((n) => n['@type'] === 'Organization').length, 1, 'never twice');
const plainOrg = ldOf(seo.headTags({ title: 'X', canonical: 'https://openvibe.wiki/x', jsonLd: [{ '@context': 'https://schema.org', '@type': 'Organization', name: 'OpenVibe', url: 'https://openvibe.network/' }] }));
assert.strictEqual(plainOrg.filter((n) => n['@type'] === 'Organization').length, 1, 'an Organization at openvibe.network is OpenVibe');
// The crawler check reads the same rule: OpenVibe's organization is found behind another one, and another one alone is not it.
const audit = require('../scripts/crawler-readability');
const page = (nodes) => '<html><head><title>Valve</title><link rel="canonical" href="https://openvibe.wiki/wiki/Valve">'
    + nodes.map((n) => '<script type="application/ld+json">' + JSON.stringify(n) + '</script>').join('') + '</head><body><main><h1>Valve</h1></main></body></html>';
const sameAsMaker = { ...maker, sameAs: ['https://x.example/valve', 'https://y.example/valve'] };
const orgProblem = (nodes) => audit.page(page(nodes), { url: 'https://openvibe.wiki/wiki/Valve' }).problems.some((p) => p.code === 'no-organization');
assert.ok(!orgProblem([sameAsMaker, seo.jsonLd.organization()]), "OpenVibe's organization after another one is found");
assert.ok(orgProblem([sameAsMaker]), 'another organization alone is not OpenVibe');

console.log('every page names its site: site, organization and sameAs on every head');
