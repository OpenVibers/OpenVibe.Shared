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
    const trackHandlers = {};
    tracks.addEventListener = (ev, fn) => { trackHandlers[ev] = fn; };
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
    return { fire, media, fireTracks: (ev) => { if (trackHandlers[ev]) trackHandlers[ev](); } };
}
function capTrack(language, label = '') { return { kind: 'captions', language, label, mode: 'hidden', cues: [] }; }
function makeVideo(tracks) {
    const v = document.createElement('video');
    v.setAttribute('src', '/v.mp4');
    document.body.appendChild(v);
    const fake = fakeMedia(v, tracks);
    P.enhance(v);
    return { v, root: v.parentNode, cc: v.parentNode.querySelector('.ov-player-cc'), fireTracks: fake.fireTracks };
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
    assert.strictEqual(items.length, 4, 'Off + one item per track + Close');
    const labels = [...items].map((i) => i.textContent.trim());
    assert.ok(labels[1].includes('English') && labels[2].includes('Spanish'), `language labels shown: ${labels.join(' | ')}`);
    click(items[2]);
    assert.strictEqual(es1.mode, 'showing', 'chosen track shows');
    assert.strictEqual(en1.mode, 'hidden', 'other tracks hide');
    assert.deepStrictEqual(JSON.parse(store['ov-player-caption-lang']), { lang: 'es', label: '' }, 'choice remembered per viewer (language + label identity)');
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

    // Same language, two labels: the remembered LABEL picks the right track back.
    delete store['ov-player-caption-lang'];
    const enA = capTrack('en', 'English A'), enB = capTrack('en', 'English B'), esX = capTrack('es', 'Spanish');
    const e = makeVideo([enA, enB, esX]);
    click(e.cc);
    const eItems = e.root.querySelectorAll('.ov-player-capitem');
    click(eItems[2]); // English B
    assert.strictEqual(enB.mode, 'showing', 'second same-language track chosen');
    assert.strictEqual(e.cc.getAttribute('aria-pressed'), 'true', 'CC reads on when a non-first track shows');
    const enA2 = capTrack('en', 'English A'), enB2 = capTrack('en', 'English B');
    makeVideo([enA2, enB2, capTrack('es', 'Spanish')]);
    assert.strictEqual(enB2.mode, 'showing', 'remembered label restores the exact track, not the first of its language');
    assert.strictEqual(enA2.mode, 'hidden');

    // A CC click on a single-track video must survive the textTracks change it causes.
    delete store['ov-player-caption-lang'];
    const solo = capTrack('en');
    const f = makeVideo([solo]);
    click(f.cc);
    assert.strictEqual(solo.mode, 'showing', 'single-track CC on');
    f.fireTracks('change');
    assert.strictEqual(solo.mode, 'showing', 'track-change re-application does not undo the click');

    // The next video in the SAME player (AI-MEDIA-01): a page that swaps the source and its tracks in place keeps the
    // viewer's saved on/off choice. Off stays off even when the next video's track arrives showing (a `default`
    // track); on stays on when the next video lacks the saved language.
    const swapTo = (tracks, next, fireTracks) => { tracks.splice(0, tracks.length, ...next); fireTracks('addtrack'); fireTracks('change'); };
    delete store['ov-player-caption-lang'];
    const nA = capTrack('en');
    nA.mode = 'showing';
    const nTracks = [nA];
    const n = makeVideo(nTracks);
    click(n.cc);
    assert.strictEqual(store['ov-player-caption-lang'], 'off', 'captions turned off in this player');
    const nB = capTrack('en');
    nB.mode = 'showing'; // the next video's default track
    swapTo(nTracks, [nB], n.fireTracks);
    assert.strictEqual(nB.mode, 'hidden', 'saved Off holds on the next video in the same player');
    assert.strictEqual(n.cc.getAttribute('aria-pressed'), 'false', 'CC reads off on the next video');
    click(n.cc);
    assert.strictEqual(nB.mode, 'showing', 'captions turned back on');
    const nC = capTrack('en'), nCes = capTrack('es');
    swapTo(nTracks, [nC, nCes], n.fireTracks);
    assert.strictEqual(nC.mode, 'showing', 'saved On (English) holds on the next video');
    assert.strictEqual(nCes.mode, 'hidden');
    const nD = capTrack('ja');
    swapTo(nTracks, [nD], n.fireTracks);
    assert.strictEqual(nD.mode, 'showing', 'saved On holds when the next video has only another language');
    assert.strictEqual(n.cc.getAttribute('aria-pressed'), 'true', 'CC reads on there');
    assert.deepStrictEqual(JSON.parse(store['ov-player-caption-lang']), { lang: 'en', label: '' }, 'the fallback does not overwrite the saved language');
    n.fireTracks('change');
    assert.strictEqual(nD.mode, 'showing', 'a later track change on the same video changes nothing');
    delete store['ov-player-caption-lang'];

    // Overlay owns captions: a saved preference (initial or on track change)
    // must never rewrite modes the overlay set — no duplicate captions, and
    // saved Off must not hide what the overlay shows (and vice versa).
    store['ov-player-caption-lang'] = JSON.stringify({ lang: 'es', label: '' });
    const o1 = capTrack('en'), o2 = capTrack('es');
    const o = makeVideo([o1, o2]);
    assert.strictEqual(o2.mode, 'showing', 'saved language is showing natively before the overlay takes over');
    o.cc.setAttribute('data-ov-caption-options', ''); // the overlay takes over now, pre-supplied tracks: NO track-change event follows
    await new Promise((r) => setTimeout(r, 0)); // MutationObserver delivery (microtask in browsers)
    assert.strictEqual(o2.mode, 'hidden', 'native cues hide at the ownership handoff itself — no native Spanish under the overlay, no event needed');
    assert.strictEqual(o1.mode, 'hidden');
    o.fireTracks('change');
    assert.strictEqual(o2.mode, 'hidden', 'saved preference does not resurrect native captions under the overlay');
    delete store['ov-player-caption-lang'];

    // Menu keys, driven from the real CC button: opening the menu focuses the
    // checked item; arrows move from there; Escape refocuses CC.
    const g1 = capTrack('en'), g2 = capTrack('es');
    g2.mode = 'showing';
    const g = makeVideo([g1, g2]);
    // linkedom's focus() never updates document.activeElement, and a failed
    // strictEqual on two linkedom elements makes assert's formatter expand the
    // whole DOM graph unboundedly (OOM, 12-18). Record focus() calls instead.
    let focusedEl = null;
    const proto = Object.getPrototypeOf(g.cc);
    const origFocus = proto.focus;
    proto.focus = function () { focusedEl = this; return origFocus && origFocus.apply(this, arguments); };
    const key = (target, k) => { const ev = new window.Event('keydown', { bubbles: true, cancelable: true }); ev.key = k; target.dispatchEvent(ev); };
    click(g.cc); // the real button path
    const gItems = g.root.querySelectorAll('.ov-player-capitem');
    assert.strictEqual([...gItems].indexOf(focusedEl), 2, 'opening the menu focuses the checked item (Spanish)');
    key(focusedEl, 'ArrowDown');
    assert.strictEqual([...gItems].indexOf(focusedEl), 3, 'ArrowDown moves to the Close item');
    key(focusedEl, 'ArrowDown');
    assert.strictEqual([...gItems].indexOf(focusedEl), 0, 'ArrowDown wraps to Off');
    key(focusedEl, 'ArrowUp');
    assert.strictEqual([...gItems].indexOf(focusedEl), 3, 'ArrowUp moves focus back');
    key(focusedEl, 'Escape');
    assert.ok(!g.root.querySelector('.ov-player-capmenu'), 'Escape in the menu closes it');
    assert.ok(focusedEl === g.cc, 'Escape returns focus to the CC button');

    // Tap-away and the Close item dismiss without choosing: track modes unchanged.
    const t1 = capTrack('en'), t2 = capTrack('es');
    t2.mode = 'showing';
    const tw = makeVideo([t1, t2]);
    click(tw.cc);
    assert.ok(tw.root.querySelector('.ov-player-capmenu'), 'menu open for tap-away');
    const pd = new window.Event('pointerdown', { bubbles: true, cancelable: true });
    tw.v.dispatchEvent(pd); // a tap on the video, outside the menu
    assert.ok(!tw.root.querySelector('.ov-player-capmenu'), 'tap-away closes the menu');
    assert.strictEqual(t2.mode, 'showing', 'tap-away chose nothing');
    click(tw.cc);
    const twItems = tw.root.querySelectorAll('.ov-player-capitem');
    const twPd = new window.Event('pointerdown', { bubbles: true, cancelable: true });
    twItems[0].dispatchEvent(twPd);
    assert.ok(tw.root.querySelector('.ov-player-capmenu'), 'pointerdown inside the menu does not dismiss it');
    click(twItems[twItems.length - 1]); // Close
    assert.ok(!tw.root.querySelector('.ov-player-capmenu'), 'Close item dismisses the menu');
    assert.strictEqual(t2.mode, 'showing', 'Close chose nothing');

    // Short player placement (78px): the menu anchors from the top with room
    // for a full option, instead of a 12px sliver above the controls.
    const shTracks = [capTrack('en'), capTrack('es')];
    const sh = makeVideo(shTracks);
    Object.defineProperty(sh.root, 'clientHeight', { value: 78, configurable: true });
    click(sh.cc);
    const shMenu = sh.root.querySelector('.ov-player-capmenu');
    assert.ok(shMenu && shMenu.style.top === '8px' && shMenu.style.maxHeight === '62px', 'short player menu top-anchors with a readable option');

    // Short players: the menu is sized to the space above the controls.
    const css = fs.readFileSync(path.join(__dirname, '..', 'player.css'), 'utf8');
    const capRule = css.match(/\.ov-player-capmenu \{[^}]*\}/)[0];
    assert.ok(capRule.includes('calc(100% - 84px)') && capRule.includes('max(52px'), 'menu max-height fits above the controls, floored at one option');

    console.log('player-caplang: language menu, remembered choice, single-track toggle all pass');
})().catch((e) => { console.error(e); process.exit(1); });
