'use strict';
// Strict asset-name lint and the dead-asset manifest: hashed lowercase filenames only, and only referenced files served.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const express = require('express');
const assets = require('../assets');
const serve = require('../serve');
const { checkAssetNames, hashedUrl } = require('../scripts/check-asset-names');
const { buildManifest } = require('../scripts/asset-manifest');
const files = require('../files');

assert.deepStrictEqual(checkAssetNames(), [], 'the package passes the strict asset-name lint');
assert.ok(hashedUrl(serve.url('navbar.js')), 'serve.url is a strict hashed filename URL');
assert.ok(!hashedUrl(serve.url('navbar.js') + '?v=' + serve.hashOf('navbar.js')), 'a query URL is not a strict hashed filename URL');
assert.ok(!hashedUrl('/shared/Navbar.js'), 'uppercase is rejected');
assert.ok(!hashedUrl(`/shared/bad name.${'0'.repeat(12)}.js`), 'spaces are rejected');
assert.throws(() => assets.hashedName('navbar.js', 'ABCDEF012345'), /12 lowercase hex/);

// Reference scan: a site's files that mention only navbar.js yield a manifest without footer.js; the handler
// serves only the manifest's files, so an unreferenced (dead) file 404s.
(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-asset-manifest-'));
    fs.writeFileSync(path.join(root, 'index.html'), '<link rel="stylesheet" href="/shared/navbar.css"><script src="/shared/navbar.js"></script>');
    fs.writeFileSync(path.join(root, 'other.css'), '/* only text */');
    try {
        const { files: manifest, references } = buildManifest({ root });
        assert.ok(manifest['navbar.js'] && manifest['navbar.css'], 'referenced browser files are in the manifest');
        assert.ok(!('footer.js' in manifest) && !('showcase.css' in manifest), 'unreferenced files are left out');
        assert.deepStrictEqual([...references].sort(), ['navbar.css', 'navbar.js']);
        assert.deepStrictEqual(Object.keys(manifest), references);
        for (const [name, hashed] of Object.entries(manifest)) {
            assert.ok(assets.strictName(name) && assets.parseHashedName(hashed), `${name} -> ${hashed} is strict and hashed`);
        }
        const app = express();
        app.use('/shared', serve.handler({ manifest }));
        app.use((req, res) => res.status(404).end('nope'));
        const srv = http.createServer(app);
        await new Promise((r) => srv.listen(0, '127.0.0.1', r));
        const base = `http://127.0.0.1:${srv.address().port}`;
        try {
            assert.strictEqual((await fetch(`${base}/shared/${manifest['navbar.js']}`)).status, 200, 'a referenced hashed file is served');
            const dead = `/shared/${assets.hashedName('footer.js', serve.hashOf('footer.js'))}`;
            assert.strictEqual((await fetch(base + dead)).status, 404, 'an unreferenced file is a dead asset and 404s');
            assert.strictEqual((await fetch(`${base}/shared/footer.js`)).status, 404);
        } finally { srv.close(); }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
    assert.ok(files.isBrowserFile('navbar.js'));
    console.log(`asset names: ${files.BROWSER.length + files.STYLES.length + files.FONTS.length + files.IMAGES.length} browser files pass strict hashed-name lint; manifest dead-asset fixture serves only referenced files`);
})().catch((e) => { console.error(e); process.exit(1); });
