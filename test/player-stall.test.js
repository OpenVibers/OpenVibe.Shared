'use strict';
// The player's step-over for a stalled video (4.466.0; 12-17: a recording whose first video frame lasts 8 s left Firefox
// 162 at 0:00 with 16 s buffered): where it steps to, from the buffered ranges.
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'player.js'), 'utf8');
const m = src.match(/\n {4}function stallTarget\(buffered, t, step\) \{[\s\S]*?\n {4}\}\n/);
assert.ok(m, 'player.js has stallTarget');
const stallTarget = new Function(`${m[0]}; return stallTarget;`)();
const ranges = (...r) => ({ length: r.length, start: (k) => r[k][0], end: (k) => r[k][1] });
assert.strictEqual(stallTarget(ranges([0, 16.12]), 0, 0.25), 0.25, 'steps forward inside the buffer');
assert.strictEqual(stallTarget(ranges([0, 16.12]), 0, 8), 8, 'and further on a later try');
assert.strictEqual(stallTarget(ranges([0, 1]), 0.9, 0.25), null, 'never past the end of the buffer');
assert.strictEqual(stallTarget(ranges([0.4, 10]), 0, 0.25), 0.45, 'jumps a small gap to the next range');
assert.strictEqual(stallTarget(ranges([30, 40]), 0, 0.25), null, 'a far range is the browser\'s to fetch');
assert.strictEqual(stallTarget(null, 0, 0.25), null);

// stallGuard (the dot's review of #838, 12-18): its own steps are not progress, so a video that stays frozen gets five
// steps and no more; a seek by someone else starts a fresh budget; it never steps past a #t=a,b clip's end.
const g = src.match(/\n {4}const STALL_STEPS = \[[^\]]*\];\n {4}function stallGuard\(video, now = \(\) => Date\.now\(\)\) \{[\s\S]*?\n {4}\}\n/);
assert.ok(g, 'player.js has stallGuard');
const stallGuard = new Function(`${m[0]}${g[0]}; return stallGuard;`)();
function frozenVideo(extra = {}) {
    let t = 0;
    const v = { paused: false, ended: false, seeking: false, duration: 60, currentSrc: '/v.mp4', buffered: ranges([0, 30]), seeks: [], ...extra };
    Object.defineProperty(v, 'currentTime', { get: () => t, set: (x) => { t = x; v.seeks.push(x); } });
    v.advance = (dt) => { t += dt; };
    return v;
}
let clock = 1e6;   // a real clock is never 0
const now = () => clock;
const run = (guard, v, steps, onSeek) => { for (let i = 0; i < steps; i++) { const n = v.seeks.length; guard.tick(); if (v.seeks.length > n && onSeek) onSeek(); clock += 500; } };
{
    const v = frozenVideo(); const guard = stallGuard(v, now);
    run(guard, v, 200, () => guard.seeking());   // the browser reports each of our seeks; the picture never moves
    assert.deepStrictEqual(v.seeks, [0.25, 1.25, 3.25, 7.25, 15.25], `a frozen video gets five growing steps, then none (${v.seeks})`);
}
{
    const v = frozenVideo(); const guard = stallGuard(v, now);
    run(guard, v, 200);                          // even when no 'seeking' event is seen
    assert.strictEqual(v.seeks.length, 5, `its own steps never refill the budget (${v.seeks.length} seeks)`);
}
{
    const v = frozenVideo(); const guard = stallGuard(v, now);
    run(guard, v, 200, () => guard.seeking());
    guard.seeking();                             // a person drags the bar: a fresh budget
    run(guard, v, 20, () => guard.seeking());
    assert.ok(v.seeks.length > 5 && v.seeks[5] === 15.5, `a seek by someone else starts a fresh budget, small step first (${v.seeks})`);
}
{
    const v = frozenVideo({ currentSrc: '/v.mp4#t=0,3' }); const guard = stallGuard(v, now);
    run(guard, v, 200, () => guard.seeking());
    assert.ok(v.seeks.length && v.seeks.every((x) => x < 3), `never past the clip's end (${v.seeks})`);
}
{
    const v = frozenVideo(); const guard = stallGuard(v, now);
    run(guard, v, 7, () => guard.seeking());    // one step to 0.25
    assert.deepStrictEqual(v.seeks, [0.25]);
    for (let i = 0; i < 6; i++) { v.advance(0.5); guard.tick(); clock += 500; }   // then it really plays on past the step
    run(guard, v, 7, () => guard.seeking());
    assert.ok(v.seeks[1] === 3.5, `the next stall's first step is the small one again (${v.seeks})`);
}
{
    const v = frozenVideo({ src: '/v.mp4' }); const guard = stallGuard(v, now);
    const onSeek = () => guard.seeking();
    run(guard, v, 200, onSeek);
    const first = [0.25, 1.25, 3.25, 7.25, 15.25];
    assert.deepStrictEqual(v.seeks, first, 'first source exhausts its recovery budget');
    v.paused = true;
    guard.reset();
    run(guard, v, 5, onSeek);
    v.paused = false;
    run(guard, v, 200, onSeek);
    assert.deepStrictEqual(v.seeks, first, 'pause and resume do not refill the same-source budget');
    v.currentSrc = ''; // currentSrc can be briefly absent when the same URL is reloaded
    guard.reset();
    v.currentSrc = '/v.mp4';
    run(guard, v, 200, onSeek);
    assert.deepStrictEqual(v.seeks, first, 'an empty currentSrc and same-URL reload do not refill the budget');
    // A new source may already be known at 'emptied', or not until playback restarts.
    guard.reset();
    v.advance(-v.currentTime);
    v.currentSrc = v.src = '/next.mp4';
    run(guard, v, 200, onSeek);
    assert.deepStrictEqual(v.seeks, first.concat(first), 'a new frozen media URL on the same video gets all five steps');
}
{
    const v = frozenVideo({ currentSrc: '/v.mp4#xywh=pixel:0,0,320,180&t=0,3' });
    const guard = stallGuard(v, now);
    run(guard, v, 200, () => guard.seeking());
    assert.deepStrictEqual(v.seeks, [0.25, 1.25], 'a temporal fragment after another dimension still caps steps');
}
console.log('player-stall: finite growing steps, same-source budget preserved, new source recovers, external seeks reset and clips stay bounded');
