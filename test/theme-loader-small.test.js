'use strict';
// 4.342.0: the theme loader's display styles give every <small> at least 12 px (an unsized one was the browser's
// "smaller", 10-10.7 px), at no weight, so a site's or part's own small size wins.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'theme-loader.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'theme-loader.css'), 'utf8');
assert.ok(CSS.includes(":where(small){font-size:max(.75rem,83%)}"), 'the floor, at no weight');
assert.ok(SRC.includes("cssLink('ov-display-css', 'theme-loader.css', TRY_REV['theme-loader.css'])"), 'the display styles are linked beside the script');
assert.ok(/html\[data-ov-text\]\{font-size:calc\(100% \* var\(--ov-text-scale,1\)\)\}:where\(small\)\{font-size:max\(\.75rem,83%\)\}/.test(CSS), 'in the display styles every site gets');
assert.ok(!/createElement\('style'\)/.test(SRC), 'no inline <style> element');
console.log('theme-loader-small: every <small> at 12 px or more, and a site\'s own size still wins');
