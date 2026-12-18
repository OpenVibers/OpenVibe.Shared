'use strict';
// navbar.js loads the colour field when a page has an <input type="color"> it may upgrade (4.466.0). The dot's review
// of #838 (12-18): a first input that opted out (data-ov-native) kept every later eligible one native. Now the first
// eligible input decides.
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'navbar.js'), 'utf8');
const m = src.match(/\n {4}function loadColour\(\) \{[\s\S]*?\n {4}\}\n/);
assert.ok(m, 'navbar.js has loadColour');
function page(inputs) {
    const added = [];
    const el = (tag) => ({ tag, set id(v) { this._id = v; }, get id() { return this._id; } });
    const document = {
        documentElement: { getAttribute: () => null },
        getElementById: () => null,
        querySelector: (sel) => (sel.startsWith('input[type="color"]') ? inputs[0] || null : null),
        querySelectorAll: (sel) => (sel === 'input[type="color"]' ? inputs : []),
        createElement: el,
        head: { appendChild: (n) => added.push(n) },
    };
    const loadColour = new Function('root', 'document', 'siblingV', `${m[0]}; return loadColour;`)({}, document, (f) => `/${f}`);
    return { loaded: loadColour(), scripts: added.filter((n) => n.tag === 'script').length };
}
const input = (native) => ({ closest: (sel) => (native && sel === '[data-ov-native]' ? {} : null) });
assert.deepStrictEqual(page([input(true), input(false)]), { loaded: true, scripts: 1 }, 'an opted-out first input no longer keeps a later one native');
assert.deepStrictEqual(page([input(true)]), { loaded: false, scripts: 0 }, 'only opted-out inputs: nothing loads');
assert.deepStrictEqual(page([]), { loaded: false, scripts: 0 }, 'no colour input: nothing loads');
assert.deepStrictEqual(page([input(false)]), { loaded: true, scripts: 1 }, 'one eligible input loads the field');
console.log('navbar-colour-optout: the first eligible colour input loads the field, opted-out ones stay native');
