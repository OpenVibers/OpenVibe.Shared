'use strict';
// Words in a status colour wear the theme's ink, not its fill (12-13, Codex's Bright and Gruvbox Light sweeps: green "done",
// "gain" and red "failed" words drawn in --success/--danger, the colours made for fills and dots, read 2.1:1 to 3.5:1 on
// a light page). Every theme sets --success-text, --danger-text and --warning-text to read at 4.5:1 on its page and cards;
// a rule that colours words takes the ink and keeps the fill as its fallback (var(--success-text, var(--success, #…))).
// Borders, backgrounds and dots keep the fill. Every stylesheet and script Shared ships.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [];
const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name.startsWith('.') || /^(node_modules|test|tests|scripts|docs|vendor|coverage)$/.test(e.name)) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p); else if (/\.(css|js|mjs)$/.test(e.name) && !/\.min\./.test(e.name)) files.push(p);
    }
};
walk(root);
const fill = /(?<![-\w])color:\s*var\(--(success|danger|warning|error)(?=[,)])/g;
const bad = [];
for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(fill)) bad.push(`${path.relative(root, f)}: …${src.slice(Math.max(0, m.index - 50), m.index + 40).replace(/\s+/g, ' ')}`);
}
assert.deepStrictEqual(bad, [], `words in a status fill colour:\n${bad.slice(0, 20).join('\n')}`);

// Nor in a fixed bright green, red or amber made for dark pages (12-13, UI note #920: Community's trend badge ▲ 69% was
// #34d399 on its pale green, 1.9:1 in Bright). The player's error sign is drawn over the video and keeps its amber.
const fixed = /(?<![-\w])color:\s*#(34d399|4ade80|22c55e|10b981|16a34a|86efac|f87171|ef4444|dc2626|fca5a5|f59e0b|fbbf24|f5a524)\b/g;
const hexes = [];
for (const f of files) {
    if (/player\.css$/.test(f)) continue;
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(fixed)) hexes.push(`${path.relative(root, f)}: …${src.slice(Math.max(0, m.index - 50), m.index + 30).replace(/\s+/g, ' ')}`);
}
assert.deepStrictEqual(hexes, [], `words in a fixed status colour made for dark pages:\n${hexes.slice(0, 20).join('\n')}`);

// Every built-in theme's inks read on its page and card.
const { BUILTIN_THEMES } = require('../builtin-themes');
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const hex = (h) => { h = String(h || '').trim().replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); return /^[0-9a-f]{6}$/i.test(h) ? [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) : null; };
const Y = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const low = [];
for (const t of BUILTIN_THEMES) {
    const v = t.variables || {};
    for (const ink of ['--success-text', '--danger-text', '--warning-text']) {
        for (const bg of ['--bg-primary', '--bg-card']) {
            const a = hex(v[ink]), b = hex(v[bg]);
            if (!a || !b) continue;
            const [x, y] = [Y(a), Y(b)].sort((m, n) => n - m);
            if ((x + 0.05) / (y + 0.05) < 4.5) low.push(`${t.id} ${ink} on ${bg}`);
        }
    }
}
assert.deepStrictEqual(low, [], `a theme's status ink under 4.5:1:\n${low.join('\n')}`);
console.log(`status ink words: ${files.length} files colour no words in a status fill or a fixed dark-page status colour; ${BUILTIN_THEMES.length} themes' inks read at 4.5:1`);
