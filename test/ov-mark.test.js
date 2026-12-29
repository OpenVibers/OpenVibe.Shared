'use strict';
// ov-mark.js (the Pair, 4.59.0): its two forms by size, the V's shapes per state, the page-load ring and its learned pace, and the motion budget: the mark moves for its intro, on hover/focus and while it shows activity,
// and is paused (CSS paused where it is, SMIL clock stopped) when the page is hidden, when it is
// off-screen, under reduced motion and with data-static. Browser check (OpenVibe.Host): the endless
// mark kept idle pages 12-29% busy. linkedom with a fake clock, IntersectionObserver and matchMedia.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'ov-mark.js'), 'utf8');
const CSS_FILE = fs.readFileSync(path.join(__dirname, '..', 'ov-mark.css'), 'utf8');

function memoryStorage() {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}

function setup({ reduce = false, frame = null, session = memoryStorage(), start = 1000000, rootAttrs = '', html = '<a href="/" class="brand"><span class="ov-mark" data-size="28"></span></a><span class="ov-mark" id="foot" data-static="1"></span>' } = {}) {
    const { window, document, MutationObserver, Event } = parseHTML(`<!doctype html><html${rootAttrs}><head></head><body>${html}</body></html>`);
    let now = start, timers = [];
    const clock = {
        now: () => now,
        advance(ms) {
            now += ms;
            for (;;) {
                const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
                if (!due) break;
                timers = timers.filter((t) => t !== due); due.fn();
            }
        },
    };
    const FakeDate = class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
    const setT = (fn, ms) => { const t = { fn, at: now + ms }; timers.push(t); return t; };
    const clearT = (t) => { timers = timers.filter((x) => x !== t); };
    const observers = [];
    class IO {
        constructor(cb) { this.cb = cb; this.targets = new Set(); observers.push(this); }
        observe(el) { this.targets.add(el); }
        unobserve(el) { this.targets.delete(el); }
        fire(el, isIntersecting) { this.cb([{ target: el, isIntersecting }]); }
    }
    const mq = { matches: reduce, listeners: [], addEventListener(_t, fn) { this.listeners.push(fn); } };
    window.matchMedia = () => mq;
    window.__ovMark = false; // linkedom windows share their expando properties
    let hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => hidden, configurable: true });
    const smil = new Map(); // svg → { paused, t }
    const probe = document.createElement('div'); probe.innerHTML = '<svg></svg>';
    const proto = Object.getPrototypeOf(probe.firstChild);
    proto.pauseAnimations = function () { const s = smil.get(this) || { t: 0 }; s.paused = true; smil.set(this, s); };
    proto.unpauseAnimations = function () { const s = smil.get(this) || { t: 0 }; s.paused = false; smil.set(this, s); };
    proto.getCurrentTime = function () { return (smil.get(this) || { t: 0 }).t; };
    proto.setCurrentTime = function (t) { const s = smil.get(this) || {}; s.t = t; smil.set(this, s); };
    if (rootAttrs) {
        // The seasonal fall measures the page: a phone's width, the mark in the bar and the bar's bottom edge.
        window.innerWidth = 390;
        window.localStorage = session.local || memoryStorage();
        const rect = (r) => () => ({ left: r[0], top: r[1], width: r[2], height: r[3], right: r[0] + r[2], bottom: r[1] + r[3] });
        for (const m of document.querySelectorAll('.ov-mark')) m.getBoundingClientRect = rect([20, 12, 28, 28]);
        for (const b of document.querySelectorAll('.openvibe-navbar')) b.getBoundingClientRect = rect([0, 0, 390, 53]);
    }
    let styleReads = 0;
    window.getComputedStyle = () => { styleReads++; return { getPropertyValue: (name) => name === '--ovm-styles-ready' ? '1' : '' }; };
    // The Frame's one beat of reads, then writes (navbar.js OpenVibeFrame.measure): `frame` collects what is asked for.
    window.OpenVibeFrame = frame ? { measure: (key, read) => frame.set(key, read) } : undefined;
    const run = new Function('window', 'document', 'IntersectionObserver', 'MutationObserver', 'setTimeout', 'clearTimeout', 'Date', 'sessionStorage', SRC);
    run(window, document, IO, MutationObserver, setT, clearT, FakeDate, session);
    const io = observers[0];
    const mark = document.querySelector('.brand .ov-mark');
    return {
        window, document, Event, clock, io, mq, mark,
        running: (el = mark) => el.hasAttribute('data-ovm-run'),
        styleReads: () => styleReads,
        smilPaused: (el = mark) => (smil.get(el.querySelector('svg')) || {}).paused,
        smilTime: (el = mark) => (smil.get(el.querySelector('svg')) || {}).t,
        setHidden(v) { hidden = v; document.dispatchEvent(new Event('visibilitychange')); },
        flush: () => new Promise((r) => setImmediate(r)),
    };
}

