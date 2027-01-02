'use strict';
// openvibe-shared/files: an XLSX workbook's sheets as rows of text: shared strings, several sheets, dates as ISO text
// and numbers as the sheet shows them (decimals, thousands, percent). Formulas are never run: a cell shows the value
// the workbook saved with it. A password-locked workbook is not a zip at all but an OLE file, found by cfb().
const zip = require('./zip');
const { tokens } = require('./xml');
const { size } = require('./util');

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const isWorkbook = (b) => b.includes('xl/workbook.xml', Math.max(0, b.length - 4 * 1024 * 1024), 'latin1') || b.subarray(0, 65536).includes('xl/workbook.xml', 0, 'latin1');
const u16 = (s) => Buffer.from(s, 'utf16le');
// An OLE file: 'locked' when it holds an encrypted workbook, 'xls' for an old one, else null.
function cfb(b, ext) {
    if (b.includes(u16('EncryptionInfo')) && !['docx', 'doc', 'pptx', 'ppt'].includes(ext)) return 'locked';
    if (b.includes(u16('Workbook')) || b.includes(u16('Book')) && ext === 'xls') return 'xls';
    return null;
}

const MAX_SHEETS = 20, MAX_COL = 1000;
const BUILTIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'yyyy-mm-dd', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
    18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm', 37: '#,##0 ;(#,##0)', 38: '#,##0 ;[Red](#,##0)', 39: '#,##0.00;(#,##0.00)',
    40: '#,##0.00;[Red](#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mmss.0', 48: '##0.0E+0', 49: '@' };
for (let i = 27; i <= 36; i++) BUILTIN[i] = 'yyyy-mm-dd';
for (let i = 50; i <= 58; i++) BUILTIN[i] = 'yyyy-mm-dd';

const strip = (code) => code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '').replace(/[_*]./g, '');
const isDate = (code) => /[dmyhs]/i.test(strip(code)) && !/^[#0.,%E+\-\s?/]*$/.test(strip(code));
const pad = (n, w = 2) => String(n).padStart(w, '0');

function showDate(serial, code, d1904) {
    const ms = Math.round((serial - (d1904 ? 24107 : 25569)) * 86400000);
    const d = new Date(serial < 61 && !d1904 ? ms + 86400000 : ms);
    if (Number.isNaN(d.getTime())) return String(serial);
    const c = strip(code).toLowerCase();
    const hasDate = /[dy]/.test(c) || (/m/.test(c) && !/[hs]/.test(c));
    const hasTime = /[hs]/.test(c);
    const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    if (hasDate && hasTime) return `${date}T${time}`;
    return hasTime ? time : date;
}
function showNumber(v, code) {
    const x = Number(v);
    if (!Number.isFinite(x)) return v;
    if (!code || code === 'General' || code === '@') return /\d{16,}/.test(v.replace('.', '')) ? String(Number(x.toPrecision(15))) : v;
    const sections = code.split(';');
    const sec = x < 0 && sections[1] ? sections[1] : sections[0];
    const lits = [];
    const bare = sec.replace(/"([^"]*)"/g, (m, t) => { lits.push(t); return '\u0001'; }).replace(/\[[^\]]*\]/g, '').replace(/\\(.)/g, (m, c) => { lits.push(c); return '\u0001'; }).replace(/[_*]./g, '');
    const m = /[#0?][#0?,]*(\.[#0?]+)?(E[+-]0+)?%?/i.exec(bare);
    if (!m) return v;
    const fmt = m[0];
    const decimals = m[1] ? m[1].length - 1 : 0;
    const percent = bare.includes('%');
    let y = percent ? x * 100 : x;
    if (x < 0 && sections[1]) y = Math.abs(y);
    let s;
    if (m[2]) s = y.toExponential(decimals).toUpperCase().replace(/E([+-])(\d)$/, 'E$10$2');
    else {
        s = Math.abs(y).toFixed(decimals);
        if (/,/.test(fmt.split('.')[0])) { const [a, b] = s.split('.'); s = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? `.${b}` : ''); }
        if (y < 0) s = `-${s}`;
    }
    let li = 0;
    const out = bare.slice(0, m.index) + s + (fmt.endsWith('%') ? '%' : '') + bare.slice(m.index + fmt.length);
    return out.replace(/\u0001/g, () => lits[li++] || '').replace(/\s+$/, '').trim();
}

function xmlOf(b, map, path, ctx, cap) {
    const e = map.get(path);
    if (!e) return null;
    const out = zip.open(b, e, ctx, cap);
    return out ? out.toString('utf8') : null;
}
function colIndex(ref) {
    let n = 0;
    for (let i = 0; i < ref.length; i++) { const c = ref.charCodeAt(i); if (c < 65 || c > 90) break; n = n * 26 + (c - 64); }
    return n - 1;
}

