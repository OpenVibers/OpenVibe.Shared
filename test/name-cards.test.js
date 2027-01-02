'use strict';
// name-cards.js (item 124): the own name is a username as the platform allows it, 3 to 24 letters, digits and _
// (usernames.js, Network's NAME_RE). The field takes 24, a taken name with digits or underscores is offered its
// joined names, every chip shown can be taken, the name from the sign-in is offered up to 24, and Type my own works
// when no card was dealt at all. The README's module list names the three new exports. linkedom, no Chrome; the real
// page is test/name-cards-chrome.test.js.
//   node test/name-cards.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const N = require('../names');
const U = require('../usernames');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'name-cards.js'), 'utf8');
const flush = () => new Promise((ok) => setImmediate(ok));

/** One page with the cards mounted; `taken` answers check() as the server would, with names.near. */
function page(opts = {}, taken = []) {
    const { window, document } = parseHTML('<html><head></head><body><div id="cards"></div></body></html>');
    const drawn = [];
    window.OVNames = N;
    window.OVNameArt = { mount: (el, name) => { drawn.push(name); el.dataset.name = name; return { destroy() {} }; } };
    window.matchMedia = () => ({ matches: false });
    document.documentElement.setAttribute('data-ov-motion', 'off');
    const low = taken.map((t) => t.toLowerCase());
    const check = (name) => Promise.resolve(low.includes(name.toLowerCase()) ? { free: false, near: N.near(name, taken) } : { free: true, near: [] });
    const picked = [], owned = [];
    new Function('window', 'document', 'matchMedia', 'module', SRC)(window, document, window.matchMedia, undefined);
    const api = window.OVNameCards.mount(document.getElementById('cards'), {
        cards: [], check, onPick: (n, how) => picked.push([n, how]), onOwn: (n) => owned.push(n), ...opts,
    });
    // The look arrives: the cards are dealt.
    document.getElementById('ov-name-cards-css').dispatchEvent(new window.Event('load'));
    const $ = (sel) => document.querySelector(sel);
    const type = async (v) => { $('.ovnc-field').value = v; $('.ovnc-field').dispatchEvent(new window.Event('input')); await flush(); };
    const state = () => ({ status: $('.ovnc-status').textContent, go: $('.ovnc-go').textContent, goOff: $('.ovnc-go').disabled,
        chips: [...document.querySelectorAll('.ovnc-chip')].map((c) => c.textContent) });
    return { window, document, api, $, type, state, picked, owned, drawn };
}
const dealt = () => N.deal({ site: 'live', at: Date.UTC(2026, 11, 31, 23, 30), seed: 'name-cards-unit-0' });

