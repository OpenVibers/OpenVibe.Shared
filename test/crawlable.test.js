'use strict';
const assert = require('assert');
const crawlable = require('../crawlable');

const page = crawlable.render({
    name: 'OpenVibe.Test', service: 'live', url: 'https://openvibe.test/', description: 'Test site',
    links: [{ label: 'Latest', href: '/latest' }, { label: 'About <us>', href: '/about' }],
    pages: [{ title: 'Latest', url: '/latest' }], searchUrl: 'https://openvibe.test/search?q={q}',
});
assert.match(page.nav, /<nav aria-label="OpenVibe\.Test"><ul><li><a href="\/">Home<\/a>/);
assert.match(page.nav, /href="\/about">About &lt;us&gt;/);
assert.match(page.footer, /<nav aria-label="OpenVibe">/);
assert.ok(page.catalog === undefined);
assert.ok(page.jsonLd.some((item) => item['@type'] === 'Organization' && item.sameAs.length === crawlable.catalog.sites.length));
assert.ok(page.jsonLd.some((item) => item['@type'] === 'WebSite' && item.potentialAction['@type'] === 'SearchAction'));
page.jsonLd.forEach((item) => JSON.parse(JSON.stringify(item)));
assert.match(page.llmsTxt, /Main pages[\s\S]*Latest[\s\S]*Watch & stream/);
assert.doesNotMatch(page.llmsTxt, /## Glossary/, 'no glossary section without terms to put in it');
// Link graph piece 7: a site can hand crawlable the registry terms and its llms.txt carries them as a
// Glossary section (label -> our page, summary as the note). Unsafe, duplicate and unbounded entries
// never reach the file: a crawler-facing list is not the place for javascript:, repeats or a flood.
const withGlossary = crawlable.render({
    name: 'OpenVibe.Test', service: 'live', url: 'https://openvibe.test/', description: 'Test site',
    glossary: [
        { label: 'OpenVibe Connect', url: 'https://connect.openvibe.link/', summary: 'Share one port' },
        { label: 'WHIP ingest', url: 'https://openvibe.live/docs/whip' },
        { label: 'OpenVibe Connect again', url: 'https://connect.openvibe.link/', summary: 'duplicate URL' },
        { label: 'Scripted', url: 'javascript:alert(1)' },
        { label: 'Missing URL' },
        { url: 'https://openvibe.network/no-label' },
        null,
    ],
});
assert.match(withGlossary.llmsTxt, /## Glossary\n\n- \[OpenVibe Connect\]\(https:\/\/connect\.openvibe\.link\/\): Share one port\n- \[WHIP ingest\]\(https:\/\/openvibe\.live\/docs\/whip\)\n/);
assert.doesNotMatch(withGlossary.llmsTxt, /duplicate URL|Scripted|no-label/, 'duplicates and non-https terms stay out of llms.txt');
assert.strictEqual((withGlossary.llmsTxt.match(/^- \[/gm) || []).length >= 2, true);
// An over-long registry is bounded, not dumped whole into every site's llms.txt.
const flooded = crawlable.render({
    name: 'OpenVibe.Test', service: 'live', url: 'https://openvibe.test/',
    glossary: Array.from({ length: 600 }, (_, i) => ({ label: `Term ${i}`, url: `https://openvibe.network/t/${i}` })),
});
assert.strictEqual((flooded.llmsTxt.match(/^- \[Term \d+\]/gm) || []).length, 500, 'glossary section is capped at 500 terms');
assert.ok(page.catalog === undefined, 'render output contains only page artifacts');
assert.throws(() => crawlable.render({}), /requires name and url/);
console.log('crawlable: all checks passed');
