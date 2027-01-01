'use strict';
// name-art.js (item 124, 12-31): the name alone draws its picture. Every one of the 82 figures is drawn and every pair of
// words draws; the same name is the same drawing in Node and in a page; the picture stays under 6 KB at 160 px and 1.2 KB
// at 24 px; it moves with transforms and opacity only, stands still under Off and moves a third under Calm; nothing in it
// comes from outside, and a hostile name is only letters to it. mount() lets at most twelve move, the ones on the screen.
//   node test/name-art.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const N = require('../names');
const A = require('../name-art');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'name-art.js'), 'utf8');
const NAMES_SRC = fs.readFileSync(path.join(ROOT, 'names.js'), 'utf8');
const bytes = (s) => Buffer.byteLength(s);

// Every figure is drawn, and no other.
assert.deepStrictEqual([...A.FIGURES].sort(), [...N.FIGURES].sort(), 'name-art draws exactly the figures names.js knows');
console.log(`  ✓ all ${A.FIGURES.length} figures are drawn`);

// Every pair draws, in size; the same first word on two figures, or two first words on one figure, never draw the same.
let pairs = 0, most = 0, mostSmall = 0;
for (const a of N.FIRST) {
    for (const b of N.SECOND) {
        const name = a.word + b.word, look = A.look(name);
        assert.ok(look.ours && look.figure === b.figure && look.material === a.material && look.colour === a.colour && look.motion === a.motion, `${name}: drawn from its words`);
        pairs++;
    }
}
for (const a of N.FIRST) {
    for (const f of A.FIGURES) {
        const b = N.SECOND.find((w) => w.figure === f), name = a.word + b.word;
        const big = A.art(name, { size: 160 }), tiny = A.art(name, { size: 24 });
        most = Math.max(most, bytes(big)); mostSmall = Math.max(mostSmall, bytes(tiny));
        if (bytes(big) > 6144) assert.fail(`${name}: ${bytes(big)} bytes at 160 px, at most 6 KB`);
        if (bytes(tiny) > 1228) assert.fail(`${name}: ${bytes(tiny)} bytes at 24 px, at most 1.2 KB`);
        if (!/^<svg [^>]*viewBox="0 0 100 100" width="160" height="160"[\s\S]*<\/svg>$/.test(big)) assert.fail(`${name}: one svg at 160 px`);
        if (!/ width="24" height="24"/.test(tiny) || /<style|animation|pattern|Gradient/.test(tiny)) assert.fail(`${name}: 24 px is figure and ground, no texture, no motion`);
    }
}
console.log(`  ✓ all ${pairs} pairs draw from their words; every first word on every figure fits (${most} B at 160 px, ${mostSmall} B at 24 px)`);

// Two people with the same second word are told apart at 24 px by colour and material: every different colour and
// material gives a different small picture.
for (const f of A.FIGURES) {
    const b = N.SECOND.find((w) => w.figure === f), seen = new Map();
    for (const a of N.FIRST) {
        const key = a.colour + '/' + a.material, svg = A.art(a.word + b.word, { size: 24, id: 'x' });
        if (seen.has(svg) && seen.get(svg) !== key) assert.fail(`${a.word}${b.word} (${key}) and ${seen.get(svg)} look the same at 24 px`);
        seen.set(svg, key);
    }
    assert.strictEqual(seen.size, new Set(N.FIRST.map((a) => a.colour + '/' + a.material)).size, `${f}: one small picture for each colour and material`);
}
// At 160 px even two first words of the same colour, material and motion draw differently (Happy, Cheery, Joyful).
const same = N.FIRST.filter((a) => a.colour === 'gold' && a.material === 'paper' && a.motion === 'bounce').map((a) => A.art(a.word + 'Comet', { id: 'x' }));
assert.ok(same.length >= 3 && new Set(same).size === same.length, 'first words that share a look still draw their own picture');
console.log('  ✓ the same figure in another colour or material is another picture at 24 px');

