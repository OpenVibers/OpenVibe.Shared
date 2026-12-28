'use strict';
// A Shared room home holds still at rest (heroes-hold-still): the hero's motif and the network section breathe only
// while someone is with them, a drift strip peeks once and then never again, the suggestion line stops off screen,
// and 8 s untouched stay within a few recalcs/layouts (the rotating hints and the scripts' own housekeeping).
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
const sc = require('../showcase');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('room-idle-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const eventually = async (fn) => { const t0 = Date.now(); for (;;) { try { await fn(); return; } catch (e) { if (Date.now() - t0 > 10000) throw e; await wait(120); } } };

const cards = Array.from({ length: 20 }, (_, i) => `<div style="flex:0 0 200px;height:80px;border:1px solid #888;border-radius:8px">card ${i}</div>`).join('');
const room = sc.room({
    room: 'tools',
    hero: {
        title: 'Small tools that check things', lede: 'A room that holds still.',
        search: { action: '/search', name: 'q', placeholder: 'Try it', label: 'Search', hints: ['domain', 'ip', 'dns'] },
        chips: [{ label: 'One', href: '#one' }],
    },
    proof: [{ value: 1240, label: 'checks today' }, { value: 36, label: 'tools' }],
    scenes: [
        { title: 'Scene one', text: 'Words.', html: '<p>stage one</p>', action: { href: '#a', label: 'Try' } },
        { title: 'Scene two', text: 'More words.', html: '<p>stage two</p>' },
        { title: 'Scene three', text: 'Even more.', html: '<p>stage three</p>' },
    ],
    network: { sites: [{ to: 'tools', what: 'this', href: '#' }], kinds: [], here: 'tools', service: 'tools' },
});
// The test runs the page's repeating timers by their period, as the clock would (no sleeping for a rotation): every
// interval is kept, and __runEvery(ms) runs the live ones of that period once.
const TIMERS = `<script>(() => { const set = window.setInterval, clear = window.clearInterval, live = new Map();
    window.setInterval = (fn, ms, ...a) => { const id = set(fn, ms, ...a); live.set(id, { fn, ms }); return id; };
    window.clearInterval = (id) => { live.delete(id); return clear(id); };
    window.__runEvery = (ms) => { let n = 0; for (const t of [...live.values()]) if (t.ms === ms) { t.fn(); n++; } return n; }; })();</script>`;
const AURA = `<section class="sc-hero"><div class="sc-hero-main"><h1>Aura hero</h1></div><div class="sc-hero-aside"><div class="sc-vis sc-aura" aria-hidden="true"><span class="sc-aura-glow"></span><span class="sc-ring r3"><i></i></span><span class="sc-ring r2"><i></i><i></i></span><span class="sc-ring r1"><i></i></span></div></div></section>`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>room idle</title><link rel="icon" href="data:,">${TIMERS}<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"><link rel="stylesheet" href="/showcase.css"><style>body{margin:0}.ovk-rail-track{display:flex;gap:10px;overflow-x:auto}</style></head>
<body>${room}${AURA}<div class="ovk-rail"><div class="ovk-rail-track" data-ovk-scroll="drift">${cards}</div></div><div style="height:1200px"></div>
<script src="/theme-loader.js"></script><script src="/motion.js"></script><script src="/ov-trending.js"></script><script src="/kit-web.js"></script></body></html>`;

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    // Every stylesheet a script links for itself too (ov-trending.css: without it the suggestion line never shows).
    if (serveCss(req, res)) return;
    const files = { '/theme-loader.js': 'theme-loader.js', '/motion.js': 'motion.js', '/ov-trending.js': 'ov-trending.js', '/kit-web.js': 'kit-web.js' };
    if (files[u.pathname]) {
        res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'text/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, files[u.pathname])));
    }
    res.writeHead(404); res.end();
});

const HERO_BOX = `(() => { const h = document.querySelector('.sc-room-hero h1'); if (!h) return null; const r = h.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)].join(','); })()`;
// The words the hero's box suggests now ('' while no line shows), and one turn of its timer (Full or Calm's period).
const HINT = `(() => { const i = document.querySelector('[data-ovt-on]'); const g = document.querySelector('.ovt-ghost'); const c = i && g && !g.hidden && window.OVTrending && OVTrending.current(i); return c ? c.query : ''; })()`;
const ROTATE = `window.__runEvery(3200) + window.__runEvery(5200)`;
// Scroll, and resolve once the line is (or is no longer) on screen: an observer made after the script's own, so the
// script has been told first.
const GHOST_SEEN = (seen, scroll) => `new Promise((done) => {
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting === ${seen})) { io.disconnect(); done(1); } });
    io.observe(document.querySelector('.ovt-ghost'));
    ${scroll};
})`;
const FINISH_FINITE = `document.getAnimations().forEach((a) => { try { if (a.effect && a.effect.getTiming && a.effect.getTiming().iterations !== Infinity) a.finish(); } catch (e) {} }); 1`;
const RUNNING = `Array.from(document.getAnimations()).filter((a) => a.playState === 'running').map((a) => (a instanceof CSSAnimation ? a.animationName : 'waapi')).join(',')`;
const BLURRED = `(() => { let n = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT); let el; while ((el = w.nextNode())) { const cs = getComputedStyle(el); if ((cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.filter && /blur\\(/.test(cs.filter))) n++; } return n; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-room-idle-')) });
    try {
        for (const width of [390, 1280]) {
            const label = `${width}px`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(base + '/');
                const early = await p.evaluate(HERO_BOX);
                await p.settle({ quietMs: 800, maxMs: 20000 });
                // Watched in the page every frame for 3 s (not read once after a sleep): the hero's box never moves.
                const boxes = await p.evaluate(`new Promise((done) => {
                    const seen = new Set([${HERO_BOX}]);
                    const t0 = performance.now();
                    const look = () => { seen.add(${HERO_BOX}); if (performance.now() - t0 < 3000) requestAnimationFrame(look); else done([...seen]); };
                    requestAnimationFrame(look);
                })`, 10000);
                assert.deepEqual(boxes, [early], `${label}: the hero stands where it was first drawn`);
                // The hero's suggestion line shows and turns with its timer; off screen it holds its words across the
                // timer's turns, and back in view it turns again.
                await eventually(async () => assert.ok(await p.evaluate(HINT), `${label}: the hero's suggestion line shows`));
                const h0 = await p.evaluate(HINT);
                assert.ok(await p.evaluate(ROTATE) > 0, `${label}: the line has its turning timer`);
                await eventually(async () => assert.notEqual(await p.evaluate(HINT), h0, `${label}: in view, the line turns`));
                await p.evaluate(GHOST_SEEN(false, 'window.scrollTo(0, document.documentElement.scrollHeight)'), 10000);
                const h1 = await p.evaluate(HINT);
                // Read after every turn: three hints come round to the same words in three turns.
                for (let i = 1; i <= 3; i++) {
                    assert.ok(await p.evaluate(ROTATE) > 0, `${label}: the timer is still there off screen`);
                    assert.equal(await p.evaluate(HINT), h1, `${label}: off screen, the line holds its words (turn ${i})`);
                }
                await p.evaluate(GHOST_SEEN(true, 'window.scrollTo(0, 0)'), 10000);
                await p.evaluate(ROTATE);
                await eventually(async () => assert.notEqual(await p.evaluate(HINT), h1, `${label}: back in view, the line turns again`));
                await p.evaluate(FINISH_FINITE);
                // Only the scroll-driven reveals may still run: every endless decor loop rests at rest (an endless loop never
                // ends by itself, so retrying only waits out the finished ones).
                await eventually(async () => assert.deepEqual((await p.evaluate(RUNNING)).split(',').filter(Boolean).filter((n) => n !== 'scRise'), [], `${label}: no endless decor animation runs at rest (${await p.evaluate(RUNNING)})`));
                assert.ok(Number(await p.evaluate(BLURRED)) <= 3, `${label}: at most three blurred layers`);
                // The drift strip peeked once, then holds still (brought into view: the peek fires on viewing).
                await p.evaluate(`document.querySelector('.ovk-rail-track').scrollIntoView({ block: 'center' }); 1`);
                await eventually(async () => assert.ok(await p.evaluate(`document.querySelector('.ovk-rail-track').scrollLeft`) > 0, `${label}: the drift strip peeks`));
                await wait(6000);
                const s1 = await p.evaluate(`document.querySelector('.ovk-rail-track').scrollLeft`);
                const a = await p.metrics();
                await wait(8000);
                const b = await p.metrics();
                const s2 = await p.evaluate(`document.querySelector('.ovk-rail-track').scrollLeft`);
                assert.equal(s2, s1, `${label}: the drift strip holds still after its peek`);
                assert.ok(b.RecalcStyleCount - a.RecalcStyleCount <= 8, `${label}: nothing restyles at rest (${b.RecalcStyleCount - a.RecalcStyleCount} recalcs in 8 s)`);
                assert.ok(b.LayoutCount - a.LayoutCount <= 4, `${label}: nothing lays out at rest (${b.LayoutCount - a.LayoutCount} layouts in 8 s)`);
                if (width === 1280) {
                    await p.evaluate(`document.querySelector('.sc-room-hero').scrollIntoView({ block: 'center' }); 1`);
                    await wait(500);
                    const at = await p.evaluate('(() => { const r = document.querySelector(".sc-room-hero").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 120 }; })()');
                    await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
                    await eventually(async () => assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('.sc-rm-glow')).animationName`), 'sc-breathe', `${label}: hovered, the motif breathes`));
                    await p.evaluate(`document.documentElement.setAttribute('data-ov-motion', 'off'); 1`);
                    assert.equal(await p.evaluate(`getComputedStyle(document.querySelector('.sc-rm-glow')).animationName`), 'none', `${label}: Off removes the motif's motion`);
                }
            } finally {
                await p.close();
            }
        }
        console.log('room-idle-chrome: the room holds still at rest at 390 and 1280 px');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
