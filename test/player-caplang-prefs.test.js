'use strict';
/**
 * The player's captions on/off and language through OVPlayerPrefs (AI-MEDIA-01): with the real player-prefs.js on
 * the page, a choice made in the player is stored there (so a signed-in viewer's choice follows them to the other
 * sites), a choice already there (synced from another site) beats this site's older per-site key, a choice that lands
 * later applies until the viewer picks in this player, and without player-prefs nothing changes.
 *   node test/player-caplang-prefs.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseHTML } = require('linkedom');

const playerSrc = fs.readFileSync(path.join(__dirname, '..', 'player.js'), 'utf8');
const prefsSrc = fs.readFileSync(path.join(__dirname, '..', 'player-prefs.js'), 'utf8');
const LEGACY = 'ov-player-caption-lang';
const PREFS = 'ov_player_prefs';

/** A fresh page: its own localStorage (seeded), the player, and player-prefs unless `withPrefs` is false. */
function page(seed, withPrefs = true) {
    // linkedom windows write their properties through to Node's globalThis: each page starts without the last one's.
    for (const k of ['OVPlayerPrefs', 'OpenVibePlayer', 'localStorage']) delete globalThis[k];
    const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
    const store = { ...seed };
    const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
    window.localStorage = localStorage;
    const ctx = {
        window, document, console, Promise, setTimeout, clearTimeout, Date, Math, Number, String, JSON, Object, Array, Intl, Set,
        localStorage, CustomEvent: window.CustomEvent,
        speechSynthesis: { cancel() {}, speak() {} }, SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
        navigator: { onLine: true },
    };
    vm.createContext(ctx);
    if (withPrefs) vm.runInContext(prefsSrc, ctx);
    vm.runInContext(playerSrc, ctx);
    return { window, document, store, P: window.OVPlayerPrefs, Player: window.OpenVibePlayer };
}
function capTrack(language, label = '', mode = 'hidden') { return { kind: 'captions', language, label, mode, cues: [] }; }
function mount(pg, tracks) {
    const { window, document } = pg;
    const v = document.createElement('video');
    v.setAttribute('src', '/v.mp4');
    document.body.appendChild(v);
    const handlers = {};
    tracks.addEventListener = (ev, fn) => { handlers[ev] = fn; };
    const media = { currentTime: 0, duration: NaN, volume: 1, muted: false, playbackRate: 1 };
    Object.defineProperties(v, {
        paused: { get: () => true }, ended: { get: () => false },
        currentTime: { get: () => media.currentTime, set: (x) => { media.currentTime = x; } },
        duration: { get: () => media.duration }, volume: { get: () => media.volume, set: (x) => { media.volume = x; } },
        muted: { get: () => media.muted, set: (x) => { media.muted = x; } },
        playbackRate: { get: () => media.playbackRate, set: (x) => { media.playbackRate = x; } },
        buffered: { get: () => ({ length: 0, start: () => 0, end: () => 0 }) },
        textTracks: { value: tracks },
    });
    v.play = () => Promise.resolve(); v.pause = () => {};
    pg.Player.enhance(v);
    const root = v.parentNode;
    return { v, root, cc: root.querySelector('.ov-player-cc'), fireTracks: (ev) => handlers[ev] && handlers[ev](), click: (el) => el.dispatchEvent(new window.Event('click')) };
}
const synced = (v, at = Date.now() - 60000) => JSON.stringify({ v, at: Object.fromEntries(Object.keys(v).map((k) => [k, at])) });
const menuItem = (h, text) => [...h.root.querySelectorAll('.ov-player-capitem')].find((b) => b.textContent.includes(text));

