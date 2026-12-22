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
// One term cannot make llms.txt unbounded through an oversized label or summary: each field is capped.
const huge = crawlable.render({
    name: 'OpenVibe.Test', service: 'live', url: 'https://openvibe.test/',
    glossary: [{ label: 'L'.repeat(10000), url: 'https://openvibe.network/t/huge', summary: 'S'.repeat(10000) }],
});
const hugeLine = glossaryLines(huge.llmsTxt).find((l) => l.includes('https://openvibe.network/t/huge')) || '';
assert.ok(hugeLine, 'the huge term still appears, bounded');
assert.ok(hugeLine.length <= 400, `one glossary line stays bounded (${hugeLine.length} chars)`);
assert.ok(hugeLine.includes('L'.repeat(120)) && !hugeLine.includes('L'.repeat(121)), 'label is capped at 120 chars');
assert.ok(hugeLine.includes('S'.repeat(240)) && !hugeLine.includes('S'.repeat(241)), 'summary is capped at 240 chars');
assert.ok(huge.llmsTxt.length < 12000, `huge input does not inflate llms.txt (${huge.llmsTxt.length} chars)`);
// The emitted glossary must parse back to exactly the intended terms: read each "- [text](dest)" line
// the way a Markdown reader would (backslash escapes in text and bare destinations, <angle>
// destinations), instead of matching literal emitted bytes — a label carrying ] or a URL carrying )
// broke the link before, a blank label emitted an empty link, and an unrelated HTTPS destination
// survived the registry into the file.
function parseMdLinks(lines) {
    const out = [];
    for (const line of lines) {
        if (!line.startsWith('- [')) continue;
        let i = 3;
        let text = '';
        while (i < line.length && line[i] !== ']') { if (line[i] === '\\' && i + 1 < line.length) text += line[++i]; else text += line[i]; i++; }
        if (line[i] !== ']' || line[i + 1] !== '(') { out.push({ text: null, dest: null, line }); continue; }
        i += 2;
        let dest = '';
        if (line[i] === '<') { i++; while (i < line.length && line[i] !== '>') dest += line[i++]; i++; }
        else { while (i < line.length && line[i] !== ')') { if (line[i] === '\\' && i + 1 < line.length) dest += line[++i]; else dest += line[i]; i++; } }
        out.push({ text, dest });
    }
    return out;
}
function glossaryLines(txt) {
    const lines = txt.split('\n');
    const start = lines.findIndex((l) => l === '## Glossary');
    if (start < 0) return [];
    const out = [];
    for (const line of lines.slice(start + 1)) {
        if (line.startsWith('## ')) break;
        if (line.startsWith('- ')) out.push(line);
    }
    return out;
}
const tricky = crawlable.render({
    name: 'OpenVibe.Test', service: 'live', url: 'https://openvibe.test/',
    glossary: [
        { label: 'Bracket ] term', url: 'https://openvibe.network/t/bracket' },
        { label: 'Paren (URL)', url: 'https://openvibe.network/t/a_(b)' },
        { label: '   ', url: 'https://openvibe.network/t/blank' },
        { label: 'Unrelated', url: 'https://totally-unrelated.example/x' },
        { label: 'Lookalike suffix', url: 'https://openvibe.live.attacker.example/x' },
        { label: 'Lookalike prefix', url: 'https://evilopenvibe.example/x' },
        { label: 'Custom domain', url: 'https://openre.stream/guide' },
        { label: 'Subdomain', url: 'https://search.openvibe.network/q' },
    ],
});
assert.deepEqual(parseMdLinks(glossaryLines(tricky.llmsTxt)).map((l) => [l.text, l.dest]), [
    ['Bracket ] term', 'https://openvibe.network/t/bracket'],
    ['Paren (URL)', 'https://openvibe.network/t/a_(b)'],
    ['Custom domain', 'https://openre.stream/guide'],
    ['Subdomain', 'https://search.openvibe.network/q'],
], 'the emitted glossary parses back to exactly the intended OpenVibe terms, nothing else');
assert.doesNotMatch(tricky.llmsTxt, /attacker\.example|evilopenvibe|totally-unrelated|t\/blank/, 'blank labels, unrelated and lookalike destinations stay out');
assert.ok(page.catalog === undefined, 'render output contains only page artifacts');
assert.throws(() => crawlable.render({}), /requires name and url/);
console.log('crawlable: all checks passed');
