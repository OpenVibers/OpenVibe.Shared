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

// 5. Home previews: Saver keeps the still art; Full plays them under Save-Data; Auto follows the browser.
const homeSrc = read('ov-home.js').replace('root.OpenVibeHome = {', 'root.OpenVibeHome = { _still: still,');
function still(mark, saveData) {
    const { document } = parseHTML('<html><body></body></html>');
    if (mark) document.documentElement.setAttribute('data-ov-motion', 'full');
    if (mark && mark !== 'full-motion') document.documentElement.setAttribute('data-ov-data', mark);
    const g = {};
    new Function('globalThis', 'document', 'navigator', 'matchMedia', homeSrc)(g, document, { connection: { saveData } }, () => ({ matches: false }));
    return g.OpenVibeHome._still();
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

// 7. Every site's kit cards (kit-web.js) make the same choice as Menu Home: a hover under Saver loads no preview, Full
//    plays it under the browser's Save-Data, Auto follows the browser. The choice is asked at the hover, so a pick made
//    after the page loaded counts.
function kitCard(mark, connection) {
    const kit = require('../kit.js');
    const { window, document } = parseHTML('<html><body>' + kit.card({ title: 'A clip', href: '/c/1', image: 'https://openvibe.live/t.jpg', video: 'https://openvibe.live/p.mp4' }) + '</body></html>');
    if (mark) document.documentElement.setAttribute('data-ov-data', mark);
    const c = { window, document, navigator: { connection }, matchMedia: () => ({ matches: true, addEventListener() {} }), setTimeout, clearTimeout, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, ResizeObserver: class { observe() {} }, IntersectionObserver: class { observe() {} }, console, URL, module: { exports: {} } };
    c.globalThis = c;
    vm.createContext(c);
    vm.runInContext(read('kit-web.js'), c);
    c.module.exports.enhance(document);
    const card = document.querySelector('.ovk-card'), v = card.querySelector('video');
    // As in a browser, src is the attribute (linkedom keeps a loose property), and load() after dropping it stops the file.
    Object.defineProperty(v, 'src', { configurable: true, get: () => v.getAttribute('src') || '', set: (x) => v.setAttribute('src', x) });
    v.pauses = 0; v.loads = 0; v.load = () => { v.loads++; };
    v.play = () => { v.playing = true; return Promise.resolve(); }; v.pause = () => { v.playing = false; v.pauses++; };
    const hover = () => { v.playing = false; card.dispatchEvent(new window.Event('mouseenter')); return { src: v.src || '', playing: !!v.playing }; };
    const state = () => ({ src: v.src, loads: v.loads, playing: !!v.playing, shown: card.classList.contains('is-playing'), pauses: v.pauses });
    const pick = (mark) => { if (mark) document.documentElement.setAttribute('data-ov-data', mark); else document.documentElement.removeAttribute('data-ov-data'); window.dispatchEvent(new window.Event('ov:display')); };
    return { hover, state, pick, html: document.documentElement };
}
const NONE = { src: '', playing: false }, PLAYS = { src: 'https://openvibe.live/p.mp4', playing: true };
assert.deepStrictEqual(kitCard('saver', { saveData: false }).hover(), NONE, 'Saver: a hovered card loads no preview');
assert.deepStrictEqual(kitCard('', { saveData: true }).hover(), NONE, 'Auto under Save-Data: no preview');
assert.deepStrictEqual(kitCard('', { effectiveType: '2g' }).hover(), NONE, 'Auto on 2G: no preview');
assert.deepStrictEqual(kitCard('full', { saveData: true }).hover(), PLAYS, 'Full: the preview plays under Save-Data');
assert.deepStrictEqual(kitCard('', { saveData: false, effectiveType: '4g' }).hover(), PLAYS, 'Auto on a fast link: unchanged');
assert.deepStrictEqual(kitCard('', undefined).hover(), PLAYS, 'no connection info: unchanged');
{
    const k = kitCard('', { saveData: false });
    k.html.setAttribute('data-ov-data', 'saver');
    assert.deepStrictEqual(k.hover(), NONE, 'Saver picked after the page loaded: the next hover loads nothing');
}
// active-kit-card-saver-pick: a card already playing its preview when Saver is picked (the Look panel, another tab:
// ov:display) goes back to its still art at once and stops loading; Full and Auto picks leave it playing.
{
    const k = kitCard('full', { saveData: true });
    assert.deepStrictEqual(k.hover(), PLAYS, 'Full: the hovered card plays');
    k.pick('full');
    assert.deepStrictEqual(k.state(), { src: 'https://openvibe.live/p.mp4', loads: 0, playing: true, shown: true, pauses: 0 }, 'a Full pick changes nothing');
    k.pick('saver');
    assert.deepStrictEqual(k.state(), { src: '', loads: 1, playing: false, shown: false, pauses: 1 }, 'Saver picked while it plays: still art, paused, no file loading');
    k.pick('saver');
    assert.strictEqual(k.state().pauses, 1, 'the same pick again pauses nothing twice');
    k.pick('full');
    assert.deepStrictEqual(k.hover(), PLAYS, 'back to Full: the next hover plays again');
}
{
    const k = kitCard('', { saveData: false, effectiveType: '4g' });
    assert.deepStrictEqual(k.hover(), PLAYS, 'Auto on a fast link: the hovered card plays');
    k.pick('');
    assert.deepStrictEqual(k.state(), { src: 'https://openvibe.live/p.mp4', loads: 0, playing: true, shown: true, pauses: 0 }, 'an Auto pick on a fast link changes nothing');
    k.pick('saver');
    assert.deepStrictEqual(k.state(), { src: '', loads: 1, playing: false, shown: false, pauses: 1 }, 'Saver from Auto: still art, paused');
}
// kit-card-hold-saver: on a touch screen with a fine pointer as well (a touch laptop), main's hold preview (#1346) and the
// Saver watcher meet. Under Saver a hold shows a still from the middle (main's rule); a later ov:display (any Look pick
// while Saver stays on) leaves that still alone. A hold that plays under Full stops when Saver is picked.
function kitHold(mark) {
    const kit = require('../kit.js');
    const { window, document } = parseHTML('<html><body>' + kit.card({ title: 'A clip', href: '/c/1', image: 'https://openvibe.live/t.jpg', video: 'https://openvibe.live/p.mp4' }) + '</body></html>');
    if (mark) document.documentElement.setAttribute('data-ov-data', mark);
    // The 350 ms hold timer is run by hand: no waiting in the test.
    const timers = new Map(); let next = 1;
    const c = { window, document, navigator: {}, matchMedia: (q) => ({ matches: /pointer: fine/.test(q), addEventListener() {} }), setTimeout: (fn) => { timers.set(next, fn); return next++; }, clearTimeout: (id) => timers.delete(id), requestAnimationFrame: () => 0, cancelAnimationFrame() {}, ResizeObserver: class { observe() {} }, IntersectionObserver: class { observe() {} }, console, URL, module: { exports: {} } };
    c.globalThis = c;
    vm.createContext(c);
    vm.runInContext(read('kit-web.js'), c);
    c.module.exports.enhance(document);
    const card = document.querySelector('.ovk-card'), v = card.querySelector('video'), pic = card.querySelector('.ovk-card-media');
    Object.defineProperty(v, 'src', { configurable: true, get: () => v.getAttribute('src') || '', set: (x) => v.setAttribute('src', x) });
    v.pauses = 0; v.loads = 0; v.load = () => { v.loads++; }; v.readyState = 0;
    v.play = () => { v.playing = true; return Promise.resolve(); }; v.pause = () => { v.playing = false; v.pauses++; };
    pic.getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 60, width: 100, height: 60 });
    const touch = (type, pts) => { const e = new window.Event(type, { bubbles: true, cancelable: true }); e.touches = pts; pic.dispatchEvent(e); };
    const hold = () => { touch('touchstart', [{ clientX: 50, clientY: 30 }]); const due = Array.from(timers.values()); timers.clear(); due.forEach((fn) => fn()); };
    const lift = () => touch('touchend', []);
    const state = () => ({ src: v.src, playing: !!v.playing, shown: card.classList.contains('is-playing'), preload: v.preload || '' });
    const pick = (m) => { if (m) document.documentElement.setAttribute('data-ov-data', m); else document.documentElement.removeAttribute('data-ov-data'); window.dispatchEvent(new window.Event('ov:display')); };
    const hover = () => card.dispatchEvent(new window.Event('mouseenter'));
    return { hold, lift, state, pick, hover };
}
{
    const k = kitHold('saver');
    k.hold();
    assert.deepStrictEqual(k.state(), { src: 'https://openvibe.live/p.mp4', playing: false, shown: true, preload: 'metadata' }, 'Saver: a hold shows a still from the middle (main #1346)');
    k.pick('saver');
    assert.deepStrictEqual(k.state(), { src: 'https://openvibe.live/p.mp4', playing: false, shown: true, preload: 'metadata' }, 'a later Look pick under Saver leaves the held still in place');
    k.lift();
    assert.strictEqual(k.state().shown, false, 'letting go ends the still');
}
{
    // The held still made to play by a mouse hover (Data turned to Full during the hold) is a playing preview again: a
    // Saver pick stops it there, before the finger lets go.
    const k = kitHold('saver');
    k.hold();
    k.pick('full');
    k.hover();
    assert.deepStrictEqual(k.state(), { src: 'https://openvibe.live/p.mp4', playing: true, shown: true, preload: 'metadata' }, 'Full, then a hover on the held card: it plays');
    k.pick('saver');
    assert.deepStrictEqual(k.state(), { src: '', playing: false, shown: false, preload: 'metadata' }, 'Saver picked while that plays: still art, no file loading');
    k.lift();
    assert.deepStrictEqual(k.state(), { src: '', playing: false, shown: false, preload: 'metadata' }, 'letting go after that changes nothing');
}
{
    const k = kitHold('full');
    k.hold();
    assert.deepStrictEqual(k.state(), { src: 'https://openvibe.live/p.mp4', playing: true, shown: true, preload: '' }, 'Full: a hold plays the preview');
    k.pick('saver');
    assert.deepStrictEqual(k.state(), { src: '', playing: false, shown: false, preload: '' }, 'Saver picked during a playing hold: still art, no file loading');
    k.lift();
    assert.deepStrictEqual(k.state(), { src: '', playing: false, shown: false, preload: '' }, 'letting go after that changes nothing');
}

