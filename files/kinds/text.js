'use strict';
// Plain text: anything that reads as text and nothing more particular.
const { lines, num, size, clip, LIMITS } = require('../util');

// The shared shape of code, log and text: { lang, lines, source } cut to 200 lines' worth of the source limit.
function body(t, lang, ctx, max = 2000) {
    const l = lines(t, max, ctx.limits.source);
    return { code: { lang, lines: l.total, source: l.source }, cut: l.shown < l.total ? { shown: l.shown, total: l.total, of: 'lines' } : null, lineCount: l.total };
}
function words(t) { let n = 0; const re = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu; const s = t.slice(0, LIMITS.bytesIn); while (re.exec(s)) n++; return n; }

module.exports = {
    kind: 'text',
    body, words,
    sniff: (p) => (p.text() !== null ? 0.1 : 0),
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const b = body(t, null, ctx);
        const longest = b.lineCount === 1 ? t.length : 0;
        return {
            kind: 'text', mime: 'text/plain', code: b.code, cut: b.cut,
            facts: [{ label: 'Lines', value: num(b.lineCount) }, { label: 'Words', value: num(words(t)) }, { label: 'Size', value: size(p.size) }, longest > 10000 ? { label: 'One line of', value: `${num(longest)} characters` } : null].filter(Boolean),
            text: clip(t, ctx.limits.text),
        };
    },
};
