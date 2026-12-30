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
const vm = require('node:vm');

const footer = fs.readFileSync(path.join(__dirname, '..', 'footer.js'), 'utf8');
const fit = footer.slice(footer.indexOf('function floor(el)'), footer.indexOf('function setVariant('));
assert.ok(fit.length > 200, 'floor() is there');
// 12-29: a margin that is not there is not cleared (a write on the first look, before any was added).
assert.match(fit, /if \(_floorBase === null\) \{\s*if \(cur\.style\.marginTop\) cur\.style\.marginTop = '';[^\n]*\s*_floorBase = parseFloat\(getComputedStyle\(cur\)\.marginTop\) \|\| 0;\s*\}/, 'the stylesheet margin is read once');
assert.match(fit, /const added = Number\.isFinite\(set\) \? set - _floorBase : 0;/, 'what it added is known');
assert.match(fit, /cur\.getBoundingClientRect\(\)\.bottom - added/, 'the gap is measured without clearing the margin');
// 12-29: it reads in the Frame's read phase and answers its write for the write phase.
assert.match(fit, /return cur\.style\.marginTop === want \? null : \(\) => \{ cur\.style\.marginTop = want; \};/, 'a write only when the answer changes');
assert.match(fit, /frame\.measure\('footer-floor', fit\)/, 'in the Frame\'s read and write phases');
assert.match(fit, /window\.addEventListener\('resize', \(\) => \{ _floorBase = null; soon\(\); \}/, 'a resize reads the stylesheet again');
assert.equal((fit.match(/cur\.style\.marginTop = '';/g) || []).length, 1, 'the margin is cleared only for the first read');

const soft = fs.readFileSync(path.join(__dirname, '..', 'soft.js'), 'utf8');
const listeners = new Map();
const doc = { documentElement: {}, readyState: 'loading', getElementById: () => null, addEventListener() {} };
const window = {
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
    },
};
vm.runInNewContext(soft, { window, document: doc, URL, setTimeout, clearTimeout }, { filename: 'soft.js' });

async function assertTransitionHeld(type) {
    const names = ['ready', 'finished', 'updateCallbackDone'];
    const viewTransition = {};
    const catches = new Map();
    const reject = [];
    for (const name of names) {
        const promise = new Promise((_resolve, fail) => reject.push(fail));
        const catchRejection = promise.catch.bind(promise);
        promise.catch = (handler) => {
            const handled = catchRejection(handler);
            catches.set(name, handled);
            return handled;
        };
        viewTransition[name] = promise;
    }
    const handlers = listeners.get(type) || [];
    for (const handler of handlers) handler({ viewTransition });
    assert.deepStrictEqual([...catches.keys()].sort(), [...names].sort(), `${type} holds every transition promise`);
    // Deliberately abort all three only after checking that the script attached handlers.
    // The handler must consume the rejection, not cause another unhandled rejection.
    for (const fail of reject) fail(new Error('Fixture transition aborted'));
    await assert.doesNotReject(Promise.all(catches.values()), `${type} handles rejection`);
    for (const handler of handlers) handler({}); // no transition: normal navigation is unaffected
}

(async () => {
    await assertTransitionHeld('pageswap');
    await assertTransitionHeld('pagereveal');
    console.log('footer-floor-reads-only: the floor fit reads only; both navigation events handle rejected transition promises: passed');
})().catch((err) => { console.error(err); process.exitCode = 1; });
