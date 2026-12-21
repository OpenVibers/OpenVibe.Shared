'use strict';
// The owner, 12-21: "It's too easy to accidentally seek unintentionally or jump around the VOD … when the controls aren't
// visible and haven't been faded in; you can accidentally tap or click in that area and jump around even tho you didn't
// even see the controls yet, so you need to make it wait". In real headless Chrome with touch, a playing video, the real
// player.js and player.css:
//   - a tap on the hidden scrubber seeks nothing (it shows the controls); a second tap while they fade in seeks nothing;
//   - once they are shown, a tap on the scrubber seeks;
//   - two quick taps on the side of a hidden player do not skip 10 s (the first only shows the controls);
//   - with the controls shown, a double tap on the side still skips 10 s.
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
        await wait(700);
        await pg.touchscreen.tap(sx, sy);
        await wait(80);
        assert.ok(await seeks() > before, 'shown: a tap on the scrubber seeks');

        // the picture's side, hidden: two quick taps do not skip; shown, a double tap does
        await wait(3200);
        assert.strictEqual(await idle(), true, 'hidden again');
        const box = await pg.locator('video').boundingBox();
        const rx = box.x + box.width * 0.85, ry = box.y + box.height / 2;
        const n0 = await seeks();
        await pg.touchscreen.tap(rx, ry);
        await wait(120);
        await pg.touchscreen.tap(rx, ry);
        await wait(120);
        assert.strictEqual(await seeks(), n0, 'two quick taps on a hidden player do not skip 10 s');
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
})().catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1); });
