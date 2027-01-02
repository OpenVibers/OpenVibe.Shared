'use strict';
// A file somebody sends may be made to be slow or to hide what is in it: the reader stays quick, and a covered copy is covered.
const assert = require('assert');
const files = require('../files');

(async () => {
    const K = 1024, N = 400 * K;
    const mark = (w, kind) => `-----${w} ${kind}PRIVATE ${'KEY'}-----`;   // in pieces: no scanner takes this file for a key
    const slow = {
        'a.xml': `<?xml version="1.0"?><a ${'x'.repeat(N)}>b</a>`,
        'b.xml': `<?xml version="1.0"?>${'<'.repeat(N)}`,
        'c.md': `# a${' '.repeat(N)}b\n\n- x\n\n> y\n`,
        'd.md': `# ${'<'.repeat(N)}\n\n- x\n\n> y\n`,
        'e.md': `# ${'#'.repeat(N)}x\n\n- x\n\n> y\n`,
        'f.txt': mark('BEGIN', '').repeat(N / 27 | 0),
        'g.srt': `1\n00:00:01,000 --> 00:00:02,000\n${'<'.repeat(N)}`,
        'h.json': '['.repeat(N / 2) + ']'.repeat(N / 2),
    };
    Object.entries(slow).forEach(([name, text]) => {
        const at = Date.now();
        const m = files.read(text, { name });
        assert.ok(Date.now() - at < 2500, `${name} took ${Date.now() - at} ms`);
        assert.ok(m.kind, name);
    });
    console.log('ok - a file made to be slow is read in time');

    // YAML and TOML made to be slow, 400 KB each: deep, long, unclosed, or many of one thing. Each is read in one pass.
    const stairs = (w) => { let s = '', i = 0; while (s.length < N) s += ' '.repeat(i++) + w; return s; };
    const slowTrees = {
        'a.yml': `a: ${'['.repeat(N)}`, 'b.yml': '- '.repeat(N / 2) + 'a', 'c.yml': stairs('a:\n'), 'd.yml': `{${'a: {'.repeat(N / 4)}`,
        'e.yml': `a: b\n${'  c\n'.repeat(N / 4)}`, 'f.yml': `a: "${'\\\n'.repeat(N / 2)}"`, 'g.yml': `a: ${' '.repeat(N)}b #${' #'.repeat(N / 4)}`,
        'h.yml': `a:${':'.repeat(N)}`, 'i.yml': '"'.repeat(N), 'j.yml': "'a\n".repeat(N / 3), 'k.yml': `a: |\n${'  x\n'.repeat(N / 4)}`,
        'l.yml': `- "${' '.repeat(N)}x\n`, 'm.yml': `a: &a [x]\n${'b: [*a, *a, *a, *a]\n'.repeat(N / 20)}`,
        'a.toml': `a = ${'['.repeat(N)}`, 'b.toml': `${'a.'.repeat(N / 2)}a = 1`, 'c.toml': `[${'a.'.repeat(N / 2)}a]`,
        'd.toml': `a = "${'\\u0040'.repeat(N / 6)}"`, 'e.toml': '[[a]]\n'.repeat(N / 6), 'f.toml': `a = """${'\\ '.repeat(N / 2)}`,
        'g.toml': `a = '''${"''".repeat(N / 2)}`, 'h.toml': `a = {${'b = {'.repeat(N / 5)}`, 'i.toml': `a = "${' '.repeat(N)}`,
        'j.toml': `a = ${'1_'.repeat(N / 2)}`, 'k.toml': `b = [\n${'#\n'.repeat(N / 2)}]`,
    };
    Object.entries(slowTrees).forEach(([name, text]) => {
        assert.ok(text.length >= N - 8, `${name} is 400 KB`);
        const at = Date.now();
        const m = files.read(text, { name });
        assert.ok(Date.now() - at < 1000, `${name} took ${Date.now() - at} ms`);
        assert.ok(m.kind && (m.problem === null || /^[A-Z][^]*\.$/.test(m.problem)), name);
    });
    console.log('ok - a YAML or TOML made to be slow is read in under a second');

    const cover = (name, text) => files.cover(text, { name });
    const j = cover('a.json', '{"mail":"some.body\\u0040example.com","ip":"203\\u002e0.113.7","say":"a \\\\u0040 b \\u0022q\\u0022","to":"Hi\\nsome.body@example.com","umlaut":"\\u00e4some.body@example.com"}');
    const back = JSON.parse(j.bytes.toString());
    assert.deepStrictEqual([back.mail, back.ip, back.say], ['s•••@e•••.com', '203.0.•.•', 'a \\u0040 b "q"']);
    assert.ok(!j.bytes.toString().includes('some.body') && !j.bytes.toString().includes('example'), j.bytes.toString());
    const md = cover('b.md', '# Mail\n\n- [write](mailto:some.body%40example.com)\n- some.body&#64;example.com\n');
    assert.ok(!md.bytes.toString().includes('example.com') && md.covered[0].count === 2, md.bytes.toString());
    const key = cover('c.txt', `a\n${mark('BEGIN', 'RSA ')}\nAAAA\n${mark('END', 'RSA ')}\nb`);
    assert.strictEqual(key.bytes.toString(), `a\n${mark('BEGIN', 'RSA ')}\n•••\n${mark('END', 'RSA ')}\nb`);
    console.log('ok - a covered copy hides an address however it is spelled, and JSON stays JSON');

    const odd = files.read('<?xml version="1.0"?><r><__proto__ a="1">x</__proto__><constructor>y</constructor></r>', { name: 'a.xml' });
    const tree = JSON.parse(odd.tree.json);
    assert.deepStrictEqual([Object.keys(tree.r), tree.r.constructor, {}.a], [['__proto__', 'constructor'], 'y', undefined]);
    for (const [name, text] of [['a.yml', '__proto__:\n  a: 1\nconstructor: y\n'], ['a.toml', 'constructor = "y"\n[__proto__]\na = 1\n']]) {
        const t = JSON.parse(files.read(text, { name }).tree.json);
        assert.deepStrictEqual([Object.keys(t).sort(), t.constructor, {}.a], [['__proto__', 'constructor'], 'y', undefined], name);
    }
    console.log('ok - names like __proto__ are names');

    const m = await files.readSafe('a,b\n1,2\n', { name: 'a.csv', id: 'med_1' });
    assert.deepStrictEqual([m.kind, m.id, m.table.sheets[0].rows.length], ['table', 'med_1', 1]);
    const late = await files.readSafe(Buffer.alloc(3 * K * K, 'a,b\n1,2\n'), { name: 'a.csv', stopAfterMs: 1 });
    assert.deepStrictEqual([late.kind, late.bytes, /took too long/.test(late.problem)], ['binary', 3 * K * K, true]);
    const c = await files.coverSafe('name,mail\nA,some.body@example.com\n', { name: 'a.csv' });
    assert.strictEqual(c.bytes.toString(), 'name,mail\nA,s•••@e•••.com\n');
    assert.strictEqual((await files.coverSafe('a,b\n1,2\n'.repeat(K * 300), { name: 'a.csv', stopAfterMs: 1 })).bytes, null);
    const many = await Promise.all(['1', '2', '3', '4', '5'].map((id) => files.readSafe('# Hi\n\n- a\n', { name: 'a.md', id })));
    assert.deepStrictEqual(many.map((x) => x.id + x.kind), ['1markdown', '2markdown', '3markdown', '4markdown', '5markdown']);
    console.log('ok - in a thread of its own, with a hard stop');
})().catch((e) => { console.error(e); process.exit(1); });
