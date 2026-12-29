'use strict';
// When ov-fold opens everything at once, when it never folds, and the repairs to Live's home-fold.js (docs/fold.md), on the
// demo page (docs/fold-demo.html) in real Chrome:
//   - at 390 (touch) and 1280 px: an #anchor inside the page, a link to one, Tab, Ctrl+F and End open everything; focus that
//     moves with no pointer does too from the first moment (Live waited a second); focus after a pointer press does not;
//   - early-tab-before-watcher: with ov-fold.js still on its way (held), two Tabs from a fresh page open the folded block
//     before focus moves, so the second Tab lands on the link inside it, not on the footer's; ov-fold.js already there is the control;
//   - a visit opened on an #anchor, a reload, back, printing, no scripts, or ov-fold.js that never comes: nothing folded;
//     a root named for another path folds nothing here;
//   - still for 10 s after load, the rest opens in the page's order, one at a time; scrolling again stops that;
//   - a height measured at 1280 px before a resize to 390 is kept under 1280, not under 390.
//   node test/ov-fold-open-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { start, visit, STATE, FRAMES, sleep, allShown, allOpen, DEMO } = require('./helpers/fold-demo');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-fold-open-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// ?focus=1: the page moves focus to a button as soon as ov-fold.js watches, with no pointer (a screen reader's move).
function hooks() {
    window.foldOrder = [];
    new MutationObserver((ms) => ms.forEach((m) => { if (m.target.dataset && m.target.dataset.ovFold && m.target.hasAttribute('data-ov-open')) window.foldOrder.push(m.target.dataset.ovFold); }))
        .observe(document, { subtree: true, attributes: true, attributeFilter: ['data-ov-open'] });
    if (/focus=1/.test(location.search)) {
        const t = setInterval(() => {
            if (!window.OVFold || !OVFold.watching || document.readyState === 'loading') return;
            clearInterval(t);
            setTimeout(() => { window.focusAt = Math.round(performance.now()); document.getElementById('hero-btn').focus(); }, 30);
        }, 5);
    }
}
const key = (page, k, code, vk, modifiers = 0) => page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers })
    .then(() => page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers }));
