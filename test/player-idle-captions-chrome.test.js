'use strict';
// The player's controls go away, and captions keep clear of them (the owner, 2026-12-05, openvibe.video on a phone: the
// controls "never go away", and a caption ran over the bar). In a real headless Chrome with touch, a playing video:
//   - after tapping a button in the bar (pause, then play), the bar still hides once nothing happens (a tapped button
//     keeps focus, which used to count as keyboard use and kept the bar up for good);
//   - keyboard focus in the bar still keeps it up;
//   - while the bar shows, a caption cue sits four lines up; when it hides, the cue goes back down.
// Skipped without Chrome or Playwright.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const CHROME = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (process.env.OV_SKIP_BROWSER === '1' || !chromium || !CHROME) { console.log('player-idle-captions-chrome: skipped (no Chrome or Playwright)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css"></head><body style="margin:0">
<video data-ov-player playsinline preload="none" style="width:100%;aspect-ratio:16/9"></video>
<script>
// A video that "plays" without media: the player reads paused/ended, so they are stubbed; a caption track with one cue.
const v = document.querySelector('video');
let playing = false;
Object.defineProperty(v, 'paused', { get: () => !playing });
Object.defineProperty(v, 'ended', { get: () => false });
v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
const t = v.addTextTrack('captions', 'English', 'en'); t.mode = 'showing'; t.addCue(new VTTCue(0, 60, 'A caption over the whole clip'));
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
        const line = () => pg.evaluate(() => document.querySelector('video').textTracks[0].cues[0].line);
        await pg.evaluate(() => document.querySelector('video').play());
        // Tap pause, then play, in the bar: the tapped button keeps focus.
        const play = await pg.locator('.ov-player-bar button').first().boundingBox();
        await pg.touchscreen.tap(play.x + play.width / 2, play.y + play.height / 2);
        await pg.touchscreen.tap(play.x + play.width / 2, play.y + play.height / 2);
        assert.ok(await pg.evaluate(() => !document.querySelector('video').paused), 'playing again after the two taps');
        assert.strictEqual(await idle(), false, 'the bar shows right after a tap');
        assert.strictEqual(await line(), -4, 'while the bar shows, the caption sits four lines up');
        await wait(3200);
        if (process.env.DEBUG_PLAYER) console.log(await pg.evaluate(() => { const a = document.activeElement; return { tag: a && a.tagName, cls: a && a.className, fv: a && a.matches(':focus-visible'), paused: document.querySelector('video').paused }; }));
        assert.strictEqual(await idle(), true, 'the bar hides after 2.5 s of nothing, even with the tapped button focused');
        assert.strictEqual(await line(), 'auto', 'and the caption goes back down');
        // Keyboard focus in the bar keeps it up.
        await pg.evaluate(() => document.querySelector('.ov-player').dispatchEvent(new PointerEvent('pointermove', { bubbles: true })));
        await pg.keyboard.press('Tab');
        await pg.evaluate(() => { const b = document.querySelector('.ov-player-bar button'); b.focus({ focusVisible: true }); });
        const kb = await pg.evaluate(() => { const a = document.activeElement; return !!a && a.matches(':focus-visible') && !!a.closest('.ov-player-bar'); });
        if (kb) { await wait(3200); assert.strictEqual(await idle(), false, 'keyboard focus in the bar keeps it up'); }
        console.log(`player-idle-captions-chrome: the bar hides after taps, captions lift over it and drop when it hides${kb ? ', keyboard focus keeps it up' : ''}: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
