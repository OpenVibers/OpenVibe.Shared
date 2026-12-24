'use strict';
// ov-tv.js (plan 178): the focus fixes OpenVibe.Live found on a TV-sized screen (Live#1849, home, channel and watch at
// 1920 × 1080), so Live can drop its own tv-nav.js for this file without losing them. Without a browser; the same
// cases run in real Chrome in ov-tv-chrome.test.js.
const assert = require('assert');
const tv = require('../ov-tv.js');

const box = (left, top, w = 100, h = 60) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });

// A small page: buttons with rects and focus, in TV mode; `props` gives one its tag, type or attributes.
function page(rects, activeId, props = {}) {
    const els = {};
    const doc = {
        body: { id: 'body' },
        documentElement: { classList: { contains: (c) => c === 'ov-tv' } },
        defaultView: { getComputedStyle: () => ({ visibility: 'visible' }), history: { length: 3, back() { doc.wentBack = true; } } },
        querySelectorAll: (sel) => (/dialog|popover/.test(sel) ? [] : Object.values(els)),
    };
    for (const [id, r] of Object.entries(rects)) {
        const p = props[id] || {};
        els[id] = Object.assign({
            id, tagName: 'BUTTON', getAttribute: (k) => (p.attrs || {})[k] ?? null, contains: (x) => x === els[id], closest: () => null,
            matches: (sel) => sel === ':disabled' && !!p.disabled,
            getBoundingClientRect: () => r, focus() { doc.activeElement = els[id]; }, click() { doc.clicked = id; },
        }, p);
    }
    doc.activeElement = activeId ? els[activeId] : doc.body;
    return doc;
}
const key = (k, more = {}) => Object.assign({ key: k, defaultPrevented: false, prevented: false, preventDefault() { this.prevented = true; } }, more);
let passed = 0;
function check(name, fn) { fn(); passed++; console.log(`  ✓ ${name}`); }

check('a tile lifted a pixel by its focus look does not put its own row "below" it (Down went sideways for ever)', () => {
    const row = { clips: box(758, 100, 186, 98), ai: box(946, 99, 186, 98), hours: box(1134, 100, 186, 98), more: box(832, 262, 246, 51) };
    const doc = page(row, 'ai');
    const e = key('ArrowDown'); tv.onKey(e, doc);
    assert.strictEqual(doc.activeElement.id, 'more', 'Down from the lifted tile goes to the button under the row');
    assert.ok(e.prevented);
    assert.strictEqual(tv.pick(row.ai, [{ rect: row.clips, item: 'clips' }], 'down'), null, 'its neighbour is beside it, not below');
    assert.strictEqual(tv.pick(row.clips, [{ rect: box(946, 101, 186, 98), item: 'ai' }], 'up'), null);
});

check('Up from a chat box goes to the chat\'s buttons, not a resize grip as tall as the chat beside it', () => {
    const doc = page({ input: box(1598, 876, 255, 42), grip: box(1505, 56, 12, 1024), people: box(1773, 66, 40, 36) }, 'input');
    tv.onKey(key('ArrowUp'), doc);
    assert.strictEqual(doc.activeElement.id, 'people');
    const across = page({ input: box(1598, 876, 255, 42), side: box(1900, 0, 12, 1080), send: box(1856, 874, 46, 44) }, 'input');
    tv.onKey(key('ArrowRight'), across);
    assert.strictEqual(across.activeElement.id, 'send', 'across too: a full-height strip is not "right of" a field it spans');
});

check('nothing inside a closed <details> (a More menu) is a target, nor what the browser says is not drawn', () => {
    const win = { getComputedStyle: () => ({ visibility: 'visible' }) };
    const menu = { tagName: 'DETAILS' };
    const at = (tagName, parentElement, extra = {}) => Object.assign({
        tagName, parentElement, getAttribute: () => null, matches: () => false, getBoundingClientRect: () => box(1291, 970, 196, 43),
        closest: (sel) => (/details/.test(sel) ? menu : null),
    }, extra);
    assert.ok(!tv.navigable(at('A', { tagName: 'DIV' }), win), 'an item in the shut menu');
    assert.ok(tv.navigable(at('SUMMARY', menu), win), 'the menu\'s own summary (its "More" button)');
    assert.ok(!tv.navigable(at('BUTTON', null, { closest: () => null, checkVisibility: () => false }), win), 'not drawn');
    const doc = page({ share: box(1130, 878, 110, 40), item: box(1291, 970, 196, 43), tab: box(1058, 1201, 151, 49) }, 'share',
        { item: { tagName: 'A', closest: (sel) => (/details/.test(sel) ? menu : null) } });
    tv.onKey(key('ArrowDown'), doc);
    assert.strictEqual(doc.activeElement.id, 'tab', 'Down from Share moves on past the shut menu');
});

