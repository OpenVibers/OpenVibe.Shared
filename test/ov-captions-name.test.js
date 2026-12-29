'use strict';
// The captions box carries a name ("Captions"), so it must have a role that may be named: a plain <div> with an
// aria-label is axe's aria-prohibited-attr, as OpenVibe.Host's browser check found on openvibe.video/watch.
const assert = require('assert');
const { parseHTML } = require('linkedom');
const C = require('../ov-captions');

const { document } = parseHTML('<!doctype html><html><head></head><body><div class="player"><video></video></div></body></html>');
const box = document.querySelector('.player');
const cap = C.attach(box, { prefs: null });
const el = box.querySelector('.ovc');
assert.ok(el, 'attach draws the captions box');
assert.strictEqual(el.getAttribute('aria-label'), 'Captions', 'the box keeps its name');
assert.strictEqual(el.getAttribute('role'), 'group', 'a named box has a role that may carry a name');

// Every element the box draws with a name has a role or is an element whose own role may be named.
const nameable = new Set(['button', 'a', 'input', 'select', 'textarea', 'section', 'form', 'nav', 'aside', 'dialog', 'img', 'video', 'audio']);
for (const n of el.querySelectorAll('[aria-label]')) {
    assert.ok(n.getAttribute('role') || nameable.has(n.localName), `<${n.localName} class="${n.className}"> has a name and no role`);
}
if (cap && typeof cap.destroy === 'function') cap.destroy();

console.log('ov-captions: the named captions box is a group');
