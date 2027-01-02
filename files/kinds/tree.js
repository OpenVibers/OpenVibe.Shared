'use strict';
// Trees: JSON, YAML, TOML and XML (without entities) as one JSON value, cut to 64 levels and the size limit.
// YAML's anchors and aliases are never expanded: an alias is the text "*name" where it stands.
const { num, size, clip } = require('../util');
const { tokens } = require('../xml');
const findings = require('../findings');
const yaml = require('../yaml');
const toml = require('../toml');

// Findings by JSON path, array places written as *: "/users/*/email". Keys are scanned as values are (a map may be
// keyed by address); a key that holds a finding stands in the path as *, so no path carries what was found.
function found(v, late) {
    const t = findings.tally();
    const stack = [[v, '']];
    let n = 0;
    while (stack.length) {
        const [x, path] = stack.pop();
        if (x && typeof x === 'object') {
            const arr = Array.isArray(x);
            const ks = Object.keys(x);
            for (let i = ks.length - 1; i >= 0; i--) {
                let part = arr ? '*' : ks[i].replace(/~/g, '~0').replace(/\//g, '~1').slice(0, 100);
                if (!arr && ks[i].length >= 7) {
                    const hs = findings.hits(ks[i]);
                    for (const h of hs) t.add(h.what, path || '/');
                    if (hs.length) part = '*';
                }
                stack.push([x[ks[i]], `${path}/${part}`]);
            }
        } else if ((typeof x === 'string' && x.length >= 7) || (typeof x === 'number' && Math.abs(x) >= 1e7)) {
            for (const h of findings.hits(String(x))) t.add(h.what, path || '/');
        }
        if ((++n & 4095) === 0 && late()) break;
    }
    return t.list();
}

// The whole value's depth, keys and leaf values, without recursion (a file 10,000 levels deep is fine).
function measure(v, late) {
    let depth = 0, keys = 0, values = 0, n = 0;
    const stack = [[v, 1]];
    while (stack.length) {
        const [x, d] = stack.pop();
        if (x && typeof x === 'object') {
            if (d > depth) depth = d;
            const ks = Object.keys(x);
            if (!Array.isArray(x)) keys += ks.length;
            for (const k of ks) stack.push([x[k], d + 1]);
        } else values++;
        if ((++n & 16383) === 0 && late()) break;
    }
    return { depth, keys, values };
}
// A copy cut to `depth` levels, `items` members a level and `chars` a string; counts the leaf values kept.
function cut(v, depth, items, chars) {
    let kept = 0;
    const walk = (x, d) => {
        if (!x || typeof x !== 'object') { kept++; return typeof x === 'string' ? clip(x, chars) : x; }
        if (d >= depth) return '…';
        if (Array.isArray(x)) { const out = x.slice(0, items).map((y) => walk(y, d + 1)); if (x.length > items) out.push(`… ${num(x.length - items)} more`); return out; }
        const out = Object.create(null);   // a member called __proto__ is a member like any other
        const ks = Object.keys(x);
        for (const k of ks.slice(0, items)) out[k] = walk(x[k], d + 1);
        if (ks.length > items) out['…'] = `${num(ks.length - items)} more`;
        return out;
    };
    return { value: walk(v, 0), kept };
}
function shape(v, L, late) {
    const m = measure(v, late);
    let json = '', kept = 0;
    for (const [items, chars] of [[500, 2000], [100, 500], [20, 200], [5, 100]]) {
        const c = cut(v, L.depth, items, chars);
        json = JSON.stringify(c.value, null, 2);
        kept = c.kept;
        if (json.length <= L.source) break;
    }
    if (json.length > L.source) json = clip(json, L.source);
    return { tree: { json, depth: m.depth, keys: m.keys }, m, kept };
}

function fromXml(src, L, late) {
    const state = {};
    const root = Object.create(null);
    const stack = [{ node: root, name: null }];
    let skipped = 0, n = 0;
    const put = (obj, key, val) => { if (!(key in obj)) obj[key] = val; else if (Array.isArray(obj[key]) && obj[key].__many) obj[key].push(val); else { const a = [obj[key], val]; Object.defineProperty(a, '__many', { value: true }); obj[key] = a; } };
    for (const t of tokens(src, state)) {
        if ((++n & 8191) === 0 && late()) break;
        const top = stack[stack.length - 1];
        if (t.open !== undefined) {
            if (stack.length > L.depth) { skipped++; if (!t.self) stack.push({ node: null, name: t.open }); continue; }
            const el = Object.create(null);
            for (const [k, v] of Object.entries(t.attrs)) el[`@${k}`] = v;
            if (top.node) put(top.node, t.open, el);
            if (!t.self) stack.push({ node: el, name: t.open, parent: top.node });
        } else if (t.close !== undefined) {
            if (stack.length > 1) {
                const done = stack.pop();
                if (done.node && done.parent) {
                    const keys = Object.keys(done.node);
                    if (keys.length === 1 && keys[0] === '#text') {
                        const v = done.parent[done.name];
                        const text = done.node['#text'];
                        if (Array.isArray(v) && v.__many) v[v.length - 1] = text; else done.parent[done.name] = text;
                    }
                }
            }
        } else if (t.text !== undefined && top.node && t.text.trim()) {
            top.node['#text'] = clip((top.node['#text'] || '') + t.text.trim(), 20000);
        }
    }
    return { value: root, doctype: state.doctype, skipped };
}
const XML_EXT = ['xml', 'rss', 'atom', 'xsd', 'xsl', 'plist', 'kml', 'gpx', 'csproj'];
const isXml = (h, ext) => /^\ufeff?\s*(<\?xml[\s?]|<!--[\s\S]*?-->\s*<[A-Za-z_]|<[A-Za-z_][\w:.-]*[\s>/])/.test(h) && !/^\ufeff?\s*(<!doctype html|<html[\s>])/i.test(h)
    && (XML_EXT.includes(ext) || h.length >= 4096 || /<\/[A-Za-z_][\w:.-]*\s*>|\/>/.test(h));

// YAML and TOML are known by their name or type (Cargo.lock is TOML), or by a %YAML line: their bytes alone look like text.
const TEXT_TREES = {
    yaml: { name: 'YAML', mime: 'application/yaml', parse: yaml.parse },
    toml: { name: 'TOML', mime: 'application/toml', parse: toml.parse },
};
const TOML_NAMES = new Set(['cargo.lock', 'pipfile', 'poetry.lock', 'uv.lock']);
function flavor(p) {
    const base = String(p.name || '').split(/[\\/]/).pop().toLowerCase(), mime = String(p.mime || '').toLowerCase();
    if (p.ext === 'yml' || p.ext === 'yaml' || /^(?:application|text)\/(?:x-)?yaml\b/.test(mime) || /^\ufeff?%YAML[ \t]/.test(p.textHead() || '')) return 'yaml';
    if (p.ext === 'toml' || TOML_NAMES.has(base) || /^application\/toml\b/.test(mime)) return 'toml';
    return null;
}
// A YAML or TOML text as a value: { value, stop, docs, aliases } or null when nothing in it reads as a map or a list.
function parseText(text, fl, L, late) {
    const r = TEXT_TREES[fl].parse(text, L.depth, late);
    if (!r.value || typeof r.value !== 'object' || (r.stop && r.stop.why === 'bad' && !Object.keys(r.value).length)) return null;
    return r;
}
function lineOf(text, at) {
    let line = 1;
    for (let i = text.indexOf('\n'); i !== -1 && i < at; i = text.indexOf('\n', i + 1)) line++;
    return line;
}
function fromText(p, fl, L, late) {
    const t = p.text();
    const r = t === null ? null : parseText(t, fl, L, late);
    if (!r) return null;
    const F = TEXT_TREES[fl], s = shape(r.value, L, late), stop = r.stop && r.stop.why;
    const extra = r.aliases ? [{ label: 'Aliases', value: `${num(r.aliases)}, not expanded` }] : [];
    return { kind: 'tree', mime: F.mime, tree: s.tree,
        cut: s.kept < s.m.values ? { shown: s.kept, total: s.m.values, of: 'values' } : null,
        facts: [{ label: 'Format', value: r.docs > 1 ? `${F.name}, ${num(r.docs)} documents` : F.name }, { label: 'Depth', value: num(s.m.depth) },
            { label: 'Keys', value: num(s.m.keys) }, { label: 'Values', value: num(s.m.values) }, ...extra, { label: 'Size', value: size(p.size) }],
        findings: findings.inText(t, late),
        text: clip(t, L.text),
        problem: stop === 'bad' ? `Line ${num(lineOf(t, r.stop.at))} of this ${F.name} could not be read, so only the part above it is shown.`
            : stop === 'deep' ? `This ${F.name} is more than ${L.depth} levels deep; the part above that is shown.` : null };
}
// What is still found in the values of a covered YAML or TOML copy (cover() makes no copy when something is).
function foundInValues(text, fl) {
    const L = { depth: 64 }, r = parseText(text, fl, L, () => false);
    return r ? found(r.value, () => false) : [];
}

module.exports = {
    kind: 'tree',
    flavor,
    foundInValues,
    sniff(p) {
        const h = p.textHead();
        if (h === null) return 0;
        if (p.json() !== undefined && typeof p.json() === 'object') return 0.8;
        if (isXml(h, p.ext)) return XML_EXT.includes(p.ext) ? 0.75 : 0.62;
        if (flavor(p)) return 0.7;
        return 0;
    },
    read(p, ctx) {
        const L = ctx.limits;
        const j = p.json();
        if (j !== undefined && typeof j === 'object') {
            const s = shape(j, L, ctx.late);
            return { kind: 'tree', mime: 'application/json', tree: s.tree,
                cut: s.kept < s.m.values ? { shown: s.kept, total: s.m.values, of: 'values' } : null,
                facts: [{ label: 'Format', value: 'JSON' }, { label: 'Depth', value: num(s.m.depth) }, { label: 'Keys', value: num(s.m.keys) }, { label: 'Values', value: num(s.m.values) }, { label: 'Size', value: size(p.size) }],
                findings: found(j, ctx.late),
                text: clip(s.tree.json, L.text),
                problem: s.m.depth > L.depth ? `This JSON is ${num(s.m.depth)} levels deep; the first ${L.depth} are shown.` : null };
        }
        const fl = flavor(p);
        if (fl) return fromText(p, fl, L, ctx.late);
        const t = p.text();
        if (t === null || !isXml(t.slice(0, 4096), p.ext)) return null;
        const x = fromXml(t, L, ctx.late);
        const s = shape(x.value, L, ctx.late);
        const entities = x.doctype && /<!ENTITY/i.test(t.slice(0, 1024 * 1024));
        return { kind: 'tree', mime: 'application/xml', tree: s.tree,
            cut: s.kept < s.m.values ? { shown: s.kept, total: s.m.values, of: 'values' } : null,
            findings: findings.inText(t, ctx.late),
            facts: [{ label: 'Format', value: 'XML' }, { label: 'Depth', value: num(s.m.depth) }, { label: 'Keys', value: num(s.m.keys) }, { label: 'Size', value: size(p.size) }],
            text: clip(t.slice(0, 256 * 1024).replace(/<[^<>]{0,2000}>/g, ' ').replace(/\s+/g, ' ').trim(), L.text),
            problem: [entities ? 'This file declares its own entities; they were not expanded.' : null, x.skipped ? `Parts deeper than ${L.depth} levels are not shown.` : null].filter(Boolean).join(' ') || null };
    },
};
