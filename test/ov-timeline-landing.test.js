'use strict';
// MEDIA-04: a seek is measured where its first shown frame lands on the wall clock, not where the bar moved.
// Inert fixture: a recording with a restart gap; seeks at 25/50/75/95 % and near live; a frame shown while the
// seek still runs, a landing off by seconds, a landing in the gap, no frame (hidden tab), a seek that never ends,
// a newer seek superseding an older one, and the bar's bindVideo wiring (off unless the host asks).
const assert = require('assert');
const T = require('../ov-timeline');

const MIN = 60000;
const S = 1765938000000;
const timeline = {
    start: S, liveEdge: S + 20 * MIN,
    ranges: [{ from: S, to: S + 9 * MIN }, { from: S + 12 * MIN, to: S + 20 * MIN }],
    gaps: [{ from: S + 9 * MIN, to: S + 12 * MIN, reason: 'restart' }],
};
const seg = T.segments(timeline);

function fakeVideo({ frames = true } = {}) {
    const ls = {};
    let cbs = new Map(), id = 0;
    let time = 0;
    const v = {
        // Like a browser: assigning currentTime starts a seek (seeking is true at once, then a 'seeking' event).
        get currentTime() { return time; },
        set currentTime(sec) { v.startSeek(sec); },
        seeking: false, paused: true, cancelled: 0,
        addEventListener: (t, f) => { (ls[t] = ls[t] || []).push(f); },
        removeEventListener: (t, f) => { ls[t] = (ls[t] || []).filter((x) => x !== f); },
        listeners: (t) => (ls[t] || []).length,
        fire: (t) => { for (const f of (ls[t] || []).slice()) f(); },
        startSeek(sec) { time = sec; v.seeking = true; v.fire('seeking'); },
        play(sec) { time = sec; },            // playback moving on: no seek
        endSeek() { v.seeking = false; v.fire('seeked'); },
        present(mediaTime) { const now = cbs; cbs = new Map(); for (const f of now.values()) f(0, { mediaTime }); },
        pending: () => cbs.size,
    };
    if (frames) {
        v.requestVideoFrameCallback = (f) => { id += 1; cbs.set(id, f); return id; };
        v.cancelVideoFrameCallback = (n) => { if (cbs.delete(n)) v.cancelled += 1; };
    }
    return v;
}
const sec = (at) => (at - S) / 1000;

