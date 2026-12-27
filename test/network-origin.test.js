'use strict';
const assert = require('node:assert/strict');
const { ovNetworkUrl, ovNetworkQuiet, ovConfigureNetwork, ovNetworkFetch } = require('../network-origin');
const page = (host, named, quiet = false) => ({
    OV_LOCAL_QUIET: quiet,
    location: { hostname: host, href: host === '[::1]' ? 'http://[::1]:3001/' : `http://${host}:3001/` },
    document: { documentElement: { getAttribute: k => k === 'data-ov-network' ? named : null } }
});
const endpoints = ['/api/frame', '/api/frame/hit', '/api/themes/me/active', '/api/frame/choices',
    '/api/frame/items/equipped', '/api/v1/me/friends', '/api/history', '/api/v1/changelog?limit=7',
    '/shared/navbar.js?v=123', '/avatar/u/usr_00000000000000000000000001?s=64', '/avatar/fixturelegacy?s=96'];
for (const host of ['localhost', '127.0.0.1', '[::1]', 'preview.test', 'app.localhost']) {
    for (const endpoint of endpoints) {
        assert.equal(ovNetworkUrl('https://openvibe.network' + endpoint, page(host)), 'https://openvibe.network' + endpoint, 'unflagged loopback preserves intercepted public endpoint');
        assert.equal(ovNetworkUrl('https://openvibe.network' + endpoint, page(host, null, true)), null);
        assert.equal(ovNetworkUrl('https://openvibe.network' + endpoint, page(host, 'http://127.0.0.1:9876/fixture/', true)), 'http://127.0.0.1:9876/fixture' + endpoint);
    }
    assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', page(host, '/backend', true)), page(host).location.href.replace(/\/$/, '') + '/backend/api/frame');
    assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', page(host, 'https://openvibe.network', true)), null);
    assert.equal(ovNetworkUrl('http://127.0.0.1:9/mock', page(host, null, true)), 'http://127.0.0.1:9/mock', 'explicit existing development apiBase remains accepted');
    assert.equal(ovNetworkUrl('/api/site', page(host, null, true)), '/api/site', 'own relative request unchanged');
    assert.equal(ovNetworkQuiet(page(host)), false);
    assert.equal(ovNetworkQuiet(page(host, null, true)), true);
}
for (const endpoint of endpoints) {
    const url = 'https://openvibe.network' + endpoint;
    assert.equal(ovNetworkUrl(url, page('openvibe.live', 'http://127.0.0.1:9')), url, 'production preserves every Network address byte for byte');
}
const configured = page('localhost', null, true);
assert.equal(ovConfigureNetwork('http://127.0.0.1:9876', configured), true);
assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', configured), 'http://127.0.0.1:9876/api/frame');
assert.equal(ovConfigureNetwork('http://127.0.0.1:9877', configured), false);
assert.equal(ovConfigureNetwork('https://openvibe.network', page('localhost')), false);
assert.equal(ovConfigureNetwork('http://127.0.0.1:9876', page('openvibe.live')), false);
assert.equal(ovConfigureNetwork('http://127.0.0.1:9876', page('localhost', 'http://127.0.0.1:9877', true)), false);
const explicit = new URL('https://openvibe.network/api/frame?host=abc');
assert.equal(ovNetworkUrl(explicit, page('openvibe.live')), explicit, 'production URL identity unchanged');
assert.equal(ovNetworkUrl('https://example.test/path', page('localhost')), 'https://example.test/path', 'unrelated configured service untouched');
assert.equal(ovNetworkUrl('https://openvibe.network/api/frame', { ...page('localhost', null, true), OV_NETWORK_ORIGIN: 'http://127.0.0.1:9876' }), 'http://127.0.0.1:9876/api/frame');
// The generated beacon wrapper preserves the existing payload and browser transport, and
// suppresses only the default Network request on a quiet fixture. No network is involved.
const vm = require('node:vm');
const beaconCalls = [];
const beaconCtx = vm.createContext({ URL, Request, location: page('localhost').location,
    navigator: { sendBeacon: (...args) => { beaconCalls.push(args); return true; } } });
vm.runInContext(Object.values(require('../network-origin')).map(fn => fn.toString()).join('\n'), beaconCtx);
const guestHit = 'https://openvibe.network/api/frame/hit';
assert.equal(vm.runInContext('ovNetworkBeacon(' + JSON.stringify(guestHit) + ')', beaconCtx), true);
assert.deepStrictEqual(beaconCalls, [[guestHit]]);
beaconCtx.OV_LOCAL_QUIET = true;
assert.equal(vm.runInContext('ovNetworkBeacon(' + JSON.stringify(guestHit + '?in=1') + ')', beaconCtx), false);
assert.deepStrictEqual(beaconCalls, [[guestHit]], 'quiet beacon makes no additional call');
beaconCtx.OV_NETWORK_ORIGIN = 'http://localhost:9876';
assert.equal(vm.runInContext('ovNetworkBeacon(' + JSON.stringify(guestHit + '?in=1') + ')', beaconCtx), true);
assert.deepStrictEqual(beaconCalls[1], ['http://localhost:9876/api/frame/hit?in=1'], 'named fixture preserves the boolean-only signed-in marker');
const frame = require('../frame');
assert.match(frame.shippedScript({ host: '127.0.0.1:8111' }), /^<script src="https:\/\/openvibe\.network\/shared\/shipped\.js/);
assert.match(frame.shippedScript({ base: '' }), /^<script src="\/shared\/shipped\.js/);
assert.match(frame.shippedScript({ host: 'openvibe.live' }), /^<script src="https:\/\/openvibe\.network\/shared\/shipped\.js/);
assert.doesNotThrow(() => require('node:child_process').execFileSync(process.execPath, ['scripts/build-network-origin.js', '--check'], { cwd: require('node:path').join(__dirname, '..') }));
(async () => {
    globalThis.location = page('127.0.0.1').location;
    let calls = 0;
    await ovNetworkFetch(async (url) => { calls++; assert.equal(url, 'https://openvibe.network/api/frame'); }, 'https://openvibe.network/api/frame');
    assert.equal(calls, 1, 'the fixture\'s own interceptor receives the normal URL');
    globalThis.OV_LOCAL_QUIET = true;
    await assert.rejects(ovNetworkFetch(async () => { calls++; }, 'https://openvibe.network/api/frame'), /Network unavailable/);
    assert.equal(calls, 1);
    delete globalThis.OV_LOCAL_QUIET;
    delete globalThis.location;
    console.log('network-origin: local host forms, explicit/local and absent origins, no call, unchanged production addresses and generated copies');
})().catch(e => { console.error(e); process.exit(1); });
