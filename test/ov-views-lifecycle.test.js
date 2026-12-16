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
        setInterval() { return 1; }, clearInterval() {},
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
                timers.delete(next[0]);
                now = next[1].at;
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

{
    const f = fixture();
    for (let i = 0; i < 44; i++) f.api.preview({ ...ref, id: String(i) }).stop();
    f.page('pagehide');
    assert.deepEqual(f.requests.map(batch => batch.length), [20, 20, 4]);
}
