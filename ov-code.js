/**
 * openvibe-shared/ov-code.js — code, coloured and explained the same way on every site (ask 170, 2027-01-02; the owner: "add even
 * more features like code/text editors and syntax highlighting … expand on this idea and be creative"). Ours, no library; the
 * same functions in Node (the colours come with the page) and in the browser. The look is ov-code.css; docs/code.md.
 *
 *   OVCode.block(text, info)     → a figure: the code with its language, title, lines, notes and marks. info is what stands
 *                                  after the fence: 'js title="server.js" {3,5-7} +9 -8 lines start=40 wrap max=20 lint "Caption"'
 *                                  or the same as an object ({ lang, title, lit: [3], add, del, focus, lines, start, wrap, max, lint, caption })
 *   OVCode.html(text, lang)      → the coloured code alone, escaped, for a <code>
 *   OVCode.inline(text, lang)    → <code class="ovcd-in"> in a sentence
 *   OVCode.tokens(text, lang)    → lines of [kind, text]
 *   OVCode.lint(text, lang)      → [{ line, col, end, level, message }]: JSON, brackets, quotes, HTML tags, YAML's tabs
 *   OVCode.langOf(name or file)  → a language's id or '' · OVCode.LANGS → { id: title }
 *   OVCode.comment(lang)         → how a line becomes a comment: '//', '#', '<!-- -->' … ('' when the language has none)
 *   OVCode.enhance(root)         → in a page: copy, wrap, links to lines, show all; colours a plain pre > code.language-…
 *
 * At a line's end, in a comment (taken out of what is shown and copied): [!note words] [!tip …] [!warn …] [!error "word" why]
 * [!lit] [!+] [!-] [!focus]. Every scan goes once through the text: a long or broken file costs its length, never more.
 */
