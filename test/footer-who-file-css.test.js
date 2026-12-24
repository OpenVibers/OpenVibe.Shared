'use strict';
// Review of #925: the who's-here card's rules lived only in footer.js's CSS string, which only ssr() writes into a page.
// A footer drawn in the browser (init(), since #813) links footer.css instead, so every such site kept the old card:
// names and "on Live · N watching" clipped at 390 px, no card surface, the old heading. Nothing compared the two copies.
// Here every rule of the card in footer.js is in footer.css too, word for word (footer.css spells an :is() list out as one
// selector per item, for has-rules-cost; those are compared item by item), and footer.css is loaded by the hash the release writes.
//   node test/footer-who-file-css.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const FILE_CSS = fs.readFileSync(path.join(__dirname, '..', 'footer.css'), 'utf8');
const ctx = vm.createContext({ console, URLSearchParams });
ctx.globalThis = ctx; ctx.window = ctx;
ctx.location = { protocol: 'https:', hostname: 'openvibe.live', origin: 'https://openvibe.live', pathname: '/', href: 'https://openvibe.live/' };
ctx.localStorage = { getItem: () => null, setItem() {} };
vm.runInContext(SRC, ctx);
const CSS = ctx.OpenVibeFooter.CSS;
const fileLines = new Set(FILE_CSS.split('\n').map((l) => l.trim()));

// (1) Every plain rule of the card (a selector that starts with .ovf-who and has no :is() list) is in footer.css as is.
const rules = CSS.split('\n').map((l) => l.trim()).filter((l) => /^\.ovf-who[\w\-[\]=>:\s.+,~]*\{/.test(l) && !l.includes(':is('));
assert.ok(rules.length > 40, `the card's rules are found (${rules.length})`);
const missing = rules.filter((l) => !fileLines.has(l));
assert.deepStrictEqual(missing, [], `footer.css is missing ${missing.length} of the card's rules:\n${missing.join('\n')}`);

// The ones the review named, by name, so a rename cannot hide them.
for (const sel of ['.ovf-who[open]', '.ovf-who[open]>summary', '.ovf-who-gh', '.ovf-who-gh+.ovf-who-list,.ovf-who-gh+.ovf-split', '.ovf-who-list',
    '.ovf-who-list li', '.ovf-who-list a', '.ovf-who-list a>span', '.ovf-who-list small', '.ovf-who-live']) {
    const rule = rules.find((l) => l.startsWith(`${sel}{`));
    assert.ok(rule, `footer.js has a rule for ${sel}`);
    assert.ok(fileLines.has(rule), `footer.css carries ${rule}`);
}
assert.match(FILE_CSS, /\n\.ovf-who-list a\{[^}]*max-width:100%/, 'a member chip never grows past the card');
assert.match(FILE_CSS, /\n\.ovf-who-list a>span\{[^}]*text-overflow:ellipsis/, 'a long name ends in an ellipsis');
assert.match(FILE_CSS, /\n\.ovf-who-list small\{[^}]*text-overflow:ellipsis/, 'a long "on Live · N watching" ends in an ellipsis');
assert.match(FILE_CSS, /\n\.ovf-who\[open\]\{[^}]*border:1px solid/, 'the open card has its border');

// (2) Guest chips: as narrow as the card at most, their site and what they do cut with an ellipsis, in both copies.
for (const [name, css] of [['footer.js', CSS], ['footer.css', FILE_CSS]]) {
    assert.match(css, /\n\.ovf-who-guests li\{max-width:100%;min-width:0\}/, `${name}: a guest's item is no wider than the card`);
    assert.match(css, /\n\.ovf-who-guests a,\.ovf-who-guests li>span\{[^}]*max-width:100%;min-width:0/, `${name}: a guest chip is no wider than the card`);
    // Spelled out one selector per element, not :is(span,small): a multi-argument :is() as the subject is tried on every
    // element of every restyle (test/css-indexed-selectors.test.js).
    assert.match(css, /\n\.ovf-who-guests a>span,\.ovf-who-guests a>small,\.ovf-who-guests li>span>span,\.ovf-who-guests li>span>small\{[^}]*min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap/, `${name}: a guest's site and doing are cut with an ellipsis`);
    assert.match(css, /\n\.ovf-who-guests b\{flex:none;/, `${name}: the guest's number is never cut`);
    // The chips never wrap, so both lists keep them out of the card's min-content width: without it a long name widened the
    // footer's grid and the open card ran past a 390 px window (test/footer-who-card-chrome.test.js measures it).
    assert.match(css, /\n\.ovf-who-guests\{[^}]*contain:inline-size/, `${name}: the guest chips do not widen the card`);
    assert.match(css, /\n\.ovf-who-list\{[^}]*contain:inline-size/, `${name}: the member chips do not widen the card`);
}

// The card's entrance and its reduced/off motion: each item of footer.js's :is() list is in footer.css's spelled-out list,
// the "Members here" / "Guests by site" heading included (Off removes its animation too).
const lists = [
    [/\n\.ovf-who\[open\] :is\(([^)]*)\)\{animation:ovf-rise/, (i) => `.ovf-who[open] :is(${i})`],
    [/\nhtml\[data-ov-motion=reduced\] \.ovf-who\[open\] :is\(([^)]*)\)/, (i) => `html[data-ov-motion=reduced] .ovf-who[open] :is(${i})`],
    [/\nhtml\[data-ov-motion=off\] \.ovf-who\[open\] :is\(([^)]*)\)/, (i) => `html[data-ov-motion=off] .ovf-who[open] :is(${i})`],
];
for (const [re, spelled] of lists) {
    const m = re.exec(CSS);
    assert.ok(m, `footer.js has ${re}`);
    const items = m[1].split(',');
    assert.ok(items.includes('.ovf-who-gh'), `the heading is in ${spelled('…')} in footer.js`);
    for (const i of items) assert.ok(FILE_CSS.includes(spelled(i)), `footer.css has ${spelled(i)}`);
}

// (3) A browser-drawn footer fetches footer.css by its hash, so no cache keeps the old card. The release writes that hash
// (scripts/sibling-revs.js, #1056), not a pull request: here footer.css is linked through FOOTER_REV and the release's
// table covers it, so the release that ships this card gives footer.css a new URL.
const rev = /const FOOTER_REV = \{[^}]*'footer\.css': '([0-9a-f]{12})'/.exec(SRC);
assert.ok(rev, 'FOOTER_REV names footer.css with a hash');
assert.ok(SRC.includes("cssLink('ovf-css', 'footer.css', FOOTER_REV['footer.css'])"), 'init() links footer.css by FOOTER_REV');
const { OWN } = require('../scripts/sibling-revs');
assert.ok(OWN['footer.js'] && OWN['footer.js'].name === 'FOOTER_REV' && OWN['footer.js'].files.includes('footer.css'), 'the release rewrites FOOTER_REV[footer.css]');

console.log(`footer-who-file-css: footer.css carries all ${rules.length} of the who's-here card's rules, guest chips stay inside the card, and it loads by the hash the release writes`);
