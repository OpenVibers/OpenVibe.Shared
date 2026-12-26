'use strict';
// Nothing is seen before its look: navbar.js LATE_LOOKS names the outer boxes of every piece that links its own stylesheet
// when its script starts. A new piece belongs on the list (or below, with why not); every class on it is in its stylesheet.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const nav = read('navbar.js');
const list = Object.fromEntries([.../const LATE_LOOKS = ([\s\S]*?);\n/.exec(nav)[1].matchAll(/'([^']*)'/g)].map((m) => m[1]).join('').split(';').filter(Boolean)
    .map((e) => { const [n, c] = e.split(':'); return [n, c.split(' ')]; }));

// Not on the list, and why.
const SEEN = {
    'navbar': 'the bar keeps the server\'s own bar until its look is here (serverNavWhileLoading)', 'nav-slots': 'inside the bar', 'bottom': 'a class on the bar', 'purse': 'inside the bar',
    'ov-mark': 'the mark is drawn by its own attributes', 'ov-glyphs': 'a glyph has its size from where it stands', 'ov-icons': 'as the glyphs', 'items': 'what people wear, over a name that is read either way',
    'ov-fx': 'effects over what is there', 'motion': 'effects over what is there', 'loading': 'the wait itself', 'route-transition': 'the wait itself', 'soft': 'no boxes of its own', 'surfaces': 'no boxes of its own',
    'theme-loader': 'settings on the page, no boxes', 'ov-termcard': 'waits for its own look (watchStyle)', 'ov-captions': 'words over a video: late beats missing', 'ov-float': 'classes on the page\'s own player',
    'ov-gate': 'covers what must not be seen', 'ov-labels': 'covers what must not be seen', 'ov-scroll': 'classes on the page\'s own lists',
};

const linked = new Set();
for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.js'))) {
    const src = read(f);
    for (const m of src.matchAll(/cssLink\([^)]*?['"]([\w.-]+)\.css['"]/g)) linked.add(m[1]);
    if (f === 'navbar.js') for (const m of src.matchAll(/siblingV\('([\w.-]+)\.css'\)/g)) linked.add(m[1]);
}
assert.ok(linked.size > 70, `the scan finds the pieces (${linked.size})`);
const missing = [...linked].filter((n) => !list[n] && !(n in SEEN));
assert.deepStrictEqual(missing, [], 'each piece that links its own stylesheet is in navbar.js LATE_LOOKS (its outer classes), or in this test with why not');

for (const [name, classes] of Object.entries(list)) {
    assert.ok(fs.existsSync(path.join(ROOT, `${name}.css`)), `${name}.css exists`);
    const css = read(`${name}.css`);
    for (const c of classes) {
        const k = c.replace(/\*$/, '').replace(/-$/, '');
        assert.ok(new RegExp(`\\.${k}${c.endsWith('*') ? '' : '(?![\\w-])'}`).test(css), `${name}.css dresses .${c}`);
    }
}
console.log(`late looks: ${Object.keys(list).length} pieces wait for their look, ${Object.keys(SEEN).length} do not and say why`);