// The same name is the same drawing in a page (window.OVNames, no require) as in Node.
const win = {};
vm.runInNewContext(NAMES_SRC, { window: win });
vm.runInNewContext(SRC, { window: win });
for (const name of ['VelvetComet', 'SleepyLantern', 'glassyfox', 'alex', '3rdshift', 'NeonKettle']) {
    for (const opts of [{ id: 'p', size: 160 }, { id: 'p', size: 48, still: true }, { id: 'p', size: 24 }]) {
        assert.strictEqual(win.OVNameArt.art(name, opts), A.art(name, opts), `${name} ${opts.size}: the same drawing in a page`);
    }
}
const bare = {};
vm.runInNewContext(SRC, { window: bare });
assert.throws(() => bare.OVNameArt.art('VelvetComet'), /names\.js/, 'a page without names.js is told to load it');
console.log('  ✓ the same name draws the same in Node and in a page');

// Ids: unique per instance, everything inside starts with the id, and an id handed in is letters only.
const one = A.art('VelvetComet'), two = A.art('VelvetComet');
const idOf = (s) => s.match(/<svg [^>]*id="([^"]+)"/)[1];
assert.notStrictEqual(idOf(one), idOf(two), 'two pictures of one name have their own ids');
for (const s of [one, A.art('NeonLantern', { id: 'me' })]) {
    const id = idOf(s);
    for (const m of s.matchAll(/ id="([^"]+)"/g)) assert.ok(m[1] === id || m[1].startsWith(id + '-'), `${m[1]} starts with ${id}`);
    for (const m of s.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)) assert.ok((m[1] || m[2]).startsWith(id + '-'), `${m[0]} points inside`);
    const css = (s.match(/<style>([\s\S]*)<\/style>/) || ['', ''])[1];
    for (const m of css.matchAll(/(?:\.|@keyframes |animation:)([A-Za-z][\w-]*)/g)) if (m[1] !== 'none') assert.ok(m[1].startsWith(id), `${m[1]} is this picture's own`);
}
assert.strictEqual(idOf(A.art('VelvetComet', { id: '"><script>x' })), 'scriptx');
assert.strictEqual(idOf(A.art('VelvetComet', { id: '9lives' })), 'na9lives', 'an id starts with a letter');
console.log('  ✓ ids are unique per picture and everything inside points to its own');

