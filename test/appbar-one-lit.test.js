'use strict';
// The phone app bar lights one tab, the most specific (4.427.0, Codex's note #712): every tab whose address started the
// page's matched and the first won, so on openvibe.my "Yours" (/inventory) stayed lit on /inventory/workshop. A tab
// that says (active) or names its page keeps its own answer.
//   node test/appbar-one-lit.test.js
const assert = require('assert');
const at = (pathname) => { global.location = { pathname }; };
const { spec } = require('../appbar.js');

const bar = [
    { label: 'My', href: '/', icon: 'a' },
    { label: 'Yours', href: '/inventory', icon: 'b' },
    { label: 'Items', href: '/inventory/items', icon: 'c' },
    { label: 'Workshop', href: '/inventory/workshop/', icon: 'd' },
];
const lit = (cfg, extra = {}) => spec({ config: { appBar: cfg }, links: [], ...extra }).items.filter((l) => l.active).map((l) => l.label);

at('/inventory/workshop'); assert.deepStrictEqual(lit(bar), ['Workshop'], 'the Workshop, not Yours');
at('/inventory/workshop/new'); assert.deepStrictEqual(lit(bar), ['Workshop']);
at('/inventory/items'); assert.deepStrictEqual(lit(bar), ['Items']);
at('/inventory/i/crown'); assert.deepStrictEqual(lit(bar), ['Yours'], 'a page under the section home');
at('/'); assert.deepStrictEqual(lit(bar), ['My']);
at('/elsewhere'); assert.deepStrictEqual(lit(bar), []);
// A site that says which tab is lit, or names pages, keeps its answer.
at('/inventory/workshop');
assert.deepStrictEqual(lit(bar.map((l) => ({ ...l, active: l.label === 'Yours' }))), ['Yours'], 'active wins');
assert.deepStrictEqual(lit(bar.map((l) => ({ ...l, page: l.label.toLowerCase() })), { activePage: 'items' }), ['Items'], 'the page names it');
// The navbar's own links (no appBar list) follow the same rule.
at('/inventory/workshop');
assert.deepStrictEqual(spec({ config: { appBar: true }, links: bar }).items.filter((l) => l.active).map((l) => l.label), ['Workshop']);
console.log('appbar-one-lit: one tab lit, the most specific; a site\'s own answer kept');
