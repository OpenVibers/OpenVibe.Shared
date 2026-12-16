'use strict';
// 4.458.0 (Blog UI notes #1702, #1703, 12-16): the featured post's art is a link, and a screen reader heard the title
// twice (the link's text was the art's own label) while the art itself was a second, separate image. The link now
// carries the title and the art is decorative; art that is not a link keeps its own label.
//   node test/devblog-hero-label.test.js
const assert = require('assert');
const devblog = require('../devblog');

const linked = devblog.hero({ title: 'Printed & polished', url: '/@openvibe/printed-polished', date: '2026-12-16' });
assert.match(linked, /<a class="ovdb-hero-art" href="\/@openvibe\/printed-polished" aria-label="Printed &amp; polished"><svg class="ovdb-art-svg"[^>]* aria-hidden="true" focusable="false"/,
    'the link names the post; its art is decorative');
assert.doesNotMatch(linked.match(/<a class="ovdb-hero-art"[\s\S]*?<\/a>/)[0], /role="img"/, 'no second image inside the link');

const plain = devblog.hero({ title: 'No page yet', date: '2026-12-16' });
assert.match(plain, /<div class="ovdb-hero-art"><svg class="ovdb-art-svg"[^>]* role="img" aria-label="[^"]*No page yet/, 'art without a link keeps its own label');
console.log('devblog hero label: the link names the post, the art inside it is decorative: ok');
