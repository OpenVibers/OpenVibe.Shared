'use strict';
// Serve-time minifying (openvibe-shared/minify): JS/CSS at serve are smaller than the raw file (or raw is served),
// cached by content hash; a binary asset is served byte-for-byte raw; a minifier failure never 500s.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const express = require('express');
const serve = require('../serve');
const files = require('../files');
const appIcons = require('../app-icons');

(async () => {
    const app = express();
    app.use('/shared', serve.handler());
    app.use((req, res) => res.status(404).end('nope'));
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
        const js = serve.url('navbar.js');
        const rawJs = fs.readFileSync(files.path('navbar.js'));
        const jsRes = await fetch(base + js);
        assert.strictEqual(jsRes.status, 200);
        const body = Buffer.from(await jsRes.arrayBuffer());
        assert.ok(body.length < rawJs.length, `served JS is minified (${body.length} < ${rawJs.length})`);
        const min = await serve._bodyFor('navbar.js');
        assert.strictEqual(min.minified, true);
        assert.ok(min.body.length < rawJs.length, 'bodyFor reports the minified body');
        assert.strictEqual(jsRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');

        const css = serve.url('showcase.css');
        const rawCss = fs.readFileSync(files.path('showcase.css'));
        const cssRes = await fetch(base + css);
        assert.strictEqual(cssRes.status, 200);
        const cssBody = Buffer.from(await cssRes.arrayBuffer());
        assert.ok(cssBody.length <= rawCss.length, `served CSS is minified or raw (${cssBody.length} <= ${rawCss.length})`);
        assert.ok(cssBody.length > 0);

        const iconUrl = appIcons.url('wiki', 192);
        const rawIcon = fs.readFileSync(appIcons.path('icons/network-192.png'));
        const iconRes = await fetch(base + iconUrl);
        assert.strictEqual(iconRes.status, 200);
        assert.deepStrictEqual(Buffer.from(await iconRes.arrayBuffer()), rawIcon, 'a binary asset is served raw byte-for-byte');
        assert.strictEqual(iconRes.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    } finally { srv.close(); }
    console.log('minify serve: served JS is smaller than raw, CSS is smaller-or-raw, binary assets stay raw');
})().catch((e) => { console.error(e); process.exit(1); });
