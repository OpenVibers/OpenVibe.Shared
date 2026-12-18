'use strict';
// On a phone the site's word sits beside the mark (4.437.0). The owner on Live: "move closer to OV logo". At 480 px and
// under the brand is the mark and one word ("Live"); measured on production at 390 px they were 9 px apart (the button's
// 7 px gap and the mark's 2 px right padding). Now 2 px, only there: a brand with a sub-page name or a joined name keeps
// its spacing.
//   node test/navbar-brand-tight.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8');

const phone = src.slice(src.indexOf('@media (max-width: 480px) {'), src.indexOf('}', src.indexOf('.ovnav-brand .flame { padding-right: 0; }')) + 1);
assert.match(phone, /\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.ovnav-brand \{ gap: 6px; \}/);
assert.match(phone, /\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.ovnav-brand \.flame \{ padding-right: 0; \}/);
assert.match(phone, /\.b-core,\s*\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.b-dot \{ display: none; \}/, 'in the same place the long name goes');
// 4.463.0 (the owner: "the space between the OV logo and the label is inconsistent… the text should be slightly larger"):
// on touch screens the word's 44px target used to centre short words ("Live" 8.7 px from the mark, "Community" 2 px,
// measured at 390 px); it starts at the mark now, and the single phone word is 19px beside the 21px mark.
assert.match(src, /@media \(pointer: coarse\) \{[\s\S]*?\.name \.b-tld \{ display: inline-flex; align-items: center; justify-content: flex-start; min-width: 44px;/, 'the word starts at the mark on touch screens');
assert.ok(!/\.name \.b-tld \{[^}]*justify-content: center/.test(src), 'no centred site word anywhere');
assert.match(phone, /:not\(\.own-core\) \.name \{ font-size: 19px; \}/, 'the single phone word is 19px');
console.log('navbar: on a phone the site word sits 6 px from the mark');

