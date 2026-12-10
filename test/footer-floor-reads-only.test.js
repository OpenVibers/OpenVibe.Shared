'use strict';
// 4.389.0 (the owner, 12-10, a viewer's "Page Unresponsive" on a live channel; a 3-minute profile there had the footer's
// floor fit first among our own functions): fit() no longer clears its margin to read the stylesheet's every time (a
// write, a forced layout, a second write on every resize anywhere on a 5,000-element page). It knows what it added,
// reads only, writes only when the answer changes, and reads the stylesheet's margin again after a window resize.
// And soft.js holds the browser's own view-transition promises (Live's real-user errors: "Transition was aborted
// because of invalid state. ViewTransition opt-in disabled", 29 unhandled rejections).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const fit = footer.slice(footer.indexOf('function floor(el)'), footer.indexOf('function setVariant('));
assert.ok(fit.length > 200, 'floor() is there');
assert.match(fit, /if \(base === null\) \{\s*el\.style\.marginTop = '';\s*base = parseFloat\(getComputedStyle\(el\)\.marginTop\) \|\| 0;\s*\}/, 'the stylesheet margin is read once');
assert.match(fit, /const added = Number\.isFinite\(set\) \? set - base : 0;/, 'what it added is known');
assert.match(fit, /el\.getBoundingClientRect\(\)\.bottom - added/, 'the gap is measured without clearing the margin');
assert.match(fit, /if \(el\.style\.marginTop !== want\) el\.style\.marginTop = want;/, 'a write only when the answer changes');
assert.match(fit, /window\.addEventListener\('resize', \(\) => \{ base = null; soon\(\); \}/, 'a resize reads the stylesheet again');
assert.equal((fit.match(/el\.style\.marginTop = '';/g) || []).length, 1, 'the margin is cleared only for the first read');

const soft = fs.readFileSync(path.join(__dirname, '..', 'soft.js'), 'utf8');
assert.match(soft, /root\.addEventListener\('pagereveal', hold\); root\.addEventListener\('pageswap', hold\);/, 'both sides of a navigation');
assert.match(soft, /for \(const k of \['ready', 'finished', 'updateCallbackDone'\]\)/, 'every promise of the transition is held');
console.log('footer-floor-reads-only: the floor fit reads only; view-transition promises are held: passed');