// A page with a link in the hero, one inside a folded block far down, and one in the footer.
const TABS = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Early Tab</title><link rel="icon" href="data:,">
<style>body { margin: 0; font: 16px/1.5 sans-serif; } .spacer { height: 5000px; }</style><script src="/shared/ov-fold-first.js"></script></head><body>
<a id="top" href="/other">Top</a><main data-ov-fold-root><div class="spacer"></div><section data-ov-fold="far"><h2>Far</h2><a id="inside" href="/other">Inside</a></section></main>
<footer><a id="foot" href="/other">Footer</a></footer></body></html>`;
const folded = (s) => s.blocks.some((b) => !b.open && !b.hidden);

(async () => {
    const srv = await start();
    const demo = srv.base + '/fold-demo';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fold-open-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    try {
        for (const [width, height] of [[390, 844], [1280, 800]]) {
            const label = `${width} px`;
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width, height });
            try {
                await page.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + hooks + ')()' });
                const s = await visit(page, demo);
                assert.ok(s.fold && folded(s), `${label}: folded at first: ${JSON.stringify(s.blocks)}`);
                await page.evaluate("location.hash = '#notes'");
                await h.eventually(async () => assert.ok(allOpen(await page.evaluate(STATE)), `${label}: a jump to an anchor opens everything`), { timeout: 3000 });
                await h.eventually(async () => assert.ok(await page.evaluate("Math.abs(document.getElementById('notes').getBoundingClientRect().top) < 80"), `${label}: and the page is at the anchor`), { timeout: 3000 });

                assert.ok(folded(await visit(page, demo)), `${label}: folded again`);
                await page.evaluate("document.getElementById('to-notes').click()");
                assert.ok(allOpen(await page.evaluate(STATE)), `${label}: a link to an anchor in the page opens everything`);

                const anchored = await visit(page, demo + '#notes');
                assert.ok(!anchored.fold && allShown(anchored), `${label}: a visit opened on an anchor is not folded`);

                for (const [name, k, code, vk, mod] of [['Tab', 'Tab', 'Tab', 9, 0], ['Ctrl+F', 'f', 'KeyF', 70, 2], ['End', 'End', 'End', 35, 0]]) {
                    assert.ok(folded(await visit(page, demo)), `${label}: folded before ${name}`);
                    await key(page, k, code, vk, mod);
                    await page.evaluate(FRAMES);
                    assert.ok(allOpen(await page.evaluate(STATE)), `${label}: ${name} opens everything`);
                }

                // Focus with no pointer, from the first moment.
                const f = await visit(page, demo + '?focus=1');
                const at = await page.evaluate('window.focusAt');
                assert.ok(at > 0 && allOpen(f), `${label}: focus with no pointer at ${at} ms opens everything`);
                report.push(`${label}: anchor, link, Tab, Ctrl+F, End open all; focus with no pointer at ${at} ms opens all`);

                // Focus after a pointer press is the reader's own tap: nothing more opens.
                if (width >= 700) {
                    assert.ok(folded(await visit(page, demo)), `${label}: folded before the press`);
                    const r = await page.evaluate("(() => { const r = document.getElementById('hero-btn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
                    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
                    await page.evaluate(FRAMES);
                    assert.equal(await page.evaluate("document.activeElement.id"), 'hero-btn', `${label}: the press focused the button`);
                    assert.ok(folded(await page.evaluate(STATE)), `${label}: focus after a pointer press leaves the far blocks folded`);
                }

                if (width === 1280) {
                    // A height measured before a resize is kept under the width it was measured at.
                    await page.evaluate(`localStorage.removeItem('ov_fold')`);
                    await visit(page, demo);
                    await page.evaluate("document.querySelector('[data-ov-fold=notes]').scrollIntoView()");
                    await h.eventually(async () => assert.ok(await page.evaluate("document.querySelector('[data-ov-fold=notes]').hasAttribute('data-ov-open')"), 'notes opened'), { timeout: 3000 });
                    await sleep(300);
                    const wide = await page.evaluate("Math.round(document.querySelector('[data-ov-fold=notes]').getBoundingClientRect().height)");
                    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
                    await sleep(400);
                    const narrow = await page.evaluate("Math.round(document.querySelector('[data-ov-fold=notes]').getBoundingClientRect().height)");
                    await page.send('Page.navigate', { url: srv.base + '/other' });
                    await sleep(500);
                    const kept = await page.evaluate(`JSON.parse(localStorage.getItem('ov_fold') || '{}')['/fold-demo']`);
                    assert.ok(kept && kept.w1280 && kept.w1280.notes && Math.abs(kept.w1280.notes[0] - wide) <= 1, `${label}: the notes' height measured at 1280 is kept under 1280: ${JSON.stringify(kept)}`);
                    assert.ok(!(kept.w390 && kept.w390.notes) || Math.abs(kept.w390.notes[0] - narrow) <= 1, `${label}: and not under 390 (${wide} px wide, ${narrow} px narrow): ${JSON.stringify(kept)}`);
                    report.push(`${label}: notes ${wide} px measured at 1280, kept under 1280 after a resize to 390 (${narrow} px there)`);
                }
            } finally { await page.close(); await ctx.dispose(); }
        }

        // early-tab-before-watcher: ov-fold.js is held back (as a slow connection or a late helper would) while two Tabs go
        // to a fresh page; the control lets it through first.
        for (const hold of [true, false]) {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width: 390, height: 844 });
            const held = [];
            try {
                srv.set(TABS);
                page.on('Fetch.requestPaused', (e) => { if (hold) held.push(e); else page.send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {}); });
                await page.send('Fetch.enable', { patterns: [{ urlPattern: '*/shared/ov-fold.js*', requestStage: 'Request' }] });
                await page.send('Page.navigate', { url: demo });
                await h.eventually(async () => assert.ok(await page.evaluate("document.readyState !== 'loading' && document.documentElement.hasAttribute('data-ov-folding')"), 'the page is read and folded'), { timeout: 5000 });
                if (hold) await h.eventually(async () => assert.equal(held.length, 1, 'ov-fold.js is asked for and held'), { timeout: 5000 });
                else await h.eventually(async () => assert.ok(await page.evaluate('OVFold.watching'), 'ov-fold.js came: the control'), { timeout: 5000 });
                assert.equal(await page.evaluate('OVFold.watching'), !hold, `the watcher is ${hold ? 'not here yet' : 'here'}`);
                assert.ok(!(await page.evaluate("document.querySelector('[data-ov-fold=far]').hasAttribute('data-ov-open')")), 'the block is folded before any key');
                await key(page, 'Tab', 'Tab', 9);
                await key(page, 'Tab', 'Tab', 9);
                await page.evaluate(FRAMES);
                assert.equal(await page.evaluate('document.activeElement && document.activeElement.id'), 'inside', `${hold ? 'early' : 'ready'}: the second Tab lands on the link in the block, not the footer's`);
                assert.ok(await page.evaluate("document.querySelector('[data-ov-fold=far]').hasAttribute('data-ov-open')"), 'the block opened');
                report.push(`${hold ? 'early Tab, ov-fold.js held' : 'ready helper'}: two Tabs reach the link inside the folded block`);
            } finally {
                for (const e of held) await page.send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {});
                await page.close(); await ctx.dispose();
            }
        }

        const ctx = await browser.newContext();
        const page = await h.openPage(browser, ctx, { width: 390, height: 844 });
        try {
            await page.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + hooks + ')()' });
            // Never folded: a reload, back, printing.
            assert.ok(folded(await visit(page, demo)), '390 px: folded at first');
            await page.send('Page.reload', {});
            await sleep(1200);
            const reloaded = await page.evaluate(STATE);
            assert.ok(!reloaded.fold && allShown(reloaded), '390 px: a reload is not folded');
            assert.ok(folded(await visit(page, demo)), '390 px: folded again');
            await page.send('Page.navigate', { url: srv.base + '/other' });
            await sleep(500);
            await page.evaluate('history.back()');
            await sleep(1200);
            const back = await page.evaluate(STATE);
            assert.ok(/\/fold-demo$/.test(await page.evaluate('location.pathname')) && allShown(back), '390 px: back to the page, nothing is folded');
            assert.ok(folded(await visit(page, demo)), '390 px: folded before printing');
            await page.send('Emulation.setEmulatedMedia', { media: 'print' });
            assert.ok(allShown(await page.evaluate(STATE)), '390 px: printed, every block shows');
            await page.send('Emulation.setEmulatedMedia', { media: '' });

            // A root named for another path: nothing folds on this one; on its own path it does.
            srv.set(DEMO.replace('<main data-ov-fold-root>', '<main data-ov-fold-root="/fold-demo">'));
            const elsewhere = await visit(page, demo + '/elsewhere');
            assert.ok(allShown(elsewhere) && elsewhere.fills.length === 3, '390 px: a root for another path folds nothing here');
            assert.ok(folded(await visit(page, demo)), '390 px: and folds on its own path');
            srv.set(null);

            // Still for 10 s after load: everything opens, in the page's order, one at a time.
            const still = await visit(page, demo);
            assert.ok(folded(still), '390 px: folded before the still time');
            const before = await page.evaluate('window.foldOrder.length');
            await sleep(8000);
            assert.ok(folded(await page.evaluate(STATE)), '390 px: still folded before 10 s');
            await h.eventually(async () => assert.ok(allOpen(await page.evaluate(STATE)), '390 px: still for 10 s, everything opens'), { timeout: 5000 });
            const order = (await page.evaluate('window.foldOrder')).slice(before), names = still.blocks.map((b) => b.name);
            assert.ok(order.length >= 2, `390 px: the idle moments opened what was folded: ${order}`);
            assert.deepEqual(order, [...order].sort((a, b) => names.indexOf(a) - names.indexOf(b)), '390 px: in the page\'s order');
            report.push(`390 px: still 10 s, opened ${order.join(', ')}`);

            // Scrolling again stops the idle opening: the first block it opens moves the page a little, and what is far
            // stays folded until the page is still again.
            await visit(page, demo);
            await page.evaluate(`new Promise((ok) => setTimeout(ok, 7000)).then(() => { new MutationObserver((ms, mo) => { mo.disconnect(); scrollBy(0, 30); window.movedAt = performance.now(); })
                .observe(document.querySelector('main'), { subtree: true, attributes: true, attributeFilter: ['data-ov-open'] }); })`);
            await h.eventually(async () => assert.ok(await page.evaluate('!!window.movedAt'), 'the idle opening began'), { timeout: 6000 });
            await sleep(1500);
            const paused = await page.evaluate(STATE);
            assert.ok(paused.blocks.some((b) => !b.open && b.top > paused.y + paused.ih * 2), `390 px: a scroll stops the idle opening: ${JSON.stringify(paused.blocks.map((b) => [b.name, b.open]))}`);

            // ov-fold.js never comes: nothing stays folded, and the fills that waited ran.
            await page.send('Network.setBlockedURLs', { urls: ['*/ov-fold.js*'] });
            const lost = await visit(page, demo);
            assert.ok(!lost.fold && allShown(lost) && /Three/.test(lost.list), `390 px: without ov-fold.js every block shows: ${JSON.stringify(lost)}`);
            await page.send('Network.setBlockedURLs', { urls: [] });

            // No scripts: nothing is folded.
            await page.send('Emulation.setScriptExecutionDisabled', { value: true });
            await page.send('Page.navigate', { url: demo });
            await sleep(1500);
            const plain = (await page.send('Runtime.evaluate', { expression: STATE, returnByValue: true })).result.value;
            assert.ok(!plain.fold && plain.blocks.length === 7 && allShown(plain), '390 px: without scripts every block shows: ' + JSON.stringify(plain.blocks));
            await page.send('Emulation.setScriptExecutionDisabled', { value: false });
        } finally { await page.close(); await ctx.dispose(); }
    } finally {
        await browser.close();
        srv.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(report.join('\n'));
    console.log('ov-fold-open-chrome: anchor, link, Tab, Ctrl+F, End and focus open all; reload, back, print, no scripts, a lost ov-fold.js fold nothing; 10 s still opens in order and a scroll stops it; heights kept under their own width');
})().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
