'use strict';
// The place a folded block keeps (ov-fold-first.js, ov-fold.js; docs/fold.md), in real Chrome, with no fixed waits:
//   - resized while folded: a block still folded takes the place kept for the width now (390 px kept 900, 1280 px kept
//     300: 300 at 1280 before it opens, not 900 and then a 600 px jump); a resize that keeps the width changes nothing;
//   - a first child's negative margin that collapses through a block's edge (-24px at the top, -16px at the bottom) is kept
//     as the block's own, so the folded block meets its neighbours where the open one does and opening it moves nothing
//     below; a block with no margins of its own is the control;
//   - margins that do not collapse (noncollapsing-margins): a child's margin inside a flex item, or at the bottom of a parent
//     with a height of its own, stays inside the block: it is not added to the place kept, so opening moves nothing below;
//     an ordinary block and a zero-margin block are the controls (an ordinary block's margins still are kept);
//   - a page with no block to fold ends the fold once it is read: no data-ov-folding, no sheet, and ov-fold.js never asked.
//   node test/ov-fold-place-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { start, FRAMES } = require('./helpers/fold-demo');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-fold-place-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const head = (css) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fold places</title><link rel="icon" href="data:,"><style>body { margin: 0; font: 16px/1.5 sans-serif; } section { margin: 0; } ${css}</style>
<script src="/shared/ov-fold-first.js"></script></head><body>`;
const RESIZE = head('.spacer { height: 5000px; }') + `<main data-ov-fold-root><div class="spacer"></div>
<section data-ov-fold="far"><div style="height: 200px">Far</div></section></main><p id="after">After</p></body></html>`;
const MARGINS = head(`.spacer { height: 5000px; margin-bottom: 32px; } .gap { height: 40px; margin: 32px 0; }
.neg > h2 { margin: -24px 0 0; } .neg > p { margin: 0 0 -16px; } .zero > h2, .zero > p { margin: 0; }`) + `<main data-ov-fold-root>
<div class="spacer"></div><section data-ov-fold="neg" class="neg" id="neg"><h2>Pulled up</h2><p>Words.</p></section><div class="gap" id="mid"></div>
<section data-ov-fold="zero" class="zero" id="zero"><h2>Plain</h2><p>Words.</p></section><div class="gap" id="after"></div></main></body></html>`;
const PLAIN = '.spacer { height: 5000px; margin-bottom: 32px; } .gap { height: 40px; }';
const flexed = (inner) => head(PLAIN + ' .col { display: flex; flex-direction: column; } .col > .spacer { flex: none; }') + `<main class="col" data-ov-fold-root><div class="spacer"></div>${inner}</main><div class="gap" id="after"></div></body></html>`;
const blocked = (inner) => head(PLAIN) + `<main data-ov-fold-root><div class="spacer"></div>${inner}</main><div class="gap" id="after"></div></body></html>`;
// A flex item: its child's top margin (24px) stays inside it.
const FLEX = flexed('<section data-ov-fold="flex"><h2 style="margin: 24px 0 0">Inside a flex item</h2><p>Words.</p></section>');
// A parent with a height of its own: its last child's bottom margin (24px) stays inside it (the child is 100px, the parent 150px).
const FIXED = blocked('<section data-ov-fold="fixed" style="height: 150px"><div style="height: 100px; margin-bottom: 24px">Child</div></section>');
// Controls: an ordinary block whose child margins collapse through it (24px at the top and the bottom), and a block with none.
const ORDINARY = blocked('<section data-ov-fold="plain"><h2 style="margin: 24px 0 0">Ordinary</h2><p style="margin: 0 0 24px">Words.</p></section>');
const NONE = head('') + '<main><h1>Nothing folds here</h1><p>A page with the head line and no block.</p></main></body></html>';

/** A fresh visit to url, from another page of the same origin, until its load event is done. */
async function go(page, url) {
    await page.send('Page.navigate', { url });
    await h.eventually(async () => assert.ok(await page.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`), `${url} loaded`), { timeout: 10000 });
    await page.evaluate(FRAMES);
}
const at = (id) => `Math.round(document.getElementById('${id}').getBoundingClientRect().top + scrollY)`;
const fold = (name) => `(() => { const b = document.querySelector('[data-ov-fold=${name}]'); return { open: b.hasAttribute('data-ov-open'), h: Math.round(b.getBoundingClientRect().height) }; })()`;

