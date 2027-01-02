'use strict';
// openvibe-shared/files: one reader for every kind of file (docs/files.md). Each kind is found from its bytes, the
// limits hold, hostile files give a model with plain words in time and never a throw, findings never carry a value,
// cover() covers what it finds, and the open-with list only names places that fit the file.
//   node test/files-read.test.js
const assert = require('assert');
const zlib = require('zlib');
const files = require('../files');
const { read, cover } = files;
const KINDS = require('../files/kinds');
const openWith = require('openvibe-shared/files/open-with');
const { NAMES } = require('../glyphs');
const { SAMPLES, zipOf, xlsxOf } = require('./helpers/file-samples');

const MODEL_KEYS = ['v', 'reader', 'kind', 'id', 'name', 'mime', 'bytes', 'title', 'facts', 'text', 'cut', 'findings', 'problem'];
const SECTION = { table: 'table', tree: 'tree', markdown: 'markdown', code: 'code', log: 'code', text: 'code', diff: 'diff', archive: 'archive', notebook: 'notebook',
    subtitles: 'subtitles', calendar: 'calendar', geo: 'geo', pdf: 'pages', image: 'media', video: 'media', audio: 'media' };
function valid(m, label) {
    for (const k of MODEL_KEYS) assert.ok(k in m, `${label}: has ${k}`);
    assert.strictEqual(m.v, 1, `${label}: file-view@1`);
    assert.ok(m.facts.length <= 6 && m.facts.every((f) => typeof f.label === 'string' && typeof f.value === 'string'), `${label}: at most 6 facts, words`);
    assert.ok(Buffer.byteLength(m.text) <= 8 * 1024 * 3, `${label}: text is short`);
    assert.ok(Buffer.byteLength(JSON.stringify(m)) <= 200 * 1024, `${label}: model within 200 KB (${Buffer.byteLength(JSON.stringify(m))})`);
    assert.ok(m.problem === null || (typeof m.problem === 'string' && /^[A-Z]/.test(m.problem) && /\.$/.test(m.problem)), `${label}: problem is a plain sentence: ${m.problem}`);
    if (m.cut) assert.ok(m.cut.shown < m.cut.total && ['rows', 'lines', 'entries', 'pages', 'values'].includes(m.cut.of), `${label}: cut says what`);
    for (const f of m.findings) assert.ok(['email', 'ip', 'phone', 'card', 'key'].includes(f.what) && f.count > 0 && Array.isArray(f.where), `${label}: finding shape`);
    if (SECTION[m.kind]) assert.ok(m[SECTION[m.kind]], `${label}: ${m.kind} has its ${SECTION[m.kind]}`);
    return m;
}
function timed(label, fn, ms = 3000) {
    const t0 = Date.now();
    let m;
    assert.doesNotThrow(() => { m = fn(); }, `${label}: never throws`);
    const took = Date.now() - t0;
    assert.ok(took < ms, `${label}: read in time (${took} ms)`);
    return valid(m, label);
}

