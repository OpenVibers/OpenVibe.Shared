'use strict';
// 4.379.0 (12-09, plan 7.9): a site's tab icon has an address a search engine can fetch. The head names
// /shared/favicon/<site>.svg?v=<hash> (a data: URL Google cannot show in results), keeping data-ov-icon so
// theme-loader.js still repaints it; the serve handler answers that address with the same SVG, cached for good at its
// hash, and nothing for a name that is not a site.
const assert = require('assert');
const appIcon = require('../app-icon');
const serve = require('../serve');

function get(path, query = {}, host = 'openvibe.network') {
    return new Promise((resolve) => {
        const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { resolve({ status: this.statusCode, headers: this.headers, body: String(b || '') }); } };
        serve.handler()({ method: 'GET', path, query, hostname: host, headers: { host } }, res, () => resolve({ status: 'next' }));
    });
}

(async () => {
    const url = appIcon.faviconUrl('meme');
    assert.match(url, /^\/shared\/favicon\/meme\.[0-9a-f]{12}\.svg$/, url);
    assert.match(appIcon.faviconUrl('a"><script>'), /^\/shared\/favicon\/[a-z0-9-]+\.[0-9a-f]{12}\.svg$/, 'the id keeps only letters, digits and dashes');

    const head = appIcon.headTags({ site: 'meme' });
    assert.ok(head.includes(`href="${url}"`), 'headTags names the served address');
    assert.ok(head.includes('data-ov-icon="meme"'), 'and keeps the attribute theme-loader repaints');
    assert.ok(!/rel="icon"[^>]*href="data:/.test(head), 'no data: URL in the icon link');

    const r = await get(url.slice('/shared'.length), {});
    assert.strictEqual(r.status, 200);
    assert.match(r.headers['content-type'], /^image\/svg\+xml/);
    assert.match(r.headers['cache-control'], /immutable/, 'the hashed address is kept for good');
    assert.strictEqual(r.body, appIcon.favicon({ site: 'meme' }), 'the same SVG the head names');
    const plain = await get('/favicon/meme.svg');
    const alias = await get('/favicon/meme.svg', { v: url.match(/\.([0-9a-f]{12})\.svg$/)[1] });
    assert.match(alias.headers['cache-control'], /immutable/, 'the one-release ?v= alias of the current hash is still immutable');
    assert.strictEqual(plain.status, 200);
    assert.doesNotMatch(plain.headers['cache-control'], /immutable/, 'an unhashed address is revalidated');
    for (const bad of ['/favicon/../serve.js', '/favicon/Meme.svg', '/favicon/meme.png', '/favicon/.svg']) {
        assert.strictEqual((await get(bad)).status, 'next', bad);
    }
    // /favicon.ico (nginx sends a site's own here): the icon of the host asked, never cached for good.
    assert.strictEqual(appIcon.siteForHost('openvibe.live'), 'live');
    assert.strictEqual(appIcon.siteForHost('www.openvibe.games:443'), 'games');
    assert.strictEqual(appIcon.siteForHost('ai.openvibe.network'), 'ai');
    assert.strictEqual(appIcon.siteForHost('a"><b'), 'network', 'an odd host gets the network icon');
    const ico = await get('/favicon.ico', {}, 'openvibe.live');
    assert.strictEqual(ico.status, 200);
    assert.match(ico.headers['content-type'], /^image\/svg\+xml/);
    assert.strictEqual(ico.body, appIcon.favicon({ site: 'live' }), "Live's own icon (the red light)");
    assert.doesNotMatch(ico.headers['cache-control'], /immutable/);
    assert.notStrictEqual((await get('/favicon.ico', {}, 'openvibe.games')).body, ico.body, 'another host, its own icon');
    console.log('favicon-served: the head names a served icon, the handler answers it, cached at its hash');
})().catch((e) => { console.error(e); process.exit(1); });