(async () => {
    // The field takes what the platform takes: 24, and a 24-letter name is checked, not refused.
    let p = page({ cards: dealt() }, ['alex99', 'Jellyfishadventurer', 'Jellyfishadventurers1']);
    assert.strictEqual(p.document.querySelectorAll('.ovnc-card').length, 3, 'three cards are dealt');
    p.$('.ovnc-own').click();
    assert.ok(p.$('.ovnc-field'), 'Type my own turns the middle card into a field');
    assert.strictEqual(p.$('.ovnc-field').maxLength, 24, 'the field takes up to 24, as usernames.js does');
    const long = 'Abcdefghijklmnopqrstuvwx';
    assert.ok(long.length === 24 && U.normalizeUsername(long), 'a 24-letter username is one the platform allows');
    await p.type(long);
    assert.deepStrictEqual([p.state().status, p.state().goOff], [`${long} is free`, false], 'a free 24-letter name can be taken');
    p.$('.ovnc-go').click();
    assert.deepStrictEqual(p.owned, [long], 'and is theirs');
    await p.type(long + 'y');
    assert.deepStrictEqual([p.state().status, p.state().goOff], ['Letters, digits and _, 3 to 24 of them', true], 'over 24 is refused, and the page says 24');
    console.log('  ✓ the field takes a name of up to 24, as the platform does');

    // A taken name with digits: its joined names keep the digits (they are usernames) and are shown.
    await p.type('alex99');
    let s = p.state();
    assert.strictEqual(s.status, 'alex99 is taken. These are free:');
    assert.deepStrictEqual(s.chips, N.near('alex99', ['alex99']), `the joined names with its digits are offered: ${s.chips}`);
    assert.strictEqual(s.chips.length, 3, 'three of them');
    p.document.querySelector('.ovnc-chip').click(); await flush();
    assert.deepStrictEqual([p.state().status, p.state().goOff, p.$('.ovnc-field').value], [`${s.chips[0]} is free`, false, s.chips[0]], 'a chip fills the field and can be taken');
    console.log('  ✓ a taken name with digits is offered its joined names');

    // Every chip shown can be taken: an 18 to 21 letter name's joined names are 21 to 24 letters.
    for (const wanted of ['Jellyfishadventurer', 'Jellyfishadventurers1']) {
        await p.type(wanted);
        s = p.state();
        assert.strictEqual(s.status, `${wanted} is taken. These are free:`, wanted);
        assert.strictEqual(s.chips.length, 3, `${wanted}: three joined names (${s.chips})`);
        assert.ok(s.chips.some((c) => c.length > 20), `${wanted}: some are longer than 20 (${s.chips})`);
        for (let i = 0; i < s.chips.length; i++) {
            await p.type(wanted);
            const chip = p.document.querySelectorAll('.ovnc-chip')[i], n = chip.textContent;
            chip.click(); await flush();
            assert.deepStrictEqual([p.state().status, p.state().goOff], [`${n} is free`, false], `${n} (${n.length}): a chip shown can be taken`);
        }
    }
    console.log('  ✓ every chip that is shown can be taken');

    // The name from the sign-in: up to 24, like any other name.
    const signIn = 'alexander_the_great_2026';
    assert.strictEqual(signIn.length, 24);
    p = page({ cards: dealt(), suggested: { name: signIn, from: 'Google' } });
    assert.ok(p.$('.ovnc-suggested'), 'a 24-letter name from the sign-in is offered');
    p.$('.ovnc-suggested').click(); await flush();
    assert.deepStrictEqual([p.$('.ovnc-field').value, p.state().status, p.state().goOff], [signIn, `${signIn} is free`, false], 'it goes into the field and is checked');
    assert.strictEqual(page({ suggested: { name: signIn + 'x', from: 'Google' } }).$('.ovnc-suggested'), null, 'over 24 is not offered');
    console.log('  ✓ the name from the sign-in is offered up to 24');

    // No card dealt: Type my own still gives a field (on a card of its own), and the sign-in name still goes into it.
    for (const cards of [[], [{ name: 'x<y', from: 'any' }]]) {
        p = page({ cards });
        assert.strictEqual(p.document.querySelectorAll('.ovnc-card').length, 0, 'no valid card, none dealt');
        assert.ok(p.$('.ovnc-own') && !p.$('.ovnc-own').hidden, 'Type my own is shown');
        p.$('.ovnc-own').click();
        const field = p.$('.ovnc-field');
        assert.ok(field, 'and it turns a card into a field');
        const c = field.closest('.ovnc-card');
        assert.deepStrictEqual([c.getAttribute('aria-checked'), c.dataset.pos, c.querySelector('.ovnc-from').textContent, c.getAttribute('aria-label')],
            ['true', '0', 'yours', 'Your own name'], 'the card is chosen, in front and says yours');
        assert.strictEqual(p.$('.ovnc-own').textContent, 'Back to the cards');
        await p.type('sam_42');
        assert.deepStrictEqual([p.state().status, p.state().go, p.state().goOff], ['sam_42 is free', "I'm sam_42", false], 'a name typed there is checked');
        p.$('.ovnc-go').click();
        assert.deepStrictEqual(p.owned, ['sam_42'], 'and taken');
        p.$('.ovnc-own').click();
        assert.deepStrictEqual([p.document.querySelectorAll('.ovnc-card').length, p.$('.ovnc-own').textContent], [0, 'Type my own'], 'back: no card again');
        assert.strictEqual(p.api.close(), null, 'closing keeps nothing: none was dealt');
    }
    p = page({ cards: [], suggested: { name: 'alexf', from: 'Google' } });
    p.$('.ovnc-suggested').click(); await flush();
    assert.deepStrictEqual([p.$('.ovnc-field') && p.$('.ovnc-field').value, p.state().status], ['alexf', 'alexf is free'], 'the sign-in name fills the field with no card dealt');
    console.log('  ✓ Type my own works when no card was dealt');

    // The README's module list names the new exports.
    const pkg = require('../package.json');
    const row = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').split('\n').find((l) => l.startsWith('| Node modules'));
    for (const name of ['names', 'name-art', 'name-cards']) {
        assert.ok(pkg.exports['./' + name], `./${name} is exported`);
        assert.ok(row.includes('`' + name + '`'), `the README's module list names ${name}`);
    }
    console.log('  ✓ the README lists names, name-art and name-cards');
    console.log('name-cards: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
