'use strict';
// 4.346.0:
// - Code in a code block keeps the block's size: kit-layout's code, pre { font-size: .88em } applied twice inside a pre
//   (13 px x .88 x .88 = 11.4 px, under the 12 px floor; 11-28 scan, connect.openvibe.link).
// - theme-loader handles a cross-document view transition's promises on arrival (pagereveal fires at the first render,
//   before a deferred navbar.js runs; aborted transitions were unhandled rejections in Live's RUM).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// One argument per :where() in the last part (4.349.0: Chrome indexes those by their tag, not every element).
assert.ok(read('kit-layout.css').includes(':where(.ov-base) :where(pre) :where(code), :where(.ov-base) :where(pre) :where(kbd), :where(.ov-base) :where(pre) :where(samp) { font-size: inherit; }'), 'code in a pre inherits its size');

const listeners = {};
const root = { addEventListener: (type, f) => { (listeners[type] = listeners[type] || []).push(f); }, document: {} };
const src = read('theme-loader.js');
const start = src.indexOf("    if (typeof document !== 'undefined' && root && typeof root.addEventListener === 'function' && !root.__ovQuietReveal) {");
const end = src.indexOf("    const COOKIE_NAME = 'ov_theme_id';");
assert.ok(start > 0 && end > start, 'the reveal listener comes first in the loader');
vm.runInNewContext(src.slice(start, end), { root, document: {} });
assert.strictEqual((listeners.pagereveal || []).length, 1, 'one pagereveal listener');
const caught = [];
const p = (n) => ({ catch: () => caught.push(n) });
listeners.pagereveal[0]({ viewTransition: { finished: p('finished'), ready: p('ready'), updateCallbackDone: p('updateCallbackDone') } });
listeners.pagereveal[0]({});
assert.deepStrictEqual(caught.sort(), ['finished', 'ready', 'updateCallbackDone'], 'every promise handled; none, no error');
vm.runInNewContext(src.slice(start, end), { root, document: {} });
assert.strictEqual(listeners.pagereveal.length, 1, 'registered once even if the file runs twice');
console.log('code-size-and-reveal: code in a block keeps its size; a view transition\'s promises are handled on arrival');
