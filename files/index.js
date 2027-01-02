'use strict';
// openvibe-shared/files: one reader for every kind of file. read(bytes, { name, mime, limits, id }) gives the
// file-view@1 model (docs/files.md); cover(bytes, { name, what }) gives the same file with personal data covered.
// A file is what its bytes say; its name only helps. Nothing in a file is run, fetched or followed, and read()
// never throws: a file it cannot read still gets a model, with plain words in `problem`.

const { LIMITS, budget, decode, looksText, size, clip, ext } = require('./util');
const findings = require('./findings');
const KINDS = require('./kinds');

const SECTION = { table: 'table', tree: 'tree', markdown: 'markdown', code: 'code', log: 'code', text: 'code', diff: 'diff', archive: 'archive',
    notebook: 'notebook', subtitles: 'subtitles', calendar: 'calendar', geo: 'geo', pdf: 'pages', image: 'media', video: 'media', audio: 'media' };

function toBuffer(bytes) {
    if (Buffer.isBuffer(bytes)) return bytes;
    if (bytes instanceof Uint8Array) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes instanceof ArrayBuffer) return Buffer.from(bytes);
    if (typeof bytes === 'string') return Buffer.from(bytes, 'utf8');
    return Buffer.alloc(0);
}

// What every kind gets to look at: the bytes, the name, and the text (decoded once, only when asked).
function probe(bytes, name, mime, ctx, full) {
    let decoded, json, jsonTried = false;
    const p = {
        bytes, name, mime, ext: ext(name), size: full, ctx,
        head: bytes.subarray(0, 4096),
        starts: (sig, at = 0) => bytes.length >= at + sig.length && bytes.subarray(at, at + sig.length).equals(Buffer.isBuffer(sig) ? sig : Buffer.from(sig, 'latin1')),
        decoded: () => decoded || (decoded = decode(bytes)),
        text: () => { const d = p.decoded(); return looksText(d.text) ? d.text : null; },
        // The file as JSON, or undefined. Only tried when the text starts like JSON.
        json: () => {
            if (jsonTried) return json;
            jsonTried = true;
            const t = p.text();
            const s = t && /^\s*[[{]/.test(t.slice(0, 256)) ? t : null;
            if (s) try { json = JSON.parse(s); } catch { json = undefined; }
            return json;
        },
        textHead: () => { const t = p.text(); return t === null ? null : t.slice(0, 4096); },
    };
    return p;
}

function read(bytes, opts) {
    opts = opts && typeof opts === 'object' ? opts : {};
    const name = typeof opts.name === 'string' ? opts.name.slice(0, 255) : '';
    const buf = toBuffer(bytes);
    const ctx = budget(opts.limits);
    const base = { v: 1, reader: 1, kind: 'binary', id: typeof opts.id === 'string' ? opts.id : null, name, mime: typeof opts.mime === 'string' && opts.mime ? opts.mime : 'application/octet-stream',
        bytes: buf.length, title: null, facts: [{ label: 'Size', value: size(buf.length) }], text: '', cut: null, findings: [], problem: null };
    try {
        return finish(base, readInner(buf, name, base.mime, ctx), ctx);
    } catch {
        return { ...base, problem: 'This file could not be read.' };
    }
}

function readInner(buf, name, mime, ctx) {
    if (!buf.length) return { kind: 'text', facts: [{ label: 'Size', value: '0 bytes' }], code: { lang: null, lines: 0, source: '' }, problem: 'This file is empty.', findings: [] };
    const over = buf.length > ctx.limits.bytesIn;
    let bytes = over ? buf.subarray(0, ctx.limits.bytesIn) : buf;
    if (over) { let end = bytes.length; while (end > bytes.length - 4 && (bytes[end - 1] & 0xc0) === 0x80) end--; if (end > 0 && bytes[end - 1] >= 0xc0) end--; bytes = bytes.subarray(0, end); }
    const p = probe(bytes, name, mime, ctx, buf.length);
    const ranked = [];
    for (const k of KINDS) {
        let score = 0;
        try { score = Number(k.sniff(p)) || 0; } catch { score = 0; }
        if (score > 0) ranked.push([score, k]);
    }
    ranked.sort((a, b) => b[0] - a[0]);
    let part = null;
    for (const [, k] of ranked) {
        try { part = k.read(p, ctx); } catch { part = null; }
        if (part) { part.kind = part.kind || k.kind; break; }
        if (ctx.late()) break;
    }
    if (!part) part = { kind: 'binary', problem: 'What is inside this file cannot be shown.' };
    if (!part.findings && (SECTION[part.kind] === 'code' || part.kind === 'markdown' || part.kind === 'diff' || part.kind === 'subtitles' || part.kind === 'calendar')) {
        const t = p.text();
        part.findings = t ? findings.inText(t, ctx.late) : [];
    }
    const problems = [part.problem, TEXTUAL.has(part.kind) ? decodedProblem(p) : null, over ? `Only the first ${size(ctx.limits.bytesIn)} of this file were read.` : null];
    part.problem = problems.filter(Boolean).join(' ') || null;
    return part;
}
const TEXTUAL = new Set(['table', 'tree', 'markdown', 'code', 'log', 'text', 'diff', 'notebook', 'subtitles', 'calendar', 'geo']);
const decodedProblem = (p) => { try { return p.text() !== null ? p.decoded().problem : null; } catch { return null; } };

// The model, whole: defaults for what a kind left out, the clock's word, and the 200 KB limit.
function finish(base, part, ctx) {
    const kind = part.kind;
    const m = { ...base, kind, mime: part.mime || base.mime, title: part.title ? clip(part.title, 300) : null,
        facts: (part.facts && part.facts.length ? part.facts : base.facts).slice(0, 6), text: clip(part.text || '', ctx.limits.text),
        cut: part.cut || null, findings: part.findings || [], problem: part.problem || null };
    const section = SECTION[kind];
    if (section && part[section]) m[section] = part[section];
    if (ctx.late()) m.problem = [m.problem, 'This file took too long to read, so only part of it is shown.'].filter(Boolean).join(' ');
    fit(m, ctx.limits.modelBytes);
    return m;
}

// Halve the largest list or string until the model is small enough, then say what is shown.
function fit(m, max) {
    const measure = () => Buffer.byteLength(JSON.stringify(m));
    for (let i = 0; i < 60 && measure() > max; i++) {
        let best = null;
        const walk = (node, parent, key, depth) => {
            if (depth > 12 || node === null || typeof node !== 'object') {
                if (typeof node === 'string' && parent && key !== 'text' && (!best || node.length > best.size)) best = { parent, key, size: node.length, str: true };
                return node && typeof node === 'string' ? node.length : 8;
            }
            let total = 0;
            for (const k of Object.keys(node)) total += walk(node[k], node, k, depth + 1) + k.length + 4;
            if (Array.isArray(node) && node.length > 1 && (!best || total > best.size)) best = { parent, key, size: total, str: false };
            return total;
        };
        for (const k of Object.keys(m)) if (k !== 'text' && k !== 'findings') walk(m[k], m, k, 0);
        if (!best) break;
        const v = best.parent[best.key];
        best.parent[best.key] = best.str ? clip(v, Math.floor(v.length / 2)) : v.slice(0, Math.ceil(v.length / 2));
    }
    if (m.table && m.table.sheets && m.table.sheets[0] && m.cut && m.cut.of === 'rows') m.cut.shown = m.table.sheets[0].rows.length;
    if (m.code && m.cut && m.cut.of === 'lines') m.cut.shown = m.code.source.split('\n').length;
    if (m.markdown && m.cut && m.cut.of === 'lines') m.cut.shown = m.markdown.source.split('\n').length;
    if (m.archive && m.cut && m.cut.of === 'entries') m.cut.shown = m.archive.entries.length;
    if (m.cut && m.cut.shown >= m.cut.total) m.cut = null;
    return m;
}

// The same file with its personal data covered: { bytes, covered: [{ what, count }], problem }.
// Tables (CSV, TSV, JSON Lines), JSON, YAML, TOML, Markdown, logs, code and plain text are covered; other kinds are refused in words.
const plain = (all, hex) => { const c = hex ? String.fromCharCode(parseInt(hex, 16)) : ''; return c && c !== '"' && c !== '\\' && c !== '\x7f' ? c : all; };
const word = (all, a, b, c) => { const ch = String.fromCharCode(parseInt(a || b || c || '0', 16)); return /^[A-Za-z0-9@._%+-]$/.test(ch) ? ch : all; };
const TEXT_TREES = { 'application/yaml': 'yaml', 'application/toml': 'toml' };
const COVERS = new Set(['table', 'tree', 'markdown', 'log', 'code', 'text', 'diff']);
function cover(bytes, opts) {
    opts = opts && typeof opts === 'object' ? opts : {};
    const buf = toBuffer(bytes);
    const model = read(buf, { name: opts.name, limits: { ms: LIMITS.ms } });
    const what = Array.isArray(opts.what) ? opts.what.filter((w) => findings.WHAT.includes(w)) : null;
    const refuse = (problem) => ({ bytes: null, covered: [], problem });
    if (buf.length > LIMITS.bytesIn) return refuse(`Files over ${size(LIMITS.bytesIn)} cannot be covered.`);
    if (!COVERS.has(model.kind)) return refuse(`A covered copy can be made of tables, text, JSON, YAML, TOML, Markdown and logs, not of this ${model.kind === 'binary' ? 'file' : model.kind + ' file'}.`);
    const d = decode(buf);
    if (model.kind === 'table' && !looksText(d.text)) return refuse('A covered copy can be made of CSV, TSV and JSON Lines tables, not of a spreadsheet.');
    const fl = model.kind === 'tree' && TEXT_TREES[model.mime];
    if (model.kind === 'tree' && !fl && !/^\s*[[{]/.test(d.text.slice(0, 256))) return refuse('A covered copy can be made of JSON, YAML and TOML, not yet of XML.');
    // JSON may write any letter as \\u0040: plain letters first, so nothing hides behind its spelling. YAML and TOML
    // strings may also write \\x40 and \\U00000040; only letters, digits and @._%+- come back, so no quote or # changes the file.
    const text = fl ? d.text.replace(/\\(?:u00([2-7][0-9a-fA-F])|x([2-7][0-9a-fA-F])|U000000([2-7][0-9a-fA-F])|[\s\S])/g, word)
        : /^\s*[[{]/.test(d.text.slice(0, 256)) ? d.text.replace(/\\(?:u00([2-7][0-9a-fA-F])|[\s\S])/g, plain) : d.text;
    const out = findings.coverText(text, what);
    // What a value still holds after covering (a line break a string joins away, say) means no copy at all.
    if (fl && require('./kinds/tree').foundInValues(out.text, fl).some((f) => !what || !what.length || what.includes(f.what))) {
        return refuse('Part of this file is written in a way that cannot be covered safely, so no copy was made.');
    }
    const bom = buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf ? '\ufeff' : '';
    return { bytes: Buffer.from(bom + out.text, 'utf8'), covered: out.covered, problem: null };
}

// readSafe() and coverSafe() are the same two in a thread of their own with a hard stop: what a service uses for a file
// somebody sent (files/safe.js).
module.exports = { read, cover, KINDS, LIMITS, WHAT: findings.WHAT,
    readSafe: (bytes, opts) => require('./safe').readSafe(bytes, opts), coverSafe: (bytes, opts) => require('./safe').coverSafe(bytes, opts) };
