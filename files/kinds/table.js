'use strict';
// Tables: CSV, TSV and other separators found by looking, JSON Lines, a JSON array of objects, and XLSX workbooks.
const { num, size, clip } = require('../util');
const sheet = require('../sheet');
const xlsx = require('../xlsx');
const { WHAT } = require('../findings');

const SEPARATORS = [[',', 'Comma'], ['\t', 'Tab'], [';', 'Semicolon'], ['|', 'Bar']];

// Rows of a delimited text, quotes as RFC 4180 has them; a bare quote inside a field is kept as it is.
function* delimited(t, sep, state = {}) {
    const n = t.length;
    let i = t.charCodeAt(0) === 0xfeff ? 1 : 0;
    const s = sep.charCodeAt(0);
    while (i < n) {
        const row = [];
        for (;;) {
            let v = '';
            if (t.charCodeAt(i) === 34) {
                i++;
                for (;;) {
                    const q = t.indexOf('"', i);
                    if (q < 0) { v += t.slice(i); i = n; break; }
                    v += t.slice(i, q);
                    if (t.charCodeAt(q + 1) === 34) { v += '"'; i = q + 2; continue; }
                    i = q + 1;
                    break;
                }
                let j = i;
                while (j < n && t.charCodeAt(j) !== s && t.charCodeAt(j) !== 10 && t.charCodeAt(j) !== 13) j++;
                v += t.slice(i, j);
                i = j;
            } else {
                let j = i;
                while (j < n) { const c = t.charCodeAt(j); if (c === s || c === 10 || c === 13) break; j++; }
                v = t.slice(i, j);
                i = j;
            }
            row.push(v);
            const c = t.charCodeAt(i);
            if (c === s) { i++; if (i >= n) { row.push(''); break; } continue; }
            if (c === 13) i++;
            if (t.charCodeAt(i) === 10) i++;
            break;
        }
        state.at = i;
        if (!(row.length === 1 && row[0] === '')) yield row;
    }
}
// The separator that splits the first lines into the same number of fields, most often.
function findSeparator(head) {
    const lines = head.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
    if (lines.length > 1 && head.length >= 4096) lines.pop();   // the last line of a sample may be cut
    let best = null;
    for (const [sep, label] of SEPARATORS) {
        const counts = lines.map((l) => { let k = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) k++; } return k; });
        const freq = new Map();
        for (const k of counts) if (k > 0) freq.set(k, (freq.get(k) || 0) + 1);
        let mode = 0, times = 0;
        for (const [k, f] of freq) if (f > times || (f === times && k > mode)) { mode = k; times = f; }
        const share = lines.length ? times / lines.length : 0;
        const score = share * (1 + Math.min(mode, 10) / 20);
        if (mode > 0 && (!best || score > best.score)) best = { sep, label, score, share, lines: lines.length };
    }
    return best;
}
function* jsonRows(list, keys) {
    for (const o of list) yield keys.map((k) => cell(o && typeof o === 'object' ? o[k] : undefined));
}
const cell = (v) => (v === null || v === undefined ? '' : typeof v === 'object' ? clip(JSON.stringify(v), 2000) : String(v));
function keysOf(list) {
    const keys = [], seen = new Set();
    for (const o of list.slice(0, 1000)) if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
    return keys;
}
function jsonl(t, ctx) {
    const out = [];
    let at = 0, bad = 0, n = 0;
    while (at < t.length) {
        const nl = t.indexOf('\n', at);
        const line = t.slice(at, nl < 0 ? t.length : nl).trim();
        at = nl < 0 ? t.length : nl + 1;
        if (!line) continue;
        try { const o = JSON.parse(line); if (o && typeof o === 'object' && !Array.isArray(o)) out.push(o); else bad++; } catch { bad++; }
        if ((++n & 1023) === 0 && ctx.late()) break;
    }
    return { list: out, bad };
}
const objects = (v) => Array.isArray(v) && v.length > 0 && v.slice(0, 100).filter((o) => o && typeof o === 'object' && !Array.isArray(o)).length >= Math.min(v.length, 100) * 0.9;
const looksJsonl = (h) => { const l = h.split('\n').filter((x) => x.trim()).slice(0, 5); if (l.length > 1 && h.length >= 4096) l.pop(); return l.length >= 2 && l.every((x) => { try { const o = JSON.parse(x); return o && typeof o === 'object' && !Array.isArray(o); } catch { return false; } }); };

