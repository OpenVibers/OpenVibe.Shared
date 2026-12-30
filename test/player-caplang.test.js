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
    return { v, root: v.parentNode, cc: v.parentNode.querySelector('.ov-player-cc'), fire: fake.fire, fireTracks: fake.fireTracks };
}
const click = (el) => el.dispatchEvent(new window.Event('click'));
// The page moves to its next video in the same <video>: new source (and the given tracks), as Chromium reports it.
const nextVideo = (h, src, tracks, next) => {
    if (next) tracks.splice(0, tracks.length, ...next);
    h.v.setAttribute('src', src);
    h.fire('emptied'); h.fire('loadstart');
    h.fireTracks('addtrack'); h.fireTracks('change');
};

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
    delete store['ov-player-caption-lang'];
    const nA = capTrack('en');
    nA.mode = 'showing';
    const nTracks = [nA];
    const n = makeVideo(nTracks);
    click(n.cc);
    assert.strictEqual(store['ov-player-caption-lang'], 'off', 'captions turned off in this player');
    const nB = capTrack('en');
    nB.mode = 'showing'; // the next video's default track
    nextVideo(n, '/n2.mp4', nTracks, [nB]);
    assert.strictEqual(nB.mode, 'hidden', 'saved Off holds on the next video in the same player');
    assert.strictEqual(n.cc.getAttribute('aria-pressed'), 'false', 'CC reads off on the next video');
    click(n.cc);
    assert.strictEqual(nB.mode, 'showing', 'captions turned back on');
    const nC = capTrack('en'), nCes = capTrack('es');
    nextVideo(n, '/n3.mp4', nTracks, [nC, nCes]);
    assert.strictEqual(nC.mode, 'showing', 'saved On (English) holds on the next video');
    assert.strictEqual(nCes.mode, 'hidden');
    const nD = capTrack('ja');
    nextVideo(n, '/n4.mp4', nTracks, [nD]);
    assert.strictEqual(nD.mode, 'showing', 'saved On holds when the next video has only another language');
    assert.strictEqual(n.cc.getAttribute('aria-pressed'), 'true', 'CC reads on there');
    assert.deepStrictEqual(JSON.parse(store['ov-player-caption-lang']), { lang: 'en', label: '' }, 'the fallback does not overwrite the saved language');
    n.fireTracks('change');
    assert.strictEqual(nD.mode, 'showing', 'a later track change on the same video changes nothing');
    delete store['ov-player-caption-lang'];

    // player-caplang::invalid-saved-choice-keeps-default: an empty, malformed or wrong-type saved value is no choice.
    // The tracks keep their defaults: nothing is turned on, and a default track is not switched or hidden.
    for (const raw of ['', '   ', '{}', '{"lang":5}', '{"lang":["es"]}', '{"label":{"x":1}}', '{"lang":"","label":""}', '{"lang":"es","label":7}', '[]', '["es"]', '"es"', 'null', '123', 'true',
        // The same, padded: leading (and trailing) space must not turn a malformed value into a plain name.
        ' {}', '  {"lang":5}', '\n{"lang":["es"]}', '\t{"label":{"x":1}} ', ' {"lang":"","label":""}', ' {"lang":"es","label":7}', ' []', ' ["es"]', ' "es"', ' null', ' 123', ' true', ' {bad']) {
        store['ov-player-caption-lang'] = raw;
        const dEn = capTrack('en'), dEs = capTrack('es');
        dEn.mode = 'showing'; // the video's default track
        const dv = makeVideo([dEn, dEs]);
        dv.fireTracks('change');
        assert.ok(dEn.mode === 'showing' && dEs.mode === 'hidden', `invalid saved choice ${JSON.stringify(raw)} leaves the default track showing`);
        const nEn = capTrack('en'), nEs = capTrack('es');
        const nv = makeVideo([nEn, nEs]);
        nv.fireTracks('change');
        assert.ok(nEn.mode === 'hidden' && nEs.mode === 'hidden', `invalid saved choice ${JSON.stringify(raw)} turns no captions on`);
        assert.strictEqual(store['ov-player-caption-lang'], raw, 'the stored value is left as it was');
    }
    store['ov-player-caption-lang'] = ' off '; // a padded Off is still Off, never a language named "off"
    const pOffEn = capTrack('en'), pOffEs = capTrack('es');
    pOffEn.mode = 'showing';
    makeVideo([pOffEn, pOffEs]);
    assert.ok(pOffEn.mode === 'hidden' && pOffEs.mode === 'hidden', 'a padded saved Off hides the tracks');
    store['ov-player-caption-lang'] = ` ${JSON.stringify({ lang: 'es', label: '' })}\n`;
    const pEn = capTrack('en'), pEs = capTrack('es');
    pEn.mode = 'showing';
    makeVideo([pEn, pEs]);
    assert.ok(pEs.mode === 'showing' && pEn.mode === 'hidden', 'a padded valid saved language still applies');
    store['ov-player-caption-lang'] = JSON.stringify({ lang: 'es', label: '' });
    const vEn = capTrack('en'), vEs = capTrack('es');
    vEn.mode = 'showing';
    makeVideo([vEn, vEs]);
    assert.ok(vEs.mode === 'showing' && vEn.mode === 'hidden', 'a valid saved language still applies over the default');
    store['ov-player-caption-lang'] = 'Captions'; // a plain name, as saved for a track without language or label
    const pT = capTrack('', 'Captions');
    makeVideo([pT, capTrack('es')]);
    assert.strictEqual(pT.mode, 'showing', 'a plain saved name still applies');
    delete store['ov-player-caption-lang'];

    // player-caplang::same-item-late-track-keeps-local-choice: the viewer picks English in this player; another player
    // then saves Off; a late track (a translation) arrives on the SAME video: the local English choice holds.
    const lEn = capTrack('en'), lEs = capTrack('es');
    const lTracks = [lEn, lEs];
    const l = makeVideo(lTracks);
    click(l.cc);
    click(l.root.querySelectorAll('.ov-player-capitem')[1]); // English
    assert.strictEqual(lEn.mode, 'showing', 'English chosen in this player');
    const other = capTrack('en');
    other.mode = 'showing';
    const ov = makeVideo([other]);
    click(ov.cc); // another player on the page turns captions off: the saved choice is now Off
    assert.strictEqual(store['ov-player-caption-lang'], 'off');
    const lFr = capTrack('fr');
    lTracks.push(lFr);
    l.fireTracks('addtrack'); l.fireTracks('change');
    assert.ok(lEn.mode === 'showing' && lEs.mode === 'hidden' && lFr.mode === 'hidden', 'a late track on the same video keeps the local choice');
    assert.strictEqual(l.cc.getAttribute('aria-pressed'), 'true', 'CC still reads on');
    l.fire('emptied'); l.fire('loadstart'); // a retry of the same source is the same video
    l.fireTracks('change');
    assert.strictEqual(lEn.mode, 'showing', 'reloading the same source keeps the local choice');
    nextVideo(l, '/l2.mp4'); // the next video (its tracks kept): the saved Off applies there
    assert.ok(lEn.mode === 'hidden' && lFr.mode === 'hidden', 'the next video takes the saved choice');
    delete store['ov-player-caption-lang'];

    // player-caplang::item-switch-invalidates-menu: the menu is open on one video when the page moves to the next.
    // The old menu goes, and an item kept from it chooses nothing; CC then opens a menu of the current video only.
    const mEn = capTrack('en'), mEs = capTrack('es');
    const mTracks = [mEn, mEs];
    const m = makeVideo(mTracks);
    click(m.cc);
    const staleItems = [...m.root.querySelectorAll('.ov-player-capitem')];
    assert.strictEqual(staleItems.length, 4, 'menu open on the first video');
    const m2En = capTrack('en'), m2Es = capTrack('es'), m2Ja = capTrack('ja');
    mTracks.splice(0, mTracks.length, m2En, m2Es, m2Ja);
    m.v.setAttribute('src', '/m2.mp4'); // the source moved; no media event has arrived yet
    click(staleItems[2]); // Spanish, from the old menu
    assert.ok(mEs.mode === 'hidden' && m2Es.mode === 'hidden' && m2En.mode === 'hidden', 'an old menu item changes no track');
    assert.ok(!('ov-player-caption-lang' in store), 'an old menu item saves nothing');
    assert.ok(!m.root.querySelector('.ov-player-capmenu'), 'the old menu is gone');
    assert.strictEqual(m.cc.getAttribute('aria-expanded'), 'false', 'CC reads closed');
    store['ov-player-caption-lang'] = 'off';
    m2En.mode = 'showing';
    m.fireTracks('change');
    assert.strictEqual(m2En.mode, 'hidden', 'the old menu left no local pick: the saved choice applies to the new video');
    delete store['ov-player-caption-lang'];
    click(m.cc);
    const freshItems = [...m.root.querySelectorAll('.ov-player-capitem')];
    assert.strictEqual(freshItems.length, 5, 'CC opens a menu of the current video (Off + 3 tracks + Close)');
    assert.ok(freshItems[3].textContent.includes('Japanese'), 'the menu lists the current video\'s tracks');
    // A menu open when the page's switch is reported (emptied/loadstart) closes at once: only the media events, no
    // track event, so the lazy checks cannot do it in their place.
    m.v.setAttribute('src', '/m3.mp4');
    m.fire('emptied');
    assert.ok(!m.root.querySelector('.ov-player-capmenu'), 'the switch itself closes an open menu');
    assert.strictEqual(m.cc.getAttribute('aria-expanded'), 'false', 'CC reads closed after the reported switch');
    m.fire('loadstart');
    click(freshItems[1]);
    assert.ok(!('ov-player-caption-lang' in store), 'and its items choose nothing');

    // player-caplang::switch-events-alone-apply: the next video reuses the track and nothing changes its mode, so no
    // track event comes; the media events alone must apply the saved choice there.
    const sT = capTrack('en');
    const s = makeVideo([sT]);
    click(s.cc); // captions on in this player
    assert.strictEqual(sT.mode, 'showing', 'captions on locally');
    store['ov-player-caption-lang'] = 'off'; // another player saved Off
    s.v.setAttribute('src', '/s2.mp4');
    s.fire('emptied'); s.fire('loadstart'); s.fire('loadedmetadata');
    assert.strictEqual(sT.mode, 'hidden', 'the reported switch alone applies the saved Off');
    assert.strictEqual(s.cc.getAttribute('aria-pressed'), 'false', 'CC reads off after the reported switch');
    delete store['ov-player-caption-lang'];

    // player-caplang::pick-covers-late-track: a track arrives showing while the menu is open; Off from that menu hides it
    // too (the pick sets the tracks the video has now, not the ones the menu was built from).
    const kEn = capTrack('en'), kEs = capTrack('es');
    const kTracks = [kEn, kEs];
    const k = makeVideo(kTracks);
    click(k.cc);
    const kItems = [...k.root.querySelectorAll('.ov-player-capitem')];
    const kFr = capTrack('fr');
    kFr.mode = 'showing';
    kTracks.push(kFr);
    k.fireTracks('addtrack'); k.fireTracks('change');
    assert.strictEqual(kFr.mode, 'showing', 'the late track came up showing (no saved choice)');
    click(kItems[0]); // Off, from the menu opened before the late track
    assert.ok(kEn.mode === 'hidden' && kEs.mode === 'hidden' && kFr.mode === 'hidden', 'Off hides the late track as well');
    assert.strictEqual(k.cc.getAttribute('aria-pressed'), 'false', 'CC reads off');
    delete store['ov-player-caption-lang'];

    // player-caplang::next-item-reused-track: captions turned off; the next video reuses the same track object and it
    // comes up showing: the saved Off holds.
    const rT = capTrack('en');
    rT.mode = 'showing';
    const rTracks = [rT];
    const r = makeVideo(rTracks);
    click(r.cc);
    assert.ok(rT.mode === 'hidden' && store['ov-player-caption-lang'] === 'off', 'captions turned off');
    rT.mode = 'showing'; // the next video's default, on the reused track
    nextVideo(r, '/r2.mp4');
    assert.strictEqual(rT.mode, 'hidden', 'saved Off holds on the next video with a reused track');
    assert.strictEqual(r.cc.getAttribute('aria-pressed'), 'false', 'CC reads off');
    delete store['ov-player-caption-lang'];

    // HLS: hls.js gives the <video> a new blob: URL on every attach and recovery. The same stream is the same video
    // (the local choice holds); another stream is the next video (the saved choice applies).
    let blobs = 0;
    class FakeHls {
        static Events = { ERROR: 'hlsError', MANIFEST_PARSED: 'hlsManifestParsed', FRAG_LOADED: 'hlsFragLoaded', DESTROYING: 'hlsDestroying' };
        static ErrorTypes = { NETWORK_ERROR: 'networkError', MEDIA_ERROR: 'mediaError', OTHER_ERROR: 'otherError' };
        static isSupported() { return true; }
        constructor() { this.handlers = {}; this.config = {}; }
        on(ev, fn) { this.handlers[ev] = fn; }
        emit(ev, data) { if (this.handlers[ev]) this.handlers[ev](null, data); }
        loadSource() {}
        attachMedia(v) { this.media = v; v.setAttribute('src', `blob:https://x/${++blobs}`); }
        startLoad() {}
        stopLoad() {}
        recoverMediaError() { this.attachMedia(this.media); }
        destroy() { this.emit(FakeHls.Events.DESTROYING); }
    }
    const hEn = capTrack('en'), hEs = capTrack('es');
    const hTracks = [hEn, hEs];
    const h = makeVideo(hTracks);
    const hls = P.attachHls(h.v, FakeHls, '/live/a.m3u8');
    h.fire('loadstart');
    click(h.cc);
    click(h.root.querySelectorAll('.ov-player-capitem')[1]); // English, in this player
    store['ov-player-caption-lang'] = 'off'; // another player saved Off
    hls.emit(FakeHls.Events.ERROR, { fatal: true, type: FakeHls.ErrorTypes.MEDIA_ERROR }); // recovery: a new blob: URL
    h.fire('emptied'); h.fire('loadstart'); h.fireTracks('change');
    assert.strictEqual(hEn.mode, 'showing', 'an HLS recovery is the same video: the local choice holds');
    hls.destroy();
    const hlsB = P.attachHls(h.v, FakeHls, '/live/b.m3u8');
    h.fire('emptied'); h.fire('loadstart'); h.fireTracks('change');
    assert.strictEqual(hEn.mode, 'hidden', 'another stream is the next video: the saved Off applies');
    delete store['ov-player-caption-lang'];
    // Once that hls.js instance is destroyed its stream is no longer this video's identity: the page then plays local
    // files by blob: URL, and each file is its own video.
    hlsB.destroy();
    h.v.setAttribute('src', 'blob:https://x/file-1');
    h.fire('emptied'); h.fire('loadstart');
    click(h.cc);
    click(h.root.querySelectorAll('.ov-player-capitem')[1]); // English, on the first file
    assert.strictEqual(hEn.mode, 'showing', 'English chosen on the first file');
    store['ov-player-caption-lang'] = 'off'; // another player saved Off
    h.v.setAttribute('src', 'blob:https://x/file-2');
    h.fire('emptied'); h.fire('loadstart');
    assert.strictEqual(hEn.mode, 'hidden', 'after destroy, another blob: file is the next video: the saved Off applies');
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
