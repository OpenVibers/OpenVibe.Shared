'use strict';
// The footer and the "What shipped" strip are blocks of the shared fold as the server prints them (docs/fold.md, 12-29):
//   - shell.page puts ov-fold-first.js in the head, after the site's own head, by its hashed address; fold: false leaves it out;
//   - the full footer is a block of its own (data-ov-fold-root and data-ov-fold), with its every link still in the HTML;
//     the compact one, and fold: false, print none;
//   - footer.css guesses its place per width; frame.shipped marks a strip that has rows, never an empty one, and
//     shipped.css guesses its place per width;
//   - ov-fold-first.js counts an element that is its own root as a block, and one inside another block as part of that one.
//   node test/footer-fold.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseHTML } = require('linkedom');
const shell = require('../shell');
const frame = require('../frame');
const serve = require('../serve');

const root = path.join(__dirname, '..');
const html = shell.page({ name: 'wiki', title: 'A page', head: '<link rel="stylesheet" href="/site.css">', body: '<main><h1>Hi</h1></main>',
    footer: { service: 'wiki', variant: 'full', pulse: false } });
const head = html.slice(0, html.indexOf('</head>'));
const first = serve.url('ov-fold-first.js');
assert.ok(head.includes(`<script src="${first}"></script>`), 'the head carries ov-fold-first.js by its hashed address, not deferred');
assert.ok(head.indexOf('/site.css') < head.indexOf(first), "after the site's own stylesheets");
assert.ok(!shell.page({ name: 'wiki', body: '<main></main>', fold: false }).includes('ov-fold-first.js'), 'fold: false: no fold in the head');
assert.ok(!shell.scripts({ name: 'wiki', fold: false }).split('\n').some((l) => l === ''), 'no empty line left where it was');

const { document } = parseHTML(html);
const f = document.getElementById('ov-footer');
assert.equal(f.getAttribute('data-ov-fold-root'), '', 'the footer is a fold root on every path');
assert.equal(f.getAttribute('data-ov-fold'), 'ov-footer', 'and a block of its own');
assert.ok(f.querySelectorAll('a[href]').length > 50, 'every link of the footer is in the HTML');
const footer = frame.footer;
assert.ok(!/data-ov-fold/.test(footer({ service: 'wiki', variant: 'compact' })), 'the compact footer is never folded');
assert.ok(!/data-ov-fold/.test(footer({ service: 'wiki', variant: 'auto', path: '/a/page' })), "'auto' away from the front page: compact, never folded");
assert.ok(/data-ov-fold="ov-footer"/.test(footer({ service: 'wiki', variant: 'auto', path: '/' })), "'auto' on the front page: full, a block");
assert.ok(!/data-ov-fold/.test(footer({ service: 'wiki', variant: 'full', fold: false })), 'fold: false prints none');

const css = fs.readFileSync(path.join(root, 'footer.css'), 'utf8');
// Measured 12-30 where the footer's columns change (560, 1100, 1200 px), with touch and without: within a sixth of each.
for (const [rule, px] of [[/\.ovf\[data-ov-fold\]\{--ov-fold-guess:(\d+)px\}/, 1060], [/min-width:561px\)\{\.ovf\[data-ov-fold\]\{--ov-fold-guess:(\d+)px/, 1330],
    [/min-width:561px\) and \(pointer:fine\)\{\.ovf\[data-ov-fold\]\{--ov-fold-guess:(\d+)px/, 1070], [/min-width:1100px\)\{\.ovf\[data-ov-fold\]\{--ov-fold-guess:(\d+)px/, 620],
    [/min-width:1200px\)\{\.ovf\[data-ov-fold\]\{--ov-fold-guess:(\d+)px/, 485],
    [/min-width:1200px\) and \(pointer:coarse\)\{\.ovf\[data-ov-fold\]\{--ov-fold-guess:(\d+)px/, 520]]) {
    assert.equal(Number((rule.exec(css) || [])[1]), px, `footer.css guesses ${px} px at its width`);
}

const entry = { service: 'wiki', repo: 'OpenVibers/OpenVibe.Wiki', sha: 'a'.repeat(40), short: 'aaaaaaa', subject: 'A change', plain: 'A change', kind: 'new',
    areas: [], author: null, deployed_at: '2026-12-28T06:34:32.000Z', url: `https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/${'a'.repeat(40)}` };
const strip = frame.shipped({ service: 'wiki', items: { entries: [entry] }, now: Date.parse('2026-12-28T07:00:00Z') });
assert.match(strip, /^<section class="ov-shipped-home" aria-label="What shipped" data-ov-fold="ov-shipped">/, 'a strip with rows is a block');
assert.ok(!/data-ov-fold/.test(frame.shipped({ service: 'wiki', items: null })), 'an empty strip is not');
assert.ok(!/data-ov-fold/.test(frame.shipped({ service: 'wiki', items: { entries: [entry] }, fold: false })), 'fold: false prints none');
assert.match(fs.readFileSync(path.join(root, 'shipped.css'), 'utf8'), /\.ov-shipped-home\[data-ov-fold\]\{--ov-fold-guess:590px\}[\s\S]*min-width:561px[\s\S]*325px[\s\S]*min-width:561px\) and \(pointer:fine\),\(min-width:1200px\)[\s\S]*210px/, 'shipped.css guesses per width');

// ov-fold-first.js's block selector, run on a document (linkedom matches :is and :not with a list).
const src = fs.readFileSync(path.join(root, 'ov-fold-first.js'), 'utf8');
const B = new Function('path', 'var R, B;' + /\n\s*R = [^\n]+\n/.exec(src)[0] + /\n\s*B = [^\n]+\n/.exec(src)[0] + 'return B;')('/');
const page = parseHTML(`<!doctype html><body><main data-ov-fold-root="/"><section data-ov-fold="a"></section>
<section data-ov-fold="b"><section class="ov-shipped-home" data-ov-fold="ov-shipped"></section></section></main>
<section data-ov-fold="outside"></section><footer data-ov-fold-root data-ov-fold="ov-footer"></footer></body>`).document;
assert.deepEqual([...page.querySelectorAll(B)].map((b) => b.getAttribute('data-ov-fold')), ['a', 'b', 'ov-footer'],
    "the root's blocks and the footer; not the strip inside a block, not a block outside any root");
console.log('footer-fold: ok');
