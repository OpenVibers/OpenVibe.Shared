'use strict';
// 4.479.0: the navbar's dropdowns (a link's children) are in the bar without JavaScript too (OpenVibe.Video, 12-20: Studio
// holds Record, Your videos and Playlists; without this, the no-JS bar lost Record and Playlists).
const assert = require('assert');
const frame = require('../frame');
const html = frame.serverNav({ name: 'OpenVibe.Video', service: 'media-hub', links: [
    { label: 'Home', href: '/' },
    { label: 'Studio', href: '/me/videos', children: [
        { label: 'Record', href: '/record' }, { label: 'Your videos', href: '/me/videos' }, { label: 'Playlists', href: '/playlists' }] },
] });
['/', '/me/videos', '/record', '/playlists'].forEach((href) => assert.ok(html.includes(`href="${href}"`), `the no-JS bar links ${href}`));
assert.strictEqual((html.match(/href="\/me\/videos"/g) || []).length, 2, 'Studio and Your videos share an address, each named once');
const plain = frame.serverNav({ name: 'X', service: 'x', links: [{ label: 'A', href: '/a' }] });
assert.ok(plain.includes('href="/a"'), 'a bar without dropdowns is unchanged');
console.log('server-nav-children: ok');
