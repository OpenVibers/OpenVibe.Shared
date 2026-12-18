'use strict';
// theme-loader.js maps the status names some sites use (--error, --error-text, --ok, --warn) onto the theme's own
// readable status colours, at zero specificity so a site's own value still wins (4.86.0). Before, no theme set them
// and each site's fallback literal (#ef4444, #34d399, #fbbf24) showed, pale on light themes.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'theme-loader.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'theme-loader.css'), 'utf8');
assert.ok(CSS.includes(':where(html){--error:var(--danger);--error-text:var(--danger-text);--ok:var(--success-text);--warn:var(--warning-text);--accent-text:var(--accent-strong);'), 'zero specificity: a site that defines --error keeps its own');
const pairs = [['--error', '--danger'], ['--error-text', '--danger-text'], ['--ok', '--success-text'], ['--warn', '--warning-text'], ['--accent-text', '--accent-strong']];
pairs.forEach(([name, token]) => {
    assert.ok(CSS.includes(`${name}:var(${token})`), `${name} is the theme's ${token}`);
    assert.ok(SRC.includes(`'${token}'`), `${token} is one of the theme keys every theme sets`);
});
assert.match(SRC, /cssLink\('ov-display-css', 'theme-loader\.css', TRY_REV\['theme-loader\.css'\]\)/, 'linked with the display stylesheet, on every page');
console.log('status aliases: all checks passed');
