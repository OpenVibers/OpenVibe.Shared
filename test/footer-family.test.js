'use strict';
// Site families in the footer (4.416.0, plan 8.1: "the footer and the site switcher showing the family first"): on an
// address of a family (openvibe.link and its subdomains), the footer's first column is the family's pages; the list is
// the same as the menu's "Pages on …" (search.js FAMILIES), checked here so the two never drift.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const pagesOf = (src, withIcon) => {
    const at = src.indexOf("name: 'Link', match:");
    assert.ok(at > 0, 'the Link family is declared');
    const end = src.indexOf('] },', at);
    const block = src.slice(at, end);
    const re = withIcon ? /\['([^']+)', '([^']+)', '[^']+'\]/g : /\['([^']+)', '([^']+)'\]/g;
    return [...block.matchAll(re)].map((m) => [m[1], m[2]]);
};
const menu = pagesOf(read('search.js'), true);
const foot = pagesOf(read('footer.js'), false);
assert.ok(menu.length >= 5, `the menu lists the family's pages (${menu.length})`);
assert.deepStrictEqual(foot, menu, "the footer's family pages are the menu's");
const footer = read('footer.js');
assert.match(footer, /const famCol = fam \? fold\(`OpenVibe \$\{fam\.name\}`/, 'a column named for the family');
assert.match(footer, /\$\{famCol\}\$\{cols\}/, "before the site's own columns");
assert.match(footer, /aria-current="page"/, 'the page you are on is marked');
console.log("footer-family: a family's pages lead the footer, the same list as the menu's");
