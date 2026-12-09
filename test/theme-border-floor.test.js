'use strict';
// Lines read against the cards they edge (builtin-themes.js deriveTokens, BORDER_FLOOR; 12-09, Codex's walk:
// openvibe.design's "Lines against cards" check failed on the default Vibe at 1.24:1 and on Abyss at 1.14:1, and on
// 23 of 50 themes). Every built-in theme, and the loader's generated rows, hold --border at 1.3:1 on --bg-card; a
// border that already read is left exactly as the theme set it.
//   node test/theme-border-floor.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const themes = require('../builtin-themes');

const { BUILTIN_THEMES, BORDER_FLOOR, hexToRgb, contrast, deriveTokens } = themes;
assert.strictEqual(BORDER_FLOOR, 1.3);
for (const t of BUILTIN_THEMES) {
    const v = t.variables;
    const line = hexToRgb(v['--border']);
    const card = hexToRgb(v['--bg-card']);
    if (!line || !card) continue;
    assert.ok(contrast(line, card) >= BORDER_FLOOR, `${t.slug}: --border ${v['--border']} on --bg-card ${v['--bg-card']} is ${contrast(line, card).toFixed(2)}:1`);
}

// The loader's rows are generated from the derived themes (scripts/build-theme-loader.js): the same borders.
const loader = fs.readFileSync(path.join(__dirname, '..', 'theme-loader.js'), 'utf8');
const vibe = BUILTIN_THEMES.find((t) => t.slug === 'vibe').variables['--border'];
assert.ok(loader.includes(`'${vibe}'`), `the loader carries Vibe's held border ${vibe}`);

// A border that reads is kept as set; one under the floor moves the right way.
const kept = deriveTokens({ '--bg-card': '#131c2e', '--border': '#3a4a6a' }, 'dark');
assert.strictEqual(kept['--border'], '#3a4a6a');
const darkUp = deriveTokens({ '--bg-card': '#131c2e', '--border': '#1f2d47' }, 'dark');
assert.ok(contrast(hexToRgb(darkUp['--border']), hexToRgb('#131c2e')) >= BORDER_FLOOR && darkUp['--border'] !== '#1f2d47', 'dark: lighter');
const lightDown = deriveTokens({ '--bg-card': '#ffffff', '--border': '#f2f2f2' }, 'light');
assert.ok(contrast(hexToRgb(lightDown['--border']), [255, 255, 255]) >= BORDER_FLOOR && lightDown['--border'] !== '#f2f2f2', 'light: darker');
console.log(`theme-border-floor: ${BUILTIN_THEMES.length} themes hold their lines at ${BORDER_FLOOR}:1 on cards`);
