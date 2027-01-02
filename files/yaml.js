'use strict';
// YAML's common subset, read in one pass into plain values: block maps and lists (compact ones too), flow [ ] and { },
// plain, '…' and "…" scalars, | and > blocks, comments and several documents. Anchors and aliases are never expanded:
// an alias stays the text "*name", so a file made of aliases stays its own size. Tags are stepped over (!!str keeps a
// scalar as text, a tag of the file's own like !Ref stays in front of it). Maps are Object.create(null), so a key called
// __proto__ is a key. Nothing here recurses deeper than `depth`, and late() stops the clock.
// parse(text, depth, late) -> { value, docs, anchors, aliases, stop: null | { why: 'bad' | 'deep' | 'late', at } }

class Stop { constructor(why, at) { this.why = why; this.at = at; } }
const obj = () => Object.create(null);
const SP = (c) => c === 32 || c === 9;
const ESC = Object.assign(obj(), { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ',
    '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' });
const HEX = Object.assign(obj(), { x: 2, u: 4, U: 8 });
const point = (h) => { const c = parseInt(h, 16); return c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : '\ufffd'; };

// YAML 1.2's core types; anything else is text. A whole number too big to keep exactly stays as written.
function typed(s) {
    if (s.length > 64) return s;
    if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
    if (s === 'true' || s === 'True' || s === 'TRUE') return true;
    if (s === 'false' || s === 'False' || s === 'FALSE') return false;
    let n = NaN;
    if (/^[-+]?[0-9]+$/.test(s)) n = Number(s);
    else if (/^0x[0-9a-fA-F]+$/.test(s)) n = parseInt(s.slice(2), 16);
    else if (/^0o[0-7]+$/.test(s)) n = parseInt(s.slice(2), 8);
    else if (/^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/.test(s)) { n = Number(s); return Number.isFinite(n) ? n : s; }
    return Number.isSafeInteger(n) ? n : s;
}
const tagged = (tag, s, quoted) => (tag && tag[1] !== '!' ? `${tag} ${s}` : tag === '!!str' || quoted ? s : typed(s));

// A quoted scalar from src[i] ('…' or "…"), which may run over lines: { value, end } or null when it does not close before `limit`.
function quoted(src, i, limit) {
    const dq = src.charCodeAt(i) === 34, q = dq ? 34 : 39;
    const out = [];
    let from = i + 1, j = i + 1;
    while (j < limit) {
        const c = src.charCodeAt(j);
        if (c === q) {
            out.push(src.slice(from, j));
            if (!dq && src.charCodeAt(j + 1) === 39) { out.push("'"); j += 2; from = j; continue; }
            return { value: out.join(''), end: j + 1 };
        }
        if (dq && c === 92) {
            out.push(src.slice(from, j));
            const e = src[j + 1];
            if (e === '\n' || e === '\r') {   // an escaped line break: the two lines join with nothing between
                j += e === '\r' && src.charCodeAt(j + 2) === 10 ? 3 : 2;
                while (j < limit && SP(src.charCodeAt(j))) j++;
            } else if (HEX[e]) {
                const h = src.substr(j + 2, HEX[e]);
                if (h.length !== HEX[e] || !/^[0-9a-fA-F]+$/.test(h)) return null;
                out.push(point(h));
                j += 2 + HEX[e];
            } else if (ESC[e] !== undefined) { out.push(ESC[e]); j += 2; } else return null;
            from = j;
            continue;
        }
        if (c === 10 || c === 13) {   // a line break folds to a space, or to one break a blank line
            let e = j;
            while (e > from && SP(src.charCodeAt(e - 1))) e--;
            out.push(src.slice(from, e));
            let breaks = 0;
            for (; j < limit; j++) { const d = src.charCodeAt(j); if (d === 10) breaks++; else if (d !== 13 && !SP(d)) break; }
            out.push(breaks > 1 ? '\n'.repeat(breaks - 1) : ' ');
            from = j;
            continue;
        }
        j++;
    }
    return null;
}

// > folding: lines join with a space, a blank line is a line break, and more-indented lines keep theirs.
function fold(ls) {
    let out = ls.length ? ls[0] : '';
    const spaced = (s) => s[0] === ' ' || s[0] === '\t';
    for (let k = 1; k < ls.length; k++) {
        const l = ls[k], prev = ls[k - 1];
        if (l === '') out += '\n';
        else if (prev === '') out += l;
        else if (spaced(l) || spaced(prev)) out += `\n${l}`;
        else out += ` ${l}`;
    }
    return out;
}

