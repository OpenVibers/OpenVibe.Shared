'use strict';
// Just the hand's own geometry, plus every public scene. The old SHA256 values were taken at ddb22160.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const H = require('../title-hand');

const old = {
    "ransom": [
        "be4d0ce3e39fb93185b364f40658b3fbe546debc59bd3ca22d61001199f93fd3",
        "2115014926ed7bfa97dbf17c4e8715a46e16d904a87333b9727f7b2e138b8a40"
    ],
    "homework": [
        "6c7d454c598a749a1cbfaec193b2021218659a3f3002bb1598dbbb129fd269c4",
        "ce10f2b0b680ec8dfb85449f433d54622bb131123e70827d88fb433f4ed7e0da"
    ],
    "cassette": [
        "ccd5947e1273409122e8788dd5d698677701dd9be16dee72880b12c8a61b14fb",
        "39c3d0454d1b2e16f000399cbd7b0a6342ac994bd88e91c2f49c2e500bdeeb16"
    ],
    "chalk": [
        "15e906897ed9bff25c958f7f98140f08376720641e8c6af4fb5941d640a0561f",
        "e9ff9737d189e926fc9a9345359e06c57d71cd219be9b0c4a2efbb5edc92e90f"
    ],
    // The new boarding scene has its own baseline; existing snapshots remain unchanged.
    "boarding": [
        "db614c6ec394e39823b160a824fb77f42a26f4f5c2a088470a0aa904805152b7",
        "715366bf0e84f23d753b55256c1592b8531ab3cfde8b0a7f80f583d68bfff430"
    ],
    "receipt": [
        "4d1aa950922e424a47cbad72390f97385592a7117edc7cc8842e00080de2482e",
        "d3780401d744e0c99b918306f93fd416dc446768bb6189d8e24038575d16d547"
    ],
    "photo": [
        "55b0f7a9ce28299f8fa9ea950ea1b7d914b1a6898daa5287c21d5cb2e4220937",
        "8f25cfc06ecdfd02d7788c6d015b8a3454817289d1ada15501afeacf4a8dc51e"
    ],
    "box": [
        "14c699a5a75823207f4f5d54464a340e38f334233e2d5d15003ffee3d397a9da",
        "a3d484933c4aab4f1796b610e3f63ead3f82b530802014be180890bc135f5c29"
    ],
    "stickers": [
        "523afbead991347a5628e07e385b9da66db832fa08b33c54e679e9f9a67ffb06",
        "9e1a30853946c3a59c75ec4d97db2b2585f151dd944bacb0c68156f49cc2df9e"
    ]
};
const LINE = 'Clips: “really”… — 4 of 4';
for (const [scene, sc] of Object.entries(H.SCENES)) {
    const words = Object.fromEntries(Object.entries(sc.slots).map(([k,v]) => [k, k === 'doodle' ? 'chart' : k === 'items' ? 'Clips=GONE|Faster replays' : LINE.slice(0,v.max)]));
    for (const [i, live] of [false,true].entries()) {
        const svg = H.art({ scene, words, title: 'T', image: '/m/1.png', live });
        assert.strictEqual(crypto.createHash('sha256').update(svg).digest('hex'), old[scene][i], scene + ': unchanged lettering is byte identical');
    }
}

// Expose the private glyph geometry to this test, without adding public API.
const source = fs.readFileSync(path.join(__dirname, '../title-hand.js'), 'utf8');
const marker = 'return { art, clean, SCENES, DOODLES: Object.keys(DOODLES), writable };';
assert.ok(source.includes(marker));
const context = { module: { exports: {} } };
vm.runInNewContext(source.replace(marker, 'return { art, clean, SCENES, DOODLES: Object.keys(DOODLES), writable, G, fold, ink, inkW, block, LEAD, SPACE };'), context);
const { G, fold, ink, inkW, block, LEAD, SPACE } = context.module.exports;

