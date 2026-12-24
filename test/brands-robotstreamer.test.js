'use strict';
// RobotStreamer's own mark (the owner's ask 55): Simple Icons does not draw it, so scripts/build-brands.js carries it
// in OWN, from robotstreamer.com's robotlogo.svg. A post's chat line relayed from RobotStreamer shows it, as Kick's,
// Twitch's and YouTube's lines show theirs. ov-glyphs.js and brands.svg() draw a bare <path> with the default nonzero
// fill, so the mark's holes (the plus, the eyes, the smile) only show when they are wound against the body.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const brands = require('../brands');

const ROOT = path.join(__dirname, '..');
const b = brands.get('robotstreamer');
assert.ok(b, 'RobotStreamer has a brand');
assert.strictEqual(b.title, 'RobotStreamer');
assert.strictEqual(b.hex, '#1dd1a1', "RobotStreamer's own green");
assert.match(b.path, /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/, 'a plain path');
assert.ok(brands.SLUGS.includes('robotstreamer'));
assert.strictEqual(brands.fromFa('fa-robot'), null, 'a Font Awesome robot is still a glyph, not this brand');

// svg(): like every brand, the text's colour, or its own on request.
assert.match(brands.svg('robotstreamer', { size: 12 }), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M[^"]+"\/><\/svg>$/);
assert.match(brands.svg('robotstreamer', { color: 'brand', title: 'RobotStreamer' }), /fill="#1dd1a1" role="img" aria-label="RobotStreamer"><title>RobotStreamer<\/title>/);

// The drawing: on the 24-unit grid, and each shape's winding (its signed area) such that nonzero fills the logo.
const shapes = [];
for (const part of b.path.match(/M[^M]*/g)) {
    const nums = part.replace(/[A-Za-z]/g, ' ').trim().split(/[\s,]+/).map(Number);
    assert.ok(!/[a-z]/.test(part.replace(/e-?\d/g, '')), 'absolute commands only');
    const pts = [];
    for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    for (const [x, y] of pts) assert.ok(x >= 0 && x <= 24 && y >= 0 && y <= 24, `${x},${y} is on the grid`);
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; area += x1 * y2 - x2 * y1; }
    shapes.push(area / 2);
}
// The antenna (two shapes), the body, its four holes, four wheels.
assert.strictEqual(shapes.length, 11, 'the logo has its eleven shapes');
const body = shapes[2];
assert.ok(Math.abs(body) > 200, 'the body is the big shape');
const holes = shapes.slice(3, 7), solids = [...shapes.slice(0, 3), ...shapes.slice(7)];
for (const a of solids) assert.ok(Math.sign(a) === Math.sign(body), 'every solid shape is wound with the body, so overlaps stay filled');
for (const a of holes) assert.ok(Math.sign(a) === -Math.sign(body) && Math.abs(a) < Math.abs(body), 'each hole is wound against the body, so it shows');

// brands.js is the script's output: the drawing lives in the script's OWN list, and ov-glyphs.js asks for these bytes.
const script = fs.readFileSync(path.join(ROOT, 'scripts', 'build-brands.js'), 'utf8');
assert.ok(script.includes(`robotstreamer: { title: 'RobotStreamer', hex: '#1dd1a1', path: '${b.path}' }`), 'scripts/build-brands.js carries the same drawing');
const rev = require('../assets').hashAsset(fs.readFileSync(path.join(ROOT, 'brands.js')));
assert.ok(fs.readFileSync(path.join(ROOT, 'ov-glyphs.js'), 'utf8').includes(`const BRANDS_REV = '${rev}';`), 'ov-glyphs.js loads this brands.js, not one an edge kept');

console.log(`brands-robotstreamer: RobotStreamer's mark, ${shapes.length} shapes, holes wound against the body`);
