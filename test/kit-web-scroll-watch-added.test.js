'use strict';
// kit-web.js watches for a page's first scroller (review #918 r3) by reading only what each batch of changes added,
// not the whole page every time (OpenVibe.Live's home, 12-30: 363 ms of a 4x slower phone's first 8 s went on
// reading the page whole on each batch while its parts filled in, before its first rail was drawn).
// - 60 batches of plain markup: the page is not read whole on any of them, at most once later (a timer);
// - a scroller made by a class on a node already there is found by that one later read;
// - an added scroller, also deep inside what was added, loads ov-scroll.js at once, and the watch stops;
// - a clock set back while the watch waits (NTP, a person) never makes the later read wait longer than 2 s.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'kit-web.js'), 'utf8');
const WANTED = /\[data-ov-scroll\]/;

function setup(clock) {
    const { window, document } = parseHTML('<!doctype html><html><head></head><body><main id="m"><p>plain</p></main></body></html>');
    // linkedom's windows share one global: each case starts without the last case's copy.
    delete window.OpenVibeKitWeb;
    const observers = [];
    class FakeObserver {
        constructor(fn) { this.fn = fn; this.on = false; observers.push(this); }
        observe() { this.on = true; }
        disconnect() { this.on = false; }
    }
    const timers = [];
    const fakeTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    let wholeReads = 0;
    const qs = document.querySelector.bind(document);
    document.querySelector = (sel) => { if (WANTED.test(sel)) wholeReads++; return qs(sel); };
    window.requestAnimationFrame = (fn) => setTimeout(fn, 0);
    const ClockDate = clock ? class extends Date { static now() { return clock.now; } } : Date;
    new Function('window', 'document', 'globalThis', 'requestAnimationFrame', 'MutationObserver', 'setTimeout', 'clearTimeout', 'Date', SRC)(
        window, document, window, window.requestAnimationFrame, FakeObserver, fakeTimeout, () => {}, ClockDate);
    const watch = observers.find((o) => o.on);
    assert.ok(watch, 'no scroller at load: the watch is armed');
    const add = (html) => {
        const box = document.createElement('div');
        box.innerHTML = html;
        document.getElementById('m').appendChild(box);
        if (watch.on) watch.fn([{ type: 'childList', addedNodes: [box], removedNodes: [] }]);
        return box;
    };
    // The watch's one later read (sidebarLead's retries wait 125 ms; the read waits for the rest of 2 s).
    const runLaterRead = () => { const t = timers.filter((x) => x.ms > 1000); t.forEach((x) => { timers.splice(timers.indexOf(x), 1); x.fn(); }); return t.length; };
    const loader = () => document.getElementById('ov-scroll-loader');
    const laterWaits = () => timers.filter((x) => x.ms > 1000).map((x) => x.ms);
    return { document, watch, add, runLaterRead, laterWaits, loader, reads: () => wholeReads, resetReads: () => { wholeReads = 0; } };
}

{
    const t = setup();
    t.resetReads();
    for (let i = 0; i < 60; i++) t.add(`<section><h2>Part ${i}</h2><ul><li>a</li><li>b</li></ul></section>`);
    assert.strictEqual(t.reads(), 0, `60 batches of plain markup read the page whole ${t.reads()} times, not 0`);
    assert.strictEqual(t.runLaterRead(), 1, 'one later read is waiting, not one per batch');
    assert.strictEqual(t.reads(), 1, 'the later read reads the page once');
    assert.strictEqual(t.loader(), null, 'no scroller: ov-scroll.js is not loaded');
    assert.ok(t.watch.on, 'the watch goes on');

    // A plain node made a scroller by a class: found by the next later read.
    const strip = t.add('<div class="row">x</div>').firstChild;
    strip.className = 'ov-rail';
    t.add('<p>more</p>');
    assert.strictEqual(t.loader(), null, 'not yet: the class change was not an added node');
    assert.strictEqual(t.runLaterRead(), 1, 'a later read is waiting');
    assert.ok(t.loader(), 'the later read found the classed scroller and loaded ov-scroll.js');
    assert.strictEqual(t.watch.on, false, 'the watch stops');
}

{
    const t = setup();
    t.add('<p>one</p>');
    t.add('<section><div><ul data-ov-scroll="overlay"><li>row</li></ul></div></section>');
    assert.ok(t.loader(), 'a scroller deep inside the added markup loads ov-scroll.js at once');
    assert.strictEqual(t.watch.on, false, 'the watch stops');
}

{
    const t = setup();
    t.add('<div data-ov-scroll="off"><span>x</span></div>');
    assert.strictEqual(t.loader(), null, 'data-ov-scroll="off" is not a scroller');
    assert.ok(t.watch.on, 'the watch goes on');
}

{
    // The clock goes back an hour after the watch began: the later read still waits at most 2 s, not an hour (while it
    // waits no other read is planned, so a classed scroller would stay unfound that long).
    const clock = { now: 1798700000000 };
    const t = setup(clock);
    clock.now -= 3600 * 1000;
    const strip = t.add('<div class="row">x</div>').firstChild;
    strip.className = 'ov-scroll-x';
    t.add('<p>more</p>');
    const waits = t.laterWaits();
    assert.strictEqual(waits.length, 1, `one later read is waiting, got ${JSON.stringify(waits)}`);
    assert.ok(waits[0] <= 2000, `a clock set back an hour made the later read wait ${waits[0]} ms, not at most 2000`);
    assert.strictEqual(t.runLaterRead(), 1, 'the later read runs');
    assert.ok(t.loader(), 'the later read found the classed scroller and loaded ov-scroll.js');
}

console.log('kit-web scroll watch: reads what each batch added, the whole page at most once per 2 s');
process.exit(0);
