'use strict';
// The blog's soft backdrop (2027-01-01): a cover on OpenVibe.Media is asked for 64 px wide and needs a smaller blur; one from
// elsewhere keeps its address and the larger one; the crisp cover in front stays the whole picture.
const assert = require('assert');
const B = require('../devblog');
const post = (image) => ({ title: 'A post', summary: 'Words', url: 'https://openvibe.blog/p/a', image, sections: [{ id: 's', title: 'Part', body: 'x', image }] });
const html = (image) => ['hero', 'head'].map((k) => (typeof B[k] === 'function' ? B[k](post(image)) : '')).join('') || B.render(post(image));
const media = html('https://openvibe.media/o/med_01ABC');
assert.ok(/--ovdb-bg:url\([^)]*med_01ABC\?w=64/.test(media) && /--ovdb-soft:blur\(16px\)/.test(media), 'small, and a smaller blur');
assert.ok(/<img src="https:\/\/openvibe\.media\/o\/med_01ABC"/.test(media), 'the cover itself stays whole');
const other = html('https://pictures.example/a.jpg');
assert.ok(/--ovdb-bg:url\([^)]*a\.jpg/.test(other) && !/w=64/.test(other) && /--ovdb-soft:initial/.test(other), 'another site\'s picture keeps its address and blur');
assert.ok(!/filter:blur\((14|26)px/.test(B.CSS), 'the larger blur is only the fallback');
console.log('devblog-backdrop-small: a cover on Media is 64 px behind, whole in front');
