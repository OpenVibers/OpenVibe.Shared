'use strict';
// api.wake() (OpenVibe.Live #2164): a host that keeps the picture's presses for itself (Live lays its own layer over the
// picture, so the player never sees a pointer there) shows the shared row with a call, not a made-up pointermove. In real
// headless Chrome with the real player.js and player.css, in place and live, at 390 px (touch), 768 and 1280 px (mouse):
//   - a press on the host's layer, which calls api.wake(), shows the row; once it is whole, a press on Play works;
//   - a second wake starts the fade anew: the row is still up after the first fade would have hidden it, and hides after;
//   - a key the host takes (its own keydown calls api.wake()) shows the row, and Tab reaches Play, where Enter pauses;
//   - paused, wake() shows the row and it stays; wake() returns the player;
//   - a press on the hidden row itself still only shows it (Play does nothing), and so does a click on the row with no
//     press of its own there, right after the host woke it;
//   - on touch, a tap on Play that began on the whole row still pauses when the row fades out under the finger and comes
//     back with a 1 px move.
// Skipped without Chrome or Playwright.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const CHROME = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (process.env.OV_SKIP_BROWSER === '1' || !chromium || !CHROME) { console.log('player-api-wake-chrome: skipped (no Chrome or Playwright)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const IDLE = 1000;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css">
<style>body{margin:0}#stage{position:relative;width:100%;aspect-ratio:16/9;background:#123}#stage video{position:absolute;inset:0;width:100%;height:100%}
#taps{position:absolute;inset:0;z-index:1}#mount{position:absolute;inset:0;z-index:2;pointer-events:none}</style>
</head><body>
<div id="stage" tabindex="0"><video playsinline preload="none"></video><div id="taps"></div><div id="mount"></div></div>
<script>
const v = document.querySelector('video');
let playing = false;
Object.defineProperty(v, 'paused', { get: () => !playing });
Object.defineProperty(v, 'ended', { get: () => false });
Object.defineProperty(v, 'duration', { get: () => 100 });
v.play = () => { playing = true; v.dispatchEvent(new Event('play')); v.dispatchEvent(new Event('playing')); return Promise.resolve(); };
v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
</script>
<script src="/player.js"></script>
<script>
window.api = OpenVibePlayer.enhance(v, { inPlace: true, live: true, mount: document.getElementById('mount'), idleMs: ${IDLE} });
// The host keeps the picture's presses and its keys, and wakes the row on each (Live's ov-player-bar-wake).
window.hostPresses = 0;
const taps = document.getElementById('taps');
taps.addEventListener('pointerdown', (e) => { window.hostPresses++; e.stopPropagation(); window.api.wake(); });
document.getElementById('stage').addEventListener('keydown', (e) => { if (e.key === 'h') window.api.wake(); });
</script></body></html>`;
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
        for (const [width, touch] of [[390, true], [768, false], [1280, false]]) {
            const at = `${width} px`;
            const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch });
            const pg = await ctx.newPage();
            const errors = [];
            pg.on('pageerror', (e) => errors.push(String(e)));
            await pg.goto(`http://127.0.0.1:${server.address().port}/`);
            await pg.waitForSelector('.ov-player .ov-player-bar');
            const idle = () => pg.evaluate(() => document.querySelector('.ov-player').classList.contains('is-idle'));
            const paused = () => pg.evaluate(() => document.querySelector('video').paused);
            const untilIdle = () => pg.waitForFunction(() => document.querySelector('.ov-player').classList.contains('is-idle'), null, { timeout: IDLE * 4 });
            const whole = () => pg.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.ov-player-bar')).opacity) > 0.98, null, { timeout: 2000 });
            const press = async (sel) => {
                const b = await pg.locator(sel).boundingBox();
                const x = b.x + b.width / 2, y = b.y + b.height / 2;
                if (touch) await pg.touchscreen.tap(x, y); else await pg.mouse.click(x, y);
            };
            const picture = async () => {
                const b = await pg.locator('#taps').boundingBox();
                const x = b.x + b.width / 2, y = b.y + b.height / 3;
                if (touch) await pg.touchscreen.tap(x, y); else { await pg.mouse.move(x, y); await pg.mouse.down(); await pg.mouse.up(); }
            };
            const play = () => pg.evaluate(() => document.querySelector('video').play());
            await play();
            await untilIdle();

            assert.strictEqual(await pg.evaluate(() => window.api.wake() === window.api), true, `${at}: wake() returns the player`);
            await untilIdle();

            // the host's own press wakes the row; once whole, Play works
            await picture();
            assert.ok(await pg.evaluate(() => window.hostPresses) > 0, `${at}: the press was the host's`);
            assert.strictEqual(await idle(), false, `${at}: the host's wake shows the row`);
            await whole();
            await press('.ov-player-play');
            await wait(120);
            assert.strictEqual(await paused(), true, `${at}: once the row is whole, Play pauses`);
            await play();
            if (!touch) await pg.mouse.move(0, 0);
            await pg.evaluate(() => document.activeElement && document.activeElement.blur());
            await untilIdle();

            // a second wake starts the fade anew
            await pg.evaluate(() => window.api.wake());
            await wait(IDLE * 0.6);
            await pg.evaluate(() => window.api.wake());
            await wait(IDLE * 0.7);
            assert.strictEqual(await idle(), false, `${at}: a second wake starts the fade anew (still up after the first one's time)`);
            await untilIdle();

            // a press on the hidden row itself still only shows it
            await press('.ov-player-play');
            await wait(120);
            assert.strictEqual(await paused(), false, `${at}: a press on the hidden row does not pause`);
            assert.strictEqual(await idle(), false, `${at}: it shows the row`);
            await untilIdle();

            // a click that lands on the row just after the host woke it, with no press of its own on the row (Safari's late
            // click, hit-tested where the finger lifted), only shows it
            await pg.evaluate(() => { window.api.wake(); document.querySelector('.ov-player-play').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })); });
            await wait(80);
            assert.strictEqual(await paused(), false, `${at}: a click on the row with no press of its own there, right after the host's wake, does not pause`);
            await untilIdle();

            // a tap on Play that began on the whole row still counts when the row fades out under the held finger and a
            // 1 px move shows it again (4.588: the show that followed forgot the press, and Play did nothing). Only touch:
            // with a mouse the faded row lets the pointer through to the host's layer, and the release clicks there.
            if (touch) {
                const cdp = await ctx.newCDPSession(pg);
                await pg.evaluate(() => window.api.wake());
                await whole();
                const b = await pg.locator('.ov-player-play').boundingBox();
                const x = b.x + b.width / 2, y = b.y + b.height / 2;
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
                await untilIdle();
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + 1, y }] });
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                await wait(120);
                assert.strictEqual(await paused(), true, `${at}: a tap begun on the whole row pauses though the row faded and came back under it`);
                await cdp.detach();
                await pg.evaluate(() => document.activeElement && document.activeElement.blur());
                await play();
                await untilIdle();
            }

            // the keyboard: a key the host takes wakes the row, then Tab reaches Play and Enter pauses
            await pg.focus('#stage');
            await pg.keyboard.press('h');
            assert.strictEqual(await idle(), false, `${at}: the host's key wakes the row`);
            // the player's region, then its controls in order, up to Play
            for (let i = 0; i < 4 && !/ov-player-play/.test(await pg.evaluate(() => document.activeElement.className)); i++) await pg.keyboard.press('Tab');
            const tabbed = await pg.evaluate(() => document.activeElement.className);
            assert.match(tabbed, /ov-player-play/, `${at}: Tab reaches Play (${tabbed})`);
            await pg.keyboard.press('Enter');
            await wait(80);
            assert.strictEqual(await paused(), true, `${at}: Enter on Play pauses`);

            // paused: wake shows the row and it stays
            await pg.evaluate(() => { document.activeElement.blur(); document.querySelector('.ov-player').classList.add('is-idle'); window.api.wake(); });
            await wait(IDLE * 1.5);
            assert.strictEqual(await idle(), false, `${at}: paused, the woken row stays`);
            assert.deepStrictEqual(errors, [], `${at}: no page errors`);
            await ctx.close();
        }
        console.log('player-api-wake-chrome: api.wake() shows the row and restarts its fade at 390, 768 and 1280 px, by touch, mouse and keys');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); process.exit(1); });
