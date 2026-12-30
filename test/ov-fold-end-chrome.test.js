'use strict';
// The end of a folded page is the end (docs/fold.md, 12-30). On the real homes at 1280 px, End stopped 72 to 160 px short:
// the "What shipped" strip, on the screen above a short footer, drew its feed after the jump. Here, a page shell.page
// builds with the shared footer and several folded blocks, the last one drawing more rows a moment after it opens (as the
// strip does), in real Chrome at 390 (touch), 768, 1280 and 1920 px, each a fresh visit with nothing kept:
//   - End, Ctrl+End, a drag of the scroll bar to the bottom (where the page has one: not on a phone), scrollTo the end and
//     a link to the last section (#ov-footer) each end at the end, after everything took its real size;
//   - a slow scroll down to the end is not pulled down when the page grows below it;
//   - a reader in the middle is not moved by a pixel when the page grows below and above.
//   - the hold ends 10 s after the jump however often the page grows (a clock set by the test), 3 s after the last growth, and at the reader's wheel;
//   node test/ov-fold-end-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const h = require('../browser-harness');
const serve = require('../serve');
const shell = require('../shell');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-fold-end-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const NAVBAR = { service: 'wiki', countViews: false, notifications: false, wallet: false, messages: false, presence: false, dock: false,
    releaseWatch: false, networkLinks: false, speculate: false, appBar: false };
const FOOTER = { service: 'wiki', variant: 'full', updates: '/updates', pulse: false, structuredData: false };
const WORDS = 'A part far below the first screen, drawn when somebody comes near it, with lines that wrap at every width. ';
const part = (n) => `<section data-ov-fold="part-${n}" id="part-${n}"><h2>Part ${n}</h2>${Array.from({ length: 6 }, () => `<p>${WORDS.repeat(5)}</p>`).join('')}</section>`;
// The last part draws six more rows a moment after it opens, as the strip draws its feed (?late=never: when the test says).
const LATE = `<script>(function () { var last = document.getElementById('last'), late = new URLSearchParams(location.search).get('late');
    window.drawFeed = function () { if (window.fed) return; window.fed = true; var ul = document.getElementById('feed');
        for (var i = 0; i < 6; i++) { var li = document.createElement('li'); li.style.height = '28px'; li.textContent = 'A row drawn late'; ul.appendChild(li); } };
    last.addEventListener('ov-fold-open', function () { if (late !== 'never') setTimeout(window.drawFeed, 400); }); })();</script>`;
const BODY = `<main id="main" data-ov-fold-root><h1>The end of a page</h1><p><a id="to-end" href="#ov-footer">To the end</a></p>
    <div style="height: 900px"><p>The first screen.</p></div>${[1, 2, 3, 4, 5].map(part).join('')}
    <section data-ov-fold="news" id="last" style="--ov-fold-guess: 120px"><h2>What is new</h2><ul id="feed"><li style="height: 28px">One row</li></ul></section></main>${LATE}`;

