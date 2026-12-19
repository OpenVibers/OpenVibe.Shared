'use strict';
/**
 * Caption language picker (media-brain, R1218-1812-2): with several caption
 * tracks (source + translations) CC opens a language menu; the choice is
 * remembered per viewer and applied on later players; a single track keeps
 * the plain toggle.
 *   node test/player-caplang.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const src = fs.readFileSync(path.join(__dirname, '..', 'player.js'), 'utf8');
const { window, document } = parseHTML(`<!doctype html><html><body></body></html>`);
const store = {};
const ctx = {
    window, document, console, Promise, setTimeout, clearTimeout, Date, Math, Number, String, JSON, Object, Array, Intl,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    speechSynthesis: { cancel() {}, speak() {} }, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    navigator: { onLine: true },
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const P = window.OpenVibePlayer;
assert.ok(P && P.enhance, 'player api loaded');

function fakeMedia(v, tracks) {
    let paused = true;
    const media = { currentTime: 0, duration: NaN, volume: 1, muted: false, playbackRate: 1, ended: false };
    const fire = (type) => v.dispatchEvent(new window.Event(type));
    Object.defineProperties(v, {
        paused: { get: () => paused }, ended: { get: () => media.ended },
        currentTime: { get: () => media.currentTime, set: (x) => { media.currentTime = x; fire('timeupdate'); } },
        duration: { get: () => media.duration }, volume: { get: () => media.volume, set: (x) => { media.volume = x; fire('volumechange'); } },
        muted: { get: () => media.muted, set: (x) => { media.muted = x; fire('volumechange'); } },
        playbackRate: { get: () => media.playbackRate, set: (x) => { media.playbackRate = x; fire('ratechange'); } },
        buffered: { get: () => ({ length: 1, start: () => 0, end: () => 30 }) },
        textTracks: { value: tracks },
    });
    v.play = () => { paused = false; fire('play'); fire('playing'); return Promise.resolve(); };
    v.pause = () => { paused = true; fire('pause'); };
    return { fire, media };
}
function capTrack(language, label = '') { return { kind: 'captions', language, label, mode: 'hidden', cues: [] }; }
function makeVideo(tracks) {
    const v = document.createElement('video');
    v.setAttribute('src', '/v.mp4');
    document.body.appendChild(v);
    fakeMedia(v, tracks);
    P.enhance(v);
    return { v, root: v.parentNode, cc: v.parentNode.querySelector('.ov-player-cc') };
}
const click = (el) => el.dispatchEvent(new window.Event('click'));

(async () => {
    const en1 = capTrack('en'), es1 = capTrack('es');
    en1.mode = 'showing';
    const a = makeVideo([en1, es1]);
    assert.ok(a.cc && !a.cc.hidden, 'CC button shows with caption tracks');
    click(a.cc);
    const menu = a.root.querySelector('.ov-player-capmenu');
    assert.ok(menu, 'CC opens the language menu with several tracks');
    const items = menu.querySelectorAll('.ov-player-capitem');
    assert.strictEqual(items.length, 3, 'Off + one item per track');
    const labels = [...items].map((i) => i.textContent.trim());
    assert.ok(labels[1].includes('English') && labels[2].includes('Spanish'), `language labels shown: ${labels.join(' | ')}`);
    click(items[2]);
    assert.strictEqual(es1.mode, 'showing', 'chosen track shows');
    assert.strictEqual(en1.mode, 'hidden', 'other tracks hide');
    assert.strictEqual(store['ov-player-caption-lang'], 'es', 'choice remembered per viewer');
    assert.ok(!a.root.querySelector('.ov-player-capmenu'), 'menu closes on pick');

    const en2 = capTrack('en'), es2 = capTrack('es');
    const b = makeVideo([en2, es2]);
    assert.strictEqual(es2.mode, 'showing', 'saved language auto-applies on the next player');
    assert.strictEqual(en2.mode, 'hidden');

    click(b.cc);
    assert.ok(b.root.querySelector('.ov-player-capmenu'), 'menu reopened');
    const esc = new window.Event('keydown');
    esc.key = 'Escape';
    b.root.dispatchEvent(esc);
    assert.ok(!b.root.querySelector('.ov-player-capmenu'), 'Escape closes the menu');

    click(b.cc);
    click(b.root.querySelectorAll('.ov-player-capitem')[0]);
    assert.strictEqual(store['ov-player-caption-lang'], 'off');
    const en3 = capTrack('en', 'English');
    en3.mode = 'showing';
    makeVideo([en3, capTrack('es', 'Spanish')]);
    assert.strictEqual(en3.mode, 'hidden', 'remembered Off applies on the next player');

    delete store['ov-player-caption-lang'];
    const only = capTrack('en');
    const d = makeVideo([only]);
    click(d.cc);
    assert.strictEqual(only.mode, 'showing', 'single track toggles on');
    assert.ok(!d.root.querySelector('.ov-player-capmenu'), 'single track opens no menu');
    click(d.cc);
    assert.strictEqual(only.mode, 'hidden', 'single track toggles off');

    console.log('player-caplang: language menu, remembered choice, single-track toggle all pass');
})().catch((e) => { console.error(e); process.exit(1); });
