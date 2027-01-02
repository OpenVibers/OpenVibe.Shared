'use strict';
// openvibe-shared/files: a zip's list of entries from its central directory, and one entry's bytes through
// Node's zlib with a hard cap on what it may unpack to (a zip bomb stops at the cap, it never fills memory).
const zlib = require('zlib');

function eocd(b) {
    const min = Math.max(0, b.length - 65557);
    for (let i = b.length - 22; i >= min; i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) return i;
    return -1;
}
const u64 = (b, at) => Number(b.readBigUInt64LE(at));

// { entries: [{ path, bytes, packed, method, locked, at }], total, problem }
function list(b, max = 2000) {
    const at = eocd(b);
    if (at < 0) return { entries: [], total: 0, problem: 'The list of files at the end of this zip is missing, so it may be cut short.' };
    let total = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 12), offset = b.readUInt32LE(at + 16);
    const loc = at - 20;
    if ((total === 0xffff || offset === 0xffffffff) && loc >= 0 && b.readUInt32LE(loc) === 0x07064b50) {
        const z = u64(b, loc + 8);
        if (z + 56 <= b.length && b.readUInt32LE(z) === 0x06064b50) { total = u64(b, z + 32); size = u64(b, z + 40); offset = u64(b, z + 48); }
    }
    const entries = [];
    let p = offset;
    const end = Math.min(b.length, offset + size);
    while (p + 46 <= end && entries.length < max && b.readUInt32LE(p) === 0x02014b50) {
        const flags = b.readUInt16LE(p + 8), method = b.readUInt16LE(p + 10);
        let packed = b.readUInt32LE(p + 20), bytes = b.readUInt32LE(p + 24), local = b.readUInt32LE(p + 42);
        const nlen = b.readUInt16LE(p + 28), xlen = b.readUInt16LE(p + 30), clen = b.readUInt16LE(p + 32);
        const name = b.subarray(p + 46, p + 46 + nlen);
        // zip64 sizes, when the 32-bit ones are full
        for (let x = p + 46 + nlen; x + 4 <= p + 46 + nlen + xlen;) {
            const id = b.readUInt16LE(x), len = b.readUInt16LE(x + 2);
            if (id === 1) {
                let q = x + 4;
                if (bytes === 0xffffffff && q + 8 <= x + 4 + len) { bytes = u64(b, q); q += 8; }
                if (packed === 0xffffffff && q + 8 <= x + 4 + len) { packed = u64(b, q); q += 8; }
                if (local === 0xffffffff && q + 8 <= x + 4 + len) local = u64(b, q);
            }
            x += 4 + len;
        }
        entries.push({ path: new TextDecoder(flags & 0x800 ? 'utf-8' : 'latin1').decode(name), bytes, packed, method, locked: !!(flags & 1), at: local });
        p += 46 + nlen + xlen + clen;
    }
    return { entries, total: Math.max(total, entries.length), problem: null };
}

// One entry's bytes, or null: locked, a method other than stored or deflate, or more than ctx allows to unpack.
function open(b, e, ctx, cap = Infinity) {
    if (e.locked || (e.method !== 0 && e.method !== 8)) return null;
    if (e.at + 30 > b.length || b.readUInt32LE(e.at) !== 0x04034b50) return null;
    const start = e.at + 30 + b.readUInt16LE(e.at + 26) + b.readUInt16LE(e.at + 28);
    const data = b.subarray(start, Math.min(b.length, start + e.packed));
    const room = Math.min(cap, ctx.limits.unpacked - ctx.unpacked);
    if (room <= 0) { ctx.tooBig = true; return null; }
    let out;
    if (e.method === 0) out = data;
    else {
        try { out = zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, room) }); } catch (err) { if (err instanceof RangeError) ctx.tooBig = true; else ctx.broken = true; return null; }
    }
    if (out.length > room) { ctx.tooBig = true; return null; }
    ctx.unpacked += out.length;
    return out;
}

module.exports = { list, open };
