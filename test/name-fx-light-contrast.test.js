'use strict';
// Name effects read at 4.5:1 on a highlighted message in a light theme (4.388.0; UI note #446: the neon green #047857
// read 4.48:1 on #e1e9f3).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const css = fs.readFileSync(path.join(__dirname, '..', 'items.css'), 'utf8');
const lum = (h) => { const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
for (const fx of ['neon', 'glitch']) {
    const m = css.match(new RegExp('html\\[data-theme-mode="light"\\] \\.name-fx-' + fx + ' \\{ color: #([0-9a-f]{6}) !important;'));
    assert.ok(m, fx + ' has a light colour');
    assert.ok(ratio(m[1], 'e1e9f3') >= 4.5, fx + ' reads at 4.5:1 on a highlighted message (' + ratio(m[1], 'e1e9f3').toFixed(2) + ')');
}
console.log('name-fx-light-contrast: name effects read at 4.5:1 on a light highlight: passed');
