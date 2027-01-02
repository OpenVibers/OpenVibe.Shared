'use strict';
// YAML and TOML open as trees (files/yaml.js, files/toml.js through files/kinds/tree.js): the common parts of each read
// as the JSON value they mean, aliases stay "*name", a file that is not what its name says stays code, and cover()
// makes a YAML or TOML copy that reads back with nothing left to find.
//   node test/files-yaml-toml.test.js
const assert = require('assert');
const { read, cover } = require('../files');
const yaml = require('../files/yaml');
const toml = require('../files/toml');

const tree = (m) => JSON.parse(m.tree.json);
const fact = (m, label) => (m.facts.find((f) => f.label === label) || {}).value;
const Y = (text) => { const r = yaml.parse(text, 64, () => false); return { ...r, value: JSON.parse(JSON.stringify(r.value)) }; };
const T = (text) => toml.parse(text, 64, () => false);

// ── YAML ─────────────────────────────────────────────────────────────────────────
{
    const m = read([
        '%YAML 1.2', '---', '# the site', 'site: OpenVibe.Blog   # a comment', 'base: &base', '  mode: dark', '  accent: 210',
        'theme:', '  <<: *base', '  accent: 0x1f', 'owners:', '  - name: Ann', '    contact: ann@example.com', '  - name: "Bo \\u0041"',
        "    tags: [a, b, {c: 1}, 'it''s']", 'empty:', 'list:', '- 1', '- 2.5', '- ~', '- true', '- 12345678901234567890',
        'note: |', '  line one', '    line two', '', 'fold: >-', '  a', '  b', '', '  c', 'more: this goes', '  on and on',
        'ref: !Ref Bucket', 'text: !!str 10', '"quoted key": 1', 'url: http://x.example/#top',
    ].join('\n') + '\n', { name: 'settings.yml' });
    assert.deepStrictEqual([m.kind, m.mime, fact(m, 'Format'), fact(m, 'Aliases'), m.problem], ['tree', 'application/yaml', 'YAML', '1, not expanded', null]);
    assert.deepStrictEqual(tree(m), {
        site: 'OpenVibe.Blog', base: { mode: 'dark', accent: 210 }, theme: { '<<': '*base', accent: 31 },
        owners: [{ name: 'Ann', contact: 'ann@example.com' }, { name: 'Bo A', tags: ['a', 'b', { c: 1 }, "it's"] }],
        empty: null, list: [1, 2.5, null, true, '12345678901234567890'], note: 'line one\n  line two\n', fold: 'a b\nc',
        more: 'this goes on and on', ref: '!Ref Bucket', text: '10', 'quoted key': 1, url: 'http://x.example/#top',
    });
    assert.deepStrictEqual(m.findings, [{ what: 'email', count: 1, where: ['L13'] }], 'found by line, the way cover() finds it');
    assert.ok(!JSON.stringify(m.findings).includes('ann@'), 'no value in the findings');
    console.log('ok - YAML maps, lists, flow, quotes, blocks and tags read as what they mean');
}
{
    const docs = read('a: 1\n---\n- x\n- y\n...\n---\nb: 2\n', { name: 'many.yaml' });
    assert.deepStrictEqual([fact(docs, 'Format'), tree(docs)], ['YAML, 3 documents', [{ a: 1 }, ['x', 'y'], { b: 2 }]]);
    assert.deepStrictEqual(Y('- - a\n  - b\n- k: v\n  l:\n  - 1\n').value, [['a', 'b'], { k: 'v', l: [1] }], 'compact lists and maps');
    assert.deepStrictEqual(Y('a: "one\n  two\n\n  three"\nb: \'x\'\n').value, { a: 'one two\nthree', b: 'x' }, 'quoted text folds its lines');
    assert.deepStrictEqual(Y('a: |+\n  x\n\nb: |-\n  y\n').value, { a: 'x\n\n', b: 'y' }, 'keep and strip');
    assert.deepStrictEqual(Y('a:\r\n  - 1\r\n  - 2\r\n').value, { a: [1, 2] }, 'Windows line ends');
    console.log('ok - several documents, compact forms, folding and chomping');
}
{
    // A billion laughs: every alias stays an alias, so the tree is the file's own size.
    const lol = ['a: &a [lol, lol, lol, lol, lol, lol, lol, lol, lol]'];
    for (let i = 1; i < 9; i++) lol.push(`${String.fromCharCode(97 + i)}: &${String.fromCharCode(97 + i)} [${Array(9).fill(`*${String.fromCharCode(96 + i)}`).join(', ')}]`);
    const m = read(lol.join('\n'), { name: 'lol.yml' });
    assert.strictEqual(fact(m, 'Aliases'), '72, not expanded');
    assert.ok(m.tree.json.length < 2000 && tree(m).i[0] === '*h', 'nothing expanded');
    console.log('ok - anchors and aliases are never expanded');
}
{
    const bad = read('a: 1\nb:\n  c: 2\n d: 3\ne: 4\n', { name: 'bad.yml' });
    assert.deepStrictEqual([bad.kind, tree(bad), bad.problem], ['tree', { a: 1, b: { c: 2 } }, 'Line 4 of this YAML could not be read, so only the part above it is shown.']);
    assert.ok(!bad.problem.includes('3'), 'the words hold no value');
    assert.strictEqual(read('a: b\n  c: d\n', { name: 'x.yml' }).problem, 'Line 2 of this YAML could not be read, so only the part above it is shown.');
    const deep = read('a:\n' + Array.from({ length: 100 }, (_, i) => `${' '.repeat(i + 1)}a:`).join('\n'), { name: 'deep.yml' });
    assert.strictEqual(deep.problem, 'This YAML is more than 64 levels deep; the part above that is shown.');
    assert.strictEqual(read('just a line of words\n', { name: 'notes.yml' }).kind, 'code', 'a text that is no map or list stays code');
    assert.strictEqual(read('{"a": [1, 2]}', { name: 'x.yml' }).facts[0].value, 'JSON', 'JSON in a .yml is JSON');
    assert.strictEqual(read('%YAML 1.2\n---\na: 1\n', { name: '' }).kind, 'tree', 'a %YAML line says YAML without a name');
    assert.strictEqual(read('a: 1\n', { name: 'x', mime: 'application/yaml' }).kind, 'tree', 'so does its type');
    console.log('ok - a broken YAML shows the part above the line, in words without a value');
}