(async () => {
    // ── the CSS pauses a mounted mark's endless animations unless it is running ─────
    {
        const t = setup();
        assert.strictEqual(t.document.getElementById('ov-mark-css').tagName, 'LINK', 'its look is a stylesheet link');
        const css = CSS_FILE;
        assert.match(css, /\.ov-mark\[data-ov\]:not\(\[data-ovm-run\]\) \*\{animation-play-state:paused!important\}/, 'everything in a mark that is not running is paused');
        assert.ok(!/ovmSpin|rotate\(360deg\)/.test(css), 'nothing spins (the owner, 2026-10-31: things only move when they mean something)');
        assert.ok(t.mark.querySelector('svg'), 'mounted');
        assert.ok(t.io.targets.has(t.mark), 'observed for visibility');
        // Not yet known to be on screen: still.
        assert.strictEqual(t.running(), false);
        assert.strictEqual(t.smilPaused(), true);
    }

    // ── the seasonal fall lands on the bar's bottom edge, never over the page's heading (4.50.1) ─────────
    {
        const leaves = (t) => [...t.document.querySelectorAll('.ovm-fall i')].map((i) => {
            const st = i.getAttribute('style') || '';
            return { x: parseFloat((/--x:\s*(-?[\d.]+)px/.exec(st) || [])[1]), y: parseFloat((/--y:\s*(-?[\d.]+)px/.exec(st) || [])[1]) };
        });
        const session = memoryStorage(); session.local = memoryStorage();
        const t = setup({ session, rootAttrs: ' data-ov-season-mark="halloween"', html: '<div class="openvibe-navbar"><a href="/" class="brand"><span class="ov-mark" data-size="28"></span></a></div><main><h1>Conductor</h1></main>' });
        t.io.fire(t.mark, true);
        t.clock.advance(1000);
        const inBar = leaves(t);
        assert.strictEqual(inBar.length, 7, 'seven leaves fall');
        const y0 = 12 + 28 * 0.6, edge = 53 - y0;
        for (const l of inBar) {
            assert.ok(l.y <= edge - 4 && l.y >= edge - 8, `a leaf lands on the bar's edge (${l.y}px from the mark, the edge at ${edge.toFixed(1)}px)`);
            assert.ok(34 + l.x >= 8 && 34 + l.x <= 390 - 8, 'and on the screen');
        }
        const again = setup({ session, start: 1000000 + 60000, rootAttrs: ' data-ov-season-mark="halloween"', html: '<div class="openvibe-navbar"><a href="/" class="brand"><span class="ov-mark" data-size="28"></span></a></div>' });
        again.io.fire(again.mark, true); again.clock.advance(1000);
        assert.strictEqual(leaves(again).length, 0, 'once a day');

        const loose = memoryStorage(); loose.local = memoryStorage();
        const f = setup({ session: loose, rootAttrs: ' data-ov-season-mark="winter"', html: '<div class="foot"><a href="/" class="brand"><span class="ov-mark" data-size="28"></span></a></div>' });
        f.io.fire(f.mark, true); f.clock.advance(1000);
        const out = leaves(f);
        assert.strictEqual(out.length, 7, 'a mark outside a bar still snows');
        for (const l of out) assert.ok(l.y >= 36 && l.y <= 64, `a short fall (${l.y}px)`);

        const none = setup({ session: memoryStorage(), html: '<div class="openvibe-navbar"><a href="/" class="brand"><span class="ov-mark" data-size="28"></span></a></div>' });
        none.io.fire(none.mark, true); none.clock.advance(1000);
        assert.strictEqual(none.document.querySelectorAll('.ovm-fall').length, 0, 'no season, no fall');
    }

    // ── intro: runs once on screen, stops by itself after about 8 s ─────────────────
    {
        const t = setup();
        t.io.fire(t.mark, true);
        assert.strictEqual(t.running(), true, 'intro runs');
        assert.ok(t.mark.hasAttribute('data-ovm-intro'), 'the pop and growth are on');
        assert.strictEqual(t.smilPaused(), false);
        t.clock.advance(7000);
        assert.strictEqual(t.running(), true, 'still in the intro');
        t.clock.advance(1100);
        assert.strictEqual(t.running(), false, 'intro over: paused');
        assert.ok(!t.mark.hasAttribute('data-ovm-intro'), 'and they are off');
        assert.strictEqual(t.smilPaused(), true);
        // Scrolling away and back does not replay the intro.
        t.io.fire(t.mark, false); t.io.fire(t.mark, true);
        assert.strictEqual(t.running(), false, 'no second intro');
    }

    // ── 12-29: beside the Frame, the stylesheet is read in its read phase, never while the navbar draws the mark (that read
    // restyled the whole page once per signed-out start); the intro waits for the answer ─────────────
    {
        const jobs = new Map();
        const t = setup({ frame: jobs });
        assert.strictEqual(t.styleReads(), 0, 'nothing is read while the mark is drawn');
        t.io.fire(t.mark, true);
        assert.strictEqual(t.running(), false, 'on screen before the read phase: it waits');
        const write = jobs.get('ov-mark')();
        assert.strictEqual(t.styleReads(), 1, 'read once, in the read phase');
        assert.strictEqual(t.running(), false, 'and nothing written there');
        write();
        assert.ok(t.running() && t.mark.hasAttribute('data-ovm-intro'), 'then the intro runs');
        t.clock.advance(8100);
        assert.strictEqual(t.running(), false, 'and ends by itself');
    }

    // ── OVMark.intro(el) replays the intro on one mark, later in the visit, and it ends by itself ─────────────
    {
        const t = setup();
        t.io.fire(t.mark, true); t.clock.advance(9000);
        assert.ok(!t.mark.hasAttribute('data-ovm-intro'), 'the intro of the visit is over');
        t.window.OVMark.intro(t.mark);
        assert.ok(t.mark.hasAttribute('data-ovm-intro') && t.running(), 'replayed');
        t.clock.advance(2100);   // the replay lasts 2 s since 4.65.0: the glint ends it
        assert.ok(!t.mark.hasAttribute('data-ovm-intro') && !t.running(), 'and over again');
    }

    // ── one intro per visit: the next page of a multi-page site finishes it, never restarts it ─
    {
        const session = memoryStorage();
        const first = setup({ session });
        first.io.fire(first.mark, true);
        assert.strictEqual(first.running(), true);
        const second = setup({ session, start: 1000000 + 3000 }); // a click 3 s into the intro
        second.io.fire(second.mark, true);
        assert.strictEqual(second.running(), true, 'the intro carries on');
        second.clock.advance(5100);
        assert.strictEqual(second.running(), false, 'and ends 8 s after the visit began');
        const third = setup({ session, start: 1000000 + 20000 });
        third.io.fire(third.mark, true);
        assert.strictEqual(third.running(), false, 'a later page opens with the mark at rest');
        assert.strictEqual(third.smilPaused(), true);
        third.mark.closest('a').dispatchEvent(new third.Event('pointerenter'));
        assert.strictEqual(third.running(), true, 'and still answers hover');
    }

    // ── hover and focus on the mark's link run it, with a short linger ─────────────
    {
        const t = setup();
        t.io.fire(t.mark, true); t.clock.advance(9000);
        const link = t.mark.closest('a');
        link.dispatchEvent(new t.Event('pointerenter'));
        assert.strictEqual(t.running(), true, 'hover runs');
        t.clock.advance(60000);
        assert.strictEqual(t.running(), true, 'while hovered');
        link.dispatchEvent(new t.Event('pointerleave'));
        assert.strictEqual(t.running(), true, 'lingers');
        t.clock.advance(1300);
        assert.strictEqual(t.running(), false, 'stops after the linger');
        link.dispatchEvent(new t.Event('focusin'));
        assert.strictEqual(t.running(), true, 'focus runs');
        link.dispatchEvent(new t.Event('focusout')); t.clock.advance(1300);
        assert.strictEqual(t.running(), false);
    }

    // ── a hidden page or an off-screen mark never runs, even in the intro or hovered ─
    {
        const t = setup();
        t.io.fire(t.mark, true);
        t.setHidden(true);
        assert.strictEqual(t.running(), false, 'hidden page pauses the intro');
        assert.strictEqual(t.smilPaused(), true);
        t.setHidden(false);
        assert.strictEqual(t.running(), true, 'visible again inside the intro');
        t.io.fire(t.mark, false);
        assert.strictEqual(t.running(), false, 'off-screen pauses');
        t.mark.closest('a').dispatchEvent(new t.Event('pointerenter'));
        assert.strictEqual(t.running(), false, 'off-screen even when hovered');
    }

    // ── activity (island.js data-state) runs it after the intro ─────────────────────
    {
        const t = setup();
        t.io.fire(t.mark, true); t.clock.advance(9000);
        t.mark.setAttribute('data-state', 'busy'); await t.flush();
        assert.strictEqual(t.running(), true, 'busy runs');
        t.mark.removeAttribute('data-state'); await t.flush();
        assert.strictEqual(t.running(), false, 'idle again');
    }

    // ── Calm (the device asking for less, or the setting) still plays; motion off and data-static: never ──
    {
        const c = setup({ reduce: true });
        c.io.fire(c.mark, true);
        c.mark.closest('a').dispatchEvent(new c.Event('pointerenter'));
        assert.strictEqual(c.running(), true, 'the device asking for less motion: the mark still answers a hover');

        const t = setup({ rootAttrs: ' data-ov-motion="off"' });
        t.io.fire(t.mark, true);
        t.mark.closest('a').dispatchEvent(new t.Event('pointerenter'));
        assert.strictEqual(t.running(), false, 'motion off');
        assert.strictEqual(t.smilPaused(), true, 'SMIL stopped too (the V sweep used to run with motion off)');

        // The demo scope: inside [data-fx-demo] (a motion page's own container, set when the person asks) it plays.
        const d = setup({ rootAttrs: ' data-ov-motion="off"' });
        d.document.body.setAttribute('data-fx-demo', '');
        d.io.fire(d.mark, true);
        d.mark.closest('a').dispatchEvent(new d.Event('pointerenter'));
        assert.strictEqual(d.running(), true, 'a mark inside a demo scope plays with motion off');

        const u = setup();
        u.io.fire(u.mark, true);
        u.document.documentElement.setAttribute('data-ov-motion', 'reduced'); await u.flush();
        assert.strictEqual(u.running(), true, 'html[data-ov-motion=reduced]: Calm keeps the intro (the owner, 11-10: reduce it, do not get rid of it)');
        u.document.documentElement.setAttribute('data-ov-motion', 'off'); await u.flush();
        assert.strictEqual(u.running(), false, 'html[data-ov-motion=off]: no intro, no hover play');
        // Even with motion off a state is shown (the loader gives its loops no length).
        u.mark.setAttribute('data-state', 'busy'); await u.flush();
        assert.strictEqual(u.running(), true, 'a state is still shown with motion off');
        u.mark.removeAttribute('data-state'); await u.flush();
        u.document.documentElement.removeAttribute('data-ov-motion'); await u.flush();
        assert.strictEqual(u.running(), true, 'back inside the intro');

        const foot = u.document.getElementById('foot');
        u.io.fire(foot, true);
        assert.strictEqual(u.running(foot), false, 'data-static');
        assert.strictEqual(u.smilPaused(foot), true);
        u.mq.matches = true; u.mq.listeners.forEach((fn) => fn());
        assert.strictEqual(u.running(), true, 'the device asking for less mid-visit: Calm, the intro goes on');
    }

    // ── a removed mark is let go; one added later mounts and gets its own intro ──────
    {
        const t = setup();
        t.io.fire(t.mark, true);
        t.mark.closest('a').remove(); await t.flush();
        assert.ok(!t.io.targets.has(t.mark), 'unobserved');
        assert.strictEqual(t.running(), false, 'a detached mark does not keep a running flag');
        const span = t.document.createElement('span'); span.className = 'ov-mark';
        t.document.body.appendChild(span); await t.flush();
        assert.ok(span.querySelector('svg') && t.io.targets.has(span), 'new mark mounted and observed');
        t.io.fire(span, true);
        assert.strictEqual(t.running(span), true, 'its own intro');
    }

    // ── the form follows the size: the heavy up to 22px, the pair above; a page's own data-form wins ──────────
    {
        const t = setup({ html: '<a href="/" class="brand"><span class="ov-mark" data-size="28"></span></a><span class="ov-mark" id="small" data-size="16"></span><span class="ov-mark" id="mid" data-size="22"></span><span class="ov-mark" id="forced" data-size="16" data-form="pair"></span><span class="ov-mark" id="old" data-size="40" data-form="solid"></span><span class="ov-mark" id="wide" data-size="34" data-wide></span>' });
        const $ = (id) => t.document.getElementById(id);
        assert.strictEqual(t.mark.getAttribute('data-form'), 'pair', '28px: the pair');
        assert.strictEqual($('small').getAttribute('data-form'), 'heavy', '16px: the heavy');
        assert.strictEqual($('mid').getAttribute('data-form'), 'heavy', '22px: the heavy');
        assert.strictEqual($('forced').getAttribute('data-form'), 'pair', 'a named form is kept');
        const G = t.window.OVMark.FORMS;
        assert.strictEqual($('old').querySelector('.va').getAttribute('stroke-width'), String(G.heavy.vsw), 'the old name "solid" draws the heavy');
        const svg = t.mark.querySelector('svg').outerHTML;
        assert.match(svg, /<mask id="ovm\d+_h"[^>]*>[\s\S]*class="ha"/, 'the gap around the V is a mask, so the mark sits on any ground');
        assert.match(svg, /<g mask="url\(#ovm\d+_h\)"><g class="og"/, 'it cuts the O');
        const ring = t.mark.querySelector('.o');
        assert.match(ring.getAttribute('d'), /^M[\d.]+ [\d.]+A20 20 0 1 1/, 'the O is a ring drawn from its top');
        assert.strictEqual(ring.getAttribute('pathLength'), '100', 'the intro can draw the ring round');
        assert.strictEqual(t.mark.querySelector('svg').getAttribute('viewBox'), G.pair.box, 'a square box centred on the mark');
        assert.strictEqual($('wide').querySelector('svg').getAttribute('viewBox'), G.pair.wideBox, 'data-wide: the box hugs the mark');
        assert.strictEqual($('wide').style.height, '', 'and its height follows the mark (aspect-ratio), not the size');
    }

    // ── a state reshapes the V, the gap in the ring following it, and it comes back a V ──────────────────────
    {
        const t = setup();
        const G = t.window.OVMark.FORMS.pair;
        const d = () => [t.mark.querySelector('.va').getAttribute('d'), t.mark.querySelector('.ha').getAttribute('d'), t.mark.querySelector('.vb').getAttribute('d')];
        const seg = (p, i) => `M${p[i]} ${p[i + 1]}L${p[i + 2]} ${p[i + 3]}`;
        const as = (shape) => [seg(G.shapes[shape], 0), seg(G.shapes[shape], 0), seg(G.shapes[shape], 4)];
        assert.deepStrictEqual(d(), as('v'), 'at rest: the V');
        t.mark.setAttribute('data-state', 'ok'); await t.flush();
        assert.deepStrictEqual(d(), as('ok'), 'ok: a tick, and the gap moves with it');
        t.mark.setAttribute('data-state', 'error'); await t.flush();
        assert.deepStrictEqual(d(), as('err'), 'error: "!"');
        t.mark.setAttribute('data-state', 'no'); await t.flush();
        assert.deepStrictEqual(d(), as('no'), 'no: a cross');
        t.mark.setAttribute('data-state', 'busy'); await t.flush();
        assert.deepStrictEqual(d(), as('v'), 'busy: a V again');
        assert.strictEqual(t.document.getElementById('ov-mark-css').tagName, 'LINK', 'its look is a stylesheet link');
        const css = CSS_FILE;
        const looks = ['busy', 'ok', 'error', 'no', 'notify', 'live', 'sleep'].filter((st) => !css.includes(`.ov-mark[data-state=${st}]`));
        assert.deepStrictEqual(looks, [], 'every state has its look');
        assert.ok(css.includes('.ov-mark[data-nav] .o,.ov-mark[data-progress] .o{stroke-dasharray:100 100;stroke-dashoffset:calc((1 - var(--ovm-fill)) * 100px)}'), 'progress draws the ring round');
    }

    // ── a page on its way: the navbar's ring draws round at the learned pace, closes on arrival, the V hops ─────
    {
        const t = setup({ html: '<div class="openvibe-navbar-brand"><a href="/"><span class="ov-mark" data-size="28"></span></a></div>' });
        const local = memoryStorage(); t.window.localStorage = local;
        t.window.location = { host: 'openvibe.test', href: 'https://openvibe.test/a', origin: 'https://openvibe.test', pathname: '/a', search: '' };
        const m = t.document.querySelector('.ov-mark');
        assert.strictEqual(t.window.OVMark.usual('boost'), 450, 'a first visit uses the default pace');
        t.window.OVMark.navStart('boost');
        assert.ok(m.hasAttribute('data-nav'), 'the mark shows the move');
        const p0 = Number(m.style.getPropertyValue('--ovm-fill'));
        t.clock.advance(480);
        const p1 = Number(m.style.getPropertyValue('--ovm-fill'));
        assert.ok(p1 > p0 && p1 > 0.6 && p1 < 0.94, `about four fifths at the usual time (${p1})`);
        t.clock.advance(20000);
        assert.ok(Number(m.style.getPropertyValue('--ovm-fill')) <= 0.94, 'never full before the page is here');
        t.window.OVMark.navEnd('boost');
        t.clock.advance(1); // after every other listener of the arrival (the navbar re-renders on it)
        assert.strictEqual(m.style.getPropertyValue('--ovm-fill'), '1', 'the ring closes on arrival');
        assert.ok(m.hasAttribute('data-ovm-arrive'), 'and the V hops');
        t.clock.advance(600);
        assert.ok(!m.hasAttribute('data-nav') && !m.hasAttribute('data-ovm-arrive') && !m.style.getPropertyValue('--ovm-fill'), 'then the mark is at rest');
        const learned = JSON.parse(local.getItem('ov-nav-ms'));
        assert.ok(learned['openvibe.test:boost'] > 450, `the slow move is learned (${learned['openvibe.test:boost']} ms)`);
        assert.strictEqual(t.window.OVMark.usual('boost'), learned['openvibe.test:boost'], 'and paces the next one');
        t.io.fire(m, true); t.clock.advance(9000);
        m.setAttribute('data-nav', ''); await t.flush();
        assert.strictEqual(t.running(m), true, 'a page on its way runs the mark after its intro');
    }

    // ── 4.65.0 (owner, 10-31: "cooler animations and effects"): depth, the glint, the glow and a press ─────
    {
        const t = setup();
        assert.strictEqual(t.document.getElementById('ov-mark-css').tagName, 'LINK', 'its look is a stylesheet link');
        const m = t.mark, svg = m.querySelector('svg'), css = CSS_FILE;
        assert.match(m.querySelector('.o').getAttribute('style') || '', /stroke:url\(#[^)]+go\)/, 'the O is drawn with its gradient');
        assert.match(m.querySelector('.va').getAttribute('style') || '', /stroke:url\(#[^)]+gv\)/, 'and the V with its own');
        for (const g of svg.querySelectorAll('linearGradient')) if (!/gg$/.test(g.getAttribute('id'))) assert.strictEqual(g.getAttribute('gradientUnits'), 'userSpaceOnUse', 'in user space, so a straight "!" still paints');
        assert.ok(svg.querySelector('mask .ma') && svg.querySelector('mask .mb'), 'the glint is masked by the mark own shape');
        const decor = m.querySelector('.ovm-decor');
        assert.ok(decor && decor.nodeName.toLowerCase() === 'svg', 'decor rides its own svg layer, beside the glyph svg');
        assert.strictEqual(decor.getAttribute('viewBox'), svg.getAttribute('viewBox'), 'the decor layer shares the glyph viewBox, so it paints in register');
        assert.ok(decor.querySelector('.gr') && decor.querySelector('.rp'), 'the glint and ripples are in the decor layer');
        assert.ok(!svg.querySelector('.gr') && !svg.querySelector('.rp') && !svg.querySelector('.nd'), 'no decor in the glyph svg: its geometry is the drawn mark only, centred in its box');
        // Before ov-mark.css arrives (#959): the glyph svg keeps its own size and the decor layer takes no room and shows nothing.
        assert.ok(Number(svg.getAttribute('width')) > 0 && svg.getAttribute('width') === svg.getAttribute('height'), 'the glyph svg is sized before styles load');
        assert.strictEqual(decor.getAttribute('width'), '0', 'the decor layer takes no width before styles load');
        assert.strictEqual(decor.getAttribute('height'), '0', 'nor height');
        assert.ok([...decor.querySelectorAll('.rp, .nd')].every((e) => e.getAttribute('opacity') === '0'), 'ripples and the dot start unseen');
        assert.ok([...decor.querySelectorAll('.gr, .sh, .sw2')].every((e) => e.getAttribute('display') === 'none'), 'the glint and the season start hidden');
        // PR #935's review (2): the winter caps move with their letter. The O's cap rides an .og group and the V's caps a
        // .vg group with the glyph's own transform-origin, so ovmRise/ovmDrop, a hover and the sleep state's
        // scaleY(.14) / translateY(4px) carry the snow too; the O's cap keeps the V's halo mask, as on the O itself.
        {
            const cap = decor.querySelector('.sc'), og = cap && cap.closest('.og'), glyphOg = svg.querySelector('.og');
            assert.ok(og && og.getAttribute('style') === glyphOg.getAttribute('style'), "the O's snow cap moves with the O (an .og group, the O's origin)");
            assert.strictEqual(og.parentNode.getAttribute('mask'), glyphOg.parentNode.getAttribute('mask'), "and is cut by the V's halo like the O");
            const glyphVg = svg.querySelector(':scope > .m > .vg');
            const vCaps = [...decor.querySelectorAll('.sd')].filter((d) => d.closest('.vg'));
            assert.strictEqual(vCaps.length, 2, "both of the V's snow caps move with the V");
            assert.ok(vCaps.every((d) => d.closest('.vg').getAttribute('style') === glyphVg.getAttribute('style')), "with the V's origin");
            assert.deepStrictEqual(vCaps.map((d) => d.getAttribute('cx')), [...svg.querySelectorAll('.va, .vb')].map((v) => v.getAttribute('d').match(/L([\d.-]+)/)[1]), 'one on each top of the V');
        }
        assert.ok(!/\.ov-mark stop\{/.test(css), 'only the strokes\' stops take the colour: the glint stays white');
        assert.match(css, /@supports \(color:color-mix\(in srgb,red 50%,blue\)\)/, 'the light and deep tones only where color-mix exists; flat strokes elsewhere');
        assert.match(css, /\.ov-mark\[data-tone\] \.g1,\.ov-mark\[data-tone\] \.g2\{stop-color:var\(--ovm-o\)\}/, 'tones stay flat');
        assert.match(css, /\.ov-mark\[data-ovm-intro\] \.o\{animation:ovmDraw [^}]*backwards\}/, 'the intro draws the O round, and lets go after (a page-load ring is never held)');
        assert.match(css, /\.ov-mark\[data-ovm-intro\] \.gr\{animation:ovmGlint/, 'a glint ends the intro');
        assert.match(css, /\.ov-mark:hover \.gr\{animation:ovmGlint|\.ov-mark:hover \.gr,/, 'and crosses on hover');
        assert.match(css, /\.ov-mark\[data-glow\]::before\{opacity:\.42/, 'data-glow keeps the glow on');
        // Working (4.236.0): the O stays the logo's ring at its own weight, a faint track with a bright arc going round
        // that grows and draws in; thinking (4.186.0): three dots rising in turn inside the O while the V's strokes glimmer.
        assert.match(css, /\.ov-mark\[data-state=busy\] \.ot\{opacity:\.24\}/, 'working: the whole ring is the track, at its own weight');
        assert.match(css, /\.ov-mark\[data-state=busy\] \.o\{stroke-linecap:round;stroke-dasharray:6 94;animation:ovmArc 1\.25s [^}]*infinite\}/, 'a bright arc runs round it');
        assert.match(css, /@keyframes ovmArc\{0%\{stroke-dasharray:6 94;stroke-dashoffset:0\}50%\{stroke-dasharray:44 56;stroke-dashoffset:-20\}100%\{stroke-dasharray:6 94;stroke-dashoffset:-100\}\}/, 'growing and drawing in, once round');
        assert.ok(!/ovm-dot-w|ovmDots/.test(css), 'no thinner dots inside the ring\'s line');
        assert.match(css, /\.ov-mark\[data-state=busy\] \.vg\{animation:ovmLift 1\.25s/, 'the V lifts in time, level with the O');
        assert.ok(!/\[data-state=busy\] \.og\{animation:ovmBreathe/.test(css), 'the O no longer just breathes while it works');
        assert.match(css, /\.ov-mark\[data-state=think\] \.td\{display:inline;animation:ovmThink 1\.2s ease-in-out infinite\}/, 'thinking: three dots inside the O');
        assert.match(css, /\.ov-mark\[data-state=think\] \.vb\{animation:ovmSpeak 1\.2s ease-in-out \.6s infinite\}/, 'and the V glimmers, one stroke after the other');
        assert.match(css, /\.ov-mark\[data-tone\]::before,\.ov-mark\[data-state=sleep\]::before\{display:none\}/);
        assert.ok(!css.includes('::before{transition:none!important}') && css.includes('html[data-ov-motion=off] .ov-mark:not([data-fx-demo] *) *{animation-iteration-count:1!important}'), 'the glow fades in under Calm too; only motion off holds the mark still (outside a demo scope)');
        assert.match(css, /\.ov-mark:active \.m\{transform:scale\(\.9\)/, 'a press gives a little');
        assert.ok(!/ovmPop/.test(css), 'the old pop is gone');
        // The glint's copy of the V follows the V into its shapes.
        m.setAttribute('data-state', 'error');
        await t.flush(); t.clock.advance(600); await t.flush();
        assert.strictEqual(m.querySelector('.ma').getAttribute('d'), m.querySelector('.va').getAttribute('d'), 'the glint follows the "!"');
    }

    console.log('ov-mark: forms by size, the shapes of the V, the page-load ring and its pace, intro, hover/focus, activity; paused when hidden, off-screen, reduced or static');
})().catch((e) => { console.error(e); process.exit(1); });
