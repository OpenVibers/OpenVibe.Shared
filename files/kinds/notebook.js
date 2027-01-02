'use strict';
// Jupyter notebooks (.ipynb): markdown, code and their text outputs, in order. Pictures in outputs are left out.
const { num, clip } = require('../util');

const src = (s) => (Array.isArray(s) ? s.join('') : typeof s === 'string' ? s : '');
const isNotebook = (j) => j && typeof j === 'object' && !Array.isArray(j) && Array.isArray(j.cells) && (j.nbformat !== undefined || j.metadata !== undefined);

module.exports = {
    kind: 'notebook',
    sniff: (p) => (p.textHead() !== null && isNotebook(p.json()) ? 0.95 : 0),
    read(p, ctx) {
        const j = p.json();
        if (!isNotebook(j)) return null;
        const cells = [];
        let code = 0, md = 0, images = 0;
        for (const c of j.cells) {
            if (!c || typeof c !== 'object') continue;
            if (c.cell_type === 'markdown') md++;
            if (c.cell_type === 'code') code++;
            if (cells.length < 200) cells.push({ type: c.cell_type === 'markdown' ? 'markdown' : 'code', source: clip(src(c.source), 4000), image: null });
            for (const o of Array.isArray(c.outputs) ? c.outputs : []) {
                if (!o || typeof o !== 'object') continue;
                const d = o.data && typeof o.data === 'object' ? o.data : {};
                if (Object.keys(d).some((k) => k.startsWith('image/'))) images++;
                const text = o.output_type === 'stream' ? src(o.text) : o.output_type === 'error' ? `${o.ename || 'Error'}: ${o.evalue || ''}` : src(d['text/plain']);
                if (text && cells.length < 200) cells.push({ type: 'output', source: clip(text, 2000), image: null });
            }
            if (ctx.late()) break;
        }
        const lang = j.metadata && j.metadata.kernelspec && j.metadata.kernelspec.language || j.metadata && j.metadata.language_info && j.metadata.language_info.name || null;
        const title = (cells.find((c) => c.type === 'markdown' && /^#\s+\S/m.test(c.source)) || {}).source;
        const all = j.cells.length;
        return { kind: 'notebook', mime: 'application/x-ipynb+json', title: title ? /^#\s+(.*)$/m.exec(title)[1].trim() : null,
            notebook: { cells },
            cut: cells.length >= 200 ? { shown: cells.length, total: all, of: 'entries' } : null,
            findings: require('../findings').inText(p.text(), ctx.late),
            facts: [{ label: 'Cells', value: num(all) }, { label: 'Code', value: num(code) }, { label: 'Text', value: num(md) }, lang ? { label: 'Language', value: String(lang) } : null, images ? { label: 'Pictures', value: num(images) } : null].filter(Boolean),
            text: clip(cells.filter((c) => c.type !== 'output').map((c) => c.source).join('\n\n'), ctx.limits.text) };
    },
};
