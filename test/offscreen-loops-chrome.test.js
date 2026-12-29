'use strict';
const serveCss = require('./helpers/serve-css');
// 4.441.0 (the owner, 12-15: "improve resource usage overall on any pages"): an endless CSS animation off screen pauses
// until it is near view again. Chrome runs only what it paints on the GPU, so each loop off screen made the page restyle
// every frame (Live's phone home: 452 restyled frames in 8 s, 87 with them paused). In a real headless Chrome with
// theme-loader.js: a loop far below the fold (on the element and on its ::after) is paused and marked, one on screen
// and a finite one are left alone, scrolling to it plays it again, and a removed element is let go. 12-29: each is found as it
// starts, a loop that starts late too, and the page's animations are never listed (document.getAnimations() restyled all of
// Live's phone home, 180 to 410 ms each at 4x, 1.5 s and 5 s in). Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('offscreen-loops-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<script>{ const all = Document.prototype.getAnimations; window.__listings = 0; window.__all = () => all.call(document);
  Document.prototype.getAnimations = function () { window.__listings++; return all.call(this); };
  window.__letGo = []; window.__starts = 0; const un = IntersectionObserver.prototype.unobserve;
  IntersectionObserver.prototype.unobserve = function (t) { window.__letGo.push(t.id); return un.call(this, t); };
  document.addEventListener('animationstart', () => window.__starts++, true); }</script>
<script src="/theme-loader.js"></script>
<style>
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes glow { from { opacity: .2; } to { opacity: 1; } }
  .loop { width: 40px; height: 40px; background: #888; animation: spin 2s linear infinite; }
  .glow { width: 40px; height: 40px; position: relative; }
  .glow::after { content: ''; position: absolute; inset: 0; background: #f80; animation: glow 1s ease-in-out infinite alternate; }
  .once { width: 40px; height: 40px; animation: spin 60s linear 1; }
  .spacer { height: 3000px; }
</style></head><body>
<div id="top" class="loop"></div><div id="once-far-host"></div>
<div class="spacer"></div>
<div id="far" class="loop"></div><div id="far-glow" class="glow"></div><div id="once" class="once"></div><div id="late"></div>
<script>setTimeout(() => document.getElementById('late').className = 'loop', 2500);</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (u === '/theme-loader.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'theme-loader.js'))); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-offscreen-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    const state = (id) => `(() => { const el = document.getElementById('${id}'); const a = __all().find((x) => x.effect && x.effect.target === el);
        return (el.hasAttribute('data-ov-offscreen') ? 'marked' : 'plain') + ':' + (a ? a.playState : 'none'); })()`;
    let failed = 0;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 600, height: 400 });
        await p.goto(`${base}/`, { maxMs: 6000 });
        assert.ok(await until(p, `${state('far')} === 'marked:paused'`), `a loop far below is paused (${await p.evaluate(state('far'))})`);
        assert.strictEqual(await p.evaluate(state('far-glow')), 'marked:paused', 'a loop on its ::after too');
        assert.strictEqual(await p.evaluate(state('top')), 'plain:running', 'one on screen plays');
        assert.strictEqual(await p.evaluate(state('once')), 'plain:running', 'a finite animation is left alone (it ends by itself)');
        assert.ok(await until(p, `${state('late')} === 'marked:paused'`), `a loop that starts late is found as it starts (${await p.evaluate(state('late'))})`);
        await wait(Math.max(0, 5600 - await p.evaluate('performance.now()')));
        assert.strictEqual(await p.evaluate('__listings'), 0, "theme-loader never lists the page's animations (each listing restyles the whole page)");
        // Scrolled near, it plays again.
        await p.evaluate("document.getElementById('far').scrollIntoView(), true");
        assert.ok(await until(p, `${state('far')} === 'plain:running'`), `scrolled to, it plays (${await p.evaluate(state('far'))})`);
        assert.ok(await until(p, `${state('top')} === 'marked:paused'`), 'and the one now far above pauses');
        // Back on screen, the top one plays again.
        await p.evaluate('window.scrollTo(0, 0), true');
        assert.ok(await until(p, `${state('top')} === 'plain:running'`), 'back at the top it plays again');
        // detached-loop-without-later-animation: a watched loop taken off the page is let go (the observer no longer holds
        // it) as it goes, with no other animation starting after it; 'far' and 'late' are off screen, so no intersection
        // change reports them. Before, they stayed watched until some unrelated animation started.
        const starts = await p.evaluate('__starts');
        await p.evaluate("document.getElementById('far').remove(), document.getElementById('late').remove(), true");
        assert.ok(await until(p, "__letGo.includes('far') && __letGo.includes('late')", 3000), `a removed loop is let go without a later animation (${await p.evaluate('JSON.stringify(__letGo)')})`);
        assert.strictEqual(await p.evaluate('__starts'), starts, 'no animation started after the removal');
        assert.ok(!(await p.evaluate("__letGo.includes('top') || __letGo.includes('far-glow')")), 'the loops still on the page stay watched');
        assert.ok(await p.evaluate("document.getElementById('top').getAnimations()[0].playState === 'running'"), 'a removed element: the page keeps going');
        console.log('offscreen-loops-chrome: loops off screen pause, on screen play, scrolling brings them back');
    } catch (err) {
        failed = 1;
        console.error('offscreen-loops-chrome FAILED:', err && err.message);
    } finally {
        await browser.close().catch(() => {});
        server.close();
        process.exit(failed);
    }
})();
