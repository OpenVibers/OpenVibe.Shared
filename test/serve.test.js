'use strict';
// openvibe-shared/serve: a site serves its own pinned shared browser files, content-addressed by FILENAME.
const assert = require('assert');
const http = require('http');
const express = require('express');
const serve = require('../serve');
const { hashedName, parseHashedName } = require('../assets');

(async () => {
    const app = express();
    app.use('/shared', serve.handler());
    app.use((req, res) => res.status(404).end('nope'));
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
        const u = serve.url('navbar.js');
        assert.match(u, /^\/shared\/navbar\.[0-9a-f]{12}\.js$/);
        assert.ok(!u.includes('?'), 'the hashed FILENAME carries the version, not ?v=');
        const parsed = parseHashedName(u.slice('/shared/'.length));
        assert.deepStrictEqual(parsed, { name: 'navbar.js', hash: serve.hashOf('navbar.js') });
        const m = serve.manifest();
        assert.strictEqual(m['navbar.js'], `navbar.${serve.hashOf('navbar.js')}.js`);
        assert.ok(Object.values(m).every((name) => parseHashedName(name) && !name.includes('?')), 'every manifest value is a hashed filename');
        let r = await fetch(base + u);
        assert.strictEqual(r.status, 200);
        assert.match(r.headers.get('content-type'), /javascript/);
        assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=31536000, immutable', 'the current hash is immutable');
        assert.strictEqual(r.headers.get('cross-origin-resource-policy'), 'cross-origin');
        assert.ok((await r.text()).includes('OpenVibeNavbar'));
        r = await fetch(`${base}/shared/navbar.js`);
        assert.match(r.headers.get('cache-control'), /max-age=300/, 'a bare name is short-lived');
        r = await fetch(`${base}/shared/navbar.js?v=${serve.hashOf('navbar.js')}`);
        assert.strictEqual(r.headers.get('cache-control'), 'public, max-age=31536000, immutable', 'the one-release ?v= alias of the current hash is an alias, never wrong bytes');
        for (const bad of ['/shared/navbar.js?v=old', `/shared/navbar.${'0'.repeat(12)}.js`]) {
            r = await fetch(base + bad);
            assert.strictEqual(r.status, 200);
            assert.match(r.headers.get('cache-control'), /max-age=300/, `${bad}: a stale or unknown hash is short-lived, never immutable`);
        }
        r = await fetch(base + `/shared/navbar.${serve.hashOf('navbar.js')}.js`, { headers: { 'If-None-Match': `"${serve.hashOf('navbar.js')}"` } });
        assert.strictEqual(r.status, 304);
        for (const bad of ['/shared/serve.js', '/shared/../package.json', '/shared/frame.js', '/shared/%2e%2e/files.js']) {
            assert.strictEqual((await fetch(base + bad)).status, 404, `${bad} is not served`);
        }
        assert.throws(() => serve.url('legal.js'), /not a browser file/);

        // Dead-asset clean-up via manifest: only listed names are served; an unreferenced file is a 404.
        const limited = express();
        limited.use('/shared', serve.handler({ manifest: { 'navbar.js': m['navbar.js'] } }));
        limited.use((req, res) => res.status(404).end('nope'));
        const srv2 = http.createServer(limited);
        await new Promise((r) => srv2.listen(0, '127.0.0.1', r));
        const base2 = `http://127.0.0.1:${srv2.address().port}`;
        try {
            assert.strictEqual((await fetch(base2 + '/shared/' + m['navbar.js'])).status, 200);
            assert.strictEqual((await fetch(base2 + '/shared/' + m['footer.js'])).status, 404, 'a file not in the manifest (dead asset) is not served');
            assert.strictEqual((await fetch(base2 + '/shared/footer.js')).status, 404);
        } finally { srv2.close(); }
        console.log('serve: all checks passed');
    } finally { srv.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
