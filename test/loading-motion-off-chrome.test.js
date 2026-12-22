'use strict';
const serveCss = require('./helpers/serve-css');
// loading.js keeps its words true when Motion off is chosen mid-change (plan card W1-R02). A changing label fades out
// and the new words arrive 160 ms later; before, that timer wrote what it was given even when something newer had come:
// a change queued in Full, then Off, then a failure inside 160 ms showed "Rendering" under role=alert, and going back to
// the words already shown still let the queued ones land. In a real headless Chrome with theme-loader.js (the real
// Motion setting) and the stock loader, at 390 and 1280 px in Paper and Vibe: the failure, its role and a working Retry
// (by keyboard) stay right at once and after every timer; already Off; Full → Calm → Off; going back to the shown words;
// label and line changed apart; done; destroy and mount again. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('loading-motion-off-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Loading</title><link rel="icon" href="data:,">
<script src="/theme-loader.js"></script></head><body><div id="host" style="position:fixed;inset:0"></div><script src="/loading.js"></script>
<script>
  const host = document.getElementById('host'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const motion = (m) => OpenVibeThemeLoader.display.set({ motion: m }, { local: true });
  const read = (l) => { const b = l.element, t = b.querySelector('.ovld-label'), s = b.querySelector('.ovld-sub');
    return { label: t.textContent, sub: s.textContent, role: b.getAttribute('role'), failed: b.classList.contains('is-failed'),
      seen: getComputedStyle(t).opacity === '1' && getComputedStyle(s).opacity === '1', in: b.isConnected }; };
  window.retried = 0;
  window.run = async () => {
    const out = {};
    // The card's case: a change queued in Full, Off chosen, a failure before 160 ms.
    motion('full');
    let l = OpenVibeLoading.mount(host, { label: 'Connecting', sub: 'Getting your viewer ready' });
    l.update({ label: 'Rendering', sub: 'Drawing the first frame' });
    await wait(40); motion('off');
    l.fail({ title: 'Could not connect', detail: 'The stream is offline', actions: [{ label: 'Try again', onClick: () => {
      window.retried++; l.destroy(); window.again = OpenVibeLoading.mount(host, { label: 'Connecting', sub: 'Trying again' }); } }, { label: 'Copy details', onClick() {} }] });
    out.failNow = read(l); await wait(400); out.failLater = read(l);
    const acts = [...l.element.querySelectorAll('.ovld-acts button')];
    out.names = acts.map((b) => (b.getAttribute('aria-label') || b.textContent).trim());
    out.retry = acts[0].getBoundingClientRect().height;
    // Already Off: each change is there at once.
    let m = OpenVibeLoading.mount(document.createElement('div'), { label: 'Connecting' });
    m.update({ label: 'Rendering' }); out.offNow = read(m).label; m.destroy();
    // Full, then Calm (it still fades), then Off: the newest words, at once and after every timer.
    motion('full'); m = OpenVibeLoading.mount(document.body.appendChild(document.createElement('div')), { label: 'Connecting' });
    m.update({ label: 'Joining' }); await wait(30); motion('reduced'); m.update({ label: 'Buffering' }); out.calmQueued = read(m).label;
    await wait(30); motion('off'); m.update({ label: 'Playing soon' }); out.chainNow = read(m).label; await wait(400); out.chainLater = read(m); m.destroy();
    // Back to the words on screen: the queued ones never land.
    motion('full'); m = OpenVibeLoading.mount(document.body.appendChild(document.createElement('div')), { label: 'Connecting', sub: 'One moment' });
    m.update({ label: 'Rendering' }); await wait(40); m.update({ label: 'Connecting' }); out.backNow = read(m).label; await wait(400); out.backLater = read(m);
    // The label and the line changed apart, inside one fade: both land, neither undoes the other.
    m.update({ label: 'Rendering' }); await wait(40); m.update({ sub: 'Almost there' }); await wait(400); out.burst = read(m);
    motion('off'); m.update({ label: 'Ready' }); m.update({ sub: 'Starting' }); out.burstOff = read(m);
    // Done with a change queued: the newest words stay while it fades, then it goes.
    motion('full'); m.update({ label: 'Done soon' }); m.done(); out.doneNow = read(m).label; await wait(1000); out.doneGone = !read(m).in;
    // Destroyed with a change queued, then mounted again in the same place: the old timer touches neither.
    const old = OpenVibeLoading.mount(document.body.appendChild(document.createElement('div')), { label: 'Connecting' });
    old.update({ label: 'Rendering' }); const place = old.element.parentNode; old.destroy();
    const fresh = OpenVibeLoading.mount(place, { label: 'Waiting' }); await wait(400);
    out.remount = { old: read(old).label, fresh: read(fresh).label, boxes: place.querySelectorAll('.ovld').length };
    motion('off');
    return out;
  };
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (u === '/theme-loader.js' || u === '/loading.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.slice(1)))); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-loading-off-')) });
    let failed = 0;
    try {
        for (const [width, theme] of [[390, 'paper'], [1280, 'vibe'], [390, 'vibe'], [1280, 'paper']]) {
            const at = `${width} px, ${theme}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: width === 390 ? 844 : 800 });
            await p.goto(`${base}/`, { maxMs: 6000 });
            await h.eventually(async () => assert.ok(await p.evaluate(`!!window.OpenVibeLoading && !!window.OpenVibeThemeLoader && OpenVibeThemeLoader.apply('${theme}')`), 'the loader and theme are there'));
            const o = await p.evaluate('run()', 20000);
            const failure = { label: 'Could not connect', sub: 'The stream is offline', role: 'alert', failed: true, seen: true, in: true };
            assert.deepStrictEqual(o.failNow, failure, `${at}: the failure is there at once (${JSON.stringify(o.failNow)})`);
            assert.deepStrictEqual(o.failLater, failure, `${at}: and no earlier timer brings "Rendering" back (${JSON.stringify(o.failLater)})`);
            assert.deepStrictEqual(o.names, ['Try again', 'Copy details'], `${at}: each action has a name`);
            assert.ok(o.retry >= 34, `${at}: Retry is a real target (${o.retry})`);
            assert.strictEqual(o.offNow, 'Rendering', `${at}: already Off, a change is there at once`);
            assert.strictEqual(o.calmQueued, 'Connecting', `${at}: Calm still fades (the words wait)`);
            assert.strictEqual(o.chainNow, 'Playing soon', `${at}: Full → Calm → Off, the newest words at once`);
            assert.strictEqual(o.chainLater.label, 'Playing soon', `${at}: and after every timer (${o.chainLater.label})`);
            assert.ok(o.chainLater.seen, `${at}: and visible, not left faded`);
            assert.strictEqual(o.backNow, 'Connecting', `${at}: going back to the shown words`);
            assert.deepStrictEqual([o.backLater.label, o.backLater.role, o.backLater.seen], ['Connecting', 'status', true], `${at}: the queued "Rendering" never lands (${o.backLater.label})`);
            assert.deepStrictEqual([o.burst.label, o.burst.sub], ['Rendering', 'Almost there'], `${at}: a label and a line changed apart both land`);
            assert.deepStrictEqual([o.burstOff.label, o.burstOff.sub], ['Ready', 'Starting'], `${at}: and under Off`);
            assert.strictEqual(o.doneNow, 'Done soon', `${at}: done shows the newest words while it fades`);
            assert.ok(o.doneGone, `${at}: then it goes`);
            assert.deepStrictEqual(o.remount, { old: 'Connecting', fresh: 'Waiting', boxes: 1 }, `${at}: a destroyed loader is left alone and the new one keeps its words`);
            // Retry by keyboard: Tab reaches it, Enter runs it, and the loader mounted again says so.
            const key = async (k, code) => { await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: code, ...(k === 'Enter' ? { text: '\r' } : {}) }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code }); };
            await key('Tab', 9);
            await h.eventually(async () => assert.strictEqual(await p.evaluate("document.activeElement.textContent.trim()"), 'Try again', `${at}: Tab reaches Try again`));
            await key('Enter', 13);
            await h.eventually(async () => assert.deepStrictEqual(await p.evaluate("[window.retried, document.querySelectorAll('#host .ovld').length, document.querySelector('#host .ovld-label').textContent, document.querySelector('#host .ovld').getAttribute('role')]"),
                [1, 1, 'Connecting', 'status'], `${at}: Enter runs Retry once and the loader starts again`));
            assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${at}: no sideways scroll`);
            await p.close().catch(() => {});
        }
        console.log('loading-motion-off-chrome: Off and failures are true at once; no older timer overwrites them (390/1280, Paper/Vibe)');
    } catch (err) {
        failed = 1;
        console.error('loading-motion-off-chrome FAILED:', err && err.message);
    } finally {
        await browser.close().catch(() => {});
        server.close();
        process.exit(failed);
    }
})();
