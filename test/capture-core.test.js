'use strict';
/**
 * ov-capture.js (window.OVCapture), the capture core Live, Cam and the composer share, run against a fake browser:
 *   - the strategies in order, the first that opens wins; a refusal stops at once; a hung strategy is timed out;
 *   - every part can be replaced (and the replaced one called through); strategies added, removed, replaced, reset;
 *   - the screen, a photo and a recording;
 *   - the person's settings: this device first; the portable ones follow them through settings.sync(), while camera and
 *     microphone ids stay on the device;
 *   - plain words for every failure, with the site's own last step;
 *   - one copy wins (a newer one is never replaced by an older), and the module fetches nothing from anywhere.
 *   node test/capture-core.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'ov-capture.js'), 'utf8');
const code = source.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
assert.ok(!/https?:\/\//.test(code), 'the module names no URL');
assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|importScripts|createElement\(['"]script/.test(code), 'the module fetches nothing and loads nothing');

class FakeTrack { constructor(kind) { this.kind = kind; this.stopped = false; } stop() { this.stopped = true; } }
class FakeStream {
    constructor(tracks = []) { this.tracks = tracks.slice(); }
    getTracks() { return this.tracks; }
    getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
    getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
    addTrack(t) { this.tracks.push(t); }
}
class FakeDOMException extends Error { constructor(message, name) { super(message); this.name = name; } }
class FakeBlob { constructor(parts, o = {}) { this.parts = parts; this.type = o.type || ''; this.size = parts.length; } }
class FakeRecorder {
    constructor(stream, options) { this.stream = stream; this.mimeType = (options && options.mimeType) || 'video/webm'; this.state = 'inactive'; FakeRecorder.last = this; }
    static isTypeSupported(t) { return /webm/.test(t); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable({ data: { size: 3 } }); this.onstop(); }
}

function load({ gum, display, ua, extra = {} } = {}) {
    const store = new Map();
    const calls = [];
    const ctx = vm.createContext({
        navigator: {
            userAgent: ua || 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36', maxTouchPoints: 5, onLine: true,
            mediaDevices: {
                getUserMedia: gum ? (c) => { calls.push(c); return gum(c, calls.length); } : undefined,
                getDisplayMedia: display ? (c) => { calls.push(c); return display(c); } : undefined,
                enumerateDevices: async () => [{ kind: 'videoinput', deviceId: 'a', label: 'Front' }],
            },
        },
        MediaStream: FakeStream, DOMException: FakeDOMException, Blob: FakeBlob, MediaRecorder: FakeRecorder,
        setTimeout, clearTimeout, setInterval, clearInterval, console, isSecureContext: true,
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
        document: { addEventListener() {} },
        ...extra,
    });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return { capture: ctx.OVCapture, calls, store, ctx };
}
// Values made inside the vm come from another realm: compare them as JSON.
const same = (a, b, msg) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg);
const both = (c) => new FakeStream([...(c.video ? [new FakeTrack('video')] : []), ...(c.audio ? [new FakeTrack('audio')] : [])]);
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
    // ── Opening a camera ──
    let t = load({ gum: async (c) => both(c) });
    assert.strictEqual(t.capture.version, 5);   // 4 (12-12): light(); 5 (12-22): recordType()
    let s = await t.capture.open({ mode: 'camera', facing: 'environment', resolution: '1080' });
    assert.strictEqual(s.getVideoTracks().length, 1);
    assert.strictEqual(t.calls.length, 1, 'the preferred way opened it in one call');
    same(t.calls[0].video.facingMode, { ideal: 'environment' });
    assert.strictEqual(t.calls[0].video.height.ideal, 1080);

    // Both at once refused by the hardware (an Android phone): the camera, then the microphone, each on its own.
    t = load({ gum: async (c) => { if (c.video && c.audio) throw new FakeDOMException('busy', 'OverconstrainedError'); return both(c); } });
    const seen = [];
    t.capture.on('failed', (e) => seen.push(`failed:${e.strategy}`));
    t.capture.on('opened', (e) => seen.push(`opened:${e.strategy}`));
    s = await t.capture.open({ mode: 'camera' });
    assert.strictEqual(s.getVideoTracks().length + s.getAudioTracks().length, 2);
    same(seen, ['failed:preferred', 'opened:separately']);

    // A refusal is the person's answer: no second way of asking.
    t = load({ gum: async () => { throw new FakeDOMException('denied', 'NotAllowedError'); } });
    await assert.rejects(t.capture.open({ mode: 'camera' }), (e) => e.name === 'NotAllowedError');
    assert.strictEqual(t.calls.length, 1, 'stopped after the refusal');

    // Several failures: the one that says most about what to do is the one reported.
    t = load({ gum: async (c, n) => { throw new FakeDOMException('x', n === 1 ? 'NotFoundError' : 'NotReadableError'); } });
    await assert.rejects(t.capture.open({ mode: 'camera' }), (e) => e.name === 'NotReadableError');

    // A strategy that never answers is timed out, and the next one runs.
    t = load({ gum: async (c, n) => (n === 1 ? new Promise(() => {}) : both(c)) });
    t.capture.use('timeoutMs', 30);
    s = await t.capture.open({ mode: 'camera' });
    assert.ok(s.getVideoTracks().length, 'opened after the timed-out strategy');

    // Asked for a camera and given none: not opened, and its tracks are stopped.
    const lone = new FakeTrack('audio');
    t = load({ gum: async () => new FakeStream([lone]) });
    await assert.rejects(t.capture.open({ mode: 'camera' }), (e) => e.name === 'NotFoundError');
    assert.ok(lone.stopped, 'the half-open stream was stopped');

    // ── Parts and strategies ──
    t = load({ gum: async (c) => both(c) });
    const before = t.capture.use('constraints', (o) => ({ ...before(o), audio: { echoCancellation: false } }));
    await t.capture.open({ mode: 'camera' });
    same(t.calls[0].audio, { echoCancellation: false });
    assert.throws(() => t.capture.part('nope'), /no capture part "nope"/);
    for (const p of ['constraints', 'getUserMedia', 'getDisplayMedia', 'enumerate', 'meter', 'light', 'luma', 'network', 'still', 'recorder', 'pump', 'mimeTypes', 'store', 'portable', 'explain', 'timeoutMs']) {
        assert.ok(t.capture.parts().includes(p), `the ${p} part can be replaced`);
    }
    // 4.435.0: a video with its size but no frame yet draws nothing, which read as black: no reading at all.
    const neverDrawn = { getContext: () => { throw new Error('drawn before the first frame'); } };
    assert.strictEqual(t.capture.part('luma')({ videoWidth: 640, videoHeight: 360, readyState: 1 }, neverDrawn), null, 'no luma before the first frame');
    t = load({ gum: async (c) => both(c) });
    same(t.capture.strategies.list().map((x) => x.name), ['preferred', 'separately', 'basic']);
    let ran = '';
    t.capture.strategies.add({ name: 'mine', open: async () => { ran = 'mine'; return both({ video: true, audio: true }); } }, { before: 'preferred' });
    same(t.capture.strategies.list().map((x) => x.name), ['mine', 'preferred', 'separately', 'basic']);
    await t.capture.open({ mode: 'camera' });
    assert.strictEqual(ran, 'mine');
    t.capture.strategies.remove('mine');
    t.capture.strategies.add({ name: 'last', open: async () => both({ video: true, audio: true }) }, { after: 'basic' });
    same(t.capture.strategies.list().map((x) => x.name), ['preferred', 'separately', 'basic', 'last']);
    t.capture.strategies.reset();
    same(t.capture.strategies.list().map((x) => x.name), ['preferred', 'separately', 'basic']);
    assert.throws(() => t.capture.strategies.add({ name: 'x' }), /a strategy is/);

    // ── The screen ──
    t = load({ gum: async (c) => both(c), display: async (c) => both({ video: true, audio: c.audio }) });
    s = await t.capture.screen({ frameRate: 15 });
    assert.strictEqual(s.getVideoTracks().length, 1);
    assert.strictEqual(t.calls[0].video.frameRate.ideal, 15);
    same(t.capture.can(), { camera: true, screen: true, record: true, secure: true });
    t = load({ gum: async (c) => both(c) });
    await assert.rejects(t.capture.screen(), (e) => e.name === 'NoApi');
    assert.strictEqual(t.capture.can().screen, false, 'a page can hide "share your screen" where it cannot work');

    // ── A photo, through the replaceable still part ──
    t = load({ gum: async (c) => both(c) });
    let asked = null;
    t.capture.use('still', async (stream, o) => { asked = o; return new FakeBlob(['jpg'], { type: o.type || 'image/jpeg' }); });
    const photo = await t.capture.photo(await t.capture.open({ mode: 'camera_only' }), { mirror: true });
    assert.strictEqual(photo.type, 'image/jpeg');
    assert.strictEqual(asked.mirror, true);
    // The real still part says so plainly when there is no picture to take.
    t = load({ gum: async (c) => both(c) });
    await assert.rejects(t.capture.photo(new FakeStream([new FakeTrack('audio')])), (e) => e.name === 'NotFoundError');

    // ── A recording: the first supported format, events, a stop that gives a Blob ──
    t = load({ gum: async (c) => both(c) });
    const got = [];
    t.capture.on('recorded', (e) => got.push(e.blob.type));
    const rec = t.capture.record(await t.capture.open({ mode: 'camera' }), { maxSeconds: 5 });
    assert.strictEqual(rec.mimeType, 'video/webm;codecs=vp9,opus', 'mp4 is not supported by the fake browser: the first webm is used');
    const clip = await rec.stop();
    assert.strictEqual(clip.type, 'video/webm');
    same(got, ['video/webm']);
    assert.strictEqual(await rec.stop(), clip, 'stop twice gives the same clip');
    // Cancelled: nothing comes back.
    const rec2 = t.capture.record(new FakeStream([new FakeTrack('audio')]));
    assert.strictEqual(rec2.mimeType, 'audio/webm;codecs=opus', 'an audio-only stream records audio');
    rec2.cancel();
    // A browser that never sends 'stop' (Firefox, a still tab shared, 12-11: Stop froze at 0:20): what was recorded is the clip.
    t = load({ gum: async (c) => both(c) });
    const quiet = t.capture.record(await t.capture.open({ mode: 'camera' }), { maxSeconds: 30 });
    const silent = FakeRecorder.last;
    silent.stop = function () { this.state = 'inactive'; };
    silent.requestData = function () { this.ondataavailable({ data: { size: 5 } }); };
    const t0 = Date.now();
    const late = await quiet.stop();
    assert.ok(late && late.size === 1 && late.type === 'video/webm', 'the pieces recorded so far are the clip');
    assert.ok(Date.now() - t0 >= 3900 && Date.now() - t0 < 6000, 'after four seconds, not never');

    // ── Firefox and a shared tab (12-11, Codex: a still tab recorded nothing): the canvas is recorded, at a steady rate ──
    {
        const made = [];
        let intervals = 0, cleared = 0;
        const fakeDoc = {
            addEventListener() {},
            createElement(tag) {
                if (tag === 'canvas') {
                    const c = { width: 0, height: 0, getContext: () => ({ drawImage() {}, fillRect() {}, fillStyle: '' }),
                        captureStream: (fps) => { const out = new FakeStream([new FakeTrack('video')]); out.fps = fps; made.push(out); return out; } };
                    return c;
                }
                return { muted: false, playsInline: false, srcObject: null, videoWidth: 1920, videoHeight: 1080, play: () => Promise.resolve() };
            },
        };
        const ff = load({ ua: 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0', extra: {
            document: fakeDoc,
            setInterval: (f, ms) => { intervals++; return setInterval(f, ms); },
            clearInterval: (id) => { cleared++; clearInterval(id); },
        } });
        const screenTrack = new FakeTrack('video');
        screenTrack.getSettings = () => ({ displaySurface: 'browser', width: 1920, height: 1080 });
        const mic = new FakeTrack('audio');
        const shared = new FakeStream([screenTrack, mic]);
        const r = ff.capture.record(shared, { maxSeconds: 5 });
        const recorded = FakeRecorder.last.stream;
        assert.strictEqual(made.length, 1, 'a canvas stream was made');
        assert.strictEqual(recorded, made[0], 'the recorder records the canvas, not the still tab');
        assert.ok(recorded.getAudioTracks().includes(mic), 'with the tab\'s sound');
        assert.strictEqual(made[0].fps, 30);
        await r.stop();
        assert.ok(cleared >= 1 && recorded.getVideoTracks()[0].stopped, 'stopping ends the pump');
        // A camera on Firefox, and a shared tab on Chrome, record the stream itself.
        const cam = ff.capture.record(new FakeStream([new FakeTrack('video')]), { maxSeconds: 5 });
        assert.strictEqual(made.length, 1, 'a camera needs no pump');
        cam.cancel();
        const chrome = load({ extra: { document: fakeDoc } });
        const t2 = new FakeTrack('video'); t2.getSettings = () => ({ displaySurface: 'browser' });
        chrome.capture.record(new FakeStream([t2]), { maxSeconds: 5 }).cancel();
        assert.strictEqual(made.length, 1, 'Chrome records the tab as it is');
    }

    // ── A soundless video is recorded without a sound codec (12-21, measured in Firefox 162 sharing a screen: no sound
    //    track, and "video/webm;codecs=vp8,opus" wrote 0 bytes and never stopped, while "vp8" gave a clip) ──
    {
        class FirefoxRecorder extends FakeRecorder {
            static isTypeSupported(t) { return /^video\/webm(;codecs=vp8(,opus)?)?$|^audio\/webm/.test(t); }
            start() { this.state = 'recording'; this.mute = /opus/.test(this.mimeType) && !this.stream.getAudioTracks().some((a) => a.readyState !== 'ended'); }
            requestData() { if (!this.mute) this.ondataavailable({ data: { size: 4 } }); }
            stop() { this.state = 'inactive'; if (!this.mute) { this.ondataavailable({ data: { size: 4 } }); this.onstop(); } }
        }
        // A shared window: Firefox names it by its title and reports no displaySurface, so no pump runs either.
        const ff = load({ ua: 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0', extra: { MediaRecorder: FirefoxRecorder } });
        const win = new FakeTrack('video'); win.label = 'OpenVibe.Help — Mozilla Firefox'; win.getSettings = () => ({ width: 1280, height: 800 });
        const shot = ff.capture.record(new FakeStream([win]), { maxSeconds: 30 });
        assert.strictEqual(shot.mimeType, 'video/webm;codecs=vp8', 'no opus asked of a stream with no sound');
        const t1 = Date.now();
        const clip2 = await shot.stop();
        assert.ok(clip2 && clip2.size > 0, 'Stop gives a clip to review, not "No video was recorded"');
        assert.ok(Date.now() - t1 < 1000, 'at once: the recorder stopped by itself');
        // With a microphone the sound codec stays.
        const voiced = ff.capture.record(new FakeStream([new FakeTrack('video'), new FakeTrack('audio')]), { maxSeconds: 30 });
        assert.strictEqual(voiced.mimeType, 'video/webm;codecs=vp8,opus');
        voiced.cancel();
        // A microphone that ended (unplugged, taken by another app) sends no sound either: no opus, and Stop gives a clip
        // (the review of #999: the ended mic still asked for opus).
        const gone = new FakeTrack('audio'); gone.readyState = 'ended';
        const ended = ff.capture.record(new FakeStream([new FakeTrack('video'), gone]), { maxSeconds: 30 });
        assert.strictEqual(ended.mimeType, 'video/webm;codecs=vp8', 'an ended microphone is no sound');
        const clip3 = await ended.stop();
        assert.ok(clip3 && clip3.size > 0, 'and Stop gives a clip to review');
        const live = new FakeTrack('audio'); live.readyState = 'live';
        assert.strictEqual(ff.capture.recordType(new FakeStream([new FakeTrack('video'), gone, live])), 'video/webm;codecs=vp8,opus', 'one live track is sound');
        // recordType() is the same choice for a page's own recorder: Cam's trim records its review <video>'s
        // captureStream(), which has no audio track for a soundless clip and an ended one once the clip's sound is done.
        assert.strictEqual(ff.capture.recordType(new FakeStream([new FakeTrack('video')])), 'video/webm;codecs=vp8', 'a soundless trim asks for no opus');
        assert.strictEqual(ff.capture.recordType(new FakeStream([new FakeTrack('video'), gone])), 'video/webm;codecs=vp8');
        assert.strictEqual(ff.capture.recordType(new FakeStream([new FakeTrack('video'), live])), 'video/webm;codecs=vp8,opus', 'a voiced trim keeps its sound');
        assert.strictEqual(ff.capture.recordType(new FakeStream([new FakeTrack('video')]), 'video/webm;codecs=vp8,opus'), 'video/webm;codecs=vp8', 'a named format loses its sound codec too');
        // A named format loses only its sound codec; one with nothing else left is the bare container.
        class Mp4Recorder extends FakeRecorder { static isTypeSupported(t) { return t === 'video/mp4;codecs=avc1' || t === 'video/webm'; } }
        const mp4 = load({ extra: { MediaRecorder: Mp4Recorder } });
        const quietMp4 = mp4.capture.record(new FakeStream([new FakeTrack('video')]), { maxSeconds: 5 });
        assert.strictEqual(quietMp4.mimeType, 'video/mp4;codecs=avc1');
        quietMp4.cancel();
        const named = mp4.capture.record(new FakeStream([new FakeTrack('video')]), { maxSeconds: 5, mimeType: 'video/webm;codecs="opus"' });
        assert.strictEqual(named.mimeType, 'video/webm');
        named.cancel();
    }

    // A recorder that sends data but never 'stop' or 'error' (the review of #999, missing-terminal), on the soundless path
    // and with an ended microphone: Stop is bounded (four seconds), and what was recorded is the clip. With no data at all
    // it is an empty clip, which the page shows as "No video was recorded" with Try again, not a hang.
    {
        class NoStopRecorder extends FakeRecorder {
            constructor(...a) { super(...a); NoStopRecorder.last = this; }
            static isTypeSupported(t) { return /^video\/webm(;codecs=vp8(,opus)?)?$/.test(t); }
            requestData() { if (this.sends) this.ondataavailable({ data: { size: 4 } }); }
            stop() { this.state = 'inactive'; }
        }
        const nsr = load({ extra: { MediaRecorder: NoStopRecorder } });
        const gone2 = new FakeTrack('audio'); gone2.readyState = 'ended';
        const withData = nsr.capture.record(new FakeStream([new FakeTrack('video'), gone2]), { maxSeconds: 30 });
        NoStopRecorder.last.sends = true;
        assert.strictEqual(withData.mimeType, 'video/webm;codecs=vp8');
        const noData = nsr.capture.record(new FakeStream([new FakeTrack('video')]), { maxSeconds: 30 });
        const t2 = Date.now();
        const [kept, empty] = await Promise.all([withData.stop(), noData.stop()]);
        assert.ok(kept && kept.size === 1, 'data without a stop event is still the clip');
        assert.ok(empty && empty.size === 0, 'no data and no stop event: an empty clip, to try again');
        assert.ok(Date.now() - t2 >= 3900 && Date.now() - t2 < 6000, 'bounded: four seconds after Stop, not never');
    }

    // ── Settings: this device, then the person ──
    t = load({ gum: async (c) => both(c) });
    let saved = null;
    t.capture.on('settings', (e) => { saved = e.settings; });
    t.capture.settings.save({ mirror: false, resolution: '1080', lens: 'cam-back-1' });
    assert.strictEqual(t.capture.settings.load().resolution, '1080');
    assert.strictEqual(saved.mirror, false);
    assert.ok(t.store.get('ov_capture_settings').includes('1080'), 'kept on this device');
    // A remote store (OpenVibe.Cam's camera settings, for example): its portable choices arrive; device ids stay here.
    const remote = { v: { mirror: true, resolution: '480', effects: 'warm', lens: 'someone-elses-camera' }, saves: [] };
    const synced = [];
    t.capture.on('synced', (e) => synced.push(e.settings));
    const unsync = t.capture.settings.sync({ load: async () => remote.v, save: async (v) => { remote.saves.push(v); } });
    await tick(); await tick();
    const now = t.capture.settings.load();
    assert.strictEqual(now.resolution, '480', 'the person\'s resolution followed them');
    assert.strictEqual(now.effects, 'warm');
    assert.strictEqual(now.lens, 'cam-back-1', 'a camera id from another device is never taken');
    assert.strictEqual(synced.length, 1);
    // A change here goes to the remote store, without device ids.
    t.capture.settings.save({ mirror: false });
    await tick();
    assert.strictEqual(remote.saves.length, 1);
    assert.strictEqual(remote.saves[0].mirror, false);
    assert.ok(!('lens' in remote.saves[0]) && !('mic' in remote.saves[0]), 'device ids never leave the device');
    // A device-only change is not sent.
    t.capture.settings.save({ mic: 'usb-mic' });
    await tick();
    assert.strictEqual(remote.saves.length, 1);
    // A remote that fails leaves this device working, and says so.
    unsync();
    let failed = null;
    t.capture.on('sync-failed', (e) => { failed = e.error; });
    t.capture.settings.sync({ load: async () => { throw new Error('offline'); }, save: async () => {} });
    await tick(); await tick();
    assert.ok(failed && /offline/.test(failed.message));
    assert.strictEqual(t.capture.settings.load().mic, 'usb-mic');
    assert.throws(() => t.capture.settings.sync({}), /settings\.sync takes/);
    // A replaced store is used.
    const mem = {};
    t.capture.use('store', { load: () => mem.v || {}, save: (v) => { mem.v = v; } });
    t.capture.settings.save({ lens: 'back-wide' });
    assert.strictEqual(mem.v.lens, 'back-wide');

    // ── Plain words ──
    t = load({ gum: async (c) => both(c) });
    assert.match(t.capture.explain({ name: 'NotAllowedError' }, 'camera').title, /said no to the camera and microphone/);
    const found = t.capture.explain({ name: 'NotFoundError' }, 'camera', { instead: 'Or go live with your screen instead.' });
    assert.strictEqual(found.steps[found.steps.length - 1], 'Or go live with your screen instead.', 'the site adds its own last step');
    assert.match(t.capture.explain({ name: 'NotAllowedError' }, 'screen').title, /Screen sharing was stopped/);
    assert.match(t.capture.explain({ name: 'NoApi' }, 'screen').steps[0], /Phones can't share their screen/);
    assert.ok(!/openvibe\.live/.test(JSON.stringify(t.capture.explain({ name: 'NoApi' }, 'camera'))), 'no site\'s name in the shared words');
    const mac = load({ gum: async (c) => both(c), ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', extra: {} });
    mac.ctx.navigator.maxTouchPoints = 0;
    assert.match(mac.capture.explain({ name: 'NotAllowedError' }, 'screen').steps.join(' '), /Screen Recording/);
    const inApp = load({ ua: 'Instagram 350 (iPhone)' });
    await assert.rejects(inApp.capture.open({}), (e) => e.name === 'NoApi');
    assert.match(inApp.capture.explain({ name: 'NoApi' }, 'camera').steps.join(' '), /inside another app/);

    // ── One copy wins: an older or equal copy loaded later changes nothing ──
    t = load({ gum: async (c) => both(c) });
    const first = t.ctx.OVCapture;
    vm.runInContext(source, t.ctx);
    assert.strictEqual(t.ctx.OVCapture, first, 'a second copy of the same version keeps the first');
    t.ctx.OVCapture = { version: 1 };
    vm.runInContext(source, t.ctx);
    assert.strictEqual(t.ctx.OVCapture.version, 5, 'a newer copy replaces an older one (Live\'s own, version 1)');
    t.ctx.OVCapture = { version: 4 };
    vm.runInContext(source, t.ctx);
    assert.strictEqual(typeof t.ctx.OVCapture.recordType, 'function', 'and a version 4 copy (opus for any audio track) too');

    console.log('capture-core: strategies, parts, screen, photo, recording, settings that follow the person, plain words, one copy wins');
})().catch((e) => { console.error(e); process.exit(1); });
