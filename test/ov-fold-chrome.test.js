'use strict';
// What is far below the first screen is drawn when it comes near (ov-fold-first.js and ov-fold.js, docs/fold.md; the source
// of what is right is OpenVibe.Live's home of 12-29). The demo page (docs/fold-demo.html) in real Chrome at 390 (touch),
// 768 and 1280 px:
//   - at the first frame the fold is on, every block on the first screen is open and a block further down is folded;
//   - left alone, what is more than two screens down stays folded, and its fill calls wait (the list says Loading…);
//   - walked down a screen at a time, each block is open and drawn before it comes within a screen, and the waiting fills
//     ran in the order they were first asked, the newest per key (list then count, the list's newest call);
//   - on the next visit each folded block keeps the place it takes open: opening it moves nothing below (3 px), nothing in
//     view shifts, and a hard swipe to the end never shows a folded block.
//   node test/ov-fold-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { start, visit, STATE, FRAMES, sleep, block, allOpen } = require('./helpers/fold-demo');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-fold-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// Before the page's own scripts: the first frame that has every block, the layout shifts, and how far the page below a
// block moves as ov-fold.js opens it.
function recorder() {
    window.shift = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
    const tick = () => {
        if (!document.getElementById('foot')) return requestAnimationFrame(tick);
        const ro = new ResizeObserver(() => {
            ro.disconnect();
            window.firstFrame = { fold: document.documentElement.hasAttribute('data-ov-folding'), ih: innerHeight,
                blocks: [...document.querySelectorAll('[data-ov-fold]')].map((b) => { const r = b.getBoundingClientRect(); return { name: b.dataset.ovFold, open: b.hasAttribute('data-ov-open'),
                    top: r.top, h: r.height, inner: b.firstElementChild ? getComputedStyle(b.firstElementChild).display : '' }; }) };
        });
        ro.observe(document.documentElement);
    };
    requestAnimationFrame(tick);
    window.foldShifts = [];
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
        if (name === 'data-ov-open' && this.dataset && this.dataset.ovFold && !this.hasAttribute('data-ov-open') && window.OVFold && OVFold.watching && document.readyState === 'complete') {
            // From what is just before the block to the footer.
            const b = this, inFlow = (el) => el.getClientRects().length && !/^(fixed|absolute)$/.test(getComputedStyle(el).position);
            const end = () => {
                let p = null;
                for (let el = b; el && el !== document.body && !p; el = el.parentElement) { p = el.previousElementSibling; while (p && !inFlow(p)) p = p.previousElementSibling; }
                return Math.round(document.getElementById('foot').getBoundingClientRect().top - (p ? p.getBoundingClientRect().bottom : -scrollY));
            };
            const was = end();
            b.addEventListener('ov-fold-open', () => requestAnimationFrame(() => window.foldShifts.push([b.dataset.ovFold, end() - was])), { once: true });
        }
        return set.call(this, name, value);
    };
}

