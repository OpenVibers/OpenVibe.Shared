'use strict';
// PDF: the number of pages and the title, read from the file's own words. Nothing in it is run or drawn.
const { num, size } = require('../util');

function literal(s) {
    let out = '';
    for (let i = 0; i < s.length; i++) {
        const c = s[i];
        if (c !== '\\') { out += c; continue; }
        const n = s[++i];
        if (n === undefined) break;
        if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1] || '')) o += s[++i]; out += String.fromCharCode(parseInt(o, 8) & 0xff); }
        else if (n === '\r' || n === '\n') { if (n === '\r' && s[i + 1] === '\n') i++; }
        else out += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[n] || n;
    }
    return out;
}
function text(raw) {
    const b = Buffer.from(raw, 'latin1');
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return b.subarray(3).toString('utf8');
    return raw;
}
function title(s) {
    const m = /\/Title\s*(\((?:\\[\s\S]|[^\\)]){0,2000}\)|<[0-9A-Fa-f\s]{0,4000}>)/.exec(s);
    if (!m) return null;
    const v = m[1];
    const raw = v[0] === '(' ? literal(v.slice(1, -1)) : Buffer.from(v.slice(1, -1).replace(/\s/g, ''), 'hex').toString('latin1');
    const t = text(raw).replace(/[\u0000-\u001f]/g, ' ').trim();
    return t || null;
}

module.exports = {
    kind: 'pdf',
    sniff: (p) => (p.starts('%PDF-') || p.head.indexOf('%PDF-') >= 0 && p.head.indexOf('%PDF-') < 1024 ? 1 : 0),
    read(p) {
        const s = p.bytes.toString('latin1');
        const pages = (s.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
        let count = pages;
        if (!count) for (const m of s.matchAll(/\/Type\s*\/Pages\b[^>]{0,400}?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]{0,400}?\/Type\s*\/Pages\b/g)) count = Math.max(count, Number(m[1] || m[2]));
        const locked = /\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(s);
        const t = locked ? null : title(s);
        const version = /^%PDF-(\d\.\d)/.exec(s.slice(s.indexOf('%PDF-'), s.indexOf('%PDF-') + 8));
        return { kind: 'pdf', mime: 'application/pdf', title: t, pages: { count: count || null },
            facts: [count ? { label: 'Pages', value: num(count) } : null, { label: 'Format', value: `PDF${version ? ` ${version[1]}` : ''}` }, { label: 'Size', value: size(p.size) }, locked ? { label: 'Encrypted', value: 'Yes' } : null].filter(Boolean),
            text: `PDF${t ? ` "${t}"` : ''}${count ? `, ${num(count)} page${count === 1 ? '' : 's'}` : ''}.`,
            problem: locked ? 'This PDF is encrypted, so it may need a password to open.' : count ? null : 'The pages of this PDF could not be counted.' };
    },
};