(async () => {
    // 1. Off chosen on another site (in player-prefs), nothing in this site's key: the default track comes up hidden.
    {
        const pg = page({ [PREFS]: synced({ captions: false }) });
        const en = capTrack('en', '', 'showing');
        const h = mount(pg, [en]);
        assert.strictEqual(en.mode, 'hidden', 'a synced Off hides the default track');
        assert.strictEqual(h.cc.getAttribute('aria-pressed'), 'false', 'CC reads off');
    }
    // 2. A synced language beats this site's older per-site key.
    {
        const pg = page({ [PREFS]: synced({ captions: true, captionLang: 'es' }), [LEGACY]: 'off' });
        const en = capTrack('en', '', 'showing'), es = capTrack('es');
        mount(pg, [en, es]);
        assert.strictEqual(es.mode, 'showing', 'the synced language shows');
        assert.strictEqual(en.mode, 'hidden', 'and only it');
    }
    // 3. Picks in the player are stored in player-prefs (and still in the per-site key).
    {
        const pg = page({});
        const en = capTrack('en', '', 'showing'), es = capTrack('es', 'Español');
        const h = mount(pg, [en, es]);
        h.click(h.cc); h.click(menuItem(h, 'Español'));
        assert.strictEqual(es.mode, 'showing');
        assert.strictEqual(pg.P.get('captionLang'), 'es', 'language stored in player-prefs');
        assert.strictEqual(pg.P.get('captions'), true, 'captions on stored in player-prefs');
        assert.deepStrictEqual(JSON.parse(pg.store[LEGACY]), { lang: 'es', label: 'Español' }, 'per-site key kept');
        assert.ok(JSON.parse(pg.store[PREFS]).at.captionLang > 0, 'stamped, so it syncs as the newest choice');
        h.click(h.cc); h.click(menuItem(h, 'Off'));
        assert.strictEqual(pg.P.get('captions'), false, 'Off stored in player-prefs');
        assert.strictEqual(pg.P.get('captionLang'), 'es', 'Off keeps the language for the next time on');
        assert.strictEqual(pg.store[LEGACY], 'off');
        // The single-track toggle (and the C key) take the same path.
        const pg2 = page({});
        const only = capTrack('fr');
        const s = mount(pg2, [only]);
        s.click(s.cc);
        assert.strictEqual(only.mode, 'showing');
        assert.strictEqual(pg2.P.get('captionLang'), 'fr');
        assert.strictEqual(pg2.P.get('captions'), true);
        s.click(s.cc);
        assert.strictEqual(pg2.P.get('captions'), false, 'toggle off stored in player-prefs');
    }
    // 4. A track with a label but no language code: the synced language goes back to auto (no stale language wins),
    //    and the label still comes back from the per-site key on the next player.
    {
        const pg = page({ [PREFS]: synced({ captionLang: 'de' }) });
        const a = capTrack('', 'Director'), b = capTrack('', 'Fans');
        const h = mount(pg, [a, b]);
        h.click(h.cc); h.click(menuItem(h, 'Fans'));
        assert.strictEqual(pg.P.get('captionLang'), 'auto', 'no code: the synced language is cleared');
        const a2 = capTrack('', 'Director'), b2 = capTrack('', 'Fans');
        mount(pg, [a2, b2]);
        assert.strictEqual(b2.mode, 'showing', 'the label comes back on the next player');
        assert.strictEqual(a2.mode, 'hidden');
    }
    // 5. A choice that lands later (the account's pull, another player or tab) applies to a player the viewer has not
    //    touched, never to one where they chose, and not to a player that left the page.
    {
        const pg = page({});
        const en = capTrack('en', '', 'showing'), es = capTrack('es');
        const untouched = mount(pg, [en, es]);
        const fr = capTrack('fr', '', 'showing'), de = capTrack('de');
        const chosen = mount(pg, [fr, de]);
        chosen.click(chosen.cc); chosen.click(menuItem(chosen, 'French'));
        const gone1 = capTrack('en', '', 'showing');
        const gone = mount(pg, [gone1]);
        gone.root.remove();
        pg.store[PREFS] = synced({ captions: true, captionLang: 'es' }, Date.now() + 1000);
        pg.window.dispatchEvent(Object.assign(new pg.window.Event('storage'), { key: PREFS }));
        assert.strictEqual(es.mode, 'showing', 'a later synced language applies');
        assert.strictEqual(en.mode, 'hidden');
        assert.strictEqual(untouched.cc.getAttribute('aria-pressed'), 'true');
        assert.strictEqual(fr.mode, 'showing', 'a choice made in this player is not overridden');
        pg.store[PREFS] = synced({ captions: false }, Date.now() + 2000);
        pg.window.dispatchEvent(Object.assign(new pg.window.Event('storage'), { key: PREFS }));
        assert.strictEqual(es.mode, 'hidden', 'a later synced Off applies');
        assert.strictEqual(untouched.cc.getAttribute('aria-pressed'), 'false', 'CC repaints');
        assert.strictEqual(gone1.mode, 'showing', 'a player that left the page is left alone');
    }
    // 6. Born before this change: only the per-site key is set, player-prefs holds nothing for captions. It decides
    //    as before, and nothing is copied into player-prefs (an old local choice must not beat a newer account one).
    {
        const pg = page({ [LEGACY]: JSON.stringify({ lang: 'es', label: '' }), [PREFS]: synced({ volume: 0.5 }) });
        const en = capTrack('en', '', 'showing'), es = capTrack('es');
        mount(pg, [en, es]);
        assert.strictEqual(es.mode, 'showing', 'the per-site key still applies');
        assert.ok(!('captionLang' in pg.P._state().v) && !('captions' in pg.P._state().v), 'nothing migrated');
        const pg2 = page({ [LEGACY]: 'off' });
        const t = capTrack('en', '', 'showing');
        mount(pg2, [t]);
        assert.strictEqual(t.mode, 'hidden', 'a per-site Off still applies');
    }
    // 7. No player-prefs on the page: the per-site key alone, as before.
    {
        const pg = page({ [LEGACY]: 'off' }, false);
        assert.strictEqual(pg.P, undefined);
        const t = capTrack('en', '', 'showing');
        const h = mount(pg, [t]);
        assert.strictEqual(t.mode, 'hidden');
        h.click(h.cc);
        assert.strictEqual(t.mode, 'showing');
        assert.deepStrictEqual(JSON.parse(pg.store[LEGACY]), { lang: 'en', label: '' });
    }
    // 8. A broken player-prefs (throws) counts as no synced choice, never as Off, and a pick still saves locally.
    {
        const pg = page({ [LEGACY]: JSON.stringify({ lang: 'es', label: '' }) }, false);
        pg.window.OVPlayerPrefs = { get() { throw new Error('boom'); }, set() { throw new Error('boom'); }, _state() { throw new Error('boom'); } };
        const en = capTrack('en', '', 'showing'), es = capTrack('es');
        const h = mount(pg, [en, es]);
        assert.strictEqual(es.mode, 'showing', 'the per-site key decides');
        h.click(h.cc); h.click(menuItem(h, 'Off'));
        assert.strictEqual(pg.store[LEGACY], 'off', 'the pick is kept locally');
    }
    // 9. An attached overlay owns captions: a synced change does not turn native tracks on under it.
    {
        const pg = page({});
        const en = capTrack('en');
        const h = mount(pg, [en]);
        h.cc.setAttribute('data-ov-caption-options', '');
        pg.store[PREFS] = synced({ captions: true, captionLang: 'en' }, Date.now() + 1000);
        pg.window.dispatchEvent(Object.assign(new pg.window.Event('storage'), { key: PREFS }));
        assert.strictEqual(en.mode, 'hidden', 'the overlay keeps native cues hidden');
    }
    // 10. A synced On that names no language ('auto': a label-only pick on another site) or a language this video
    //     lacks still turns captions on, over this site's older Off, at the first frame and when it lands later; the
    //     nearest track (same base language, else the first) shows. A track already showing is left as it is.
    {
        const pg = page({ [LEGACY]: 'off', [PREFS]: synced({ captions: false }) });
        const en = capTrack('en'), de = capTrack('de');
        const h = mount(pg, [en, de]);
        assert.strictEqual(en.mode, 'hidden', 'the synced Off applies first');
        pg.store[PREFS] = synced({ captions: true, captionLang: 'auto' }, Date.now() + 1000);
        pg.window.dispatchEvent(Object.assign(new pg.window.Event('storage'), { key: PREFS }));
        assert.strictEqual(en.mode, 'showing', 'a later synced On (auto) shows a track');
        assert.strictEqual(de.mode, 'hidden', 'only one');
        assert.strictEqual(h.cc.getAttribute('aria-pressed'), 'true', 'CC reads on');

        const pg2 = page({ [LEGACY]: 'off', [PREFS]: synced({ captions: true, captionLang: 'auto' }) });
        const t2 = capTrack('en');
        mount(pg2, [t2]);
        assert.strictEqual(t2.mode, 'showing', 'a synced On (auto) beats the per-site Off at the first frame');

        const pg3 = page({ [LEGACY]: 'off', [PREFS]: synced({ captions: false, captionLang: 'es-mx' }) });
        const fr = capTrack('fr'), es = capTrack('es');
        mount(pg3, [fr, es]);
        pg3.store[PREFS] = synced({ captions: true, captionLang: 'es-mx' }, Date.now() + 1000);
        pg3.window.dispatchEvent(Object.assign(new pg3.window.Event('storage'), { key: PREFS }));
        assert.strictEqual(es.mode, 'showing', 'a synced On for a language this video lacks shows the nearest track');
        assert.strictEqual(fr.mode, 'hidden');

        const pg4 = page({ [PREFS]: synced({ captions: true, captionLang: 'ja' }) });
        const en4 = capTrack('en'), de4 = capTrack('de', '', 'showing');
        mount(pg4, [en4, de4]);
        assert.strictEqual(de4.mode, 'showing', 'a track already showing is kept when none has the language');
        assert.strictEqual(en4.mode, 'hidden');

        const pg5 = page({ [LEGACY]: 'off', [PREFS]: synced({ volume: 0.5 }) });
        const t5 = capTrack('en');
        mount(pg5, [t5]);
        assert.strictEqual(t5.mode, 'hidden', 'the default On (never set) does not beat the per-site Off');
    }
    console.log('player-caplang-prefs: captions on/off and language through OVPlayerPrefs, synced first, local fallback');
})().catch((e) => { console.error(e); process.exit(1); });