(async () => {
    // Seeks across the fixture: 25/50/75/95 % of the span and 1 s from live, pinned the way the bar pins them.
    const span = seg.liveEdge - seg.start;
    const targets = [0.25, 0.5, 0.75, 0.95].map((f) => T.pinSeekable(seg, seg.start + f * span, 1)).concat(seg.liveEdge - 1000);
    assert.strictEqual(targets[1], S + 12 * MIN, '50 % sits in the gap: a forward seek pins to the next part');
    for (const target of targets) {
        const v = fakeVideo();
        const got = [];
        T.measureLanding(v, { target, base: S, seg, onResult: (r) => got.push(r) });
        v.startSeek(sec(target));
        v.present(sec(target) - 30);           // a frame from before the seek finished: not the landing
        assert.strictEqual(got.length, 0, 'a frame shown mid-seek is not the landing');
        v.endSeek();
        v.present(sec(target) + 0.12);         // the first frame after the seek: 120 ms late
        assert.strictEqual(got.length, 1, 'one report per seek');
        const r = got[0];
        assert.deepStrictEqual([r.status, r.how, r.errorMs, r.within, r.gap], ['ok', 'frame', 120, true, null], `landing at ${target - S}`);
        assert.strictEqual(r.landed, target + 120);
        assert.strictEqual(v.listeners('seeked'), 0, 'listeners released');
        v.present(sec(target));
        assert.strictEqual(got.length, 1, 'later frames are not reported');
    }

    // Off by seconds: the bar says one moment, the picture shows another.
    {
        const v = fakeVideo(); let r;
        T.measureLanding(v, { target: S + 5 * MIN, base: S, seg, toleranceMs: 250, onResult: (x) => { r = x; } });
        v.startSeek(300); v.endSeek(); v.present(296);
        assert.deepStrictEqual([r.status, r.errorMs, r.within], ['off', -4000, false]);
    }
    // Landed in the gap (an unmatched interval): reported as such, with the gap.
    {
        const v = fakeVideo(); let r;
        T.measureLanding(v, { target: S + 12 * MIN, base: S, seg, onResult: (x) => { r = x; } });
        v.startSeek(720); v.endSeek(); v.present(719);
        assert.strictEqual(r.status, 'gap');
        assert.strictEqual(r.gap.reason, 'restart');
    }
    // No frame callback (an older browser): currentTime at 'seeked'.
    {
        const v = fakeVideo({ frames: false }); let r;
        T.measureLanding(v, { target: S + 2 * MIN, base: S, seg, onResult: (x) => { r = x; } });
        v.startSeek(120.2); v.endSeek();
        assert.deepStrictEqual([r.status, r.how, r.errorMs], ['ok', 'seeked', 200]);
    }
    // The seek finished but no frame came (a hidden tab): the timeout reports the 'seeked' time, frame wait cancelled.
    {
        const v = fakeVideo(); let r;
        T.measureLanding(v, { target: S + 3 * MIN, base: S, seg, timeoutMs: 20, onResult: (x) => { r = x; } });
        v.startSeek(180); v.endSeek();
        await new Promise((ok) => setTimeout(ok, 40));
        assert.deepStrictEqual([r.status, r.how, r.landed], ['ok', 'seeked', S + 3 * MIN]);
        assert.strictEqual(v.pending(), 0, 'the frame wait is cancelled');
    }
    // The seek never finished: 'none', never a made-up landing.
    {
        const v = fakeVideo(); let r;
        T.measureLanding(v, { target: S + 4 * MIN, base: S, seg, timeoutMs: 20, onResult: (x) => { r = x; } });
        v.startSeek(240);
        await new Promise((ok) => setTimeout(ok, 40));
        assert.deepStrictEqual([r.status, r.landed, r.errorMs, r.how], ['none', null, null, null]);
    }
    // Cancelled (superseded): nothing is reported.
    {
        const v = fakeVideo(); let n = 0;
        const cancel = T.measureLanding(v, { target: S + MIN, base: S, seg, onResult: () => { n += 1; } });
        cancel();
        v.startSeek(60); v.endSeek(); v.present(60);
        assert.strictEqual(n, 0);
        assert.strictEqual(v.cancelled, 1);
    }
    assert.strictEqual(typeof T.measureLanding(null, { target: S }), 'function', 'no video: a no-op');

    // A frame the video was playing at the old position (2 s) while an 8 s seek is armed but not yet started is not the
    // landing: the 8.12 s frame after the seek is (the old head reported 2 s and dropped it).
    {
        const v = fakeVideo(); const got = [];
        T.measureLanding(v, { target: S + 8000, base: S, seg, onResult: (r) => got.push(r) });
        v.play(2); v.present(2);
        assert.strictEqual(got.length, 0, 'a playing frame before the seek started is ignored');
        v.startSeek(8); v.endSeek(); v.present(8.12);
        assert.deepStrictEqual(got.map((r) => [r.status, r.how, r.landed, r.errorMs]), [['ok', 'frame', S + 8120, 120]]);
    }
    // The same without frame callbacks: a 'seeked' this measurement never saw start (a stale one) is not the landing.
    {
        const v = fakeVideo({ frames: false }); const got = [];
        T.measureLanding(v, { target: S + 8000, base: S, seg, onResult: (r) => got.push(r) });
        v.play(2); v.fire('seeked');
        assert.strictEqual(got.length, 0, 'a seeked before this seek started is ignored');
        v.startSeek(8); v.endSeek();
        assert.deepStrictEqual(got.map((r) => [r.status, r.landed]), [['ok', S + 8000]]);
    }
    // A seek the host aborts with a newer one: the aborted seek's frame wait does not report the newer position early.
    {
        const v = fakeVideo(); const got = [];
        T.measureLanding(v, { target: S + 8000, base: S, seg, onResult: (r) => got.push(r) });
        v.startSeek(8); v.startSeek(9); v.present(8);
        assert.strictEqual(got.length, 0, 'still seeking');
    }
    // Geometry: an explicit empty `ranges` has nowhere watchable (every frame is in a gap); a `seg` that gives no ranges
    // at all (or none) is geometry unknown, never judged.
    {
        const empty = T.segments({ start: S, liveEdge: S + 20 * MIN, ranges: [] });
        assert.deepStrictEqual(empty.ranges, []);
        const v = fakeVideo(); let r;
        T.measureLanding(v, { target: S + 5 * MIN, base: S, seg: empty, onResult: (x) => { r = x; } });
        v.startSeek(300); v.endSeek(); v.present(300);
        assert.strictEqual(r.status, 'gap', 'explicit empty ranges are not a free pass');
        for (const unknown of [null, undefined, {}, { gaps: [] }]) {
            const w = fakeVideo(); let q;
            T.measureLanding(w, { target: S + 5 * MIN, base: S, seg: unknown, onResult: (x) => { q = x; } });
            w.startSeek(300); w.endSeek(); w.present(300);
            assert.strictEqual(q.status, 'ok', `no geometry given (${JSON.stringify(unknown)}): not judged`);
        }
    }

    // The bar: bindVideo measures only when the host asks, and a newer seek supersedes the older one.
    const { parseHTML } = require('linkedom');
    const { window } = parseHTML('<!doctype html><html><head></head><body><div id="h"></div></body></html>');
    for (const k of ['document', 'HTMLElement', 'Node']) global[k] = window[k];
    global.requestAnimationFrame = (f) => setTimeout(f, 0);
    global.cancelAnimationFrame = (n) => clearTimeout(n);
    const host = window.document.getElementById('h');
    {
        const tl = T.create(host, { mode: 'vod', timeline, position: S });
        const v = fakeVideo();
        tl.bindVideo(v, { startMs: S });
        tl.seek(S + 5 * MIN);
        assert.strictEqual(v.listeners('seeked'), 0, 'off by default: nothing is armed');
        assert.strictEqual(tl.landing(), null);
        tl.destroy();
    }
    {
        const got = [];
        const tl = T.create(host, { mode: 'vod', timeline, position: S });
        const v = fakeVideo();
        const detach = tl.bindVideo(v, { startMs: S, onLanded: (r) => got.push(r) });
        tl.seek(S + 2 * MIN);
        tl.seek(S + 6 * MIN);                  // supersedes the first before it landed
        v.endSeek(); v.present(359.9);
        assert.strictEqual(got.length, 1, 'only the newest seek reports');
        assert.deepStrictEqual([got[0].target, got[0].status, got[0].errorMs], [S + 6 * MIN, 'ok', -100]);
        assert.strictEqual(tl.landing(), got[0]);
        assert.strictEqual(host.querySelector('.ovtl').dataset.landing, 'ok', 'the bar carries the status for checks');
        tl.seek(S + 7 * MIN);
        detach();
        assert.strictEqual(v.listeners('seeked'), 0, 'detach releases a pending measurement');
        tl.destroy();
    }
    // Destroying the bar while a seek is being measured cancels the frame wait, the listeners and the timer: a frame or
    // 'seeked' that comes later reports nothing, and a seek after destroy arms nothing.
    {
        const got = [];
        const tl = T.create(host, { mode: 'vod', timeline, position: S });
        const v = fakeVideo();
        tl.bindVideo(v, { startMs: S, onLanded: (r) => got.push(r) });
        tl.seek(S + 5 * MIN);
        assert.strictEqual(v.listeners('seeked'), 1);
        assert.strictEqual(v.pending(), 1);
        const bar = host.querySelector('.ovtl');
        tl.destroy();
        assert.strictEqual(v.listeners('seeked') + v.listeners('seeking'), 0, 'destroy releases the listeners');
        assert.strictEqual(v.pending(), 0, 'and the frame wait');
        v.endSeek(); v.present(300);
        assert.deepStrictEqual(got, [], 'no late onLanded from a removed bar');
        assert.strictEqual(bar.dataset.landing, undefined);
        tl.seek(S + 6 * MIN);
        assert.strictEqual(v.listeners('seeked'), 0, 'nothing is armed after destroy');
    }
    console.log('ov-timeline-landing: ok');
    process.exit(0);
})().catch((err) => { console.error(err); process.exit(1); });
