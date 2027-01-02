'use strict';
// Pictures: PNG, JPEG, GIF, WebP, AVIF, HEIC, BMP, ICO, TIFF and SVG, with their width and height.
// An SVG is read as text for its size only; it is never drawn here and its scripts are never run.
const { num, size } = require('../util');
const { brand } = require('./media');

function jpeg(b) {
    let at = 2;
    while (at + 9 < b.length) {
        if (b[at] !== 0xff) { at++; continue; }
        const m = b[at + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { at += m === 0xff ? 1 : 2; continue; }
        const len = b.readUInt16BE(at + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
        at += 2 + len;
    }
    return [null, null];
}
function svg(t) {
    const m = /<svg\b[^>]*>/i.exec(t.slice(0, 8192));
    if (!m) return [null, null];
    const at = (n) => { const x = new RegExp(`\\s${n}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, 'i').exec(m[0]); return x ? Math.round(Number(x[1])) : null; };
    let w = at('width'), h = at('height');
    const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(m[0]);
    if ((!w || !h) && vb) { w = w || Math.round(Number(vb[1])); h = h || Math.round(Number(vb[2])); }
    return [w, h];
}
const isSvg = (p) => { const h = p.textHead(); return h !== null && /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg\b/i.test(h); };

function which(p) {
    const b = p.bytes;
    if (p.starts('\x89PNG\r\n\x1a\n') && b.length >= 24) return ['PNG', 'image/png', b.readUInt32BE(16), b.readUInt32BE(20), true];
    if (p.starts('\xff\xd8\xff')) return ['JPEG', 'image/jpeg', ...jpeg(b), true];
    if ((p.starts('GIF87a') || p.starts('GIF89a')) && b.length >= 10) return ['GIF', 'image/gif', b.readUInt16LE(6), b.readUInt16LE(8), true];
    if (p.starts('RIFF') && p.starts('WEBP', 8) && b.length >= 30) {
        const c = b.toString('latin1', 12, 16);
        if (c === 'VP8 ') return ['WebP', 'image/webp', b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff, true];
        if (c === 'VP8L') { const x = b.readUInt32LE(21); return ['WebP', 'image/webp', (x & 0x3fff) + 1, ((x >> 14) & 0x3fff) + 1, true]; }
        if (c === 'VP8X') return ['WebP', 'image/webp', 1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3), true];
        return ['WebP', 'image/webp', null, null, true];
    }
    const br = brand(b);
    if (br && /^(avif|avis)$/.test(br)) return ['AVIF', 'image/avif', null, null, true];
    if (br && /^(heic|heix|heim|heis|mif1|msf1)$/.test(br)) return ['HEIC', 'image/heic', null, null, false];
    if (p.starts('BM') && b.length >= 26 && b.readUInt32LE(14) >= 12) return ['BMP', 'image/bmp', b.readInt32LE(18), Math.abs(b.readInt32LE(22)), true];
    if (p.starts('\0\0\x01\0') && b.length >= 8 && b.readUInt16LE(4) > 0) return ['Icon', 'image/x-icon', b[6] || 256, b[7] || 256, true];
    if (p.starts('II*\0') || p.starts('MM\0*')) return ['TIFF', 'image/tiff', null, null, false];
    if (p.starts('8BPS') && b.length >= 26) return ['Photoshop', 'image/vnd.adobe.photoshop', b.readUInt32BE(18), b.readUInt32BE(14), false];
    if (isSvg(p)) return ['SVG', 'image/svg+xml', ...svg(p.text()), true];
    return null;
}

module.exports = {
    kind: 'image',
    sniff: (p) => (which(p) ? 0.95 : 0),
    read(p) {
        const w = which(p);
        if (!w) return null;
        const [format, mime, width, height, playable] = w;
        const dims = width && height ? `${num(width)} × ${num(height)}` : null;
        return { kind: 'image', mime, media: { url: null, poster: null, width: width || null, height: height || null, seconds: null, playable },
            facts: [{ label: 'Format', value: format }, dims ? { label: 'Size', value: dims } : null, { label: 'File', value: size(p.size) }, playable ? null : { label: 'Shows', value: 'After download' }].filter(Boolean),
            text: `Picture: ${format}${dims ? `, ${dims}` : ''}.`,
            problem: playable ? null : `Browsers do not show ${format} pictures; download it to see it.` };
    },
};
