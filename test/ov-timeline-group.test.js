'use strict';
const assert = require('assert');
const { syncGroup } = require('../ov-timeline');

function controller(start = 0) {
    let pos = start;
    const subs = [];
    return {
        position: () => pos,
        seek(ms, how = 'api') { pos = ms; for (const f of [...subs]) f(pos, how); return pos; },
        onSeek(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
    };
}
function video() {
    const listeners = new Map();
    return {
        paused: true, plays: 0, pauses: 0,
        addEventListener(type, fn) { const list = listeners.get(type) || []; list.push(fn); listeners.set(type, list); },
        removeEventListener(type, fn) { const list = listeners.get(type) || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); },
        play() { this.plays += 1; this.paused = false; for (const fn of listeners.get('play') || []) fn(); return Promise.resolve(); },
        pause() { this.pauses += 1; this.paused = true; for (const fn of listeners.get('pause') || []) fn(); },
    };
}

(async () => {
    const a = controller(1000), b = controller(1000), c = controller(1000);
    const reports = [];
    const va = video(), vb = video(), vc = video();
    const group = syncGroup([a, b, c], { videos: [va, vb, vc], onSync: (at, how) => reports.push({ at, how }) });

    a.seek(5100, 'scrub');
    assert.strictEqual(b.position(), 5100);
    assert.strictEqual(c.position(), 5100);
    assert.deepStrictEqual(reports, [{ at: 5100, how: 'scrub' }]);

    group.seek(7200);
    assert.strictEqual(a.position(), 7200);
    assert.strictEqual(b.position(), 7200);
    assert.strictEqual(c.position(), 7200);
    assert.strictEqual(reports.length, 2);

    va.play();
    assert.strictEqual(va.paused, false);
    assert.strictEqual(vb.paused, false, 'all videos play together');
    assert.strictEqual(vc.paused, false);
    assert.ok(vb.plays >= 1 && vc.plays >= 1);
    vb.pause();
    assert.strictEqual(va.paused, true, 'one pause pauses the group');
    assert.strictEqual(vc.paused, true);

    // A drift outside the tolerance snaps the follower back to the leader's wall clock; inside is left alone.
    b.seek(12000, 'raw');
    b.seek(7200, 'raw');
    // Use direct positioning without notification to simulate playback drift:
    const d1 = controller(5000), d2 = controller(5300);
    const drift = syncGroup([d1, d2], { toleranceMs: 250 });
    assert.strictEqual(drift.align(), 5000);
    assert.strictEqual(d2.position(), 5000);
    const e1 = controller(5000), e2 = controller(5100);
    const noDrift = syncGroup([e1, e2], { toleranceMs: 250 });
    assert.strictEqual(noDrift.align(), 5000);
    assert.strictEqual(e2.position(), 5100);

    group.destroy();
    a.seek(9000, 'after-destroy');
    assert.strictEqual(b.position(), 7200, 'destroy unsubscribes every controller');
    assert.strictEqual(c.position(), 7200);
    va.play();
    assert.strictEqual(vb.plays >= 1, true);
    const before = vb.plays;
    va.pause(); va.play();
    assert.strictEqual(vb.plays, before, 'destroy removes video listeners');

    console.log('ov-timeline group: OK');
})().catch((err) => { console.error(err); process.exit(1); });