(async () => {
    const srv = await start();
    const demo = srv.base + '/fold-demo', other = srv.base + '/other';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fold-place-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    try {
        // resize-folded-uses-current-width, with unchanged-width as the control.
        {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width: 390, height: 844 });
            try {
                srv.set(RESIZE);
                await go(page, other);
                await page.evaluate(`localStorage.setItem('ov_fold', JSON.stringify({ '/fold-demo': { w390: { far: [900, 0, 0] }, w1280: { far: [300, 0, 0] } } }))`);
                await go(page, demo);
                assert.ok(await page.evaluate('OVFold.watching && document.documentElement.hasAttribute("data-ov-folding")'), 'the page folds');
                assert.deepEqual(await page.evaluate(fold('far')), { open: false, h: 900 }, '390 px: the place kept at 390');
                await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 700, deviceScaleFactor: 1, mobile: true });
                await h.eventually(async () => assert.equal(await page.evaluate('innerHeight'), 700), { timeout: 3000 });
                await page.evaluate(FRAMES);
                assert.deepEqual(await page.evaluate(fold('far')), { open: false, h: 900 }, 'unchanged width: still the place kept at 390');
                await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
                await h.eventually(async () => assert.equal(await page.evaluate('innerWidth'), 1280), { timeout: 3000 });
                await h.eventually(async () => assert.deepEqual(await page.evaluate(fold('far')), { open: false, h: 300 }, 'resized to 1280 while folded: the place kept at 1280, before it opens'), { timeout: 3000 });
                await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
                await h.eventually(async () => assert.deepEqual(await page.evaluate(fold('far')), { open: false, h: 900 }, 'and back at 390: the place kept at 390'), { timeout: 3000 });
                report.push('resize while folded: 900 px at 390, 900 px at 390x700, 300 px at 1280, 900 px back at 390, all before opening');
            } finally { await page.close(); await ctx.dispose(); }
        }

        // negative-collapsed-margin, with zero-margin as the control.
        {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width: 390, height: 844 });
            try {
                srv.set(MARGINS);
                await go(page, other);
                await page.evaluate(`localStorage.removeItem('ov_fold')`);
                await go(page, demo);
                assert.ok(!(await page.evaluate(fold('neg'))).open && !(await page.evaluate(fold('zero'))).open, 'both blocks are folded at first');
                await page.evaluate("document.getElementById('after').scrollIntoView()");
                await h.eventually(async () => assert.ok((await page.evaluate(fold('neg'))).open && (await page.evaluate(fold('zero'))).open, 'both open near'), { timeout: 3000 });
                await page.evaluate(FRAMES);
                const open = await page.evaluate(`({ neg: ${at('neg')}, mid: ${at('mid')}, zero: ${at('zero')}, after: ${at('after')} })`);
                await go(page, other);
                const kept = await page.evaluate(`JSON.parse(localStorage.getItem('ov_fold') || '{}')['/fold-demo']`);
                assert.ok(kept && kept.w390 && kept.w390.neg && kept.w390.zero, `the places are kept: ${JSON.stringify(kept)}`);
                assert.deepEqual(kept.w390.neg.slice(1), [-24, -16], `the negative margins that collapse through the block are kept: ${JSON.stringify(kept.w390)}`);
                assert.deepEqual(kept.w390.zero.slice(1), [0, 0], `a block with no margins keeps none: ${JSON.stringify(kept.w390)}`);

                await go(page, demo);
                assert.ok(!(await page.evaluate(fold('neg'))).open && !(await page.evaluate(fold('zero'))).open, 'the next visit folds both');
                const folded = await page.evaluate(`({ neg: ${at('neg')}, mid: ${at('mid')}, zero: ${at('zero')}, after: ${at('after')} })`);
                await page.evaluate('OVFold.openAll()');
                await page.evaluate(FRAMES);
                const reopened = await page.evaluate(`({ neg: ${at('neg')}, mid: ${at('mid')}, zero: ${at('zero')}, after: ${at('after')} })`);
                assert.ok(Math.abs((folded.after - folded.mid) - (reopened.after - reopened.mid)) <= 1, `zero margins: opening moves nothing below (${JSON.stringify({ folded, reopened })})`);
                for (const k of ['neg', 'mid', 'zero', 'after']) {
                    assert.ok(Math.abs(folded[k] - open[k]) <= 1, `${k}: folded where it is open (${JSON.stringify({ folded, open })})`);
                    assert.ok(Math.abs(reopened[k] - folded[k]) <= 1, `${k}: opening moves nothing (${JSON.stringify({ folded, reopened })})`);
                }
                report.push(`margins: neg kept ${JSON.stringify(kept.w390.neg)}, zero ${JSON.stringify(kept.w390.zero)}; folded ${JSON.stringify(folded)}, open ${JSON.stringify(reopened)}`);
            } finally { await page.close(); await ctx.dispose(); }
        }

        // noncollapsing-margins, with an ordinary block as the control: the places kept count only margins that collapse, so
        // the folded block and the open one leave the same room, and what follows does not move when it opens.
        {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width: 390, height: 844 });
            const room = (name) => `(() => { const b = document.querySelector('[data-ov-fold=${name}]'); return { open: b.hasAttribute('data-ov-open'), after: ${at('after')} }; })()`;
            try {
                for (const [name, html, keep] of [['flex', FLEX, [0, 0]], ['fixed', FIXED, [0, 0]], ['plain', ORDINARY, [24, 24]]]) {
                    srv.set(html);
                    await go(page, other);
                    await page.evaluate(`localStorage.removeItem('ov_fold')`);
                    await go(page, demo);
                    assert.ok(!(await page.evaluate(room(name))).open, `${name}: folded at first`);
                    await page.evaluate("document.getElementById('after').scrollIntoView()");
                    await h.eventually(async () => assert.ok((await page.evaluate(room(name))).open, `${name}: open near`), { timeout: 3000 });
                    await page.evaluate(FRAMES);
                    const open = await page.evaluate(room(name));
                    await go(page, other);
                    const kept = await page.evaluate(`JSON.parse(localStorage.getItem('ov_fold') || '{}')['/fold-demo']`);
                    assert.ok(kept && kept.w390 && kept.w390[name], `${name}: the place is kept: ${JSON.stringify(kept)}`);
                    assert.deepEqual(kept.w390[name].slice(1), keep, `${name}: the margins kept are the ones that collapse: ${JSON.stringify(kept.w390)}`);
                    await go(page, demo);
                    const folded = await page.evaluate(room(name));
                    assert.ok(!folded.open, `${name}: the next visit folds it`);
                    await page.evaluate('OVFold.openAll()');
                    await page.evaluate(FRAMES);
                    const reopened = await page.evaluate(room(name));
                    assert.ok(Math.abs(folded.after - open.after) <= 1, `${name}: what follows is where it is when open (${folded.after} folded, ${open.after} open)`);
                    assert.ok(Math.abs(reopened.after - folded.after) <= 1, `${name}: opening moves nothing below (${folded.after} to ${reopened.after})`);
                    report.push(`${name}: kept ${JSON.stringify(kept.w390[name])}, what follows at ${folded.after} folded, ${reopened.after} open`);
                }
            } finally { await page.close(); await ctx.dispose(); }
        }

        // A page with no block: the fold ends once the page is read, and ov-fold.js is never asked for.
        {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width: 390, height: 844 });
            try {
                srv.set(NONE);
                await go(page, other);
                page.state.urls.length = 0;
                await go(page, demo);
                const s = await page.evaluate(`({ folding: document.documentElement.hasAttribute('data-ov-folding'), ovfold: !!window.OVFold, watching: !!(window.OVFold && OVFold.watching),
                    script: !!document.querySelector('script[src*="ov-fold.js"]'), sheets: document.adoptedStyleSheets.length,
                    later: OVFold.later(document.body, 'k', function () { return 7; })(), open: OVFold.isOpen(document.body) })`);
                assert.deepEqual(s, { folding: false, ovfold: true, watching: false, script: false, sheets: 0, later: 7, open: true }, 'no block: nothing folds and nothing more loads');
                assert.ok(!page.state.urls.some((u) => /\/ov-fold\.js/.test(u)), `ov-fold.js is never asked for: ${page.state.urls.join(' ')}`);
                assert.ok(page.state.urls.some((u) => /\/ov-fold-first\.js/.test(u)), 'the head piece was loaded');
                report.push('no block: no fold, no sheet, ov-fold.js not asked for; OVFold calls straight through');
            } finally { await page.close(); await ctx.dispose(); }
        }
    } finally {
        await browser.close();
        srv.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(report.join('\n'));
    console.log('ov-fold-place-chrome: the place kept follows a resize while folded, negative collapsed margins are kept, a page with no block loads nothing more');
})().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
