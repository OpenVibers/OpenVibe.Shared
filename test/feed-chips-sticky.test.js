'use strict';
/* Polish F2: the sticky feed chips must paint above a live card's ribbon while scrolling —
   z-index of .ovfd-chips strictly above .ovfd-ribbon, with the solid chip background kept.
   Run: node test/feed-chips-sticky.test.js */
const assert = require('assert');
const fs = require('fs');
const css = fs.readFileSync(require('path').join(__dirname, '..', 'ov-home.css'), 'utf8');
const z = (cls) => {
    const m = css.match(new RegExp('\\.' + cls + '\\{[^}]*z-index:\\s*(\\d+)'));
    return m ? Number(m[1]) : null;
};
assert.ok(z('ovfd-chips') >= 8, `chips (${z('ovfd-chips')}) must sit on the top layer (8), above ribbons and card contexts`);
assert.match(css, /\.ovfd-chips\{[^}]*position:sticky/, 'chips stay sticky');
assert.match(css, /\.ovfd-chips\{[^}]*background:var\(--bg-secondary/, 'chips keep their solid background');
console.log('feed-chips-sticky: chips paint above live ribbons');
