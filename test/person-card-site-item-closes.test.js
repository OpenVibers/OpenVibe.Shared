'use strict';
// A site's own item ("On this site": Chat's Add friend, Mention) closes the card it was chosen on, however the card
// opened (the #904 recheck, 12-22: a card opened by OVUser.bind, the window or the fallback dialog, stayed open after
// an item ran, so a second press ran it again: Chat's Add friend sent twice). On a touch screen every target on the card
// is a finger's 44 px (the site items and Network's actions were 40, the sites 32, Profile and Channel 42).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const { document, window } = parseHTML('<html><body><button id="who" data-ov-user="Example" data-ov-subject="usr_01JAB2C3D4E5F6G7H8J9K0MNPQ">Example</button></body></html>');
globalThis.document = document;
globalThis.window = undefined;
const opened = [];
globalThis.OVWindow = { open(o) { const w = { o, closed: 0, close() { w.closed += 1; } }; opened.push(w); return w; } };
const OVUser = require('../ov-user');

const person = { username: 'Example', display_name: 'Example', subject: 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ', identity_version: 1 };
const fetchImpl = async () => ({ ok: true, json: async () => person });
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
    const ran = [];
    const off = OVUser.register({ id: 'chat-friend-test', label: 'Add a friend here', onSelect: (p) => ran.push(p.username) });
    const unbind = OVUser.bind(document, { fetchImpl });
    const who = document.getElementById('who');

    // The one window (OVWindow loaded).
    who.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    await tick(); await tick();
    assert.strictEqual(opened.length, 1, 'the click opens the card in the one window');
    const win = opened[0];
    await tick(); await tick();
    const item = win.o.body.querySelector('.ovu-here button');
    assert.ok(item, 'the site item is on the card');
    item.dispatchEvent(new window.Event('click'));
    assert.deepStrictEqual(ran, ['Example'], 'the item ran once, for the person on the card');
    assert.strictEqual(win.closed, 1, 'choosing it closes the window, so a second press cannot run it again');
    assert.strictEqual(win.o.body.querySelector('.ovu-here'), null, 'nothing of the card is left to press');

    // The fallback dialog (no OVWindow, no ov-window.js to load).
    delete globalThis.OVWindow;
    unbind();
    const unbind2 = OVUser.bind(document, { fetchImpl });
    const proto = Object.getPrototypeOf(document.createElement('dialog'));
    if (typeof proto.showModal !== 'function') proto.showModal = function () { this.open = true; };
    if (typeof proto.close !== 'function') proto.close = function () { this.open = false; };
    who.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
    const dialog = document.querySelector('dialog');
    assert.ok(dialog, 'the fallback dialog opens');
    await tick(); await tick();
    const item2 = dialog.querySelector('.ovu-here button');
    assert.ok(item2, 'the site item is on the dialog\'s card');
    item2.dispatchEvent(new window.Event('click'));
    assert.deepStrictEqual(ran, ['Example', 'Example'], 'it ran once more');
    assert.strictEqual(document.querySelector('dialog'), null, 'choosing it closes the dialog');
    unbind2(); off();

    // An item the site took back while the card was open (it signed out, left the room its moderation was for) runs
    // nothing when its stale button is pressed; the card still closes. The classic card looks its item up at the press too.
    globalThis.OVWindow = { open(o) { const w = { o, closed: 0, close() { w.closed += 1; } }; opened.push(w); return w; } };
    const taken = [];
    const offBan = OVUser.register({ id: 'room-ban', label: 'Ban from this room', onSelect: (p) => taken.push(p.username) });
    let inRoom = true;
    const offKick = OVUser.register({ id: 'room-kick', label: 'Kick from this room', onSelect: (p) => taken.push('kick ' + p.username), when: () => inRoom });
    const unbind3 = OVUser.bind(document, { fetchImpl });
    const openCard = async () => {
        const before = opened.length;
        who.dispatchEvent(new window.Event('click', { bubbles: true, cancelable: true }));
        await tick(); await tick(); await tick(); await tick();
        assert.strictEqual(opened.length, before + 1, 'the card opens');
        return opened[opened.length - 1];
    };
    const press = (w, label) => { const b = [...w.o.body.querySelectorAll('.ovu-here button')].find((x) => x.textContent === label); assert.ok(b, `${label} is on the card`); b.dispatchEvent(new window.Event('click')); };
    let w3 = await openCard();
    offBan();
    press(w3, 'Ban from this room');
    assert.deepStrictEqual(taken, [], 'an item unregistered while the card was open runs nothing');
    assert.strictEqual(w3.closed, 1, 'and the card closes');
    w3 = await openCard();
    inRoom = false;
    press(w3, 'Kick from this room');
    assert.deepStrictEqual(taken, [], 'an item whose when() no longer holds runs nothing');
    inRoom = true;
    w3 = await openCard();
    press(w3, 'Kick from this room');
    assert.deepStrictEqual(taken, ['kick Example'], 'one still registered and shown runs once');
    // The old API's item (OpenVibeUserMenu), taken back while the card was open.
    globalThis.window = globalThis;
    const UC = require('../user-card');
    const offLegacy = UC.OpenVibeUserMenu.register({ id: 'legacy-ban', label: 'Legacy ban', onSelect: (p) => taken.push('legacy ' + p.username) });
    w3 = await openCard();
    offLegacy();
    press(w3, 'Legacy ban');
    assert.deepStrictEqual(taken, ['kick Example'], 'an old-API item unregistered while the card was open runs nothing');
    // The #904 recheck (12-23): an item replaced under the same id while the card was open ("Add here" taken back, "Remove
    // here" put in its place) never runs the new callback from the old button; the next card shows the new item.
    let offHere = OVUser.register({ id: 'room-here', label: 'Add here', onSelect: (p) => taken.push('add ' + p.username) });
    w3 = await openCard();
    offHere();
    offHere = OVUser.register({ id: 'room-here', label: 'Remove here', onSelect: (p) => taken.push('remove ' + p.username) });
    press(w3, 'Add here');
    assert.deepStrictEqual(taken, ['kick Example'], 'the stale "Add here" runs neither its own callback nor "Remove here"');
    assert.strictEqual(w3.closed, 1, 'and the card closes');
    w3 = await openCard();
    press(w3, 'Remove here');
    assert.deepStrictEqual(taken, ['kick Example', 'remove Example'], 'the card opened after the change shows and runs "Remove here"');
    offHere();
    // the same through the old API (its items read at the press, not bridged)
    let offOld = UC.OpenVibeUserMenu.register({ id: 'legacy-here', label: 'Legacy add', onSelect: (p) => taken.push('legacy add ' + p.username) });
    w3 = await openCard();
    offOld();
    offOld = UC.OpenVibeUserMenu.register({ id: 'legacy-here', label: 'Legacy remove', onSelect: (p) => taken.push('legacy remove ' + p.username) });
    press(w3, 'Legacy add');
    assert.deepStrictEqual(taken, ['kick Example', 'remove Example'], 'an old-API item replaced under its id runs nothing from the old button');
    offOld();
    // an item registered again exactly as it was (same label, same callback) still runs
    const again = (p) => taken.push('again ' + p.username);
    let offAgain = OVUser.register({ id: 'room-again', label: 'Again', onSelect: again });
    w3 = await openCard();
    offAgain(); offAgain = OVUser.register({ id: 'room-again', label: 'Again', onSelect: again });
    press(w3, 'Again');
    assert.deepStrictEqual(taken.slice(-1), ['again Example'], 'the same item registered again runs');
    offAgain();
    unbind3(); offKick();
    delete globalThis.OVWindow;

    // The classic card (user-card.js, when the one card cannot open) looks its item up at the press as well: a button whose
    // item was replaced under the same id runs nothing, not the replacement.
    globalThis.OVUser = { show: async () => null, register: () => () => {} };
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, user: { id: 7, username: 'Example', role: 'user', subject_id: person.subject } }) });
    UC.init({ apiBase: 'https://openvibe.network' });
    const classic = [];
    let offC = UC.OpenVibeUserMenu.register({ id: 'classic-here', label: 'Add here', onSelect: (p) => classic.push('add ' + p.username) });
    const openClassic = async () => { UC.clearCache(); await UC.show('Example', 5, 6); const c = document.querySelector('.openvibe-usercard'); assert.ok(c, 'the classic card is painted'); return c; };
    const pressClassic = (c, label) => { const b = [...c.querySelectorAll('[data-act="site"]')].find((x) => x.textContent.trim() === label); assert.ok(b, `${label} is on the classic card`); b.dispatchEvent(new window.Event('click')); };
    let c = await openClassic();
    offC();
    offC = UC.OpenVibeUserMenu.register({ id: 'classic-here', label: 'Remove here', onSelect: (p) => classic.push('remove ' + p.username) });
    pressClassic(c, 'Add here');
    assert.deepStrictEqual(classic, [], 'the classic card\'s stale "Add here" runs neither callback');
    assert.strictEqual(document.querySelector('.openvibe-usercard'), null, 'and the classic card closes');
    c = await openClassic();
    pressClassic(c, 'Remove here');
    assert.deepStrictEqual(classic, ['remove Example'], 'the classic card opened after the change runs "Remove here" once');
    offC();
    delete globalThis.OVUser; delete globalThis.fetch;

    // Touch: 44 px targets on the card.
    const css = fs.readFileSync(path.join(__dirname, '..', 'ov-user.css'), 'utf8');
    const coarse = /@media \(pointer: ?coarse\) ?\{([^{}]*)\{([^}]*)\}\s*\}/.exec(css);
    assert.ok(coarse, 'the card has a touch-screen rule');
    for (const sel of ['.ovu-here button', '.ovu-more a', '.ovu-more button', '.ovu-sites a', '.ovu-acts a', '.ovu-close']) assert.ok(coarse[1].includes(sel), `${sel} is in the touch rule`);
    assert.match(coarse[2], /min-height: ?44px/, 'at 44 px tall');
    assert.match(coarse[2], /min-width: ?44px/, 'and 44 px wide (a one-letter site action)');
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'ov-user.js'), 'utf8'), /'Close', '[^']*\bovu-close\b/, 'the fallback dialog\'s Close wears the rule');
    console.log('person-card-site-item-closes: a site item closes the bound card (window and dialog), runs only the item its button shows (also on the classic card); 44 px touch targets: passed');
})().catch((err) => { console.error(err); process.exit(1); });
