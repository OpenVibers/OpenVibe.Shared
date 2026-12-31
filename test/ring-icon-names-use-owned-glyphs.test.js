'use strict';

// The ring set uses the canonical owned glyph only when no dedicated ring or alias exists.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const glyphs = require('../glyphs');
const icons = require('../ov-icons');

const source = fs.readFileSync(path.join(__dirname, '..', 'ov-icons.js'), 'utf8');
const browser = { window: {} };
vm.runInNewContext(source, browser); // only ov-icons.js, no other glyph script or document
const ring = browser.window.OpenVibeIcons;
for (const api of [icons, ring]) {
    const registered = Array.from(api.names());
    for (const name of ['gear', 'arrow-left', 'archive']) {
        const drawing = glyphs.path(name);
        assert.ok(drawing, name + ' is an owned glyph');
        assert.equal(api.resolve(name), name, name + ' resolves to its own drawing');
        assert.equal(api.resolve(name.toUpperCase()), name, 'lookup is case-insensitive');
        assert.ok(api.svg(name, 44).includes(drawing), 'inline ring uses the owned path');
        assert.ok(api.bareGlyph(name).includes(drawing), 'bare mark uses the owned path');
        assert.ok(api.appHtml(name).includes(drawing), 'printed app icon uses the owned path');
        assert.ok(api.sprite([name, name.toUpperCase()]).includes(drawing), 'sprite uses the owned path');
        assert.equal((api.sprite([name, name.toUpperCase()]).match(/<symbol /g) || []).length, 1);
        assert.ok(api.use(name).includes('#ovi-' + name), 'sprite use resolves to the same symbol');
    }
    assert.deepEqual(Array.from(api.names()), registered, 'the registered ring catalog has not changed');
    // All canonical names that lack a dedicated ring/alias use their owned drawing.
    for (const name of glyphs.NAMES) {
        const key = api.resolve(name);
        assert.notEqual(key, 'ov', name + ' is a valid glyph name');
        if (!registered.includes(key)) assert.ok(api.svg(name).includes(glyphs.path(name)), name);
    }
    assert.equal(api.resolve('connect'), 'plug', 'existing ring alias wins');
    assert.equal(api.svg('connect'), api.svg('plug'));
    assert.equal(api.resolve('tools'), 'tools', 'existing product ring wins');
    assert.match(api.svg('tools'), /ovi-glyph--solid/);
    const fallback = api.svg('ov');
    for (const name of ['', null, 'not-a-glyph', 'constructor', '__proto__']) {
        assert.equal(api.resolve(name), 'ov');
        assert.equal(api.svg(name), fallback);
    }
    const custom = '<circle cx="12" cy="12" r="5"/>';
    api.register('gear', { glyph: custom });
    assert.ok(api.svg('gear').includes(custom), 'explicit registration supersedes the fallback');
}
console.log('ring icon names: standalone browser and server draw owned glyphs; registrations, aliases and unknown fallback stay intact');
