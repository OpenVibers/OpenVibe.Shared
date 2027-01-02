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
    'navbar': 'kept unseen by injectStyles, or the server\'s own bar stays until its look is here (navbar-never-undressed-chrome.test.js)', 'nav-slots': 'inside the bar', 'bottom': 'a class on the bar', 'purse': 'inside the bar',
    'ov-code': 'ov-code.js frames a plain block only once its look is here',
    'ov-write': 'ov-forms.js loads ov-write.js only once its look is here',
    'ov-mark': 'the mark is drawn by its own attributes', 'ov-glyphs': 'a glyph has its size from where it stands', 'ov-icons': 'as the glyphs', 'items': 'what people wear, over a name that is read either way',
    'ov-fx': 'effects over what is there', 'motion': 'effects over what is there', 'loading': 'the wait itself', 'route-transition': 'the wait itself', 'soft': 'no boxes of its own', 'surfaces': 'no boxes of its own',
    'theme-loader': 'settings on the page, no boxes', 'ov-termcard': 'waits for its own look (watchStyle)', 'ov-captions': 'words over a video: late beats missing', 'ov-float': 'classes on the page\'s own player',
    'ov-gate': 'covers what must not be seen', 'ov-labels': 'covers what must not be seen', 'ov-scroll': 'classes on the page\'s own lists', 'ov-tv': 'a mode of the whole page', 'kit': 'the page\'s own first styles', 'devblog': 'a page\'s own first styles', 'showcase': 'a page\'s own first styles', 'ov-parts': 'a page\'s own first styles', 'web-runtime': 'the wait itself', 'ov-float-ui': 'the player\'s own buttons', 'ov-card-preview': 'starts nothing until its look is here (look.sheet)', 'name-cards': 'deals nothing and stays hidden until its look is here (look.sheet)',
    'ov-fields': 'ov-forms.js starts its script only once its look is here',
    'ov-date': 'its glyph lies in a field that is drawn already, and its panel opens by a press, after its look',
    'ov-kinds': 'ov-forms.js starts its script only once its look is here',
    'ov-small-actions': 'colours only, on buttons of ov-save, ov-share, ov-views, ov-home, ov-user and user-card, which wait for their own look',
};

const linked = new Set();
for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.js'))) {
    const src = read(f);
    for (const m of src.matchAll(/cssLink\([^)]*?['"]([\w.-]+)\.css['"]/g)) linked.add(m[1]);
    if (f === 'navbar.js') for (const m of src.matchAll(/siblingV\('([\w.-]+)\.css'\)/g)) linked.add(m[1]);
    // The ones that make their own link: a stylesheet named on a line that sets an address, or beside one.
    if (!['files.js', 'frame.js', 'shell.js', 'page.js', 'serve.js'].includes(f)) for (const m of src.matchAll(/(?:href\s*[=:][^;\n]*?|sibling\(|beside\()['"`/}]*([a-z][a-z-]+)\.css/g)) if (fs.existsSync(path.join(ROOT, `${m[1]}.css`))) linked.add(m[1]);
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
// While one piece waits, another that is already dressed stays: no name on the list takes in a class of another piece's look.
const TOGETHER = [/^dock/, /^(ov-tip|tooltip)$/];   // the dock's parts live inside the dock; the two tips draw the same bubble
for (const [name, classes] of Object.entries(list)) for (const other of Object.keys(list)) {
    if (other === name || TOGETHER.some((r) => r.test(name) && r.test(other))) continue;
    const theirs = [...new Set([...read(`${other}.css`).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[},{>\s])\.([a-zA-Z][\w-]*)(?=[^{}]*\{)/g)].map((m) => m[1]))].filter((k) => list[other].some((c) => (c.endsWith('*') ? k.startsWith(c.slice(0, -1)) : k === c)));
    for (const c of classes) { const hit = theirs.find((k) => (c.endsWith('*') ? k.startsWith(c.slice(0, -1)) : k === c)); assert.ok(!hit, `${name}'s ${c} also takes in .${hit} of ${other}`); }
}
console.log(`late looks: ${Object.keys(list).length} pieces wait for their look, ${Object.keys(SEEN).length} do not and say why`);
