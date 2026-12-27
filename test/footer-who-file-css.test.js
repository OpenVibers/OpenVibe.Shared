'use strict';
// Review of #925: the who's-here card's rules lived only in footer.js's CSS string, which only ssr() writes into a page.
// A footer drawn in the browser (init(), since #813) links footer.css instead, so every such site kept the old card:
// names and "on Live · N watching" clipped at 390 px, no card surface, the old heading. Nothing compared the two copies.
// Compare actual inline SSR styling with the externally served stylesheet, including the indexed selectors
// for the card's animated parts. A client-only footer still loads the file at its content hash.
//   node test/footer-who-file-css.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const FILE_CSS = fs.readFileSync(path.join(__dirname, '..', 'footer.css'), 'utf8');
// Inspect the actual style delivered without JavaScript as well as the browser-only sheet.
const CSS = require('../footer-server').ssr({service:'report',variant:'full'}).match(/<style id="ovf-css">([\s\S]*?)<\/style>/)[1];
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

// Confirm entrance, calm and off for every independently indexed element in both forms.
for (const css of [CSS, FILE_CSS]) {
    for (const [prefix, declaration] of [['', 'animation:ovf-rise'], ['html[data-ov-motion=reduced] ', 'animation-duration:'], ['html[data-ov-motion=off] ', 'animation:none']]) {
        const rule=css.split('\n').find(line=>line.startsWith(prefix+'.ovf-who[open] :is(.ovf-who-facts)') && line.includes(declaration));
        assert.ok(rule, 'card motion: '+declaration);
        for(const part of ['facts','gh','split','split-l','list','more','each']) {
            const name=part.startsWith('split')?'.ovf-'+part:'.ovf-who-'+part;
            assert.ok(rule.includes(prefix+'.ovf-who[open] :is('+name+')'), 'motion for '+name);
        }
    }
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