// ── Every kind, from its bytes ───────────────────────────────────────────────────
const kinds = KINDS.map((k) => k.kind);
assert.deepStrictEqual([...new Set(kinds)].sort(), Object.keys(SAMPLES).sort(), 'one sample a kind, one kind a module');
for (const k of KINDS) assert.ok(typeof k.sniff === 'function' && typeof k.read === 'function', `${k.kind}: sniff and read`);
for (const [kind, make] of Object.entries(SAMPLES)) {
    const s = make();
    const m = valid(read(s.bytes, { name: s.name }), kind);
    assert.strictEqual(m.kind, kind, `${s.name} reads as ${kind}`);
    assert.strictEqual(m.bytes, s.bytes.length);
    assert.strictEqual(m.name, s.name);
}
// A file is what its bytes say; its name only helps.
assert.strictEqual(read(SAMPLES.image().bytes, { name: 'data.csv' }).kind, 'image', 'a PNG named .csv is a picture');
assert.strictEqual(read(SAMPLES.table().bytes, { name: 'photo.png' }).kind, 'table', 'a CSV named .png is a table');
assert.strictEqual(read(SAMPLES.pdf().bytes, { name: 'notes.txt' }).kind, 'pdf');
assert.strictEqual(read('a\tb\tc\n1\t2\t3\n4\t5\t6\n', { name: '' }).kind, 'table', 'tabs are found by looking');
assert.strictEqual(read('a|b|c\n1|2|3\n4|5|6\n7|8|9\n').table.sheets[0].columns.length, 3, 'a bar separator too');
assert.strictEqual(read('{"a":1}\n{"a":2}\n{"b":3}\n').facts.find((f) => f.label === 'Format').value, 'JSON Lines');
assert.strictEqual(read('[{"a":1},{"a":2}]', { name: 'x.json' }).kind, 'table', 'a JSON array of objects is a table');
assert.strictEqual(read('[1,2,3]', { name: 'x.json' }).kind, 'tree', 'a JSON array of numbers is a tree');
assert.strictEqual(read('<feed><entry><title>A</title></entry><entry><title>B</title></entry></feed>', { name: 'feed.xml' }).kind, 'tree');
assert.strictEqual(read('#!/bin/sh\necho hi\n').code.lang, 'shell', 'the language from a #! line');
assert.strictEqual(read('<?php echo 1;').code.lang, 'php');
assert.deepStrictEqual(JSON.parse(read('key: value\nlist:\n  - a\n', { name: 'ci.yml' }).tree.json), { key: 'value', list: ['a'] }, 'YAML is a tree');
assert.strictEqual(read('[a]\nb = 1\n', { name: 'x.toml' }).kind, 'tree', 'so is TOML');

// The table: shapes of the columns, header found, numbers and dates as written.
{
    const m = read(SAMPLES.table().bytes, { name: 'signups.csv' });
    const s = m.table.sheets[0];
    assert.deepStrictEqual(s.columns.map((c) => c.type), ['text', 'text', 'text', 'number', 'date']);
    assert.strictEqual(s.total, 4);
    const amount = s.columns[3];
    assert.deepStrictEqual([amount.min, amount.max], ['0', '40'], 'min and max as the file wrote them');
    assert.ok(Array.isArray(amount.bins) && amount.bins.length === 10 && amount.bins.reduce((a, b) => a + b) === 4, 'a 10-bar histogram');
    assert.deepStrictEqual(s.columns[2].top[0], ['pro', 2], 'the most common value');
    assert.strictEqual(s.columns[1].empty, 1);
    assert.deepStrictEqual(m.findings, [{ what: 'email', count: 3, where: ['email'] }], 'findings name the column');
}
// XLSX: several sheets, shared strings, dates and numbers as the sheet shows them, a formula's saved value only.
{
    const book = xlsxOf([
        { name: 'Costs', rows: [['item', 'when', 'share', 'cost', 'total'], ['Pens', { v: 46024, s: 1 }, { v: 0.25, s: 2 }, { v: 1234.5, s: 3 }, { f: 'SUM(D2:D3)', v: 1240 }], ['Ink', { v: 46025, s: 1 }, { v: 0.75, s: 2 }, { v: 5.5, s: 3 }, { f: 'D3*1', v: 5.5 }]] },
        { name: 'People', rows: [['name', 'mail'], ['Ann', 'ann@example.com']] },
    ]);
    const m = valid(read(book, { name: 'book.xlsx' }), 'xlsx');
    assert.strictEqual(m.kind, 'table');
    assert.deepStrictEqual(m.table.sheets.map((s) => s.name), ['Costs', 'People']);
    assert.deepStrictEqual(m.table.sheets[0].rows[0], ['Pens', '2026-01-02', '25%', '$1,234.50', '1240']);
    assert.strictEqual(m.table.sheets[0].columns[1].type, 'date');
    assert.ok(!JSON.stringify(m.table).includes('SUM('), 'a formula is never shown or run, only its saved value');
    assert.deepStrictEqual(m.findings, [{ what: 'email', count: 1, where: ['People: mail'] }]);
    assert.strictEqual(read(book, { name: 'upload.bin' }).kind, 'table', 'a workbook is a workbook by its bytes');
}
// Limits: 200 rows and 50 columns in the model, the rest counted.
{
    const head = Array.from({ length: 80 }, (_, i) => `c${i}`).join(',');
    const rows = Array.from({ length: 500 }, (_, r) => Array.from({ length: 80 }, (_, c) => r * c).join(','));
    const m = valid(read(`${head}\n${rows.join('\n')}\n`, { name: 'wide.csv' }), 'wide');
    const s = m.table.sheets[0];
    assert.strictEqual(s.rows.length, 200);
    assert.strictEqual(s.columns.length, 50);
    assert.ok(s.rows.every((r) => r.length === 50));
    assert.strictEqual(s.total, 500);
    assert.deepStrictEqual(m.cut, { shown: 200, total: 500, of: 'rows' });
    assert.strictEqual(m.facts.find((f) => f.label === 'Columns').value, '80 (50 shown)');
    const big = `${'x,'.repeat(49)}x\n${Array.from({ length: 200 }, () => Array.from({ length: 50 }, () => 'y'.repeat(1500)).join(',')).join('\n')}`;
    const b = valid(read(big, { name: 'heavy.csv' }), 'heavy cells');
    assert.ok(b.table.sheets[0].rows.length < 200 && b.cut.shown === b.table.sheets[0].rows.length, 'the 200 KB limit cuts rows and says how many are shown');
}
assert.strictEqual(read('a,b\n1,2\n3,4\n', null).kind, 'table', 'no options is fine');
assert.strictEqual(read(12345, 'x').problem, 'This file is empty.', 'what is not bytes is an empty file');
// Lower limits from the caller are kept (never higher ones).
assert.strictEqual(read('a,b\n1,2\n3,4\n5,6\n', { limits: { rows: 2 } }).table.sheets[0].rows.length, 2);
assert.strictEqual(read('a,b\n1,2\n3,4\n', { limits: { rows: 1e9 } }).table.sheets[0].rows.length, 2);