function model(sheets, format, extra, ctx) {
    const first = sheets[0];
    const s = first.sheet;
    const columns = first.width > ctx.limits.columns ? `${num(first.width)} (${ctx.limits.columns} shown)` : num(first.width);
    const lines = s.rows.slice(0, 20).map((r) => r.join('\t'));
    return {
        kind: 'table', mime: extra.mime,
        table: { sheets: sheets.map((x) => x.sheet) },
        cut: s.total > s.rows.length ? { shown: s.rows.length, total: s.total, of: 'rows' } : null,
        findings: mergeCounts(sheets),
        facts: [{ label: 'Rows', value: num(s.total) }, { label: 'Columns', value: columns }, sheets.length > 1 ? { label: 'Sheets', value: num(sheets.length) } : null,
            { label: 'Format', value: format }, extra.separator ? { label: 'Separator', value: extra.separator } : null, { label: 'Size', value: size(extra.size) }].filter(Boolean),
        text: `${format} table, ${num(s.total)} rows. Columns: ${s.columns.map((c) => c.name).join(', ')}.\n${lines.join('\n')}`,
        problem: extra.problem || null,
    };
}
// Findings of all sheets: counts add up; places say the sheet when there are several.
function mergeCounts(sheets) {
    const by = new Map();
    for (const x of sheets) for (const f of x.findings.list()) {
        const have = by.get(f.what) || { what: f.what, count: 0, where: [] };
        have.count += f.count;
        for (const w of f.where) { const place = sheets.length > 1 ? `${x.sheet.name}: ${w}` : w; if (!have.where.includes(place) && have.where.length < 20) have.where.push(place); }
        by.set(f.what, have);
    }
    return WHAT.filter((w) => by.has(w)).map((w) => by.get(w));
}

module.exports = {
    kind: 'table',
    sniff(p) {
        if (p.starts('PK\x03\x04')) return xlsx.isWorkbook(p.bytes) ? 0.95 : 0;
        if (p.starts(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return xlsx.cfb(p.bytes, p.ext) ? 0.9 : 0;
        const h = p.textHead();
        if (h === null) return 0;
        const j = p.json();
        if (objects(j)) return 0.85;
        if (looksJsonl(h)) return 0.85;
        if (['jsonl', 'ndjson'].includes(p.ext)) return 0.7;
        const sep = findSeparator(h);
        const named = ['csv', 'tsv', 'tab', 'psv', 'ssv'].includes(p.ext);
        if (named) return sep && sep.share >= 0.6 ? 0.8 : 0.62;
        return sep && sep.share >= 0.9 && sep.lines >= 3 ? 0.5 : 0;
    },
    read(p, ctx) {
        if (p.starts('PK\x03\x04')) {
            const book = xlsx.read(p.bytes, ctx);
            if (!book.sheets.length) return { kind: 'table', mime: xlsx.MIME, table: { sheets: [] }, problem: book.problem || 'This workbook has no sheets that could be read.', facts: [{ label: 'Format', value: 'Excel workbook' }, { label: 'Size', value: size(p.size) }] };
            const sheets = book.sheets.map((s) => sheet.build(s.name, s.rows, ctx, { findHeader: true }));
            return model(sheets, 'Excel workbook', { mime: xlsx.MIME, size: p.size, problem: book.problem }, ctx);
        }
        if (p.starts(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]))) {
            const c = xlsx.cfb(p.bytes, p.ext);
            return { kind: 'table', mime: c === 'locked' ? xlsx.MIME : 'application/vnd.ms-excel', table: { sheets: [] }, problem: c === 'locked' ? 'This sheet is locked with a password.' : 'Old Excel files (.xls) cannot be read yet. Saved as .xlsx or CSV it can.',
                facts: [{ label: 'Format', value: c === 'locked' ? 'Excel workbook, locked' : 'Excel 97-2003 workbook' }, { label: 'Size', value: size(p.size) }] };
        }
        const t = p.text();
        if (t === null) return null;
        const j = p.json();
        if (objects(j)) return model([sheet.build('Sheet 1', jsonRows(j, keysOf(j)), ctx, { header: keysOf(j) })], 'JSON', { mime: 'application/json', size: p.size }, ctx);
        if (looksJsonl(t.slice(0, 4096)) || ['jsonl', 'ndjson'].includes(p.ext)) {
            const { list, bad } = jsonl(t, ctx);
            if (list.length) {
                const keys = keysOf(list);
                return model([sheet.build('Sheet 1', jsonRows(list, keys), ctx, { header: keys })], 'JSON Lines', { mime: 'application/x-ndjson', size: p.size,
                    problem: bad ? `${num(bad)} line${bad === 1 ? ' is' : 's are'} not JSON objects and ${bad === 1 ? 'was' : 'were'} left out.` : null }, ctx);
            }
        }
        const sep = findSeparator(t.slice(0, 4096)) || { sep: p.ext === 'tsv' ? '\t' : ',', label: p.ext === 'tsv' ? 'Tab' : 'Comma' };
        const format = sep.sep === '\t' ? 'TSV' : 'CSV';
        const state = { at: 0 };
        const rest = () => { if (state.at >= t.length) return 0; let k = 0; for (let i = t.indexOf('\n', state.at); i !== -1; i = t.indexOf('\n', i + 1)) k++; return k + (t.endsWith('\n') ? 0 : 1); };
        return model([sheet.build('Sheet 1', delimited(t, sep.sep, state), ctx, { rest })], format, { mime: sep.sep === '\t' ? 'text/tab-separated-values' : 'text/csv', size: p.size, separator: sep.label }, ctx);
    },
    delimited, findSeparator,
};
