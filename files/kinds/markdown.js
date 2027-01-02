'use strict';
// Markdown: its headings (with the ids a page gives them), words and minutes to read.
const { num, clip } = require('../util');
const { words } = require('./text');

// "## Words ##" as [line, '##', 'Words'], in one pass however long the line is.
function heading(line) {
    const h = /^\s{0,3}(#{1,6})\s+/.exec(line);
    if (!h) return null;
    const words = line.slice(h[0].length).trimEnd();
    let end = words.length;
    while (end > 0 && words[end - 1] === '#') end--;
    return [line, h[1], words.slice(0, end).trimEnd()];
}
const slug = (s) => s.toLowerCase().replace(/<[^<>]*>/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-').slice(0, 80);
function headings(t) {
    const out = [], seen = new Map();
    let fence = null, prev = '';
    for (const line of t.split('\n', 20000)) {
        const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
        if (f) { fence = fence ? (line.trim().startsWith(fence) ? null : fence) : f[1]; prev = ''; continue; }
        if (fence) continue;
        let m = heading(line), level = 0, text = '';
        if (m) { level = m[1].length; text = m[2]; }
        else if (prev.trim() && /^\s{0,3}(=+|-+)\s*$/.test(line) && !/^\s*[-*+]\s/.test(prev)) { level = line.trim()[0] === '=' ? 1 : 2; text = prev.trim(); out.length && out[out.length - 1].text === text && out.pop(); }
        prev = line;
        if (!level || !text || out.length >= 200) continue;
        let id = slug(text) || 'section';
        const n = seen.get(id) || 0;
        seen.set(id, n + 1);
        if (n) id += `-${n}`;
        out.push({ level, text: clip(text.replace(/[*_`]/g, ''), 200), id });
    }
    return out;
}
function marks(h) {
    let n = 0;
    if (/^\s{0,3}#{1,6}\s+\S/m.test(h)) n++;
    if (/^\s*[-*+]\s+\S/m.test(h)) n++;
    if (/\[[^\]\n]+\]\([^)\s]+\)/.test(h)) n++;
    if (/^\s*```/m.test(h)) n++;
    if (/(\*\*|__)[^*_\n]+\1/.test(h)) n++;
    if (/^\s*>\s/m.test(h)) n++;
    if (/^\s*\|.*\|\s*$/m.test(h) && /^\s*\|?\s*:?-{3,}/m.test(h)) n++;
    return n;
}

module.exports = {
    kind: 'markdown',
    sniff(p) {
        const h = p.textHead();
        if (h === null) return 0;
        if (['md', 'markdown', 'mdx', 'mkd'].includes(p.ext)) return 0.75;
        return marks(h) >= 3 ? 0.58 : 0;
    },
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const source = t.length > ctx.limits.source ? clip(t, ctx.limits.source) : t;
        const w = words(t), hs = headings(t);
        const total = t.split('\n').length, shown = source.split('\n').length;
        const title = (hs.find((x) => x.level === 1) || {}).text || null;
        return { kind: 'markdown', mime: 'text/markdown', title,
            markdown: { source, headings: hs, words: w, minutes: Math.max(1, Math.round(w / 230)) },
            cut: shown < total ? { shown, total, of: 'lines' } : null,
            facts: [{ label: 'Words', value: num(w) }, { label: 'Reading', value: `${Math.max(1, Math.round(w / 230))} min` }, { label: 'Headings', value: num(hs.length) }],
            text: clip(t, ctx.limits.text) };
    },
};
