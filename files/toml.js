'use strict';
// TOML read in one pass into plain values: [tables], [[arrays of tables]], dotted and quoted keys, the four kinds of
// string, numbers, booleans, dates and times as written, arrays and inline tables over as many lines as they take.
// Tables are Object.create(null), so a key called __proto__ is a key. Nothing here recurses deeper than `depth`, and
// late() stops the clock. A later key of the same name takes the place of an earlier one.
// parse(text, depth, late) -> { value, stop: null | { why: 'bad' | 'deep' | 'late', at } }

class Stop { constructor(why, at) { this.why = why; this.at = at; } }
const obj = () => Object.create(null);
const SP = (c) => c === 32 || c === 9;
const BARE = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45;
const ENDS = (c) => SP(c) || c === 10 || c === 13 || c === 44 || c === 93 || c === 125 || c === 35;
const ESC = Object.assign(obj(), { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\' });
const HEX = Object.assign(obj(), { x: 2, u: 4, U: 8 });
const safe = (n, s) => (Number.isSafeInteger(n) ? n : s);

// A bare value: true, false, a number, or a date or time (kept as the text it is); a number too big to hold stays text.
function bare(s) {
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s.length > 64) return undefined;
    if (/^[+-]?(?:inf|nan)$/.test(s)) return s;
    if (/^[+-]?(?:0|[1-9](?:_?[0-9])*)$/.test(s)) return safe(Number(s.replace(/_/g, '')), s);
    const based = /^0([xob])([0-9a-fA-F](?:_?[0-9a-fA-F])*)$/.exec(s);
    if (based) {
        const base = { x: 16, o: 8, b: 2 }[based[1]], digits = based[2].replace(/_/g, '');
        if (!new RegExp(`^[${'0123456789abcdef'.slice(0, base)}]+$`, 'i').test(digits)) return undefined;
        return safe(parseInt(digits, base), s);
    }
    if (/^[+-]?(?:0|[1-9](?:_?[0-9])*)(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?$/.test(s)) {
        const f = Number(s.replace(/_/g, ''));
        return Number.isFinite(f) ? f : s;   // 1e999 is no number JSON can hold: it stays as written, not null
    }
    if (/^\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?$|^\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s)) return s;
    return undefined;
}

function parse(src, depth, late) {
    const n = src.length;
    const root = obj();
    let cur = root, curDepth = 0, count = 0, stop = null;
    const ws = (j) => { while (SP(src.charCodeAt(j))) j++; return j; };
    const lineEnd = (j) => { const e = src.indexOf('\n', j); return e < 0 ? n : e; };
    // Spaces, line ends and comments.
    const blank = (j) => {
        for (;;) {
            const c = src.charCodeAt(j);
            if (SP(c) || c === 10 || c === 13) j++;
            else if (c === 35) j = lineEnd(j);
            else return j;
        }
    };
    // The end of a statement: a comment may follow, then the line ends.
    const eol = (j) => {
        j = ws(j);
        if (src.charCodeAt(j) === 35) j = lineEnd(j);
        if (src.charCodeAt(j) === 13) j++;
        if (j < n && src.charCodeAt(j) !== 10) throw new Stop('bad', j);
        return j + 1;
    };
    function esc(j) {
        const e = src[j + 1];
        if (ESC[e] !== undefined) return { s: ESC[e], end: j + 2 };
        if (HEX[e]) {
            const h = src.substr(j + 2, HEX[e]);
            const c = h.length === HEX[e] && /^[0-9a-fA-F]+$/.test(h) ? parseInt(h, 16) : -1;
            if (c < 0 || c > 0x10ffff || (c >= 0xd800 && c <= 0xdfff)) throw new Stop('bad', j);
            return { s: String.fromCodePoint(c), end: j + 2 + HEX[e] };
        }
        throw new Stop('bad', j);
    }
    // "…" on one line, and """…""" over lines, where a \ at a line's end joins it to the next one's first letter.
    function basic(j, many) {
        const out = [];
        let e = j + (many ? 3 : 1);
        if (many) { if (src.charCodeAt(e) === 13 && src.charCodeAt(e + 1) === 10) e += 2; else if (src.charCodeAt(e) === 10) e++; }
        let from = e;
        for (; e < n; e++) {
            const c = src.charCodeAt(e);
            if (c === 34 && (!many || (src.charCodeAt(e + 1) === 34 && src.charCodeAt(e + 2) === 34))) {
                let r = many ? 3 : 1;
                while (many && r < 5 && src.charCodeAt(e + r) === 34) r++;
                out.push(src.slice(from, e + r - (many ? 3 : 1)));
                return { value: out.join(''), end: e + r };
            }
            if (c === 10 && !many) break;
            if (c === 92) {
                out.push(src.slice(from, e));
                let k = ws(e + 1);
                if (many && (src.charCodeAt(k) === 10 || (src.charCodeAt(k) === 13 && src.charCodeAt(k + 1) === 10))) {
                    k = blankNl(k);
                    e = k - 1;
                    from = k;
                    continue;
                }
                const x = esc(e);
                out.push(x.s);
                e = x.end - 1;
                from = x.end;
            }
        }
        throw new Stop('bad', j);
    }
    const blankNl = (k) => { for (;;) { const c = src.charCodeAt(k); if (SP(c) || c === 10 || c === 13) k++; else return k; } };
    // '…' on one line, and '''…''' over lines: no escapes.
    function literal(j, many) {
        if (!many) {
            const e = src.indexOf("'", j + 1), nl = lineEnd(j);
            if (e < 0 || e > nl) throw new Stop('bad', j);
            return { value: src.slice(j + 1, e), end: e + 1 };
        }
        let s = j + 3;
        if (src.charCodeAt(s) === 13 && src.charCodeAt(s + 1) === 10) s += 2; else if (src.charCodeAt(s) === 10) s++;
        const e = src.indexOf("'''", s);
        if (e < 0) throw new Stop('bad', j);
        let r = 3;
        while (r < 5 && src.charCodeAt(e + r) === 39) r++;
        return { value: src.slice(s, e + r - 3), end: e + r };
    }
    // a.b."c d".e: the parts of a key.
    function keys(j) {
        const path = [];
        for (;;) {
            j = ws(j);
            const c = src.charCodeAt(j);
            let k;
            if (c === 34) { const s = basic(j, false); k = s.value; j = s.end; } else if (c === 39) { const s = literal(j, false); k = s.value; j = s.end; } else {
                let e = j;
                while (e < n && BARE(src.charCodeAt(e))) e++;
                if (e === j) throw new Stop('bad', j);
                k = src.slice(j, e);
                j = e;
            }
            path.push(k);
            if (path.length > depth) throw new Stop('deep', j);
            j = ws(j);
            if (src.charCodeAt(j) !== 46) return { path, end: j };
            j++;
        }
    }
    const isTable = (v) => v && typeof v === 'object' && !Array.isArray(v);
    // Walk a path of tables from t, making what is missing; an array of tables stands for its last table.
    function walk(t, path, upto, at, intoArrays) {
        for (let x = 0; x < upto; x++) {
            let v = t[path[x]];
            if (v === undefined) v = t[path[x]] = obj();
            else if (intoArrays && Array.isArray(v)) v = v[v.length - 1];
            if (!isTable(v)) throw new Stop('bad', at);
            t = v;
        }
        return t;
    }
    function table(path, many, at) {
        const t = walk(root, path, path.length - 1, at, true), k = path[path.length - 1];
        if (!many) return walk(t, [k], 1, at, false);
        if (t[k] === undefined) t[k] = [];
        if (!Array.isArray(t[k])) throw new Stop('bad', at);
        const o = obj();
        t[k].push(o);
        return o;
    }
    const put = (t, path, v, at) => { walk(t, path, path.length - 1, at, false)[path[path.length - 1]] = v; };

    function val(j, d) {
        if (d > depth) throw new Stop('deep', j);
        const c = src.charCodeAt(j);
        if (c === 34) return basic(j, src.startsWith('"""', j));
        if (c === 39) return literal(j, src.startsWith("'''", j));
        if (c === 91) {
            const a = [];
            j = blank(j + 1);
            while (src.charCodeAt(j) !== 93) {
                if (j >= n) throw new Stop('bad', j);
                const v = val(j, d + 1);
                a.push(v.value);
                j = blank(v.end);
                if (src.charCodeAt(j) === 44) j = blank(j + 1);
                else if (src.charCodeAt(j) !== 93) throw new Stop('bad', j);
            }
            return { value: a, end: j + 1 };
        }
        if (c === 123) {
            const o = obj();
            j = blank(j + 1);
            while (src.charCodeAt(j) !== 125) {
                if (j >= n) throw new Stop('bad', j);
                const k = keys(j), e = ws(k.end);
                if (src.charCodeAt(e) !== 61) throw new Stop('bad', e);
                const v = val(ws(e + 1), d + k.path.length);
                put(o, k.path, v.value, j);
                j = blank(v.end);
                if (src.charCodeAt(j) === 44) j = blank(j + 1);
                else if (src.charCodeAt(j) !== 125) throw new Stop('bad', j);
            }
            return { value: o, end: j + 1 };
        }
        let e = j;
        while (e < n && !ENDS(src.charCodeAt(e))) e++;
        // "1979-05-27 07:32:00": a date and its time may stand a space apart.
        if (e - j === 10 && src.charCodeAt(e) === 32 && /^\d{4}-\d{2}-\d{2} \d{2}:/.test(src.substr(j, 14))) { e++; while (e < n && !ENDS(src.charCodeAt(e))) e++; }
        const v = e > j ? bare(src.slice(j, e)) : undefined;
        if (v === undefined) throw new Stop('bad', j);
        return { value: v, end: e };
    }

    let j = src.charCodeAt(0) === 0xfeff ? 1 : 0;
    try {
        for (;;) {
            j = blank(j);
            if (j >= n) break;
            if ((++count & 4095) === 0 && late()) throw new Stop('late', j);
            if (src.charCodeAt(j) === 91) {
                const many = src.charCodeAt(j + 1) === 91;
                const k = keys(j + (many ? 2 : 1)), e = ws(k.end);
                if (src.charCodeAt(e) !== 93 || (many && src.charCodeAt(e + 1) !== 93)) throw new Stop('bad', e);
                cur = table(k.path, many, j);
                curDepth = k.path.length;
                j = eol(e + (many ? 2 : 1));
            } else {
                const k = keys(j), e = ws(k.end);
                if (src.charCodeAt(e) !== 61) throw new Stop('bad', e);
                const v = val(ws(e + 1), curDepth + k.path.length);
                put(cur, k.path, v.value, j);
                j = eol(v.end);
            }
        }
    } catch (e) {
        if (!(e instanceof Stop)) throw e;
        stop = { why: e.why, at: e.at };
    }
    return { value: root, stop };
}

module.exports = { parse };
