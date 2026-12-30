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

// 7. Every site's kit cards make the same choice as the Feed: since #1350 their preview is the shared one
//    (ov-card-preview.js, from kit.card's data-ov-preview). A hover under Saver plays nothing (a still), Full plays under
//    the browser's Save-Data, Auto follows the browser. The choice is asked at the hover, so a pick made after the page
//    loaded counts, and a card already playing when Saver is picked (ov:display) stops at once and loads no more.
function kitCard(mark, connection) {
    const kit = require('../kit.js');
    const { window, document } = parseHTML('<html><head></head><body>' + kit.card({ title: 'A clip', href: '/c/1', image: 'https://openvibe.live/t.jpg', video: 'https://openvibe.live/p.mp4' }) + '</body></html>');
    const html = document.documentElement;
    html.setAttribute('data-ov-motion', 'full');
    if (mark) html.setAttribute('data-ov-data', mark);
    // The 250 ms rest and the play's microtask are run by hand: no waiting in the test. A video plays, pauses and drops its file as a browser's does.
    const timers = new Map(), tasks = []; let next = 1;
    const log = { plays: 0, pauses: 0, loads: 0 }, make = document.createElement.bind(document);
    document.createElement = (tag) => {
        const el = make(tag);
        if (String(tag).toLowerCase() === 'video') Object.assign(el, { play() { el.playing = true; log.plays++; return Promise.resolve(); }, pause() { el.playing = false; log.pauses++; }, load() { log.loads++; }, canPlayType: () => '' });
        return el;
    };
    const c = { window, document, navigator: { connection }, matchMedia: () => ({ matches: false }), setTimeout: (fn) => { timers.set(next, fn); return next++; }, clearTimeout: (id) => timers.delete(id), setInterval: () => 0, clearInterval() {}, queueMicrotask: (fn) => tasks.push(fn), getComputedStyle: () => ({ position: 'relative' }), CustomEvent: window.CustomEvent, console };
    c.globalThis = c;
    c.addEventListener = window.addEventListener.bind(window);
    vm.createContext(c);
    vm.runInContext(read('ov-card-preview.js'), c);
    Object.defineProperty(document.getElementById('ov-card-preview-css'), 'sheet', { value: {} });   // its look has come
    const card = document.querySelector('.ovk-card[data-ov-preview]');
    const hover = () => {
        const e = new window.Event('pointerenter', { bubbles: true }); e.pointerType = 'mouse'; card.dispatchEvent(e);
        const due = Array.from(timers.values()); timers.clear(); due.forEach((fn) => fn());
        tasks.splice(0).forEach((fn) => fn());
        return state();
    };
    const state = () => { const v = card.querySelector('video.ovcp-media'); return { shown: !!v, src: (v && v.src) || '', playing: !!(v && v.playing), preload: (v && v.preload) || '' }; };
    const pick = (m) => { if (m) html.setAttribute('data-ov-data', m); else html.removeAttribute('data-ov-data'); window.dispatchEvent(new window.Event('ov:display')); };
    return { hover, state, pick, html, log };
}
const MP4 = 'https://openvibe.live/p.mp4';
const STILL = { shown: true, src: MP4, playing: false, preload: 'metadata' }, PLAYS = { shown: true, src: MP4, playing: true, preload: 'auto' };
const GONE = { shown: false, src: '', playing: false, preload: '' };
assert.deepStrictEqual(kitCard('saver', { saveData: false }).hover(), STILL, 'Saver: a hovered card plays no preview');
assert.deepStrictEqual(kitCard('', { saveData: true }).hover(), STILL, 'Auto under Save-Data: no preview plays');
assert.deepStrictEqual(kitCard('', { effectiveType: '2g' }).hover(), STILL, 'Auto on 2G: no preview plays');
assert.deepStrictEqual(kitCard('full', { saveData: true }).hover(), PLAYS, 'Full: the preview plays under Save-Data');
assert.deepStrictEqual(kitCard('', { saveData: false, effectiveType: '4g' }).hover(), PLAYS, 'Auto on a fast link: unchanged');
assert.deepStrictEqual(kitCard('', undefined).hover(), PLAYS, 'no connection info: unchanged');
{
    const k = kitCard('', { saveData: false });
    k.html.setAttribute('data-ov-data', 'saver');
    assert.deepStrictEqual(k.hover(), STILL, 'Saver picked after the page loaded: the next hover plays nothing');
}
{
    const k = kitCard('full', { saveData: true });
    assert.deepStrictEqual(k.hover(), PLAYS, 'Full: the hovered card plays');
    const loads = k.log.loads;
    k.pick('saver');
    assert.deepStrictEqual(k.state(), GONE, 'Saver picked while it plays: the card\'s own picture again, the video gone');
    assert.strictEqual(k.log.loads, loads + 1, 'and its file was dropped (load() after removing the src), so it loads no more');
    k.pick('full');
    assert.deepStrictEqual(k.hover(), PLAYS, 'back to Full: the next hover plays again');
}
{
    const k = kitCard('', { saveData: false, effectiveType: '4g' });
    assert.deepStrictEqual(k.hover(), PLAYS, 'Auto on a fast link: the hovered card plays');
    k.pick('saver');
    assert.deepStrictEqual(k.state(), GONE, 'Saver from Auto: the video gone');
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