// ── Hostile files: a model with plain words, in time, never a throw ──────────────
{
    // A zip bomb inside a workbook: its sheet unpacks past the limit (lowered here, so the test stays small).
    const sheet = `<worksheet><sheetData>${'<row><c><v>1</v></c></row>'.repeat(200000)}</sheetData></worksheet>`;
    const book = xlsxOf([{ name: 'Boom', rows: [] }], { sheetData: [sheet] });
    const m = timed('xlsx bomb', () => read(book, { name: 'bomb.xlsx', limits: { unpacked: 1024 * 1024 } }));
    assert.strictEqual(m.kind, 'table');
    assert.match(m.problem, /unpacks to more than 1 MB/);
    // A zip that claims 4 GB a file and 3,000 files: names only, 2,000 listed.
    const many = zipOf(Array.from({ length: 2100 }, (_, i) => ({ name: `f${i}.bin`, data: 'x', size: 0xfffffff0 })), { total: 3000 });
    const z = timed('zip bomb', () => read(many, { name: 'many.zip' }));
    assert.strictEqual(z.kind, 'archive');
    assert.strictEqual(z.archive.entries.length, 2000);
    assert.strictEqual(z.archive.total, 3000);
    assert.match(z.problem, /would unpack to .* only its names are shown\./);
    // A gz that unpacks far past what is read of it.
    const gz = zlib.gzipSync(Buffer.alloc(4 * 1024 * 1024));
    const g = timed('gz bomb', () => read(gz, { name: 'zeros.tar.gz', limits: { unpacked: 256 * 1024 } }));
    assert.strictEqual(g.kind, 'archive');
    // A locked entry.
    const locked = timed('locked zip', () => read(zipOf([{ name: 'secret.txt', data: 'x', locked: true }]), { name: 's.zip' }));
    assert.match(locked.problem, /locked with a password/);
}
{
    const arr = timed('JSON 10,000 deep', () => read('['.repeat(10000) + ']'.repeat(10000), { name: 'deep.json' }));
    assert.strictEqual(arr.kind, 'tree');
    assert.strictEqual(arr.tree.depth, 10000);
    assert.match(arr.problem, /10,000 levels deep; the first 64 are shown\./);
    const obj = timed('JSON objects 10,000 deep', () => read('{"a":'.repeat(10000) + '1' + '}'.repeat(10000), { name: 'deep.json' }));
    assert.ok(obj.tree.json.length < 100 * 1024 && obj.tree.keys === 10000);
    const xml = timed('XML 10,000 deep', () => read('<a>'.repeat(10000) + 'x' + '</a>'.repeat(10000), { name: 'deep.xml' }));
    assert.strictEqual(xml.kind, 'tree');
    assert.match(xml.problem, /deeper than 64 levels/);
}
{
    const line = Buffer.from('lorem ipsum 12, dolor sit amet '.repeat(680000));
    assert.ok(line.length > 20 * 1024 * 1024 && !line.includes('\n'));
    const m = timed('a 20 MB single line', () => read(line, { name: 'one.txt' }));
    assert.strictEqual(m.kind, 'text');
    assert.strictEqual(m.code.lines, 1);
    assert.ok(m.code.source.length <= 100 * 1024);
    const same = timed('20 MB of one letter', () => read(Buffer.alloc(20 * 1024 * 1024, 97)));
    assert.strictEqual(same.kind, 'text');
    const over = timed('over 25 MB', () => read(Buffer.alloc(26 * 1024 * 1024, 98), { name: 'b.txt' }));
    assert.match(over.problem, /Only the first 25 MB of this file were read\./);
    assert.strictEqual(over.bytes, 26 * 1024 * 1024);
}
{
    const lol = '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">'
        + '<!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;"><!ENTITY xxe SYSTEM "file:///etc/passwd">]><lolz><a>&lol3;</a><b>&xxe;</b></lolz>';
    const m = timed('XML entities', () => read(lol, { name: 'lol.xml' }));
    assert.strictEqual(m.kind, 'tree');
    assert.match(m.problem, /declares its own entities; they were not expanded/);
    assert.ok(m.tree.json.includes('&lol3;') && m.tree.json.includes('&xxe;') && !m.tree.json.includes('lollol') && !m.tree.json.includes('root:'), 'nothing expanded, nothing fetched');
}
{
    // HTML and scripts in every field: they stay data, word for word; the reader adds no markup of its own.
    const evil = '<script>alert(1)</script>';
    const img = '<img src=x onerror=alert(1)>';
    const inputs = [
        [`${evil},${img}\n${img},"${evil}"\n${evil},x\n`, `${img}.csv`],
        [JSON.stringify({ [evil]: img, list: [evil] }), `${evil}.json`],
        [`# ${evil}\n\n${img}\n\n- ${evil}\n`, 'x.md'],
        [`<html><body>${evil}${img}</body></html>`, 'x.html'],
        [`1\n00:00:01,000 --> 00:00:02,000\n${evil}\n`, 'x.srt'],
        [`BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:20270101\nSUMMARY:${evil}\nLOCATION:${img}\nEND:VEVENT\nEND:VCALENDAR\n`, 'x.ics'],
        [JSON.stringify({ nbformat: 4, metadata: {}, cells: [{ cell_type: 'markdown', source: evil }] }), 'x.ipynb'],
    ];
    for (const [src, name] of inputs) {
        const m = timed(`html in ${name}`, () => read(src, { name }));
        const tags = [];
        const walk = (x) => { if (typeof x === 'string') for (const t of x.match(/<[^<>]*>/g) || []) tags.push(t); else if (x && typeof x === 'object') Object.values(x).forEach(walk); };
        walk(m);
        for (const t of tags) assert.ok(src.includes(t) || name.includes(t), `${name}: ${t} came from the file, not the reader`);
    }
    const m = read(inputs[0][0], { name: inputs[0][1] });
    assert.strictEqual(m.name, inputs[0][1], 'a name is kept as it is, for the drawing to escape');
    assert.strictEqual(m.table.sheets[0].columns[0].name, evil);
}
{
    // Formula cells are data: shown as the file has them, never worked out.
    const csv = 'name,cell\nA,"=HYPERLINK(""http://example.com"",""click"")"\nB,+1+1\nC,-2+3\nD,@SUM(1;2)\nE,=1+1\n';
    const m = timed('formula cells', () => read(csv, { name: 'f.csv' }));
    assert.deepStrictEqual(m.table.sheets[0].rows.map((r) => r[1]), ['=HYPERLINK("http://example.com","click")', '+1+1', '-2+3', '@SUM(1;2)', '=1+1']);
    assert.strictEqual(m.table.sheets[0].columns[1].type, 'text');
}
{
    const cp1252 = Buffer.from([0x6e, 0x61, 0x6d, 0x65, 0x2c, 0x63, 0x69, 0x74, 0x79, 0x0a, 0x52, 0x65, 0x6e, 0xe9, 0x2c, 0x4d, 0xfc, 0x6e, 0x63, 0x68, 0x65, 0x6e, 0x0a, 0x5a, 0x6f, 0xeb, 0x2c, 0x4f, 0x73, 0x6c, 0x6f, 0x0a]);
    const m = timed('a wrong encoding', () => read(cp1252, { name: 'people.csv' }));
    assert.strictEqual(m.kind, 'table');
    assert.deepStrictEqual(m.table.sheets[0].rows[0], ['René', 'München']);
    assert.match(m.problem, /not UTF-8, so it was read as Western \(Windows-1252\)/);
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('name,city\nAnn,Oslo\nBo,Rome\n', 'utf16le')]);
    const u = timed('UTF-16 with a BOM', () => read(le, { name: 'u.csv' }));
    assert.deepStrictEqual(u.table.sheets[0].rows, [['Ann', 'Oslo'], ['Bo', 'Rome']]);
    assert.strictEqual(u.problem, null);
    const bare = timed('UTF-16 without a BOM', () => read(Buffer.from('Hello from a file written in UTF-16.\nSecond line.\n', 'utf16le'), { name: 'u.txt' }));
    assert.strictEqual(bare.kind, 'text');
    assert.ok(bare.code.source.startsWith('Hello from a file'));
    const be = timed('UTF-16 big-endian', () => read(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from('# Title\n\nText.\n', 'utf16le').swap16()]), { name: 'b.md' }));
    assert.strictEqual(be.kind, 'markdown');
    assert.strictEqual(be.title, 'Title');
}
{
    for (const empty of [Buffer.alloc(0), '', new Uint8Array(0), null, undefined]) {
        const m = timed('an empty file', () => read(empty, { name: 'empty.csv' }));
        assert.strictEqual(m.problem, 'This file is empty.');
        assert.strictEqual(m.bytes, 0);
    }
}
{
    // A password-locked workbook is an OLE file holding EncryptionInfo and EncryptedPackage.
    const ole = Buffer.alloc(4096);
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(ole, 0);
    Buffer.from('EncryptionInfo', 'utf16le').copy(ole, 1024);
    Buffer.from('EncryptedPackage', 'utf16le').copy(ole, 1152);
    const m = timed('a password-locked sheet', () => read(ole, { name: 'pay.xlsx' }));
    assert.strictEqual(m.kind, 'table');
    assert.strictEqual(m.problem, 'This sheet is locked with a password.');
    const xls = Buffer.alloc(2048);
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(xls, 0);
    Buffer.from('Workbook', 'utf16le').copy(xls, 1024);
    assert.match(read(xls, { name: 'old.xls' }).problem, /Old Excel files/);
}
{
    // Broken files of a known kind still get a model.
    const cut = SAMPLES.archive().bytes.subarray(0, 40);
    assert.ok(timed('a cut zip', () => read(cut, { name: 'cut.zip' })).problem);
    assert.strictEqual(timed('a cut PNG', () => read(SAMPLES.image().bytes.subarray(0, 12), { name: 'x.png' })).kind !== undefined, true);
    const broken = xlsxOf([{ name: 'A', rows: [['x']] }]).subarray(0, 300);
    timed('a cut workbook', () => read(broken, { name: 'cut.xlsx' }));
    timed('garbage with a PDF head', () => read(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2000, 0xff)]), { name: 'x.pdf' }));
    timed('a PDF title of one open bracket', () => read('%PDF-1.4\n<< /Title (\\', { name: 'x.pdf' }));
}

