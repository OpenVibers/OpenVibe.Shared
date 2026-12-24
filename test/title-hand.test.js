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
    // Live (a post's own page): every cue in seconds, all of it within 1.6 s, the red pen after the rest; the still
    // picture stays as it was, before and after a live one.
    const live = draw({ live: true });
    assert.ok(live.includes('ovth-live') && !svg.includes('ovth-live') && !/\u0001|\u0002|NaN/.test(live), `${name}: live, every cue set`);
    const cues = [...live.matchAll(/--t:([\d.]+)s;--l:([\d.]+)s/g)].map((m) => +m[1] + +m[2]);
    assert.ok(cues.length > 20 && Math.max(...cues) <= 1.6 && Math.max(...cues) > 1.2, `${name}: ${cues.length} cues, done at ${Math.max(...cues)} s`);
    assert.ok(live.length < 160000, `${name}: live ${live.length} characters`);
    assert.strictEqual(draw(), svg, `${name}: a live picture leaves the still one alone`);
    const needed = Object.keys(sc.slots).find((k) => sc.slots[k].needed);
    assert.strictEqual(draw({ words: { ...words, [needed]: '' } }), '', `${name} needs "${needed}"`);
    assert.strictEqual(draw({ words: { ...words, [needed]: '你好' } }), '', `${name}: a script the hand cannot write goes to the plain title`);
}
assert.strictEqual(H.art({ scene: 'photo', words: { text: 'x' }, image: 'javascript:alert(1)' }), '', 'a print needs a picture');
assert.deepStrictEqual([H.art({ scene: 'nope', words: {} }), H.clean('chalk', { text: 'a'.repeat(99), other: 'x', doodle: 'toString' })], ['', { text: 'a'.repeat(48) }]);

const post = { title: 'Your videos moved', url: '/p/1', image: '/m/1.png', art: { scene: 'box', words: { text: 'Your videos moved', to: 'our own server' } } };
assert.ok(D.postHead(post).includes('ovth-box') && D.postHead(post).includes('<span class="ovdb-sr">Your videos moved</span>'), 'the page keeps its real heading');
assert.ok(D.hero(post).includes('ovth-box') && D.card(post).includes('is-hand') && D.card(post).includes('xMidYMin slice') && !D.card(post).includes('<img'), 'a card shows the made title, not the stock cover');
assert.ok(D.postHead(post).includes('ovth-live') && !D.hero(post).includes('ovth-live') && !D.card(post).includes('ovth-live'), 'only the post\'s own page comes alive');
const hw = H.art({ scene: 'homework', words: { text: 'Clips stay in order', wrong: 'order', right: 'ORDER!', grade: 'A' }, title: 'T', live: true });
const at = (re) => [...hw.matchAll(re)].map((m) => +m[1]);
const redStarts = at(/stroke="#d3271b"[^>]*>(?:<g [^>]*>)?<path [^>]*--t:([\d.]+)s/g), allEnds = at(/--t:([\d.]+)s;--l:[\d.]+s/g);
assert.ok(redStarts.length && Math.min(...at(/stroke="#24408e"[^>]*>(?:<g [^>]*>)?<path [^>]*--t:([\d.]+)s/g)) === 0 && Math.min(...redStarts) > 0.5 && Math.max(...allEnds) <= 1.6, 'the pupil writes first, the teacher\'s red pen after');
assert.ok(D.CSS.includes('html[data-ov-motion=reduced] .ovth-live *,html[data-ov-motion=off] .ovth-live *{animation:none!important}') && D.CSS.includes('prefers-reduced-motion:reduce'), 'Calm and Off draw it finished');
const plain = { ...post, art: { scene: 'box', words: {} } };
assert.ok(D.postHead(plain).includes('ovdb-art-svg') && D.card(plain).includes('<img'), 'without its words the post looks as before');
console.log(`title-hand: ${Object.keys(H.SCENES).length} scenes, one hand each`);
