'use strict';
// nav-slots.js: a site's own buttons in the bar. 347 (the owner: "especially the left sidebar button … make it kind of
// match the right side"): the lead button has the menu button's size and corner, and draws its icon with the same
// stroke; a painted lead button sits first in the brand, before the one brand button.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { hashAsset } = require('../assets');

const navbarCss = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');
const orb = navbarCss.match(/\.openvibe-navbar \.ovnav-orb \{ all: unset;[^}]*\}/);
assert.ok(orb, 'the menu button has its rule in navbar.css');
const px = (rule, prop) => { const m = rule.match(new RegExp(`(?:^|[;{ ])${prop}: (\\d+)px`)); return m ? Number(m[1]) : null; };

const styles = [];
const inserted = [];
const brand = { insertAdjacentHTML: (where, html) => inserted.push([where, html]) };
const nav = {
    querySelector: (s) => (s === '.openvibe-navbar-brand' ? brand : null),
    querySelectorAll: () => [],
    addEventListener: () => {},
};
const document = {
    getElementById: () => null,
    createElement: () => ({}),
    head: { appendChild: (el) => styles.push(el) },
};
const sandbox = { document, console };
sandbox.window = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'nav-slots.js'), 'utf8'), sandbox);

sandbox.OpenVibeNavSlots.paint(nav, { icon: 'sidebar', label: 'Sidebar' }, new Map());
assert.equal(styles.length, 1, 'the slot styles go in once');
const cssPath = path.join(__dirname, '..', 'nav-slots.css');
const css = fs.readFileSync(cssPath, 'utf8');
const cssRev = hashAsset(fs.readFileSync(cssPath));
const slotSrc = fs.readFileSync(path.join(__dirname, '..', 'nav-slots.js'), 'utf8');
assert.equal(css.includes('\r'), false, 'nav-slots.css uses deterministic LF line endings on every OS');
assert.ok(slotSrc.includes(`const CSS_REV = { 'nav-slots.css': '${cssRev}' };`), 'nav-slots.js CSS_REV is the current nav-slots.css content hash: run node scripts/sibling-revs.js');
assert.equal(styles[0].href, `/shared/nav-slots.css?v=${cssRev}`, 'the cached stylesheet URL carries the current hash');
const slot = css.match(/\.openvibe-navbar \.ovnav-slot \{ all: unset;[^}]*\}/)[0];
for (const prop of ['width', 'height', 'border-radius']) {
    assert.equal(px(slot, prop), px(orb[0], prop), `the base slot's ${prop} is the menu button's`);
}
const leadRule = css.match(/\.openvibe-navbar \.ovnav-lead \{ width: (\d+)px; min-width: (\d+)px; height: (\d+)px; min-height: (\d+)px; \}/);
assert.ok(leadRule, 'the navbar lead button has its own 44px tap target');
assert.ok(leadRule.slice(1).every((v) => Number(v) >= 44), 'every lead button box dimension is at least 44px');
assert.doesNotMatch(css, /@media \(max-width: 400px\) \{ \.openvibe-navbar \.ovnav-slot \{ width: 32px; height: 32px; \} \}/, 'the 400px phone rule no longer shrinks the lead button');
assert.match(css, /@media \(max-width: 400px\) \{ \.openvibe-navbar \.ovnav-slot:not\(\.ovnav-lead\) \{ width: 32px; height: 32px; \} \}/, 'phone action slots stay compact, the lead stays 44px');
assert.match(css, /\.ovnav-slot svg \{ width: 21px; height: 21px; \}/, 'the icon fills the button the way the menu glyph does');
assert.equal(inserted.length, 1);
assert.equal(inserted[0][0], 'afterbegin', 'the lead button comes first, before the brand button');
assert.match(inserted[0][1], /<button type="button" class="ovnav-slot ovnav-lead" id="ovnav-lead" aria-label="Sidebar"/);
assert.match(inserted[0][1], /stroke-width="2"/, 'the same stroke as the bar\'s other glyphs');
console.log('nav-slots: the base slot matches the menu button, the lead is a 44px target with a fresh stylesheet rev, and comes first');
