'use strict';
// Fonts: TrueType, OpenType, WOFF, WOFF2 and collections, with the font's own name and glyph count when it says them.
const { num, size } = require('../util');

function tables(b) {
    const out = {};
    if (b.length < 12) return out;
    const n = Math.min(b.readUInt16BE(4), 200);
    for (let i = 0; i < n && 12 + i * 16 + 16 <= b.length; i++) {
        const at = 12 + i * 16;
        out[b.toString('latin1', at, at + 4)] = { offset: b.readUInt32BE(at + 8), length: b.readUInt32BE(at + 12) };
    }
    return out;
}
function fontName(b, t) {
    const nt = t.name;
    if (!nt || nt.offset + 6 > b.length) return null;
    const count = b.readUInt16BE(nt.offset + 2), strings = nt.offset + b.readUInt16BE(nt.offset + 4);
    let best = null;
    for (let i = 0; i < Math.min(count, 500); i++) {
        const at = nt.offset + 6 + i * 12;
        if (at + 12 > b.length) break;
        const platform = b.readUInt16BE(at), id = b.readUInt16BE(at + 6), len = b.readUInt16BE(at + 8), off = b.readUInt16BE(at + 10);
        if (id !== 4 && id !== 1) continue;
        const s = strings + off;
        if (s + len > b.length) continue;
        const v = platform === 3 || platform === 0 ? new TextDecoder('utf-16be').decode(b.subarray(s, s + len)) : b.toString('latin1', s, s + len);
        if (!best || (id === 4 && best.id !== 4)) best = { id, v: v.replace(/[\u0000-\u001f]/g, '').trim() };
    }
    return best ? best.v.slice(0, 200) : null;
}
function which(p) {
    if (p.starts('wOFF')) return ['WOFF', 'font/woff', false];
    if (p.starts('wOF2')) return ['WOFF2', 'font/woff2', false];
    if (p.starts('ttcf')) return ['Font collection', 'font/collection', false];
    if (p.starts('OTTO')) return ['OpenType', 'font/otf', true];
    if ((p.starts('\0\x01\0\0') || p.starts('true')) && (['ttf', 'otf'].includes(p.ext) || ('head' in tables(p.bytes) && 'cmap' in tables(p.bytes)))) return ['TrueType', 'font/ttf', true];
    return null;
}

module.exports = {
    kind: 'font',
    sniff: (p) => (which(p) ? 0.95 : 0),
    read(p) {
        const w = which(p);
        if (!w) return null;
        const [format, mime, open] = w;
        const t = open ? tables(p.bytes) : {};
        const name = open ? fontName(p.bytes, t) : null;
        const glyphs = t.maxp && t.maxp.offset + 6 <= p.bytes.length ? p.bytes.readUInt16BE(t.maxp.offset + 4) : null;
        return { kind: 'font', mime, title: name,
            facts: [name ? { label: 'Name', value: name } : null, { label: 'Format', value: format }, glyphs ? { label: 'Glyphs', value: num(glyphs) } : null, { label: 'Size', value: size(p.size) }].filter(Boolean),
            text: `Font: ${name || format}${glyphs ? `, ${num(glyphs)} glyphs` : ''}.` };
    },
};