// ── TOML ─────────────────────────────────────────────────────────────────────────
{
    const m = read([
        '# Cargo', 'title = "TOML \\u0041"', '[package]', 'name = "demo"   # c', 'authors = ["Ann <ann@example.com>",', '  "Bo",]',
        '[dependencies]', 'serde = { version = "1.0", features = ["derive"] }', 'a.b.c = 1_000', 'when = 1979-05-27 07:32:00Z',
        'pi = 3.14', 'hex = 0xff', 'big = 12345678901234567890', 'inf = -inf', '"quoted key" = true',
        '[[bin]]', 'name = "a"', '[[bin]]', 'name = "b"', '[bin.more]', 'x = 1', 'lit = \'C:\\path\'',
        "ml = '''", 'two', "lines'''", 'join = """a \\', '    b"""',
    ].join('\n') + '\n', { name: 'Cargo.toml' });
    assert.deepStrictEqual([m.kind, m.mime, fact(m, 'Format'), m.problem], ['tree', 'application/toml', 'TOML', null]);
    assert.deepStrictEqual(tree(m), {
        title: 'TOML A', package: { name: 'demo', authors: ['Ann <ann@example.com>', 'Bo'] },
        dependencies: { serde: { version: '1.0', features: ['derive'] }, a: { b: { c: 1000 } }, when: '1979-05-27 07:32:00Z', pi: 3.14, hex: 255,
            big: '12345678901234567890', inf: '-inf', 'quoted key': true },
        bin: [{ name: 'a' }, { name: 'b', more: { x: 1, lit: 'C:\\path', ml: 'two\nlines', join: 'a b' } }],
    });
    assert.deepStrictEqual(m.findings, [{ what: 'email', count: 1, where: ['L5'] }]);
    assert.strictEqual(read('[package]\nname = "x"\n', { name: 'Cargo.lock' }).kind, 'tree', 'Cargo.lock is TOML');
    const bad = read('a = 1\nb = [1,\n2\nc = 3\n', { name: 'bad.toml' });
    assert.deepStrictEqual([tree(bad), bad.problem], [{ a: 1 }, 'Line 4 of this TOML could not be read, so only the part above it is shown.']);
    assert.strictEqual(read('key = value with spaces\n', { name: 'x.toml' }).kind, 'code', 'an INI file named .toml stays code');
    assert.deepStrictEqual(T('a = 01\n').stop.why, 'bad', 'a leading zero is not a TOML number');
    assert.deepStrictEqual(tree(read('a = 1e999\nb = -1e999\nc = 1.5e3\n', { name: 'x.toml' })), { a: '1e999', b: '-1e999', c: 1500 },
        'a float too big to hold stays as written, never null');
    console.log('ok - TOML tables, arrays of tables, dotted keys, strings, numbers and dates, a float too big kept as written');
}

