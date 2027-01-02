'use strict';
// A cover is cropped to the card's shape: the writer says which part stays (image_at) or that all of it shows (image_fit). On the
// banner, the card and a post's head alike; anything that is not a place in a picture is left out.
const assert = require('assert');
const B = require('../devblog');
const post = (x) => ({ title: 'A post', url: 'https://openvibe.blog/p/a', image: 'https://openvibe.media/o/med_01ABC', ...x });
['hero', 'card', 'postHead'].forEach((k) => {
    assert.ok(B[k](post({ image_at: 'left bottom' })).includes('--ovdb-at:left bottom;'), k);
    assert.ok(B[k](post({ image_at: '30% 80%', image_fit: 'whole' })).includes('--ovdb-at:30% 80%;--ovdb-fit:contain;'), k);
    const plain = B[k](post({}));
    assert.ok(!/--ovdb-(at|fit)/.test(plain), `${k}: a post that says nothing is drawn as before`);
    assert.strictEqual(B[k](post({ image_at: 'left;background:url(x)', image_fit: 'x"' })), plain, `${k}: only a place`);
});
assert.strictEqual((B.CSS.match(/object-fit:var\(--ovdb-fit,cover\);object-position:var\(--ovdb-at,50% 50%\)/g) || []).length, 2);
console.log('devblog-cover-in-view: the part that matters stays, on the banner, the card and the head');
