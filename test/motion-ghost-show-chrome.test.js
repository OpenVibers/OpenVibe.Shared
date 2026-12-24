'use strict';
const serveCss = require('./helpers/serve-css');
// "Show me" for the ghost cursor (motion.js [data-ov-ghost][data-ov-ghost-show]) in a real headless Chrome: under Off,
// under the device's reduce-motion setting and under a chosen Calm the demo does not play by itself, a line after it says
// which of the three is why, and "Show me" plays it once (twice pressed, still once), then rests with the setting
// untouched. Touching the scene ends a play. With motion on it plays by itself and has no line, until Off is chosen.
// A scene without the mark keeps today's behaviour. Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('motion-ghost-show-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const page = ({ motion = '', show = true, calm = false, long = false } = {}) => `<!doctype html><html lang="en"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><title>ghost</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:40px 16px;font:15px system-ui}.pick{max-width:340px;display:grid;gap:8px}.row{display:block;padding:12px;border:1px solid #888}</style>
${calm ? '<script>window.OpenVibeThemeLoader = { display: { get: () => ({ motion: "reduced" }) } };</script>' : ''}
<script src="/motion.js" defer></script></head><body><div class="pick" data-ov-ghost${show ? ' data-ov-ghost-show' : ''}>
<span class="row" data-ov-ghost-step="2">Second</span><span class="row" data-ov-ghost-step="1">First</span><span class="row" data-ov-ghost-step="3">Third</span>
</div>${long ? '<div style="height:4000px"></div>' : ''}</body></html>`;
const PAGES = {
    '/off': page({ motion: 'off' }),
    '/device': page(),
    '/calm': page({ motion: 'reduced', calm: true }),
    '/full': page(),
    '/plain-off': page({ motion: 'off', show: false }),
    '/off-long': page({ motion: 'off', long: true }),
};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/motion.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'motion.js'))); }
    res.writeHead(PAGES[req.url] ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(PAGES[req.url] || '');
});

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ghost-show-'));
    const browser = await h.launch({ tmpDir });
    const chosen = 'Array.from(document.querySelectorAll("[data-ov-ghost-on]")).map((e) => e.textContent).join(",")';
    const line = 'document.querySelector(".ov-ghost-show p") ? document.querySelector(".ov-ghost-show p").textContent : ""';
    // Every step chosen, in order, over a window of ms, recorded in the page (a flicker counts too).
    const record = (p, ms) => p.evaluate(`new Promise((done) => {
        const seen = [];
        const at = () => { const now = ${chosen}; if (now !== seen[seen.length - 1]) seen.push(now); };
        const mo = new MutationObserver(at);
        mo.observe(document.querySelector('[data-ov-ghost]'), { subtree: true, attributes: true, attributeFilter: ['data-ov-ghost-on'] });
        setTimeout(() => { mo.disconnect(); done(seen.filter(Boolean)); }, ${ms});
    })`, ms + 5000);
    const open = async (url, reduce) => {
        const p = await h.openPage(browser, context, { width: 390 });
        await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
        await p.goto(`${base}${url}`, { maxMs: 5000 });
        return p;
    };
    const pages = [];
    let context;
    try {
        context = await browser.newContext();

        // Off: still, says so, and Show me plays it once (pressed twice, still once), then rests.
        const off = await open('/off', false);
        pages.push(off);
        await eventually(async () => assert.strictEqual(await off.evaluate(line), 'Motion is off, so this demo is still.', 'Off: the line says why'));
        assert.deepStrictEqual(await record(off, 2500), [], 'Off: it does not play by itself');
        const box = await off.evaluate('(() => { const b = document.querySelector(".ov-ghost-play"); const r = b.getBoundingClientRect(); return { text: b.textContent, h: r.height, inScene: !!b.closest("[data-ov-ghost]") }; })()');
        assert.strictEqual(box.text, 'Show me');
        assert.ok(box.h >= 44, `Show me is a 44 px target (${box.h})`);
        assert.strictEqual(box.inScene, false, 'the button is outside the scene, so pressing it is not "touching the demo"');
        assert.strictEqual(await off.evaluate('document.documentElement.scrollWidth'), 390, 'the page stays its width');
        const played = record(off, 9000);
        await off.evaluate('document.querySelector(".ov-ghost-play").click(); 1');
        await eventually(async () => assert.strictEqual(await off.evaluate(line), 'Showing it once.', 'pressed: the line says it plays'));
        assert.strictEqual(await off.evaluate('document.querySelector("[data-ov-ghost]").hasAttribute("data-fx-demo")'), true, 'it plays inside the demo scope, so it glides under Off');
        // Pressed again while it plays: the one play goes on, it does not start over or add a second.
        await eventually(async () => assert.strictEqual(await off.evaluate(chosen), 'Second', 'it reaches the second step'));
        await off.evaluate('document.querySelector(".ov-ghost-play").click(); 1');
        assert.deepStrictEqual(await played, ['First', 'Second', 'Third'], 'Show me, pressed again mid-play: one round, in order');
        await eventually(async () => assert.strictEqual(await off.evaluate(`${chosen} === "" && !document.querySelector(".ov-ghost.is-on")`), true, 'after the round: nothing chosen, no cursor'));
        assert.strictEqual(await off.evaluate(line), 'Motion is off, so this demo is still.', 'after the round: the line is back');
        assert.strictEqual(await off.evaluate('document.querySelector("[data-ov-ghost]").hasAttribute("data-fx-demo") || document.documentElement.getAttribute("data-ov-motion")'), 'off', 'the demo scope is let go and Motion is still Off');
        assert.deepStrictEqual(await record(off, 3000), [], 'after the round it stays still');
        // Touching the scene ends a play asked for, and Show me still works after.
        await off.evaluate('document.querySelector(".ov-ghost-play").click(); 1');
        await eventually(async () => assert.strictEqual(await off.evaluate(chosen), 'First', 'pressed again: it plays again'));
        await off.evaluate('document.querySelector(".row").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); 1');
        await eventually(async () => assert.strictEqual(await off.evaluate(`${chosen} === "" && !document.querySelector(".ov-ghost.is-on")`), true, 'a touch ends the play'));
        assert.deepStrictEqual(await record(off, 2500), [], 'and it stays ended');
        assert.strictEqual(await off.evaluate(line), 'Motion is off, so this demo is still.', 'a touch: the line and Show me are back');

        // The device asks for less motion (no Motion choice on the page): the line names the device.
        const device = await open('/device', true);
        pages.push(device);
        await eventually(async () => assert.strictEqual(await device.evaluate(line), 'Your device asks for less motion, so this demo is still.', 'the device: the line says it is the device'));
        assert.deepStrictEqual(await record(device, 2500), [], 'the device asks for less: it does not play by itself');
        const calmPlay = record(device, 12000);
        await device.evaluate('document.querySelector(".ov-ghost-play").click(); 1');
        assert.deepStrictEqual(await calmPlay, ['First', 'Second', 'Third'], 'the device asks for less: Show me plays one round, slower');

        // Calm chosen by the person (the device asks too): the line names Calm, not the device.
        const calm = await open('/calm', true);
        pages.push(calm);
        await eventually(async () => assert.strictEqual(await calm.evaluate(line), 'Calm is on, so this demo is still.', 'Calm chosen: the line says it is Calm'));

        // Motion on: it plays by itself, no line; Off chosen while it plays stops it at once and the line appears.
        const full = await open('/full', false);
        pages.push(full);
        await eventually(async () => assert.strictEqual(await full.evaluate(chosen), 'First', 'motion on: it plays by itself'));
        assert.strictEqual(await full.evaluate('document.querySelector(".ov-ghost-show").hidden'), true, 'motion on: no line, no button');
        // A hidden tab: a Show me scene playing by itself waits too, and plays on once the tab is shown.
        await full.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); 1");
        assert.strictEqual(await full.evaluate('!!document.querySelector(".ov-ghost.is-on")'), false, 'a hidden tab: the cursor is not shown');
        const hiddenAt = await full.evaluate(chosen);
        assert.deepStrictEqual(await record(full, 3000), [], 'a hidden tab: nothing chosen changes');
        assert.strictEqual(await full.evaluate(chosen), hiddenAt, 'a hidden tab: the same step still chosen');
        await full.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); 1");
        await eventually(async () => assert.notStrictEqual(await full.evaluate(chosen), hiddenAt, 'the tab shown again: it plays on'));
        const offNow = await full.evaluate(`(async () => { document.documentElement.setAttribute('data-ov-motion', 'off'); await new Promise((r) => setTimeout(r, 0)); return ${chosen} === "" && !document.querySelector(".ov-ghost.is-on"); })()`);
        assert.strictEqual(offNow, true, 'Off chosen while it plays: still at once');
        assert.deepStrictEqual(await record(full, 3000), [], 'and it stays still');
        assert.strictEqual(await full.evaluate(`!document.querySelector(".ov-ghost-show").hidden && (${line})`), 'Motion is off, so this demo is still.', 'Off chosen: the line appears');

        // No mark: today's behaviour, no line, no cursor under Off.
        const plain = await open('/plain-off', false);
        pages.push(plain);
        // Wait for enhance() to have taken the scene (its mark is set in the same task ghost() runs), not a guessed sleep.
        const bare = '!document.querySelector(".ov-ghost-show") && !document.querySelector(".ov-ghost")';
        await eventually(async () => assert.strictEqual(await plain.evaluate(`document.querySelector("[data-ov-ghost]").dataset.ovGhost === "1" && ${bare}`), true, 'without data-ov-ghost-show: enhanced, nothing added under Off'));
        assert.deepStrictEqual(await record(plain, 1200), [], 'without data-ov-ghost-show: it does not play under Off');
        assert.strictEqual(await plain.evaluate(bare), true, 'without data-ov-ghost-show: still nothing added later');

        // Scrolled away just after the last step (before the round had ended) and back: still one round, never a second
        // nobody asked for under Off; while away the line is already back, not "Showing it once." with Show me dead.
        const away = await open('/off-long', false);
        pages.push(away);
        await eventually(async () => assert.strictEqual(await away.evaluate(line), 'Motion is off, so this demo is still.'));
        const trip = await away.evaluate(`new Promise((done) => {
            const seen = []; let gone = false, lineAway = '';
            const mo = new MutationObserver(() => {
                const now = ${chosen}; if (now !== seen[seen.length - 1]) seen.push(now);
                if (now === 'Third' && !gone) { gone = true; scrollTo(0, 3000); setTimeout(() => { lineAway = ${line}; scrollTo(0, 0); }, 400); }
            });
            mo.observe(document.querySelector('[data-ov-ghost]'), { subtree: true, attributes: true, attributeFilter: ['data-ov-ghost-on'] });
            document.querySelector('.ov-ghost-play').click();
            setTimeout(() => { mo.disconnect(); done({ seen: seen.filter(Boolean), lineAway, line: ${line}, disabled: document.querySelector('.ov-ghost-play').getAttribute('aria-disabled') }); }, 10000);
        })`, 15000);
        assert.deepStrictEqual(trip.seen, ['First', 'Second', 'Third'], 'away at the end and back: one round, not a second');
        assert.strictEqual(trip.lineAway, 'Motion is off, so this demo is still.', 'away at the end: the round is over');
        assert.strictEqual(trip.line, 'Motion is off, so this demo is still.');
        assert.strictEqual(trip.disabled, 'false', 'Show me works again');
        // The tab hidden just after the last step and shown again: the same, one round, never a second.
        const tab = await away.evaluate(`new Promise((done) => {
            const seen = []; let hid = false, lineHidden = '';
            const mo = new MutationObserver(() => {
                const now = ${chosen}; if (now !== seen[seen.length - 1]) seen.push(now);
                if (now === 'Third' && !hid) {
                    hid = true;
                    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
                    setTimeout(() => { lineHidden = ${line}; delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }, 400);
                }
            });
            mo.observe(document.querySelector('[data-ov-ghost]'), { subtree: true, attributes: true, attributeFilter: ['data-ov-ghost-on'] });
            document.querySelector('.ov-ghost-play').click();
            setTimeout(() => { mo.disconnect(); done({ seen: seen.filter(Boolean), lineHidden, disabled: document.querySelector('.ov-ghost-play').getAttribute('aria-disabled') }); }, 10000);
        })`, 15000);
        assert.deepStrictEqual(tab.seen, ['First', 'Second', 'Third'], 'a hidden tab at the end and back: one round, not a second');
        assert.strictEqual(tab.lineHidden, 'Motion is off, so this demo is still.', 'a hidden tab at the end: the round is over');
        assert.strictEqual(tab.disabled, 'false', 'Show me works again after a hidden tab');

        // The page swaps the scene for a new one and enhances again (in view, then out of view): one line, one Show me.
        const swap = (p) => p.evaluate(`(async () => {
            const old = document.querySelector('[data-ov-ghost]');
            const fresh = document.createElement('div'); fresh.className = 'pick'; fresh.setAttribute('data-ov-ghost', ''); fresh.setAttribute('data-ov-ghost-show', '');
            fresh.innerHTML = '<span class="row" data-ov-ghost-step="1">First</span><span class="row" data-ov-ghost-step="2">Second</span>';
            old.replaceWith(fresh); OpenVibeMotion.enhance(document);
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            return document.querySelectorAll('.ov-ghost-show').length;
        })()`);
        assert.strictEqual(await swap(away), 1, 'the scene swapped in view: one Show me, not a dead one beside it');
        await away.evaluate('scrollTo(0, 3000); 1');
        assert.strictEqual(await swap(away), 1, 'the scene swapped out of view: one Show me');
        await away.evaluate('scrollTo(0, 0); 1');
        await eventually(async () => assert.strictEqual(await away.evaluate(line), 'Motion is off, so this demo is still.', 'the new scene has its line'));
        await away.evaluate('document.querySelector(".ov-ghost-play").click(); 1');
        await eventually(async () => assert.strictEqual(await away.evaluate(chosen), 'First', "the line's Show me plays the new scene"));

        const errors = pages.flatMap((p) => p.state.errors).filter((e) => !/Failed to load resource/.test(e.text));
        assert.deepStrictEqual(errors, [], JSON.stringify(errors));
        console.log('motion-ghost-show-chrome: all checks passed');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
