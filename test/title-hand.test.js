'use strict';
// Titles made by hand (title-hand.js): every scene draws from its own words, keeps its look, lets no markup through and
// steps aside when it cannot do the title justice. And the blog kit uses it when a post names a scene.
const assert = require('assert');
const H = require('../title-hand');
const D = require('../devblog');

const LINE = 'Clips stay in order: 4 of 4, “really”';
for (const [name, sc] of Object.entries(H.SCENES)) {
    const words = Object.fromEntries(Object.entries(sc.slots).map(([k, v]) => [k, k === 'doodle' ? 'chart' : k === 'items' ? 'Clips=GONE|Faster replays' : LINE.slice(0, v.max)]));
    const draw = (over = {}) => H.art({ scene: name, words, title: 'T', image: '/m/1.png', ...over });
    const svg = draw();
    assert.ok(/^<svg class="ovth /.test(svg) && svg.endsWith('</svg>'), `${name} draws`);
    assert.strictEqual(svg, draw(), `${name}: the same post, the same picture`);
    assert.notStrictEqual(svg, draw({ seed: 'another' }), `${name}: another post, another hand`);
    assert.ok(!/NaN|undefined|Infinity/.test(svg), `${name}: every number is one`);
    const [, , w, h] = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(svg).slice(1).map(Number);
    assert.ok(w === 416 && h >= 180 && h <= 640, `${name}: ${h} high for the longest words`);
    assert.ok(svg.length < 60000, `${name}: ${svg.length} characters`);
    const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    assert.strictEqual(new Set(ids).size, ids.length);
    for (const m of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(m[1]), `${name}: ${m[1]} is there`);
    const evil = draw({ words: Object.fromEntries(Object.keys(sc.slots).map((k) => [k, k === 'doodle' ? 'constructor' : '<i onload="x">'])), title: '"><script>' });
    assert.ok(!/<i |<script/.test(evil), `${name}: words are words`);
    const needed = Object.keys(sc.slots).find((k) => sc.slots[k].needed);
    assert.strictEqual(draw({ words: { ...words, [needed]: '' } }), '', `${name} needs "${needed}"`);
    assert.strictEqual(draw({ words: { ...words, [needed]: '你好' } }), '', `${name}: a script the hand cannot write goes to the plain title`);
}
assert.strictEqual(H.art({ scene: 'photo', words: { text: 'x' }, image: 'javascript:alert(1)' }), '', 'a print needs a picture');
assert.deepStrictEqual([H.art({ scene: 'nope', words: {} }), H.clean('chalk', { text: 'a'.repeat(99), other: 'x', doodle: 'toString' })], ['', { text: 'a'.repeat(48) }]);

// One gold plate: crossed out with its crown sliding off, or standing with the crown on; both asked for is crossed out.
const RED = /stroke="#e8261a" stroke-width="7"/g, plate = (w) => H.art({ scene: 'ransom', title: 'T', words: { quote: '“why”', ...w } });
assert.ok(plate({ gold: 'Supreme being' }).includes('>SUPREME BEING</text>') && !RED.test(plate({ gold: 'Supreme being' })) && plate({ gold: 'Supreme being' }).includes('rotate(-17)'), 'gold stands, the crown sits');
assert.ok(plate({ struck: 'Supreme' }).includes('>SUPREME</text>') && plate({ struck: 'Supreme' }).match(RED).length === 2 && plate({ struck: 'Supreme' }).includes('rotate(34)'), 'struck is crossed out, the crown slides');
assert.strictEqual(plate({ struck: 'Supreme', gold: 'Being' }), plate({ struck: 'Supreme' }), 'both: crossed out, and drawn no differently');
assert.ok(!/#ffd23f" stroke="#1a1408"/.test(plate({})), 'neither: no crown');

const post = { title: 'Your videos moved', url: '/p/1', image: '/m/1.png', art: { scene: 'box', words: { text: 'Your videos moved', to: 'our own server' } } };
assert.ok(D.postHead(post).includes('ovth-box') && D.postHead(post).includes('<span class="ovdb-sr">Your videos moved</span>'), 'the page keeps its real heading');
assert.ok(D.hero(post).includes('ovth-box') && D.card(post).includes('is-hand') && D.card(post).includes('xMidYMin slice') && !D.card(post).includes('<img'), 'a card shows the made title, not the stock cover');
const plain = { ...post, art: { scene: 'box', words: {} } };
assert.ok(D.postHead(plain).includes('ovdb-art-svg') && D.card(plain).includes('<img'), 'without its words the post looks as before');
const kit = globalThis.OVTitleHand; delete globalThis.OVTitleHand;
assert.ok(D.postHead(post).includes('ovdb-art-svg') && D.card(post).includes('<img'), 'a page that has not loaded the kit draws the lettering');
globalThis.OVTitleHand = kit;
assert.ok(D.postHead(post).includes('ovth-box'), 'and the made title from the moment it has');
console.log(`title-hand: ${Object.keys(H.SCENES).length} scenes, one hand each`);
