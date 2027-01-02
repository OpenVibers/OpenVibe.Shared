'use strict';
// openvibe-shared/files: the limits every reader keeps, and the small helpers the kinds share.
// Node's own modules only. Nothing here logs: a file's contents never reach a log or an error.

const LIMITS = Object.freeze({
    bytesIn: 25 * 1024 * 1024,   // read at most this much of a file
    rows: 200,                   // table rows in the model
    columns: 50,                 // table columns in the model
    modelBytes: 200 * 1024,      // the model as JSON
    depth: 64,                   // JSON, XML and other trees
    unpacked: 100 * 1024 * 1024, // what a zip or gz may unpack to, all entries together
    entries: 2000,               // archive entries listed
    ms: 2000,                    // time to read one file
    text: 8 * 1024,              // model.text
    cell: 1000,                  // one table cell
    source: 100 * 1024,          // code, markdown and tree text in the model
});

// One reading's limits and clock. A caller may lower a limit (tests do), never raise one past these.
function budget(limits) {
    const l = { ...LIMITS };
    for (const k of Object.keys(LIMITS)) {
        const v = limits && Number(limits[k]);
        if (Number.isFinite(v) && v >= 0 && v < LIMITS[k]) l[k] = v;
    }
    const until = Date.now() + l.ms;
    return { limits: l, unpacked: 0, late: () => Date.now() > until };
}

// Bytes to text: a BOM decides, then UTF-16 without one is found by its zero bytes, then UTF-8, else Windows-1252.
function decode(bytes) {
    const b = bytes;
    if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return utf8(b.subarray(3), 'UTF-8');
    if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder('utf-16le').decode(b.subarray(2)), encoding: 'UTF-16', problem: null };
    if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder('utf-16be').decode(b.subarray(2)), encoding: 'UTF-16', problem: null };
    const n = Math.min(b.length, 1024) & ~1;
    let even = 0, odd = 0;
    for (let i = 0; i < n; i += 2) { if (b[i] === 0) even++; if (b[i + 1] === 0) odd++; }
    if (n >= 4 && odd > n / 2 * 0.3 && even < n / 2 * 0.05) return { text: new TextDecoder('utf-16le').decode(b.subarray(0, b.length & ~1)), encoding: 'UTF-16', problem: null };
    if (n >= 4 && even > n / 2 * 0.3 && odd < n / 2 * 0.05) return { text: new TextDecoder('utf-16be').decode(b.subarray(0, b.length & ~1)), encoding: 'UTF-16', problem: null };
    return utf8(b, 'UTF-8');
}
function utf8(b, name) {
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(b), encoding: name, problem: null }; } catch { /* not UTF-8 */ }
    return { text: new TextDecoder('windows-1252').decode(b), encoding: 'Windows-1252', problem: 'This file is not UTF-8, so it was read as Western (Windows-1252). Some letters may look wrong.' };
}

// Text is text when few characters are controls (tabs, line ends, form feed and escape are allowed).
function looksText(text) {
    const s = text.slice(0, 8192);
    if (!s.length) return true;
    let bad = 0;
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c === 0 || c === 0xfffd) bad += 4;
        else if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12 && c !== 27) bad++;
    }
    return bad / s.length < 0.02;
}

const num = (n) => Number(n).toLocaleString('en-US');
function size(n) {
    if (n < 1024) return `${n} byte${n === 1 ? '' : 's'}`;
    const units = ['KB', 'MB', 'GB'];
    let v = n / 1024, u = 0;
    while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
    return `${v < 10 ? v.toFixed(1).replace(/\.0$/, '') : Math.round(v)} ${units[u]}`;
}
// Cut a string to n characters, never in the middle of a surrogate pair.
function clip(s, n) {
    s = String(s);
    if (s.length <= n) return s;
    let end = Math.max(0, n - 1);
    const c = s.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end--;
    return s.slice(0, end) + '…';
}
// At most n lines of a text, and at most max characters; says how many lines there were.
function lines(text, n, max) {
    let count = 0, at = 0, cutAt = -1;
    while (at <= text.length) {
        const nl = text.indexOf('\n', at);
        count++;
        if (count === n && cutAt < 0) cutAt = nl < 0 ? text.length : nl;
        if (nl < 0) break;
        at = nl + 1;
    }
    if (text.endsWith('\n') && count > 1) count--;
    let source = cutAt >= 0 ? text.slice(0, cutAt) : text;
    if (source.length > max) source = clip(source, max);
    const shown = source === text ? count : source.split('\n').length;
    return { source, total: count, shown };
}
const ext = (name) => { const m = /\.([A-Za-z0-9_+-]{1,12})$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };
const facts = (list) => list.filter((f) => f && f.value !== null && f.value !== undefined && f.value !== '').slice(0, 6).map((f) => ({ label: f.label, value: String(f.value) }));

module.exports = { LIMITS, budget, decode, looksText, num, size, clip, lines, ext, facts };
