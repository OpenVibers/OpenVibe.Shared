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
// Read more keeps white words on the post's own hue (12-13, UI notes #904 #911: a yellow post's button was white on
// hsl(60 80% 48%), 1.47:1; 45 of 72 hues were under 4.5:1). Where relative colour works, each colour keeps its hue and
// colour but no more than OKLCH lightness .5 (.52 on hover): every hue measured 4.64:1 or better in Chrome.
['devblog.css', 'devblog.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
    assert.ok(src.includes('@supports (color:oklch(from red l c h)){.ovdb-btn{background:oklch(from hsl(var(--ovdb-h) 80% 48%) min(l,.5) c h)}.ovdb-btn:hover{background:oklch(from hsl(var(--ovdb-h) 85% 56%) min(l,.52) c h)}}'), `${f}: Read more's colour is capped for white words`);
});
console.log('devblog-card-ink: a devblog card\'s title follows the theme; Read more stays readable on every hue');
