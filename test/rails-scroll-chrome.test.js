'use strict';
// Sideways strips say they scroll (11-09, the owner: "it's not very apparent you can horizontal scroll… a little bounce…
// or auto scroll until you tap"), in a real headless Chrome: a kit rail's track and any [data-ovk-scroll] get edge fades
// where more is hidden and a position bar under them; data-ovk-scroll="drift" peeks once by itself, then holds still,
// and a touch stops the peek at once; a strip with nothing hidden shows neither. Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('rails-scroll-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const chips = (n) => Array.from({ length: n }, (_, i) => `<span style="flex:none;padding:10px 16px;border:1px solid #444;border-radius:999px">Chip number ${i + 1}</span>`).join('');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rails</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head><body style="margin:0;padding:16px">
<div id="plain" data-ovk-scroll style="display:flex;gap:8px">${chips(12)}</div>
<div id="drift" data-ovk-scroll="drift" style="display:flex;gap:8px;margin-top:24px">${chips(12)}</div>
<div id="short" data-ovk-scroll style="display:flex;gap:8px;margin-top:24px">${chips(1)}</div>
<div style="height:3000px"></div>
<section id="farsec" style="content-visibility:auto;contain-intrinsic-size:auto 200px"><div id="far" data-ovk-scroll style="display:flex;gap:8px">${chips(12)}</div></section>
<script src="/kit-web.js"></script></body></html>`;
// A drift strip that starts below the fold, so a test brings it into view and takes it out again on cue.
const BELOW = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Below</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head><body style="margin:0;padding:16px">
<div style="height:1600px"></div>
<div id="drift" data-ovk-scroll="drift" style="display:flex;gap:8px">${chips(12)}</div>
<div style="height:3000px"></div>
<script src="/kit-web.js"></script></body></html>`;
// A desktop page Boost swaps (boost.js replaces <main>'s children, the document stays): ordinary strips and a kit rail,
// none of which will ever peek on a computer.
const SWAP = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Swap</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head><body style="margin:0;padding:16px"><main id="m">
<div data-ovk-scroll style="display:flex;gap:8px">${chips(12)}</div>
<div data-ovk-scroll style="display:flex;gap:8px;margin-top:24px">${chips(12)}</div>
<div class="ovk-rail"><button class="ovk-rail-prev" type="button">‹</button><div class="ovk-rail-track" style="display:flex;gap:8px">${chips(12)}</div><button class="ovk-rail-next" type="button">›</button></div>
</main><script src="/kit-web.js"></script></body></html>`;
// In the page: bring #drift into view and, the moment it is seen (the kit's observer was made first, so it has been told
// too), run then(); afterwards watch every frame for ms and report the farthest it scrolled while out of view and in all.
const SEEN_THEN = (then, ms) => `new Promise((done) => {
    const d = document.getElementById('drift');
    let out = 0, far = 0, inView = false;
    new IntersectionObserver((es) => { for (const e of es) inView = e.isIntersecting; }).observe(d);
    const io = new IntersectionObserver((es) => {
        if (!es.some((e) => e.isIntersecting && e.intersectionRatio >= 0.6)) return;
        io.disconnect();
        (${then})();
        const t0 = performance.now();
        const look = () => {
            far = Math.max(far, d.scrollLeft);
            if (!inView) out = Math.max(out, d.scrollLeft);
            if (performance.now() - t0 < ${ms}) requestAnimationFrame(look); else done({ out, far, end: d.scrollLeft });
        };
        requestAnimationFrame(look);
    }, { threshold: [0, 0.6] });
    io.observe(d);
    d.scrollIntoView({ block: 'center' });
})`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/swap') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(SWAP); }
    if (u.pathname === '/below') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(BELOW); }
    if (u.pathname === '/kit.css' || u.pathname === '/room.css' || u.pathname === '/kit-web.js') { res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-rails-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        // A browser with no fine pointer gets the one nudge (along and back, done about 1.2 s after the strip is seen), under
        // Calm too since 4.183.0 (a macOS runner asks for less motion and used to skip it): read the edges after it.
        await wait(1600);
        const first = await p.evaluate(`({ endFade: document.getElementById('plain').classList.contains('is-more-end'), startFade: document.getElementById('plain').classList.contains('is-more-start'),
            bar: !document.querySelector('#plain + .ovk-scroll-bar').hidden, shortBar: document.querySelector('#short + .ovk-scroll-bar').hidden, shortFade: document.getElementById('short').classList.contains('is-more-end') })`);
        assert.ok(first.endFade && !first.startFade, `the far edge fades where more is hidden (${JSON.stringify(first)})`);
        assert.ok(first.bar, 'a position bar under a strip with more');
        assert.ok(first.shortBar && !first.shortFade, 'a strip with nothing hidden shows neither');
        await p.evaluate("document.getElementById('plain').scrollLeft = 99999");
        await wait(150);
        const end = await p.evaluate(`({ endFade: document.getElementById('plain').classList.contains('is-more-end'), startFade: document.getElementById('plain').classList.contains('is-more-start'), thumb: document.querySelector('#plain + .ovk-scroll-bar > i').style.transform })`);
        assert.ok(!end.endFade && end.startFade, 'at the end only the near edge fades');
        assert.ok(/translateX\((?!0%)/.test(end.thumb), `the bar's thumb moved (${end.thumb})`);
        // A strip in a section that skips its rendering off screen is not measured until it comes near (4.327.0: reading it
        // made the browser render the whole section), then it fades like any other.
        assert.strictEqual(await p.evaluate("document.getElementById('far').classList.contains('is-more-end')"), false, 'far below in a skipped section: not measured yet');
        await p.evaluate("document.getElementById('farsec').scrollIntoView()");
        await eventually(async () => assert.ok(await p.evaluate("document.getElementById('far').classList.contains('is-more-end')"), 'near: measured, its far edge fades'));
        // Drift: one peek by itself (out and back), then still for good; a touch stops the peek at once.
        // A slow runner (CI) gets more time. Calm shortens the peek, it does not remove it.
        const q = await h.openPage(browser, context, { width: 390, height: 844 });
        await q.goto(`${base}/`);
        let seen = 0;
        for (let i = 0; i < 50 && !seen; i++) { await wait(100); seen = await q.evaluate("document.getElementById('drift').scrollLeft"); }
        assert.ok(seen > 0, `a drifting strip peeks by itself (reached ${seen})`);
        await eventually(async () => assert.strictEqual(await q.evaluate("document.getElementById('drift').scrollLeft"), 0, 'the peek glides back'));
        // Watched in the page every frame for 2 s (not read once after a sleep): not one pixel of movement.
        const rest = await q.evaluate(`new Promise((done) => {
            const d = document.getElementById('drift');
            const t0 = performance.now();
            let last = d.scrollLeft, changes = 0;
            const look = () => {
                if (d.scrollLeft !== last) { changes++; last = d.scrollLeft; }
                if (performance.now() - t0 < 2000) requestAnimationFrame(look); else done({ changes, end: d.scrollLeft });
            };
            requestAnimationFrame(look);
        })`, 10000);
        assert.ok(rest.changes === 0 && rest.end === 0, `and then holds still without a touch (${JSON.stringify(rest)})`);
        await q.goto(`${base}/`);
        await wait(450);
        await q.evaluate("document.getElementById('drift').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
        const c = await q.evaluate("document.getElementById('drift').scrollLeft");
        await wait(700);
        await eventually(async () => assert.strictEqual(await q.evaluate("document.getElementById('drift').scrollLeft"), c, 'and a touch stops the peek'));
        // touch-during-motion: a touch while the peek glides out stops it there, not at the end of the glide (the smooth
        // scroll under way used to run on to 96 px and stay).
        // The strip starts below the fold, so the watch begins before the peek does.
        await q.goto(`${base}/below`);
        const mid = await q.evaluate(`new Promise((done) => {
            const d = document.getElementById('drift');
            d.scrollIntoView({ block: 'center' });
            const t0 = performance.now();
            const wait = () => {
                if (performance.now() - t0 > 5000) return done({ at: -1 });
                if (d.scrollLeft < 3) return requestAnimationFrame(wait);
                const at = d.scrollLeft;
                d.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
                const t1 = performance.now();
                let far = at;
                const look = () => { far = Math.max(far, d.scrollLeft); if (performance.now() - t1 < 650) requestAnimationFrame(look); else done({ at, far, end: d.scrollLeft }); };
                requestAnimationFrame(look);
            };
            requestAnimationFrame(wait);
        })`, 10000);
        assert.ok(mid.at >= 3 && mid.at < 48, `the peek began, and is still on its way out (${JSON.stringify(mid)})`);
        assert.ok(mid.far - mid.at <= 2 && Math.abs(mid.end - mid.at) <= 2, `a touch mid-glide stops the peek where it is (${JSON.stringify(mid)})`);
        // exit-during-peek: the strip scrolled out of sight while the peek glides out stops there, and its way back is
        // dropped too (the glide used to run on to 96 px out of sight, then glide back to 0: a dozen restyles nobody saw).
        await q.goto(`${base}/below`);
        const gone = await q.evaluate(`new Promise((done) => {
            const d = document.getElementById('drift');
            d.scrollIntoView({ block: 'center' });
            const t0 = performance.now();
            const wait = () => {
                if (performance.now() - t0 > 5000) return done({ at: -1 });
                if (d.scrollLeft < 3) return requestAnimationFrame(wait);
                const at = d.scrollLeft;
                window.scrollTo({ top: 0, behavior: 'instant' });
                // Made after the kit's own observer, so the kit has been told the strip is out before this reads it.
                const io = new IntersectionObserver((es) => {
                    if (es.some((e) => e.isIntersecting)) return;
                    io.disconnect();
                    const out = d.scrollLeft, t1 = performance.now();
                    let last = out, far = out, changes = 0;
                    const look = () => {
                        const now = d.scrollLeft;
                        if (now !== last) { changes++; last = now; }
                        far = Math.max(far, now);
                        if (performance.now() - t1 < 1500) requestAnimationFrame(look); else done({ at, out, far, end: now, changes });
                    };
                    requestAnimationFrame(look);
                });
                io.observe(d);
            };
            requestAnimationFrame(wait);
        })`, 10000);
        assert.ok(gone.at >= 3 && gone.out < 48, `the peek began, and was on its way out when the strip left the view (${JSON.stringify(gone)})`);
        assert.ok(gone.changes === 0 && gone.far === gone.out && gone.end === gone.out, `out of view mid-glide: the peek stops where it is, and does not glide back (${JSON.stringify(gone)})`);
        await q.close();
        // exit-before-peek: a strip seen and then scrolled away before its peek is due does not scroll out of sight, and
        // the peek it never showed is still there when the strip comes back.
        const r = await h.openPage(browser, context, { width: 390, height: 844 });
        await r.goto(`${base}/below`);
        assert.strictEqual(await r.evaluate("document.getElementById('drift').scrollLeft"), 0, 'below the fold: no peek yet');
        const away = await r.evaluate(SEEN_THEN('() => window.scrollTo(0, 0)', 1200), 10000);
        assert.strictEqual(away.out, 0, `no peek while out of view (${JSON.stringify(away)})`);
        const back = await r.evaluate(SEEN_THEN('() => {}', 2500), 10000);
        assert.ok(back.far > 0, `back in view, the strip peeks (${JSON.stringify(back)})`);
        await eventually(async () => assert.strictEqual(await r.evaluate("document.getElementById('drift').scrollLeft"), 0, 'and glides back'));
        // Motion turned Off between seeing the strip and its peek: no peek.
        await r.goto(`${base}/below`);
        const off = await r.evaluate(SEEN_THEN("() => document.documentElement.setAttribute('data-ov-motion', 'off')", 1200), 10000);
        assert.strictEqual(off.far, 0, `Off before the peek is due: no peek (${JSON.stringify(off)})`);
        // hidden-then-shown: a strip seen while the tab is hidden waits for it, and peeks once it is shown (the tab's
        // listener is made only then, and goes once heard). The tab's state is the page's document.hidden, set here.
        await r.goto(`${base}/below`);
        await r.evaluate("window.__hidden = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden }); 1");
        const hid = await r.evaluate(SEEN_THEN('() => {}', 900), 10000);
        assert.strictEqual(hid.far, 0, `a hidden tab: no peek (${JSON.stringify(hid)})`);
        await r.evaluate("window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); 1");
        await eventually(async () => assert.ok(await r.evaluate("document.getElementById('drift').scrollLeft") > 0, 'shown again: the strip peeks'));
        await eventually(async () => assert.strictEqual(await r.evaluate("document.getElementById('drift').scrollLeft"), 0, 'and glides back'));
        await r.close();
        // swap-frees-strips: a computer's ordinary strips never peek, so nothing outside them may hold on to them: after a
        // Boost swap (and a garbage collection) every strip and card is gone. The peek's tab listener on the document,
        // made for every strip, kept each detached strip and its cards alive, and every navigation added more.
        const d = await h.openPage(browser, context, { width: 1280, height: 800 });
        await d.goto(`${base}/swap`);
        // A computer: no touch screen (headless Chrome reports no pointer at all; a mouse never peeks either).
        assert.strictEqual(await d.evaluate("matchMedia('(any-pointer: coarse)').matches"), false, 'a computer: no touch screen');
        await d.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
            window.__gone = [...document.querySelectorAll('[data-ovk-scroll], .ovk-rail-track, [data-ovk-scroll] > span, .ovk-rail-track > span')].map((e) => new WeakRef(e));
            document.getElementById('m').replaceChildren();
            done(window.__gone.length);
        })))`, 10000);
        await d.evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(1))))', 10000);
        await d.send('HeapProfiler.collectGarbage');
        const kept = await d.evaluate('window.__gone.filter((r) => r.deref()).length');
        assert.strictEqual(kept, 0, `after the swap no strip or card is kept (${kept} of ${await d.evaluate('window.__gone.length')} still alive)`);
        await d.close();
        console.log('rails-scroll-chrome: edge fades, the position bar, one drift peek then still, a touch or leaving the view stops it mid-glide, no peek unseen, nothing on a short strip');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
