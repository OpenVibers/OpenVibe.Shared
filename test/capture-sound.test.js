'use strict';
// Preference-only tests. Nothing here has a real browser, microphone, camera, permission or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'ov-capture.js'), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
const same = (actual, expected, msg) => assert.deepEqual(clone(actual), expected, msg);
const WISHES = ['echoCancellation', 'noiseSuppression', 'autoGainControl'];
const wishes = v => Object.fromEntries(WISHES.map(k => [k, { ideal: typeof v === 'boolean' ? v : v[k] }]));
const room = wishes(false), voice = wishes(true);
const mediaError = name => Object.assign(new Error(name), { name });
class Track {
    constructor(kind) { this.kind = kind; this.readyState = 'live'; this.enabled = true; this.muted = false; }
    stop() { this.readyState = 'ended'; }
    addEventListener() {}
    removeEventListener() {}
}
class Stream {
    constructor(tracks = []) { this.tracks = tracks.slice(); }
    getTracks() { return this.tracks; }
    getVideoTracks() { return this.tracks.filter(t => t.kind === 'video'); }
    getAudioTracks() { return this.tracks.filter(t => t.kind === 'audio'); }
    addTrack(t) { this.tracks.push(t); }
}
const fakeStream = c => new Stream([...(c.video ? [new Track('video')] : []), ...(c.audio ? [new Track('audio')] : [])]);
function load(fake = async c => fakeStream(c)) {
    const calls = [], events = [], saved = new Map();
    const ctx = vm.createContext({
        navigator: { userAgent: 'Synthetic Android browser', mediaDevices: {
            getUserMedia: async c => { calls.push(clone(c)); return await fake(c, calls.length); },
        } },
        document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
        MediaStream: Stream, DOMException, setTimeout, clearTimeout, setInterval, clearInterval, console,
        localStorage: { getItem: k => saved.get(k) || null, setItem: (k, v) => saved.set(k, v) },
    });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    const c = ctx.OVCapture;
    c.on('opened', e => events.push(e.strategy));
    return { c, calls, events, saved, ctx };
}
const flush = () => new Promise(r => setImmediate(r));

