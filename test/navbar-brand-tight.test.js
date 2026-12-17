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
assert.match(phone, /\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.ovnav-brand \{ gap: 2px; \}/);
assert.match(phone, /\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.ovnav-brand \.flame \{ padding-right: 0; \}/);
assert.match(phone, /\.b-core,\s*\.openvibe-navbar\[data-compact="auto"\] \.openvibe-navbar-brand:not\(\.has-sub\):not\(\.joined\):not\(\.own-core\) \.b-dot \{ display: none; \}/, 'in the same place the long name goes');
console.log('navbar: on a phone the site word sits 2 px from the mark');
