'use strict';
// Trees: JSON and XML (without entities) as one JSON value, cut to 64 levels and the size limit.
// YAML and TOML are read as code until their readers come.
const { num, size, clip } = require('../util');
const { tokens } = require('../xml');
const findings = require('../findings');

// Findings by JSON path, array places written as *: "/users/*/email".
function found(v, late) {
    const t = findings.tally();
    const stack = [[v, '']];
    let n = 0;
    while (stack.length) {
        const [x, path] = stack.pop();
        if (x && typeof x === 'object') {
            const arr = Array.isArray(x);
            const ks = Object.keys(x);
            for (let i = ks.length - 1; i >= 0; i--) stack.push([x[ks[i]], `${path}/${arr ? '*' : ks[i].replace(/~/g, '~0').replace(/\//g, '~1').slice(0, 100)}`]);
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

module.exports = {
    kind: 'tree',
    sniff(p) {
        const h = p.textHead();
        if (h === null) return 0;
        if (p.json() !== undefined && typeof p.json() === 'object') return 0.8;
        if (isXml(h, p.ext)) return XML_EXT.includes(p.ext) ? 0.75 : 0.62;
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
