'use strict';
// A devblog card's title follows the theme (12-13, Codex's Bright and Gruvbox Light sweeps, UI notes #895 #905: Blog's
// older-post titles kept the component's own light ink, #eef1f6, on Bright's white page and Gruvbox Light's cream, 1.00-1.13:1).
// The cards sit on the page, not on the dark panel, so their title is the theme's --text-primary, as their summary already
// is (--text-secondary); the component's light ink stays the fallback and stays on its dark panels.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

['devblog.css', 'devblog.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    const rule = /\.ovdb-card-t\{([^}]*)\}/.exec(src);
    assert.ok(rule, `${f}: the card title rule`);
    assert.ok(/color:var\(--text-primary,var\(--ovdb-ink\)\)/.test(rule[1]), `${f}: the title is the theme's text colour: ${rule[1]}`);
    assert.ok(/\.ovdb\{[^}]*--ovdb-ink:#eef1f6/.test(src), `${f}: the component's own light ink is kept for its dark panels`);
});
console.log('devblog-card-ink: a devblog card\'s title follows the theme');
