/*
 * Content Credentials (C2PA) structural verifier for JPEGs (backlog plan-agent-web-1220 §Open 11).
 *
 * Media signs its published thumbnails (OpenVibe.Media server/c2pa); this reads the credential back in the
 * browser: parse the JPEG APP11/JUMBF segments, collect the manifest's assertion boxes, decode the claim and
 * its assertions (a small self-contained CBOR reader — no dependency, so this file works as a plain browser
 * script and under Node), then check the two bindings that do not need a trust store:
 *
 *   1. asset binding — the `c2pa.hash.data` assertion's SHA-256 over the file minus its stated exclusions
 *      (the JUMBF segments themselves), recomputed here.
 *   2. assertion binding — the hashes of the supported assertions named by the claim match.
 *
 * `hashes-match` describes these two checks. The COSE signature and the signer are unverified.
 * `hasSignature` reports the presence of a signature box. Creator, title and actions are claim metadata.
 *
 *   verifyCredentials(bytes, { sha256 }?) → Promise<{
 *     status: 'hashes-match' | 'invalid' | 'unsigned',
 *     creatorTool?, title?, actions: [{ action, agent? }], hasSignature, signatureVerified: false,
 *     bindingOk, assertionsOk, reason? }>
 *
 * `unsigned` means no JUMBF credential was found (the normal case for older pictures). `invalid` means one
 * was found but a binding failed or the structure is broken. Bytes may be a Uint8Array or ArrayBuffer.
 * As a browser script it sets window.OpenVibeCredentials; under Node it is require()-able.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.OpenVibeCredentials = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
    'use strict';

    const JUMBF_UUID = [0x00, 0x11, 0x00, 0x10, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71];
    const MAX_JUMD = 8192;

    const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    const ascii = (b, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; };
    const utf8 = (b) => new TextDecoder('utf-8', { fatal: false }).decode(b);
    const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const hexEq = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

    /** The JPEG APP11 (0xEB) 'JP' segments reassembled into the JUMBF stream, or null when there are none. */
    function jumbfStream(bytes) {
        if (bytes.length < 4 || bytes[0] !== 0xFF || bytes[1] !== 0xD8) return null;
        const parts = [];
        let i = 2;
        while (i + 4 <= bytes.length) {
            if (bytes[i] !== 0xFF) break;
            const marker = bytes[i + 1];
            if (marker === 0xDA || marker === 0xD9) break;                 // SOS / EOI: headers are done
            if (marker === 0xD8 || (marker >= 0xD0 && marker <= 0xD9)) { i += 2; continue; }
            const len = (bytes[i + 2] << 8) | bytes[i + 3];
            if (len < 2 || i + 2 + len > bytes.length) break;
            if (marker === 0xEB) {                                          // APP11
                const seg = bytes.subarray(i + 4, i + 2 + len);
                // CI 'JP'(2) + En(2) + Z(4), then every segment repeats the superbox's LBox(4) + TBox(4) (+ XLBox(8)
                // when LBox is 1). The first segment keeps that box header; a later one continues the payload,
                // so its repeated header is dropped (kept, it would put 8 stray bytes inside whatever box crosses).
                if (seg.length > 16 && seg[0] === 0x4A && seg[1] === 0x50 && seg[2] === 0x02 && seg[3] === 0x11) {
                    parts.push({ z: be32(seg, 4), box: seg.subarray(8), body: seg.subarray(be32(seg, 8) === 1 ? 24 : 16) });
                }
            }
            i += 2 + len;
        }
        if (!parts.length) return null;
        // In sequence order (Z); the first segment brings the box header, the others only their payload.
        const pieces = parts.sort((a, b) => a.z - b.z).map((p, k) => (k ? p.body : p.box));
        const stream = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
        let off = 0;
        for (const p of pieces) { stream.set(p, off); off += p.length; }
        return stream;
    }

    /**
     * Every jumd box in the stream, found by scanning for its box header + the fixed JUMBF UUID (strict
     * recursive walking overshoots on the padding boxes c2patool leaves between manifest boxes; the UUID
     * match keeps false hits inside embedded thumbnails negligible). Each entry keeps its sibling cbor box.
     */
    function collectAssertions(stream) {
        const found = [];
        for (let i = 0; i + 8 <= stream.length; i++) {
            if (ascii(stream, i + 4, 4) !== 'jumd') continue;
            const boxLen = be32(stream, i);
            if (boxLen < 24 || boxLen > MAX_JUMD || i + boxLen > stream.length) continue;
            const p = stream.subarray(i + 8, i + boxLen);
            // Two jumd flavours: a 4-byte content type + the fixed 12-byte JUMBF UUID (cbor/c2cl/c2cs boxes),
            // or a bare 16-byte UUID content type (the thumbnail box assertions). Both then carry a flags
            // byte, the label, and a NUL toggle; the label shape check keeps embedded-picture bytes out.
            const fixedUuid = eq(Array.from(p.subarray(4, 16)), JUMBF_UUID);
            if (!fixedUuid && !(p[16] === 0x03 || p[16] === 0x13)) continue;
            const ctype = fixedUuid ? ascii(p, 0, 4) : 'uuid';
            let end = 17;
            while (end < p.length && p[end] !== 0) end++;
            if (end >= p.length || end === 17) continue;                    // no NUL toggle → not a jumd we trust
            const labelBytes = p.subarray(17, end);
            if (!labelBytes.every((c) => c >= 0x20 && c < 0x7f)) continue;
            if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(utf8(labelBytes)) || !/[.:]/.test(utf8(labelBytes))) continue;
            const label = utf8(labelBytes);
            // Optional hash-label box after the toggle: [LBox]['c2sh'][hash bytes].
            let hashLabel = null;
            const rest = p.subarray(end + 1);
            if (rest.length >= 8 && ascii(rest, 4, 4) === 'c2sh') {
                const hlLen = be32(rest, 0);
                if (hlLen >= 8 && hlLen <= rest.length) hashLabel = rest.subarray(8, hlLen);
            }
            // The sibling cbor box, when the next box in the stream is one.
            let cbor = null;
            const j = i + boxLen;
            if (j + 8 <= stream.length && ascii(stream, j + 4, 4) === 'cbor') {
                const cLen = be32(stream, j);
                if (cLen >= 8 && j + cLen <= stream.length) cbor = stream.subarray(j + 8, j + cLen);
            }
            // The bytes the claim's assertion hash covers: the parent jumb box's payload (this jumd box plus
            // its data boxes — verified against c2patool output), falling back to jumd box + sibling cbor box.
            let data = null, inJumb = false;
            if (i >= 8 && ascii(stream, i - 4, 4) === 'jumb') {
                const pLen = be32(stream, i - 8);
                if (pLen >= 8 + boxLen && i - 8 + pLen <= stream.length) { data = stream.subarray(i, i - 8 + pLen); inJumb = true; }
            }
            if (!data && cbor) data = stream.subarray(i, j + cbor.length + 8);
            found.push({ label, ctype, hashLabel, cbor, data, at: i, end: inJumb ? i + data.length : null });
        }
        return found;
    }

    /** A minimal CBOR decoder for claim-sized payloads: definite + indefinite lengths, tags unwrapped. */
    function decodeCbor(bytes) {
        let pos = 0;
        const fail = () => { throw new Error('bad cbor'); };
        function readArg(info) {
            if (info < 24) return info;
            if (info === 24) return bytes[pos++];
            if (info === 25) { const v = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; return v; }
            if (info === 26) { const v = be32(bytes, pos); pos += 4; return v; }
            if (info === 27) {
                const hi = be32(bytes, pos), lo = be32(bytes, pos + 4); pos += 8;
                const v = hi * 0x100000000 + lo;
                if (!Number.isSafeInteger(v)) fail();
                return v;
            }
            if (info === 31) return -1;
            return fail();
        }
        function value() {
            if (pos >= bytes.length) fail();
            const head = bytes[pos++];
            const major = head >> 5, info = head & 0x1f;
            if (major === 7) {
                if (info === 20) return false;
                if (info === 21) return true;
                if (info === 22 || info === 23) return null;
                if (info === 25) { const v = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; return halfFloat(v); }
                if (info === 26) { const buf = bytes.subarray(pos, pos + 4); pos += 4; return new DataView(buf.buffer, buf.byteOffset, 4).getFloat32(0); }
                if (info === 27) { const buf = bytes.subarray(pos, pos + 8); pos += 8; return new DataView(buf.buffer, buf.byteOffset, 8).getFloat64(0); }
                if (info === 24) { pos += 1; return undefined; }
                return fail();
            }
            const arg = readArg(info);
            if (major === 0) return arg;
            if (major === 1) return -1 - arg;
            if (major === 2 || major === 3) {
                if (arg === -1) {                                            // indefinite: chunks until break
                    let chunks = [];
                    for (;;) {
                        if (pos >= bytes.length) fail();
                        if (bytes[pos] === 0xFF) { pos++; break; }
                        const part = value();
                        if (!(part instanceof Uint8Array) && typeof part !== 'string') fail();
                        chunks.push(part);
                    }
                    if (major === 3) return chunks.join('');
                    const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
                    let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
                    return out;
                }
                if (pos + arg > bytes.length) fail();
                const slice = bytes.subarray(pos, pos + arg); pos += arg;
                return major === 2 ? slice : utf8(slice);
            }
            if (major === 4) {
                const arr = [];
                if (arg === -1) { while (pos < bytes.length && bytes[pos] !== 0xFF) arr.push(value()); pos++; }
                else for (let k = 0; k < arg; k++) arr.push(value());
                return arr;
            }
            if (major === 5) {
                const obj = {};
                const take = () => {
                    if (arg === -1) { while (pos < bytes.length && bytes[pos] !== 0xFF) { const k = value(); obj[String(k)] = value(); } pos++; }
                    else for (let k = 0; k < arg; k++) { const key = value(); obj[String(key)] = value(); }
                };
                take();
                return obj;
            }
            if (major === 6) return value();                                // tag: unwrap
            return fail();
        }
        function halfFloat(h) {
            const s = (h >> 15) & 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
            if (e === 0) return (s ? -1 : 1) * (f / 1024) * 2 ** -14;
            if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
            return (s ? -1 : 1) * (1 + f / 1024) * 2 ** (e - 15);
        }
        const out = value();
        return out;
    }

    async function defaultSha256(buf) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
        return new Uint8Array(digest);
    }

    /** The assertion's short name from a claim URL (`self#jumbf=c2pa.assertions/stds.creator-tool` → `stds.creator-tool`). */
    const assertionName = (url) => String(url || '').split('/').pop();

    async function verifyCredentials(input, { sha256 = defaultSha256 } = {}) {
        const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
        const base = { status: 'unsigned', actions: [], hasSignature: false, signatureVerified: false, bindingOk: false, assertionsOk: false };
        const stream = jumbfStream(bytes);
        if (!stream) return base;
        const invalid = (reason, extra = {}) => ({ ...base, status: 'invalid', reason, ...extra });
        const all = collectAssertions(stream);
        // The store also carries the manifests of the picture's ingredients (c2patool adds a signed source as the
        // parent); the active manifest is the last one, and only its own boxes describe this file.
        const manifests = all.filter((b) => (b.ctype === 'c2ma' || b.ctype === 'c2um') && b.end != null);
        const active = manifests[manifests.length - 1];
        const boxes = active ? all.filter((b) => b.at > active.at && b.at < active.end) : all;
        const byLabel = new Map();
        for (const b of boxes) if (!byLabel.has(b.label)) byLabel.set(b.label, b);
        const claimBox = boxes.find((b) => b.ctype === 'c2cl' && b.cbor) || byLabel.get('c2pa.claim.v2');
        if (!claimBox) return invalid('no claim box');
        let claim;
        try { claim = decodeCbor(claimBox.cbor); } catch { return invalid('claim does not decode'); }
        if (!claim || typeof claim !== 'object') return invalid('claim is not a map');

        // Assertion binding: each named assertion hashes to the hash the claim carries.
        let assertionsOk = true;
        const named = [...(claim.created_assertions || []), ...(claim.gathered_assertions || [])];
        for (const entry of named) {
            // Every assertion the claim names, thumbnails included, must hash to the claim's hash.
            const box = byLabel.get(assertionName(entry.url));
            if (!box || !box.data) { assertionsOk = false; break; }
            const digest = await sha256(box.data);
            if (!hexEq(digest, entry.hash instanceof Uint8Array ? entry.hash : null)) { assertionsOk = false; break; }
        }

        // Asset binding: c2pa.hash.data over the file minus its exclusions.
        let bindingOk = false;
        const hashBox = byLabel.get('c2pa.hash.data');
        if (hashBox && hashBox.cbor) {
            try {
                const data = decodeCbor(hashBox.cbor);
                if (data && data.alg === 'sha256' && data.hash instanceof Uint8Array && Array.isArray(data.exclusions)) {
                    const ranges = data.exclusions
                        .map((x) => [Math.max(0, x.start | 0), Math.min(bytes.length, (x.start | 0) + (x.length | 0))])
                        .filter(([s, e]) => e > s)
                        .sort((a, b) => a[0] - b[0]);
                    const kept = [];
                    let at = 0;
                    for (const [s, e] of ranges) { if (s > at) kept.push(bytes.subarray(at, s)); at = Math.max(at, e); }
                    if (at < bytes.length) kept.push(bytes.subarray(at));
                    const joined = new Uint8Array(kept.reduce((n, c) => n + c.length, 0));
                    let o = 0; for (const c of kept) { joined.set(c, o); o += c.length; }
                    bindingOk = hexEq(await sha256(joined), data.hash);
                }
            } catch { bindingOk = false; }
        }

        // Claim metadata, for callers that want to inspect the manifest.
        let creatorTool;
        const toolBox = byLabel.get('stds.creator-tool');
        if (toolBox && toolBox.cbor) {
            try {
                const data = decodeCbor(toolBox.cbor);
                creatorTool = typeof data === 'string' ? data : (data && (data.name || (data.softwareAgent && data.softwareAgent.name)));
            } catch { /* optional extract */ }
        }
        const actions = [];
        for (const b of boxes) {
            if (!/^c2pa\.actions/.test(b.label) || !b.cbor) continue;
            try {
                const data = decodeCbor(b.cbor);
                for (const a of (data && data.actions) || []) actions.push({ action: a.action, agent: a.softwareAgent && a.softwareAgent.name });
            } catch { /* optional extract */ }
        }
        const extra = {
            creatorTool: creatorTool || undefined,
            title: claim['dc:title'] || undefined,
            actions,
            hasSignature: byLabel.has('c2pa.signature'),
            bindingOk,
            assertionsOk,
        };
        if (!bindingOk) return invalid('asset hash does not match the manifest', extra);
        if (!assertionsOk) return invalid('an assertion does not hash to the claim', extra);
        return { ...base, ...extra, status: 'hashes-match' };
    }

    return { verifyCredentials, decodeCbor, jumbfStream, collectAssertions };
});
