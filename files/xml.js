'use strict';
// openvibe-shared/files: XML read as tags and text, never more. A DOCTYPE is stepped over, so no entity a file
// declares is ever expanded (no billion laughs, no external file); only &lt; &gt; &amp; &quot; &apos; and &#…; are read.
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function unescape(s) {
    if (!s.includes('&')) return s;
    return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|lt|gt|amp|quot|apos);/g, (m, e) => {
        if (e[0] !== '#') return NAMED[e];
        const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : '';
    });
}
// name="value" pairs, read once from left to right: a tag of any length costs its length, never its square.
const END = /[\s=/>]/, SPACE = /\s/;
function attrs(s) {
    const out = Object.create(null);
    const n = s.length;
    let i = 0;
    while (i < n) {
        while (i < n && END.test(s[i])) i++;
        const from = i;
        while (i < n && !END.test(s[i])) i++;
        const name = s.slice(from, i);
        while (i < n && SPACE.test(s[i])) i++;
        if (!name || s[i] !== '=') continue;
        i++;
        while (i < n && SPACE.test(s[i])) i++;
        const q = s[i];
        if (q !== '"' && q !== "'") continue;
        const end = s.indexOf(q, i + 1);
        if (end < 0) break;
        out[name] = unescape(s.slice(i + 1, end));
        i = end + 1;
    }
    return out;
}
// Yields { open: name, attrs, self } | { close: name } | { text }. `doctype` is set on the state when one was stepped over.
function* tokens(src, state = {}) {
    let i = 0;
    const n = src.length;
    while (i < n) {
        const lt = src.indexOf('<', i);
        if (lt < 0) { if (src.slice(i).trim()) yield { text: unescape(src.slice(i)) }; return; }
        if (lt > i) yield { text: unescape(src.slice(i, lt)) };
        if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); i = e < 0 ? n : e + 3; continue; }
        if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt + 9); yield { text: src.slice(lt + 9, e < 0 ? n : e) }; i = e < 0 ? n : e + 3; continue; }
        if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt + 2); i = e < 0 ? n : e + 2; continue; }
        if (src.startsWith('<!', lt)) {
            state.doctype = true;
            let depth = 0, j = lt + 2;
            for (; j < n; j++) { const c = src[j]; if (c === '[') depth++; else if (c === ']') depth--; else if (c === '>' && depth <= 0) break; }
            i = j + 1;
            continue;
        }
        let j = lt + 1, q = null;
        for (; j < n; j++) { const c = src[j]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; }
        const inner = src.slice(lt + 1, j);
        i = j + 1;
        if (inner[0] === '/') { yield { close: inner.slice(1).trim() }; continue; }
        const self = inner.endsWith('/');
        const body = self ? inner.slice(0, -1) : inner;
        const sp = body.search(/\s/);
        const name = sp < 0 ? body : body.slice(0, sp);
        yield { open: name, attrs: sp < 0 ? {} : attrs(body.slice(sp)), self };
    }
}
module.exports = { tokens, unescape, attrs };
