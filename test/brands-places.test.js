'use strict';
// Every place of OpenRestream's catalogue (the one list of outside platforms) has a mark here or the one letter tile:
// brands.place(id) names its mark, brands.tile(name) draws the others, brands.mark(id, { name }) is either.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const brands = require('../brands');

const ROOT = path.join(__dirname, '..');
const { places } = require('./fixtures/openrestream-places.json');
assert.ok(places.length >= 100, 'the catalogue copy holds its places');

const marked = [], tiled = [];
for (const { id, name } of places) {
    const svg = brands.mark(id, { name, size: 20, title: name });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 24 24" width="20" height="20" /, `${id}: drawn`);
    assert.ok(svg.includes(`aria-label="${name.replace(/&/g, '&amp;')}"`), `${id}: named for a screen reader`);
    const slug = brands.place(id);
    if (slug) {
        assert.ok(brands.get(slug), `${id}: its mark ${slug} is in brands.js`);
        assert.ok(svg.includes(`<path d="${brands.get(slug).path}"/>`), `${id}: wears its own mark`);
        marked.push(id);
    } else {
        const letter = /[\p{L}\p{N}]/u.exec(name)[0].toUpperCase();
        assert.ok(svg.includes(`data-ov-tile="${letter}"`) && svg.includes(`>${letter}</text>`), `${id}: the tile shows ${letter}`);
        tiled.push(id);
    }
}
assert.strictEqual(marked.length + tiled.length, places.length, 'every place has a mark or the tile');
assert.deepStrictEqual(Object.keys(brands.PLACES).filter((id) => !places.some((p) => p.id === id)), [], 'no mark for a place the catalogue does not have');

// RobotStreamer is one place of the list like every other, with its own mark.
assert.strictEqual(brands.place('robotstreamer'), 'robotstreamer');
for (const [id, slug] of [['vk-video-live', 'vk'], ['ok-ru', 'odnoklassniki'], ['picarto', 'picartodottv'], ['cloudflare-stream', 'cloudflare'], ['peertube', 'peertube']]) {
    assert.strictEqual(brands.place(id), slug, `${id} wears ${slug}`);
}
// A look-alike that belongs to someone else is not a place's mark.
for (const id of ['chzzk', 'vrcdn', 'vault', 'wpstream', 'nginx-rtmp', 'wechat-channels']) assert.strictEqual(brands.place(id), null, `${id} wears the tile`);
assert.strictEqual(brands.place('nope'), null);
assert.strictEqual(brands.place('__proto__'), null, 'an Object key is no place');

// The tile: calm, in the text's colour only (so every theme, dark or light, draws it in its own ink), its letter as text.
const tile = brands.tile('Huya');
assert.match(tile, /width="1em" height="1em" fill="currentColor" data-ov-tile="H" aria-hidden="true">/);
assert.doesNotMatch(tile, /#[0-9a-f]{3,8}\b|rgb|hsl/i, 'no colour of its own');
assert.match(tile, /<rect [^>]*fill-opacity="\.14"\/>/, 'a faint square behind the letter');
assert.match(brands.tile('斗鱼'), /data-ov-tile="斗"/, 'a name in any script gives its first letter');
assert.match(brands.tile('.stream 2'), /data-ov-tile="S"/, 'punctuation is skipped');
assert.match(brands.tile(''), /data-ov-tile="\?"/, 'no name, a question mark');
assert.match(brands.tile('<b>x</b>', { title: '"<x>"' }), /data-ov-tile="B" role="img" aria-label="&quot;&lt;x&gt;&quot;"><title>&quot;&lt;x&gt;&quot;<\/title>/, 'every field is escaped');
assert.match(brands.mark('huya'), /data-ov-tile="H"/, 'without a name, the id gives the letter');
assert.match(brands.mark('twitch', { color: 'brand' }), /fill="#9146ff"/, 'a mark keeps its own options');

// docs/brand-sources.md says where every mark comes from and names every place that wears the tile.
const doc = fs.readFileSync(path.join(ROOT, 'docs', 'brand-sources.md'), 'utf8');
for (const slug of brands.SLUGS) assert.match(doc, new RegExp(`\\| \`${slug}\` \\| https://`), `${slug}: its source is written down`);
for (const id of tiled) assert.ok(doc.includes(`(\`${id}\`)`), `${id}: listed with the tile`);
assert.match(fs.readFileSync(path.join(ROOT, 'brands.js'), 'utf8'), /PeerTube's is CC-BY-SA-4\.0 \(https:\/\/joinpeertube\.org\)/, 'an attribution licence travels with the drawings');

console.log(`brands-places: ${places.length} places of the catalogue, ${marked.length} with their mark, ${tiled.length} with the letter tile`);
