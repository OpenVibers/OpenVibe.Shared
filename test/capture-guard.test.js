'use strict';
/**
 * OVCapture.guard (12-11; the owner live from a phone: "freezes on first frame anytime I try and go live", "the camera
 * just freezes randomly … a modular, multi-purpose shared system … for all this camera-related shit"). Android takes a
 * page's camera away in another app and keeps the microphone. Back in view, a camera whose track ended, stays muted or
 * sends no frame to the page's preview is opened again the way it was opened (the camera alone when the microphone
 * still works), handed to the page, and the old camera stopped; a working camera is left alone; one turned off on
 * purpose too; three failures in a row stop trying and say so.
 *   node test/capture-guard.test.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'ov-capture.js'), 'utf8');

class FakeTrack {
    constructor(kind) { this.kind = kind; this.readyState = 'live'; this.muted = false; this.enabled = true; this.listeners = {}; }
    stop() { this.readyState = 'ended'; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter((f) => f !== fn); }
    fire(type) { (this.listeners[type] || []).forEach((f) => f()); }
}
class FakeStream {
    constructor(tracks = []) { this.tracks = tracks.slice(); }
    getTracks() { return this.tracks; }
    getVideoTracks() { return this.tracks.filter((t) => t.kind === 'video'); }
    getAudioTracks() { return this.tracks.filter((t) => t.kind === 'audio'); }
    addTrack(t) { this.tracks.push(t); }
}

function load() {
    const calls = [];
    const docListeners = {};
    const document = {
        visibilityState: 'visible',
        addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
        removeEventListener: (type, fn) => { docListeners[type] = (docListeners[type] || []).filter((f) => f !== fn); },
    };
    const ctx = vm.createContext({
        navigator: { userAgent: 'Android', mediaDevices: { getUserMedia: async (c) => { calls.push(c); return new FakeStream([...(c.video ? [new FakeTrack('video')] : []), ...(c.audio ? [new FakeTrack('audio')] : [])]); } } },
        MediaStream: FakeStream, DOMException: class extends Error { constructor(m, n) { super(m); this.name = n; } },
        setTimeout, clearTimeout, setInterval, clearInterval, console, isSecureContext: true,
        localStorage: { getItem: () => null, setItem() {} },
        document,
    });
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    const show = (state) => { document.visibilityState = state; (docListeners.visibilitychange || []).forEach((f) => f()); };
    return { capture: ctx.OVCapture, calls, show, docListeners };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    // Back from another app with an ended camera: opened again, the camera alone (the microphone still works), handed over.
    let t = load();
    assert.strictEqual(t.capture.version, 5);   // 4 (12-12): light(); 5 (12-22): recordType()
    let s = await t.capture.open({ mode: 'camera', facing: 'environment' });
    const replaced = [];
    let g = t.capture.guard(s, { onReplace: (fresh, was) => replaced.push([fresh, was]) });
    const events = [];
    t.capture.on('reopened', (e) => events.push(e.why));
    t.show('hidden');
    s.getVideoTracks()[0].readyState = 'ended';
    t.show('visible');
    await wait(500);
    assert.strictEqual(replaced.length, 1, 'the camera is opened again and handed to the page');
    assert.strictEqual(replaced[0][1], s);
    assert.strictEqual(replaced[0][0].getVideoTracks().length, 1);
    assert.strictEqual(replaced[0][0].getAudioTracks().length, 0, 'the microphone still worked: the camera alone');
    assert.strictEqual(t.calls[1].audio, false);
    assert.deepStrictEqual(JSON.parse(JSON.stringify(t.calls[1].video.facingMode)), { ideal: 'environment' }, 'the same camera as before');
    assert.strictEqual(g.stream, replaced[0][0]);
    assert.ok(/back in view: ended/.test(events[0]));
    g.stop();

    // A camera that stays muted in view is taken; a short mute is not.
    t = load();
    s = await t.capture.open({ mode: 'camera' });
    replaced.length = 0;
    g = t.capture.guard(s, { onReplace: (fresh) => replaced.push(fresh) });
    const v = s.getVideoTracks()[0];
    v.muted = true; v.fire('mute');
    await wait(300);
    v.muted = false; v.fire('unmute');
    await wait(1500);
    assert.strictEqual(replaced.length, 0, 'a short mute is left alone');
    v.muted = true; v.fire('mute');
    await wait(1700);
    assert.strictEqual(replaced.length, 1, 'a mute that lasts: opened again');
    g.stop();

    // No frames on the page's preview: opened again. A working camera, and one turned off on purpose, are left alone.
    t = load();
    s = await t.capture.open({ mode: 'camera' });
    replaced.length = 0;
    let frames = false;
    const video = { srcObject: s, paused: false, requestVideoFrameCallback: (cb) => { if (frames) setTimeout(cb, 5); } };
    g = t.capture.guard(s, { video, checkMs: 200, onReplace: (fresh) => { replaced.push(fresh); video.srcObject = fresh; } });
    await g.check('test');
    assert.strictEqual(replaced.length, 1, 'no frames: opened again');
    frames = true;
    await g.check('test');
    assert.strictEqual(replaced.length, 1, 'frames flow: left alone');
    g.stream.getVideoTracks()[0].enabled = false;
    frames = false;
    await g.check('test');
    assert.strictEqual(replaced.length, 1, 'a camera turned off on purpose is not reopened');
    g.stop();
    assert.strictEqual((t.docListeners.visibilitychange || []).length, 0, 'stop() leaves nothing behind');

    // Three failures in a row: it stops trying and says so.
    t = load();
    s = await t.capture.open({ mode: 'camera' });
    let gaveUp = 0;
    t.capture.on('guard-gave-up', () => gaveUp++);
    g = t.capture.guard(s, { reopen: async () => { throw new Error('NotReadableError'); } });
    s.getVideoTracks()[0].readyState = 'ended';
    await g.check('a'); await g.check('b'); await g.check('c');
    assert.strictEqual(gaveUp, 1);
    console.log('capture guard: a camera taken in another app comes back, the same way, the camera alone; working ones are left alone');
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
