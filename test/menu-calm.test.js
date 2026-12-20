'use strict';
// 4.391.0 (the owner, 12-10, shots of the menu): it opened focused with suggestions over the page, the site's pages
// were a tall grid repeating the navbar on a computer, and the trending Tab hint drew as a clipped tall box.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const search = read('search.js');
const searchCss = read('search.css');
const navbar = read('navbar.js');
const trendingCss = read('ov-trending.css');

// focus: only from the keyboard (or with something to type); the bar notes the last input for a lazily loaded menu
assert.match(navbar, /root\.__ovLastInput = \{ by: 'key', at: Date\.now\(\) \}/, 'the bar notes a key');
assert.match(navbar, /root\.__ovLastInput = \{ by: 'pointer', at: Date\.now\(\) \}/, 'and a pointer');
assert.match(search, /const byKeys = li && li\.at \? li\.by === 'key' : lastKeyAt > lastPointerAt;/, 'use the current input mode, including a lazily loaded menu');
assert.match(search, /const tucked = el\.classList\.contains\('ovs-bar-tucked'\);\s*if \(opts\.q \|\| opts\.search \|\| \(byKeys && !phoneSheet\(\) && !tucked\)\) \{\s*openFocus = true;\s*try \{ input\.focus\(\); \} finally \{ openFocus = false; \}\s*return;\s*\}/,
    'explicit search focuses the field; otherwise it needs desktop keys and a visible field');
assert.match(search, /const dismiss = phoneSheet\(\) \? orbEl : tucked \? closeEl : null;\s*if \(dismiss && dismiss\.isConnected && dismiss\.getClientRects\(\)\.length\) \{ dismiss\.focus\(\{ preventScroll: true \}\); return; \}/,
    'the phone orb or visible tucked Close gets focus instead of the hidden field');
assert.match(search, /panel\.focus\(\{ preventScroll: true \}\)/, 'else focus rests in the menu');
// suggestions in the flow, under the box
assert.match(search, /el\.querySelector\('\.ovs-bar'\)\.after\(recentEl\);/, 'after the box, not inside it');
assert.match(searchCss, /\.ovs-recent \{ position: relative; margin: 0 10px 6px;/, 'the suggestions sit in the flow');
assert.ok(!/\.ovs-recent \{ position: absolute/.test(searchCss), 'never over the page');
// a computer: the site's pages are chips
assert.match(searchCss, /@media \(hover: hover\) and \(pointer: fine\) and \(min-width: 760px\) \{\s*\.ovs-links \{ display: flex; flex-wrap: wrap;/, 'chips on a computer');
// the Tab hint is a keycap of its own
assert.match(trendingCss, /\.ovt-tab\{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:1\.65em;max-height:calc\(100% - 4px\)/, 'a small keycap, never the field\'s line box');
console.log('menu-calm: a click opens the menu to look at, suggestions in the flow, chips on a computer, a keycap hint: passed');