function read(b, ctx) {
    const { entries } = zip.list(b, 20000);
    const map = new Map(entries.map((e) => [e.path.replace(/^\//, ''), e]));
    const problems = [];
    const wb = xmlOf(b, map, 'xl/workbook.xml', ctx, 8 * 1024 * 1024);
    if (!wb) return { sheets: [], problem: map.has('xl/workbook.xml') && map.get('xl/workbook.xml').locked ? 'This sheet is locked with a password.' : 'This workbook could not be opened.' };
    const rels = new Map();
    for (const t of tokens(xmlOf(b, map, 'xl/_rels/workbook.xml.rels', ctx, 8 * 1024 * 1024) || '')) if (t.open === 'Relationship') rels.set(t.attrs.Id, t.attrs.Target);
    const list = [];
    let d1904 = false;
    for (const t of tokens(wb)) {
        if (t.open === 'workbookPr' && /^(1|true)$/.test(t.attrs.date1904 || '')) d1904 = true;
        if (t.open === 'sheet') list.push({ name: t.attrs.name || `Sheet ${list.length + 1}`, rid: t.attrs['r:id'] || Object.entries(t.attrs).find(([k]) => /:id$/.test(k))?.[1] });
    }
    const strings = [];
    const sst = xmlOf(b, map, 'xl/sharedStrings.xml', ctx, 64 * 1024 * 1024);
    if (sst) {
        let cur = null, inT = false, skip = 0, n = 0;
        for (const t of tokens(sst)) {
            if (t.open === 'si') cur = '';
            else if (t.close === 'si') { strings.push(cur || ''); cur = null; }
            else if (t.open === 'rPh' && !t.self) skip++;
            else if (t.close === 'rPh') skip--;
            else if (t.open === 't' && !t.self) inT = true;
            else if (t.close === 't') inT = false;
            else if (t.text !== undefined && inT && cur !== null && !skip && cur.length < 32768) cur += t.text;
            if ((++n & 8191) === 0 && ctx.late()) break;
        }
    }
    const fmts = { ...BUILTIN }, xfs = [];
    const styles = xmlOf(b, map, 'xl/styles.xml', ctx, 16 * 1024 * 1024);
    if (styles) {
        let inXfs = false;
        for (const t of tokens(styles)) {
            if (t.open === 'numFmt') fmts[t.attrs.numFmtId] = t.attrs.formatCode || '';
            if (t.open === 'cellXfs') inXfs = !t.self;
            if (t.close === 'cellXfs') inXfs = false;
            if (inXfs && t.open === 'xf') xfs.push(Number(t.attrs.numFmtId || 0));
        }
    }
    const sheets = [];
    for (const s of list.slice(0, MAX_SHEETS)) {
        if (ctx.late()) break;
        let target = rels.get(s.rid) || '';
        target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
        const e = map.get(target);
        if (e && e.locked) { problems.push('This sheet is locked with a password.'); break; }
        const xml = xmlOf(b, map, target, ctx);
        if (xml === null) { if (ctx.tooBig) break; continue; }
        sheets.push({ name: s.name, rows: rowsOf(xml, strings, fmts, xfs, d1904, ctx) });
    }
    if (list.length > MAX_SHEETS) problems.push(`Only the first ${MAX_SHEETS} of ${list.length} sheets are read.`);
    if (ctx.tooBig) problems.push(`This workbook unpacks to more than ${size(ctx.limits.unpacked)}, so only part of it was read.`);
    return { sheets, problem: [...new Set(problems)].join(' ') || null };
}

function rowsOf(xml, strings, fmts, xfs, d1904, ctx) {
    const rows = [];
    let row = null, cell = null, inV = false, inT = false, n = 0;
    for (const t of tokens(xml)) {
        if ((++n & 8191) === 0 && ctx.late()) break;
        if (t.open === 'row') { row = []; if (t.self) { rows.push(row); row = null; } }
        else if (t.close === 'row') { if (row) rows.push(row); row = null; }
        else if (t.open === 'c' && row) {
            const at = t.attrs.r ? colIndex(t.attrs.r) : row.length;
            cell = { at: at >= 0 ? at : row.length, type: t.attrs.t || 'n', style: Number(t.attrs.s || 0), v: '' };
            if (t.self) { cell = null; }
        } else if (t.close === 'c' && cell && row) {
            if (cell.at < MAX_COL) { while (row.length < cell.at) row.push(''); row[cell.at] = value(cell, strings, fmts, xfs, d1904); }
            cell = null;
        } else if (t.open === 'v' && !t.self) inV = true;
        else if (t.close === 'v') inV = false;
        else if (t.open === 't' && !t.self) inT = true;
        else if (t.close === 't') inT = false;
        else if (t.text !== undefined && cell && (inV || (inT && cell.type === 'inlineStr')) && cell.v.length < 32768) cell.v += t.text;
    }
    return rows;
}
function value(c, strings, fmts, xfs, d1904) {
    const v = c.v;
    switch (c.type) {
        case 's': return strings[Number(v)] !== undefined ? strings[Number(v)] : '';
        case 'b': return v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
        case 'str': case 'inlineStr': case 'e': case 'd': return v;
        default: {
            if (v === '') return '';
            const code = fmts[xfs[c.style]] || '';
            return code && isDate(code) && Number.isFinite(Number(v)) ? showDate(Number(v), code, d1904) : showNumber(v, code);
        }
    }
}

module.exports = { read, isWorkbook, cfb, MIME, showNumber, showDate };
