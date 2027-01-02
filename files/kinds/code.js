'use strict';
// Source code and config: the language from the name, a #! line or what the first lines say.
const { num, size, clip } = require('../util');
const { body } = require('./text');

const BY_EXT = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', go: 'go', rs: 'rust',
    java: 'java', kt: 'kotlin', kts: 'kotlin', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', cs: 'csharp', php: 'php', swift: 'swift', m: 'objectivec',
    sh: 'shell', bash: 'shell', zsh: 'shell', fish: 'shell', ps1: 'powershell', bat: 'batch', cmd: 'batch', sql: 'sql', html: 'html', htm: 'html', xhtml: 'html',
    css: 'css', scss: 'scss', sass: 'scss', less: 'less', vue: 'vue', svelte: 'svelte', yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'ini',
    env: 'dotenv', properties: 'ini', lua: 'lua', r: 'r', pl: 'perl', pm: 'perl', dart: 'dart', scala: 'scala', ex: 'elixir', exs: 'elixir', erl: 'erlang',
    hs: 'haskell', clj: 'clojure', elm: 'elm', zig: 'zig', nim: 'nim', jl: 'julia', tf: 'hcl', hcl: 'hcl', nix: 'nix', graphql: 'graphql', gql: 'graphql',
    proto: 'protobuf', dockerfile: 'dockerfile', makefile: 'makefile', mk: 'makefile', cmake: 'cmake', gradle: 'groovy', groovy: 'groovy', vim: 'vim', asm: 'asm', s: 'asm',
    json5: 'json5', jsonc: 'json', tex: 'latex', xml: 'xml', xsl: 'xml', plist: 'xml', csproj: 'xml', svg: 'xml',
};
const BY_NAME = { dockerfile: 'dockerfile', makefile: 'makefile', '.env': 'dotenv', gemfile: 'ruby', rakefile: 'ruby', jenkinsfile: 'groovy', '.gitignore': 'ini', '.bashrc': 'shell', '.zshrc': 'shell' };
const SHEBANG = [[/python/, 'python'], [/node|deno|bun/, 'javascript'], [/\b(ba|z|k|da)?sh\b/, 'shell'], [/ruby/, 'ruby'], [/perl/, 'perl'], [/php/, 'php']];
const LOOKS = [
    [/^<\?php/, 'php'], [/^\s*<!doctype html|^\s*<html[\s>]/i, 'html'], [/^package [a-z]\w*\s*$[\s\S]*^func /m, 'go'], [/^\s*#include\s*[<"]/m, 'c'],
    [/^\s*(fn main\(\)|use std::|pub fn |impl )/m, 'rust'], [/^\s*(def \w+\(.*\):|import \w+$|from [\w.]+ import )/m, 'python'],
    [/^\s*(import .* from ['"]|export (default |const |function )|const \w+ = require\(|module\.exports\s*=)/m, 'javascript'],
    [/^\s*(public |private )?(class|interface) \w+( extends \w+)?( implements [\w, ]+)?\s*\{/m, 'java'],
    [/^\s*(SELECT|INSERT INTO|CREATE TABLE|UPDATE \w+ SET|WITH \w+ AS)\b/im, 'sql'], [/^\s*[.#]?[\w-]+\s*\{\s*[\w-]+\s*:/m, 'css'],
];
function langOf(p) {
    const base = String(p.name || '').split(/[\\/]/).pop().toLowerCase();
    if (BY_NAME[base]) return [BY_NAME[base], 0.65];
    if (base.startsWith('.env')) return ['dotenv', 0.65];
    if (BY_EXT[p.ext]) return [BY_EXT[p.ext], 0.6];
    const h = p.textHead();
    if (!h) return [null, 0];
    const bang = /^#![ \t]*(\S+)(?:[ \t]+(\S+))?/.exec(h);
    if (bang) for (const [re, lang] of SHEBANG) if (re.test(bang[2] || bang[1])) return [lang, 0.65];
    for (const [re, lang] of LOOKS) if (re.test(h)) return [lang, 0.55];
    return [null, 0];
}

module.exports = {
    kind: 'code',
    langOf,
    sniff: (p) => (p.text() !== null ? langOf(p)[1] : 0),
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const lang = langOf(p)[0] || 'text';
        const b = body(t, lang, ctx);
        return { kind: 'code', mime: 'text/plain', code: b.code, cut: b.cut,
            facts: [{ label: 'Language', value: NAMES[lang] || lang }, { label: 'Lines', value: num(b.lineCount) }, { label: 'Size', value: size(p.size) }],
            text: clip(t, ctx.limits.text) };
    },
};
const NAMES = { javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', csharp: 'C#', cpp: 'C++', php: 'PHP', html: 'HTML', css: 'CSS', sql: 'SQL', yaml: 'YAML', toml: 'TOML', xml: 'XML', json: 'JSON', json5: 'JSON5', dotenv: 'Env file', shell: 'Shell', ini: 'Settings (INI)', go: 'Go', rust: 'Rust', java: 'Java', ruby: 'Ruby', kotlin: 'Kotlin', swift: 'Swift' };