check('from a player\'s box the arrows go into its controls (none lay beyond the box that holds them)', () => {
    const rects = { box: box(0, 56, 1510, 849), play: box(10, 750, 40, 40), mute: box(54, 750, 40, 40), share: box(1130, 918, 110, 40) };
    const holds = { box: { tagName: 'DIV', attrs: { tabindex: '0' }, contains: (x) => ['box', 'play', 'mute'].includes(x && x.id) } };
    let doc = page(rects, 'box', holds);
    tv.onKey(key('ArrowRight'), doc);
    assert.strictEqual(doc.activeElement.id, 'play', 'Right: the first control from the left');
    doc = page(rects, 'box', holds);
    tv.onKey(key('ArrowDown'), doc);
    assert.ok(['play', 'mute'].includes(doc.activeElement.id), `Down: into the bar (${doc.activeElement.id})`);
    tv.onKey(key('ArrowDown'), doc);
    assert.strictEqual(doc.activeElement.id, 'share', 'and on out of it below');
    const card = page({ card: box(0, 0, 300, 200), inner: box(250, 10, 40, 40), below: box(0, 240, 300, 200) }, 'card',
        { card: { tagName: 'A', contains: (x) => ['card', 'inner'].includes(x && x.id) } });
    tv.onKey(key('ArrowDown'), card);
    assert.strictEqual(card.activeElement.id, 'below', 'a card link that holds a button is a control: Down goes past it');
});

// The player in full screen: `inside` are its controls; the rest of the page lies hidden behind it.
function fullscreen(rects, inside, activeId) {
    const doc = page(rects, activeId);
    const all = doc.querySelectorAll('*');
    const player = {
        id: 'player', tagName: 'DIV', getAttribute: () => null, matches: () => false,
        contains: (x) => x === player || inside.includes(x && x.id),
        querySelectorAll: () => all.filter((x) => inside.includes(x.id)),
        getBoundingClientRect: () => box(0, 0, 1920, 1080),
    };
    doc.fullscreenElement = player;
    doc.exits = 0;
    doc.exitFullscreen = () => { doc.exits++; return Promise.reject(new Error('the browser refused')); };
    return doc;
}
const bar = { play: box(10, 897, 40, 40), mute: box(54, 897, 40, 40), chatPeople: box(1773, 66, 40, 36), share: box(1130, 878, 110, 40) };

check('full screen: the arrows stay on the player\'s controls; the page behind it is out of reach', () => {
    let doc = fullscreen(bar, ['play', 'mute'], 'play');
    tv.onKey(key('ArrowRight'), doc);
    assert.strictEqual(doc.activeElement.id, 'mute');
    const up = key('ArrowUp'); tv.onKey(up, doc);
    assert.strictEqual(doc.activeElement.id, 'mute', 'nothing of the player above: the hidden chat button is not taken');
    assert.ok(!up.prevented);
    doc = fullscreen(bar, ['play', 'mute'], 'share');   // focus left behind the player when it went full screen
    tv.onKey(key('ArrowLeft'), doc);
    assert.ok(['play', 'mute'].includes(doc.activeElement.id), `focus behind the player: the press starts on it (${doc.activeElement.id})`);
});

check('full screen: Back leaves full screen and stays on the page; a second Back before it is out does not leave either', () => {
    const doc = fullscreen(bar, ['play', 'mute'], 'mute');
    let back = key('GoBack'); tv.onKey(back, doc);
    assert.ok(back.prevented && doc.exits === 1 && !doc.wentBack, 'out of full screen, the page stays');
    assert.strictEqual(doc.activeElement.id, 'mute', 'focus stays on the control');
    back = key('Unidentified', { keyCode: 461 }); tv.onKey(back, doc);
    assert.ok(back.prevented && doc.exits === 2 && !doc.wentBack, 'still full screen: never a page back as well');
    doc.fullscreenElement = null;
    tv.onKey(key('GoBack'), doc);
    assert.ok(doc.wentBack, 'out of full screen, Back goes back a page');
    const old = fullscreen(bar, ['play', 'mute'], 'play');   // older Tizen names it webkit…
    old.webkitFullscreenElement = old.fullscreenElement; old.fullscreenElement = undefined; delete old.exitFullscreen;
    old.webkitExitFullscreen = function () { this.webkitExits = (this.webkitExits || 0) + 1; };
    tv.onKey(key('XF86Back', { keyCode: 10009 }), old);
    assert.ok(old.webkitExits === 1 && !old.wentBack);
    // A sheet left open behind the player is out of sight: Back leaves full screen rather than closing it unseen.
    const behind = fullscreen(bar, ['play', 'mute'], 'play');
    behind.defaultView.KeyboardEvent = class { constructor(type, o) { Object.assign(this, o, { type }); } };
    const sheet = { tagName: 'DIV', getAttribute: (a) => (a === 'aria-modal' ? 'true' : null), getBoundingClientRect: () => box(400, 200, 600, 400),
        matches: () => false, hasAttribute: () => false, contains: () => false, dispatchEvent() { sheet.escaped = true; return true; } };
    const base = behind.querySelectorAll;
    behind.querySelectorAll = (sel) => (/aria-modal/.test(sel) ? [sheet] : base(sel));
    tv.onKey(key('GoBack'), behind);
    assert.ok(behind.exits === 1 && !sheet.escaped && !behind.wentBack);
});