(async () => {
    const srv = await start();
    const demo = srv.base + '/fold-demo';
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fold-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    try {
        // Down a screen at a time to the end: what is within a screen is open and drawn; with `strict`, what was more than
        // three screens below is still folded.
        const walk = async (page, label, strict) => {
            let before = null;
            for (let y = 0; ; y += 600) {
                await page.evaluate(`scrollTo({ top: ${y}, behavior: 'instant' })`);
                await sleep(strict ? 400 : 200);   // a reader's pace: a fling looks further ahead
                await page.evaluate(FRAMES);
                const now = await page.evaluate(STATE);
                for (const b of now.blocks.filter((x) => x.h > 0)) {
                    if (b.top < now.y + now.ih * 2 - 1) assert.ok(b.open && b.shown, `${label}: ${b.name} is within a screen at ${now.y} and open`);
                    const was = before && block(before, b.name);
                    if (strict && was && !was.open && was.top > now.y + now.ih * 3) assert.ok(!b.open, `${label}: ${b.name} is far below ${now.y} and folded`);
                }
                before = now;
                if (allOpen(now)) return now;
                assert.ok(y < 20000, `${label}: everything opened on the way down`);
            }
        };
        for (const [width, height] of [[390, 844], [768, 1024], [1280, 800]]) {
            const label = `${width} px`;
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width, height });
            try {
                await page.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + recorder + ')()' });

                // The first frame, and the page left alone.
                const s = await visit(page, demo);
                const first = await page.evaluate('window.firstFrame');
                assert.ok(first && first.fold, `${label}: folded from the first frame: ${JSON.stringify(first)}`);
                for (const b of first.blocks) {
                    if (b.h > 0 && b.top < first.ih) assert.ok(b.open, `${label}: ${b.name} is on the first screen and open at the first frame: ${JSON.stringify(first.blocks)}`);
                    if (b.top > first.ih * 2) assert.ok(!b.open && b.inner === 'none', `${label}: ${b.name}, far down, is folded at the first frame: ${JSON.stringify(b)}`);
                }
                assert.ok(block(first, 'intro').open, `${label}: the first block is open at the first frame`);
                const far = s.blocks.filter((b) => b.top > s.ih * 2.2 && b.h > 0);
                assert.ok(far.length && far.every((b) => !b.open && !b.shown), `${label}: what is more than two screens down stays folded: ${JSON.stringify(s.blocks)}`);
                assert.ok(s.blocks.filter((b) => b.top < s.ih * 2 && b.h > 0).every((b) => b.open && b.shown), `${label}: what is within a screen is open`);
                assert.ok(s.blocks.filter((b) => !b.open && !b.hidden).every((b) => b.h >= 100), `${label}: a folded block keeps a place`);
                assert.ok(!block(s, 'list').open && s.list === 'Loading…' && s.fills.length === 0, `${label}: the list's fills wait while it is folded: ${JSON.stringify(s.fills)}`);
                assert.ok(!s.sideways, `${label}: no sideways scroll`);

                // Walked down; the fills that waited ran in the order first asked, the newest per key.
                const end = await walk(page, label, false);
                assert.deepEqual(end.fills, ['list:3', 'count:3'], `${label}: the list's fills, in the order first asked, the newest per key`);
                assert.ok(!end.sideways, `${label}: no sideways scroll, open`);

                // The next visit keeps the place each block took open. A hard swipe to the end never shows a folded block;
                // walked down again, what is far stays folded until it comes near; opening moves nothing.
                const kept = await visit(page, demo);
                const late = kept.blocks.filter((b) => !b.open && !b.hidden).map((b) => b.name);
                assert.ok(late.length >= 2, `${label}: the next visit is folded too: ${JSON.stringify(kept.blocks)}`);
                await page.evaluate(`(() => { window.emptyFrames = 0; window.stopWatch = false; (function f() {
                    for (const b of document.querySelectorAll('[data-ov-fold]:not([data-ov-open])')) {
                        const r = b.getBoundingClientRect(); if (r.height && r.top < innerHeight && r.bottom > 0) { window.emptyFrames++; break; }
                    }
                    if (!window.stopWatch) requestAnimationFrame(f); })(); })()`);
                await page.send('Input.synthesizeScrollGesture', { x: Math.round(width / 2), y: Math.round(height / 2), yDistance: -Math.round(kept.page * 0.7), speed: 6000, gestureSourceType: width < 700 ? 'touch' : 'mouse' });
                await page.evaluate(FRAMES);
                const flung = await page.evaluate('window.stopWatch = true, window.emptyFrames');
                assert.equal(flung, 0, `${label}: a hard swipe showed a folded block for ${flung} frames`);
                // Again from the top, at a reader's pace (a new visit: the swipe opened what it passed).
                const again = await visit(page, demo);
                const shiftBefore = await page.evaluate('window.shift');
                await walk(page, label, true);
                await sleep(300);
                const shifts = (await page.evaluate('window.foldShifts')).filter(([name]) => late.includes(name));
                assert.ok(shifts.length >= 2 && shifts.every(([, d]) => Math.abs(d) <= 3), `${label}: opening a block moves nothing below it: ${JSON.stringify(shifts)}`);
                const shift = (await page.evaluate('window.shift')) - shiftBefore;
                assert.ok(shift < 0.005, `${label}: nothing in view shifts as blocks open (${shift})`);
                report.push(`${label}: first frame open ${first.blocks.filter((b) => b.open).map((b) => b.name)}; kept places, ${again.blocks.filter((b) => !b.open && !b.hidden).length} folded, shifts ${JSON.stringify(shifts)}, swipe ${flung} empty frames`);
            } finally { await page.close(); await ctx.dispose(); }
        }
    } finally {
        await browser.close();
        srv.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(report.join('\n'));
    console.log('ov-fold-chrome: first screen open at the first paint, the rest folded until near, places kept, no shift, a swipe meets no folded block (390, 768, 1280 px)');
})().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