(async () => {
    // Recording and streaming callers use the default room preference, optional rather than required.
    let t = load();
    await t.c.open({ mode: 'camera' });
    same(t.calls[0].audio, room, 'default room wishes'); // fail first on version 5: actual true
    await t.c.open({ mode: 'mic_only', sound: 'voice', mic: 'fixture-mic' });
    same(t.calls[1].audio, { deviceId: { ideal: 'fixture-mic' }, ...voice }, 'chosen microphone and voice wishes');
    assert.equal(t.calls[1].video, false);
    const custom = { echoCancellation: false, noiseSuppression: true, autoGainControl: false };
    await t.c.open({ sound: custom });
    same(t.calls[2].audio, wishes(custom));
    await t.c.open({ mode: 'camera_only', sound: 'voice' });
    assert.equal(t.calls[3].audio, false, 'camera-only stays silent');
    await t.c.open({ sound: 'room', audio: false });
    assert.equal(t.calls[4].audio, false, 'an explicit no-audio request stays false');

    // Same optional wishes in the separate strategy, including the selected microphone.
    t = load(async c => {
        if (c.video && c.audio) throw mediaError('OverconstrainedError');
        return fakeStream(c);
    });
    await t.c.open({ sound: 'voice', mic: 'fixture-mic' });
    same(t.events, ['separately']);
    same(t.calls[0].audio, { deviceId: { ideal: 'fixture-mic' }, ...voice });
    assert.equal(t.calls[1].audio, false);
    assert.equal(t.calls[2].video, false);
    same(t.calls[2].audio, { deviceId: { ideal: 'fixture-mic' }, ...voice });

    // Last-resort basic omits device choices, not the sound wishes; every strategy remains optional.
    for (const rule of ['room', 'voice', custom]) {
        t = load(async (c, n) => { if (n < 4) throw mediaError('NotFoundError'); return fakeStream(c); });
        await t.c.open({ sound: rule, mic: 'fixture-mic' });
        same(t.events, ['basic']);
        same(t.calls[3], { video: true, audio: rule === 'room' ? room : rule === 'voice' ? voice : wishes(rule) });
        assert.ok(!('deviceId' in t.calls[3].audio), 'basic asks for any microphone');
    }
    t = load(async (c, n) => { if (n < 3) throw mediaError('NotFoundError'); return fakeStream(c); });
    await t.c.open({ mode: 'camera_only', sound: 'voice' });
    same(t.calls.map(c => c.audio), [false, false, false]);
    same(t.events, ['basic']);
    // A separate preference is not permission; the same first refusal ends the request.
    for (const sound of ['room', 'voice', custom]) {
        t = load(async () => { throw mediaError('NotAllowedError'); });
        await assert.rejects(t.c.open({ sound }), e => e.name === 'NotAllowedError');
        assert.equal(t.calls.length, 1);
    }

    // Old caller-owned constraints have the same authority; do not merge the wishes back over a replacement.
    t = load(async c => {
        if (c.video && c.audio) throw mediaError('OverconstrainedError');
        return fakeStream(c);
    });
    const before = t.c.use('constraints', o => ({ ...before(o), audio: { echoCancellation: false } }));
    await t.c.open({ sound: 'voice' });
    same(t.calls[0].audio, { echoCancellation: false });
    same(t.calls[2].audio, { echoCancellation: false });
    same(t.events, ['separately']);

    // A choice is stored and portable, but an unchosen default is not a new field sent to old adapters.
    t = load();
    const oldAdapter = { writes: [], load: async () => ({ resolution: '480' }), save: async v => oldAdapter.writes.push(clone(v)) };
    const un = t.c.settings.sync(oldAdapter);
    await flush(); await flush();
    t.c.settings.save({ mirror: false });
    await flush();
    assert.ok(!('sound' in oldAdapter.writes[0]), 'default preference is not an extra old-adapter field');
    un();
    t.c.settings.save({ sound: { ...custom, extra: 'not a sound preference' }, mic: 'device-only-mic' });
    same(t.c.settings.load().sound, custom, 'only the three booleans are stored');
    same(JSON.parse(t.saved.get('ov_capture_settings')).sound, custom);
    const remote = { writes: [], load: async () => ({ sound: 'voice', mic: 'other-device' }), save: async v => remote.writes.push(clone(v)) };
    t.c.settings.sync(remote);
    await flush(); await flush();
    assert.equal(t.c.settings.load().sound, 'voice');
    assert.equal(t.c.settings.load().mic, 'device-only-mic');
    await t.c.open();
    same(t.calls[0].audio, { deviceId: { ideal: 'device-only-mic' }, ...voice });
    t.c.settings.save({ sound: custom });
    await flush();
    same(remote.writes[0].sound, custom);
    assert.ok(!('mic' in remote.writes[0]) && !('lens' in remote.writes[0]));

    // Reopening retains the choice actually made for that stream, not a later stored or mutated object.
    t = load();
    const original = { ...custom };
    const s = await t.c.open({ sound: original });
    original.noiseSuppression = false;
    t.c.settings.save({ sound: 'voice' });
    const g = t.c.guard(s);
    s.getVideoTracks()[0].readyState = 'ended';
    s.getAudioTracks()[0].readyState = 'ended';
    await g.check('fixture');
    same(t.calls[0].audio, wishes(custom));
    same(t.calls[1].audio, wishes(custom), 'reopen retains original preference');
    g.stop();
    s.getTracks().forEach(track => track.stop());

    assert.equal(t.c.version, 6);
    const current = t.ctx.OVCapture;
    vm.runInContext(source, t.ctx);
    assert.equal(t.ctx.OVCapture, current, 'equal copy does not replace');
    t.ctx.OVCapture = { version: 5 };
    vm.runInContext(source, t.ctx);
    assert.equal(t.ctx.OVCapture.version, 6, 'newer replaces five');
    const future = { version: 7 };
    t.ctx.OVCapture = future;
    vm.runInContext(source, t.ctx);
    assert.equal(t.ctx.OVCapture, future, 'an older copy cannot replace a newer one');
    console.log('capture sound: room/voice/custom, all strategies, refusal, camera-only, override, portable setting and guard');
})().catch(error => { console.error(error); process.exit(1); });
