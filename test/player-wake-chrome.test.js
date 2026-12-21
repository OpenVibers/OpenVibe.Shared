'use strict';
// The owner, 12-21: "It's too easy to accidentally seek unintentionally or jump around the VOD … when the controls aren't
// visible and haven't been faded in; you can accidentally tap or click in that area and jump around even tho you didn't
// even see the controls yet, so you need to make it wait". In real headless Chrome with touch, a playing video, the real
// player.js and player.css:
//   - a tap on the hidden scrubber seeks nothing (it shows the controls); a second tap while they fade in seeks nothing;
//   - once they are shown, a tap on the scrubber seeks;
//   - a rejected press blocks only itself: the next tap once they are shown seeks, and Enter on Play always works;
//   - a Play press that starts while they fade in does nothing on release, however long it is held;
//   - quick taps on the side of a hidden player (the reveal and any while it fades in) do not skip 10 s;
//   - with the controls shown, a double tap on the side still skips 10 s.
// (12-21, the review of #963: a rejected press blocked every press for 600 ms, a held one acted on a late release, and a
// second fading tap armed a skip on the third.)
// Skipped without Chrome or Playwright.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const CHROME = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (process.env.OV_SKIP_BROWSER === '1' || !chromium || !CHROME) { console.log('player-wake-chrome: skipped (no Chrome or Playwright)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css"></head><body style="margin:0">
<video data-ov-player playsinline preload="none" style="width:100%;aspect-ratio:16/9"></video>
<script>
// A clock the test can hold still: while window.__fake is set, performance.now() is window.__t (the guard's fade and its
// own-click windows are timed with it), so the moments between two presses are exact, not left to the machine's speed.
window.__fake = false; window.__t = 0;
{ const pn = performance.now.bind(performance); performance.now = () => (window.__fake ? window.__t : pn()); }
// A video that "plays" without media: paused/ended/duration are stubbed, and every seek is counted.
const v = document.querySelector('video');
let playing = false, at = 50;
window.seeks = [];
Object.defineProperty(v, 'paused', { get: () => !playing });
Object.defineProperty(v, 'ended', { get: () => false });
Object.defineProperty(v, 'duration', { get: () => 100 });
Object.defineProperty(v, 'currentTime', { get: () => at, set: (t) => { window.seeks.push(Math.round(t)); at = t; } });
v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
</script>
<script src="/player.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const f = { '/player.js': ['player.js', 'application/javascript'], '/player.css': ['player.css', 'text/css'] }[req.url];
    if (f) { res.writeHead(200, { 'content-type': f[1] }); return res.end(fs.readFileSync(path.join(ROOT, f[0]))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await chromium.launch({ executablePath: CHROME });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        const pg = await ctx.newPage();
        await pg.goto(`http://127.0.0.1:${server.address().port}/`);
        await pg.waitForSelector('.ov-player .ov-player-bar');
        const idle = () => pg.evaluate(() => document.querySelector('.ov-player').classList.contains('is-idle'));
        const seeks = () => pg.evaluate(() => window.seeks.length);
        const paused = () => pg.evaluate(() => document.querySelector('video').paused);
        await pg.evaluate(() => document.querySelector('video').play());
        await wait(3200);
        assert.strictEqual(await idle(), true, 'playing and untouched: the controls hide');

        // the scrubber, hidden: a tap only shows the controls; a second tap while they fade in seeks nothing either
        const scrub = await pg.locator('.ov-player-scrub').boundingBox();
        const sx = scrub.x + scrub.width * 0.2, sy = scrub.y + scrub.height / 2;
        const before = await seeks();
        await pg.touchscreen.tap(sx, sy);
        await wait(120);
        assert.strictEqual(await seeks(), before, 'a tap on the hidden scrubber seeks nothing');
        assert.strictEqual(await idle(), false, 'it shows the controls');
        await pg.touchscreen.tap(sx, sy);
        await wait(80);
        assert.strictEqual(await seeks(), before, 'a second tap while they fade in seeks nothing');
        // the rejected press blocks only itself: the moment the bar is whole, a tap seeks (the old fixed 350 ms dropped it)
        await wait(3200);
        assert.strictEqual(await idle(), true, 'hidden again');
        const barOpacity = () => pg.evaluate(() => getComputedStyle(document.querySelector('.ov-player-bar')).opacity);
        const whole = () => pg.evaluate(() => new Promise((ok) => { const t0 = performance.now(); (function w() {
            if (parseFloat(getComputedStyle(document.querySelector('.ov-player-bar')).opacity) > 0.98 || performance.now() - t0 > 2000) return ok(); requestAnimationFrame(w); })(); }));
        await pg.touchscreen.tap(sx, sy);
        await whole();
        const mid = await seeks();
        await pg.touchscreen.tap(sx, sy);
        await wait(80);
        assert.ok(await seeks() > mid, 'once the bar is whole, the next tap on the scrubber seeks (a rejected press blocks only itself)');

        // the keyboard is never a fading press: Enter on Play right after a rejected tap still pauses
        const playBox = await pg.locator('.ov-player-play').boundingBox();
        const px = playBox.x + playBox.width / 2, py = playBox.y + playBox.height / 2;
        await wait(3200);
        assert.strictEqual(await idle(), true, 'hidden again');
        const box = await pg.locator('video').boundingBox();
        const cx = box.x + box.width / 2, cy = box.y + box.height / 3;
        await pg.touchscreen.tap(cx, cy);
        await pg.touchscreen.tap(px, py);
        await pg.focus('.ov-player-play');
        await pg.keyboard.press('Enter');
        await wait(80);
        assert.strictEqual(await paused(), true, 'Enter on Play works right after a rejected tap');
        await pg.evaluate(() => { document.activeElement.blur(); return document.querySelector('video').play(); });   // the keyboard in the bar keeps it shown

        // a fade-out reversed: the controls start to hide, a tap on the picture brings them back whole within a few frames,
        // and a Play press then works at once (a timer from the wake still swallowed it)
        await pg.evaluate(() => new Promise((ok) => { (function w() { if (document.querySelector('.ov-player').classList.contains('is-idle')) return ok(); requestAnimationFrame(w); })(); }));
        const fading = await barOpacity();
        await pg.touchscreen.tap(cx, cy);
        await whole();
        await pg.touchscreen.tap(px, py);
        await wait(120);
        assert.strictEqual(await paused(), true, `a Play press on controls whole again after a reversed fade-out works (fading at ${fading})`);
        await pg.evaluate(() => document.querySelector('video').play());

        // a Play press that starts while the controls fade in and is held does nothing on release, however late
        await wait(3200);
        assert.strictEqual(await idle(), true, 'hidden again');
        const cdp = await ctx.newCDPSession(pg);
        await pg.touchscreen.tap(cx, cy);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] });
        await wait(800);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await wait(120);
        assert.strictEqual(await paused(), false, 'a held press that began while fading does not pause on release');

        // a rejected swipe that lifts without a click leaves nothing behind: the next tap on a shown Play works at once
        await wait(3200);
        assert.strictEqual(await idle(), true, 'hidden again');
        await pg.evaluate(() => { window.__fake = true; window.__t = 2000; });
        await pg.touchscreen.tap(cx, cy);
        await pg.evaluate(() => { window.__t = 2050; });   // fading: this press is rejected
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: px, y: py }] });
        for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: px + i * 8, y: py - i * 8 }] });
        await wait(150);   // at rest before it lifts (a quick slide is a fling, and a tap during a fling only stops it)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await wait(100);
        await pg.evaluate(() => { window.__t = 2300; });   // shown and settled, well inside the old 400 ms filter
        await pg.touchscreen.tap(px, py);
        await pg.evaluate(() => { window.__fake = false; });
        await wait(120);
        assert.strictEqual(await paused(), true, 'after a rejected swipe with no click, the next Play tap works');
        await pg.evaluate(() => document.querySelector('video').play());

        // the picture's side, hidden: three quick taps (reveal, fading, fading) do not skip; shown, a pair does
        await wait(3200);
        assert.strictEqual(await idle(), true, 'hidden again');
        const rx = box.x + box.width * 0.85, ry = box.y + box.height / 2;
        const n0 = await seeks();
        await pg.touchscreen.tap(rx, ry);
        await wait(110);
        await pg.touchscreen.tap(rx, ry);
        await wait(110);
        await pg.touchscreen.tap(rx, ry);
        await wait(120);
        assert.strictEqual(await seeks(), n0, 'three quick taps while the controls appear do not skip 10 s');
        // a tap on shown controls hides them: show them again, let the fade finish, then the pair
        if (await idle()) await pg.touchscreen.tap(rx, ry);
        await wait(300);
        await pg.touchscreen.tap(rx, ry);
        await wait(120);
        await pg.touchscreen.tap(rx, ry);
        await wait(120);
        assert.ok(await seeks() > n0, 'with the controls shown, a double tap on the side skips');
        console.log('player-wake-chrome: hidden controls take no seek; shown, the scrubber and the double tap work');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e); process.exit(1); });
