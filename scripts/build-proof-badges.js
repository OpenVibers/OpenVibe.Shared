#!/usr/bin/env node
'use strict';
// Writes the proof badges (proof-badges.js: the profiles a person proved with a code, the "Checked" badges /@name shows)
// into both person cards, the one card (ov-user.js, ov-user.css) and the classic card (user-card.js, user-card.css), so the
// two draw them the same way without an extra request. Re-run after proof-badges.js changes:
// node scripts/build-proof-badges.js. --check: exit 1 when a copy is stale (test/proof-badges.test.js).
const fs = require('node:fs');
const path = require('node:path');
const { ovProofsOf, ovProofsRow, CSS } = require('../proof-badges');

const ROOT = path.join(__dirname, '..');
const JS = /^( *)\/\/ BEGIN proof badges \(scripts\/build-proof-badges\.js\)\n[\s\S]*?^ *\/\/ END proof badges$/m;
const STYLE = /^\/\* BEGIN proof badges \(scripts\/build-proof-badges\.js\) \*\/\n[\s\S]*?^\/\* END proof badges \*\/$/m;
const indent = (fn, pad) => fn.toString().split('\n').map((s, i) => (i ? s.slice(4) : s)).map((s) => (s ? pad + s : s)).join('\n');

function blocks() {
    const out = {};
    for (const name of ['ov-user.js', 'user-card.js']) {
        const orig = fs.readFileSync(path.join(ROOT, name), 'utf8');
        const m = JS.exec(orig);
        if (!m) throw new Error('No proof badges marker in ' + name);
        const pad = m[1];
        out[name] = [orig, orig.replace(JS, () => `${pad}// BEGIN proof badges (scripts/build-proof-badges.js)\n${indent(ovProofsOf, pad)}\n${indent(ovProofsRow, pad)}\n${pad}// END proof badges`)];
    }
    for (const name of ['ov-user.css', 'user-card.css']) {
        const orig = fs.readFileSync(path.join(ROOT, name), 'utf8');
        if (!STYLE.test(orig)) throw new Error('No proof badges marker in ' + name);
        out[name] = [orig, orig.replace(STYLE, () => `/* BEGIN proof badges (scripts/build-proof-badges.js) */\n${CSS}\n/* END proof badges */`)];
    }
    return out;
}

if (require.main === module) {
    for (const [name, [orig, next]] of Object.entries(blocks())) {
        if (orig === next) continue;
        if (process.argv.includes('--check')) { console.error('Run node scripts/build-proof-badges.js: ' + name + ' is stale'); process.exit(1); }
        fs.writeFileSync(path.join(ROOT, name), next);
    }
}
module.exports = { blocks };