// ── Findings: counted with where they stand, never a value ───────────────────────
{
    const key = ['gh', 'p_', 'Z'.repeat(36)].join('');
    const aws = ['AK', 'IA', 'Q'.repeat(16)].join('');
    const values = ['ann.lee@example.com', '203.0.113.42', '+1 415 555 0134', '4111 1111 1111 1111', key, aws, 'hunter2hunter2'];
    const csv = `name,mail,ip,phone,card,token\nAnn,${values[0]},${values[1]},${values[2]},${values[3]},${key}\nBo,bo@example.org,,,,${aws}\n`;
    const m = read(csv, { name: 'leak.csv' });
    assert.deepStrictEqual(m.findings.map((f) => [f.what, f.count, f.where]), [['email', 2, ['mail']], ['ip', 1, ['ip']], ['phone', 1, ['phone']], ['card', 1, ['card']], ['key', 2, ['token']]]);
    const text = `line one\nmail ${values[0]}\n\n\nip ${values[1]} and ${values[1]}\npassword = ${values[6]}\n`;
    const t = read(text, { name: 'notes.txt' });
    assert.deepStrictEqual(t.findings, [{ what: 'email', count: 1, where: ['L2'] }, { what: 'ip', count: 2, where: ['L5'] }, { what: 'key', count: 1, where: ['L6'] }]);
    for (const m2 of [m, t]) {
        const said = JSON.stringify([m2.findings, m2.problem]);
        for (const v of values) assert.ok(!said.includes(v) && !said.includes(v.replace(/\s/g, '')), 'no value in the findings or the problem');
    }
    assert.strictEqual(read('4111 1111 1111 1112 and 1234 5678 9012 3456').findings.length, 0, 'a card number must pass Luhn');
    assert.strictEqual(read('on 2027-01-02 at 12:30:00, version 1.2.3, std::vector').findings.length, 0, 'dates, times, versions are not findings');
    // A kind that breaks with a value in its error: the model says nothing of it.
    KINDS.unshift({ kind: 'text', sniff: () => 2, read: () => { throw new Error(`could not read ${values[0]}`); } });
    try {
        const b = read(`mail ${values[0]}`, { name: 'x.txt' });
        assert.ok(!JSON.stringify(b).replace(b.code.source, '').replace(b.text, '').includes(values[0]), 'an error never carries a value into the model');
    } finally { KINDS.shift(); }
    const j = read(`{"mail": "${values[0]}", "broken": `, { name: 'broken.json' });
    assert.ok(!String(j.problem).includes('@'), 'a JSON error message is never passed on');
}

