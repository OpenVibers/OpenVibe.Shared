'use strict';
// OVFiles.draw (ask 166, layer 3): a file-view@1 model of every kind drawn to HTML in Node, the same function a page runs.
// Everything in a model stays data (text escaped, only https or same-site links and pictures), a cited row, line, path or
// time is lit in the markup itself, where/sort/columns/rows shape a table without script, cells that a spreadsheet would
// run are copied with a quote, Markdown goes only through the renderer a host gives, and the files are served and listed.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const { renderMarkdown } = require('openvibe-sdk/markdown');
const OVFiles = require('../ov-files');
const X = require('./fixtures/file-views');

const ROOT = path.join(__dirname, '..');
const dom = (html) => parseHTML(`<!doctype html><html><body>${html}</body></html>`).document;

// Every kind draws a card with its name, its kind's glyph and its facts; garbage never throws.
for (const [k, m] of Object.entries(X.ALL)) {
    const d = dom(OVFiles.draw(m, { href: `/f/${m.name}`, markdown: renderMarkdown }));
    const card = d.querySelector('figure.ovfv');
    assert.ok(card, `${k}: a card`);
    assert.strictEqual(card.getAttribute('data-kind'), m.kind, `${k}: its kind`);
    assert.ok(card.querySelector('.ovfv-name').textContent.length, `${k}: a name`);
    assert.ok(card.querySelector('.ovfv-glyph [data-ov-icon]'), `${k}: our own glyph`);
    assert.strictEqual(card.querySelectorAll('.ovfv-facts > div').length, Math.min(6, m.facts.length), `${k}: its facts`);
    assert.strictEqual(d.querySelectorAll('script, iframe, object, embed').length, 0, `${k}: nothing runs or frames itself`);
    assert.ok(card.querySelector('a[download]'), `${k}: a download`);
}
for (const bad of [null, undefined, 7, 'x', [], { kind: 'nope' }, { kind: 'table', table: { sheets: [{ columns: 'x', rows: [1, null, ['a']] }] } }, { kind: 'tree', tree: { json: '{oops' } }]) {
    assert.doesNotThrow(() => OVFiles.draw(bad), `draws ${JSON.stringify(bad)}`);
}
assert.strictEqual(dom(OVFiles.draw({ kind: 'nope', name: 'x' })).querySelector('.ovfv').getAttribute('data-kind'), 'binary', 'an unknown kind is a plain file card');

// Data stays data.
{
    const tree = OVFiles.draw(X.tree);
    assert.ok(!tree.includes('<img'), 'a value that looks like markup is text');
    assert.ok(tree.includes('&lt;img src=x onerror=alert(1)&gt;'));
    const code = dom(OVFiles.draw(X.code));
    assert.strictEqual(code.querySelectorAll('.ovfv-lines b').length, 0);
    assert.ok(code.querySelector('.ovfv-lines').textContent.includes('<b>not bold</b>'));
    const evil = { kind: 'image', name: '"><script>x</script>', media: { url: 'javascript:alert(1)' } };
    const e = OVFiles.draw(evil, { href: '//evil.example/f', view: 'http://evil.example/', actions: [{ label: 'Go', href: 'javascript:alert(1)' }, { label: 'Tools', href: 'https://openvibe.tools/format', icon: 'wrench' }, { label: 'Bad', href: '/\\evil.example' }] });
    assert.ok(!/javascript:|evil\.example|<script/.test(e), `no unsafe address or markup survives: ${e}`);
    assert.ok(e.includes('href="https://openvibe.tools/format"'), 'an https action stays');
    assert.ok(!dom(e).querySelector('img'), 'a picture that is not https or on this site is not loaded');
    const vid = OVFiles.draw({ kind: 'video', name: 'v', media: { url: 'https://openvibe.video/v.mp4', poster: 'data:image/png;base64,x' } });
    assert.ok(/<video data-ov-player[^>]+src="https:\/\/openvibe\.video\/v\.mp4"/.test(vid) && !vid.includes('data:'), 'a video through the shared player, no data: poster');
}

