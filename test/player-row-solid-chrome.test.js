'use strict';
// The owner, 12-30 (OpenVibe.Live #2164: Live's own row beside the shared one): the shared row's glyphs were thin lines
// (pause two hairlines, the speaker and full screen outlined) that got lost over a bright picture; "consistent means
// bolder". In real headless Chrome with the real player.js, player.css and ov-glyphs, at 390 px (touch), 768 and 1280 px
// (mouse), over a white, a green and a black picture:
//   - play, pause, the sound (loud, low, muted), captions, picture in picture and full screen are solid drawings, 20 to
//     22 px in their button, with a centred shadow;
//   - a host's own registry glyph in the row (Live's quality and clip) shows its solid drawing;
//   - painted, the pause glyph covers a fifth of its box or more (26 %; the two hairlines covered 6 to 13 %), and its ink stands out from
//     the row around its box at 3:1 or more (WCAG 1.4.11 for a control's glyph; the shadow under the ink is not counted),
//     the measure printed for each picture. White is the hard one: 4.6:1 at 390 px, where the host's buttons wrap the
//     row higher into the lighter part of the bar's gradient, 8.5:1 at 768 and 1280 px.
// The keyboard reaches every shown button in the row. Skipped without Chrome or Playwright.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const CHROME = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (process.env.OV_SKIP_BROWSER === '1' || !chromium || !CHROME) { console.log('player-row-solid-chrome: skipped (no Chrome or Playwright)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const VTT = 'WEBVTT\n\n00:00.000 --> 01:40.000\nHello\n';
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/ov-glyphs.css"><link rel="stylesheet" href="/player.css">
<style>body{margin:0;background:#000}.ov-player,.ov-player video{background:var(--frame,#fff)!important}.ov-player-placeholder,.ov-player-poster,.ov-player-ambient{display:none!important}</style>
</head><body>
<video playsinline preload="none" style="width:100%;aspect-ratio:16/9"><track kind="captions" srclang="en" label="English" src="/cc.vtt"></video>
<script src="/ov-glyphs.js"></script>
<script>
// A video that "plays" without media, so the row shows its pause glyph.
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
// A host's own buttons, drawn from the registry (Live's quality and clip).
const clip = document.createElement('button'); clip.className = 'host-clip'; clip.setAttribute('aria-label', 'Clip');
clip.innerHTML = '<i data-ov-icon="scissors"></i>';
const quality = document.createElement('button'); quality.className = 'host-quality'; quality.setAttribute('aria-label', 'Quality');
quality.innerHTML = '<i data-ov-icon="gauge"></i>';
window.api = OpenVibePlayer.enhance(v, { idleMs: 600000 });
window.api.slot.append(quality, clip);
</script></body></html>`;
const FILES = { '/player.js': 'player.js', '/player.css': 'player.css', '/ov-glyphs.js': 'ov-glyphs.js', '/ov-glyphs.css': 'ov-glyphs.css' };
const server = http.createServer((req, res) => {
    if (req.url === '/cc.vtt') { res.writeHead(200, { 'content-type': 'text/vtt' }); return res.end(VTT); }
    const f = FILES[req.url];
    if (f) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, f))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});

// WCAG relative luminance and contrast of two sRGB colours.
const lum = ([r, g, b]) => [r, g, b].map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await chromium.launch({ executablePath: CHROME });
    const report = [];
    try {
        for (const [width, touch] of [[390, true], [768, false], [1280, false]]) {
            const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
            const pg = await ctx.newPage();
            await pg.goto(`http://127.0.0.1:${server.address().port}/`);
            await pg.waitForSelector('.ov-player .ov-player-bar .host-clip svg');
            await pg.evaluate(() => document.querySelector('video').play());
            await pg.waitForFunction(() => !document.querySelector('.ov-player-cc').hidden);
            const at = `${width} px`;

            // Every glyph of the row, in every state the sound has, is a solid drawing of 20 to 22 px.
            const forms = await pg.evaluate(() => {
                const v = document.querySelector('video');
                const form = (sel) => {
                    const b = document.querySelector(sel), s = b.querySelector('svg');
                    const r = s.getBoundingClientRect();
                    const lines = [...s.querySelectorAll('path, rect, circle')].filter((p) => !p.classList.contains('ln') && getComputedStyle(p).fill === 'none');
                    return { sel, fill: s.getAttribute('fill'), lines: lines.length, w: r.width, h: r.height, shown: !!b.offsetParent, filter: getComputedStyle(s).filter };
                };
                const out = [form('.ov-player-play'), form('.ov-player-cc'), form('.ov-player-pip'), form('.ov-player-full')];
                v.muted = false; v.volume = 1; v.dispatchEvent(new Event('volumechange'));
                out.push({ ...form('.ov-player-mute'), sel: 'mute (loud)' });
                v.volume = 0.3; v.dispatchEvent(new Event('volumechange'));
                out.push({ ...form('.ov-player-mute'), sel: 'mute (low)' });
                v.muted = true; v.dispatchEvent(new Event('volumechange'));
                out.push({ ...form('.ov-player-mute'), sel: 'mute (muted)' });
                v.muted = false; v.volume = 1; v.dispatchEvent(new Event('volumechange'));
                return out;
            });
            for (const f of forms) {
                assert.strictEqual(f.fill, 'currentColor', `${at}: ${f.sel} is a solid drawing, not an outline`);
                assert.strictEqual(f.lines, 0, `${at}: ${f.sel} has no outlined shape`);
                if (!f.shown) continue;
                assert.ok(f.w >= 20 && f.w <= 22 && f.h >= 20 && f.h <= 22, `${at}: ${f.sel} is 20 to 22 px (${f.w}×${f.h})`);
                assert.match(f.filter, /drop-shadow\(rgba\(0, 0, 0, 0\.7\) 0px 0px 2px\)/, `${at}: ${f.sel} carries the row's shadow, centred (${f.filter})`);
            }
            const pause = await pg.evaluate(() => document.querySelector('.ov-player-play').getAttribute('aria-label'));
            assert.match(pause, /Pause/, `${at}: playing, the row shows pause`);

            // A host's registry glyphs in the row show their solid drawing.
            const host = await pg.evaluate(() => ['.host-clip', '.host-quality'].map((sel) => {
                const s = document.querySelector(`${sel} svg`), solid = s.querySelector('.ovg-s');
                return { sel, stroke: getComputedStyle(s).strokeWidth, clip: getComputedStyle(solid).clipPath };
            }));
            for (const h of host) {
                assert.strictEqual(h.stroke, '0px', `${at}: ${h.sel}'s line drawing steps out`);
                assert.match(h.clip, /^(none|inset\(0px\))$/, `${at}: ${h.sel}'s solid drawing shows (${h.clip})`);
            }

            // The keyboard reaches every shown button in the row, in order.
            if (!touch) {
                await pg.focus('.ov-player-play');
                const reached = new Set();
                for (let i = 0; i < 14; i++) { reached.add(await pg.evaluate(() => document.activeElement.className)); await pg.keyboard.press('Tab'); }
                for (const cls of ['ov-player-play', 'ov-player-mute', 'ov-player-cc', 'ov-player-full', 'host-clip', 'host-quality']) {
                    assert.ok([...reached].some((c) => c.split(' ').includes(cls)), `${at}: Tab reaches ${cls}`);
                }
                await pg.evaluate(() => document.activeElement.blur());
            }

            // Painted over a white, a green and a black picture: the pause glyph is solid ink, and its ink stands out.
            for (const [name, frame] of [['white', '#ffffff'], ['green', '#46ff1e'], ['black', '#000000']]) {
                await pg.evaluate((c) => { document.documentElement.style.setProperty('--frame', c); document.querySelector('.ov-player-play').blur(); }, frame);
                await pg.mouse.move(0, 0);
                await pg.waitForTimeout(250);
                const box = await pg.locator('.ov-player-play svg').boundingBox();
                const pad = 6;
                const shot = await pg.screenshot({ clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad } });
                const m = await pg.evaluate(async ({ b64, pad, w, h }) => {
                    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
                    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
                    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
                    const d = x.getImageData(0, 0, c.width, c.height).data;
                    const px = (i, j) => { const k = (j * c.width + i) * 4; return [d[k], d[k + 1], d[k + 2]]; };
                    const L = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
                    // around: the ring between the glyph's box and the screenshot's edge; ink: the box's brightest pixels
                    const around = [], inBox = [];
                    for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) {
                        const inside = i >= pad && i < pad + w && j >= pad && j < pad + h;
                        (inside ? inBox : around).push(px(i, j));
                    }
                    const byL = (a, q) => a.slice().sort((p, r) => L(p) - L(r))[Math.floor((a.length - 1) * q)];
                    const ink = inBox.filter((p) => L(p) > 200);
                    return { ink: byL(inBox, 0.98), around: byL(around, 0.5), share: ink.length / inBox.length };
                }, { b64: shot.toString('base64'), pad, w: Math.round(box.width), h: Math.round(box.height) });
                const ratio = contrast(m.ink, m.around);
                report.push(`${width} ${name}: ${ratio.toFixed(1)}:1, ink ${Math.round(m.share * 100)} %`);
                assert.ok(m.share >= 0.2, `${at} over ${name}: the pause glyph is solid ink, not two hairlines (${Math.round(m.share * 100)} % of its box)`);
                assert.ok(ratio >= 3, `${at} over ${name}: the pause glyph stands out at 3:1 or more (${ratio.toFixed(2)}:1, ink ${m.ink}, around ${m.around})`);
            }
            await ctx.close();
        }
        console.log(`player-row-solid-chrome: the row's glyphs are solid at 390, 768 and 1280 px; pause over a picture: ${report.join('; ')}`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); process.exit(1); });
