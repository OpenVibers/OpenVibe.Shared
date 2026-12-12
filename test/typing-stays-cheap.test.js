'use strict';
// 4.344.0: typing stays cheap. On Live's channel page (a phone at 4x CPU) every key cost ~100 ms: the composer's box was
// measured by setting its height to auto (which lays the whole page out again) on each key, and surfaces.js read every
// dialog of the page after any change anywhere.
// - The composer's grow measures only when the words may no longer fit or something was taken away.
// - The dialog watcher reads the dialogs only when a change involves one (opened, closed, added, taken away).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// ── The composer's grow ──
const comp = fs.readFileSync(path.join(__dirname, '..', 'ov-composer.js'), 'utf8');
const a = comp.indexOf('            let grown = 0, lineH = 0;');
const b = comp.indexOf('            text.addEventListener(\'input\', grow);', a);
assert.ok(a > 0 && b > a, 'grow sits before its listener');
const writes = [];
let h = '';
const text = { value: '', need: 40, style: {} };
Object.defineProperty(text.style, 'height', { get: () => h, set: (v) => { writes.push(v); h = v; } });
Object.defineProperty(text, 'scrollHeight', { get: () => text.need });
Object.defineProperty(text, 'clientHeight', { get: () => (h && h !== 'auto' ? parseInt(h, 10) : 40) });
const ctx = { text, root: { innerHeight: 800 }, Math, form: { classList: { toggle() {}, remove() {} } }, getComputedStyle: () => ({ lineHeight: '23px' }), parseFloat };
vm.createContext(ctx);
vm.runInContext(comp.slice(a, b).replace('let grown = 0, lineH = 0;', 'var grown = 0, lineH = 0;').replace('const grow =', 'var grow ='), ctx);
const grow = ctx.grow;
text.value = 'h'; grow();
assert.deepStrictEqual(writes, ['auto', '42px'], 'the first word: measured once');
['he', 'hel', 'hell', 'hello'].forEach((v) => { text.value = v; grow(); });
assert.strictEqual(writes.length, 2, 'more words on the same line: nothing measured again');
text.need = 62; text.value = 'hello, and a second line'; grow();
assert.deepStrictEqual(writes.slice(2), ['auto', '64px'], 'the words outgrow the box: it grows');
text.need = 40; text.value = 'hello'; grow();
assert.deepStrictEqual(writes.slice(4), ['auto', '42px'], 'words taken away: measured again, it shrinks');
text.value = ''; grow();
assert.strictEqual(h, '', 'empty: the box is its rows again');
text.need = 900; text.value = 'x'.repeat(2000); grow();
assert.strictEqual(h, '320px', 'never past 40% of the window');

// ── The dialog watcher ──
const surf = fs.readFileSync(path.join(__dirname, '..', 'surfaces.js'), 'utf8');
const c = surf.indexOf('    const isDialog = ');
const d = surf.indexOf('    new MutationObserver((records) => { if (touchesDialog(records)) syncDialogs(); })', c);
assert.ok(c > 0 && d > c, 'the watcher reads the records first');
const sctx = {};
vm.createContext(sctx);
vm.runInContext(surf.slice(c, d).replace('const isDialog', 'var isDialog').replace('const touchesDialog', 'var touchesDialog'), sctx);
const el = (name, inside = false) => ({ nodeType: 1, nodeName: name, firstElementChild: inside ? {} : null, querySelector: (s) => (inside && s === 'dialog' ? {} : null) });
const text1 = { nodeType: 3, nodeName: '#text' };
const touches = sctx.touchesDialog;
assert.strictEqual(touches([{ type: 'childList', addedNodes: [el('DIV'), text1], removedNodes: [] }]), false, 'a chat message: nothing to read');
assert.strictEqual(touches([{ type: 'characterData', addedNodes: [], removedNodes: [] }, { type: 'attributes', target: el('DETAILS'), addedNodes: [], removedNodes: [] }]), false, 'a details opening is not a dialog');
assert.strictEqual(touches([{ type: 'attributes', target: el('DIALOG'), addedNodes: [], removedNodes: [] }]), true, 'a dialog opened or closed');
assert.strictEqual(touches([{ type: 'childList', addedNodes: [el('SECTION', true)], removedNodes: [] }]), true, 'a dialog inside what was added');
assert.strictEqual(touches([{ type: 'childList', addedNodes: [], removedNodes: [el('DIALOG')] }]), true, 'a dialog taken away (its sheet is let go)');
console.log('typing-stays-cheap: the composer measures only when it must; the dialog watcher reads only dialog changes');