// Markdown: only through the renderer given, with ids for "On this page"; without one, the source as text.
{
    const plain = dom(OVFiles.draw(X.markdown));
    assert.ok(plain.querySelector('pre.ovfv-pre').textContent.includes('<script>alert(1)</script>'), 'no renderer: the source is shown as text');
    assert.strictEqual(plain.querySelectorAll('script').length, 0);
    const d = dom(OVFiles.draw(X.markdown, { markdown: renderMarkdown }));
    const toc = [...d.querySelectorAll('.ovfv-toc a')].map((a) => a.getAttribute('href'));
    assert.deepStrictEqual(toc, ['#med_readme03-what-happened', '#med_readme03-who-was-affected', '#med_readme03-what-we-changed'], 'on this page');
    for (const href of toc) assert.ok(d.getElementById(href.slice(1)), `${href} leads to its heading`);
    assert.strictEqual(d.querySelector('.ovfv-md strong').textContent, '2 January', 'the safe renderer drew it');
    assert.strictEqual(d.querySelectorAll('script').length, 0, 'raw HTML in the source stays text');
}

// A cited place is lit in the markup, so it shows without script.
{
    const t = dom(OVFiles.draw(X.table, { at: 'R7' }));
    const lit = [...t.querySelectorAll('tr[data-lit]')].map((tr) => tr.id);
    assert.deepStrictEqual(lit, ['med_affected01:R7'], 'row 7 is lit and has its address');
    assert.strictEqual(t.querySelector('tr[data-lit] .ovfv-rn a').getAttribute('href'), '#med_affected01:R7');
    assert.deepStrictEqual([...t.querySelectorAll('tbody tr:not([data-far])')].map((tr) => tr.dataset.row), ['6', '7', '8'], 'a card keeps the cited row and its neighbours in sight');
    const c = dom(OVFiles.draw(X.code, { at: 'L5-7' }));
    assert.deepStrictEqual([...c.querySelectorAll('.ovfv-lines > li[data-lit]')].map((li) => li.id), ['med_code04:L5', 'med_code04:L6', 'med_code04:L7']);
    const tr = dom(OVFiles.draw(X.tree, { at: '/people/1/role' }));
    const leaf = tr.querySelector('[data-lit]');
    assert.strictEqual(leaf.getAttribute('data-path'), '/people/1/role');
    for (let p = leaf.parentElement.closest('details'); p; p = p.parentElement.closest('details')) assert.ok(p.hasAttribute('open'), 'the way to the path is open');
    assert.ok(tr.querySelector('[data-path="/a~1b~0c"]'), 'a key with / and ~ is a JSON pointer');
    const s = dom(OVFiles.draw(X.subtitles, { at: '0:07' }));
    assert.strictEqual(s.querySelector('.ovfv-cues li[data-lit] .ovfv-cuetext').textContent, 'Press a bar to see only those rows.');
    assert.deepStrictEqual([...s.querySelectorAll('.ovfv-cue')].map((b) => +b.dataset.at), [0, 6.5, 14, 31], 'each line plays from its time');
}

