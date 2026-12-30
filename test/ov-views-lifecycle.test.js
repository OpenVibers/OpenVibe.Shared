'use strict';
// Exercise actual public calls with a deterministic browser clock and no network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../ov-views.js'), 'utf8');
const ref = { service: 'media', kind: 'vod', id: '1' };

function fixture(hidden = false) {
    const document = Object.assign(new EventTarget(), { hidden });
    const requests = [];
    const timers = new Map();
    let now = 10000;
    let serial = 0;
    let notify;
    let observations = 0;
    const window = Object.assign(new EventTarget(), {
        document,
        IntersectionObserver: class {
            constructor(cb) { notify = cb; }
            observe() { observations++; }
            disconnect() {}
            takeRecords() { return []; }
        },
        fetch(url, opts) {
            assert.equal(opts.keepalive, true);
            requests.push(JSON.parse(opts.body).events);
            return new Promise(() => {}); // previous request never resolves before unload
        },
    });
    vm.runInNewContext(source, {
        window, Date: { now: () => now },
        setTimeout(fn, ms) { timers.set(++serial, { fn, at: now + ms }); return serial; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(fn, ms) { timers.set(++serial, { fn, at: now + ms, interval: ms }); return serial; },
        clearInterval(id) { timers.delete(id); },
    });
    return {
        api: window.OpenVibeViews, requests,
        intersect() { notify([{ isIntersecting: true, intersectionRatio: 0.9 }]); },
        observations() { return observations; },
        hide(value) { document.hidden = value; document.dispatchEvent(new Event('visibilitychange')); },
        page(type, persisted = false) { window.dispatchEvent(Object.assign(new Event(type), { persisted })); },
        tick(ms) {
            const until = now + ms;
            for (;;) {
                const next = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
                if (!next) break;
                now = next[1].at;
                if (next[1].interval) next[1].at += next[1].interval;
                else timers.delete(next[0]);
                next[1].fn();
            }
            now = until;
        },
    };
}

for (const hidden of [false, true]) {
    const f = fixture(hidden);
    f.api.track({ nodeType: 1 }, ref);
    f.intersect();
    f.tick(700);
    if (!hidden) f.hide(true);
    f.tick(4000);
    assert.deepEqual(f.requests, []);
    f.hide(false);
    assert.equal(f.observations(), 2);
    f.tick(4000);
    assert.deepEqual(f.requests, [], 'wait for fresh intersection');
    f.intersect();
    f.tick(999);
    f.page('pagehide', true);
    assert.deepEqual(f.requests, [], 'not a full second');
    f.page('pageshow', true);
    f.intersect();
    f.tick(3000);
    f.page('pagehide');
    assert.deepEqual(f.requests.flat().map(e => e.how), ['impression']);
}

{
    const f = fixture();
    f.api.open(ref);
    const video = Object.assign(new EventTarget(), { paused: false, readyState: 4, duration: 120 });
    f.api.player(video, ref);
    f.tick(4000);
    f.page('pagehide', true);
    assert.deepEqual(f.requests.map(batch => batch.map(e => [e.how, e.seconds])),
        [[['open', 0], ['watch', 0]], [['open', 4], ['watch', 4]]]);
    f.tick(9000);
    f.page('pageshow', true);
    f.tick(1000);
    f.page('pagehide');
    assert.equal(f.requests.flat().filter(e => e.how === 'open').at(-1).seconds, 5, 'BFCache time excluded');
}

// Closing just before a qualification boundary must not turn a fractional
// second into an earned second. Check both qualified-open thresholds.
for (const ms of [4999, 5000, 59999, 60000]) {
    const f = fixture();
    f.api.open(ref);
    f.tick(ms);
    f.page('pagehide');
    assert.equal(f.requests.flat().at(-1).seconds, Math.floor(ms / 1000));
}

// The browser need not fire a second play event after a BFCache restore.
// Check the restored heartbeat (not just a final sample), duplicate starts,
// and paused/ended/buffering media on return. Frozen time never accrues.
for (const state of ['playing', 'paused', 'ended', 'buffering', 'seeking']) {
    const f = fixture();
    const video = Object.assign(new EventTarget(), { paused: false, ended: false, seeking: false, readyState: 4, currentTime: 0, duration: 120 });
    f.api.player(video, ref);
    f.tick(4000);
    f.page('pagehide', true);
    f.tick(9000);
    if (state === 'paused') video.paused = true;
    if (state === 'ended') video.ended = true;
    if (state === 'buffering') video.readyState = 2;
    if (state === 'seeking') video.seeking = true;
    f.page('pageshow', true);
    f.tick(15000);
    if (state === 'buffering' || state === 'seeking') {
        video.readyState = 4;
        video.seeking = false;
        video.dispatchEvent(new Event(state === 'buffering' ? 'playing' : 'seeked'));
        f.tick(2000);
    }
    f.page('pagehide');
    const events = f.requests.flat().filter(e => e.how === 'watch');
    assert.equal(events.filter(e => e.start).length, 1, state + ' restore cannot introduce a replay');
    assert.equal(events.at(-1).seconds, state === 'playing' ? 19 : state === 'paused' || state === 'ended' ? 4 : 6, state);
    if (state === 'playing') assert.ok(events.slice(0, -1).some(e => e.seconds === 19), 'heartbeat rearmed on restore');
}

// A stopped clock (waiting/stalled/seeking) sends no heartbeat even while armed; terminal and hiding samples do.
{
    const f = fixture();
    const video = Object.assign(new EventTarget(), { paused: false, ended: false, seeking: false, readyState: 4, currentTime: 0, duration: 120 });
    f.api.player(video, ref);
    f.tick(4000);
    video.dispatchEvent(new Event('waiting'));
    const before = f.requests.flat().length;
    f.tick(30000);
    assert.strictEqual(f.requests.flat().length, before, 'no heartbeat while the clock is stopped');
    f.page('pagehide');
    assert.strictEqual(f.requests.flat().at(-1).seconds, 4, 'terminal sample counts without renewing');
}

{
    const f = fixture();
    for (let i = 0; i < 44; i++) f.api.preview({ ...ref, id: String(i) }).stop();
    f.page('pagehide');
    assert.deepEqual(f.requests.map(batch => batch.length), [20, 20, 4]);
}
