'use strict';
// New Year (12-30): on 12-31 and 01-01 the mark wears a sparkler instead of snow, and when the visitor's clock passes
// midnight into 01-01 with a page of ours open and visible the bar's mark sets off one firework (four bursts in the bar,
// one clock, transform and opacity only) with "Happy New Year 2027" where the site's name is, said once. Once per
// site on a device (localStorage is per origin); a later visit, or a device that slept over midnight, gets three small
// bursts and the words for screen readers only; Calm: no bursts, the day's three slow sparks and the words; motion off:
// the words; seasonal themes off: nothing; never in an embed. linkedom, a set clock, a phone (390) and a desktop (1280)
// bar.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-mark.js'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'ov-mark.css'), 'utf8');

const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const at = (y, mo, d, h = 12, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();

function page({ start, width = 390, season = 'new-year', motion = '', local = store(), path: where = '/', framed = false, reduce = false, hidden: startHidden = false }) {
    const attrs = `${season ? ` data-ov-season-mark="${season}"` : ''}${motion ? ` data-ov-motion="${motion}"` : ''}`;
    const { window, document, MutationObserver } = parseHTML(`<!doctype html><html${attrs}><head></head><body><div class="openvibe-navbar"><div class="openvibe-navbar-brand"><a href="/"><span class="ov-mark" data-size="42" data-wide></span></a></div></div><main><p>Something to read</p></main></body></html>`);
    let now = start, timers = [];
    const clock = {
        set(t) { now = t; },
        advance(ms) {
            const end = now + ms;
            for (;;) {
                const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
                if (!due) break;
                now = Math.max(now, due.at); timers = timers.filter((t) => t !== due); due.fn();
            }
            now = end;
        },
    };
    const FakeDate = class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
    const setT = (fn, ms) => { const t = { fn, at: now + Math.max(0, ms || 0) }; timers.push(t); return t; };
    const clearT = (t) => { timers = timers.filter((x) => x !== t); };
    class IO { constructor(cb) { this.cb = cb; IO.last = this; } observe() {} unobserve() {} }
    window.matchMedia = () => ({ matches: reduce, addEventListener() {} });
    window.__ovMark = false;
    window.self = window; window.top = framed ? {} : window;
    window.location = { host: 'openvibe.live', href: `https://openvibe.live${where}`, origin: 'https://openvibe.live', pathname: where, search: '' };
    window.innerWidth = width;
    window.localStorage = local;
    let hidden = startHidden;
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    const probe = document.createElement('div'); probe.innerHTML = '<svg></svg>';
    Object.assign(Object.getPrototypeOf(probe.firstChild), { pauseAnimations() {}, unpauseAnimations() {} });
    const rect = (r) => () => ({ left: r[0], top: r[1], width: r[2], height: r[3], right: r[0] + r[2], bottom: r[1] + r[3] });
    const mark = document.querySelector('.ov-mark');
    mark.getBoundingClientRect = rect([12, 6, 42, 42]);
    document.querySelector('.openvibe-navbar').getBoundingClientRect = rect([0, 0, width, 54]);
    window.getComputedStyle = () => ({ getPropertyValue: (n) => (n === '--ovm-styles-ready' ? '1' : '') });
    // Element.animate: each spark's one animation, kept to check the clock and what it moves.
    const anims = [];
    Object.getPrototypeOf(Object.getPrototypeOf(document.createElement('i'))).animate = function (frames, opts) { anims.push({ el: this, frames, opts }); return {}; };
    const run = new Function('window', 'document', 'IntersectionObserver', 'MutationObserver', 'setTimeout', 'clearTimeout', 'Date', 'sessionStorage', SRC);
    run(window, document, IO, MutationObserver, setT, clearT, FakeDate, store());
    const visible = (on) => { hidden = !on; document.dispatchEvent(new window.Event('visibilitychange')); };
    IO.last.cb([{ target: mark, isIntersecting: true }]);
    return {
        window, document, clock, mark, anims, local, visible,
        sparks: () => [...document.querySelectorAll('.ovm-fw i')],
        words: () => document.querySelector('.ovm-ny'),
        said: () => [...document.querySelectorAll('[role=status]')].map((n) => n.textContent),
        fall: () => [...document.querySelectorAll('.ovm-fall i')],
    };
}

// The sparkler stands where the snow was: drawn in the mark, shown only in the New Year season, twinkling only with the
// intro and the flourish (paused with the rest otherwise), still under Calm; the flakes are slow sparks.
{
    const p = page({ start: at(2026, 12, 30) });
    assert.ok(p.mark.querySelector('.sny .sk') && p.mark.querySelector('.sny .sks'), 'the mark carries a sparkler');
    assert.match(CSS, /html\[data-ov-season-mark=new-year\] \.ov-mark \.sny\{display:inline\}/);
    assert.match(CSS, /\.ov-mark \.sh,\.ov-mark \.sw2,\.ov-mark \.sny\{display:none\}/);
    assert.doesNotMatch(CSS, /data-ov-season-mark=new-year\][^{]*\.sw2/, 'no snow cap at New Year');
    assert.match(CSS, /html\[data-ov-motion=reduced\] \.ov-mark \.sny \*\{animation-duration:9s!important\}/, 'Calm: the sparkler glimmers slowly (only Off stops motion: test/motion-setting.test.js)');
    for (const k of ['ovmSpark', 'ovmNy']) {
        const body = new RegExp(`@keyframes ${k}\\{(.*?)\\}\\}`).exec(CSS)[1];
        assert.doesNotMatch(body.replace(/transform|opacity/g, ''), /[a-z-]+:/, `${k} moves only transform and opacity`);
    }
}
{
    const p = page({ start: at(2026, 12, 31, 18) });
    p.clock.advance(1000);
    const fall = p.fall();
    assert.strictEqual(fall.length, 7, '12-31: the first visit of the day gets the drift');
    assert.ok(fall.every((s) => /#ffd76a|#fff3c4|#ffb347/.test(s.style.cssText)), 'as gold sparks');
    assert.ok(p.anims.every((a) => a.opts.duration >= 3360), `slow sparks (${Math.min(...p.anims.map((a) => a.opts.duration))} ms)`);
    assert.strictEqual(p.sparks().length, 0, 'no firework before midnight');
}

// Midnight, at 390 and at 1280, in full motion: four bursts inside the bar's band, one clock, the words in the name's place.
for (const width of [390, 1280]) {
    const p = page({ start: at(2026, 12, 31, 23, 59, 50), width });
    p.clock.advance(5000);
    assert.strictEqual(p.sparks().length, 0, `${width}: 23:59:55, nothing yet`);
    p.anims.length = 0;
    p.clock.advance(5100);
    const sparks = p.sparks();
    assert.strictEqual(sparks.length, 40, `${width}: four bursts at midnight`);
    assert.strictEqual(new Set(p.anims.map((a) => a.opts.duration)).size, 1, 'one clock: every spark the same length');
    assert.strictEqual(p.anims[0].opts.duration, 4000, 'about four seconds');
    for (const a of p.anims) {
        assert.ok(a.frames.every((f) => Object.keys(f).every((k) => ['offset', 'opacity', 'transform', 'easing'].includes(k))), 'transform and opacity only');
        const left = parseFloat(a.el.style.left), top = parseFloat(a.el.style.top);
        const [dx, dy] = (/translate\((-?\d+)px,(-?\d+)px\)/.exec(a.frames[4].transform) || []).slice(1).map(Number);
        assert.ok(top + dy >= 0 && top + dy <= 54, `${width}: a spark stays in the bar (${top + dy})`);
        assert.ok(left + dx >= 0 && left + dx <= width, `${width}: and on the screen`);
    }
    const w = p.words();
    assert.ok(w, `${width}: the words show`);
    assert.strictEqual(w.style.left, '60px', 'beside the mark, where the name is');
    assert.match(w.style.maxWidth, /calc\(100vw - 68px\)/, 'never wider than the screen');
    p.clock.advance(150);
    assert.deepStrictEqual(p.said(), ['Happy New Year 2027'], 'said once');
    p.clock.advance(6500);
    assert.strictEqual(p.document.querySelectorAll('.ovm-fw,.ovm-ny').length, 0, 'gone by themselves');
    assert.strictEqual(p.local.getItem('ov-new-year'), '2027');
    p.visible(false); p.visible(true); p.clock.advance(200);
    assert.strictEqual(p.sparks().length + p.said().length, 0, 'once: not again when the tab comes back');
}

// Once per site on a device, over all its tabs (localStorage): a second page on 01-01 gets nothing (and the day's drift
// instead).
{
    const local = store();
    const a = page({ start: at(2026, 12, 31, 23, 59, 58), local });
    a.clock.advance(3000);
    assert.strictEqual(a.sparks().length, 40);
    const b = page({ start: at(2027, 1, 1, 0, 5), local });
    b.clock.advance(1200);
    assert.strictEqual(b.sparks().length + b.said().length, 0, 'another tab: not again');
    assert.strictEqual(b.fall().length, 7, 'the day\'s sparks still drift');
}

// Coming on 01-01 for the first time: three small bursts, the words for screen readers only.
for (const width of [390, 1280]) {
    const p = page({ start: at(2027, 1, 1, 10), width });
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length, 30, `${width}: three small bursts`);
    assert.strictEqual(p.anims[0].opts.duration, 3000);
    assert.ok(p.anims.every((a) => Math.abs(Number(/translate\((-?\d+)px/.exec(a.frames[3].transform)[1])) <= 13), 'small');
    assert.strictEqual(p.words(), null, 'no words over the page');
    assert.deepStrictEqual(p.said(), ['Happy New Year 2027'], 'but said to screen readers');
    assert.ok(p.document.querySelector('.ovm-sr'));
    assert.strictEqual(p.fall().length, 0, 'the bursts instead of the drift');
}

// A device asleep over midnight (the timer wakes 40 minutes late): the small moment, not the midnight one.
{
    const p = page({ start: at(2026, 12, 31, 23, 50) });
    p.clock.set(at(2027, 1, 1, 0, 30));
    p.clock.advance(0);
    assert.strictEqual(p.sparks().length, 30, 'small bursts after the leap');
    assert.strictEqual(p.words(), null);
}
// Hidden at midnight: nothing then; the small moment when the page is looked at again on 01-01.
{
    const p = page({ start: at(2026, 12, 31, 23, 59, 50) });
    p.visible(false);
    p.clock.advance(20000);
    assert.strictEqual(p.sparks().length, 0, 'a hidden page shows nothing');
    p.visible(true);
    assert.strictEqual(p.sparks().length, 30, 'its next look: the small moment');
}

// Calm and motion off: no bursts, the words; Calm by the device's own setting too. Calm reduces, only Off removes: Calm
// keeps the day's three slow sparks at midnight (the 12-31 drift is gone by then), motion off has none.
for (const [motion, reduce] of [['reduced', false], ['', true], ['off', false]]) {
    const p = page({ start: at(2026, 12, 31, 23, 59, 50), motion, reduce });
    const who = motion || 'device reduce';
    p.clock.advance(10300);
    assert.strictEqual(p.sparks().length, 0, `${who}: no bursts`);
    assert.ok(p.words(), `${who}: the words show`);
    assert.deepStrictEqual(p.said(), ['Happy New Year 2027']);
    const fall = p.fall();
    assert.strictEqual(fall.length, motion === 'off' ? 0 : 3, `${who}: ${motion === 'off' ? 'no drift' : 'the day\'s three sparks'} at midnight`);
    assert.ok(fall.every((s) => /#ffd76a|#fff3c4|#ffb347/.test(s.style.cssText)), `${who}: gold`);
    if (motion !== 'off') assert.strictEqual(p.local.getItem('ov-season-fall'), `new-year:${new Date(2027, 0, 1).toDateString()}`, `${who}: 01-01's drift`);
}
// Calm on 01-01 by every other way in: a first visit later that day, and a tab hidden at midnight and looked at again.
// Each gets the words for screen readers and the day's three slow sparks, never a blank day; a second page that day
// does not drift again.
{
    const local = store();
    const p = page({ start: at(2027, 1, 1, 10), motion: 'reduced', local });
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length, 0, 'Calm, 01-01: no bursts');
    assert.strictEqual(p.fall().length, 3, 'Calm, 01-01: the day\'s three sparks');
    assert.deepStrictEqual(p.said(), ['Happy New Year 2027']);
    assert.strictEqual(p.words(), null);
    const again = page({ start: at(2027, 1, 1, 10, 5), motion: 'reduced', local });
    again.clock.advance(1200);
    assert.strictEqual(again.fall().length + again.sparks().length + again.said().length, 0, 'Calm, a second page: nothing again');
}
{
    const p = page({ start: at(2026, 12, 31, 23, 59, 50), motion: 'reduced' });
    p.clock.advance(8300);
    assert.strictEqual(p.fall().length, 0, '12-31\'s drift is over');
    p.visible(false);
    p.clock.advance(20000);
    p.visible(true);
    assert.strictEqual(p.sparks().length, 0);
    assert.strictEqual(p.fall().length, 3, 'Calm, shown again on 01-01: the day\'s three sparks');
    p.clock.advance(150);
    assert.deepStrictEqual(p.said(), ['Happy New Year 2027']);
}

// Per site, by design: each origin keeps its own mark (localStorage), so the same person on a second of our sites meets
// the small moment there too, and nothing about it is sent anywhere. The header says so, and no longer "once per device".
{
    const live = page({ start: at(2027, 1, 1, 10) });
    live.clock.advance(1200);
    const network = page({ start: at(2027, 1, 1, 10, 5) });
    network.clock.advance(1200);
    assert.strictEqual(live.sparks().length, 30, 'one site');
    assert.strictEqual(network.sparks().length, 30, 'another site, its own storage: its own moment');
    const head = SRC.slice(0, SRC.indexOf('*/'));
    assert.doesNotMatch(head, /once per device/i, 'the header does not promise once per device');
    assert.match(head, /Once per site on a device \(localStorage is\s+\* per origin/, 'the header says once per site');
}
// The header names every season the loader sets on <html data-ov-season-mark> (builtin-themes.js SEASONS).
{
    const { SEASONS } = require('../builtin-themes');
    const named = /data-ov-season-mark="([^"]+)"/.exec(SRC.slice(0, SRC.indexOf('*/')))[1].split('|');
    assert.deepStrictEqual(named, SEASONS.map((s) => s.id), 'the header lists halloween, winter and new-year');
}
assert.match(CSS, /html\[data-ov-motion=off\] \.ovm-fall,html\[data-ov-motion=off\] \.ovm-fw\{display:none\}/);

// Seasonal themes off (no season on the mark), an embed, a frame, a pop-out, full screen: nothing at all.
for (const [why, o] of [['season off', { season: '' }], ['embed', { path: '/embed/cleo' }], ['pop-out', { path: '/popout/chat' }], ['overlay', { path: '/overlay/alerts' }], ['framed', { framed: true }]]) {
    const p = page({ start: at(2026, 12, 31, 23, 59, 50), ...o });
    p.clock.advance(10300);
    assert.strictEqual(p.sparks().length + p.said().length, 0, `${why}: nothing`);
    assert.strictEqual(p.local.getItem('ov-new-year'), null, `${why}: not spent either`);
}
{
    const p = page({ start: at(2026, 12, 31, 23, 59, 50) });
    p.document.fullscreenElement = p.document.querySelector('main');
    p.clock.advance(10300);
    assert.strictEqual(p.sparks().length + p.said().length, 0, 'a video in full screen: nothing');
}

// Motion off, first visit on 01-01 and the page stays in view: no bursts, no drift, but the words for screen readers,
// as at midnight (the first look's call is not behind the motion gate).
{
    const p = page({ start: at(2027, 1, 1, 10), motion: 'off' });
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length + p.fall().length, 0, 'motion off: nothing moves');
    assert.deepStrictEqual(p.said(), ['Happy New Year 2027'], 'motion off, first visit on 01-01: the words are said');
    assert.strictEqual(p.local.getItem('ov-new-year'), '2027');
}
// The mark first seen 870 ms before midnight: its first look's call (900 ms later) lands in the 50 ms before the
// midnight timer wakes. It is that timer's call: the full moment, the words shown, not the small one.
{
    const p = page({ start: at(2027, 1, 1, 0, 0, 0) - 870 });
    p.clock.advance(1000);
    assert.strictEqual(p.sparks().length, 40, 'first look just before midnight: four bursts, not the small three');
    assert.ok(p.words(), 'and the words shown');
}
// A flourish due 20 ms after midnight reschedules itself before the midnight timer (50 ms late) wakes: the timer is
// kept, the full moment comes.
{
    const start = at(2026, 12, 31, 23, 55), M = at(2027, 1, 1, 0, 0, 0), random = Math.random;
    Math.random = () => ((M + 20 - start) / 60000 - 4) / 4;
    let p;
    try { p = page({ start }); } finally { Math.random = random; }
    p.clock.advance(M + 200 - start);
    assert.strictEqual(p.sparks().length, 40, 'a flourish just after midnight does not drop the moment');
    assert.ok(p.words());
}
// Opened in a background tab on 01-01, then looked at: the small moment once, and the callers skip the day's drift.
{
    const p = page({ start: at(2027, 1, 1, 10), hidden: true });
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length + p.fall().length, 0, 'hidden: nothing yet');
    p.visible(true);
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length, 30, 'shown: the small moment');
    assert.strictEqual(p.fall().length, 0, 'shown: the bursts instead of the drift, not both');
}
// Another month's 1st with a season mark kept from 01-01 (a paint record, a tab never hidden): no New Year.
{
    const p = page({ start: at(2027, 2, 1, 10) });
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length + p.said().length, 0, '02-01: no "Happy New Year"');
    assert.strictEqual(p.local.getItem('ov-new-year'), null, '02-01: nothing spent');
}

// 01-02: back to normal (theme-loader.js takes the season off; test/seasonal-themes.test.js), and no moment.
{
    const p = page({ start: at(2027, 1, 2, 9), season: '' });
    p.clock.advance(1200);
    assert.strictEqual(p.sparks().length + p.said().length + p.fall().length, 0, '01-02: the normal look');
}

console.log('new-year: all checks passed');