// Motion: the first word's, 3 to 7 s, transforms and opacity only; still means no motion at all; Off stands still and
// Calm moves a third; the chat size never moves.
const motionOf = new Map();
for (const a of N.FIRST) if (!motionOf.has(a.motion)) motionOf.set(a.motion, a.word);
assert.strictEqual(motionOf.size, N.MOTIONS.length, 'every motion is somebody\'s');
for (const [motion, word] of motionOf) {
    for (const f of A.FIGURES) {
        const b = N.SECOND.find((w) => w.figure === f), s = A.art(word + b.word, { id: 'm' });
        const style = s.match(/<style>([\s\S]*)<\/style>/);
        assert.ok(style, `${word}${b.word} moves`);
        const css = style[1];
        for (const d of css.matchAll(/animation:m-\w ([\d.]+)s/g)) assert.ok(+d[1] >= 0.3 && +d[1] <= 14, `${word}${b.word}: ${d[1]} s`);
        const main = +css.match(/animation:m-m ([\d.]+)s/)[1];
        assert.ok(main >= 3 && main <= 7, `${word}${b.word} (${motion}): a loop of 3 to 7 s, not ${main}`);
        for (const kf of css.matchAll(/@keyframes [\w-]+\{((?:[^{}]*\{[^{}]*\})*)\}/g)) {
            for (const decl of kf[1].matchAll(/\{([^{}]*)\}/g)) {
                for (const prop of decl[1].split(';').filter(Boolean).map((x) => x.split(':')[0].trim())) {
                    assert.ok(prop === 'transform' || prop === 'opacity', `${word}${b.word}: keyframes move ${prop}`);
                }
            }
            // A real loop: the last frame is the first, or the jump is unseen (faded out, or a whole turn).
            const frames = {};
            for (const fr of kf[1].matchAll(/([\d%,]+)\{([^{}]*)\}/g)) for (const at of fr[1].split(',')) frames[at] = fr[2];
            const start = frames['0%'], end = frames['100%'];
            assert.ok(start !== undefined && end !== undefined, `${word}${b.word}: ${kf[1].slice(0, 40)} has a first and a last frame`);
            assert.ok(start === end || (/opacity:0/.test(start) && /opacity:0/.test(end)) || (start === 'transform:none' && end === 'transform:rotate(360deg)'), `${word}${b.word}: ${kf[1].slice(0, 50)} loops without a jump`);
        }
        assert.ok(css.includes('html[data-ov-motion=off] #m *{animation:none}'), 'Off stands still');
        assert.ok(css.includes('html[data-ov-motion=reduced] #m{--k:.33}') && css.includes('@media(prefers-reduced-motion:reduce){#m{--k:.33}}'), 'Calm moves a third');
        assert.ok(!/filter/.test(css), 'no filter moves');
    }
    const still = A.art(word + 'Comet', { still: true });
    assert.ok(!/<style|animation/.test(still), `${word}Comet still: no motion`);
}
console.log(`  ✓ ${N.MOTIONS.length} motions: 3 to 7 s loops of transform and opacity; Off stands still, Calm moves a third, still is still`);

