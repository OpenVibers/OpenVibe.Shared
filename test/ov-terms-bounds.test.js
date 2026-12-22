'use strict';
// ov-terms.js bounds (plan 197, "Keep public term registries bounded and available across sites"): a count cap on the
// links drawn does not bound the work. The registry reply is capped in terms, aliases and text before the matcher is
// built, and a page or chat line is capped in length before it is split or scanned. Ordinary limits only; no network.
const assert = require('assert');
const { parseHTML } = require('linkedom');
const T = require('openvibe-shared/ov-terms');
const { LIMITS } = T;

assert.deepStrictEqual([LIMITS.terms, LIMITS.aliases, LIMITS.name, LIMITS.input], [10000, 32, 300, 500000], 'the documented limits');
const term = (i, extra = {}) => ({ id: `t${i}`, label: `Gadget Number ${i}`, url: `https://openvibe.wiki/g/${i}`, ...extra });

// Term count: the first LIMITS.terms entries are read (the registry lists its curated terms first); the rest are not.
const many = Array.from({ length: LIMITS.terms + 50 }, (_, i) => term(i));
let m = T.compile(many);
assert.strictEqual(m.size, LIMITS.terms, 'a registry past the term cap compiles only the cap');
assert.ok(m.byId.has('t0') && m.byId.has(`t${LIMITS.terms - 1}`) && !m.byId.has(`t${LIMITS.terms}`), 'the first entries are the ones kept');

// Aliases: the first LIMITS.aliases names of a term are kept and the term still links; later ones are not matched.
const aliases = Array.from({ length: 40 }, (_, i) => `Widget Name ${i}`);
m = T.compile([term(1, { label: 'Main Widget', aliases })]);
assert.strictEqual(m.size, 1, 'a term with too many aliases is kept, not dropped');
assert.strictEqual(T.find(`See Widget Name ${LIMITS.aliases - 1} here`, m).length, 1, 'the last kept alias links');
assert.strictEqual(T.find(`See Widget Name ${LIMITS.aliases} here`, m).length, 0, 'an alias past the cap does not');

// Text: names longer than LIMITS.name are skipped; a term with no usable name, an over-long id or URL is dropped.
const long = 'Long Name '.repeat(31);
m = T.compile([
    term(2, { label: long, aliases: ['Short Name'] }),
    term(3, { label: long }),
    term(4, { id: 'x'.repeat(LIMITS.id + 1) }),
    term(5, { url: `https://openvibe.wiki/${'a'.repeat(LIMITS.url)}` }),
    term(6, { label: 'Odd Fields', aliases: [{ toString: () => 'Injected Name' }, 42], site: 's'.repeat(81), kind: { k: 1 },
        sameAs: ['javascript:alert(1)', 'https://www.wikidata.org/wiki/Q1', ...Array(20).fill('https://example.org/x')], summary: 'y'.repeat(5000) }),
]);
assert.deepStrictEqual([...m.byId.keys()], ['t2', 't6'], 'unusable entries are skipped one by one');
assert.strictEqual(m.byId.get('t2').label, 'Short Name', 'an over-long label falls back to a usable alias');
assert.strictEqual(T.find(`a ${long.trim()} b`, m).length, 0, 'an over-long name never matches');
const odd = m.byId.get('t6');
assert.deepStrictEqual([odd.site, odd.kind, odd.summary.length], [null, null, 200], 'site and kind are short strings; summary is clipped');
assert.deepStrictEqual(odd.sameAs, ['https://www.wikidata.org/wiki/Q1', ...Array(LIMITS.sameAs - 2).fill('https://example.org/x')], 'sameAs keeps a few HTTPS URLs');
assert.strictEqual(T.find('see Injected Name now', m).length, 0, 'non-string aliases are not names');
assert.strictEqual(T.compile([term(7, { sameAs: { '@id': 'x' } })]).byId.get('t7').sameAs, null, 'an object sameAs is dropped');

// Bad shape is inert: a registry document, a string or a number is not a term list.
for (const bad of [{ terms: [term(8)] }, 'Gadget Number 8', 42, null]) assert.strictEqual(T.compile(bad).size, 0);

// Input: at the limit the page links; one character over it is returned unchanged, before any scan.
m = T.compile([term(9, { label: 'Cloudflare Tunnel' })]);
const page = (n) => { const p = '<p>Try Cloudflare Tunnel today.</p>'; return p + '<p>' + 'x'.repeat(n - p.length - 7) + '</p>'; };
let r = T.linkHtml(page(400), { matcher: m, density: 0, maxInput: 400 });
assert.strictEqual(r.mentions.length, 1, 'a page exactly at the limit links');
r = T.linkHtml(page(401), { matcher: m, density: 0, maxInput: 400 });
assert.deepStrictEqual(r, { html: page(401), mentions: [], tooLong: true }, 'one character over: unchanged, no links, said so');
const huge = page(LIMITS.input + 1);
r = T.linkHtml(huge, { matcher: m, density: 0 });
assert.ok(r.tooLong && r.html === huge && !r.mentions.length, 'the default limit holds without an option');
assert.strictEqual(T.linkHtml(huge, { matcher: m, density: 0, maxInput: LIMITS.input * 4 }).tooLong, true, 'a caller can lower the limit, never raise it');
assert.strictEqual(T.linkHtml(page(400), { matcher: m, density: 0, maxInput: null }).mentions.length, 1, 'maxInput: null means the default');

// Chat lines and find(): over the limit the line is plain text.
const line = 'use Cloudflare Tunnel';
assert.strictEqual(T.linkText(line, { matcher: m, maxInput: line.length }).length, 2);
assert.deepStrictEqual(T.linkText(line, { matcher: m, maxInput: line.length - 1 }), [{ text: line }]);
assert.deepStrictEqual(T.find(line, m, { maxInput: line.length - 1 }), []);

// DOM: a fragment whose text passes the limit is left exactly as it was.
const { document } = parseHTML('<html><body><main id="a"><p>Try Cloudflare Tunnel today.</p></main><main id="b"><p>Try Cloudflare Tunnel today.</p><p>more words here</p></main></body></html>');
assert.strictEqual(T.linkDom(document.getElementById('a'), { matcher: m, density: 0, maxInput: 28 }).length, 1, 'DOM text at the limit links');
const b = document.getElementById('b');
const before = b.innerHTML;
assert.deepStrictEqual(T.linkDom(b, { matcher: m, density: 0, maxInput: 28 }), []);
assert.strictEqual(b.innerHTML, before, 'DOM text over the limit is untouched');

console.log('ov-terms-bounds: registry terms, aliases and text capped before compiling; pages and lines capped before scanning');