// ── cover(): the same kind of file, its findings covered ─────────────────────────
{
    const key = ['sk', '-', 'a'.repeat(32)].join('');
    const csv = `name,mail,phone,card,key\nAnn,ann.lee@example.com,+44 20 7946 0958,4111-1111-1111-1111,${key}\nBo,bo@example.org,,,\n`;
    const c = cover(csv, { name: 'leak.csv' });
    assert.strictEqual(c.problem, null);
    const after = read(c.bytes, { name: 'leak.csv' });
    assert.strictEqual(after.kind, 'table');
    assert.deepStrictEqual(after.findings, [], 'nothing is left to find');
    assert.deepStrictEqual(after.table.sheets[0].rows[0], ['Ann', 'a•••@e•••.com', '+•• •• •••• ••58', '••••-••••-••••-1111', 'sk-•••']);
    assert.deepStrictEqual(c.covered, [{ what: 'email', count: 2 }, { what: 'phone', count: 1 }, { what: 'card', count: 1 }, { what: 'key', count: 1 }]);
    const only = cover('mail ann@example.com from 203.0.113.9', { what: ['ip'] });
    assert.strictEqual(only.bytes.toString(), 'mail ann@example.com from 203.0.•.•', 'only what was asked');
    const json = cover(JSON.stringify({ users: [{ mail: 'ann@example.com' }] }), { name: 'u.json' });
    assert.deepStrictEqual(JSON.parse(json.bytes), { users: [{ mail: 'a•••@e•••.com' }] }, 'JSON stays JSON');
    const log = cover('2027-01-02T10:00:00Z ERROR from 198.51.100.7\n2027-01-02T10:00:01Z INFO ok\n2027-01-02T10:00:02Z INFO ok\n', { name: 'a.log' });
    assert.ok(log.bytes.toString().includes('198.51.•.•'));
    const md = cover('# Contact\n\nWrite to ann@example.com.\n', { name: 'c.md' });
    assert.ok(md.bytes.toString().includes('a•••@e•••.com.'));
    for (const [bytes, name] of [[SAMPLES.image().bytes, 'x.png'], [SAMPLES.pdf().bytes, 'x.pdf'], [xlsxOf([{ name: 'A', rows: [['a@example.com']] }]), 'x.xlsx'], [SAMPLES.archive().bytes, 'x.zip']]) {
        const r = cover(bytes, { name });
        assert.strictEqual(r.bytes, null, `${name}: refused`);
        assert.ok(/^A covered copy can be made of/.test(r.problem), `${name}: refused in words`);
    }
}

