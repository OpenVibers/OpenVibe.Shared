'use strict';
const assert = require('node:assert/strict');
const { ovNetworkUrl, ovIsLocalPage, ovConfigureNetwork, ovNetworkFetch } = require('../network-origin');
const page = (host, named) => ({
    location: { hostname: host, href: host === '[::1]' ? 'http://[::1]:3001/' : `http://${host}:3001/` },
    document: { documentElement: { getAttribute: k => k === 'data-ov-network' ? named : null } }
});
const endpoints = ['/api/frame', '/api/frame/hit', '/api/themes/me/active', '/api/frame/choices',
    '/api/frame/items/equipped', '/api/v1/me/friends', '/api/history', '/api/v1/changelog?limit=7',
    '/shared/navbar.js?v=123'];
for (const host of ['localhost', '127.0.0.1', '[::1]', 'preview.test', 'app.localhost']) {
    assert.equal(ovIsLocalPage(page(host)), true);
    for (const endpoint of endpoints) {
        assert.equal(ovNetworkUrl('https://openvibe.network' + endpoint, page(host)), null);
        assert.equal(ovNetworkUrl('https://openvibe.network' + endpoint, page(host, 'http://127.0.0.1:9876/fixture/')), 'http://127.0.0.1:9876/fixture' + endpoint);
    }
    assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', page(host, '/backend')), page(host).location.href.replace(/\/$/, '') + '/backend/api/frame');
    assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', page(host, 'https://openvibe.network')), null);
    assert.equal(ovNetworkUrl('http://127.0.0.1:9/mock', page(host)), 'http://127.0.0.1:9/mock', 'explicit existing development apiBase remains accepted');
    assert.equal(ovNetworkUrl('/api/site', page(host)), '/api/site', 'own relative request unchanged');
}
for (const endpoint of endpoints) {
    const url = 'https://openvibe.network' + endpoint;
    assert.equal(ovNetworkUrl(url, page('openvibe.live', 'http://127.0.0.1:9')), url, 'production preserves every Network address byte for byte');
}
const configured = page('localhost');
assert.equal(ovConfigureNetwork('http://127.0.0.1:9876', configured), true);
assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', configured), 'http://127.0.0.1:9876/api/frame');
assert.equal(ovConfigureNetwork('http://127.0.0.1:9877', configured), false);
assert.equal(ovConfigureNetwork('https://openvibe.network', page('localhost')), false);
assert.equal(ovConfigureNetwork('http://127.0.0.1:9876', page('openvibe.live')), false);
assert.equal(ovConfigureNetwork('http://127.0.0.1:9876', page('localhost', 'http://127.0.0.1:9877')), false);
const explicit = new URL('https://openvibe.network/api/frame?host=abc');
assert.equal(ovNetworkUrl(explicit, page('openvibe.live')), explicit, 'production URL identity unchanged');
assert.equal(ovNetworkUrl('https://example.test/path', page('localhost')), 'https://example.test/path', 'unrelated configured service untouched');
assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', { ...page('localhost'), OV_NETWORK_ORIGIN: 'http://127.0.0.1:9876' }), 'http://127.0.0.1:9876/api/frame');
const frame = require('../frame');
assert.match(frame.shippedScript({ host: '127.0.0.1:8111' }), /^<script src="\/shared\/shipped\.js/);
assert.match(frame.shippedScript({ host: 'openvibe.live' }), /^<script src="https:\/\/openvibe\.network\/shared\/shipped\.js/);
assert.doesNotThrow(() => require('node:child_process').execFileSync(process.execPath, ['scripts/build-network-origin.js', '--check'], { cwd: require('node:path').join(__dirname, '..') }));
(async () => {
    globalThis.location = page('127.0.0.1').location;
    let calls = 0;
    await assert.rejects(ovNetworkFetch(async () => { calls++; }, 'https://openvibe.network/api/frame'), /Network unavailable/);
    assert.equal(calls, 0);
    delete globalThis.location;
    console.log('network-origin: local host forms, explicit/local and absent origins, no call, unchanged production addresses and generated copies');
})().catch(e => { console.error(e); process.exit(1); });
