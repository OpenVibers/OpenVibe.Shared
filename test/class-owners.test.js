'use strict';
// A class name belongs to one piece (2027-01-02). The code frame took `ovc`, which the chat box, the captions and a canvas had, and the
// password field `ovf-end`, which the footer had: each looked right alone, and on a page with both one bent the other. Every ov… and
// tk-… class that two stylesheets style is in test/fixtures/class-owners.json with those stylesheets; a new one fails here. Give it a
// name of its own (grep for it first). Where two files are one piece on purpose, run this with --write and say so in the request.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..'), LIST = path.join(__dirname, 'fixtures', 'class-owners.json');
const owners = new Map();
for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.css')).sort()) {
    const css = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of css.split('}')) {
        const sel = rule.slice(0, rule.lastIndexOf('{')).split('{').pop();      // the selector, also inside an @media
        for (const m of sel.matchAll(/\.((?:ov|tk-)[\w-]*)/g)) (owners.get(m[1]) || owners.set(m[1], new Set()).get(m[1])).add(f);
    }
}
const shared = Object.fromEntries([...owners].filter(([, files]) => files.size > 1).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, files]) => [name, [...files]]));
if (process.argv.includes('--write')) { fs.writeFileSync(LIST, `${JSON.stringify(shared, null, 1).replace(/\n {2}/g, ' ').replace(/\n \]/g, ' ]')}\n`); console.log(`class owners: ${Object.keys(shared).length} shared names written`); process.exit(0); }
const known = JSON.parse(fs.readFileSync(LIST, 'utf8'));
const fresh = Object.entries(shared).map(([name, files]) => [name, files.filter((f) => !(known[name] || []).includes(f)), files]).filter(([, added]) => added.length)
    .map(([name, added, files]) => `.${name}: ${added.join(', ')} styles it, and ${files.filter((f) => !added.includes(f)).join(', ') || 'the other of them'} has it already`);
assert.deepStrictEqual(fresh, [], `a class name used by two pieces:\n${fresh.join('\n')}`);
for (const f of ['ov-code.css', 'ov-code-edit.css', 'ov-write.css', 'ov-fields.css']) for (const [name, files] of Object.entries(shared)) assert.ok(!files.includes(f) || /^ovcd/.test(name), `${f} shares only the code's own names: ${name}`);
console.log(`class owners: ${owners.size} names, ${Object.keys(shared).length} known to be shared, none new`);
