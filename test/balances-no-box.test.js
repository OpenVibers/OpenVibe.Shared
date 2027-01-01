'use strict';
// The balances in the bar have no box of their own (the owner, 2027-01-01, with a picture of the phone bar: "blend in a
// little better … remove the background"): no fill and no border at rest, in navbar.css and in purse.css, which comes a
// moment later; the glow is each balance's own colour, and its own size fits beside the menu icon.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const nav = read('navbar.css');
const purse = read('purse.css');

const rest = nav.match(/\.openvibe-navbar \.ovnav-chip\[data-tone\], \.openvibe-navbar \.ovnav-chip\.ovnav-chip--all \{([^}]*)\}/);
assert.ok(rest, 'navbar.css says how a balance looks at rest');
assert.match(rest[1], /border-color: transparent/);
assert.match(rest[1], /background: none/);

// No later rule for the pill itself gives it a fill, a border colour or a ring again.
for (const [name, css] of [['navbar.css', nav], ['purse.css', purse]]) {
    for (const m of css.matchAll(/([^{}\n]*\.ovnav-chip--all[^{}]*)\{([^}]*)\}/g)) {
        if (/\.ovnav-chip-mini/.test(m[1])) continue;   // the balance inside: its glow
        assert.ok(!/background(?:-color)?:(?! none)|border-color:(?! transparent)|box-shadow:(?! none)/.test(m[2]), `${name}: ${m[1].trim().slice(0, 80)} draws no box`);
    }
}
assert.match(nav, /\.ovnav-chip--all \.ovnav-chip-mini \{ background: radial-gradient\(closest-side, color-mix\(in srgb, var\(--pc, var\(--chip-c\)\)/, 'the glow is that balance\'s own colour');
assert.match(nav, /center \/ 0 0 no-repeat/, 'and nothing of it shows at rest');
console.log('balances-no-box: no fill, no border, no ring; a glow of its own colour when touched');
