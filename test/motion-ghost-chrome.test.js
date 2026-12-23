'use strict';
const serveCss = require('./helpers/serve-css');
// The ghost cursor (motion.js [data-ov-ghost], 4.106.0, MOTION-1) in a real headless Chrome: it walks a scene's steps in
// order and marks each one chosen (data-ov-ghost-on) in turn; the page stays its width; it waits while the scene is out
// of view or the tab is hidden; it is gone for good the moment the reader touches the scene; Calm (here the device asking
// for less motion) plays it once and rests; Off, also switched on while it plays, shows no cursor at all. Skipped
// (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('motion-ghost-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const scene = (extra = '', before = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>ghost</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:40px 16px;font:15px system-ui}.pick{max-width:340px;display:grid;gap:8px}.row{display:block;padding:12px;border:1px solid #888}</style>
<script src="/motion.js" defer></script></head><body${extra}>${before}<div class="pick" data-ov-ghost>
<span class="row" data-ov-ghost-step="2">Second</span><span class="row" data-ov-ghost-step="1">First</span><span class="row" data-ov-ghost-step="3">Third</span>
</div></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/motion.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'motion.js'))); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (req.url === '/below') return res.end(scene('', '<div style="height:2400px">Above</div>') + '<div style="height:2400px"></div>');
    return res.end(req.url === '/still' ? scene(' data-x="1"').replace('<html lang="en">', '<html lang="en" data-ov-motion="off">') : scene());
});

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ghost-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const chosen = 'Array.from(document.querySelectorAll("[data-ov-ghost-on]")).map((e) => e.textContent).join(",")';
    // Every change inside the scene over a window of ms (a step chosen or let go, the cursor shown, hidden, added or
    // removed), recorded in the page. A "nothing changes" check reads this record, not one look after a sleep, so a
    // flicker anywhere in the window fails it too.
    const changes = (page, ms) => page.evaluate(`new Promise((done) => {
        const seen = [];
        const mo = new MutationObserver((rs) => rs.forEach((r) => seen.push(r.type === 'childList' ? 'children' : r.attributeName)));
        mo.observe(document.querySelector('[data-ov-ghost]'), { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ov-ghost-on', 'class'] });
        setTimeout(() => { mo.disconnect(); done(seen); }, ${ms});
    })`, ms + 5000);
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390 });
        // A runner may have reduce motion set (macOS CI does): this page asks for motion explicitly.
        await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        await p.goto(`${base}/`, { maxMs: 5000 });
        const seen = [];
        for (let k = 0; k < 40 && seen.length < 3; k++) {
            await wait(250);
            const now = await p.evaluate(chosen);
            if (now && now !== seen[seen.length - 1]) seen.push(now);
        }
        assert.deepStrictEqual(seen, ['First', 'Second', 'Third'], 'the steps in their numbered order, one chosen at a time');
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.querySelector(".ov-ghost[aria-hidden=true]")'), true, 'the cursor is there, hidden from assistive tech'));
        await eventually(async () => assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), 390, 'the page stays its width'));
        // A hidden tab: it waits (no cursor, nothing chosen changes), and plays again once the tab is shown.
        await p.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); 1");
        assert.strictEqual(await p.evaluate('!!document.querySelector(".ov-ghost.is-on")'), false, 'a hidden tab: the cursor is not shown');
        const hiddenAt = await p.evaluate(chosen);
        assert.deepStrictEqual(await changes(p, 3000), [], 'a hidden tab: nothing chosen changes, the cursor stays hidden');
        assert.strictEqual(await p.evaluate(chosen), hiddenAt, 'a hidden tab: the same step still chosen');
        await p.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); 1");
        await eventually(async () => assert.notStrictEqual(await p.evaluate(chosen), hiddenAt, 'the tab shown again: it plays on'));
        await p.evaluate('document.querySelector(".row").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); 1');
        await wait(200);
        await eventually(async () => assert.strictEqual(await p.evaluate(`!document.querySelector(".ov-ghost") && ${chosen} === ""`), true, 'a touch ends it for good'));

        // Out of view: it waits below the fold, plays once scrolled to, and waits again once scrolled away.
        const below = await h.openPage(browser, context, { width: 390 });
        await below.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        await below.goto(`${base}/below`, { maxMs: 5000 });
        await eventually(async () => assert.strictEqual(await below.evaluate('!!document.querySelector(".ov-ghost")'), true, 'the scene is set up (its cursor added, not shown)'));
        assert.deepStrictEqual(await changes(below, 2500), [], 'out of view: it does not play');
        assert.strictEqual(await below.evaluate(`${chosen} === "" && !document.querySelector(".ov-ghost.is-on")`), true, 'out of view: nothing chosen, no cursor shown');
        await below.evaluate('document.querySelector("[data-ov-ghost]").scrollIntoView({ block: "center" }); 1');
        await eventually(async () => assert.strictEqual(await below.evaluate(chosen), 'First', 'scrolled into view: it plays'));
        await below.evaluate('window.scrollTo(0, 0); 1');
        await eventually(async () => assert.strictEqual(await below.evaluate('!!document.querySelector(".ov-ghost.is-on")'), false, 'scrolled away: the cursor is not shown'));
        const awayAt = await below.evaluate(chosen);
        assert.deepStrictEqual(await changes(below, 3000), [], 'scrolled away: nothing chosen changes, the cursor stays hidden');
        assert.strictEqual(await below.evaluate(chosen), awayAt, 'scrolled away: the same step still chosen');
        // Motion turned Off while it plays: the cursor goes and nothing stays chosen.
        await below.evaluate('document.querySelector("[data-ov-ghost]").scrollIntoView({ block: "center" }); 1');
        await eventually(async () => assert.strictEqual(await below.evaluate('!!document.querySelector(".ov-ghost.is-on")'), true, 'back in view: it plays again'));
        // Read in the same task, once the attribute's observers have run: "at once", not at the end of a step.
        const offNow = await below.evaluate(`(async () => { document.documentElement.setAttribute('data-ov-motion', 'off'); await new Promise((r) => setTimeout(r, 0)); return ${chosen} === "" && !document.querySelector(".ov-ghost.is-on"); })()`);
        assert.strictEqual(offNow, true, 'Motion Off while it plays: it stops at once');
        assert.deepStrictEqual(await changes(below, 2500), [], 'Motion Off: it stays stopped');
        // The scene taken out of the page while it plays: it ends, and lets go of the document's listener.
        await below.evaluate("document.documentElement.removeAttribute('data-ov-motion'); 1");
        await eventually(async () => assert.strictEqual(await below.evaluate('!!document.querySelector(".ov-ghost.is-on")'), true, 'Motion on again: it plays on'));
        await below.evaluate('window.__scene = document.querySelector("[data-ov-ghost]"); __scene.remove(); 1');
        const docListeners = async () => {
            const { result } = await below.send('Runtime.evaluate', { expression: 'document' });
            return (await below.send('DOMDebugger.getEventListeners', { objectId: result.objectId })).listeners.map((l) => l.type);
        };
        await eventually(async () => assert.strictEqual(await below.evaluate('!__scene.querySelector(".ov-ghost") && !__scene.querySelector("[data-ov-ghost-on]")'), true, 'a removed scene: the cursor goes with it'));
        assert.deepStrictEqual((await docListeners()).filter((t) => t === 'visibilitychange'), [], 'a removed scene: no visibilitychange listener stays on the document');

        // Away from the view: Off chosen there still clears the chosen step by the time the scene is back; and a scene the
        // page removes while it is away (nothing scrolls, nothing fires) is not held by the document or <html>.
        const away = await h.openPage(browser, context, { width: 390 });
        await away.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        await away.goto(`${base}/below`, { maxMs: 5000 });
        await away.evaluate('document.querySelector("[data-ov-ghost]").scrollIntoView({ block: "center" }); 1');
        await eventually(async () => assert.strictEqual(await away.evaluate(chosen), 'First', 'away: it plays in view first'));
        await away.evaluate('window.scrollTo(0, 0); 1');
        await eventually(async () => assert.strictEqual(await away.evaluate('!!document.querySelector(".ov-ghost.is-on")'), false, 'away: scrolled far off, the cursor is not shown'));
        await away.evaluate("document.documentElement.setAttribute('data-ov-motion', 'off'); 1");
        await away.evaluate('document.querySelector("[data-ov-ghost]").scrollIntoView({ block: "center" }); 1');
        await eventually(async () => assert.strictEqual(await away.evaluate(`${chosen} === "" && !document.querySelector(".ov-ghost.is-on")`), true, 'Off chosen while away: back in view, nothing chosen, no cursor'));
        await away.evaluate("document.documentElement.removeAttribute('data-ov-motion'); window.scrollTo(0, 0); 1");
        await eventually(async () => assert.strictEqual(await away.evaluate('!!document.querySelector(".ov-ghost.is-on")'), false, 'away again: the cursor is not shown'));
        // Far off (more than 200 px past the view) and two frames on, so every observer has had its say before it goes.
        await eventually(async () => assert.strictEqual(await away.evaluate('document.querySelector("[data-ov-ghost]").getBoundingClientRect().top > innerHeight + 400'), true, 'away: far below the view'));
        await away.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))))');
        await away.evaluate('window.__gone = new WeakRef(document.querySelector("[data-ov-ghost]")); __gone.deref().remove(); 1');
        const awayListeners = async () => {
            const { result } = await away.send('Runtime.evaluate', { expression: 'document' });
            return (await away.send('DOMDebugger.getEventListeners', { objectId: result.objectId })).listeners.map((l) => l.type);
        };
        await eventually(async () => assert.deepStrictEqual((await awayListeners()).filter((t) => t === 'visibilitychange'), [], 'a scene removed while away: no visibilitychange listener on the document'));
        await eventually(async () => {
            await away.send('HeapProfiler.collectGarbage');
            assert.strictEqual(await away.evaluate('!__gone.deref()'), true, 'a scene removed while away: nothing holds it, it is collected');
        });

        // Calm (the device asks for less motion, no Motion choice on the page): the demo plays once, slower, and rests.
        const calm = await h.openPage(browser, context, { width: 390 });
        await calm.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await calm.goto(`${base}/`, { maxMs: 5000 });
        const calmSeen = [];
        let rested = false, rewritten = '';
        for (let k = 0; k < 80 && !rested; k++) {
            await wait(250);
            const now = await calm.evaluate(chosen);
            if (now && now !== calmSeen[calmSeen.length - 1]) calmSeen.push(now);
            // The last step chosen, and Calm written again (theme-loader re-applies the display on a change in another
            // tab): the demo's last step stays chosen; nothing cuts its rest short.
            if (now === 'Third' && !rewritten) {
                rewritten = await calm.evaluate(`(async () => { const before = ${chosen}; document.documentElement.setAttribute('data-ov-motion', 'reduced'); await new Promise((r) => setTimeout(r, 0)); return before + '>' + ${chosen}; })()`);
                assert.strictEqual(rewritten, 'Third>Third', 'Calm written again during the rest: the last step stays chosen');
            }
            rested = calmSeen.length === 3 && await calm.evaluate(`!document.querySelector(".ov-ghost") && ${chosen} === ""`);
        }
        assert.deepStrictEqual(calmSeen, ['First', 'Second', 'Third'], 'Calm: every step once, in order');
        assert.strictEqual(rewritten, 'Third>Third', 'Calm: the rewrite check ran');
        assert.ok(rested, 'Calm: after one pass the cursor rests and nothing stays chosen');
        assert.deepStrictEqual(await changes(calm, 4000), [], 'Calm: it does not start over');
        assert.strictEqual(await calm.evaluate(`!document.querySelector(".ov-ghost") && ${chosen} === ""`), true, 'Calm: still at rest');

        const still = await h.openPage(browser, context, { width: 390 });
        await still.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await still.goto(`${base}/still`, { maxMs: 5000 });
        await wait(1500);
        await eventually(async () => assert.strictEqual(await still.evaluate('!document.querySelector(".ov-ghost") && document.querySelectorAll("[data-ov-ghost-on]").length === 0'), true, 'motion off: no cursor at all'));
        const errors = p.state.errors.concat(below.state.errors, away.state.errors, calm.state.errors, still.state.errors).filter((e) => !/Failed to load resource/.test(e.text));
        assert.deepStrictEqual(errors, [], JSON.stringify(errors));
        console.log('motion-ghost-chrome: all checks passed');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