// Nothing from outside, no script, and a hostile name is only letters: it never reaches the output.
const hostile = ['<img src=x onerror=alert(1)>', '"quoted" \'too\'', '</svg><script>alert(1)</script>', 'a'.repeat(200), 'Velvet<b>Comet</b>', 'javascript:alert(1)', '', null, undefined, 42, { toString: () => 'x' }];
const clean = (s, label) => {
    assert.ok(!/<script|<foreignObject|<image|<a[\s>]|javascript:|\son\w+=/i.test(s), `${label}: no script`);
    assert.strictEqual((s.match(/https?:\/\//g) || []).length, 1, `${label}: no address but the svg namespace`);
    assert.ok(s.startsWith('<svg xmlns="http://www.w3.org/2000/svg" '), `${label}: the namespace is the only address`);
    for (const m of s.matchAll(/url\(([^)]*)\)/g)) assert.ok(m[1].startsWith('#'), `${label}: url(${m[1]}) is inside`);
    for (const m of s.matchAll(/href="([^"]*)"/g)) assert.ok(m[1].startsWith('#'), `${label}: href ${m[1]} is inside`);
    assert.ok(!/@import/.test(s), `${label}: nothing imported`);
};
for (const name of hostile) {
    for (const size of [160, 24]) {
        const s = A.art(name, { size });
        clean(s, JSON.stringify(String(name)).slice(0, 30));
        assert.strictEqual(A.art(name, { size, id: 'h' }), A.art(name, { size, id: 'h' }), 'a hostile name draws the same every time');
    }
    const s = A.art(name, { id: 'h' });
    const text = String(name == null ? '' : name);
    if (text.length > 3) assert.ok(!s.includes(text), 'the name is never written into the picture');
    assert.ok(A.FIGURES.includes(A.look(name).figure));
}
for (const a of N.FIRST.slice(0, 40)) clean(A.art(a.word + 'Comet'), a.word);
console.log('  ✓ nothing from outside and no script; a hostile name is only letters to it');

// Names that are not ours get a figure, colour, material and motion from their letters, always the same, in any case.
const alex = A.look('alex');
assert.deepStrictEqual(A.look('Alex'), alex, 'in any case');
assert.deepStrictEqual(A.look('alex'), alex, 'always the same');
assert.ok(!alex.ours && A.FIGURES.includes(alex.figure) && N.COLOURS.includes(alex.colour) && N.MATERIALS.includes(alex.material) && N.MOTIONS.includes(alex.motion));
const others = new Set(['alex', '3rdshift', 'j_99', 'maria', 'kim', 'dot', 'sam', 'noor', 'lee', 'ana', 'tom', 'eve'].map((n) => A.art(n, { id: 'o', size: 24 })));
assert.ok(others.size >= 11, 'other names spread over the figures, colours and materials');
console.log('  ✓ a name that is not ours draws from its letters, always the same');

// mount(): the living one. At most twelve move, the newest on the screen; the rest and the ones off the screen stand.
{
    const observed = new Set();
    let callback = null;
    class IO { constructor(cb) { callback = cb; } observe(el) { observed.add(el); } unobserve(el) { observed.delete(el); } }
    const makeSvg = () => { const props = {}; return { isConnected: true, style: { setProperty: (k, v) => { props[k] = v; }, props } }; };
    const makeEl = () => { const el = { svg: null, appendChild() {}, querySelector() { return this.svg; } }; Object.defineProperty(el, 'innerHTML', { set(v) { this.svg = v ? makeSvg() : null; this.html = v; } }); return el; };
    const page = { IntersectionObserver: IO, OVNames: win.OVNames };
    vm.runInNewContext(SRC, { window: page });
    const els = Array.from({ length: 15 }, makeEl);
    const handles = els.map((el, i) => page.OVNameArt.mount(el, N.FIRST[i].word + 'Fox'));
    assert.ok(handles.every((h) => h.svg.style.props['--ovna-play'] === 'paused'), 'nothing moves before it is seen');
    assert.ok(els[0].html.includes('<style>'), 'the living one carries its motion');
    callback(handles.map((h) => ({ target: h.svg, isIntersecting: true })));
    const playing = handles.filter((h) => h.svg.style.props['--ovna-play'] === 'running');
    assert.strictEqual(playing.length, 12, 'at most twelve move at once');
    assert.ok(handles.slice(3).every((h) => h.svg.style.props['--ovna-play'] === 'running'), 'the newest twelve');
    callback(handles.slice(10).map((h) => ({ target: h.svg, isIntersecting: false })));
    assert.ok(handles.slice(10).every((h) => h.svg.style.props['--ovna-play'] === 'paused'), 'off the screen they stand');
    assert.ok(handles.slice(0, 10).every((h) => h.svg.style.props['--ovna-play'] === 'running'), 'the ones left on the screen move');
    handles[5].destroy();
    assert.strictEqual(els[5].html, '', 'destroy empties it');
    assert.ok(!observed.has(handles[5].svg), 'and stops watching');
    const chat = page.OVNameArt.mount(makeEl(), 'VelvetComet', { size: 24 });
    assert.ok(!observed.has(chat.svg), 'the chat size is never watched: it never moves');
    const still = page.OVNameArt.mount(makeEl(), 'VelvetComet', { still: true });
    assert.ok(!observed.has(still.svg), 'a still one is never watched');
    handles[0].set('SleepyLantern');
    assert.ok(els[0].html.includes('<svg') && observed.has(handles[0].svg), 'set draws another name and watches it');
    assert.strictEqual(page.OVNameArt.mount(null, 'x'), null);
}
console.log('  ✓ mount moves the newest twelve on the screen, stands the rest, and forgets what it destroys');

// Served, exported, and loaded by no page yet.
const files = require('../files');
const pkg = require('../package.json');
assert.ok(files.BROWSER.includes('name-art.js'), 'served at /shared/name-art.js');
assert.strictEqual(pkg.exports['./name-art'], './name-art.js');
for (const f of files.BROWSER.filter((x) => x !== 'name-art.js')) {
    assert.ok(!/['"/]name-art\.js/.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), `${f} does not load name-art.js: it is loaded when first needed`);
}
console.log('name-art: all checks passed');
