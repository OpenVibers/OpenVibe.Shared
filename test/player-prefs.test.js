'use strict';
// player-prefs (M25): defaults, validation, per-setting newest-wins merge, localStorage
// round-trip, account pull/push when signed in, and silence when signed out. The module is
// driven in a vm context with a fake root (storage/fetch/navbar), as player-dvr-parts does.
// The two-site sync over real HTTP is player-prefs-chrome.test.js.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'player-prefs.js'), 'utf8');

function makeWorld({ token = 'tok-1', remote = null } = {}) {
    const ls = new Map();
    const fetches = [];
    const listeners = {};
    const events = [];
    const ctx = {
        console, Math, Number, JSON, Date, Set, Map,
        setTimeout, clearTimeout,
        localStorage: {
            getItem: (k) => (ls.has(k) ? ls.get(k) : null),
            setItem: (k, v) => ls.set(k, String(v)),
            removeItem: (k) => ls.delete(k),
        },
        document: { cookie: '' },
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
        addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
        dispatchEvent: (e) => { events.push(e); return true; },
        fetch: async (url, opts = {}) => {
            fetches.push({ url, opts });
            if ((opts.method || 'GET') === 'PUT') return { ok: true, json: async () => ({ ok: true }) };
            return { ok: true, json: async () => (remote ? { player: remote } : {}) };
        },
    };
    if (token) ctx.OpenVibeNavbar = { token: () => token };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return { P: ctx.OVPlayerPrefs, ls, fetches, listeners, events, ctx };
}
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    // Defaults, and unknown keys.
    {
        const { P } = makeWorld({ token: null });
        assert.strictEqual(P.get('captions'), true, 'captions default on');
        assert.strictEqual(P.get('volume'), 1);
        assert.strictEqual(P.get('rate'), 1);
        assert.strictEqual(P.get('quality'), 'auto');
        assert.strictEqual(P.get('nope'), undefined, 'an unknown key has no value');
        assert.deepStrictEqual(P.all().captionSize, 'medium');
    }

    // Set/get round-trip through localStorage, with a per-setting stamp.
    {
        const w = makeWorld({ token: null });
        const seen = [];
        w.P.on((k, v) => seen.push([k, v]));
        w.P.set('captions', false);
        w.P.set('volume', 0.4);
        assert.strictEqual(w.P.get('captions'), false);
        const stored = JSON.parse(w.ls.get('ov_player_prefs'));
        assert.deepStrictEqual(stored.v, { captions: false, volume: 0.4 });
        assert.ok(stored.at.captions > 0 && stored.at.volume >= stored.at.captions, 'each setting is stamped');
        assert.deepStrictEqual(seen, [['captions', false], ['volume', 0.4]], 'on() fires per change');
        assert.strictEqual(w.events.filter((e) => e.type === 'ov-player-prefs').length, 2, 'the CustomEvent fires too');
        // A fresh module over the same storage reads the choices back (the next page).
        const w2 = makeWorld({ token: null });
        w2.ls.set('ov_player_prefs', w.ls.get('ov_player_prefs'));
        // (makeWorld built its own storage; seed a second world properly below instead)
    }
    {
        // Next-page read-back with shared storage.
        const ls = new Map();
        const boot = () => {
            const ctx = {
                console, Math, Number, JSON, Date, Set, Map, setTimeout, clearTimeout,
                localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
                document: { cookie: '' }, CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
                addEventListener: () => {}, dispatchEvent: () => true,
            };
            vm.createContext(ctx);
            vm.runInContext(src, ctx);
            return ctx.OVPlayerPrefs;
        };
        boot().set('captionSize', 'large');
        assert.strictEqual(boot().get('captionSize'), 'large', 'the next page reads the choice from localStorage');
    }

    // Validation: bad values are refused and the effective value is returned unchanged.
    {
        const { P } = makeWorld({ token: null });
        assert.strictEqual(P.set('volume', 2), 1, 'volume above 1 refused');
        assert.strictEqual(P.set('volume', -0.5), 1, 'negative volume refused');
        assert.strictEqual(P.set('rate', 5), 1, 'rate above 4 refused');
        assert.strictEqual(P.set('rate', 1.3), 1.25, 'rate snaps to a quarter step');
        assert.strictEqual(P.set('captionLang', 'EN-US'), 'en-us', 'language canonicalises lower-case');
        assert.strictEqual(P.set('captionLang', 'x'), 'en-us', 'a bad language is refused, the effective value returned');
        assert.strictEqual(P.get('captionLang'), 'en-us');
        assert.strictEqual(P.set('captionSize', 'huge'), 'medium', 'an unlisted size refused');
        assert.strictEqual(P.set('quality', '720'), 720, 'a numeric quality canonicalises to a number');
        assert.strictEqual(P.set('quality', 999), 720, 'an unlisted height refused');
        assert.strictEqual(P.set('captions', 'yes'), true, 'a non-boolean refused');
        assert.strictEqual(P.set('nope', 1), undefined, 'an unknown key refused');
    }

    // Pure merge: per-setting newest wins; invalid remote entries drop.
    {
        const { P } = makeWorld({ token: null });
        const m = P._mergeRecords(
            { v: { captions: false, volume: 0.5 }, at: { captions: 100, volume: 50 } },
            { v: { captions: true, volume: 0.9, rate: 9 }, at: { captions: 50, volume: 80, rate: 999 } });
        assert.strictEqual(m.v.captions, false, 'the locally newer captions stays');
        assert.strictEqual(m.v.volume, 0.9, 'the remotely newer volume is adopted');
        assert.ok(!('rate' in m.v), 'an invalid remote value drops');
        assert.strictEqual(m.changed.join(','), 'volume', 'only the moved key reports changed');
        const cleaned = P._cleanRecord({ v: { volume: 3, mute: 'x', theater: true }, at: { theater: 'later' } });
        assert.strictEqual(cleaned.v.theater, true, 'cleaning keeps valid values');
        assert.ok(!('volume' in cleaned.v) && !('mute' in cleaned.v), 'cleaning drops invalid values');
        assert.ok(!('theater' in cleaned.at), 'a non-numeric stamp drops');
    }

    // Signed in: pull adopts the account copy (newest per setting) and reports it.
    {
        const w = makeWorld({ remote: { v: { captions: false, volume: 0.3 }, at: { captions: 9999999999999, volume: 9999999999999 } } });
        const seen = [];
        w.P.on((k, v) => seen.push([k, v]));
        w.P.set('volume', 0.8); // stamped now (real clock, far below the remote's far-future stamp)
        await tick();
        assert.strictEqual(w.P.get('captions'), false, 'the account captions adopted');
        assert.strictEqual(w.P.get('volume'), 0.3, 'the account volume (newer) beats the just-made local one');
        assert.ok(seen.some(([k, v]) => k === 'captions' && v === false), 'on() reports the adoption');
        assert.ok(w.fetches.some((f) => f.url === 'https://openvibe.network/api/themes/me/player'), 'the pull goes to the account endpoint');
    }

    // Signed in: push sends the record (debounced) with the person's token.
    {
        const w = makeWorld({ token: 'tok-9' });
        w.P.get('captions'); // triggers the pull (signed in)
        await tick();
        w.P.set('mute', true);
        await wait(550);
        const put = w.fetches.find((f) => f.opts.method === 'PUT');
        assert.ok(put, 'a change pushes to the account');
        assert.strictEqual(put.opts.headers.authorization, 'Bearer tok-9');
        const body = JSON.parse(put.opts.body);
        assert.strictEqual(body.v.mute, true);
        assert.ok(Number.isFinite(body.at.mute), 'the push carries per-setting stamps');
    }

    // Signed out: nothing is fetched, ever (guest or no token and no hint cookie).
    {
        const w = makeWorld({ token: null });
        w.P.get('captions');
        w.P.set('captions', false);
        await wait(550);
        assert.strictEqual(w.fetches.length, 0, 'signed out keeps everything local');
    }

    // Another tab's write is adopted through the storage event.
    {
        const w = makeWorld({ token: null });
        w.P.set('theater', false);
        w.ls.set('ov_player_prefs', JSON.stringify({ v: { theater: true }, at: { theater: Date.now() + 10000 } }));
        for (const fn of w.listeners.storage || []) fn({ key: 'ov_player_prefs' });
        assert.strictEqual(w.P.get('theater'), true, 'the other tab\u2019s newer choice is adopted');
    }

    console.log('player-prefs: defaults, validation, per-setting merge, pull/push signed-in, local-only signed-out');
})().catch((e) => { console.error(e); process.exit(1); });
