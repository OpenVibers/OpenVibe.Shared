'use strict';
// A unified diff or a patch: files, lines added and removed, and the hunks.
const { num, clip } = require('../util');

const looks = (h) => /^diff --git /m.test(h) || /^--- \S.*\r?\n\+\+\+ \S.*\r?\n@@ -\d/m.test(h);

module.exports = {
    kind: 'diff',
    sniff(p) {
        const h = p.textHead();
        if (h === null) return 0;
        if (looks(h)) return 0.9;
        return ['diff', 'patch'].includes(p.ext) ? 0.6 : 0;
    },
    read(p, ctx) {
        const t = p.text();
        if (t === null) return null;
        const files = [];
        let file = null, hunk = null, shownLines = 0, n = 0, added = 0, removed = 0;
        const start = (path) => { file = { path, added: 0, removed: 0, hunks: [] }; files.push(file); hunk = null; };
        let left = 0, right = 0;   // lines the open hunk still has on each side
        for (const line of t.split(/\r?\n/)) {
            if ((++n & 4095) === 0 && ctx.late()) break;
            if (left > 0 || right > 0) {
                const c = line[0];
                if (c === '+') { file.added++; added++; right--; } else if (c === '-') { file.removed++; removed++; left--; } else if (c === '\\') { /* no newline at end */ } else { left--; right--; }
                if (shownLines < 3000 && hunk) { hunk.lines.push(clip(line, 1000)); shownLines++; }
                continue;
            }
            let m;
            if ((m = /^diff --git a\/(.*) b\/(.*)$/.exec(line))) { start(m[2]); continue; }
            if (/^--- /.test(line)) { if (!file || file.hunks.length || file.minus) start(line.slice(4).replace(/^a\//, '').replace(/\t.*$/, '')); file.minus = true; continue; }
            if ((m = /^\+\+\+ (?:b\/)?(.*?)(?:\t.*)?$/.exec(line))) { if (!file) start(m[1]); else if (m[1] !== '/dev/null') file.path = m[1]; continue; }
            if ((m = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line))) {
                if (!file) start('');
                left = m[1] === undefined ? 1 : Number(m[1]);
                right = m[2] === undefined ? 1 : Number(m[2]);
                hunk = file.hunks.length < 100 ? { head: clip(line, 300), lines: [] } : null;
                if (hunk) file.hunks.push(hunk);
            }
        }
        for (const f of files) delete f.minus;
        const all = t.split('\n').length;
        return { kind: 'diff', mime: 'text/x-diff', diff: { files: files.slice(0, 200) },
            cut: files.length > 200 ? { shown: 200, total: files.length, of: 'entries' } : null,
            facts: [{ label: 'Files', value: num(files.length) }, { label: 'Added', value: `${num(added)} line${added === 1 ? '' : 's'}` }, { label: 'Removed', value: `${num(removed)} line${removed === 1 ? '' : 's'}` }, { label: 'Lines', value: num(all) }],
            text: clip(t, ctx.limits.text) };
    },
};
