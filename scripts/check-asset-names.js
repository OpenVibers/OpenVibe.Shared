#!/usr/bin/env node
'use strict';
/**
 * Strict asset-name lint (agent-web 12): every browser file, generated hashed URL and served filename is
 * lowercase, uses only [a-z0-9._-] per segment, has no spaces or uppercase, and carries a 12-hex hash
 * segment in its FILENAME when content-addressed (never a ?v= query). Run in CI:
 *
 *   node scripts/check-asset-names.js
 */
const fs = require('fs');
const path = require('path');
const assets = require('../assets');
const files = require('../files');
const serve = require('../serve');
const appIcons = require('../app-icons');
const social = require('../social');
const appIcon = require('../app-icon');

const hashedUrl = (url) => {
    if (typeof url !== 'string' || !url || url.includes('?') || /\s|[A-Z]/.test(url)) return false;
    const pathOnly = url.split('#')[0];
    const slash = pathOnly.lastIndexOf('/');
    const parsed = assets.parseHashedName(pathOnly.slice(slash + 1));
    return Boolean(parsed && assets.strictName(parsed.name) && /^[0-9a-f]{12}$/.test(parsed.hash) && assets.strictName(pathOnly.slice(1)));
};

function checkAssetNames() {
    const problems = [];
    for (const group of ['BROWSER', 'STYLES', 'FONTS', 'IMAGES']) {
        for (const name of files[group] || []) {
            if (!assets.strictName(name) || name !== name.toLowerCase() || name.includes(' ')) problems.push(`${group} ${name}: not a strict lowercase name`);
        }
    }
    for (const folder of [social.DIR, appIcons.DIR]) {
        for (const name of fs.readdirSync(folder)) {
            if (!/\.(jpg|png)$/.test(name)) continue;
            if (!/^[a-z0-9][a-z0-9-]*\.(jpg|png)$/.test(name)) problems.push(`${path.relative(__dirname, path.join(folder, name))}: not a strict lowercase name`);
        }
    }
    const sample = [
        ['serve.url', serve.url('navbar.js')],
        ['serve.manifestUrl', serve.manifestUrl('wiki')],
        ['appIcons.url', appIcons.url('wiki', 192)],
        ['social.url', social.url('wiki')],
        ['appIcon.faviconUrl', appIcon.faviconUrl('wiki')],
    ];
    for (const [label, url] of sample) {
        if (!url) { problems.push(`${label}: no URL produced`); continue; }
        if (!hashedUrl(url)) problems.push(`${label}: ${url} is not a strict hashed filename URL`);
    }
    for (const [name, url] of Object.entries(serve.manifest())) {
        if (!assets.strictName(name) || !hashedUrl(`/shared/${url}`)) problems.push(`manifest ${name}: ${url} is not a strict hashed filename`);
    }
    return problems;
}

if (require.main === module) {
    const problems = checkAssetNames();
    if (problems.length) {
        console.error(`asset names: ${problems.length} problem(s)\n- ${problems.join('\n- ')}`);
        process.exit(1);
    }
    console.log(`asset names: ${files.BROWSER.length + files.STYLES.length + files.FONTS.length + files.IMAGES.length} browser files, generated URLs and manifest are strict lowercase hashed filenames`);
}

module.exports = { checkAssetNames, hashedUrl };
