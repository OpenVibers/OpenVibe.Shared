'use strict';
/**
 * openvibe-shared/look-boot — the look before first paint, for a page whose theme-loader.js loads late (deferred, as on
 * Live): theme-first.js inlined (12-29: a page that can load the file should, with theme-season.css before it; see
 * docs/first-paint.md). It paints the look this browser last painted on this site (theme-loader.js keeps it in
 * localStorage 'ov_paint'), or the one a link from another OpenVibe page just carried (?ov_look=, read only after an
 * OpenVibe page; theme-loader.js then keeps it and cleans the address). Colours only pass (no url(), no expression);
 * a season whose dates are over is left for the loader. Plan L42, 4.64.0.
 *
 *   const { BOOT, tag } = require('openvibe-shared/look-boot');
 *   `<head>${tag()}<link rel="stylesheet" …>`      first in <head>, before any stylesheet
 *
 * The token order is theme-loader.js's own (THEME_KEYS), read from it here so the two cannot drift.
 */
const fs = require('fs');
const path = require('path');

const LOADER = fs.readFileSync(path.join(__dirname, 'theme-loader.js'), 'utf8');
const KEYS = JSON.parse(LOADER.match(/const THEME_KEYS = (\[[^\]]+\]);/)[1].replace(/'/g, '"'));

// The code is theme-first.js's own (one source): its notes taken out, its lines joined.
const BOOT = fs.readFileSync(path.join(__dirname, 'theme-first.js'), 'utf8')
    .replace(/^\/\*[\s\S]*?\*\/\n/, '').replace(/^\s*\/\/.*\n/gm, '').replace(/\/\* [^*]* \*\//g, '').replace(/\n\s*/g, '').trim();

/** The inline <script> for the top of <head> (a nonce when the page's CSP uses one). */
function tag({ nonce = '' } = {}) {
    return `<script${nonce ? ` nonce="${String(nonce).replace(/[^A-Za-z0-9+/=_-]/g, '')}"` : ''}>${BOOT}</script>`;
}

module.exports = { BOOT, tag, KEYS };
