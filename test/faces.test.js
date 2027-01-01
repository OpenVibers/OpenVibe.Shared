'use strict';
// faces.js (item 124): somebody without a picture wears the one their name draws, where the page has faces 'names'.
//   - who draws: a person with a username and no picture (or a broken one); anons, bots, agents and services keep theirs;
//   - the setting is 'names' by default, the same in navbar.js and faces.js, and a page that says 'letters' draws nothing;
//   - in a page the box keeps its letter; names.js and name-art.js are fetched once, only when such a face is seen,
//     and then every waiting box is drawn in place (an <img> gets the drawing as its src); a box a server drew is left;
//   - from Node, svg() is name-art's own drawing, so a server-drawn page shows the same picture;
//   - a name that is not ours is dealt only figures that are no remark about a person; a name that chose one keeps it.
// linkedom, no Chrome.   node test/faces.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const F = require('../faces');
const A = require('../name-art');
const N = require('../names');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'faces.js'), 'utf8');
const flush = () => new Promise((ok) => setImmediate(ok));

// Who draws.
const person = { username: 'VelvetComet', subject: 'usr_01JABCDEFGHJKMNPQRSTVWXYZ0' };
assert.strictEqual(F.nameOf(person), 'VelvetComet', 'a person without a picture draws their name');
assert.strictEqual(F.nameOf({ username: '@alex' }), 'alex', 'any username, ours or not');
assert.strictEqual(F.nameOf({ ...person, avatar_url: 'https://openvibe.media/o/med_1' }), null, 'their own picture is never touched');
assert.strictEqual(F.nameOf({ ...person, avatar_url: 'https://openvibe.media/o/med_1' }, { broken: true }), 'VelvetComet', 'a broken picture falls back the same way');
for (const keep of [{ username: 'anon_12', is_anon: true }, { username: 'Someone', anon_number: 12 }, { id: 'anon_3', username: 'guest_3x' }, { username: 'anon42' },
    { username: 'HelperBot', is_bot: true }, { username: 'Codes', kind: 'agent' }, { username: 'Watch', type: 'service' }, { username: 'relay', account_type: 'bot' },
    { username: 'Scout', subject: 'agt_01JABCDEFGHJKMNPQRSTVWXYZ0' }, { username: 'no' }, { username: 'two words' }, null, 'alex']) {
    assert.strictEqual(F.nameOf(keep), null, `keeps what it has: ${JSON.stringify(keep)}`);
}
console.log('  ✓ people without a picture draw their name; anons, bots, agents, services and pictures keep theirs');