// ── cover(): the same YAML or TOML, its findings covered ─────────────────────────
{
    const key = ['sk', '-', 'a'.repeat(32)].join('');
    const y = `# write to ops@example.com\nphone: +44 20 7946 0958\ncard: 4111 1111 1111 1111\nip: 203.0.113.9\nkey: ${key}\n`
        + 'q: "bo\\x40example.org"\nlist: [ann@example.com, "x\\u0040example.com"]\nlong: >\n  write to\n  ann@example.com\n';
    const c = cover(y, { name: 'a.yml' });
    assert.strictEqual(c.problem, null);
    assert.deepStrictEqual(c.covered, [{ what: 'email', count: 5 }, { what: 'ip', count: 1 }, { what: 'phone', count: 1 }, { what: 'card', count: 1 }, { what: 'key', count: 1 }]);
    const back = read(c.bytes, { name: 'a.yml' });
    assert.deepStrictEqual([back.kind, back.findings], ['tree', []], 'YAML stays YAML, nothing left to find');
    assert.deepStrictEqual(tree(back).list, ['a•••@e•••.com', 'x•••@e•••.com']);
    const t = cover('# ops@example.com\nmail = "ann\\u0040example.com"\n[x]\nip = "203.0.113.9"\n', { name: 'a.toml' });
    assert.strictEqual(t.bytes.toString(), '# o•••@e•••.com\nmail = "a•••@e•••.com"\n[x]\nip = "203.0.•.•"\n');
    // A string may join its lines with a \ at the end: what it means is an address no text scan sees, so no copy.
    const joined = cover('a: "some.body@exa\\\n  mple.com"\n', { name: 'a.yaml' });
    assert.deepStrictEqual([joined.bytes, joined.problem], [null, 'Part of this file is written in a way that cannot be covered safely, so no copy was made.']);
    assert.strictEqual(cover('a: "some.body@exa\\\n  mple.com"\nb: 203.0.113.9\n', { name: 'a.yaml', what: ['ip'] }).problem, null, 'only what was asked');
    // The same joined string as a key of a flow map: keys are read again too.
    const key2 = cover('a: {"some.body@exa\\\n  mple.com": 1}\n', { name: 'a.yaml' });
    assert.deepStrictEqual([key2.bytes, key2.problem], [null, 'Part of this file is written in a way that cannot be covered safely, so no copy was made.']);
    // JSON keys are findings as well, and a path never spells out the key that held one.
    const j = read('{"ann@example.com": {"x": "call +44 20 7946 0958"}}', { name: 'a.json' });
    assert.deepStrictEqual(j.findings, [{ what: 'email', count: 1, where: ['/'] }, { what: 'phone', count: 1, where: ['/*/x'] }]);
    assert.ok(!JSON.stringify(j.findings).includes('ann@'), 'no key in the findings');
    assert.strictEqual(cover('<a>x@example.com</a>', { name: 'a.xml' }).problem, 'A covered copy can be made of JSON, YAML and TOML, not yet of XML.');
    console.log('ok - a covered YAML or TOML copy reads back with nothing left to find, in its keys too');
}
