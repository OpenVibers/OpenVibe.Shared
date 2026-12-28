'use strict';
// The row of apps rests (heroes-hold-still; 12-28, openvibe.live at rest 14.8 % busy: the row stepped on without end, 370
// restyles each of its tiles and names in 8 s, a layout and the frame's watchers woken every step). In a real headless
// Chrome, at 390 and 1280 px, dark and light:
//   - right after opening it steps on by itself, and a step moves only transform and opacity of tiles that can be seen,
//     without rewriting any words on the page;
//   - left alone it finishes its step and rests on one app, in the middle: then nothing runs, nothing is written and 4 s
//     cost no restyles and no layouts;
//   - a pointer sets it going again at once; off the screen nothing runs, also with someone there.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const demoServer = require('./fixtures/app-row');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('app-row-rests-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// What runs in the row, and what the page wrote while we watched (text anywhere, anything inside the row).
const SETUP = `window.row = document.querySelector('.ov-app-row[data-mounted]'); window.view = row.querySelector('.ov-row-view');
    window.running = () => document.getAnimations().filter((a) => a.playState === 'running');
    window.writes = [];
    new MutationObserver((list) => { for (const m of list) if (m.type !== 'attributes' || row.contains(m.target)) writes.push(m.type + ' ' + (m.attributeName || '') + ' ' + (m.target.className || m.target.nodeName)); })
        .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    document.body.style.minHeight = '260vh'; true`;
// One step under way: every property it animates, and each animated tile that is outside the view at both ends of the glide.
const STEP = `(() => {
    const moving = running().filter((a) => a.effect && row.contains(a.effect.target));
    const props = [...new Set(moving.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p)))))].sort().join(',');
    const glides = moving.filter((a) => !a.animationName && !a.transitionProperty);
    const saved = glides.map((a) => a.currentTime), edge = view.getBoundingClientRect();
    const seen = () => new Set(glides.filter((a) => a.effect.target.matches('.ov-row-tile')).map((a) => a.effect.target).filter((tile) => {
        const r = tile.closest('a').getBoundingClientRect(); return r.right > edge.left && r.left < edge.right; }));
    glides.forEach((a) => { a.currentTime = 0; }); const first = seen();
    glides.forEach((a) => { a.currentTime = a.effect.getComputedTiming().endTime - 1; }); const last = seen();
    glides.forEach((a, i) => { a.currentTime = saved[i]; });
    const tiles = glides.filter((a) => a.effect.target.matches('.ov-row-tile')).map((a) => a.effect.target);
    return { props, tiles: tiles.length, unseen: tiles.filter((t) => !first.has(t) && !last.has(t)).length };
})()`;
const MIDDLE = `(() => { const r = view.getBoundingClientRect(), c = r.left + r.width / 2;
    return Math.min(...[...row.querySelectorAll('.ov-row-app')].map((a) => { const b = a.getBoundingClientRect(); return Math.abs(b.left + b.width / 2 - c); })); })()`;

(async () => {
    const server = demoServer();
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-app-row-rests-')) });
    const cost = async (p, ms) => {
        const a = await p.metrics(); let ran = 0;
        for (let t = 0; t < ms; t += 200) { await wait(200); ran += await p.evaluate('running().length'); }
        const b = await p.metrics();
        return { recalcs: b.RecalcStyleCount - a.RecalcStyleCount, layouts: b.LayoutCount - a.LayoutCount, ran };
    };
    try {
        for (const [width, look] of [[390, '/'], [1280, '/paper']]) {
            const label = `${width}px ${look === '/' ? 'dark' : 'light'}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: width < 700 ? 844 : 860, block: ['https://*'] });
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(base + look);
                const opened = Date.now();
                await p.evaluate(SETUP);
                // The first seconds after opening: it steps on by itself, and a step is transform and opacity of what is seen.
                await h.eventually(async () => assert.ok(await p.evaluate('running().length > 0'), `${label}: after opening the row steps on`), { timeout: 5000, every: 30 });
                const step = await p.evaluate(STEP);
                assert.equal(step.props, 'opacity,transform', `${label}: a step animates transform and opacity only`);
                assert.ok(step.tiles >= 3, `${label}: the tiles in view move (${JSON.stringify(step)})`);
                assert.equal(step.unseen, 0, `${label}: no tile past the row's edge is animated (${JSON.stringify(step)})`);
                await h.eventually(async () => assert.ok(await p.evaluate('running().length === 0')), { timeout: 3000, every: 30 });
                assert.deepEqual(await p.evaluate('writes.filter((w) => !w.startsWith("attributes"))'), [], `${label}: a step rewrites no words on the page`);
                // A step writes no inline style on its tiles (only the halo's next colour and the arriving app's wait).
                const styled = await p.evaluate('writes.filter((w) => w.startsWith("attributes style"))');
                assert.ok(styled.length <= 2, `${label}: a step writes no style on every tile (${styled.join('; ')})`);

                // Left alone: it finishes its step and rests on one app in the middle; then it does nothing at all. (The first
                // 8 s after opening count as someone there: a step that starts by then is played out.)
                await wait(opened + 8000 - Date.now());
                await h.eventually(async () => assert.equal(await p.evaluate('running().length'), 0), { timeout: 12000, every: 100 });
                await p.evaluate('writes.length = 0; true');
                const still = await cost(p, 4500);
                assert.equal(still.ran, 0, `${label}: at rest nothing of the row animates (${JSON.stringify(still)})`);
                assert.ok(still.recalcs <= 2 && still.layouts === 0, `${label}: at rest the row costs nothing (${still.recalcs} restyles, ${still.layouts} layouts in 4.5 s)`);
                assert.deepEqual(await p.evaluate('writes'), [], `${label}: at rest nothing is written`);
                assert.ok(await p.evaluate(MIDDLE) < .5, `${label}: it rests on one app in the middle, not between two`);

                // A pointer, away from the row: it goes on at once.
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 8, y: width < 700 ? 800 : 820 });
                await h.eventually(async () => assert.ok(await p.evaluate('running().length > 0'), `${label}: a pointer sets it going again`), { timeout: 1000, every: 30 });

                // Off the screen: nothing runs, also while someone scrolls and moves.
                await p.evaluate('scrollTo(0, innerHeight * 1.2); true');
                await h.eventually(async () => assert.equal(await p.evaluate('running().length'), 0, `${label}: off the screen nothing runs`), { timeout: 1500, every: 30 });
                let moved = 0;
                for (let i = 0; i < 8; i++) { await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 20 + i * 9, y: 300 }); await wait(500); moved += await p.evaluate('running().length'); }
                assert.equal(moved, 0, `${label}: off the screen it stays still with someone there`);
                assert.deepEqual(p.state.errors, []);
            } finally {
                await p.close();
            }
        }
        console.log('app-row-rests-chrome: the row steps on while someone is there and rests on one app, at 390 and 1280 px');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