(function (root) {
    'use strict';
    const doc = typeof document !== 'undefined' ? document : null;
    const MAX = 200 * 1024;      // longer code is shown plain
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const words = (s) => new Set(s.split(' '));
    const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

    // ── Languages ───────────────────────────────────────────────────────────────────────────────────────────
    const JSK = 'as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch throw try typeof var void while with yield';
    const C = (o) => Object.assign({ kind: 'c', line: ['//'], block: [['/*', '*/']], quotes: '"\'', lit: 'true false null', type: '', built: '' }, o);
    const SPEC = {
        js: C({ title: 'JavaScript', quotes: '"\'', tick: true, regex: true, jsx: true, key: JSK, lit: 'true false null undefined NaN Infinity this', built: 'console window document globalThis process module exports require Promise Map Set Math JSON Object Array String Number Boolean Date Error RegExp Symbol fetch' }),
        ts: C({ title: 'TypeScript', tick: true, regex: true, jsx: true, deco: '@', key: JSK + ' abstract declare enum implements interface is keyof namespace private protected public readonly satisfies type', lit: 'true false null undefined NaN this', type: 'string number boolean any unknown never void object bigint symbol', built: 'console window document process Promise Map Set Math JSON Object Array Record Partial Readonly fetch' }),
        json: { title: 'JSON', kind: 'json' },
        html: { title: 'HTML', kind: 'html' },
        css: { title: 'CSS', kind: 'css' },
        python: C({ title: 'Python', line: ['#'], block: [], triple: true, deco: '@', prefix: 'rbfuRBFU', key: 'and as assert async await break class continue def del elif else except finally for from global if import in is lambda match case nonlocal not or pass raise return try while with yield', lit: 'True False None self cls', built: 'print len range str int float bool dict list set tuple open super isinstance enumerate zip map filter sorted sum min max abs any all type input Exception ValueError TypeError' }),
        bash: { title: 'Shell', kind: 'shell' },
        sql: C({ title: 'SQL', line: ['--'], quotes: "'\"", nocase: true, doubled: true, key: 'add all alter and as asc begin between by case cast check column commit constraint create cross database default delete desc distinct drop else end except exists explain foreign from full function group having if in index inner insert intersect into is join key left like ilike limit not offset on or order outer over partition primary references returning right rollback select set table then to transaction trigger union unique update using values view when where with', lit: 'true false null', type: 'int integer bigint smallint serial text varchar char boolean date time timestamp timestamptz interval json jsonb uuid numeric decimal real bytea', built: 'count sum avg min max now coalesce nullif lower upper length extract date_trunc array_agg string_agg row_number' }),
        yaml: { title: 'YAML', kind: 'yaml' },
        toml: { title: 'TOML', kind: 'ini' },
        ini: { title: 'INI', kind: 'ini' },
        env: { title: '.env', kind: 'ini' },
        go: C({ title: 'Go', tick: 'raw', key: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var', lit: 'true false nil iota', type: 'string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 byte rune float32 float64 bool error any', built: 'make new len cap append copy delete panic recover print println close' }),
        rust: C({ title: 'Rust', quotes: '"', chars: true, deco: '#', macro: true, key: 'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return static struct super trait type unsafe use where while', lit: 'true false self Self None Some Ok Err', type: 'i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box' }),
        java: C({ title: 'Java', deco: '@', key: 'abstract assert break case catch class const continue default do else enum extends final finally for if implements import instanceof interface native new package private protected public record return static super switch synchronized this throw throws transient try var void volatile while', type: 'int long short byte char float double boolean String Integer Long Object List Map' }),
        kotlin: C({ title: 'Kotlin', deco: '@', key: 'as break by catch class companion constructor continue data do else enum finally for fun if import in init interface internal is lateinit object open override package private protected public return sealed suspend throw try typealias val var when while', lit: 'true false null this super it', type: 'Int Long String Boolean Double Float Unit Any List Map' }),
        swift: C({ title: 'Swift', quotes: '"', deco: '@', key: 'as associatedtype async await break case catch class continue default defer deinit do else enum extension fileprivate for func guard if import in init inout internal is let mutating open operator private protocol public repeat rethrows return static struct subscript switch throw throws try typealias var where while', lit: 'true false nil self Self super', type: 'Int String Bool Double Float Character Array Dictionary Set Any Void' }),
        c: C({ title: 'C', deco: '#', key: 'auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while', lit: 'NULL true false', type: 'int long short char float double void unsigned signed bool size_t uint8_t uint16_t uint32_t uint64_t int8_t int32_t int64_t FILE' }),
        cpp: C({ title: 'C++', deco: '#', key: 'auto break case catch class const constexpr continue co_await co_return co_yield concept default delete do else enum explicit export extern final for friend goto if inline mutable namespace new noexcept operator override private protected public requires return sizeof static struct switch template this throw try typedef typename union using virtual volatile while', lit: 'nullptr NULL true false', type: 'int long short char float double void unsigned signed bool size_t string vector map set unique_ptr shared_ptr', built: 'std cout cin endl' }),
        csharp: C({ title: 'C#', key: 'abstract as async await base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach get goto if implicit in init interface internal is lock namespace new operator out override params private protected public readonly record ref return sealed set sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using var virtual volatile when where while yield', type: 'int long short byte char float double decimal bool string object void dynamic Task List Dictionary' }),
        php: C({ title: 'PHP', line: ['//', '#'], dollar: true, key: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof interface match namespace new or print private protected public readonly require require_once return static switch throw trait try use var while xor yield', lit: 'true false null TRUE FALSE NULL', type: 'int float string bool void mixed iterable object' }),
        ruby: C({ title: 'Ruby', line: ['#'], block: [], symbols: true, key: 'alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return super then undef unless until when while yield require require_relative attr_accessor attr_reader include extend raise puts', lit: 'true false nil self' }),
        lua: C({ title: 'Lua', line: ['--'], block: [['--[[', ']]']], key: 'and break do else elseif end for function goto if in local not or repeat return then until while', lit: 'true false nil self', built: 'print pairs ipairs require table string math tostring tonumber type error pcall' }),
        graphql: C({ title: 'GraphQL', line: ['#'], block: [], deco: '@', dollar: true, key: 'query mutation subscription fragment on type input enum interface union scalar schema extend implements directive', type: 'String Int Float Boolean ID' }),
        nginx: { title: 'nginx', kind: 'nginx' },
        docker: { title: 'Dockerfile', kind: 'docker' },
        make: { title: 'Makefile', kind: 'make' },
        http: { title: 'HTTP', kind: 'http' },
        diff: { title: 'Changes', kind: 'diff' },
        markdown: { title: 'Markdown', kind: 'markdown' },
        text: { title: 'Text', kind: 'text' },
    };
    const ALIAS = { javascript: 'js', jsx: 'js', mjs: 'js', cjs: 'js', node: 'js', typescript: 'ts', tsx: 'ts', jsonc: 'json', json5: 'json', jsonl: 'json', webmanifest: 'json', xml: 'html', svg: 'html', htm: 'html', vue: 'html', svelte: 'html', rss: 'html',
        scss: 'css', less: 'css', sass: 'css', py: 'python', python3: 'python', sh: 'bash', shell: 'bash', zsh: 'bash', fish: 'bash', console: 'bash', terminal: 'bash', powershell: 'bash', ps1: 'bash', bat: 'bash', cmd: 'bash', postgres: 'sql', postgresql: 'sql', mysql: 'sql', sqlite: 'sql', psql: 'sql',
        yml: 'yaml', conf: 'ini', cfg: 'ini', properties: 'ini', service: 'ini', dotenv: 'env', golang: 'go', rs: 'rust', kt: 'kotlin', h: 'c', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', 'c++': 'cpp', cs: 'csharp', 'c#': 'csharp', rb: 'ruby', gql: 'graphql', dockerfile: 'docker', containerfile: 'docker', makefile: 'make', mk: 'make', patch: 'diff', md: 'markdown', mdx: 'markdown', txt: 'text', plain: 'text', plaintext: 'text', log: 'text', none: 'text' };
    const LANGS = Object.freeze(Object.fromEntries(Object.entries(SPEC).map(([k, v]) => [k, v.title])));
    function langOf(name) {
        let s = String(name || '').trim().toLowerCase().replace(/^language-/, '');
        if (!s || s.length > 200) return '';
        s = s.split(/[\\/]/).pop();
        if (own(SPEC, s)) return s;
        if (own(ALIAS, s)) return ALIAS[s];
        if (/^\.env(\.|$)/.test(s)) return 'env';
        const e = s.slice(s.lastIndexOf('.') + 1);
        return own(SPEC, e) ? e : own(ALIAS, e) ? ALIAS[e] : '';
    }

    // ── Scanning: one pass, a list of [kind, text]. Kinds: k word of the language, t type, f function, s string, e escape or ${…},
    //    n number, c comment, b built in, a key or attribute, g tag, v variable, r regular expression, m decorator, p sign, '' plain ──
    const isWord = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c > 127;
    const isDigit = (c) => c >= 48 && c <= 57;
    function out() { const o = []; o.add = (k, s) => { if (!s) return; const l = o[o.length - 1]; if (l && l[0] === k) l[1] += s; else o.push([k, s]); }; return o; }
    const upTo = (s, mark, from) => { const i = s.indexOf(mark, from); return i < 0 ? s.length : i + mark.length; };
    const lineEnd = (s, i) => { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; };
    // A quoted text from i to its closing quote, or to the line's end when it has none: escapes are their own kind.
    function quoted(s, i, o, { many = false, doubled = false, raw = false, kind = 's', interp = null } = {}) {
        const q = s[i], n = s.length; let j = i + 1, from = i;
        while (j < n) {
            const c = s[j];
            if (c === '\\' && !raw) { o.add(kind, s.slice(from, j)); const e = s[j + 1] === 'u' && s[j + 2] === '{' ? Math.min(n, upTo(s, '}', j)) : j + (s[j + 1] === 'u' ? 6 : s[j + 1] === 'x' ? 4 : 2); o.add('e', s.slice(j, e)); j = Math.min(n, e); from = j; continue; }
            if (interp && c === '$' && s[j + 1] === '{') { o.add(kind, s.slice(from, j)); j = interp(j); from = j; continue; }
            if (c === q) { if (doubled && s[j + 1] === q) { j += 2; continue; } j++; o.add(kind, s.slice(from, j)); return j; }
            if (c === '\n' && !many) break;
            j++;
        }
        o.add(kind, s.slice(from, Math.min(j, n)));
        return Math.min(j, n);
    }
    function number(s, i) {
        let j = i; const n = s.length;
        if (s[i] === '0' && /[xXbBoO]/.test(s[i + 1] || '')) { j += 2; while (j < n && (isWord(s.charCodeAt(j)))) j++; return j; }
        while (j < n) { const c = s.charCodeAt(j); if (isDigit(c) || c === 95) j++; else if (c === 46 && isDigit(s.charCodeAt(j + 1))) j++; else if ((c === 101 || c === 69) && /[-+\d]/.test(s[j + 1] || '')) j += 2; else break; }
        while (j < n && isWord(s.charCodeAt(j))) j++;     // 10px, 3n, 5u32
        return j;
    }

    // Where the { at i closes, past quotes and past texts in `…` that hold ${…} of their own.
    function closes(s, i) {
        const in_ = ['{']; let k = i + 1; const n = s.length;
        for (; k < n; k++) {
            const c = s[k];
            if (in_[in_.length - 1] === '`') { if (c === '\\') k++; else if (c === '`') in_.pop(); else if (c === '$' && s[k + 1] === '{') { in_.push('{'); k++; } continue; }
            if (c === '{') in_.push('{'); else if (c === '}') { in_.pop(); if (!in_.length) return k; } else if (c === '`') in_.push('`');
            else if (c === '"' || c === "'") { let e = k + 1; while (e < n && s[e] !== c && s[e] !== '\n') e += s[e] === '\\' ? 2 : 1; if (s[e] === c) k = e; }
        }
        return n;
    }
    function clike(s, L, depth) {
        const o = out(), n = s.length;
        const has = L.sets || (L.sets = { key: words(L.key || ''), lit: words(L.lit || ''), type: words(L.type || ''), built: words(L.built || '') });
        const low = L.nocase ? (w) => w.toLowerCase() : (w) => w;
        let i = 0, last = '', lastKind = '';      // the last sign or word that counts: is a / a division or a regular expression?
        const note = (k, t) => { last = t; lastKind = k; };
        while (i < n) {
            const ch = s[i], c = s.charCodeAt(i);
            if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r') { let j = i + 1; while (j < n && /\s/.test(s[j])) j++; o.add('', s.slice(i, j)); i = j; continue; }
            const ln = L.line.find((m) => s.startsWith(m, i));
            const bl = L.block.find((m) => s.startsWith(m[0], i));
            if (bl) { const j = upTo(s, bl[1], i + bl[0].length); o.add('c', s.slice(i, j)); i = j; continue; }
            if (ln) { const j = lineEnd(s, i); o.add('c', s.slice(i, j)); i = j; continue; }
            if (L.triple && (s.startsWith('"""', i) || s.startsWith("'''", i))) { const j = upTo(s, s.slice(i, i + 3), i + 3); o.add('s', s.slice(i, j)); i = j; note('s', ''); continue; }
            if (L.quotes.includes(ch)) { i = quoted(s, i, o, { doubled: L.doubled }); note('s', ''); continue; }
            if (L.tick && ch === '`') {
                i = quoted(s, i, o, { many: true, raw: L.tick === 'raw', interp: L.tick === 'raw' ? null : (j) => {
                    const k = closes(s, j + 1);
                    o.add('e', '${'); if (depth < 4) for (const t of clike(s.slice(j + 2, k), L, depth + 1)) o.add(t[0], t[1]); else o.add('', s.slice(j + 2, k));
                    if (k < n) o.add('e', s[k]); return Math.min(n, k + 1);
                } }); note('s', ''); continue;
            }
            if (L.chars && ch === "'" ) { const m = /^'(?:\\.[^']{0,8}|[^'\\\n])'/.exec(s.slice(i, i + 14)); if (m) { o.add('s', m[0]); i += m[0].length; note('s', ''); continue; } const t = /^'[a-z_]\w{0,40}/.exec(s.slice(i, i + 42)); if (t) { o.add('m', t[0]); i += t[0].length; continue; } }
            if (isDigit(c)) { const j = number(s, i); o.add('n', s.slice(i, j)); i = j; note('n', ''); continue; }
            if (L.dollar && ch === '$' && isWord(s.charCodeAt(i + 1))) { let j = i + 1; while (j < n && isWord(s.charCodeAt(j))) j++; o.add('v', s.slice(i, j)); i = j; note('v', ''); continue; }
            if (L.symbols && ch === ':' && isWord(s.charCodeAt(i + 1)) && last !== ':') { let j = i + 1; while (j < n && isWord(s.charCodeAt(j))) j++; o.add('b', s.slice(i, j)); i = j; continue; }
            if (L.deco && ch === L.deco && (L.deco !== '#' ? isWord(s.charCodeAt(i + 1)) : (L.title === 'Rust' ? /[[!]/.test(s[i + 1] || '') : /^#\s*\w/.test(s.slice(i, i + 24)) && /(^|\n)\s*$/.test(s.slice(Math.max(0, i - 40), i))))) {
                let j = i + 1;
                if (L.title === 'Rust') { let d = 0; for (; j < n; j++) { if (s[j] === '[') d++; else if (s[j] === ']' && --d === 0) { j++; break; } else if (s[j] === '\n' && !d) break; } } else if (L.deco === '#') { while (j < n && /[ \t]/.test(s[j])) j++; while (j < n && isWord(s.charCodeAt(j))) j++; } else while (j < n && (isWord(s.charCodeAt(j)) || s[j] === '.')) j++;
                o.add('m', s.slice(i, j)); i = j; continue;
            }
            if (isWord(c) || ch === '$') {
                let j = i + 1; while (j < n && (isWord(s.charCodeAt(j)) || s[j] === '$')) j++;
                const w = s.slice(i, j), lw = low(w);
                if (L.prefix && w.length <= 2 && (s[j] === '"' || s[j] === "'") && [...w].every((x) => L.prefix.includes(x))) { o.add('m', w); i = j; continue; }
                let k = j; while (k < n && (s[k] === ' ' || s[k] === '\t')) k++;
                let kind = '';
                if (last === '.' && lastKind === 'p') kind = s[k] === '(' ? 'f' : 'a';
                else if (has.key.has(lw)) kind = 'k';
                else if (has.lit.has(lw)) kind = 'b';
                else if (has.type.has(lw)) kind = 't';
                else if (L.macro && s[j] === '!') { kind = 'f'; j++; }
                else if (s[k] === '(') kind = 'f';
                else if (has.built.has(lw)) kind = 'b';
                else if (s[k] === ':' && s[k + 1] !== ':' && (last === '{' || last === ',') ) kind = 'a';
                else if (/^[A-Z][a-z]/.test(w)) kind = 't';
                o.add(kind, s.slice(i, j)); i = j; note(kind === 'k' ? 'k' : 'w', w); continue;
            }
            if (L.regex && ch === '/' && (lastKind === '' || lastKind === 'k' || (lastKind === 'p' && last !== ')' && last !== ']' && last !== '}'))) {
                let j = i + 1, set = false; for (; j < n && s[j] !== '\n'; j++) { if (s[j] === '\\') j++; else if (s[j] === '[') set = true; else if (s[j] === ']') set = false; else if (s[j] === '/' && !set) break; }
                if (s[j] === '/') { j++; while (j < n && isWord(s.charCodeAt(j))) j++; o.add('r', s.slice(i, j)); i = j; note('r', ''); continue; }
            }
            if (L.jsx && ch === '<' && (lastKind === '' || lastKind === 'k' || (lastKind === 'p' && !/[)\]]/.test(last))) && /^<\/?[A-Za-z>]/.test(s.slice(i, i + 3))) {
                let j = i + 1; if (s[j] === '/') j++; while (j < n && (isWord(s.charCodeAt(j)) || s[j] === '.' || s[j] === '-')) j++;
                o.add('p', s.slice(i, s[i + 1] === '/' ? i + 2 : i + 1)); o.add('g', s.slice(s[i + 1] === '/' ? i + 2 : i + 1, j)); i = j; note('g', ''); continue;
            }
            o.add('p', ch); note('p', ch); i++;
        }
        return o;
    }

    function json(s) {
        const o = out(), n = s.length; let i = 0;
        while (i < n) {
            const ch = s[i];
            if (ch === '"') { const at = o.length, t = out(); const j = quoted(s, i, t); let k = j; while (k < n && /\s/.test(s[k])) k++; void at; const key = s[k] === ':'; for (const x of t) o.add(key && x[0] === 's' ? 'a' : x[0], x[1]); i = j; continue; }
            if (s.startsWith('//', i)) { const j = lineEnd(s, i); o.add('c', s.slice(i, j)); i = j; continue; }
            if (s.startsWith('/*', i)) { const j = upTo(s, '*/', i + 2); o.add('c', s.slice(i, j)); i = j; continue; }
            if (isDigit(s.charCodeAt(i)) || (ch === '-' && isDigit(s.charCodeAt(i + 1)))) { const j = number(s, ch === '-' ? i + 1 : i); o.add('n', s.slice(i, j)); i = j; continue; }
            if (isWord(s.charCodeAt(i))) { let j = i; while (j < n && isWord(s.charCodeAt(j))) j++; const w = s.slice(i, j); o.add(/^(true|false|null)$/.test(w) ? 'b' : '', w); i = j; continue; }
            o.add(/\s/.test(ch) ? '' : 'p', ch); i++;
        }
        return o;
    }

    function html(s, depth) {
        const o = out(), n = s.length; let i = 0;
        while (i < n) {
            const lt = s.indexOf('<', i);
            if (lt !== i) {
                const e = lt < 0 ? n : lt; let from = i;
                for (let a = s.indexOf('&', i); a >= 0 && a < e; a = s.indexOf('&', a + 1)) { const m = /^&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z]\w{1,30});/i.exec(s.slice(a, a + 34)); if (m) { o.add('', s.slice(from, a)); o.add('e', m[0]); from = a + m[0].length; a = from - 1; } }
                o.add('', s.slice(from, e)); i = e; continue;
            }
            if (s.startsWith('<!--', i)) { const j = upTo(s, '-->', i + 4); o.add('c', s.slice(i, j)); i = j; continue; }
            if (s.startsWith('<![CDATA[', i)) { const j = upTo(s, ']]>', i); o.add('s', s.slice(i, j)); i = j; continue; }
            if (/^<[!?]/.test(s.slice(i, i + 2))) { const j = upTo(s, '>', i); o.add('m', s.slice(i, j)); i = j; continue; }
            if (!/^<\/?[A-Za-z]/.test(s.slice(i, i + 3))) { o.add('', '<'); i++; continue; }
            let j = i + 1; if (s[j] === '/') j++;
            o.add('p', s.slice(i, j)); let k = j; while (k < n && /[\w:.-]/.test(s[k])) k++;
            const tag = s.slice(j, k).toLowerCase(), close = s[i + 1] === '/'; o.add('g', s.slice(j, k)); j = k;
            while (j < n && s[j] !== '>') {
                const c = s[j];
                if (c === '"' || c === "'") { const e = upTo(s, c, j + 1); o.add('s', s.slice(j, e)); j = e; continue; }
                if (/[\w:@.#*-]/.test(c)) { let e = j; while (e < n && /[\w:@.#*-]/.test(s[e])) e++; o.add('a', s.slice(j, e)); j = e; continue; }
                if (c === '<') break;
                o.add(/\s/.test(c) ? '' : 'p', c); j++;
            }
            const selfClosed = s[j - 1] === '/';
            if (s[j] === '>') { o.add('p', '>'); j++; }
            i = j;
            if (!close && !selfClosed && (tag === 'script' || tag === 'style') && depth < 2) {
                const at = s.toLowerCase().indexOf('</' + tag, i), e = at < 0 ? n : at, body = s.slice(i, e);
                for (const t of tag === 'style' ? css(body) : clike(body, SPEC.js, 0)) o.add(t[0], t[1]);
                i = e;
            }
        }
        return o;
    }

    function css(s) {
        const o = out(), n = s.length; let i = 0, deep = 0, value = false;
        while (i < n) {
            const ch = s[i];
            if (s.startsWith('/*', i)) { const j = upTo(s, '*/', i + 2); o.add('c', s.slice(i, j)); i = j; continue; }
            if (s.startsWith('//', i) && s[i - 1] !== ':') { const j = lineEnd(s, i); o.add('c', s.slice(i, j)); i = j; continue; }
            if (ch === '"' || ch === "'") { i = quoted(s, i, o); continue; }
            if (ch === '{') { deep++; value = false; o.add('p', ch); i++; continue; }
            if (ch === '}') { deep = Math.max(0, deep - 1); value = false; o.add('p', ch); i++; continue; }
            if (ch === ';') { value = false; o.add('p', ch); i++; continue; }
            if (ch === '@') { let j = i + 1; while (j < n && /[\w-]/.test(s[j])) j++; o.add('k', s.slice(i, j)); i = j; continue; }
            if (ch === '#' && /^#[0-9a-fA-F]{3,8}(?![\w-])/.test(s.slice(i, i + 10)) && (value || !deep)) { const m = /^#[0-9a-fA-F]+/.exec(s.slice(i, i + 10)); o.add(value ? 'n' : 'g', m[0]); i += m[0].length; continue; }
            if (/[\w-]/.test(ch) || s.charCodeAt(i) > 127) {
                let j = i; while (j < n && (/[\w%-]/.test(s[j]) || (s[j] === '.' && isDigit(s.charCodeAt(j + 1)) && /[\d-]/.test(s[j - 1] || '')) || s.charCodeAt(j) > 127)) j++;
                const w = s.slice(i, j); let k = j; while (k < n && s[k] === ' ') k++;
                if (w.startsWith('--')) o.add('v', w); else if (/^-?\.?\d/.test(w)) o.add('n', w);
                else if (s[j] === '(') o.add('f', w);
                else if (!value && deep && s[k] === ':' && s[k + 1] !== ':' && /[;{}]|^$/.test(lastSign(s, i))) { o.add('a', w); }
                else o.add(value ? '' : 'g', w);
                i = j; continue;
            }
            if (ch === ':' && deep && /[;{}]|^$/.test(lastSign(s, wordStart(s, i)))) value = true;
            if (!value && (ch === '.' || ch === '#' || ch === '&' || ch === '*')) { o.add('g', ch); i++; continue; }
            o.add(/\s/.test(ch) ? '' : 'p', ch); i++;
        }
        return o;
    }
    const lastSign = (s, i) => { let j = i - 1, steps = 0; while (j >= 0 && /\s/.test(s[j]) && steps++ < 400) j--; if (j >= 1 && s[j] === '/' && s[j - 1] === '*') return ';'; return j < 0 ? '' : s[j]; };
    const wordStart = (s, i) => { let j = i; while (j > 0 && /[ \t]/.test(s[j - 1])) j--; while (j > 0 && /[\w-]/.test(s[j - 1])) j--; return j; };

    const SHELL = words('if then else elif fi for in do done while until case esac function return exit export local set unset source alias shift break continue trap eval exec time');
    // $ and %, root's # after a name (a # alone is a comment), PowerShell's and Windows' >. A > alone is what npm prints, no prompt.
    const PROMPT = /^(\s*)((?:[\w.-]{1,40}@[\w.-]{1,60}[:\w~/.-]{0,80})?[$%]|[\w.-]{1,40}@[\w.-]{1,60}[:\w~/.-]{0,80}[#>]|PS [^>]{0,80}>|[A-Z]:\\[^>]{0,80}>) /;
    function shell(s) {
        const o = out();
        each(s, (l, nl) => {
            let i = 0, first = true; const n = l.length;
            const pr = PROMPT.exec(l.slice(0, 220));
            if (pr) { o.add('', pr[1]); o.add('pr', pr[2] + ' '); i = pr[0].length; }
            while (i < n) {
                const ch = l[i];
                if (ch === '#' && (i === 0 || /\s/.test(l[i - 1]))) { o.add('c', l.slice(i)); i = n; break; }
                if (ch === "'") { const j = upTo(l, "'", i + 1); o.add('s', l.slice(i, j)); i = j; first = false; continue; }
                if (ch === '"') { i = quoted(l, i, o); first = false; continue; }
                if (ch === '$') { const m = /^\$(?:\{[^}]{0,80}\}|\w{1,80}|[?#@*!$-])/.exec(l.slice(i, i + 90)); if (m) { o.add('v', m[0]); i += m[0].length; first = false; continue; } }
                if (/\s/.test(ch)) { o.add('', ch); i++; continue; }
                if (/[|&;(]/.test(ch)) { o.add('p', ch); i++; first = true; continue; }
                if (/[<>)\\]/.test(ch)) { o.add('p', ch); i++; continue; }
                let j = i; while (j < n && !/[\s|&;()<>"'$]/.test(l[j])) j++; if (j === i) j++;
                const w = l.slice(i, j);
                if (/^--?[\w-]+/.test(w)) { const e = w.indexOf('='); o.add('a', e < 0 ? w : w.slice(0, e + 1)); if (e >= 0) o.add('s', w.slice(e + 1)); }
                else if (SHELL.has(w)) { o.add('k', w); first = /^(then|do|else|if|while|until|time|exec)$/.test(w); i = j; continue; }
                else if (first && /^[A-Za-z_]\w*=/.test(w)) { const e = w.indexOf('='); o.add('v', w.slice(0, e)); o.add('p', '='); o.add('s', w.slice(e + 1)); i = j; continue; }
                else if (first) o.add('f', w);
                else if (/^\d+(\.\d+)?$/.test(w)) o.add('n', w);
                else if (/^(https?:\/\/|[~.]?\/)/.test(w)) o.add('s', w);
                else o.add('', w);
                first = false; i = j;
            }
            o.add('', nl);
        });
        return o;
    }
    function each(s, fn) { let i = 0; const n = s.length; while (i < n) { const e = lineEnd(s, i); fn(s.slice(i, e), e < n ? '\n' : ''); i = e + 1; } }

    function scalar(o, v) {
        const t = v.trim(), at = v.indexOf(t); o.add('', v.slice(0, at));
        const c = /\s#/.exec(v.slice(at)), cut = c && t[0] !== '"' && t[0] !== "'" ? c.index + 1 : t.length, w = v.slice(at, at + cut), rest = v.slice(at + cut);
        const body = w.replace(/\s+$/, '');
        if (/^["']/.test(body)) { const j = quoted(body, 0, o, { doubled: body[0] === "'", raw: body[0] === "'" }); scalarRest(o, body.slice(j)); }
        else if (/^[-+]?(\d[\d_,.]*|0x[\da-f]+)([a-z%]{0,3})$/i.test(body)) o.add('n', body);
        else if (/^(true|false|null|yes|no|on|off|~)$/i.test(body)) o.add('b', body);
        else if (/^[&*!][\w!./-]*/.test(body)) { const m = /^[&*!][\w!./-]*/.exec(body)[0]; o.add('m', m); o.add('s', body.slice(m.length)); }
        else if (/^[|>][+-]?\d?$/.test(body)) o.add('p', body);
        else if (/^[[{]/.test(body)) for (const x of json(body)) o.add(x[0], x[1]);
        else o.add('s', body);
        o.add('', w.slice(body.length)); if (rest.trim()[0] === '#') o.add('c', rest); else o.add('', rest);
    }
    const scalarRest = (o, r) => o.add(/^\s*#/.test(r) ? 'c' : '', r);
    function yaml(s) {
        const o = out();
        each(s, (l, nl) => {
            const c = /^(\s*)(#.*)$/.exec(l); if (c) { o.add('', c[1]); o.add('c', c[2]); o.add('', nl); return; }
            if (/^(---|\.\.\.)\s*$/.test(l)) { o.add('m', l); o.add('', nl); return; }
            let i = 0; const d = /^(\s*)((?:- )+|-$)/.exec(l); if (d) { o.add('', d[1]); o.add('p', d[2]); i = d[0].length; } else { const w = /^\s*/.exec(l)[0]; o.add('', w); i = w.length; }
            const r = l.slice(i), colon = keyEnd(r);
            if (colon > 0) { o.add('a', r.slice(0, colon)); o.add('p', ':'); scalar(o, r.slice(colon + 1)); } else scalar(o, r);
            o.add('', nl);
        });
        return o;
    }
    const keyEnd = (r) => { if (/^["']/.test(r)) { const e = upTo(r, r[0], 1); return r[e] === ':' ? e : -1; } if (/^[[{&*!|>]/.test(r)) return -1; for (let i = 0; i < r.length && i < 200; i++) { if (r[i] === '#' && /\s/.test(r[i - 1] || '')) return -1; if (r[i] === ':' && (i + 1 === r.length || /\s/.test(r[i + 1]))) return i; } return -1; };
    function ini(s) {
        const o = out();
        each(s, (l, nl) => {
            const t = l.trim();
            if (/^[#;]/.test(t)) o.add('c', l); else if (/^\[.*\]$/.test(t)) o.add('k', l);
            else { const e = l.indexOf('='); if (e < 0) o.add('', l); else { const ex = /^\s*export\s+/.exec(l); if (ex) o.add('k', ex[0]); o.add('a', l.slice(ex ? ex[0].length : 0, e)); o.add('p', '='); scalar(o, l.slice(e + 1)); } }
            o.add('', nl);
        });
        return o;
    }
    function nginx(s) {
        const o = out(), n = s.length; let i = 0, first = true;
        while (i < n) {
            const ch = s[i];
            if (ch === '#') { const j = lineEnd(s, i); o.add('c', s.slice(i, j)); i = j; continue; }
            if (ch === '"' || ch === "'") { i = quoted(s, i, o); first = false; continue; }
            if (/[;{}]/.test(ch)) { o.add('p', ch); i++; first = true; continue; }
            if (/\s/.test(ch)) { o.add('', ch); i++; continue; }
            let j = i; while (j < n && !/[\s;{}"']/.test(s[j])) j++; if (j === i) j++;
            const w = s.slice(i, j); if (first) o.add('k', w); else if (/^\$/.test(w)) o.add('v', w); else if (/^\d[\w.]*$/.test(w)) o.add('n', w); else if (/^(on|off)$/.test(w)) o.add('b', w); else o.add('s', w);
            first = false; i = j;
        }
        return o;
    }
    function lines(fn) { return (s) => { const o = out(); each(s, (l, nl) => { fn(l, o); o.add('', nl); }); return o; }; }
    const docker = lines((l, o) => {
        if (/^\s*#/.test(l)) { o.add('c', l); return; }
        const m = /^(\s*)([A-Z]+)(\s+|$)/.exec(l); if (!m) { for (const t of shell(l)) o.add(t[0], t[1]); return; }
        o.add('', m[1]); o.add('k', m[2]); o.add('', m[3]); for (const t of shell(l.slice(m[0].length))) o.add(t[0] === 'f' && m[2] !== 'RUN' && m[2] !== 'CMD' ? 's' : t[0], t[1]);
    });
    const make = lines((l, o) => {
        if (/^\s*#/.test(l)) o.add('c', l); else if (/^\t/.test(l)) { for (const t of shell(l)) o.add(t[0], t[1]); }
        else { const t = /^([\w.%/$()-]+)(\s*:)(?!=)(.*)$/.exec(l), v = /^([\w.-]+)(\s*[:?+]?=)(.*)$/.exec(l); if (t) { o.add('f', t[1]); o.add('p', t[2]); o.add('', t[3]); } else if (v) { o.add('v', v[1]); o.add('p', v[2]); o.add('s', v[3]); } else o.add('', l); }
    });
    function http(s) {
        const o = out(); let head = true, first = true, at = 0;
        each(s, (l, nl) => {
            if (!head) return;
            at += l.length + nl.length;
            if (first) { first = false; const q = /^([A-Z]{3,10})(\s+)(\S+)(.*)$/.exec(l), a = /^(HTTP\/[\d.]+|)(\s*)(\d{3})(.*)$/.exec(l); if (q) { o.add('k', q[1]); o.add('', q[2]); o.add('s', q[3]); o.add('c', q[4]); } else if (a) { o.add('k', a[1]); o.add('', a[2]); o.add(+a[3] < 400 ? 'ok' : 'bad', a[3] + a[4]); } else o.add('', l); }
            else if (!l.trim()) { head = false; o.add('', l); } else { const c = l.indexOf(':'); if (c < 0) o.add('', l); else { o.add('a', l.slice(0, c)); o.add('p', ':'); o.add('s', l.slice(c + 1)); } }
            o.add('', nl);
        });
        const body = s.slice(at); if (body) for (const t of /^\s*[[{]/.test(body) ? json(body) : /^\s*</.test(body) ? html(body, 0) : [['', body]]) o.add(t[0], t[1]);
        return o;
    }
    const diff = lines((l, o) => o.add(/^(\+\+\+|---|diff |index |@@)/.test(l) ? 'm' : l[0] === '+' ? 'i' : l[0] === '-' ? 'd' : '', l));
    const inlineMd = (l, o) => { let i = 0; const n = l.length; while (i < n) { const ch = l[i]; if (ch === '`') { const j = upTo(l, '`', i + 1); o.add('s', l.slice(i, j)); i = j; continue; } if (ch === '[') { const m = /^\[[^\]\n]{0,300}\]\([^)\s]{0,600}\)/.exec(l.slice(i, i + 920)); if (m) { const e = m[0].indexOf(']('); o.add('a', m[0].slice(0, e + 1)); o.add('s', m[0].slice(e + 1)); i += m[0].length; continue; } } if (ch === '*' && l[i + 1] === '*') { const e = l.indexOf('**', i + 2); if (e > 0) { o.add('k', l.slice(i, e + 2)); i = e + 2; continue; } } let j = i + 1; while (j < n && !/[`[*]/.test(l[j])) j++; o.add('', l.slice(i, j)); i = j; } };
    function markdown(s, depth) {
        const o = out(); let fence = '', lang = '', body = [];
        const flush = () => { if (!body.length) return; const t = body.join(''); body = []; for (const x of depth < 1 && lang ? scan(t, lang, depth + 1) : [['s', t]]) o.add(x[0], x[1]); };
        each(s, (l, nl) => {
            const f = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/.exec(l);
            if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2]) { flush(); o.add('p', l); o.add('', nl); fence = ''; } else body.push(l + nl); return; }
            if (f) { fence = f[1]; lang = langOf(f[2]); o.add('p', l.slice(0, l.indexOf(f[1]) + f[1].length)); o.add('m', l.slice(l.indexOf(f[1]) + f[1].length)); o.add('', nl); return; }
            if (/^\s{0,3}#{1,6}\s/.test(l)) o.add('k', l); else if (/^\s*>/.test(l)) o.add('c', l); else if (/^:::/.test(l)) o.add('m', l);
            else { const m = /^(\s*(?:[-*+]|\d{1,9}[.)])\s)(.*)$/.exec(l); if (m) { o.add('p', m[1]); inlineMd(m[2], o); } else inlineMd(l, o); }
            o.add('', nl);
        });
        flush();
        return o;
    }
    function scan(s, lang, depth = 0) {
        const L = SPEC[lang] || SPEC.text;
        if (s.length > MAX) return [['', s]];
        try {
            switch (L.kind) {
                case 'c': return clike(s, L, 0); case 'json': return json(s); case 'html': return html(s, 0); case 'css': return css(s); case 'shell': return shell(s);
                case 'yaml': return yaml(s); case 'ini': return ini(s); case 'nginx': return nginx(s); case 'docker': return docker(s); case 'make': return make(s);
                case 'http': return http(s); case 'diff': return diff(s); case 'markdown': return markdown(s, depth); default: return [['', s]];
            }
        } catch { return [['', s]]; }      // never a page without its code
    }
    function tokens(text, name) {
        const s = String(text == null ? '' : text).replace(/\r\n?/g, '\n'), rows = [[]];
        for (const [k, t] of scan(s, langOf(name) || 'text')) { const p = t.split('\n'); for (let i = 0; i < p.length; i++) { if (i) rows.push([]); if (p[i]) rows[rows.length - 1].push([k, p[i]]); } }
        return rows;
    }
    // A colour in the code shows itself: a small square before #ff8800, rgb(…) is left as it is.
    const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
    const span = ([k, t]) => (!k ? esc(t) : HEX.test(t) && k === 'n' ? `<span class="tk-n tk-hex" style="--c:${t}">${esc(t)}</span>` : `<span class="tk-${k}">${esc(t)}</span>`);
    const htmlOf = (text, lang) => tokens(text, lang).map((r) => r.map(span).join('')).join('\n');
    const inline = (text, lang) => `<code class="ovcd-in"${langOf(lang) ? ` data-lang="${langOf(lang)}"` : ''}>${htmlOf(text, lang)}</code>`;

    // ── Mistakes it can find without running anything ───────────────────────────────────────────────────────
    const place = (s, at) => { const b = s.slice(0, at), line = b.split('\n').length; return { line, col: at - b.lastIndexOf('\n') }; };
    function lint(text, name) {
        const s = String(text || '').replace(/\r\n?/g, '\n'), lang = langOf(name), found = [];
        if (!lang || lang === 'text' || s.length > MAX) return found;
        const say = (at, len, level, message) => { if (found.length < 20) { const p = place(s, at); found.push({ line: p.line, col: p.col, end: p.col + Math.max(1, len), level, message }); } };
        if (lang === 'json') return s.trim() ? jsonLint(s, say, found) : found;
        if (lang === 'yaml') { let at = 0; for (const l of s.split('\n')) { const m = /^ *\t/.exec(l); if (m) say(at + m[0].length - 1, 1, 'error', 'YAML takes spaces here, never a tab'); at += l.length + 1; } return found; }
        if (lang === 'html') {
            const LOOSE = /^(p|li|dt|dd|tr|td|th|thead|tbody|option|body|html|head)$/;      // HTML closes these by itself
            const VOID = words('area base br col embed hr img input link meta source track wbr'), open = []; let at = 0;
            for (const [k, t] of scan(s, 'html')) { if (k === 'g' && /^<\/?$/.test(s.slice(Math.max(0, at - 2), at).replace(/^[^<]*/, ''))) { const w = t.toLowerCase(); if (s[at - 1] === '/') { const i = open.map((x) => x[0]).lastIndexOf(w); if (i < 0) say(at, t.length, 'error', `</${w}> closes nothing that is open`); else { for (const x of open.splice(i).slice(1)) if (!LOOSE.test(x[0])) say(x[1], x[0].length, 'warn', `<${x[0]}> is never closed`); } } else if (!VOID.has(w) && !/\/>/.test(s.slice(at, s.indexOf('>', at) + 1).slice(-2))) open.push([w, at]); } at += t.length; }
            for (const x of open) if (!LOOSE.test(x[0])) say(x[1], x[0].length, 'warn', `<${x[0]}> is never closed`);
            return found;
        }
        if (SPEC[lang].kind !== 'c' && lang !== 'css') return found;
        const PAIR = { ')': '(', ']': '[', '}': '{' }, stack = []; let at = 0;
        for (const [k, t] of scan(s, lang)) {
            if (k === 's' && /^["']/.test(t) && SPEC[lang].kind === 'c' && !SPEC[lang].triple) { const nl = s[at + t.length]; if ((nl === '\n' || nl === undefined) && (t.length === 1 || t[t.length - 1] !== t[0])) say(at, t.length, 'error', 'This text has no closing quote'); }
            if (k === 'p') for (let i = 0; i < t.length; i++) { const c = t[i]; if ('([{'.includes(c)) stack.push([c, at + i]); else if (PAIR[c]) { const top = stack[stack.length - 1]; if (top && top[0] === PAIR[c]) stack.pop(); else say(at + i, 1, 'error', top ? `${c} does not close the ${top[0]} of line ${place(s, top[1]).line}` : `${c} closes nothing that is open`); } }
            at += t.length;
        }
        for (const x of stack.slice(-5)) say(x[1], 1, 'error', `${x[0]} is never closed`);
        return found.sort((a, b) => a.line - b.line || a.col - b.col);
    }
    function jsonLint(s, say, found) {
        const n = s.length; let i = 0, depth = 0;
        const ws = () => { while (i < n && /\s/.test(s[i])) i++; };
        const bad = (at, len, m) => { say(at, len, 'error', m); throw new Error('stop'); };
        const str = () => { const from = i++; while (i < n && s[i] !== '"') { if (s[i] === '\n') bad(from, i - from, 'This text has no closing quote'); i += s[i] === '\\' ? 2 : 1; } if (i >= n) bad(from, 1, 'This text has no closing quote'); i++; };
        const value = () => {
            ws(); if (i >= n) bad(Math.max(0, n - 1), 1, 'A value is missing here');
            const c = s[i]; if (++depth > 400) throw new Error('stop');
            if (c === '{' || c === '[') {
                const end = c === '{' ? '}' : ']', from = i++; ws(); let comma = -1;
                while (i < n && s[i] !== end) {
                    if (c === '{') { ws(); if (s[i] === "'") bad(i, 1, 'JSON takes "double" quotes'); if (s[i] !== '"') bad(i, /^\w+/.test(s.slice(i, i + 60)) ? /^\w+/.exec(s.slice(i, i + 60))[0].length : 1, 'A name stands in "double quotes" here'); str(); ws(); if (s[i] !== ':') bad(i, 1, 'A : is missing after the name'); i++; }
                    value(); ws(); comma = -1; if (s[i] === ',') { comma = i++; ws(); } else if (s[i] !== end) { if (i >= n) break; bad(i, 1, 'A comma is missing before this'); }
                }
                if (i >= n) bad(from, 1, `${c} is never closed`); if (comma >= 0) say(comma, 1, 'error', 'No comma after the last one'); i++;
            } else if (c === '"') str(); else if (c === "'") bad(i, 1, 'JSON takes "double" quotes');
            else { const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?|true|false|null)(?![\w.])/.exec(s.slice(i, i + 60)); if (!m) { const w = /^[^\s,\]}]{1,40}/.exec(s.slice(i, i + 40)); bad(i, w ? w[0].length : 1, /^\/[/*]/.test(s.slice(i, i + 2)) ? 'JSON has no comments' : `${w ? w[0] : c} is not a value JSON knows`); } i += m[0].length; }
            depth--;
        };
        try { value(); ws(); if (i < n) say(i, 1, 'error', 'Nothing may stand after the end'); } catch { /* said */ }
        return found;
    }

    // ── What stands after the fence ─────────────────────────────────────────────────────────────────────────
    const nums = (v) => { const r = new Set(); for (const p of String(v || '').split(',')) { const m = /^\s*(\d{1,6})(?:\s*-\s*(\d{1,6}))?\s*$/.exec(p); if (m) for (let i = +m[1], e = Math.min(+(m[2] || m[1]), +m[1] + 5000); i <= e; i++) r.add(i); } return r; };
    function infoOf(info) {
        const o = { lang: '', title: '', caption: '', lit: new Set(), add: new Set(), del: new Set(), focus: new Set(), lines: null, start: 1, wrap: false, max: 0, lint: false, plain: false };
        if (info && typeof info === 'object') {
            for (const k of Object.keys(o)) if (own(info, k) && info[k] != null) o[k] = o[k] instanceof Set ? (Array.isArray(info[k]) ? new Set(info[k].map(Number)) : nums(info[k])) : info[k];
        } else {
            const re = /(\w+)="([^"]*)"|(\w+)=(\S+)|\{([\d,\s-]+)\}|"([^"]*)"|([+-])(\d[\d,-]*)|(\S+)/g; let m, first = true; const s = String(info || '').slice(0, 600);
            while ((m = re.exec(s))) {
                const k = m[1] || m[3], v = m[1] ? m[2] : m[4];
                if (k) { if (/^(title|file|name)$/.test(k)) o.title = v; else if (k === 'caption') o.caption = v; else if (k === 'start') o.start = Math.min(1e6, Math.max(0, parseInt(v, 10) || 1)); else if (k === 'max') o.max = Math.max(3, parseInt(v, 10) || 0); else if (k === 'lit' || k === 'focus') o[k] = nums(v); else if (k === 'lang') o.lang = v; }
                else if (m[5]) o.lit = nums(m[5]); else if (m[6] !== undefined) o.caption = m[6]; else if (m[7]) o[m[7] === '+' ? 'add' : 'del'] = nums(m[8]);
                else { const w = m[9]; if (/^(lines|numbers)$/.test(w)) o.lines = true; else if (/^no(lines|numbers)$/.test(w)) o.lines = false; else if (w === 'wrap' || w === 'lint' || w === 'plain') o[w] = true; else if (first) o.lang = w; }
                first = false;
            }
        }
        o.asked = String(o.lang || '');
        if (!o.title && /[\w-]\.\w{1,12}$/.test(o.asked) && o.asked.length > 4) o.title = o.asked.split(/[\\/]/).pop();      // ```server.js
        o.id = langOf(o.lang) || langOf(o.title);
        return o;
    }
    const MARK = /\s*(?:\/\/|#|--|;|<!--|\/\*)\s*\[!(note|tip|warn|error|lit|focus|\+|-)(?:\s+"([^"]{1,120})")?\s*([^\]]{0,400})\]\s*(?:-->|\*\/)?\s*$/;
    const LEVEL = { note: ['info', 'Note'], tip: ['idea', 'Tip'], warn: ['alert', 'Careful'], error: ['close', 'Mistake'] };
    const icon = (n) => `<i data-ov-icon="${n}" aria-hidden="true"></i>`;
    // The text from column a to b of a line gets a wavy line, over the coloured pieces it crosses.
    function under(row, marks) {
        let at = 0, html = '';
        for (const [k, t] of row) {
            let from = 0; const cuts = [];
            for (const m of marks) { const a = Math.max(0, m.a - at), b = Math.min(t.length, m.b - at); if (b > a) cuts.push([a, b, m.level]); }
            cuts.sort((x, y) => x[0] - y[0]);
            for (const [a, b, lv] of cuts) { if (a < from) continue; html += span([k, t.slice(from, a)]) + `<u class="ovcd-sq is-${lv}">${span([k, t.slice(a, b)])}</u>`; from = b; }
            html += from ? (t.slice(from) ? span([k, t.slice(from)]) : '') : span([k, t]); at += t.length;
        }
        return html;
    }
    // A terminal: the lines with a prompt are commands (with the lines a \\ at their end carries on), the others are what came back, in
    // plain words: an apostrophe or a number there is no code. null when no line has a prompt.
    function session(src) {
        const asks = (l) => PROMPT.test(l.slice(0, 220));
        if (!src.some(asks)) return null;
        const rows = [];
        for (let i = 0; i < src.length;) {
            if (!asks(src[i])) { rows.push([['', src[i++]]]); continue; }
            let to = i + 1; while (to < src.length && src[to - 1].endsWith('\\')) to++;
            rows.push(...tokens(src.slice(i, to).join('\n'), 'bash')); i = to;
        }
        return rows;
    }
    function block(text, info) {
        const o = infoOf(info);
        const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
        const notes = new Map(), put = (i, level, words2, word) => { if (!notes.has(i)) notes.set(i, []); notes.get(i).push({ level, words: words2, word }); };
        const src = raw.map((l, i) => {
            const line = o.start + i; let m, guard = 0;
            while (guard++ < 4 && l.length < 4000 && l.includes('[!') && (m = MARK.exec(l))) {
                l = l.slice(0, m.index); const k = m[1], w = (m[3] || '').trim();
                if (k === '+') o.add.add(line); else if (k === '-') o.del.add(line); else if (k === 'lit') o.lit.add(line); else if (k === 'focus') o.focus.add(line); else put(i, k, w, m[2] || '');
            }
            return l;
        });
        const clean = src.join('\n'), id = o.plain ? 'text' : o.id || 'text', rows = (!o.plain && /^(console|terminal)$/i.test(o.asked) && session(src)) || tokens(clean, id);
        const marks = new Map(), mark = (i, a, b, level) => { if (!marks.has(i)) marks.set(i, []); marks.get(i).push({ a, b, level }); };
        for (const [i, list] of notes) for (const n of list) if (n.word) { const a = (src[i] || '').indexOf(n.word); if (a >= 0) mark(i, a, a + n.word.length, n.level); }
        if (o.lint) for (const e of lint(clean, id)) { mark(e.line - 1, e.col - 1, e.end - 1, e.level); put(e.line - 1, e.level, e.message, ''); }
        const many = rows.length, marked = o.lit.size || o.add.size || o.del.size || notes.size;
        const numbered = o.lines == null ? many > 6 || !!marked : o.lines, term = /^(console|terminal)$/i.test(o.asked), changes = o.add.size || o.del.size;
        const wide = String(o.start + many - 1).length;
        const body = rows.map((row, i) => {
            const n = o.start + i, k = [o.add.has(n) && 'is-add', o.del.has(n) && 'is-del', o.lit.has(n) && 'is-lit', o.focus.size && !o.focus.has(n) && 'is-dim', ...(notes.get(i) || []).slice(0, 1).map((x) => `has-${x.level}`)].filter(Boolean).join(' ');
            const line = marks.has(i) ? under(row, marks.get(i)) : row.map(span).join('');
            const said = (notes.get(i) || []).filter((x) => x.words).map((x) => `<span class="ovcd-note is-${x.level}" role="note">${icon(LEVEL[x.level][0])}<span><b class="ovcd-sr">${LEVEL[x.level][1]}: </b>${esc(x.words)}</span></span>`).join('');
            return `<span class="ovcd-l${k ? ` ${k}` : ''}" data-n="${n}">${line || ' '}</span>${said}`;
        }).join('\n');
        const name = o.title || '', label = SPEC[id] && id !== 'text' ? SPEC[id].title : '';
        return `<figure class="ovcd${numbered ? ' has-n' : ''}${o.wrap ? ' is-wrap' : ''}${term ? ' is-term' : ''}${changes ? ' has-changes' : ''}${o.max && many > o.max ? ' is-long' : ''}" data-ovcd${id !== 'text' ? ` data-lang="${id}"` : ''} style="--ovcd-w:${wide}ch${o.max && many > o.max ? `;--ovcd-max:${o.max}` : ''}">`
            + `<div class="ovcd-head">${term ? '<span class="ovcd-dots" aria-hidden="true"></span>' : ''}<span class="ovcd-title">${name ? `${icon(term ? 'terminal' : 'file')}<b>${esc(name)}</b>` : ''}${label && !(term && !name) ? `<small>${esc(label)}</small>` : term && !name ? '<small>Terminal</small>' : ''}</span>`
            + `<span class="ovcd-tools" data-ovcd-js hidden><button type="button" class="ovcd-btn" data-ovcd-wrap aria-pressed="${o.wrap ? 'true' : 'false'}" aria-label="Wrap long lines" title="Wrap long lines">${icon('align-left')}</button><button type="button" class="ovcd-btn" data-ovcd-copy>${icon('copy')}<span>Copy</span></button></span></div>`
            + `<pre class="ovcd-pre" tabindex="0" role="region" aria-label="${esc(name || label || 'Code')}"><code${id !== 'text' ? ` class="language-${id}"` : ''}>${body}</code></pre>`
            + (o.max && many > o.max ? `<button type="button" class="ovcd-more" data-ovcd-js data-ovcd-all hidden>Show all ${many} lines</button>` : '')
            + (o.caption ? `<figcaption class="ovcd-cap">${esc(o.caption)}</figcaption>` : '') + '</figure>';
    }

    // How a line is made a comment, for an editor: '//', '#', '--', or an open and a close ('<!-- -->'); '' when it has none.
    const CMT = { shell: '#', yaml: '#', ini: '#', nginx: '#', docker: '#', make: '#', html: '<!-- -->', markdown: '<!-- -->', css: '/* */' };
    const comment = (name) => { const L = SPEC[langOf(name)]; if (!L) return ''; if (L.kind === 'c') return L.line[0] || (L.block[0] ? L.block[0].join(' ') : ''); return CMT[L.kind] || ''; };

    // The words a language knows (its keywords, literals, types and built-ins), for an editor's completion; [] when it has none.
    const wordsOf = (name) => { const L = SPEC[langOf(name)]; if (!L) return []; if (L.kind === 'shell') return [...SHELL]; return [L.key, L.lit, L.type, L.built].join(' ').split(' ').filter(Boolean); };

    const api = { block, html: htmlOf, inline, tokens, lint, langOf, infoOf, comment, words: wordsOf, LANGS, enhance: () => 0 };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (!doc || !root) return;
    if (root.OVCode) return;
    root.OVCode = api;

    // ── In a page ──────────────────────────────────────────────────────────────────────────────────────────
    const SIBLING_REV = { 'ov-code.css': '06249fd40de8' };
    const SELF = (doc.currentScript && doc.currentScript.src) || '';
    let dressed = null;      // null: not asked, false: on its way, true: here
    function look(then) {
        if (dressed) return true;
        if (dressed === false) return false;
        const have = doc.querySelector('link[rel="stylesheet"][href*="ov-code"]');
        if (have) { dressed = true; return true; }
        dressed = false;
        const l = doc.createElement('link'); l.rel = 'stylesheet';
        l.href = SELF ? SELF.replace(/ov-code(?:\.[0-9a-f]{6,})?\.js([?#].*)?$/, 'ov-code.css' + (SIBLING_REV['ov-code.css'] ? `?v=${SIBLING_REV['ov-code.css']}` : '')) : '/shared/ov-code.css';
        l.onload = l.onerror = () => { dressed = true; then(); };
        doc.head.appendChild(l);
        return false;
    }
    // The code as its writer would paste it: no notes, no removed lines, no prompts of a terminal.
    function cleanOf(fig) {
        const rows = [...fig.querySelectorAll('.ovcd-l')].filter((l) => !l.classList.contains('is-del')), cmds = rows.filter((l) => l.querySelector('.tk-pr'));
        const take = (l) => { const c = l.cloneNode(true); c.querySelectorAll('.tk-pr').forEach((p) => p.remove()); return c.textContent.replace(/^ $/, ''); };
        return (cmds.length ? cmds : rows).map(take).join('\n');
    }
    function onClick(e) {
        const fig = this, t = e.target;
        const c = t.closest('[data-ovcd-copy]');
        if (c) {
            const said = (w) => { const s = c.querySelector('span'), was = s.textContent; s.textContent = w; c.classList.add('is-done'); setTimeout(() => { s.textContent = was; c.classList.remove('is-done'); }, 1400); };
            const text = cleanOf(fig);
            if (root.navigator && root.navigator.clipboard) root.navigator.clipboard.writeText(text).then(() => said('Copied'), () => { const r = doc.createRange(); r.selectNodeContents(fig.querySelector('code')); const s = root.getSelection(); s.removeAllRanges(); s.addRange(r); said('Selected'); });
            return;
        }
        const w = t.closest('[data-ovcd-wrap]'); if (w) { const on = fig.classList.toggle('is-wrap'); w.setAttribute('aria-pressed', String(on)); return; }
        if (t.closest('[data-ovcd-all]')) { fig.classList.remove('is-long'); t.closest('[data-ovcd-all]').remove(); return; }
        const l = t.closest('.ovcd-l');
        if (l && fig.id && e.clientX - l.getBoundingClientRect().left < 44 && fig.classList.contains('has-n')) {
            const at = e.shiftKey && fig.__line ? [Math.min(fig.__line, +l.dataset.n), Math.max(fig.__line, +l.dataset.n)] : [+l.dataset.n, +l.dataset.n]; fig.__line = +l.dataset.n;
            light(fig, at[0], at[1]); try { root.history.replaceState(root.history.state, '', `#${fig.id}:L${at[0]}${at[1] > at[0] ? `-${at[1]}` : ''}`); } catch { /* a sandboxed frame */ }
        }
    }
    const light = (fig, a, b) => fig.querySelectorAll('.ovcd-l').forEach((l) => l.classList.toggle('is-here', +l.dataset.n >= a && +l.dataset.n <= b));
    function fromHash() { const m = /^#(.+):L(\d{1,6})(?:-(\d{1,6}))?$/.exec(root.location.hash || ''); const fig = m && doc.getElementById(m[1]); if (fig && fig.hasAttribute('data-ovcd')) { fig.classList.remove('is-long'); light(fig, +m[2], +(m[3] || m[2])); const l = fig.querySelector(`.ovcd-l[data-n="${m[2]}"]`); if (l) l.scrollIntoView({ block: 'center' }); } }
    let count = 0;
    function enhance(where) {
        const base = where && where.querySelectorAll ? where : doc; let n = 0;
        // Its look first: a plain block is framed only once the frame can be seen.
        if (!base.querySelector('pre > code[class*="language-"], [data-ovcd]') || !look(() => enhance(doc))) return 0;
        // A page's own plain blocks (a chat line, a doc) get their colours too, and the same frame.
        base.querySelectorAll('pre > code[class*="language-"]').forEach((c) => {
            if (c.closest('[data-ovcd], [data-ov-native], .hljs') || c.querySelector('span')) return;
            const lang = (/language-([\w+#.-]+)/.exec(c.className) || [])[1]; if (!langOf(lang)) return;
            const box = doc.createElement('div'); box.innerHTML = block(c.textContent, { lang }); c.parentElement.replaceWith(box.firstChild);
        });
        base.querySelectorAll('[data-ovcd]').forEach((fig) => {
            if (fig.__ovcd) return; fig.__ovcd = true; n++; count++;
            if (!fig.id) fig.id = `code-${count}`;
            fig.querySelectorAll('[data-ovcd-js]').forEach((x) => { x.hidden = false; }); fig.addEventListener('click', onClick);
        });
        if (n) fromHash();
        return n;
    }
    api.enhance = enhance;
    // A chat line, a page moved to without a reload: coloured once the page is quiet again.
    let soon = 0;
    function watch() {
        if (typeof root.MutationObserver !== 'function' || !doc.body) return;
        new root.MutationObserver((rs) => {
            if (soon) return;
            for (const r of rs) for (const n of r.addedNodes) if (n.nodeType === 1 && (n.matches('[data-ovcd], pre') || (n.querySelector && n.querySelector('[data-ovcd], pre > code[class*="language-"]')))) { soon = setTimeout(() => { soon = 0; enhance(doc); }, 50); return; }
        }).observe(doc.body, { childList: true, subtree: true });
    }
    const start = () => { enhance(doc); watch(); };
    root.addEventListener('hashchange', fromHash);
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(typeof window !== 'undefined' ? window : undefined);