// The setting: names on every site together (since 4.599.0); a page that says letters keeps them.
assert.strictEqual(F.DEFAULT, 'names');
assert.ok(/faces: 'names',/.test(fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8')), "navbar.js's setting defaults to names too");
assert.ok(F.svg(person, { size: 40 }).startsWith('<svg'), 'names: their drawing');
assert.strictEqual(F.svg(person, { size: 40, faces: 'letters' }), '', 'letters: nothing is drawn');
assert.strictEqual(F.mode(), 'names');
console.log('  ✓ faces is names by default, in navbar.js and faces.js');

// Node: the same drawing name-art makes, still in a list and living when large.
const strip = (s) => s.replace(/\bn[0-9a-z]+(?=[-"#)\s.{])/g, 'ID');
for (const size of [24, 40, 48]) {
    const s = F.svg(person, { size, faces: 'names' });
    assert.ok(s.startsWith('<svg') && !s.includes('<style>') && s.includes(`width="${size}"`), `${size} px: still`);
    assert.strictEqual(strip(s), strip(A.art('VelvetComet', { size, still: true })), `${size} px: name-art's own drawing`);
}
assert.ok(F.svg(person, { size: 96, faces: 'names' }).includes('@keyframes'), 'large: the living one');
assert.strictEqual(F.svg({ ...person, is_bot: true }, { size: 40, faces: 'names' }), '', 'a bot keeps its mark on a server too');
assert.ok(!F.svg({ username: 'alex' }, { size: 40, faces: 'names' }).includes('alex'), 'the name is never written into the drawing');
console.log('  ✓ from Node, svg() is the drawing name-art makes');

// Figures dealt to letters: none that reads as a remark about a person; a name that chose its figure keeps it.
const NEVER = ['bear', 'whale', 'horse', 'sheep', 'rooster', 'frog', 'bat', 'snail', 'turtle', 'lizard', 'crab', 'mouse', 'fish', 'fox', 'wolf', 'lemon', 'carrot',
    'toast', 'robot', 'flag', 'rainbow', 'snowflake', 'balloon', 'trophy', 'joystick', 'mushroom', 'flame'];
assert.ok(A.DEALT.length >= 100 && A.DEALT.every((f) => A.FIGURES.includes(f)), 'DEALT is a list of name-art figures');
assert.deepStrictEqual(NEVER.filter((f) => A.DEALT.includes(f) || !A.FIGURES.includes(f)), [], 'none of them is dealt');
const seen = new Set();
for (let i = 0; i < 3000; i++) {
    const look = A.look(`user${i.toString(36)}_${(i * 7919).toString(36)}`);
    assert.ok(!look.ours && A.DEALT.includes(look.figure), `${i}: dealt from DEALT`);
    seen.add(look.figure);
}
assert.strictEqual(seen.size, A.DEALT.length, 'letters reach every figure of the list');
const chose = N.read('QuietSheep');
assert.ok(chose && A.look('QuietSheep').figure === 'sheep' && A.look('QuietSheep').ours, 'a name that chose a figure keeps it');
console.log('  ✓ letters are dealt only figures that are no remark about a person');

// In a page.
function page(faces) {
    const { window, document } = parseHTML(`<html${faces ? ` data-ov-faces="${faces}"` : ''}><head></head><body></body></html>`);
    const watched = [];
    window.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe(el) { watched.push([this, el]); } unobserve() {} disconnect() { watched.length = 0; } };
    new Function('window', 'document', 'module', SRC)(window, document, undefined);
    const see = (el) => { for (const [io, e] of watched.slice()) if (e === el) io.cb([{ target: el, isIntersecting: true }]); };
    const scripts = () => [...document.querySelectorAll('script')].map((s) => s.getAttribute('src'));
    const arrive = () => { window.OVNames = N; window.OVNameArt = A; for (const s of document.querySelectorAll('script')) s.onload(); };
    const box = (letter = 'V') => { const b = document.createElement('span'); b.className = 'av'; b.textContent = letter; document.body.appendChild(b); return b; };
    return { window, document, see, scripts, arrive, box, watched };
}
(async () => {
    let p = page('letters');
    let b = p.box();
    assert.strictEqual(p.window.OVFaces.paint(b, person, { size: 40 }), false, 'letters: paint leaves the box');
    assert.deepStrictEqual([b.textContent, b.hasAttribute('data-ov-face'), p.scripts()], ['V', false, []], 'and fetches nothing');

    p = page('names');
    b = p.box();
    const off = p.box('A');
    const kept = p.box('H');
    assert.strictEqual(p.window.OVFaces.paint(b, person, { size: 40 }), true);
    p.window.OVFaces.paint(off, { username: 'alex' }, { size: 40 });
    assert.strictEqual(p.window.OVFaces.paint(kept, { username: 'HelperBot', is_bot: true }, { size: 40 }), false, 'a bot keeps its mark');
    assert.deepStrictEqual([b.textContent, b.getAttribute('data-ov-face'), p.scripts()], ['V', 'VelvetComet', []], 'the letter stays, nothing is fetched before a face is seen');
    p.see(b);
    p.see(off);
    const src = p.scripts();
    assert.strictEqual(src.length, 2, 'names.js and name-art.js, once');
    assert.ok(/^\/shared\/names\.js\?v=[0-9a-f]{12}$/.test(src[0]) && /^\/shared\/name-art\.js\?v=[0-9a-f]{12}$/.test(src[1]), `from beside faces.js, by hash: ${src}`);
    assert.strictEqual(b.textContent, 'V', 'the letter stays until the drawing is here');
    p.arrive();
    await flush();
    for (const [el, name] of [[b, 'VelvetComet'], [off, 'alex']]) {
        const svg = el.querySelector('svg');
        assert.ok(svg && el.hasAttribute('data-ov-face-drawn') && !el.textContent.trim(), `${name}: drawn in place of the letter`);
        assert.ok(/width:\s*100%/.test(svg.getAttribute('style') || ''), `${name}: the drawing fills the box it was given, no jump`);
    }
    assert.strictEqual(kept.textContent, 'H', 'the bot box is untouched');
    // After that, a face is drawn at once, an <img> gets the drawing as its picture, and a server-drawn box is left.
    const now = p.box('S');
    p.window.OVFaces.paint(now, { username: 'SleepyLantern' }, { size: 32 });
    assert.ok(now.querySelector('svg') && p.scripts().length === 2, 'drawn at once, nothing fetched again');
    const img = p.document.createElement('img');
    img.setAttribute('src', 'https://openvibe.media/o/med_gone');
    p.window.OVFaces.paint(img, { username: 'SleepyLantern', avatar_url: 'https://openvibe.media/o/med_gone' }, { size: 40, broken: true });
    assert.ok(/^data:image\/svg\+xml,%3Csvg/.test(img.src), 'a broken <img> shows the drawing');
    const server = p.box('');
    server.innerHTML = F.svg(person, { size: 40, faces: 'names' });
    server.setAttribute('data-ov-face', 'VelvetComet');
    server.setAttribute('data-ov-face-drawn', '');
    const before = server.innerHTML;
    assert.strictEqual(p.window.OVFaces.paint(server, person, { size: 40 }), true);
    assert.strictEqual(server.innerHTML, before, 'a server-drawn face is not drawn a second time');
    console.log('  ✓ in a page: the letter until the drawing is seen and here, fetched once, then drawn in place');

    // The callers: the dock, the share sheet and the person card ask OV.face, and a broken picture asks it too.
    for (const [file, calls] of [['dock.js', 2], ['ov-share.js', 2], ['ov-user.js', 2]]) {
        const s = fs.readFileSync(path.join(ROOT, file), 'utf8');
        assert.ok(/root\.OV\.face\(/.test(s), `${file} asks OV.face`);
        assert.strictEqual((s.match(/\b(face|drawn)\((true|false)\)|face\(s, p, (true|false)\)/g) || []).length, calls, `${file}: without a picture and when it breaks`);
    }
    assert.ok(require('../files').BROWSER.includes('faces.js'), 'faces.js is served');
    console.log('  ✓ the dock, the share sheet and the person card draw with it');
})().catch((e) => { console.error(e); process.exit(1); });
