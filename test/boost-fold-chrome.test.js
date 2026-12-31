'use strict';
// Pages that fold (ov-fold-first.js, docs/fold.md) are swapped by boost.js again, in real Chrome at 390 (touch) and 1280 px.
// The fold adds ov-fold.js to a page by itself, and boost compared every script of the page with the next page's HTML: every
// click on a folded page was a full load (OpenVibe.Blog #778, 12-30: Network, Trade, Wiki, Quest, Rent, Tools, Blog).
//   - a click in the bar keeps the document; the page swapped in folds what is far below, opens its first screen, and its
//     blocks open as the reader comes near; the old page's blocks are no longer watched;
//   - a link to a #part inside a folded block opens it and goes there; a link to another page's #part, back and forward show
//     the page open (as a full load does) and keep the document;
//   - ten changes in a row: documents, nodes, listeners and what the observers watch do not grow.
//   node test/boost-fold-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const serve = require('../serve');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('boost-fold-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const BLOCKS = ['one', 'two', 'three', 'four', 'five'];
const page = (name) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name}</title><meta name="ov-boost" content="site@r1"><link rel="icon" href="data:,">
<style>body { margin: 0; font: 16px/1.5 sans-serif; } header a { display: inline-block; min-height: 44px; padding: 0 8px; } .tall { height: 700px; }</style>
<script src="/shared/ov-fold-first.js"></script><script src="/shared/boost.js" data-main="#main" defer></script></head><body>
<header><a id="to-home" href="/">Home</a><a id="to-a" href="/a">A</a><a id="to-b" href="/b">B</a><a id="to-a-deep" href="/a#deep">A, deep</a></header>
<main id="main" data-ov-fold-root data-page="${name}"><section class="tall"><h1>${name}</h1><a id="in-deep" href="#deep">Deep down</a></section>
${BLOCKS.map((b) => `<section data-ov-fold="${b}" class="tall"><h2>${name} ${b}</h2>${b === 'five' ? '<p id="deep">The deep part</p>' : ''}</section>`).join('\n')}
</main></body></html>`;

// What the observers of the page watch (counted from before any script): a watched element no longer in the page is a leak.
function hooks() {
    const live = window.__watched = new Map();
    for (const C of [IntersectionObserver, ResizeObserver]) {
        const p = C.prototype, observe = p.observe, unobserve = p.unobserve, disconnect = p.disconnect;
        p.observe = function (t, o) { if (!live.has(this)) live.set(this, new Set()); live.get(this).add(t); return observe.call(this, t, o); };
        p.unobserve = function (t) { if (live.has(this)) live.get(this).delete(t); return unobserve.call(this, t); };
        p.disconnect = function () { live.delete(this); return disconnect.call(this); };
    }
}
const STATE = `(() => { const w = [...window.__watched.values()].flatMap((s) => [...s]);
    return { alive: window.alive, page: document.getElementById('main').dataset.page, path: location.pathname, hash: location.hash,
        folding: document.documentElement.hasAttribute('data-ov-folding'), watching: !!(window.OVFold && OVFold.watching), y: Math.round(scrollY), ih: innerHeight,
        blocks: [...document.querySelectorAll('[data-ov-fold]')].map((b) => ({ name: b.dataset.ovFold, open: OVFold.isOpen(b), shown: [...b.children].some((c) => getComputedStyle(c).display !== 'none') })),
        watched: w.length, stale: w.filter((t) => !t.isConnected).length, deepTop: Math.round(document.getElementById('deep').getBoundingClientRect().top),
        foldScripts: [...document.querySelectorAll('script[src*="ov-fold.js"]')].map((s) => s.hasAttribute('data-ov-added')),
        sideways: document.documentElement.scrollWidth > innerWidth }; })()`;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const folded = (s, name) => { const b = s.blocks.find((x) => x.name === name); return !b.open && !b.shown; };
const allOpen = (s) => s.blocks.every((b) => b.open && b.shown);

(async () => {
    const app = express();
    app.use('/shared', serve.handler());
    for (const [p, name] of [['/', 'Home'], ['/a', 'Page A'], ['/b', 'Page B']]) app.get(p, (req, res) => res.type('html').set('Cache-Control', 'no-store').send(page(name)));
    const server = http.createServer(app);
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-boost-fold-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const [width, height] of [[390, 844], [1280, 800]]) {
            const label = `${width} px`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height });
            await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${hooks})()` });
            const state = () => p.evaluate(STATE);
            const ready = () => h.eventually(async () => assert.ok(await p.evaluate('!!(window.OVBoost && OVBoost.controller && document.readyState === "complete")')), { timeout: 5000 });
            // A move boost makes: its load event, or (a full load) whatever the new page says after it.
            const move = async (js) => {
                const swapped = await p.evaluate(`new Promise((done) => { document.addEventListener('ov:boost:load', () => requestAnimationFrame(() => done(true)), { once: true }); setTimeout(() => done(false), 4000); ${js}; })`).catch(() => false);
                if (!swapped) { await p.settle({ maxMs: 5000 }); await ready(); }
                return state();
            };

            await p.goto(`${base}/`, { maxMs: 8000 });
            await ready();
            let s = await state();
            assert.ok(s.folding && s.watching && folded(s, 'three'), `${label}: a fresh visit folds: ${JSON.stringify(s.blocks)}`);
            assert.deepEqual(s.foldScripts, [true], `${label}: the ov-fold.js the fold added is marked as the library's own`);
            await p.evaluate('window.alive = 1');

            // A click in the bar: the same document, and the page swapped in folds again from its top.
            s = await move("document.getElementById('to-a').click()");
            assert.deepEqual([s.alive, s.page, s.path, s.y], [1, 'Page A', '/a', 0], `${label}: a click on a folded page keeps the document`);
            assert.ok(s.folding && s.watching, `${label}: the page swapped in folds and is watched`);
            assert.ok(s.blocks[0].open && folded(s, 'three') && folded(s, 'five'), `${label}: its first screen is open, what is far below folded: ${JSON.stringify(s.blocks)}`);
            assert.equal(s.stale, 0, `${label}: nothing of the old page is watched (${s.stale} of ${s.watched})`);
            assert.ok(!s.sideways, `${label}: no sideways scroll`);

            // Coming near a folded block opens it: read down slowly (a fast scroll looks further ahead).
            await p.evaluate(`new Promise((done) => { const to = document.querySelector('[data-ov-fold=three]').offsetTop - innerHeight * 1.5;
                const t = setInterval(() => { scrollBy(0, 30); if (scrollY >= to) { clearInterval(t); done(); } }, 40); })`);
            await h.eventually(async () => { s = await state(); assert.ok(!folded(s, 'three'), `${label}: a block opens as the reader comes near: ${JSON.stringify(s.blocks)}`); }, { timeout: 3000 });
            assert.ok(folded(s, 'five'), `${label}: and the one far below stays folded`);

            // A link to a part inside a folded block: it opens, and the page goes there.
            await p.evaluate("document.getElementById('in-deep').click()");
            await h.eventually(async () => { s = await state(); assert.ok(s.hash === '#deep' && !folded(s, 'five') && s.deepTop >= -2 && s.deepTop < s.ih, `${label}: #deep is open and on the screen: ${JSON.stringify(s)}`); }, { timeout: 3000 });
            assert.equal(s.alive, 1, `${label}: an in-page link keeps the document`);

            // Back to before the link (the same page), then back to the home page: swapped, open, at the top it was left at.
            await p.evaluate('history.back()');
            await h.eventually(async () => { s = await state(); assert.equal(s.hash, ''); }, { timeout: 3000 });
            s = await move('history.back()');
            assert.deepEqual([s.alive, s.page, s.path], [1, 'Home', '/'], `${label}: back keeps the document`);
            assert.ok(!s.folding && allOpen(s) && s.stale === 0, `${label}: a page come back to is shown open, as a full load does: ${JSON.stringify(s)}`);
            s = await move('history.forward()');
            assert.deepEqual([s.alive, s.page, s.path], [1, 'Page A', '/a'], `${label}: forward keeps the document`);
            assert.ok(!s.folding && allOpen(s) && s.stale === 0, `${label}: and shows the page open`);

            // To another page that folds, then a link to a part of a third: open, and there.
            s = await move("document.getElementById('to-b').click()");
            assert.ok(s.alive === 1 && s.page === 'Page B' && s.folding && s.watching && folded(s, 'five'), `${label}: B swapped in and folded: ${JSON.stringify(s)}`);
            s = await move("document.getElementById('to-a-deep').click()");
            assert.deepEqual([s.alive, s.page, s.hash], [1, 'Page A', '#deep'], `${label}: a link to another page's part keeps the document`);
            assert.ok(!s.folding && allOpen(s) && s.deepTop >= -2 && s.deepTop < s.ih, `${label}: and shows it open, at the part: ${JSON.stringify(s)}`);

            // A visit that did not fold (a reload: ov-fold.js never came): the page a click swaps in folds, and is watched.
            await p.send('Page.reload', {});
            await sleep(300); await p.settle({ maxMs: 5000 }); await ready();
            s = await state();
            assert.ok(!s.folding && !s.watching && s.foldScripts.length === 0, `${label}: a reload folds nothing: ${JSON.stringify(s)}`);
            await p.evaluate('window.alive = 1');
            s = await move("document.getElementById('to-b').click()");
            assert.deepEqual([s.alive, s.page], [1, 'Page B'], `${label}: swapped after a reload`);
            await h.eventually(async () => { s = await state(); assert.ok(s.folding && s.watching && folded(s, 'five') && s.foldScripts.length === 1, `${label}: and folded, watched: ${JSON.stringify(s)}`); }, { timeout: 3000 });

            if (width === 390) {
                // Ten changes in a row do not grow: documents, nodes, listeners, and what is watched.
                const sample = async () => {
                    await p.send('HeapProfiler.collectGarbage'); await p.send('HeapProfiler.collectGarbage');
                    const m = await p.metrics(), st = await state();
                    return { docs: m.Documents, nodes: m.Nodes, listeners: m.JSEventListeners, watched: st.watched, stale: st.stale };
                };
                const go = (id) => move(`document.getElementById('${id}').click()`);
                await go('to-b'); await go('to-a');
                const before = await sample();
                for (let i = 0; i < 5; i++) { await go('to-b'); await go('to-a'); }
                const after = await sample();
                s = await state();
                assert.ok(s.alive === 1 && s.folding && s.watching, `${label}: still the same document, folded and watched: ${JSON.stringify(s)}`);
                assert.equal(after.stale, 0, `${label}: nothing gone is watched`);
                assert.ok(after.docs <= before.docs && after.watched <= before.watched && after.listeners <= before.listeners + 2 && after.nodes <= before.nodes + 60,
                    `${label}: ten changes did not grow: ${JSON.stringify({ before, after })}`);
                console.log(`boost-fold-chrome: ten changes ${JSON.stringify({ before, after })}`);
            }
            const errors = p.state.errors.filter((e) => !/Failed to load resource/.test(e.text));
            assert.deepEqual(errors, [], `${label}: ${JSON.stringify(errors)}`);
            await p.close();
        }
        console.log('boost-fold-chrome: all checks passed');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
