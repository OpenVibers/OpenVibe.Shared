'use strict';
// Archives: zip, tar and gz (and tar.gz). Names and sizes only: nothing is unpacked to disk, no entry is opened
// except the tar inside a gz, and that one only up to 16 MB, enough for the names.
const zlib = require('zlib');
const zip = require('../zip');
const { num, size, clip } = require('../util');

const TAR_PEEK = 16 * 1024 * 1024;
const isTar = (b) => b.length >= 512 && b.toString('latin1', 257, 262) === 'ustar' || (b.length >= 512 && checksum(b, 0));
function checksum(b, at) {
    const want = parseInt(b.toString('latin1', at + 148, at + 156).replace(/\0.*$/, '').trim(), 8);
    if (!Number.isFinite(want)) return false;
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : b[at + i];
    return sum === want;
}
function octal(b, at, len) {
    if (b[at] & 0x80) { let n = 0; for (let i = 1; i < len; i++) n = n * 256 + b[at + i]; return n; }
    return parseInt(b.toString('latin1', at, at + len).replace(/\0.*$/, '').trim() || '0', 8) || 0;
}
function tar(b, max, ctx) {
    const entries = [];
    let at = 0, longName = null, total = 0, ended = false;
    while (at + 512 <= b.length) {
        if (b[at] === 0 && b.subarray(at, at + 512).every((x) => x === 0)) { ended = true; break; }
        if (!checksum(b, at)) break;
        const type = String.fromCharCode(b[at + 156] || 48);
        const bytes = octal(b, at + 124, 12);
        const prefix = b.toString('latin1', at + 257, at + 262) === 'ustar' ? b.toString('utf8', at + 345, at + 500).replace(/\0.*$/s, '') : '';
        let path = b.toString('utf8', at, at + 100).replace(/\0.*$/s, '');
        if (prefix) path = `${prefix}/${path}`;
        const data = at + 512;
        if (type === 'L') longName = b.toString('utf8', data, data + Math.min(bytes, 4096)).replace(/\0.*$/s, '');
        else if (type === 'x') { const m = /\d+ path=([^\n]*)\n/.exec(b.toString('utf8', data, data + Math.min(bytes, 65536))); if (m) longName = m[1]; }
        else if (type !== 'g') {
            total++;
            if (entries.length < max) entries.push({ path: clip(longName || path, 1000) + (type === '5' && !path.endsWith('/') ? '/' : ''), bytes: type === '5' ? 0 : bytes });
            longName = null;
        }
        at = data + Math.ceil(bytes / 512) * 512;
        if ((total & 1023) === 0 && ctx.late()) break;
    }
    return { entries, total, whole: ended };
}
// The start of a gz's unpacked bytes: at most `cap`, without inflating the rest.
function gunzipHead(b, cap) {
    let input = b;
    for (let i = 0; i < 12; i++) {
        try { return zlib.gunzipSync(input, { maxOutputLength: cap, finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e) {
            if (!(e instanceof RangeError)) return null;
            input = input.subarray(0, Math.floor(input.length / 4));
            if (input.length < 64) return null;
        }
    }
    return null;
}

module.exports = {
    kind: 'archive',
    sniff(p) {
        if (p.starts('PK\x03\x04') || p.starts('PK\x05\x06')) return 0.9;
        if (p.starts(Buffer.from([0x1f, 0x8b]))) return 0.9;
        return isTar(p.bytes) ? 0.9 : 0;
    },
    read(p, ctx) {
        const L = ctx.limits, b = p.bytes;
        let format, entries, total, problem = null, whole = true;
        if (p.starts('PK')) {
            const z = zip.list(b, L.entries);
            format = 'Zip';
            entries = z.entries.map((e) => ({ path: clip(e.path, 1000), bytes: e.bytes }));
            total = z.total;
            problem = z.problem;
            if (z.entries.some((e) => e.locked)) problem = [problem, 'Some files in this zip are locked with a password.'].filter(Boolean).join(' ');
        } else if (p.starts(Buffer.from([0x1f, 0x8b]))) {
            const flags = b[3];
            let at = 10, inner = null;
            if (flags & 4) at += 2 + b.readUInt16LE(at);
            if (flags & 8) { const z = b.indexOf(0, at); inner = b.toString('latin1', at, z < 0 ? at : z); }
            const name = inner || String(p.name || '').replace(/\.t?gz$/i, (m) => (m.toLowerCase() === '.tgz' ? '.tar' : '')) || 'file';
            const head = /\.tar$/i.test(name) || /\.(tgz|tar\.gz)$/i.test(p.name || '') ? gunzipHead(b, Math.min(TAR_PEEK, L.unpacked)) : null;
            if (head && head.length >= 512 && checksum(head, 0)) {
                const t = tar(head, L.entries, ctx);
                format = 'Tar, gzip';
                ({ entries, total, whole } = t);
            } else {
                format = 'Gzip';
                entries = [{ path: clip(name, 1000), bytes: b.length >= 18 ? b.readUInt32LE(b.length - 4) : 0 }];
                total = 1;
            }
        } else {
            const t = tar(b, L.entries, ctx);
            format = 'Tar';
            ({ entries, total, whole } = t);
        }
        const unpacked = entries.reduce((s, e) => s + (e.bytes || 0), 0);
        if (unpacked > L.unpacked) problem = [problem, `This archive would unpack to ${size(unpacked)}, more than ${size(L.unpacked)}; only its names are shown.`].filter(Boolean).join(' ');
        const more = whole ? '' : 'at least ';
        return {
            kind: 'archive', mime: format === 'Zip' ? 'application/zip' : format === 'Tar' ? 'application/x-tar' : 'application/gzip',
            archive: { entries, total },
            cut: total > entries.length ? { shown: entries.length, total, of: 'entries' } : null,
            facts: [{ label: 'Files', value: more + num(total) }, { label: 'Unpacked', value: more + size(unpacked) }, { label: 'Format', value: format }, { label: 'Size', value: size(p.size) }],
            text: `${format} archive with ${more}${num(total)} files:\n${entries.slice(0, 200).map((e) => e.path).join('\n')}`,
            problem,
        };
    },
};
