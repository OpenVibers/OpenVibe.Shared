'use strict';
/**
 * The shared search's pill is its field's focus ring (12-16): a solid 2 px accent edge, as WCAG 2.2's focus appearance
 * asks, not the 1.5 px 70 % line that Cam, News and Exchange each patched with their own outline (#2098, #2118, #2051).
 * The field itself keeps no outline: the pill shows focus, so a site's own ring never draws a box inside it.
 *   node test/search-focus-ring.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const js = fs.readFileSync(path.join(__dirname, '..', 'search.css'), 'utf8');
assert.match(js, /\.ovs-bar:focus-within \{ box-shadow: inset 0 0 0 2px var\(--accent, #3b82f6\), 0 0 0 4px /, 'a solid 2 px accent ring on the pill');
assert.ok(!/inset 0 0 0 1\.5px color-mix\(in srgb, var\(--accent/.test(js), 'not the faint 1.5 px line');
assert.match(js, /\.ovs \.ovs-input:focus-visible \{ outline: none !important;/, 'the field keeps no ring of its own');
console.log('search-focus-ring: the pill is a 2 px accent ring');
