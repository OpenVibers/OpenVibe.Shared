'use strict';
// kit-web.js for every page that draws the kit (4.382.0, UI notes #266 #267): Quest's and Food's tab strips scrolled
// with no fade saying more was there, because those pages never loaded kit-web.js. navbar.js loads it beside itself when
// a page shows the kit's strips, menus or sheets and has no copy of its own; a second copy does nothing.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const ROOT = path.join(__dirname, '..');
const navbar = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
assert.match(navbar, /'kit-web\.js': '[0-9a-f]{12}'/, 'navbar.js knows its content hash');
assert.match(navbar, /const KIT_MARKUP = '\.ovk-tabs, \[data-ovk-strip\], \.ovk-rail, details\.ovk-more/, 'the kit markup it looks for');
assert.match(navbar, /\{ id: 'ov-kitweb-loader', file: 'kit-web\.js', sel: KIT_MARKUP, has: \(\) => root\.OpenVibeKitWeb \|\| document\.querySelector\('script\[src\*="kit-web\.js"\]'\) \}/, 'never a second copy beside the site\'s own');
assert.match(navbar, /watchMarkup\(\); avatarRescue\(\);/, 'watched from the start');

// Loaded twice, the first copy does the work and the second leaves it alone.
const SRC = fs.readFileSync(path.join(ROOT, 'kit-web.js'), 'utf8');
const { window, document } = parseHTML('<!doctype html><html><head></head><body><nav class="ovk-tabs"><a href="#a">A</a></nav></body></html>');
// It ends with (typeof globalThis …): the linkedom window stands in for globalThis.
window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
const run = () => new Function('window', 'document', 'globalThis', 'requestAnimationFrame', SRC)(window, document, window, window.requestAnimationFrame);
run();
const first = window.OpenVibeKitWeb;
assert.ok(first && typeof first.enhance === 'function', 'kit-web.js ran');
run();
assert.strictEqual(window.OpenVibeKitWeb, first, 'a second copy leaves the first alone');
console.log('kit-web autoload: navbar.js loads the kit\'s behaviour for kit markup, once');
process.exit(0);