// ── open-with: one list, addresses that answer, icons from the registry ─────────
{
    const ids = openWith.ACTIONS.map((a) => a.id);
    assert.strictEqual(new Set(ids).size, ids.length, 'one id each');
    for (const a of openWith.ACTIONS) {
        assert.ok(NAMES.includes(a.icon), `${a.id}: ${a.icon} is an OpenVibe glyph`);
        assert.ok(/^OpenVibe\.[A-Z]\w+$/.test(a.site), `${a.id}: site name`);
        assert.ok(!!a.href !== !!a.action, `${a.id}: an address or an action`);
        if (a.href) assert.match(a.href({ kind: 'text', name: 'x.txt' }), /^https:\/\/([a-z]+\.)?openvibe\.(tools|community|chat|locker)\//, `${a.id}: an OpenVibe address`);
    }
    const of = (model) => openWith.forFile(model).map((a) => a.id);
    assert.deepStrictEqual(of(read(SAMPLES.table().bytes, { name: 'signups.csv' })), ['tools-csv', 'tools-compare', 'chat-send', 'locker-keep', 'ask-vibe']);
    assert.deepStrictEqual(of(read(SAMPLES.tree().bytes, { name: 'settings.json' })), ['tools-json', 'tools-compare', 'community-paste', 'chat-send', 'locker-keep', 'ask-vibe']);
    assert.ok(of(read('a: 1\n', { name: 'ci.yaml' })).includes('tools-yaml'));
    assert.ok(of(read(SAMPLES.markdown().bytes, { name: 'guide.md' })).includes('tools-markdown'));
    assert.deepStrictEqual(of(read(SAMPLES.image().bytes, { name: 'shot.png' })), ['chat-send', 'locker-keep', 'ask-vibe'], 'a picture goes to no text tool');
    assert.ok(!of(read(xlsxOf([{ name: 'A', rows: [['a', 'b'], ['1', '2']] }]), { name: 'x.xlsx' })).includes('tools-csv'), 'the CSV tool takes CSV, not a workbook');
    const ask = openWith.forFile({ kind: 'pdf', name: 'Q1 report.pdf', url: 'https://openvibe.media/f/med_1' }).find((a) => a.id === 'ask-vibe');
    assert.strictEqual(ask.href, 'https://openvibe.chat/vibe?ask=About%20the%20file%20Q1%20report.pdf&from=https%3A%2F%2Fopenvibe.media%2Ff%2Fmed_1');
    assert.ok(!openWith.forFile({ kind: 'pdf', name: 'x', url: 'http://plain.example/x' }).find((a) => a.id === 'ask-vibe').href.includes('from='), 'only an https address goes along');
    assert.deepStrictEqual(openWith.forFile(null).map((a) => a.id), ['chat-send', 'locker-keep', 'ask-vibe']);
}

// The browser-file list under the same subpath is unchanged.
assert.ok(files.isBrowserFile('navbar.js') && !files.isBrowserFile('files/index.js'), 'the reader is never served as a browser file');
console.log(`files-read: ${kinds.length} kinds, hostile files and cover ok`);