// where, sort, columns, rows shape a table without script.
{
    const d = dom(OVFiles.draw(X.table, { size: 'open', where: 'status=affected', sort: '-amount', columns: 'account,status,amount', rows: 40 }));
    const sec = d.querySelector('.ovfv-sheet');
    assert.deepStrictEqual([...sec.querySelectorAll('thead th[data-col] .ovfv-colname')].map((x) => x.textContent), ['account', 'status', 'amount']);
    const shown = [...sec.querySelectorAll('tbody tr:not([hidden])')];
    assert.ok(shown.length > 3 && shown.every((r) => r.children[2].textContent === 'affected'), 'only the affected rows show');
    const amounts = shown.map((r) => Number(r.children[3].textContent.replace(/,/g, '')));
    assert.deepStrictEqual(amounts, amounts.slice().sort((a, b) => b - a), 'largest first');
    assert.ok(shown.length <= 40, 'at most 40 rows at first');
    assert.strictEqual(sec.getAttribute('data-where'), 'status=affected', 'the page can take the filter back');
    assert.ok(shown[0].children[3].hasAttribute('data-bar'), 'a number cell has its bar');
    const amountHead = sec.querySelectorAll('thead th[data-col]')[2];
    assert.strictEqual(amountHead.dataset.type, 'number');
    assert.ok(amountHead.querySelectorAll('.ovfv-shape > span').length >= 8, 'a number column head shows its shape');
    assert.ok(sec.querySelector('.ovfv-tools').hasAttribute('hidden'), 'controls that need script are hidden without it');
    assert.ok(d.querySelector('.ovfv').classList.contains('ovfv-open'));
    const link = dom(OVFiles.draw(X.table)).querySelector('td a[href^="https://openvibe.network/@"]');
    assert.ok(link && /noopener/.test(link.getAttribute('rel')), 'a link column links, safely');
}

// Copies a spreadsheet never runs.
{
    assert.strictEqual(OVFiles.harmless('=1+1'), '\'=1+1');
    assert.strictEqual(OVFiles.harmless('@SUM(A1)'), '\'@SUM(A1)');
    assert.strictEqual(OVFiles.harmless('+1 555'), '\'+1 555');
    assert.strictEqual(OVFiles.harmless('-12.5'), '-12.5', 'a plain negative number stays a number');
    assert.strictEqual(OVFiles.toCsv(['a', 'b'], [['=HYPERLINK("x","y")', 'x,y'], ['-3', '\tz']]), 'a,b\r\n"\'=HYPERLINK(""x"",""y"")","x,y"\r\n-3,\'\tz\r\n');
    assert.strictEqual(OVFiles.toMarkdown(['a|b'], [['=x'], ['two\nlines']]), '| a\\|b |\n| --- |\n| \'=x |\n| two lines |\n');
    const d = dom(OVFiles.draw(X.table));
    assert.ok(d.querySelector('#med_affected01\\:R7 td:nth-of-type(6)').textContent.startsWith('=HYPERLINK'), 'shown as it is');
}

// parseAt
assert.deepStrictEqual(OVFiles.parseAt('R12'), { rows: [12, 12] });
assert.deepStrictEqual(OVFiles.parseAt('L40-52'), { lines: [40, 52] });
assert.deepStrictEqual(OVFiles.parseAt('P3'), { page: 3 });
assert.deepStrictEqual(OVFiles.parseAt('/a/b'), { path: '/a/b' });
assert.deepStrictEqual(OVFiles.parseAt('1:23'), { time: 83 });
assert.deepStrictEqual(OVFiles.parseAt('1:02:03'), { time: 3723 });
assert.strictEqual(OVFiles.parseAt('nope'), null);

// Sizes, the problem card, what the owner is told.
{
    const chip = dom(OVFiles.draw(X.table, { size: 'chip', view: '/view/med_affected01', at: 'R12' })).querySelector('a.ovfv-chip');
    assert.strictEqual(chip.getAttribute('href'), '/view/med_affected01#med_affected01:R12', 'a chip leads to the cited row');
    assert.ok(/Affected accounts\s*47 KB/.test(chip.textContent));
    const line = dom(OVFiles.draw(X.archive, { size: 'line', href: '/f/e.zip' })).querySelector('.ovfv-line');
    assert.ok(line.textContent.includes('Archive · 5 MB · Files 7'));
    const p = dom(OVFiles.draw(X.problem, { href: '/f/p.xlsx' }));
    assert.strictEqual(p.querySelector('.ovfv-problem').textContent, 'This sheet is locked with a password.');
    assert.ok(!p.querySelector('.ovfv-body') && p.querySelector('a[download]'), 'a problem still makes a good card');
    const o = dom(OVFiles.draw(X.owner)).querySelector('.ovfv-findings').textContent;
    assert.strictEqual(o, 'Only you see this: 48 e-mail addresses in email; 12 IP addresses in last_ip.');
    assert.strictEqual(dom(OVFiles.draw(X.archive)).querySelector('.ovfv-archive summary .ovfv-count').textContent, '6 files · 8.9 MB', 'an archive\'s folders count their files and sizes');
    const pdf = dom(OVFiles.draw(X.pdf, { at: 'P3' }));
    assert.strictEqual(pdf.querySelector('[data-ovfv-pdf]').getAttribute('href'), '/docs/files-demo.pdf#page=3', 'a PDF is a button; its frame is made only on a press');
    assert.strictEqual(pdf.querySelectorAll('iframe').length, 0);
    const heading = dom(OVFiles.draw(X.code, { headingLevel: 2 }));
    assert.ok(heading.querySelector('h2.ovfv-name'));
}

