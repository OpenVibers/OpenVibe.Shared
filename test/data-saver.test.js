'use strict';
// Data (plan 215): a person's own low-bandwidth choice, apart from Motion. theme-loader.js keeps display.data
// (auto | full | saver) and marks <html data-ov-data>; Saver gives still art instead of preview playback and no video
// bytes before a tap; Full plays previews even under the browser's Save-Data; Auto (the default) changes nothing.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// theme-loader.js in a small fake browser, as in display-comfort.test.js.
function loader({ store = new Map() } = {}) {
    const attrs = new Map();
    const html = { style: { setProperty() {}, removeProperty() {} }, setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k) };
    const sandbox = {
        JSON, Object, String, Number, Math, Array, Promise, Error, URL, URLSearchParams, Date, setTimeout() {}, clearTimeout() {},
        document: { documentElement: html, readyState: 'complete', cookie: '', head: null, body: null, querySelector: () => null, getElementById: () => null, createElement: () => ({}), referrer: '', visibilityState: 'visible', addEventListener() {} },
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        location: { hostname: 'openvibe.live', protocol: 'https:', search: '', href: 'https://openvibe.live/' },
        history: { state: null, replaceState() {} },
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve(null) }),
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        addEventListener() {}, dispatchEvent() {},
    };
    sandbox.window = sandbox;
    vm.runInNewContext(read('theme-loader.js'), sandbox);
    return { L: sandbox.OpenVibeThemeLoader, html, store };
}

// 1. Off by default: Auto, and no attribute.
let p = loader();
assert.strictEqual(p.L.display.get().data, 'auto');
assert.strictEqual(JSON.stringify(p.L.display.options.data), '["auto","full","saver"]');
assert.strictEqual(p.html.getAttribute('data-ov-data'), null, 'Auto marks nothing');

// 2. Saver and Full mark <html>, are kept with the other display settings, and Auto clears the mark.
p.L.display.set({ data: 'saver' }, { local: true });
assert.strictEqual(p.html.getAttribute('data-ov-data'), 'saver');
assert.strictEqual(JSON.parse(p.store.get('ov_display')).data, 'saver');
p.L.display.set({ data: 'full' }, { local: true });
assert.strictEqual(p.html.getAttribute('data-ov-data'), 'full', 'the way back to full media');
p.L.display.set({ data: 'tiny' }, { local: true });
assert.strictEqual(p.html.getAttribute('data-ov-data'), 'full', 'an unknown value is ignored');
p.L.display.set({ data: 'auto' }, { local: true });
assert.strictEqual(p.html.getAttribute('data-ov-data'), null);

// 3. A saved choice marks the next page before it paints, and look-boot carries the mark.
p = loader({ store: new Map([['ov_display', JSON.stringify({ data: 'saver' })]]) });
assert.strictEqual(p.html.getAttribute('data-ov-data'), 'saver');
assert.ok(/PAINT_ATTRS = \[[^\]]*'data-ov-data'/.test(read('theme-loader.js')), 'the painted look carries the choice');

// 4. The player: Saver loads no video before a tap and warms nothing; Full lifts the browser's Save-Data; 2G stays slow.
function player(mark) {
    const { window, document } = parseHTML('<html><body></body></html>');
    if (mark) document.documentElement.setAttribute('data-ov-data', mark);
    const context = { window, document, navigator: { connection: { effectiveType: '4g', addEventListener() {}, removeEventListener() {} } }, URL, console, setTimeout, clearTimeout };
    delete globalThis.OpenVibePlayer; delete window.OpenVibePlayer;   // linkedom's window falls through to Node's global
    vm.runInNewContext(read('player.js'), context);
    return window.OpenVibePlayer;
}
let P = player('saver');
assert.strictEqual(P.playbackPolicy({ effectiveType: '4g' }).preload, 'none', 'Saver shows the poster, not video');
assert.strictEqual(P.playbackPolicy({ effectiveType: '4g' }).warm, false, 'Saver warms no card');
P = player('full');
assert.strictEqual(P.playbackPolicy({ saveData: true, effectiveType: '4g' }).preload, 'auto', 'Full lifts the browser saver');
assert.strictEqual(P.playbackPolicy({ effectiveType: '2g' }).preload, 'none', 'a 2G link is still slow');
P = player('');
assert.strictEqual(P.playbackPolicy({ saveData: true, effectiveType: '4g' }).preload, 'none', 'Auto follows the browser');
assert.strictEqual(P.playbackPolicy({ effectiveType: '4g' }).preload, 'auto', 'Auto on a fast link is unchanged');

// 5. Card previews (ov-card-preview.js: the Feed's, the kit's, every site's): Saver keeps the still art; Full plays them
// under Save-Data; Auto follows the browser.
const previewSrc = read('ov-card-preview.js').replace('root.OVCardPreview = api;', 'root.OVCardPreview = Object.assign(api, { _still: quiet });');
assert.notStrictEqual(previewSrc, read('ov-card-preview.js'), 'the test reaches the preview\'s own rule');
function still(mark, saveData) {
    const { document } = parseHTML('<html><body></body></html>');
    if (mark) document.documentElement.setAttribute('data-ov-motion', 'full');
    if (mark && mark !== 'full-motion') document.documentElement.setAttribute('data-ov-data', mark);
    const g = {};
    new Function('globalThis', 'document', 'navigator', 'matchMedia', previewSrc)(g, document, { connection: { saveData } }, () => ({ matches: false }));
    return g.OVCardPreview._still();
}
assert.strictEqual(still('saver', false), true, 'Saver: no preview plays by itself');
assert.strictEqual(still('full', true), false, 'Full: previews play under Save-Data');
assert.strictEqual(still('full-motion', true), true, 'Auto: Save-Data keeps them still');
assert.strictEqual(still('full-motion', false), false, 'Auto on a fast link: previews play');

// 6. The Look panel offers it, beside Motion, in plain words, with 44 px targets on touch.
const look = read('ov-look.js');
assert.ok(/row\('data', 'Data', \[\['auto', 'Auto'\], \['full', 'Full'\], \['saver', 'Saver'\]\]\)/.test(look));
assert.ok(/Still pictures, no previews\. A video plays when you tap it\./.test(look));
assert.ok(/@media \(pointer:coarse\)\{\.ovlk \.ovlk-seg button\{min-height:44px\}\}/.test(read('ov-look.css')));
console.log('data-saver: ok');
