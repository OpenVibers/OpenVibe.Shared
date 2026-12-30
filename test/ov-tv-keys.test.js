'use strict';
// ov-tv.js (plan 178): which element keeps an arrow, and where the arrows stay, without a browser (the same cases run
// in real Chrome in ov-tv-chrome.test.js). Each block is a fault found in review.
const assert = require('assert');
const tv = require('../ov-tv.js');

const R = (left, top, w = 100, h = 40) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });
const key = (k) => ({ key: k, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
function page() {
    const doc = {
        body: { tagName: 'BODY' }, activeElement: null, open: [], els: [],
        documentElement: { classList: { contains: (c) => c === 'ov-tv' } },
        querySelectorAll(sel) { return /dialog/.test(sel) ? this.open : this.els; },
    };
    doc.activeElement = doc.body;
    doc.defaultView = { history: { length: 1, back() {} }, getComputedStyle: () => ({ visibility: 'visible' }) };
    const button = (id, rect) => {
        const el = { id, tagName: 'BUTTON', getAttribute: () => null, matches: () => false, closest: () => null,
            contains: (x) => x === el, getBoundingClientRect: () => rect, focus: () => { doc.activeElement = el; } };
        doc.els.push(el); return el;
    };
    return { doc, button };
}

{   // textarea-leading-newline: a textarea whose text begins with an empty line, the caret at its very start. The caret
    // is on the first line, so Up leaves; lastIndexOf('\n', -1) still looked at position 0 and found that newline, so
    // the field kept Up there and the remote could only leave it with Back.
    const area = { tagName: 'TEXTAREA', getAttribute: () => null, value: '\nabc', selectionStart: 0, selectionEnd: 0 };
    assert.strictEqual(tv.keepsArrow(area, 'up'), false, 'Up at the start of "\\nabc" leaves the field');
    assert.strictEqual(tv.keepsArrow(area, 'down'), true, 'Down there still moves to the next line');
    area.selectionStart = area.selectionEnd = 1;
    assert.strictEqual(tv.keepsArrow(area, 'up'), true, 'on the second line Up moves the caret');
}

{   // stacked-modals: two modal dialogs open, the top one earlier in the page than the one under it. The one holding
    // focus is on top (the browser makes the one under it inert); the arrows went to the last one in the page.
    const { doc, button } = page();
    const upperA = button('upper-a', R(0, 100)), upperB = button('upper-b', R(0, 160));
    const baseA = button('base-a', R(400, 100)), baseB = button('base-b', R(400, 160));
    const dialog = (items) => ({ tagName: 'DIALOG', matches: (s) => s === ':modal', getBoundingClientRect: () => R(0, 80, 300, 200),
        contains: (x) => items.includes(x), querySelectorAll: () => items });
    const upper = dialog([upperA, upperB]), base = dialog([baseA, baseB]);
    doc.open = [upper, base];   // page order: the upper one first
    doc.activeElement = upperA;
    const e = key('ArrowDown'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, upperB, 'Down moves within the dialog that holds focus');
    assert.ok(e.defaultPrevented);
    doc.activeElement = doc.body;
    tv.onKey(key('ArrowDown'), doc);
    assert.strictEqual(doc.activeElement, baseA, 'with nothing focused, the last open dialog in the page as before');
}

{   // shadow-root-field: a textarea inside a shadow root. The document's activeElement is only its host, which keeps no
    // arrow, so Down on the textarea's first line moved focus to the next control.
    const { doc, button } = page();
    const host = button('host', R(0, 0, 300, 80));
    const below = button('below', R(0, 120));
    const inner = { tagName: 'TEXTAREA', getAttribute: () => null, value: 'one\ntwo', selectionStart: 1, selectionEnd: 1 };
    host.shadowRoot = { activeElement: inner };
    doc.activeElement = host;
    let e = key('ArrowDown'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, host, 'Down on the first line stays in the field');
    assert.ok(!e.defaultPrevented, 'and the browser moves the caret');
    inner.selectionStart = inner.selectionEnd = 6;
    e = key('ArrowDown'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, below, 'Down on the last line moves on, from the host\'s box');
    // Back lets go of the field inside the shadow root (not of the host), and then Down leaves from any line.
    doc.activeElement = host; inner.selectionStart = inner.selectionEnd = 1;
    e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(e.defaultPrevented, 'Back lets go of the field first');
    e = key('ArrowDown'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement, below, 'after Back, Down leaves it');
}

{   // released-field-own-keys: after Back lets go of a field, its Enter and arrows are TV mode's. The field's own
    // listener (a chat box sends on Enter) runs before the document's bubble phase, so Enter still sent. The window's
    // capture phase takes them first now and stops them there.
    const { doc, button } = page();
    const above = button('above', R(0, 0));
    const chat = { tagName: 'TEXTAREA', getAttribute: () => null, value: 'hi', selectionStart: 0, selectionEnd: 0, getBoundingClientRect: () => R(0, 100, 300, 80) };
    doc.activeElement = chat;
    const stopped = (e) => { e.stopImmediatePropagation = () => { e.stopped = true; }; return e; };
    let e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(e.defaultPrevented, 'Back lets go of the field');
    e = stopped(key('Enter')); tv.onReleasedKey(e, doc);
    assert.ok(e.defaultPrevented && e.stopped, 'Enter after Back is stopped before the field hears it');
    e = stopped(key('Enter')); tv.onReleasedKey(e, doc);
    assert.ok(!e.defaultPrevented && !e.stopped, 'the next Enter is the field\'s own again');
    tv.onKey(key('GoBack'), doc);
    e = stopped(key('ArrowUp')); tv.onReleasedKey(e, doc);
    assert.ok(e.stopped && doc.activeElement === above, 'Up after Back moves focus before the field can keep it');
}

{   // back-closes-layer: Back with a modal dialog open went back a page, dialog and all. It closes the dialog now (its
    // cancel may refuse), focus goes back to what opened it, and Back on a dialog that refused leaves the page.
    const { doc, button } = page();
    doc.backs = 0; doc.defaultView.history = { length: 3, back: () => doc.backs++ };
    const opener = button('open', R(0, 0));
    const inside = { id: 'inside', tagName: 'BUTTON', getAttribute: () => null };
    let refuse = false;
    const dlg = { tagName: 'DIALOG', open: true, matches: (s) => s === ':modal', getBoundingClientRect: () => R(0, 80, 300, 200),
        contains: (x) => x === inside, querySelectorAll: () => [inside], hasAttribute: () => false,
        close() { this.open = false; }, requestClose() { if (!refuse) this.close(); } };
    doc.open = [dlg];
    inside.closest = (s) => (/dialog/.test(s) ? dlg : null);
    doc.querySelectorAll = function (sel) { return /dialog/.test(sel) ? this.open.filter((d) => d.open) : this.els; };
    tv.track(doc, inside, opener);   // focus went from the button into the dialog
    doc.activeElement = inside;
    let e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(e.defaultPrevented && dlg.open === false, 'Back closes the open dialog');
    assert.strictEqual(doc.backs, 0, 'and the page stays');
    assert.strictEqual(doc.activeElement, opener, 'focus goes back to what opened it');
    dlg.open = true; refuse = true; doc.activeElement = inside;
    e = key('GoBack'); tv.onKey(e, doc);
    assert.ok(dlg.open && doc.backs === 0, 'a dialog that refuses stays open, and so does the page');
    e = key('GoBack'); tv.onKey(e, doc);
    assert.strictEqual(doc.backs, 1, 'Back again goes back a page');
}

console.log('ov-tv-keys: ok');
