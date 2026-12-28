'use strict';
// The footer's live dots rest (heroes-hold-still; 12-28, openvibe.tips idle at 15.9 %: the only things running were the
// footer's `ovf-on` and `ovfLive`, both off the screen, 60 layouts in 10 s). In a real headless Chrome, at 390 and 1280 px,
// a browser-drawn footer far below a tall page, with someone online and a channel live (both dots drawn):
//   - off the screen nothing of the footer animates, and 4 s cost (almost) no restyles and no layouts;
//   - brought into view, both rings move; left alone they finish their round and stop on their last frame (faded out),
//     and 4 s at rest cost no restyles and no layouts;
//   - a pointer moving wakes them at once, also in the round they play out before resting; motion Off keeps them still.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('footer-rests-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ONLINE = {
    members: 2, guests: 3, total: 5,
    people: [{ name: 'ailala', username: 'ailala', site: 'Community', live: true, live_url: 'https://openvibe.live/@ailala', viewers: 4, viewers_complete: true }, { name: 'Alex Morgan', username: 'alexm', site: 'Network' }],
    guest_sites: [{ name: 'Video', n: 3, doing: 'watching videos', url: 'https://openvibe.video/' }],
    live: { channels: 1, watching: 4, first: [{ name: 'ailala', url: 'https://openvibe.live/@ailala' }] },
};
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Footer rests</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/theme-loader.css"></head>
<body style="margin:0;background:#000;color:#fff;font-family:sans-serif"><main><h1>A home</h1><div style="height:3200px"></div></main><footer id="ov-footer" class="ovf"></footer>
<script>const ONLINE = ${JSON.stringify(ONLINE)};
window.fetch = (url) => String(url).includes('/api/frame/online')
    ? Promise.resolve({ ok: true, status: 200, json: async () => ONLINE })
    : Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/footer.js"></script>
<script>OpenVibeFooter.init({ service: 'tips', variant: 'full', mount: '#ov-footer', structuredData: false, shipped: false });</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/shared/footer.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'footer.js'))); }
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    res.writeHead(404); res.end();
});

// Every animation that runs on the page, by name; the footer's dots by their rings.
const RUNNING = `document.getAnimations().filter((a) => a.playState === 'running').map((a) => a.animationName || 'waapi').sort().join(',')`;
const DOTS = `[document.querySelectorAll('.ovf-who-dot').length, document.querySelectorAll('.ovf-dot').length].join(',')`;
const RINGS = `['.ovf-who-dot', '.ovf-dot'].map((s) => getComputedStyle(document.querySelector(s), '::after').opacity).join(',')`;
// A ring playing its last round before it rests (its endless loop cut to the round it is in).
const LAST_ROUND = `document.getAnimations().some((a) => a.playState === 'running' && a.effect.getTiming().iterations !== Infinity)`;
const PROPS =`[...new Set(document.getAnimations().flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)))))].sort().join(',')`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-footer-rests-')) });
    const cost = async (p, ms) => { const a = await p.metrics(); await wait(ms); const b = await p.metrics(); return { recalcs: b.RecalcStyleCount - a.RecalcStyleCount, layouts: b.LayoutCount - a.LayoutCount }; };
    try {
        for (const width of [390, 1280]) {
            const label = `${width}px`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: width < 700 ? 844 : 860 });
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(base + '/');
                // The footer reads who is online when it comes near: once at the bottom, both dots are drawn.
                await p.evaluate('window.scrollTo(0, document.documentElement.scrollHeight); 1');
                await h.eventually(async () => assert.equal(await p.evaluate(DOTS), '1,1', `${label}: the online dot and the live dot are drawn`), { timeout: 8000 });
                await h.eventually(async () => assert.match(await p.evaluate(RUNNING), /ovf-on.*ovfLive|ovfLive.*ovf-on/, `${label}: seen, both rings move`), { timeout: 4000 });
                assert.equal(await p.evaluate(PROPS), 'opacity,transform', `${label}: the rings animate only transform and opacity`);

                // Off the screen: nothing of the footer runs, and the page costs nothing.
                await p.evaluate('window.scrollTo(0, 0); 1');
                await h.eventually(async () => assert.equal(await p.evaluate(RUNNING), '', `${label}: off the screen nothing animates`), { timeout: 3000 });
                const off = await cost(p, 4000);
                assert.equal(await p.evaluate(RUNNING), '', `${label}: off the screen nothing animates (4 s later)`);
                assert.ok(off.recalcs <= 4 && off.layouts <= 2, `${label}: off the screen the footer costs nothing (${off.recalcs} recalcs, ${off.layouts} layouts in 4 s)`);

                // In view and left alone: each ring finishes its round and stops on its last frame, faded out.
                await p.evaluate('window.scrollTo(0, document.documentElement.scrollHeight); 1');
                await h.eventually(async () => assert.match(await p.evaluate(RUNNING), /ovf/, `${label}: back in view, the rings move again`), { timeout: 3000 });
                await h.eventually(async () => assert.equal(await p.evaluate(RUNNING), '', `${label}: left alone, the rings come to rest`), { timeout: 12000, every: 200 });
                assert.equal(await p.evaluate(RINGS), '0,0', `${label}: at rest each ring is on its last frame, faded out`);
                const still = await cost(p, 4000);
                assert.equal(await p.evaluate(RUNNING), '', `${label}: at rest nothing animates (4 s later)`);
                assert.ok(still.recalcs <= 4 && still.layouts <= 2, `${label}: at rest the footer costs nothing (${still.recalcs} recalcs, ${still.layouts} layouts in 4 s)`);

                // Someone is there again: they wake at once.
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 20, y: 20 });
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 40, y: 30 });
                await h.eventually(async () => assert.match(await p.evaluate(RUNNING), /ovf-on.*ovfLive|ovfLive.*ovf-on/, `${label}: a pointer wakes both rings`), { timeout: 1000 });
                // Woken again while they play out their last round: once it ends they start afresh and keep moving.
                await h.eventually(async () => assert.ok(await p.evaluate(LAST_ROUND), `${label}: left alone, the rings play their last round`), { timeout: 9000, every: 100 });
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 50, y: 50 });
                await h.eventually(async () => assert.equal(await p.evaluate(`${RUNNING} + ':' + ${LAST_ROUND}`), 'ovf-on,ovfLive:false', `${label}: woken in their last round, both rings move on`), { timeout: 4000, every: 100 });

                // Motion Off: they stay still, also when someone is there.
                await p.evaluate(`document.documentElement.setAttribute('data-ov-motion', 'off'); 1`);
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 40 });
                await h.eventually(async () => assert.equal(await p.evaluate(RUNNING), '', `${label}: Off keeps the rings still`), { timeout: 3000 });
            } finally {
                await p.close();
            }
        }
        console.log('footer-rests-chrome: the footer\'s live dots move only in view while someone is there, and rest at 390 and 1280 px');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
