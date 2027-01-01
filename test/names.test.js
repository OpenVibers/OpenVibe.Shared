'use strict';
// names.js (item 124, 12-31): two words that are dealt, drawn and yours. Every pair joined and lower-case passes the
// username rules and the word filter, also across the seam; nothing is over 16 letters and no name has a digit. The
// same seed deals the same names in Node and in a browser; a site about private things brings no words; a taken name
// is never dealt, and a wanted name that is taken is joined with a word, never a digit.
//   node test/names.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const N = require('../names');
const U = require('../usernames');
const { frontPageOk, containsCoreSlur } = require('openvibe-sdk/front-page');
const contracts = require('openvibe-contracts');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'names.js'), 'utf8');
const services = contracts.services.manifests.map((m) => m.id);

// Network's rules for a username beyond its spelling (OpenVibe.Network server/identity/username-policy.js, read 12-31).
const skeleton = (s) => s.toLowerCase().replace(/_/g, '').replace(/[013457l]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', l: 'i' })[c]);
const system = new Set(['admin', 'administrator', 'moderator', 'root', 'system', 'staff', 'support', 'security', 'official', 'openvibe',
    'signin', 'signup', 'login', 'logout', 'register', 'settings', 'account', 'deleted', 'anonymous', 'alex',
    ...services.flatMap((id) => [id.replace(/-/g, ''), 'openvibe' + id.replace(/-/g, '')])].map(skeleton));
function usernameOk(name) {
    const key = U.normalizeUsername(name);
    return !!key && !key.startsWith('anon') && !/^guest[-_][a-z0-9]{5}$/.test(key) && !system.has(skeleton(key)) && !skeleton(key).startsWith('openvibe');
}
const filterOk = (text) => frontPageOk(text) && !containsCoreSlur(text);

// The words: enough of them, each with its family and its drawing.
assert.ok(N.FIRST.length >= 200, `at least 200 first words (${N.FIRST.length})`);
assert.ok(N.SECOND.length >= 120, `at least 120 second words (${N.SECOND.length})`);
assert.ok(N.FIGURES.length >= 127, `at least 127 figures (${N.FIGURES.length})`);
assert.ok(N.FIRST.length * N.SECOND.length >= 24000, `over 24,000 names (${N.FIRST.length * N.SECOND.length})`);
for (const [list, label] of [[N.FIRST, 'first'], [N.SECOND, 'second']]) {
    const seen = new Set();
    for (const w of list) {
        assert.match(w.word, /^[A-Z][a-z]{2,7}$/, `${label} word ${w.word}: 3 to 8 plain letters`);
        assert.ok(!seen.has(w.word.toLowerCase()), `${label} word ${w.word} once`);
        seen.add(w.word.toLowerCase());
        assert.ok(w.family === 'any' || N.MOMENTS.includes(w.family) || Object.values(N.SITE).includes(w.family), `${w.word}: a known family (${w.family})`);
        // Every word alone, and every piece of it, passes the word filter.
        for (let i = 0; i < w.word.length; i++) for (let j = i + 3; j <= w.word.length; j++) assert.ok(filterOk(w.word.slice(i, j).toLowerCase()), `${w.word}: ${w.word.slice(i, j)}`);
    }
}
for (const w of N.FIRST) {
    assert.ok(N.COLOURS.includes(w.colour) && N.MATERIALS.includes(w.material) && N.MOTIONS.includes(w.motion), `${w.word}: colour, material and motion`);
}
for (const w of N.SECOND) assert.ok(N.FIGURES.includes(w.figure) && Number.isInteger(w.detail), `${w.word}: a figure and its details`);
for (const f of N.MOMENTS) assert.ok((N.FIRST.some((w) => w.family === f) || N.SECOND.some((w) => w.family === f)), `the moment ${f} brings words`);
console.log(`  ✓ ${N.FIRST.length} first words, ${N.SECOND.length} second words, ${N.FIGURES.length} figures, each with its family and drawing`);

// names::one-word-one-figure: the picture is what the word says. A figure is named by one word, or by two that name
// exactly the same thing; the words the first table drew as a neighbour now have their own figure, or went.
const SAME = ['Comet Meteor', 'Daisy Flower', 'House Home', 'Rabbit Bunny', 'Sprout Seedling', 'Shell Seashell', 'Record Vinyl',
    'Fiddle Violin', 'Envelope Letter', 'Robot Droid', 'Gear Cog', 'Boat Sailboat', 'Peak Summit', 'Gem Jewel', 'Spark Sparkle'];
const byFigure = new Map();
for (const w of N.SECOND) byFigure.set(w.figure, (byFigure.get(w.figure) || []).concat(w.word));
for (const [figure, words] of byFigure) {
    if (words.length > 1) assert.ok(SAME.includes(words.join(' ')), `${figure} is drawn for ${words.join(', ')}: one word, or two that are the same thing`);
}
const OWN = { Wolf: 'wolf', Tiger: 'tiger', Panda: 'panda', Otter: 'otter', Llama: 'llama', Dolphin: 'dolphin', Seahorse: 'seahorse',
    Pelican: 'pelican', Toucan: 'toucan', Beetle: 'beetle', Teapot: 'teapot', Waffle: 'waffle', Olive: 'olive', Domino: 'domino',
    Joystick: 'joystick', Firework: 'firework', Sparkler: 'sparkler', Confetti: 'confetti', Clock: 'clock' };
for (const [word, figure] of Object.entries(OWN)) assert.strictEqual(N.read('Happy' + word)?.second.figure, figure, `${word} draws a ${figure}`);
for (const word of ['Button', 'Canyon', 'Clue', 'Nutmeg', 'Chatter', 'Koala', 'Lion', 'Moose', 'Blimp', 'Mug', 'Vase', 'Echo', 'Maze']) {
    assert.ok(!N.SECOND.some((w) => w.word === word), `${word} went: no figure shows exactly that`);
}
// Every family deals at least eight things of its own kind, its own words and the ones it shares.
const SHARED_SRC = SRC.slice(SRC.indexOf('const SECOND_TEXT'), SRC.indexOf('`;', SRC.indexOf('const SECOND_TEXT')));
for (const item of SHARED_SRC.split(/[,\n]/).map((x) => x.replace(/^[a-z]+:/, '').trim()).filter((x) => /^[A-Z][a-z]+$/.test(x))) {
    assert.ok(N.SECOND.some((w) => w.word === item), `the shared word ${item} is a word of another family`);
}
for (const family of [...N.MOMENTS, ...new Set(Object.values(N.SITE))]) {
    const words = N.FAMILIES[family] || [];
    assert.strictEqual(new Set(words).size, words.length, `${family}: each word once`);
    assert.ok(new Set(words.map((w) => w.figure)).size >= 8, `${family}: at least eight things (${words.map((w) => w.word)})`);
}
console.log(`  ✓ one word, one figure (${SAME.length} pairs name the same thing); every family deals at least eight things`);

// Every pair: at most 16 letters, no digit, a valid username, one reading, and clean across the seam.
let pairs = 0;
const seamFails = [];
for (const a of N.FIRST) {
    const al = a.word.toLowerCase();
    for (const b of N.SECOND) {
        const name = a.word + b.word, low = name.toLowerCase();
        pairs++;
        if (name.length > 16 || /\d/.test(name) || !usernameOk(name)) assert.fail(`${name}: at most 16 letters, no digit, a valid username`);
        const read = N.read(low);
        if (!read || read.first !== a || read.second !== b) assert.fail(`${low} reads back as ${a.word} + ${b.word}, its one reading`);
        // Every piece that crosses the seam, in one pass; a failing pass is looked at piece by piece.
        const pieces = [];
        for (let i = 0; i < al.length; i++) for (let j = al.length + 1; j <= low.length; j++) pieces.push(low.slice(i, j));
        if (!filterOk(low) || !frontPageOk(pieces.join(' '))) {
            const bad = [low, ...pieces].filter((p) => !filterOk(p));
            if (bad.length) seamFails.push(`${name} (${bad[0]})`);
        }
    }
}
assert.deepStrictEqual(seamFails, [], 'names the word filter refuses, also across the seam');
console.log(`  ✓ all ${pairs} pairs: at most 16 letters, no digit, valid usernames, read back as themselves, clean across the seam`);

// Dealing: the same seed deals the same names; three different ones; site, moment, anywhere; never a taken name.
const NYE = '2026-12-31T23:10:00Z';
const a = N.deal({ site: 'live', at: NYE, seed: 'seed-0000-live' });
assert.deepStrictEqual(N.deal({ site: 'live', at: NYE, seed: 'seed-0000-live' }), a, 'same seed, same names');
assert.notDeepStrictEqual(N.deal({ site: 'live', at: NYE, seed: 'seed-0001-live' }), a, 'another seed, other names');
assert.deepStrictEqual(a.map((c) => c.from), ['site', 'moment', 'any']);
assert.strictEqual(a[0].family, 'live');
assert.strictEqual(a[1].family, 'newyear', "New Year's Eve is the moment on its night");
assert.ok(a.every((c) => N.read(c.name)?.name === c.name && c.words.join('') === c.name), 'each dealt name reads back');
assert.strictEqual(new Set(a.flatMap((c) => c.words)).size, 6, 'no word twice in one deal');
assert.throws(() => N.deal({ site: 'live' }), /seed/, 'no seed, no names: the server deals');
const held = new Set();
for (let i = 0; i < 300; i++) {
    const cards = N.deal({ site: 'games', at: Date.UTC(2026, 5, 1, 12), seed: 'held-' + String(i).padStart(4, '0'), taken: held });
    assert.strictEqual(cards.length, 3);
    for (const c of cards) { assert.ok(!held.has(c.name.toLowerCase()), `${c.name} was dealt while held`); held.add(c.name.toLowerCase()); }
}
const fnTaken = N.deal({ site: 'food', at: NYE, seed: 'seed-0000-food', taken: (n) => n.includes('e') });
assert.ok(fnTaken.length === 3 && fnTaken.every((c) => !c.name.toLowerCase().includes('e')), 'taken may be a test the server answers');
assert.strictEqual(N.deal({ site: 'live', at: NYE, seed: 'seed-0000-live', count: 5 }).length, 5);
console.log('  ✓ the same seed deals the same three; site, moment and anywhere; a held name is never dealt again');

// The moment: New Year, the time of day, the season and rain, seen in the person's own time.
assert.deepStrictEqual(N.moments(NYE), ['newyear', 'night', 'winter']);
assert.deepStrictEqual(N.moments('2026-07-04T13:00:00Z'), ['summer']);
assert.deepStrictEqual(N.moments('2026-10-12T19:00:00Z'), ['evening', 'autumn', 'rain']);
assert.deepStrictEqual(N.moments('2026-07-04T13:00:00Z', 10 * 60), ['night', 'summer'], 'offset: 23:00 in the person\'s time');

// Sites about private things bring no words: sign-in, mail, money, files, logs.
for (const id of ['network', 'mail', 'billing', 'locker', 'report', 'events', 'exchange', 'trade', 'tips', 'casino']) {
    assert.ok(N.PRIVATE.includes(id), `${id} is private`);
}
for (const id of N.PRIVATE) {
    assert.ok(services.includes(id), `${id} is a site`);
    assert.ok(!(id in N.SITE) && !N.FIRST.concat(N.SECOND).some((w) => w.family === id), `${id} brings no words`);
    const cards = N.deal({ site: id, at: NYE, seed: 'private-' + id + '-0000' });
    assert.ok(cards.length === 3 && !cards.some((c) => c.from === 'site'), `${id}: no card from the site`);
}
console.log('  ✓ the moment is read in the person\'s time; a site about private things brings no words');

// Your own name, when it is taken: joined with a word that fits, never a digit.
const near = N.near('alex', ['alex']);
assert.strictEqual(near.length, 3);
assert.deepStrictEqual(N.near('alex', ['alex']), near, 'the same suggestions every time');
for (const n of near) {
    assert.ok(/alex/i.test(n) && !/\d/.test(n) && usernameOk(n), `${n}: alex joined with a word`);
    assert.ok(n.toLowerCase() !== 'alex');
}
assert.ok(near.some((n) => /^Alex[A-Z]/.test(n)) && near.some((n) => /[a-z]Alex$/.test(n)), 'before and after');
assert.ok(near.every((n) => n.replace(/alex/i, '')[0].toUpperCase() === 'A'), 'a word with the same first letter fits best');
const without = N.near('alex', near.slice(0, 2));
assert.strictEqual(without.length, 3, 'two suggestions taken, three others');
assert.ok(without.every((n) => !near.slice(0, 2).includes(n)), 'a taken suggestion is not suggested');
// names::near-exhausted-prefix: every word with the same first letter in one shape taken (or too long) moves on to the
// other shapes, then to every word; only when every pair is taken are there none.
const quartz = N.near('quartz', ['quartz', 'QuietQuartz', 'QuirkyQuartz']);
assert.strictEqual(quartz.length, 3, `the Q first words taken, three others (${quartz})`);
assert.ok(quartz.every((n) => /quartz/i.test(n) && !['quietquartz', 'quirkyquartz'].includes(n.toLowerCase()) && usernameOk(n)), String(quartz));
assert.ok(quartz.some((n) => /^Quartz[A-Z]/.test(n)), 'no second word starts with Q: a wider word after the name');
assert.ok(N.near('pixie', ['pixie']).includes('PixiePixel'), 'the same first letter after the name, before a wider word');
const long = N.near('JellyfishAdventurers');
assert.strictEqual(long.length, 3, `no J word fits 24 letters, three others (${long})`);
assert.ok(long.every((n) => n.length <= 24 && usernameOk(n)) && long.some((n) => /^JellyfishAdventurers[A-Z][a-z]{2,3}$/.test(n)), String(long));
assert.deepStrictEqual(N.near('quartz', () => true), [], 'every pair taken, none');
// A name may be typed up to 24 (usernames.js): a taken 21-letter one is joined with a three-letter word; over 21 none fits.
const longest = N.near('Jellyfishadventurers1', ['jellyfishadventurers1']);
assert.strictEqual(longest.length, 3, `a 21-letter name is joined too (${longest})`);
assert.ok(longest.every((n) => n.length === 24 && U.normalizeUsername(n)), String(longest));
assert.deepStrictEqual(N.near('Jellyfishadventurers12'), [], 'a 22-letter name has no pair within 24');
assert.deepStrictEqual(N.near('al'), [], 'too short is not a name');
assert.deepStrictEqual(N.near('<b>x</b>'), []);
assert.ok(N.near('j_99').every((n) => (n.match(/\d/g) || []).length === 2), 'their own digits stay, none is added');

// Reading: any case; a name that is not two of ours is null.
assert.strictEqual(N.read('VELVETCOMET').name, 'VelvetComet');
assert.strictEqual(N.read('SleepyLantern').second.figure, 'lantern');
for (const x of ['alex', 'velvet', 'VelvetComet1', 'Velvet_Comet', '', null, 42, 'cometvelvet']) assert.strictEqual(N.read(x), null, String(x));
console.log('  ✓ a wanted name that is taken is joined with a word, never a digit; read() knows our names only');

// The browser: a plain script, no require; window.OVNames deals and reads exactly as Node does.
assert.ok(!/\brequire\(|\bprocess\.|\bBuffer\b/.test(SRC.replace(/\/\*[\s\S]*?\*\//g, '')), 'no Node in the browser file');
const win = {};
vm.runInNewContext(SRC, { window: win });
const args = { site: 'music', at: '2026-04-09T06:30:00Z', seed: 'browser-seed-1' };
assert.deepStrictEqual(JSON.parse(JSON.stringify(win.OVNames.deal(args))), JSON.parse(JSON.stringify(N.deal(args))), 'same seed, same names in a browser');
assert.deepStrictEqual(JSON.parse(JSON.stringify(win.OVNames.read('VelvetComet'))), JSON.parse(JSON.stringify(N.read('VelvetComet'))));

// Served and exported; loaded late by faces.js alone, when a face to draw is on the screen: no site's first page grows.
const files = require('../files');
const pkg = require('../package.json');
assert.ok(files.BROWSER.includes('names.js'), 'served at /shared/names.js');
assert.strictEqual(pkg.exports['./names'], './names.js');
// name-art.js draws from the words (it is itself loaded by no page yet, test/name-art.test.js).
for (const f of files.BROWSER.filter((x) => !['names.js', 'name-art.js', 'faces.js'].includes(x))) {
    assert.ok(!/['"/]names\.js/.test(fs.readFileSync(path.join(__dirname, '..', f), 'utf8')), `${f} does not load names.js`);
}
console.log('  ✓ the same in a browser; served and exported, loaded by no page yet');
console.log('names: all checks passed');
