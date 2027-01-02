'use strict';
// ov-code (ask 170): code coloured the same way in Node and in a page. The text that comes out is the text that went in, for every
// language and for broken code; markup in code stays text; what stands after a fence and in its comments lights, adds, removes,
// explains and marks lines; mistakes are found where they are; a file made to be slow costs its length.
const assert = require('assert');
const C = require('../ov-code');
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const kinds = (t, l) => C.tokens(t, l).flat().filter(([k]) => k).map(([k, x]) => `${k}:${x}`);

// Every language gives back exactly what it was given: whole, cut in the middle, and with every kind of bracket and quote left open.
const SAMPLES = {
    js: "const a = `x ${b ? `y ${1}` : '\\n'} z`; /* c */ return /[/\\]]+/gi.test(a) && <App.Nav on={() => 1} />;", ts: '@Dec() export class A<T extends B> { private readonly x?: number = 0x1f; }',
    json: '{"a":[1,-2.5e3,true,null,"\\u00e4"],"b":{"c":"//"}}', html: '<!doctype html><!-- x --><a class="b" @click=\'c\'>&amp; &bogus ok</a><style>.a{--x:#fff}</style><script>let a = "</x>";</script><br/>',
    css: '@media (min-width: 9px) { .a:not(.b)::before { content: "\\201c"; color: #FF8800aa; width: calc(1.5em - 2px) } } /* x */', python: '@a.b\nasync def f(x: int = 1_000) -> str:\n    """doc"""\n    return rb"x" if None else f\'{x!r}\' # c',
    bash: 'user@host:~$ FOO="a $B" ./run.sh --x=1 -v | grep -E \'y\' > /tmp/x && echo ${Z:-1} # c', sql: "select a.b, count(*) from \"T\" where x ilike 'it''s' -- c", yaml: 'a: &x "b" # c\n- d: |\n- *x\n"k": [1, 2]\n? z', toml: '[a.b]\nc = "d" # e\nf = 1979-05-27', env: 'export A="b"\n# c\nD=1',
    go: 'func (s *S) Do(ctx context.Context) error { return fmt.Errorf(`x`, \'y\', 0b11) }', rust: '#[derive(Debug)]\nfn a<\'b>(x: &\'b str) -> char { \'\\n\' }', java: '@Override public static void main(String[] a) { int x = 1L; }', kotlin: 'val x: Int? = null // c', swift: 'let a = "b \\(c)"', c: '#include <stdio.h>\nint main(void) { return 0; }', cpp: 'auto x = std::make_unique<A>(1.5f);', csharp: 'public record A(string B) { }',
    php: '<?php $a = ["b" => $c->d]; # e', ruby: 'def a(b: 1) = puts :x if @y', lua: 'local a = {} --[[ b ]] -- c', graphql: 'query A($b: ID!) @c { d }', nginx: 'server { listen 443 ssl; location ~ \\.x$ { return 301 https://$host; } }', docker: 'FROM node:24 AS a\nRUN npm ci && npm test\n# c\nCMD ["node", "x"]', make: 'A := 1\nall: b c\n\t@echo $(A) # d',
    http: 'HTTP/1.1 404 Not Found\nX-A: b\n\n{"c": 1}', diff: '--- a\n+++ b\n@@ -1 +1 @@\n-x\n+y\n z', markdown: '# A\n- **b** `c` [d](e)\n```js\nlet a = 1;\n```\n> q', text: '<b>&\n\n',
};
assert.deepStrictEqual(Object.keys(C.LANGS).filter((l) => !SAMPLES[l] && l !== 'ini'), [], 'a sample for every language');
for (const [lang, t] of Object.entries(SAMPLES)) {
    for (const s of [t, `${t}\n`, t.slice(0, t.length / 2 | 0), t.slice(3), t.replace(/["'`)\]}>]/g, ''), [...t].reverse().join('')]) {
        assert.strictEqual(C.tokens(s, lang).map((r) => r.map((x) => x[1]).join('')).join('\n'), s, `${lang} gives back its text`);
        assert.strictEqual(strip(C.html(s, lang)), s, `${lang}: and its markup holds it`);
    }
    if (lang !== 'text') assert.ok(kinds(t, lang).length > 1, `${lang} has colours`);
}
assert.deepStrictEqual(kinds('a / b / c', 'js').filter((x) => x.startsWith('r:')), [], 'a division is no regular expression');
assert.ok(kinds('x = /a\\/b/g', 'js').includes('r:/a\\/b/g'));
assert.deepStrictEqual(kinds('{"a":"a"}', 'json').slice(1, 4), ['a:"a"', 'p::', 's:"a"'], 'a name is told from a value');
assert.ok(C.html('.a { color: #ff8800 }', 'css').includes('tk-hex" style="--c:#ff8800"') && !C.html('#ff8800 { color: red }', 'css').includes('tk-hex'), 'a colour shows itself, an id does not');

// Names and files.
assert.deepStrictEqual(['JavaScript', 'server.js', 'language-py', 'Dockerfile', '.env.local', 'a/b/c.yml', 'C++', 'nope', '', null].map(C.langOf), ['js', 'js', 'python', 'docker', 'env', 'yaml', 'cpp', '', '', '']);
const i = C.infoOf('js title="a b.js" {3,5-7} +9 -8,10 lines start=40 wrap max=20 lint "A caption"');
assert.deepStrictEqual([i.id, i.title, [...i.lit], [...i.add], [...i.del], i.lines, i.start, i.wrap, i.max, i.lint, i.caption], ['js', 'a b.js', [3, 5, 6, 7], [9], [8, 10], true, 40, true, 20, true, 'A caption']);
assert.deepStrictEqual([C.infoOf('server.js').id, C.infoOf('server.js').title, C.infoOf('{1-999999999}').lit.size <= 5001], ['js', 'server.js', true]);

// A block: markup stays text, notes stand under their line and are not in the code.
const evil = C.block('let a = "<img src=x onerror=alert(1)>"; // [!error "<img" <b>no</b>]\nb(); // [!+]\nc(); # [!-]\nd // [!note]', 'js title="<script>" "<i>cap</i>"');
assert.ok(!/<(img|script|b>no|i>cap)/.test(evil), evil);
assert.ok(evil.includes('<u class="ovcd-sq is-error"><span class="tk-s">&lt;img</span></u>') && evil.includes('&lt;b&gt;no&lt;/b&gt;') && !evil.includes('[!'));
assert.ok(/ovcd-l is-add" data-n="2"/.test(evil) && /ovcd-l is-del" data-n="3"/.test(evil) && /ovcd-l has-note" data-n="4"/.test(evil));
assert.strictEqual((evil.match(/class="ovcd-note /g) || []).length, 1, 'a mark without words says nothing');
assert.ok(C.block('a\nb\nc\nd', 'text max=3').includes('Show all 4 lines') && C.block('$ ls\na', 'console').includes('is-term') && C.block('{"a":1,}', 'json lint').includes('No comma after the last one'));
assert.ok(C.block('x', { lang: 'js', title: 'a.js', lit: [1] }).includes('is-lit'), 'an object says the same');
assert.ok(!/class="[^"]*undefined|NaN/.test(C.block('', '') + C.block(null, null) + C.block('x', 'js start=abc max=0 {9-1}')));

// A terminal: what came back is words, whatever is in it, and the next command is a command again.
const term = C.block("$ npm test \\\n  --fast\n412 passed, don't \"worry\nuser@host:~$ ls -l\ntotal 3\nroot@h:/srv# id\nPS C:\\> dir\n> openvibe@1 test", 'console');
assert.ok(term.includes('>412 passed, don&#39;t &quot;worry</span>') && term.includes('>total 3</span>') && term.includes('>&gt; openvibe@1 test</span>') && (term.match(/tk-pr/g) || []).length === 4 && /tk-f">ls</.test(term), term);

// Mistakes, where they are.
const at = (t, l) => C.lint(t, l).map((e) => `${e.line}:${e.col} ${e.message}`);
assert.deepStrictEqual(at('{"a": 1,\n "b": [1 2]}', 'json'), ['2:10 A comma is missing before this']);
assert.deepStrictEqual(at("{'a': 1}", 'json'), ['1:2 JSON takes "double" quotes']);
assert.deepStrictEqual(at('{"a": tru}', 'json'), ['1:7 tru is not a value JSON knows']);
assert.deepStrictEqual(at('{"a": {"b": [1, 2, {"c": "x"}]}}', 'json'), []);
assert.deepStrictEqual(at('f(a, [1, 2);', 'js'), ['1:2 ( is never closed', '1:6 [ is never closed', '1:11 ) does not close the [ of line 1']);
assert.deepStrictEqual(at('const a = "x;\nb();', 'js'), ['1:11 This text has no closing quote']);
assert.deepStrictEqual(at('const s = "a) b"; // )\nif (/[)]/.test(s)) { go(`${f("}")}`); }', 'js'), [], 'brackets in words, comments and patterns do not count');
assert.deepStrictEqual(at('<div><b>x</div>', 'html'), ['1:7 <b> is never closed']);
assert.deepStrictEqual(at('<ul><li>a<li>b</ul><br><img src=x>', 'html'), [], 'what HTML closes by itself is no mistake');
assert.deepStrictEqual(at('a:\n\tb: 1', 'yaml'), ['2:1 YAML takes spaces here, never a tab']);

// Made to be slow: each costs its length.
const N = 150 * 1024;
for (const [lang, t] of [['js', '/*'.repeat(N / 2)], ['js', '`${'.repeat(N / 3)], ['js', '<a '.repeat(N / 3)], ['js', '('.repeat(N)], ['html', '<'.repeat(N)], ['html', '<a '.repeat(N / 3)], ['html', '&'.repeat(N)], ['html', '<style>'.repeat(N / 7)], ['css', 'a:'.repeat(N / 2)], ['css', `a{${' '.repeat(N)}b:c}`], ['css', `a{${'b '.repeat(N / 2)}:c}`],
    ['json', '['.repeat(N)], ['json', '"'.repeat(N)], ['bash', '$'.repeat(N)], ['bash', '-'.repeat(N)], ['yaml', ': '.repeat(N / 2)], ['yaml', '- '.repeat(N / 2)], ['markdown', '['.repeat(N)], ['markdown', '**'.repeat(N / 2)], ['markdown', '`'.repeat(N)], ['python', '"""'.repeat(N / 3)], ['rust', "'a".repeat(N / 2)], ['c', '#'.repeat(N)], ['http', 'A:'.repeat(N / 2)], ['nginx', 'a '.repeat(N / 2)], ['make', 'a '.repeat(N / 2)]]) {
    const from = Date.now(); C.tokens(t, lang); const ms = Date.now() - from; assert.ok(ms < 1500, `${lang} ${JSON.stringify(t.slice(0, 8))}… took ${ms} ms`);
    const f2 = Date.now(); C.block(t.slice(0, 20000), `${lang} lint`); assert.ok(Date.now() - f2 < 1500, `${lang} drawn and checked`);
}
assert.ok(C.block(`x ${'// [!note '.repeat(3000)}`, 'js').length > 0);
// How an editor makes a line a comment, from the same table as the colours.
assert.deepEqual(['js', 'server.py', 'sql', 'lua', 'yaml', 'bash', 'html', 'css', 'markdown', 'json', 'text', 'nope'].map(C.comment), ['//', '#', '--', '--', '#', '#', '<!-- -->', '/* */', '<!-- -->', '', '', '']);
// The words an editor offers while typing, from the same table as the colours.
assert.ok(C.words('js').includes('function') && C.words('js').includes('console') && C.words('sql').includes('select') && C.words('bash').includes('export'));
assert.deepEqual([C.words('json'), C.words('nope')], [[], []]);
console.log(`ov-code: ${Object.keys(SAMPLES).length} languages give back their text, markup stays text, notes, marks and mistakes stand where they belong, and nothing is slow`);