const names = ['Røsvik', 'Ærø', 'Åse', 'Zoë', 'Müller', 'Peña', 'Garçon'];
const expected = ['RØSVIK', 'ÆRØ', 'ÅSE', 'ZOË', 'MÜLLER', 'PEÑA', 'GARÇON'];
for (const [i, name] of names.entries()) {
    assert.equal(fold(name), expected[i], name + ': the hand keeps the letters');
    assert.ok(H.writable(name), name + ': can be written by hand');
    for (const [scene, sc] of Object.entries(H.SCENES)) {
        const needed = Object.keys(sc.slots).find(k => sc.slots[k].needed);
        const words = Object.fromEntries(Object.entries(sc.slots).filter(([,v]) => v.needed).map(([k]) => [k, name]));
        if (sc.slots.aside) words.aside = name;
        if (sc.slots.name) words.name = name;
        const svg = H.art({ scene, words, title: 'Name', image: '/m/1.png' });
        assert.ok(svg.startsWith('<svg ') && !/NaN|Infinity|undefined/.test(svg), scene + ': draws ' + name);
        assert.strictEqual(H.clean(scene, words)[needed], name);
        const live = H.art({ scene, words, title: 'Name', image: '/m/1.png', live: true });
        assert.ok(live.includes('ovth-live') && !/NaN|Infinity|undefined/.test(live), scene + ': live draws ' + name);
        const ends = [...live.matchAll(/--t:([\d.]+)s;--l:([\d.]+)s/g)].map(m => +m[1] + +m[2]);
        assert.ok(ends.length && Math.max(...ends) <= 1.601, scene + ': marks still finish in the animation budget');
    }
}
assert.equal(fold('éèêñçýÿ'), 'ÉÈÊÑÇÝŸ');
assert.equal(fold('Œ Æ ß Þ Ð'), 'Œ Æ ẞ Þ Ð');
assert.equal(fold('A' + '\u030a'), 'Å', 'a decomposed ring still makes an Å');
for (const name of ['Γιάννης', 'Кирилл', '你好']) assert.equal(H.writable(name), false, 'other scripts keep their plain treatment');
for (const [marked, base] of Object.entries({ 'Ø':'O', 'Å':'A', 'Ä':'A', 'Ö':'O', 'Ü':'U', 'Ë':'E', 'Ï':'I', 'É':'E', 'È':'E', 'Ê':'E', 'Ñ':'N', 'Ç':'C' })) {
    assert.ok(G[marked].length > G[base].length, marked + ': a distinct extra stroke');
}
for (const ch of 'ÆŒẞÞÐ') assert.ok(G[ch] && G[ch].length >= 2, ch + ': its own glyph');
for (const word of [...expected, 'ÆŒẞÞÐ', 'ÏI ØO']) {
    const letters = [...word];
    const markup = ink(word, 0, 14, 14, { c: '#000', r: () => 0.5 });
    const starts = [...markup.matchAll(/transform="translate\(([\d.]+) [\d.]+\)/g)].map(m => +m[1]);
    const wants = [];
    let x = 0;
    for (const ch of letters) {
        if (ch === ' ') x += SPACE;
        else { wants.push(+x.toFixed(2)); x += G[ch][0] + LEAD; }
    }
    assert.deepStrictEqual(starts, wants, word + ': drawn glyph advances follow the same widths');
    assert.ok(Math.abs(inkW(word, 14) - (x - LEAD)) < 1e-9, word + ': width matches last drawn advance');
}
// The teacher circles the accented word using the measured width, not an unaccented approximation.
const text = 'Røsvik Åse', bad = 'Røsvik', b = block(text, 312, 5, 31, 13);
const hw = H.art({ scene: 'homework', words: { text, wrong: bad }, title: 'Name' });
const circle = /<path d="M([\d.]+) [^"]+" fill="none" stroke="#d3271b" stroke-width="3"/.exec(hw);
assert.ok(circle, 'the teacher can circle an accented word');
assert.equal(+circle[1], +(64 + inkW(bad, b.cap) + 5).toFixed(2), 'the circle encloses the actual accented word width');
console.log(`title-hand-letters: ${Object.keys(old).length * 2} SVG hashes; ${Object.keys(H.SCENES).length * names.length} scenes/names, accent/ligature widths, live and teacher circle passed`);