check('full screen in a browser without :modal (an older TV\'s): a dialog opened over the player keeps the remote', () => {
    const rects = { ...bar, ok: box(800, 500), cancel: box(900, 500) };
    const doc = fullscreen(rects, ['play', 'mute'], 'ok');
    const els = doc.querySelectorAll('*'), mine = els.filter((x) => ['ok', 'cancel'].includes(x.id));
    const dialog = {
        tagName: 'DIALOG', getAttribute: () => null, hasAttribute: () => false, getBoundingClientRect: () => box(700, 400, 400, 200),
        matches: () => { throw new SyntaxError("':modal' is not a valid selector"); },
        contains: (x) => mine.includes(x), querySelectorAll: () => mine,
        close() { dialog.closed = true; }, requestClose() { dialog.closed = true; },
    };
    doc.querySelectorAll = (sel) => (/dialog/.test(sel) ? (dialog.closed ? [] : [dialog]) : /popover/.test(sel) ? [] : els);
    tv.onKey(key('ArrowRight'), doc);
    assert.strictEqual(doc.activeElement.id, 'cancel', 'Right stays in the dialog, not the player it makes inert');
    tv.onKey(key('ArrowLeft'), doc);
    assert.strictEqual(doc.activeElement.id, 'ok');
    const back = key('GoBack'); tv.onKey(back, doc);
    assert.ok(back.prevented && dialog.closed && doc.exits === 0, 'Back closes the dialog first, and the player stays full screen');
});

check('Enter presses a custom role="button" (and switches, tabs …); a disabled control never activates', () => {
    const grid = { a: box(0, 0), b: box(120, 0) };
    const pen = page(grid, 'a', { a: { tagName: 'SPAN', attrs: { role: 'button', tabindex: '0' } } });
    let e = key('Enter'); tv.onKey(e, pen);
    assert.ok(e.prevented && pen.clicked === 'a', 'the span role="button" was pressed');
    const sw = page(grid, 'a', { a: { tagName: 'DIV', attrs: { role: 'switch', tabindex: '0' } } });
    tv.onKey(key('Enter'), sw); assert.strictEqual(sw.clicked, 'a');
    const plain = page(grid, 'a', { a: { tagName: 'DIV', attrs: { tabindex: '0' } } });
    e = key('Enter'); tv.onKey(e, plain); assert.ok(!e.prevented && !plain.clicked, 'a focusable div with no role is left alone');
    const button = page(grid, 'a');
    e = key('Enter'); tv.onKey(e, button); assert.ok(!e.prevented && !button.clicked, 'a real button presses itself');
    const handled = page(grid, 'a', { a: { tagName: 'SPAN', attrs: { role: 'button' } } });
    tv.onKey(key('Enter', { defaultPrevented: true }), handled); assert.ok(!handled.clicked, 'its own Enter handler already pressed it');
    for (const [name, p] of [
        ['a checkbox in a disabled fieldset', { tagName: 'INPUT', type: 'checkbox', disabled: false, matches: (sel) => sel === ':disabled' }],
        ['a disabled checkbox', { tagName: 'INPUT', type: 'checkbox', disabled: true }],
        ['an aria-disabled checkbox', { tagName: 'INPUT', type: 'checkbox', attrs: { 'aria-disabled': 'true' }, closest: (sel) => (/aria-disabled/.test(sel) ? {} : null) }],
        ['an aria-disabled role="button"', { tagName: 'SPAN', attrs: { role: 'button', 'aria-disabled': 'true' }, closest: (sel) => (/aria-disabled/.test(sel) ? {} : null) }],
    ]) {
        const doc = page(grid, 'a', { a: p });
        e = key('Enter'); tv.onKey(e, doc);
        assert.ok(!doc.clicked, `${name} did not activate`);
        assert.ok(e.prevented, `${name}: nor did the browser's Enter (no click, no form sent)`);
    }
});

console.log(`ov-tv-focus: ${passed} passed`);