// "12 rows, only the affected": first the filter, then the order, then how many, and the count says the truth.
{
    const rows = Array.from({ length: 40 }, (x, i) => [`v${i}`, i % 2 ? 'affected' : 'fine', String(i)]);
    const model = { v: 1, kind: 'table', name: 'a.csv', table: { sheets: [{ name: 'a', total: 40, columns: [{ name: 'name', type: 'text' }, { name: 'status', type: 'text' }, { name: 'lines', type: 'number' }], rows }] } };
    const shown = (d) => [...d.querySelectorAll('tbody tr:not([hidden])')].map((tr) => tr.querySelector('td').textContent);
    const a = dom(OVFiles.draw(model, { where: 'status=affected', sort: '-lines', rows: 3 }));
    assert.deepStrictEqual(shown(a), ['v39', 'v37', 'v35']);
    assert.strictEqual(a.querySelector('p.ovfv-count').textContent, '3 of 20 rows where status=affected');
    assert.strictEqual(a.querySelector('[data-all]').textContent, 'Show all 20');
    const b = dom(OVFiles.draw(model, { where: 'status=affected', columns: 'name', rows: 50 }));
    assert.deepStrictEqual([b.querySelectorAll('tbody tr').length, b.querySelector('.ovfv-sheet').hasAttribute('data-where'), b.querySelector('p.ovfv-count').textContent, b.querySelector('[data-all]')],
        [20, false, '20 rows where status=affected', null], 'rows left out by a column that is not shown are not in the page at all');
    assert.strictEqual(dom(OVFiles.draw(model, { rows: 5 })).querySelector('p.ovfv-count').textContent, '5 of 40 rows');
}

// A folder in an archive may be called anything: it is drawn by its name and reaches nothing outside the tree.
for (const p of ['__proto__/a.txt', 'constructor/a.txt', 'a/__proto__/b/c.txt']) {
    const d = dom(OVFiles.draw({ v: 1, kind: 'archive', name: 'x.zip', archive: { entries: [{ path: p, bytes: 5 }] } }, { size: 'open' }));
    assert.deepStrictEqual([...d.querySelectorAll('.ovfv-archive .ovfv-key')].map((e) => e.textContent), p.split('/'), p);
    assert.strictEqual({}.bytes, undefined, `${p}: no object elsewhere changed`);
}

// Served, exported and listed like the other shared files; the demo is what the builder makes today.
const files = require('../files');
assert.ok(files.BROWSER.includes('ov-files.js') && files.STYLES.includes('ov-files.css'), 'served at /shared');
assert.strictEqual(require.resolve('openvibe-shared/ov-files'), path.join(ROOT, 'ov-files.js'));
assert.ok(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8').includes('### Files (`ov-files.js`)'), 'the README names it');
const demo = require('../scripts/build-files-demo');
assert.strictEqual(fs.readFileSync(demo.OUT, 'utf8'), demo.build(), 'docs/files-demo.html is current: node scripts/build-files-demo.js');
for (const k of OVFiles.KINDS) assert.ok(demo.build().includes(`data-kind="${k}"`), `the demo shows ${k}`);
console.log(`ov-files: ${Object.keys(X.ALL).length} models drawn, data stays data, cited places lit, where/sort/columns/rows, harmless copies, served and listed`);
