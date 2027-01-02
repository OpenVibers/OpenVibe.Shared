'use strict';
// 3D models: glTF (binary and JSON), STL (binary and text), OBJ and PLY, with what they hold counted.
const { num, size } = require('../util');

function which(p) {
    const b = p.bytes;
    if (p.starts('glTF') && b.length >= 12) return { format: 'glTF binary', mime: 'model/gltf-binary', facts: [{ label: 'Version', value: String(b.readUInt32LE(4)) }] };
    if (p.starts('ply\n') || p.starts('ply\r\n')) {
        const h = b.toString('latin1', 0, Math.min(b.length, 4096));
        const v = /element vertex (\d+)/.exec(h), f = /element face (\d+)/.exec(h);
        return { format: 'PLY', mime: 'model/ply', facts: [v ? { label: 'Points', value: num(v[1]) } : null, f ? { label: 'Faces', value: num(f[1]) } : null] };
    }
    if (b.length >= 84 && 84 + b.readUInt32LE(80) * 50 === b.length && b.readUInt32LE(80) > 0) return { format: 'STL', mime: 'model/stl', facts: [{ label: 'Triangles', value: num(b.readUInt32LE(80)) }] };
    const t = p.textHead();
    if (t === null) return null;
    if (/^\s*solid\b/.test(t) && /facet normal/.test(t)) {
        const all = p.text();
        return { format: 'STL (text)', mime: 'model/stl', facts: [{ label: 'Triangles', value: num((all.match(/facet normal/g) || []).length) }] };
    }
    const j = p.json();
    if (j && typeof j === 'object' && j.asset && typeof j.asset === 'object' && j.asset.version && (j.meshes || j.scenes || j.nodes)) {
        return { format: 'glTF', mime: 'model/gltf+json', facts: [{ label: 'Meshes', value: num(Array.isArray(j.meshes) ? j.meshes.length : 0) }, { label: 'Version', value: String(j.asset.version) }] };
    }
    const lines = t.split('\n');
    const v = lines.filter((l) => /^v\s+-?[\d.]/.test(l)).length, f = lines.filter((l) => /^f\s+\d/.test(l)).length;
    if ((p.ext === 'obj' && v) || (v >= 3 && f >= 1 && (v + f) / lines.length > 0.5)) {
        const all = p.text();
        return { format: 'OBJ', mime: 'model/obj', facts: [{ label: 'Points', value: num((all.match(/^v\s/gm) || []).length) }, { label: 'Faces', value: num((all.match(/^f\s/gm) || []).length) }] };
    }
    return null;
}

module.exports = {
    kind: 'model3d',
    sniff: (p) => (which(p) ? 0.92 : 0),
    read(p) {
        const w = which(p);
        if (!w) return null;
        const facts = [{ label: 'Format', value: w.format }, ...w.facts.filter(Boolean), { label: 'Size', value: size(p.size) }];
        return { kind: 'model3d', mime: w.mime, facts, text: `3D model: ${w.format}${w.facts.filter(Boolean).map((f) => `, ${f.value} ${f.label.toLowerCase()}`).join('')}.` };
    },
};
