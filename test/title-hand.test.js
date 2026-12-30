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

// PR #1120 review (2): a needed line of nothing but | breaks has no words; every scene steps aside ('') instead of
// throwing (the ransom note had no rows and crashed), and the blog kit draws the plain title, page and grid intact.
for (const [name, sc] of Object.entries(H.SCENES)) {
    const needed = Object.keys(sc.slots).find((k) => sc.slots[k].needed);
    for (const v of ['|', '| | |', ' || ']) {
        assert.strictEqual(H.clean(name, { [needed]: v }), null, `${name}: "${v}" is no ${needed}`);
        assert.strictEqual(H.art({ scene: name, words: { [needed]: v }, title: 'T', image: '/m/1.png' }), '', `${name}: "${v}" draws nothing`);
    }
}
{
    const odd = { title: 'Odd words', url: '/p/odd', art: { scene: 'ransom', words: { quote: '|' } } };
    assert.ok(D.postHead(odd).includes('ovdb-art-svg') && D.card(odd).includes('ovdb-art-svg') && D.grid([odd]).includes('ovdb-card'), 'the plain title for words the hand cannot draw');
    // And a kit that throws anyway (a newer scene, a bug) never takes the page down with it.
    const real = globalThis.OVTitleHand;
    globalThis.OVTitleHand = { art() { throw new TypeError('boom'); } };
    try { assert.ok(D.postHead(odd).includes('ovdb-art-svg') && D.hero(odd).includes('ovdb-art-svg') && D.card(odd).includes('ovdb-art-svg'), 'a scene that throws gets the plain title'); } finally { globalThis.OVTitleHand = real; }
}
// PR #1120 review (3): the print takes every picture the blog kit shows as the cover (devblog.js safeUrl): http too.
for (const image of ['http://cdn.example/m/1.png', 'https://cdn.example/m/1.png', '//cdn.example/m/1.png', '/m/1.png', ' /m/1.png ']) {
    const svg = H.art({ scene: 'photo', words: { text: 'Look at it' }, title: 'T', image });
    assert.ok(svg.includes(`<image href="${image.trim()}"`), `a print of ${image}`);
    const p = { title: 'Look', url: '/p/l', image, art: { scene: 'photo', words: { text: 'Look at it' } } };
    assert.ok(D.postHead(p).includes('ovth-photo') && D.card(p).includes('ovth-photo'), `the post with ${image} keeps its made title`);
}
for (const image of ['javascript:alert(1)', 'data:image/png;base64,AA', 'ftp://x/y.png', 'm/1.png']) assert.strictEqual(H.art({ scene: 'photo', words: { text: 'x' }, image }), '', `no print of ${image}`);

// One gold plate: crossed out with its crown sliding off, or standing with the crown on; both asked for is crossed out.
const RED = /stroke="#e8261a" stroke-width="7"/g, plate = (w) => H.art({ scene: 'ransom', title: 'T', words: { quote: '“why”', ...w } });
assert.ok(plate({ gold: 'Supreme being' }).includes('>SUPREME BEING</text>') && !RED.test(plate({ gold: 'Supreme being' })) && plate({ gold: 'Supreme being' }).includes('rotate(-17)'), 'gold stands, the crown sits');
assert.ok(plate({ struck: 'Supreme' }).includes('>SUPREME</text>') && plate({ struck: 'Supreme' }).match(RED).length === 2 && plate({ struck: 'Supreme' }).includes('rotate(34)'), 'struck is crossed out, the crown slides');
assert.strictEqual(plate({ struck: 'Supreme', gold: 'Being' }), plate({ struck: 'Supreme' }), 'both: crossed out, and drawn no differently');
assert.ok(!/#ffd23f" stroke="#1a1408"/.test(plate({})), 'neither: no crown');
// Live, the gold plate is drawn as it stands: every cue set within 1.6 s, crown on, no red pen across it, and a live
// draw leaves the still plate alone (the Chrome test checks it ends as that still picture).
{
    const w = { gold: 'Supreme being', jab: 'he said it' }, still = plate(w), live = H.art({ scene: 'ransom', title: 'T', words: { quote: '“why”', ...w }, live: true });
    const cues = [...live.matchAll(/--t:([\d.]+)s;--l:([\d.]+)s/g)].map((m) => +m[1] + +m[2]);
    assert.ok(live.includes('ovth-live') && !/\u0001|\u0002|NaN/.test(live) && cues.length > 10 && Math.max(...cues) <= 1.6, `gold, live: ${cues.length} cues, done at ${Math.max(...cues)} s`);
    assert.ok(live.includes('>SUPREME BEING</text>') && live.includes('rotate(-17)') && live.match(RED) === null, 'gold, live: it stands, crown on, not crossed out');
    assert.strictEqual(plate(w), still, 'gold: a live plate leaves the still one alone');
}

const post = { title: 'Your videos moved', url: '/p/1', image: '/m/1.png', art: { scene: 'box', words: { text: 'Your videos moved', to: 'our own server' } } };
assert.ok(D.postHead(post).includes('ovth-box') && D.postHead(post).includes('<span class="ovdb-sr">Your videos moved</span>'), 'the page keeps its real heading');
assert.ok(D.hero(post).includes('ovth-box') && D.card(post).includes('is-hand') && D.card(post).includes('xMidYMin slice') && !D.card(post).includes('<img'), 'a card shows the made title, not the stock cover');
assert.ok(D.postHead(post).includes('ovth-live') && !D.hero(post).includes('ovth-live') && !D.card(post).includes('ovth-live'), 'only the post\'s own page comes alive');
const hw = H.art({ scene: 'homework', words: { text: 'Clips stay in order', wrong: 'order', right: 'ORDER!', grade: 'A' }, title: 'T', live: true });
const at = (re) => [...hw.matchAll(re)].map((m) => +m[1]);
const redStarts = at(/stroke="#d3271b"[^>]*>(?:<g [^>]*>)?<path [^>]*--t:([\d.]+)s/g), allEnds = at(/--t:([\d.]+)s;--l:[\d.]+s/g);
assert.ok(redStarts.length && Math.min(...at(/stroke="#24408e"[^>]*>(?:<g [^>]*>)?<path [^>]*--t:([\d.]+)s/g)) === 0 && Math.min(...redStarts) > 0.5 && Math.max(...allEnds) <= 1.6, 'the pupil writes first, the teacher\'s red pen after');
assert.ok(D.CSS.includes('html[data-ov-motion=off] .ovth-live *{animation:none!important}'), 'Off draws it finished');
assert.ok(!/\.ovth-live[^{]*\{[^}]*animation:none/.test(D.CSS.replace('html[data-ov-motion=off] .ovth-live *{animation:none!important}', '')), 'only Off stops it: Calm and a device asking for less still see it made (motion-setting.test.js)');
const plain = { ...post, art: { scene: 'box', words: {} } };
assert.ok(D.postHead(plain).includes('ovdb-art-svg') && D.card(plain).includes('<img'), 'without its words the post looks as before');
const kit = globalThis.OVTitleHand; delete globalThis.OVTitleHand;
assert.ok(D.postHead(post).includes('ovdb-art-svg') && D.card(post).includes('<img'), 'a page that has not loaded the kit draws the lettering');
globalThis.OVTitleHand = kit;
assert.ok(D.postHead(post).includes('ovth-box'), 'and the made title from the moment it has');
console.log(`title-hand: ${Object.keys(H.SCENES).length} scenes, one hand each`);