function parse(src, depth, late) {
    const n = src.length;
    const docs = [];
    let anchors = 0, aliases = 0, open = false, rooted = false, tag = null, ls = 0, lines = 0, stop = null;
    let stack = [], pending = null, plain = null;
    const top = () => stack[stack.length - 1];
    const lineEnd = (i) => { const e = src.indexOf('\n', i); return e < 0 ? n : e; };
    const trimCr = (from, e) => (e > from && src.charCodeAt(e - 1) === 13 ? e - 1 : e);
    const skipSp = (i, end) => { while (i < end && SP(src.charCodeAt(i))) i++; return i; };
    const trimEnd = (i, e) => { while (e > i && SP(src.charCodeAt(e - 1))) e--; return src.slice(i, e); };
    const dashAt = (i, end) => src.charCodeAt(i) === 45 && (i + 1 >= end || SP(src.charCodeAt(i + 1)));
    const marker = (i, end, m) => src.startsWith(m, i) && (i + 3 >= end || SP(src.charCodeAt(i + 3)));
    const setRoot = (v) => { docs[docs.length - 1] = v; rooted = true; };
    const push = (indent, c, at) => { if (stack.length >= depth) throw new Stop('deep', at); stack.push({ indent, c, map: !Array.isArray(c) }); };
    const reset = () => { stack = []; pending = null; plain = null; tag = null; };
    const begin = () => { docs.push(null); open = true; rooted = false; reset(); };
    const commentAt = (i, end) => { for (let j = i + 1; j < end; j++) if (src.charCodeAt(j) === 35 && SP(src.charCodeAt(j - 1))) return j; return end; };
    // After a node that may have run over lines: only a comment may follow it on its last line.
    const rest = (j) => { const e = lineEnd(j), ce = trimCr(j, e); j = skipSp(j, ce); if (j < ce && src.charCodeAt(j) !== 35) throw new Stop('bad', j); return e + 1; };

    // &anchor and !tag in front of a node: counted and kept aside.
    function props(i, end) {
        for (;;) {
            const c = src.charCodeAt(i);
            if (c !== 38 && c !== 33) return i;
            let j = i + 1;
            while (j < end && !SP(src.charCodeAt(j))) j++;
            if (c === 38) anchors++; else tag = src.slice(i, j);
            i = skipSp(j, end);
        }
    }
    // `key:` at i, the key quoted or plain: { key, after } or null.
    function keyAt(i, end) {
        const c = src.charCodeAt(i);
        let key, j;
        if (c === 34 || c === 39) {
            const q = quoted(src, i, end);
            if (!q) return null;
            key = q.value;
            j = skipSp(q.end, end);
            if (src.charCodeAt(j) !== 58) return null;
        } else {
            if ('[]{}#&*!|>%@`,'.includes(src[i]) || dashAt(i, end) || (c === 63 && SP(src.charCodeAt(i + 1)))) return null;
            for (j = i; j < end; j++) {
                const d = src.charCodeAt(j);
                if (d === 58 && (j + 1 >= end || SP(src.charCodeAt(j + 1)))) break;
                if (d === 35 && j > i && SP(src.charCodeAt(j - 1))) return null;
            }
            if (j >= end) return null;
            key = trimEnd(i, j);
        }
        if (j + 1 < end && !SP(src.charCodeAt(j + 1))) return null;
        return { key, after: j + 1 };
    }

    // One value at i, on the line ending at `end`; `owner` is the indentation of the map or list it belongs to.
    function value(i, end, eol, owner, set) {
        i = props(i, end);
        const tg = tag;
        tag = null;
        const c = src.charCodeAt(i);
        if (i >= end || c === 35) { set(null); return eol + 1; }
        if (c === 42) {
            let j = i + 1;
            while (j < end && !SP(src.charCodeAt(j))) j++;
            aliases++;
            set(src.slice(i, j));
            return rest(j);
        }
        if (c === 124 || c === 62) return block(i, end, eol, owner, set);
        if (c === 34 || c === 39) { const q = quoted(src, i, n); if (!q) throw new Stop('bad', i); set(tagged(tg, q.value, true)); return rest(q.end); }
        if (c === 91 || c === 123) { const f = flow(i, stack.length + 1); set(f.value); return rest(f.end); }
        let text = trimEnd(i, commentAt(i, end));
        set(tagged(tg, text));
        plain = { indent: owner, more: (s) => { text += ` ${s}`; set(text); } };
        return eol + 1;
    }

    // | and > blocks: the lines more indented than the owner, cut at the first one's indentation.
    function block(i, end, eol, owner, set) {
        const folded = src.charCodeAt(i) === 62;
        let chomp = 0, extra = 0, j = i + 1;
        for (; j < end && j < i + 3; j++) {
            const c = src.charCodeAt(j);
            if (c === 45) chomp = -1; else if (c === 43) chomp = 1; else if (c >= 49 && c <= 57) extra = c - 48; else break;
        }
        j = skipSp(j, end);
        if (j < end && src.charCodeAt(j) !== 35) throw new Stop('bad', j);
        let ci = extra ? Math.max(owner, 0) + extra : -1, p = eol + 1, count = 0;
        const ls2 = [];
        while (p < n) {
            if ((++count & 4095) === 0 && late()) throw new Stop('late', p);
            const e = lineEnd(p), ce = trimCr(p, e);
            let k = p;
            while (k < ce && src.charCodeAt(k) === 32) k++;
            if (k === ce) { ls2.push(ci >= 0 && ce - p > ci ? src.slice(p + ci, ce) : ''); p = e + 1; continue; }
            if (k === p && (marker(p, ce, '---') || marker(p, ce, '...'))) break;
            if (ci < 0) { if (k - p <= owner) break; ci = k - p; }
            if (k - p < ci) break;
            ls2.push(src.slice(p + ci, ce));
            p = e + 1;
        }
        let last = ls2.length - 1;
        while (last >= 0 && ls2[last] === '') last--;
        const body = ls2.slice(0, last + 1);
        let text = folded ? fold(body) : body.join('\n');
        if (body.length && chomp >= 0) text += '\n';
        if (body.length && chomp > 0) text += '\n'.repeat(ls2.length - 1 - last);
        set(text);
        plain = null;
        return p;
    }

    // [ … ] and { … }, over as many lines as they take; d is how deep this one stands.
    function gap(j) {
        for (;;) {
            const c = src.charCodeAt(j);
            if (c === 32 || c === 9 || c === 10 || c === 13) j++;
            else if (c === 35) j = lineEnd(j);
            else return j;
        }
    }
    function flow(i, d) {
        if (d > depth) throw new Stop('deep', i);
        const map = src.charCodeAt(i) === 123, close = map ? 125 : 93;
        const c = map ? obj() : [];
        const keyText = (v) => (v && typeof v === 'object' ? '…' : String(v));
        let j = i + 1;
        for (;;) {
            j = gap(j);
            if (j >= n) throw new Stop('bad', i);
            if (src.charCodeAt(j) === close) return { value: c, end: j + 1 };
            const k = fnode(j, d);
            j = gap(k.end);
            let pair = false, val = null;
            if (src.charCodeAt(j) === 58) {
                pair = true;
                j = gap(j + 1);
                const ch = src.charCodeAt(j);
                if (ch !== 44 && ch !== close) { const v = fnode(j, d); val = v.value; j = gap(v.end); }
            }
            if (map) c[keyText(k.value)] = val;
            else if (pair) { const m = obj(); m[keyText(k.value)] = val; c.push(m); } else c.push(k.value);
            const ch = src.charCodeAt(j);
            if (ch === 44) { j++; continue; }
            if (ch === close) return { value: c, end: j + 1 };
            throw new Stop('bad', j);
        }
    }
    const flowEnd = (ch) => ch === 44 || ch === 91 || ch === 93 || ch === 123 || ch === 125 || ch === 10 || ch === 13;
    function fnode(j, d) {
        j = props(j, n);
        const tg = tag;
        tag = null;
        const c = src.charCodeAt(j);
        if (c === 91 || c === 123) return flow(j, d + 1);
        if (c === 34 || c === 39) { const q = quoted(src, j, n); if (!q) throw new Stop('bad', j); return { value: tagged(tg, q.value, true), end: q.end }; }
        let e = j;
        for (; e < n; e++) {
            const ch = src.charCodeAt(e);
            if (flowEnd(ch) || (ch === 35 && e > j && SP(src.charCodeAt(e - 1)))) break;
            if (ch === 58) { const nx = src.charCodeAt(e + 1); if (e + 1 >= n || SP(nx) || flowEnd(nx)) break; }
        }
        if (e === j) throw new Stop('bad', j);
        if (c === 42) { aliases++; return { value: trimEnd(j, e), end: e }; }
        return { value: tagged(tg, trimEnd(j, e)), end: e };
    }

    // The entries a line holds: `- x`, `key: x`, and the compact `- key: x` and `- - x` at deeper columns.
    function entries(i, col, end, eol) {
        for (;;) {
            const t = top();
            if (dashAt(i, end)) {
                if (t.map || t.indent !== col) throw new Stop('bad', i);
                const arr = t.c, at = arr.length;
                arr.push(null);
                const set = (v) => { arr[at] = v; };
                const j = props(skipSp(i + 1, end), end);
                if (j >= end || src.charCodeAt(j) === 35) { pending = { indent: col, set, map: false }; tag = null; return eol + 1; }
                const dash = dashAt(j, end);
                if (dash || keyAt(j, end)) { const c = dash ? [] : obj(); set(c); push(j - ls, c, j); i = j; col = j - ls; tag = null; continue; }
                return value(j, end, eol, col, set);
            }
            const k = keyAt(i, end);
            if (!k || !t.map || t.indent !== col) throw new Stop('bad', i);
            const m = t.c, key = k.key;
            m[key] = null;
            const set = (v) => { m[key] = v; };
            const j = props(skipSp(k.after, end), end);
            if (j >= end || src.charCodeAt(j) === 35) { pending = { indent: col, set, map: true }; tag = null; return eol + 1; }
            return value(j, end, eol, col, set);
        }
    }

    // One line with something on it, at indentation ind.
    function line(i, ind, end, eol) {
        const dash = dashAt(i, end);
        if (pending) {
            const p = pending;
            pending = null;
            if (ind > p.indent || (ind === p.indent && dash && p.map)) {
                if (dash || keyAt(i, end)) { const c = dash ? [] : obj(); p.set(c); push(ind, c, i); return entries(i, ind, end, eol); }
                if (ind > p.indent) return value(i, end, eol, p.indent, p.set);
            }
        } else if (plain && ind > plain.indent) {
            if (dash || keyAt(i, end)) throw new Stop('bad', i);   // a key can not go on a text
            plain.more(trimEnd(i, commentAt(i, end)));
            return eol + 1;
        }
        plain = null;
        while (stack.length && (top().indent > ind || (top().indent === ind && !top().map && !dash))) stack.pop();
        if (!stack.length) {
            if (rooted) throw new Stop('bad', i);
            if (!dash && !keyAt(i, end)) return value(i, end, eol, -1, setRoot);
            const c = dash ? [] : obj();
            setRoot(c);
            push(ind, c, i);
        }
        if (top().indent !== ind) throw new Stop('bad', i);
        return entries(i, ind, end, eol);
    }

    let pos = src.charCodeAt(0) === 0xfeff ? 1 : 0;
    try {
        while (pos < n) {
            if ((++lines & 4095) === 0 && late()) throw new Stop('late', pos);
            ls = pos;
            const eol = lineEnd(pos), end = trimCr(pos, eol);
            let i = pos;
            while (i < end && src.charCodeAt(i) === 32) i++;
            const k = skipSp(i, end);
            if (k === end || src.charCodeAt(k) === 35) { pos = eol + 1; continue; }
            if (k !== i) throw new Stop('bad', i);   // a tab where the indentation is
            const ind = i - pos;
            if (ind === 0 && marker(i, end, '---')) {
                begin();
                const j = skipSp(i + 3, end);
                pos = j < end && src.charCodeAt(j) !== 35 ? value(j, end, eol, -1, setRoot) : eol + 1;
                continue;
            }
            if (ind === 0 && marker(i, end, '...')) { open = false; reset(); pos = eol + 1; continue; }
            if (ind === 0 && src.charCodeAt(i) === 37 && !open) { pos = eol + 1; continue; }   // %YAML and %TAG
            if (!open) begin();
            pos = line(i, ind, end, eol);
        }
    } catch (e) {
        if (!(e instanceof Stop)) throw e;
        stop = { why: e.why, at: e.at };
    }
    return { value: docs.length > 1 ? docs : docs[0], docs: docs.length, anchors, aliases, stop };
}

module.exports = { parse };
