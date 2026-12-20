#!/usr/bin/env node
'use strict';
/**
 * Build a site's Shared asset manifest by reference scan: only the files in openvibe-shared/files that a
 * file under --root actually names are listed, mapped to their content-hashed filenames. Hand the result
 * to openvibe-shared/serve's handler({ manifest }) so an unreferenced (dead) file is a 404 and never served.
 *
 *   node scripts/asset-manifest.js --root public > asset-manifest.json
 */
const fs = require('fs');
const path = require('path');
const files = require('../files');
const { hashAsset, hashedName, strictName } = require('../assets');

const TEXT = /\.(?:html?|css|m?js|json|md|txt|xml|yml|yaml|svg)$/i;
const SKIP = new Set(['node_modules', '.git']);

function textFiles(root, out = []) {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
        if (SKIP.has(entry.name)) continue;
        const full = path.join(root, entry.name);
        if (entry.isDirectory()) textFiles(full, out);
        else if (entry.isFile() && TEXT.test(entry.name)) out.push(full);
    }
    return out;
}

/** { files: { <logical>: '<hashed filename>' }, references: [<logical>...] } for the referenced Shared files. */
function buildManifest({ root = path.join(__dirname, '..', 'public') } = {}) {
    const resolved = path.resolve(root);
    const texts = textFiles(resolved).map((file) => fs.readFileSync(file, 'utf8'));
    const names = [...files.BROWSER, ...files.STYLES, ...files.FONTS, ...files.IMAGES];
    const selected = {};
    const references = [];
    for (const name of names) {
        if (!strictName(name)) continue;
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(?<![A-Za-z0-9._-])${escaped}(?![A-Za-z0-9_-])`);
        if (!texts.some((text) => re.test(text))) continue;
        references.push(name);
        selected[name] = hashedName(name, hashAsset(fs.readFileSync(files.path(name))));
    }
    return { files: selected, references };
}

if (require.main === module) {
    const args = process.argv.slice(2);
    const at = args.indexOf('--root');
    const root = at >= 0 ? args[at + 1] : path.join(__dirname, '..', 'public');
    if (!root || !fs.existsSync(root)) {
        console.error('Usage: node scripts/asset-manifest.js --root <dir>');
        process.exit(2);
    }
    process.stdout.write(`${JSON.stringify(buildManifest({ root }).files, null, 2)}\n`);
}

module.exports = { buildManifest };