(async () => {
    // 8. A player already on the page follows a later Data pick (ov:display, sent by theme-loader.js for the Look panel
    //    and for another tab): Saver stops a paused HLS video's loading; a Play still loads and a playing video is never
    //    stopped; once the video is gone the pick reaches it no more.
    class Hls {
        static isSupported() { return true; }
        static Events = { DESTROYING: 'destroying', ERROR: 'error', MANIFEST_PARSED: 'parsed' };
        static ErrorTypes = { NETWORK_ERROR: 'net', MEDIA_ERROR: 'media' };
        constructor(config) { this.config = config; this.events = {}; this.starts = 0; this.stops = 0; }
        on(e, fn) { this.events[e] = fn; }
        startLoad() { this.starts++; }
        stopLoad() { this.stops++; }
        loadSource(url) { this.url = url; }
        attachMedia(v) { this.video = v; }
        destroy() { if (this.events.destroying) this.events.destroying(); }
    }
    {
        const { window, document } = parseHTML('<html><body></body></html>');
        const context = { window, document, navigator: { connection: { effectiveType: '4g', addEventListener() {}, removeEventListener() {} } }, URL, console, setTimeout, clearTimeout };
        delete globalThis.OpenVibePlayer; delete window.OpenVibePlayer;
        document.documentElement.setAttribute('data-ov-data', 'full');
        vm.runInNewContext(read('player.js'), context);
        P = window.OpenVibePlayer;
        const html = document.documentElement;
        const pick = (v) => { if (v) html.setAttribute('data-ov-data', v); else html.removeAttribute('data-ov-data'); window.dispatchEvent(new window.Event('ov:display')); };
        const video = document.createElement('video'); document.body.append(video);
        Object.defineProperty(video, 'paused', { configurable: true, writable: true, value: true });
        const hls = P.attachHls(video, Hls, 'https://media.openvibe.live/v.m3u8');
        assert.strictEqual(hls.config.autoStartLoad, true, 'Full on a fast link: the video loads ahead');
        pick('saver');
        assert.strictEqual(hls.stops, 1, 'Saver picked later: the paused video stops loading');
        assert.strictEqual(video.preload, 'none', 'and shows its poster until a tap');
        pick('saver');
        assert.strictEqual(hls.stops, 1, 'the same pick again stops nothing twice');
        video.dispatchEvent(new window.Event('play'));
        assert.strictEqual(hls.starts, 1, 'a Play under Saver still loads');
        video.paused = false; pick('saver');
        assert.strictEqual(hls.stops, 1, 'a playing video is never stopped');
        hls.destroy();
        video.paused = true; pick('full'); pick('saver');
        assert.deepStrictEqual([hls.starts, hls.stops], [1, 1], 'a video that is gone hears no later pick');
    }

    // 9. A card warm under way stops when Saver is picked: the policy is asked again before each request and chunk.
    {
        const { window, document } = parseHTML('<html><body></body></html>');
        const asked = [];
        const body = (text) => { const bytes = new TextEncoder().encode(text); let sent = false; return { getReader: () => ({ read: async () => (sent ? { done: true } : (sent = true, { done: false, value: bytes })), cancel: async () => {} }) }; };
        let onManifest = () => {};
        const fetch = async (u) => { asked.push(String(u)); if (/\.m3u8$/.test(u)) onManifest(); return { ok: true, body: body(/\.m3u8$/.test(u) ? '#EXTM3U\n#EXTINF:2,\nseg0.ts\n#EXT-X-ENDLIST\n' : 'x') }; };
        const context = { window, document, navigator: { connection: { effectiveType: '4g' } }, URL, console, setTimeout, clearTimeout, fetch, TextDecoder, TextEncoder, Uint8Array };
        delete globalThis.OpenVibePlayer; delete window.OpenVibePlayer;
        vm.runInNewContext(read('player.js'), context);
        const W = window.OpenVibePlayer;
        assert.strictEqual(await W.warmHls('https://media.openvibe.live/a/v.m3u8'), true, 'Auto on a fast link: a card warms');
        assert.deepStrictEqual(asked, ['https://media.openvibe.live/a/v.m3u8', 'https://media.openvibe.live/a/seg0.ts']);
        asked.length = 0;
        onManifest = () => document.documentElement.setAttribute('data-ov-data', 'saver');   // picked while the warm waits
        assert.strictEqual(await W.warmHls('https://media.openvibe.live/b/v.m3u8'), false, 'Saver picked mid-warm: the warm stops');
        assert.deepStrictEqual(asked, ['https://media.openvibe.live/b/v.m3u8'], 'and fetches no segment');
    }

    console.log('data-saver: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; });
