'use strict';
// The notice's sound (12-12, Codex's capture on openvibe.actor and openvibe.chat: GET /assets/sounds/notification.mp3
// 404). Only Live keeps the sound files; every other site asked its own address. The default sound set is the
// network's, on openvibe.live; where a file cannot load (a site's media-src, offline) a short chime is made with Web
// Audio instead, from then on, and a play the browser refuses before any tap (autoplay) is not taken as a failure.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'notification-ui.js'), 'utf8');
assert.match(src, /soundBase: 'https:\/\/openvibe\.live\/assets\/sounds'/, 'the network\'s sound set by default');
const from = src.indexOf('    const _soundFailed = new Set();');
const to = src.indexOf('    // ── Layers:', from);
assert.ok(from > 0 && to > from, 'the sound code');
const code = src.slice(from, to);

function sandbox({ playRejects = null, audioErrors = false } = {}) {
    const played = [], tones = [];
    class FakeAudio {
        constructor(url) { this.url = url; this.listeners = {}; played.push(['new', url]); }
        addEventListener(type, fn) { this.listeners[type] = fn; if (type === 'error' && audioErrors) setImmediate(fn); }
        play() { played.push(['play', this.url]); return playRejects ? Promise.reject(Object.assign(new Error('x'), { name: playRejects })) : Promise.resolve(); }
    }
    class FakeCtx {
        constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
        createOscillator() { const o = { type: '', frequency: {}, connect() {}, start() { tones.push(o.frequency.value); }, stop() {} }; return o; }
        createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
        resume() { return Promise.resolve(); }
    }
    const ctx = { Audio: FakeAudio, root: { AudioContext: FakeCtx }, _preferences: { sound: true }, inQuiet: () => false,
        SOUNDS: { normal: 'notification.mp3', high: 'notification-high.mp3', critical: 'notification-alarm.mp3' },
        _config: { soundBase: 'https://openvibe.live/assets/sounds' }, _audioCache: {}, setImmediate };
    vm.createContext(ctx);
    vm.runInContext(`${code}\nthis.playSound = playSound;`, ctx);
    return { ctx, played, tones };
}
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
    // A file that loads: played from the network's set, no chime.
    let s = sandbox();
    s.ctx.playSound('normal'); await tick();
    assert.deepStrictEqual(s.played, [['new', 'https://openvibe.live/assets/sounds/notification.mp3'], ['play', 'https://openvibe.live/assets/sounds/notification.mp3']]);
    assert.deepStrictEqual(s.tones, [], 'no chime while the file plays');

    // A file that cannot load: a chime now and from then on, without asking for the file again.
    s = sandbox({ audioErrors: true, playRejects: 'NotSupportedError' });
    s.ctx.playSound('high'); await tick(); await tick();
    assert.deepStrictEqual(s.tones, [784, 988], 'the made chime');
    const asked = s.played.length;
    s.ctx.playSound('high'); await tick();
    assert.strictEqual(s.played.length, asked, 'the file is not asked for again');
    assert.deepStrictEqual(s.tones, [784, 988, 784, 988]);

    // The browser refusing sound before any tap is not a failure: nothing is marked, nothing is made.
    s = sandbox({ playRejects: 'NotAllowedError' });
    s.ctx.playSound('normal'); await tick();
    assert.deepStrictEqual(s.tones, [], 'autoplay refused: no chime either');
    s.ctx.playSound('normal'); await tick();
    assert.strictEqual(s.played.filter(([k]) => k === 'play').length, 2, 'and the file is tried again next time');
    console.log('notification sound: the network\'s set by default, a made chime where it cannot load, autoplay refusals are not failures');
})().catch((e) => { console.error(e); process.exit(1); });