async function server() {
    const app = express();
    app.use('/shared', serve.handler());
    const html = shell.page({ name: 'wiki', title: 'The end', description: 'End takes you to the end.', navbar: NAVBAR, footer: FOOTER, body: BODY });
    app.get('/end', (req, res) => res.type('html').set('Cache-Control', 'no-store').send(html));
    const srv = http.createServer(app);
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    return { base: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const STATE = `(() => { const s = document.scrollingElement, f = document.getElementById('ov-footer');
    return { left: Math.round(s.scrollHeight - s.clientHeight - s.scrollTop), y: s.scrollTop, fed: !!window.fed, folded: OVFold.blocks().filter((b) => !OVFold.isOpen(b)).length,
        footer: Math.round(f.getBoundingClientRect().height), footerTop: Math.round(f.getBoundingClientRect().top), bar: innerWidth - s.clientWidth, sideways: s.scrollWidth > s.clientWidth }; })()`;

(async () => {
    const srv = await server();
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fold-end-')) });
    const report = [];
    let visit = 0;
    try {
        for (const [width, height] of [[390, 844], [768, 1024], [1280, 860], [1920, 1080]]) {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width, height, block: ['*://openvibe.network/*', '*://*.openvibe.network/*', '*://openvibe.report/*'] });
            // A fresh visit with no place kept: every folded block takes its guess.
            const fresh = async (late) => {
                const url = `${srv.base}/end?visit=${++visit}${late ? '&late=never' : ''}`;
                await page.evaluate('try { localStorage.clear(); } catch (e) {}').catch(() => {});
                await page.send('Page.navigate', { url });
                await h.eventually(async () => assert.ok(await page.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && !!OVFold.watching`)), { timeout: 15000 });
                await page.evaluate('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))');
                const s = await page.evaluate(STATE);
                assert.ok(s.folded >= 4, `${width}: a fresh visit folds the parts and the footer (${s.folded} folded)`);
                return s;
            };
            const key = async (k, code, vk, modifiers = 0) => {
                await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
                await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
            };
            const WAYS = {
                'End': () => key('End', 'End', 35),
                'Ctrl+End': () => key('End', 'End', 35, 2),
                'a drag of the scroll bar to the bottom': async (s) => {
                    const x = width - Math.ceil(s.bar / 2);
                    let y = 40;
                    await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
                    await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
                    for (let i = 1; i <= 12; i++) {
                        y = 40 + Math.round((height + 200) * i / 12);
                        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
                        await sleep(16);
                    }
                    await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
                },
                'scrollTo the end': () => page.evaluate('scrollTo(0, document.scrollingElement.scrollHeight)'),
                'a link to the last #section': () => page.evaluate(`document.getElementById('to-end').click()`),
            };
            try {
                const ends = [];
                for (const [name, way] of Object.entries(WAYS)) {
                    let s = await fresh(false);
                    if (/scroll bar/.test(name) && !s.bar) { ends.push(`${name}: no bar`); continue; }   // a phone's bar floats and is not dragged
                    assert.ok(!s.sideways, `${width}: no sideways scroll`);
                    await way(s);
                    await h.eventually(async () => assert.ok((await page.evaluate(STATE)).fed, `${width}, ${name}: the last part drew its late rows`), { timeout: 5000 });
                    await sleep(500);
                    s = await page.evaluate(STATE);
                    // A footer taller than the screen is gone to at its top, and stays there.
                    if (/link/.test(name) && s.footer > height) assert.ok(Math.abs(s.footerTop) <= 1, `${width}, ${name}: the footer's top stays at the top (${s.footerTop})`);
                    else assert.ok(s.left <= 1, `${width}, ${name}: at the end once everything took its real size (${s.left} px left below, the footer ${s.footer} px)`);
                    ends.push(`${name}: ${s.left}`);
                }
                // A slow scroll down to the end: the rows drawn below it later do not pull it down.
                let s = await fresh(true);
                await page.evaluate(`scrollTo(0, document.scrollingElement.scrollHeight - innerHeight * 1.5)`);
                await sleep(700);
                for (let i = 0; i < 60 && (await page.evaluate(STATE)).left > 1; i++) {
                    await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(width / 2), y: Math.round(height / 2), deltaX: 0, deltaY: 100 });
                    await sleep(150);
                }
                await sleep(400);
                s = await page.evaluate(STATE);
                assert.ok(s.left <= 1, `${width}: the slow scroll came to the end (${s.left} left)`);
                await page.evaluate('drawFeed()');
                await sleep(500);
                const slow = await page.evaluate(STATE);
                assert.equal(slow.y, s.y, `${width}: a slow scroll at the end is not pulled down (${s.y} → ${slow.y})`);
                // A reader in the middle: rows drawn below and a part growing above move nothing on the screen.
                await fresh(true);
                await page.evaluate(`document.getElementById('part-3').scrollIntoView()`);
                await sleep(800);
                const at = `(() => { const r = document.querySelector('#part-3 p:nth-of-type(2)').getBoundingClientRect(); return Math.round(r.top * 100) / 100; })()`;
                const top = await page.evaluate(at), y0 = (await page.evaluate(STATE)).y;
                await page.evaluate(`drawFeed(); document.querySelector('#part-2 h2').insertAdjacentHTML('afterend', '<p style="height: 90px">Grown above.</p>')`);
                await sleep(500);
                assert.equal(await page.evaluate(at), top, `${width}: a reader in the middle is not moved by a pixel`);
                report.push(`${width}: px left below at the end: ${ends.join(', ')}; a slow scroll stays at ${slow.y}; the middle stays (scrolled ${y0} → ${(await page.evaluate(STATE)).y} by anchoring)`);
            } finally { await page.close(); await ctx.dispose(); }
        }
    // The hold has a deadline of its own, 10 s from the jump, that following the page does not move (the page's own scroll
    // to the end is not a new jump). The clock is the page's own performance.now, set by the test: no waiting, no timing luck.
    //   - 900 px more every 2 s after a fast jump at t=1000 s: followed up to 10999, left alone from 11000 (1000 + 10 s);
    //   - the same with 100 px; one growth 2999 / 3000 / 3001 ms after the jump: followed only while the page is not quiet 3 s;
    //   - the reader's wheel after the jump: nothing is followed.
    const clockSrc = `(() => { const real = performance.now.bind(performance); window.__clock = null; performance.now = () => window.__clock === null ? real() : window.__clock; })()`;
    const BASE = 1e6;
    {
        const ctx = await browser.newContext();
        const page = await h.openPage(browser, ctx, { width: 1280, height: 860, block: ['*://openvibe.network/*', '*://*.openvibe.network/*', '*://openvibe.report/*'] });
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: clockSrc });
        const frames = () => page.evaluate('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(ok))))');
        const left = async () => (await page.evaluate(STATE)).left;
        // A fresh page, jumped to the end in one step at BASE + 1000 and everything open there.
        const jumped = async () => {
            const url = `${srv.base}/end?visit=${++visit}&late=never`;
            await page.send('Page.navigate', { url });
            await h.eventually(async () => assert.ok(await page.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && !!OVFold.watching`)), { timeout: 15000 });
            await page.evaluate(`window.__clock = ${BASE + 1000}; scrollTo(0, document.scrollingElement.scrollHeight)`);
            await h.eventually(async () => { const s = await page.evaluate(STATE); assert.ok(s.folded === 0 && s.left <= 1, `everything open at the end (${s.folded} folded, ${s.left} left)`); }, { timeout: 15000 });
            await frames();
        };
        const grow = async (at, px) => {
            await page.evaluate(`window.__clock = ${BASE + at}; (() => { const li = document.createElement('li'); li.style.height = '${px}px'; document.getElementById('feed').appendChild(li); })()`);
            await frames();
            return left();
        };
        try {
            for (const px of [900, 100]) {
                await jumped();
                const got = [];
                for (const at of [3000, 5000, 7000, 9000, 10999, 11000, 11001]) got.push(await grow(at, px));
                assert.deepEqual(got, [0, 0, 0, 0, 0, px, 2 * px], `repeated +${px} px growth: followed to the deadline 10 s after the jump (t=11000 is not), then left alone`);
            }
            const quiet = [];
            for (const after of [2999, 3000, 3001]) { await jumped(); quiet.push(await grow(1000 + after, 100)); }
            assert.deepEqual(quiet, [0, 100, 100], 'a growth 2999 ms after the last one is followed, 3000 and 3001 ms are not');
            await jumped();
            await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 0 });
            assert.equal(await grow(3000, 900), 900, 'after the reader moves (the wheel) the page is not followed');
        } finally { await page.close(); await ctx.dispose(); }
    }
    } finally { await browser.close(); srv.close(); }
    for (const line of report) console.log('  ' + line);
    console.log('ov-fold-end-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
