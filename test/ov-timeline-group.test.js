'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { syncGroup } = require('../ov-timeline');

function controller(start = 0, { max = Infinity } = {}) {
    let pos = start;
    let seeks = 0;
    let ranges = ['none'];
    const subs = [];
    return {
        position: () => pos,
        seek(ms, how = 'api') { seeks += 1; const cap = typeof max === 'function' ? max() : max; pos = Math.max(0, Math.min(Number(ms), cap)); for (const f of [...subs]) f(pos, how); return pos; },
        raw(ms) { pos = ms; },
        segments: () => ({ ranges }),
        setRanges(next) { ranges = next; },
        seeks: () => seeks,
        onSeek(fn) { subs.push(fn); return () => { const i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; },
    };
}
function video({ queued = false } = {}) {
    const listeners = new Map();
    const queue = [];
    const emit = (type) => { for (const fn of [...(listeners.get(type) || [])]) fn(); };
    return {
        paused: true, plays: 0, pauses: 0,
        addEventListener(type, fn) { const list = listeners.get(type) || []; list.push(fn); listeners.set(type, list); },
        removeEventListener(type, fn) { const list = listeners.get(type) || []; const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); },
        play() {
            if (!this.paused) return Promise.resolve();
            this.plays += 1; this.paused = false;
            if (queued) queue.push(() => emit('play')); else emit('play');
            return Promise.resolve();
        },
        pause() {
            if (this.paused) return;
            this.pauses += 1; this.paused = true;
            if (queued) queue.push(() => emit('pause')); else emit('pause');
        },
        flush() { while (queue.length) queue.shift()(); },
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

    // A drift outside tolerance snaps the follower to the leader's wall clock, without moving the leader.
    const d1 = controller(5000), d2 = controller(5300);
    const drift = syncGroup([d1, d2], { toleranceMs: 250 });
    assert.strictEqual(drift.align(), true);
    assert.strictEqual(d2.position(), 5000);
    assert.strictEqual(d1.seeks(), 0, 'leader is not moved');
    const e1 = controller(5000), e2 = controller(5100);
    const noDrift = syncGroup([e1, e2], { toleranceMs: 250 });
    assert.strictEqual(noDrift.align(), true);
    assert.strictEqual(e2.position(), 5100);

    // A clamped/unavailable follower reports false and is not re-seeked for the same target; a new target retries.
    const f1 = controller(6000), f2 = controller(0, { max: 5000 });
    const clamped = syncGroup([f1, f2], { toleranceMs: 100 });
    assert.strictEqual(clamped.align(), false);
    assert.strictEqual(f2.position(), 5000);
    assert.strictEqual(f2.seeks(), 1);
    assert.strictEqual(clamped.align(), false);
    assert.strictEqual(f2.seeks(), 1, 'same clamped target is not re-seeked');
    assert.strictEqual(f1.seeks(), 0, 'leader never moves');
    f1.raw(4000);
    assert.strictEqual(clamped.align(), true);
    assert.strictEqual(f2.position(), 4000);
    assert.strictEqual(f2.seeks(), 2);

    // A failed follower retries at the same target after its seekable ranges gain coverage.
    let cap = 5000;
    const h1 = controller(6000), h2 = controller(0, { max: () => cap });
    const retry = syncGroup([h1, h2], { toleranceMs: 100 });
    assert.strictEqual(retry.align(), false);
    assert.strictEqual(h2.seeks(), 1);
    cap = 7000; h2.setRanges(['live']);
    assert.strictEqual(retry.align(), true, 'coverage change retries the same target');
    assert.strictEqual(h2.position(), 6000);
    assert.strictEqual(h2.seeks(), 2);

    // When pane 2 leads, align keeps the leader's position instead of pulling it to pane 1's clamped time.
    const l1 = controller(1000, { max: 1000 }), l2 = controller(5000);
    const lv1 = video({ queued: true }), lv2 = video({ queued: true });
    const leaderGroup = syncGroup([l1, l2], { videos: [lv1, lv2], toleranceMs: 100 });
    lv2.play(); lv2.flush();
    assert.strictEqual(l2.position(), 5000, 'pane 2 leads at its position');
    assert.strictEqual(leaderGroup.align(), false);
    assert.strictEqual(l2.position(), 5000, 'alignment never pulls the leader back to clamped pane 1');
    assert.strictEqual(l2.seeks(), 0);
    lv2.pause(); lv2.flush();
    l1.raw(1000); l2.raw(5000);
    assert.strictEqual(leaderGroup.align(), false);
    assert.strictEqual(l2.position(), 5000, 'a paused leader stays authoritative instead of rewinding to pane 1');
    assert.strictEqual(l2.seeks(), 0);
    // A paused explicit seek makes the scrubbed pane authoritative even when pane 1 is clamped.
    const ps1 = controller(1000, { max: 1000 }), ps2 = controller(5000);
    const scrubbed = syncGroup([ps1, ps2], { toleranceMs: 100 });
    ps2.seek(5000, 'scrub');
    assert.strictEqual(scrubbed.align(), false);
    assert.strictEqual(ps2.position(), 5000);
    assert.strictEqual(ps2.seeks(), 1, 'explicit scrub target is not rewound by alignment');

    // A rejected follower play() clears its pending token so the next real Play starts the group.
    let rejectPlay = true;
    const rvLead = video({ queued: true });
    const rvFollow = video({ queued: true });
    const realFollowPlay = rvFollow.play.bind(rvFollow);
    rvFollow.play = function () { if (rejectPlay) { rejectPlay = false; return Promise.reject(new Error('NotAllowedError')); } return realFollowPlay(); };
    const rc1 = controller(1000), rc2 = controller(5000);
    syncGroup([rc1, rc2], { videos: [rvLead, rvFollow] });
    rvLead.play(); rvLead.flush();
    assert.strictEqual(rc2.position(), 1000);
    await Promise.resolve(); await Promise.resolve();
    rvLead.pause(); rvLead.flush();
    rc1.raw(1000); rc2.raw(5000);
    rvFollow.play(); rvFollow.flush();
    assert.strictEqual(rc1.position(), 5000, 'real play after rejected request leads the group');

    // Filtering invalid controllers must keep each remaining controller paired with its own video.
    const g1 = controller(1000), g2 = controller(1000);
    const v0 = video(), v1 = video(), v2 = video(), v3 = video();
    const paired = syncGroup([null, g1, { position: () => 0 }, g2], { videos: [v0, v1, v2, v3] });
    v1.play();
    assert.strictEqual(v0.plays, 0, 'removed entry video is untouched');
    assert.strictEqual(v2.plays, 0, 'removed entry video is untouched');
    assert.strictEqual(v3.plays, 1, 'second surviving controller keeps its own video');
    assert.strictEqual(g2.position(), 1000);
    paired.destroy();

    // Real queued media events: a follower's late play event never takes over as leader.
    const q1 = controller(1000), q2 = controller(5000);
    const w1 = video({ queued: true }), w2 = video({ queued: true });
    const queued = syncGroup([q1, q2], { videos: [w1, w2] });
    w1.play();
    w1.flush();
    assert.strictEqual(q2.position(), 1000, 'follower was aligned to the initiator');
    assert.strictEqual(w2.paused, false);
    w2.flush();
    assert.strictEqual(q1.position(), 1000, 'follower play event did not jump the leader');
    assert.strictEqual(q2.position(), 1000);

    // Stale queued events cannot restart a paused group.
    const s1 = controller(2000), s2 = controller(5000);
    const z1 = video({ queued: true }), z2 = video({ queued: true });
    syncGroup([s1, s2], { videos: [z1, z2] });
    z1.play();
    z1.flush();
    assert.strictEqual(z2.paused, false);
    z1.pause();
    z1.flush();
    assert.strictEqual(z1.paused, true);
    assert.strictEqual(z2.paused, true);
    z2.flush();
    assert.strictEqual(z1.paused, true, 'late follower play event did not restart the paused leader');
    assert.strictEqual(z2.paused, true, 'late follower play event did not restart the paused follower');

    group.destroy();
    a.seek(9000, 'after-destroy');
    assert.strictEqual(b.position(), 7200, 'destroy unsubscribes every controller');
    assert.strictEqual(c.position(), 7200);
    const before = vb.plays;
    va.pause(); va.play();
    assert.strictEqual(vb.plays, before, 'destroy removes video listeners');

    // emitSeek dispatches from a snapshot so a self-removing listener cannot skip the next one.
    const source = fs.readFileSync(path.join(__dirname, '..', 'ov-timeline.js'), 'utf8');
    assert.ok(source.includes('for (const h of seekHooks.slice())'), 'seek listener dispatch uses a snapshot');

    console.log('ov-timeline group: OK');
})().catch((err) => { console.error(err); process.exit(1); });
