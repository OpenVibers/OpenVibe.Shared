'use strict';
// Abyss and Bright, the two monochrome themes (12-13, the owner on the Wallet in Abyss: "the bright white borders on this
// theme are kinda ugly"; Codex's Abyss and Bright sweeps found pure-white and near-black outlines and selected states on ten
// sites). Their accent is what sites draw lines and selected states in, so it must stand out from the page (3:1 or more)
// without glaring (12:1 at most: #ffffff on black was 21:1, #111 on white 18.9:1), and a button's label (the derived
// --on-accent) must read on it (4.5:1).
const assert = require('assert');
const { BUILTIN_THEMES } = require('../builtin-themes');

const hex = (h) => { let x = String(h || '').replace('#', ''); if (x.length === 3) x = x.split('').map((c) => c + c).join(''); const n = parseInt(x, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a, b) => { const [x, y] = [lum(hex(a)), lum(hex(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

for (const slug of ['abyss', 'bright']) {
    const v = BUILTIN_THEMES.find((t) => t.slug === slug).variables;
    const page = ratio(v['--accent'], v['--bg-primary']);
    assert.ok(page >= 3, `${slug}: the accent stands out from the page (${page.toFixed(2)}:1)`);
    assert.ok(page <= 12, `${slug}: the accent does not glare against the page (${page.toFixed(2)}:1; #ffffff on black is 21:1)`);
    const label = ratio(v['--on-accent'], v['--accent']);
    assert.ok(label >= 4.5, `${slug}: a button's label reads on the accent (${label.toFixed(2)}:1)`);
}
console.log('theme-monochrome-accents: Abyss and Bright accents stand out without glaring; labels read on them');
