'use strict';
// openvibe-shared/files: one sheet of a table from its rows, with each column's shape
// (type, empty, distinct, min, max, a 10-bar histogram, the most common values) and the findings by column.
const { clip } = require('./util');
const findings = require('./findings');

const TYPES = [
    ['number', (v) => /^[-+]?[$€£¥]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?%?$/.test(v)],
    ['date', (v) => /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(v) && !Number.isNaN(Date.parse(v.replace(' ', 'T')))],
    ['yesno', (v) => /^(?:true|false|yes|no)$/i.test(v)],
    ['link', (v) => /^https?:\/\/\S+$/i.test(v)],
];
const asNumber = (v) => Number(v.replace(/[,$€£¥%+]/g, ''));
const DISTINCT = 10000, SAMPLE = 20000;

function column(name) {
    return { name, n: 0, empty: 0, counts: new Map(), over: false, types: { number: 0, date: 0, yesno: 0, link: 0 }, nums: [], dates: [], min: null, max: null, dmin: null, dmax: null };
}
function add(c, v) {
    c.n++;
    if (v === '') { c.empty++; return; }
    if (!c.over) { c.counts.set(v, (c.counts.get(v) || 0) + 1); if (c.counts.size > DISTINCT) c.over = true; }
    for (const [t, ok] of TYPES) if (v.length < 64 && ok(v)) {
        c.types[t]++;
        if (t === 'number') { const x = asNumber(v); if (c.min === null || x < c.min[0]) c.min = [x, v]; if (c.max === null || x > c.max[0]) c.max = [x, v]; if (c.nums.length < SAMPLE) c.nums.push(x); }
        if (t === 'date') { if (c.dmin === null || v < c.dmin) c.dmin = v; if (c.dmax === null || v > c.dmax) c.dmax = v; if (c.dates.length < SAMPLE) c.dates.push(Date.parse(v.replace(' ', 'T'))); }
        break;
    }
}
function bins(xs) {
    if (xs.length < 2) return null;
    let lo = Infinity, hi = -Infinity;
    for (const x of xs) { if (x < lo) lo = x; if (x > hi) hi = x; }
    const out = new Array(10).fill(0);
    if (hi === lo) { out[0] = xs.length; return out; }
    for (const x of xs) out[Math.min(9, Math.floor((x - lo) / (hi - lo) * 10))]++;
    return out;
}
function done(c) {
    const filled = c.n - c.empty;
    let type = 'text';
    for (const [t] of TYPES) if (filled && c.types[t] >= filled * 0.95) { type = t; break; }
    const top = [...c.counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const distinct = c.counts.size;
    return {
        name: c.name, type, empty: c.empty, distinct,
        min: type === 'number' && c.min ? c.min[1] : type === 'date' ? c.dmin : null,
        max: type === 'number' && c.max ? c.max[1] : type === 'date' ? c.dmax : null,
        bins: type === 'number' ? bins(c.nums) : type === 'date' ? bins(c.dates) : null,
        top: type !== 'number' && type !== 'date' && top.length && top[0][1] > 1 ? top.map(([v, n]) => [clip(v, 100), n]) : null,
    };
}
// A first row is a header when its cells are filled, distinct and none is a number or a date.
function isHeader(row, next) {
    if (!row || !row.length || row.some((v) => !v.trim())) return false;
    if (new Set(row).size !== row.length) return false;
    if (row.some((v) => TYPES[0][1](v.trim()) || TYPES[1][1](v.trim()))) return false;
    return next ? next.some((v, i) => v !== row[i]) : true;
}

// rows: an iterable of string arrays (a header row first when hasHeader is true or found).
function build(name, rows, ctx, opts = {}) {
    const L = ctx.limits;
    const it = rows[Symbol.iterator]();
    let first = it.next();
    const head = first.done ? [] : first.value.map((v) => String(v));
    let peek = it.next();
    const header = opts.header || (opts.findHeader !== false && isHeader(head, peek.done ? null : peek.value) ? head : null);
    let pending = header && !opts.header ? [] : first.done ? [] : [head];
    if (!peek.done) pending.push(peek.value);
    let width = header ? header.length : 0;
    const cols = [];
    const names = (i) => (header && header[i] !== undefined && String(header[i]).trim() ? clip(String(header[i]).trim(), 200) : `Column ${i + 1}`);
    const shown = [];
    const t = findings.tally();
    let total = 0, n = 0, late = false;
    const take = (row) => {
        if (row.length > width) width = row.length;
        while (cols.length < Math.min(width, L.columns)) cols.push(column(names(cols.length)));
        const out = [];
        let joined = '', long = false;
        for (let i = 0; i < cols.length; i++) {
            const v = row[i] === undefined || row[i] === null ? '' : String(row[i]);
            add(cols[i], v.trim());
            out.push(v.length > L.cell ? clip(v, L.cell) : v);
        }
        // One scan a row: the cells joined by a character no pattern crosses, each hit put back in its column.
        for (let i = 0; i < row.length; i++) { const v = row[i] === undefined || row[i] === null ? '' : String(row[i]); if (v.length >= 7) long = true; joined += (i ? '\u0001' : '') + v; }
        if (long) {
            const found = findings.hits(joined);
            if (found.length) {
                const starts = [];
                for (let i = 0, at = 0; i < row.length; i++) { starts.push(at); at += String(row[i] === undefined || row[i] === null ? '' : row[i]).length + 1; }
                let c = 0;
                for (const h of found) { while (c + 1 < starts.length && starts[c + 1] <= h.start) c++; t.add(h.what, c < cols.length ? cols[c].name : names(c)); }
            }
        }
        total++;
        if (shown.length < L.rows) shown.push(out);
    };
    for (const row of pending) take(row);
    for (let r = it.next(); !r.done; r = it.next()) {
        take(r.value);
        if ((++n & 1023) === 0 && ctx.late()) { late = true; break; }
    }
    if (late && opts.rest) total += opts.rest();
    for (const row of shown) while (row.length < cols.length) row.push('');
    const columns = cols.map(done);
    return { sheet: { name, total, columns, rows: shown }, width, late, findings: t };
}

module.exports = { build, isHeader };
