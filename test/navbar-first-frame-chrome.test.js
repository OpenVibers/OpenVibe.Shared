'use strict';
const serveCss = require('./helpers/serve-css');
// The navbar's first render reads no layout (4.347.0). Read while a page was still being built, the bar's at-the-top
// check (scrollY, its computed position, its height) and the first field-ring scan (every field's box) forced a layout of
// the whole page that the next frame did again: on a live channel on a phone at 4x CPU the navbar's task was ~275 ms of
// CPU, ~166 ms without them (11-28). They run in the next frame now, before its paint, so nothing is drawn without them.
// A real Chrome: layout reads are counted while init runs; after one frame the bar is at the top, the field marked and
// --ovnav-real-h set; a bar re-rendered further down keeps its scrolled state.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-first-frame-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>First frame</title><link rel="icon" href="data:,">
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });</script>
<style>body { margin: 0; background: #0b0f17; color: #e6edf7; font: 15px system-ui; } .pill { display: flex; padding: 4px 8px; border: 1px solid #334; border-radius: 999px; margin: 16px; }
.pill input { flex: 1; min-width: 0; padding: 8px; border: 1px solid #445; } .tall { height: 4000px; }</style>
<script src="/shared/navbar.js"></script></head><body>
<div id="navbar-mount"></div>
<div class="pill"><input id="field" type="search" aria-label="Find"></div>
<div class="tall"></div>
<script>
// Count the reads that force a layout while init runs (and only then).
window.__reads = [];
const watch = (obj, name, label) => {
    const d = Object.getOwnPropertyDescriptor(obj, name);
    if (!d) return;
    if (d.get) Object.defineProperty(obj, name, { configurable: true, get() { if (window.__counting) window.__reads.push(label); return d.get.call(this); } });
    else if (typeof d.value === 'function') obj[name] = function () { if (window.__counting) window.__reads.push(label); return d.value.apply(this, arguments); };
};
watch(Element.prototype, 'getBoundingClientRect', 'getBoundingClientRect');
watch(HTMLElement.prototype, 'offsetHeight', 'offsetHeight');
watch(window, 'scrollY', 'scrollY');
watch(window, 'getComputedStyle', 'getComputedStyle');
window.__counting = true;
OpenVibeNavbar.init({ service: 'site', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });
window.__counting = false;
window.__atInit = { top: document.querySelector('.openvibe-navbar').classList.contains('ovnav-top') };
</script>
</body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-first-frame-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const reads = JSON.parse(await p.evaluate('JSON.stringify(window.__reads)'));
        const layoutReads = reads.filter((r) => r !== 'getComputedStyle');
        assert.deepStrictEqual(layoutReads, [], `init read no layout (${reads.join(', ') || 'nothing'})`);
        assert.strictEqual(await p.evaluate('window.__atInit.top'), true, 'the first bar starts at the top');

        // One frame later (before its paint): the checks have run.
        const after = JSON.parse(await p.evaluate(`new Promise((ok) => requestAnimationFrame(() => ok(JSON.stringify({
            top: document.querySelector('.openvibe-navbar').classList.contains('ovnav-top'),
            field: document.getElementById('field').dataset.ovField || null,
            h: document.documentElement.style.getPropertyValue('--ovnav-real-h') }))))`));
        assert.strictEqual(after.top, true, 'at the top after the frame');
        assert.strictEqual(after.field, 'inner', 'the field inside a ringed pill is marked in the first frame');
        assert.match(after.h, /^\d+px$/, '--ovnav-real-h is set in the first frame');

        // Scrolled down, a re-render keeps the scrolled state, and the frame confirms it.
        await p.evaluate("window.scrollTo(0, 1500), new Promise((ok) => setTimeout(ok, 200))");
        assert.strictEqual(await p.evaluate("document.querySelector('.openvibe-navbar').classList.contains('ovnav-top')"), false, 'scrolled: not at the top');
        const rerender = JSON.parse(await p.evaluate(`(() => { OpenVibeNavbar.setUser(null); const now = document.querySelector('.openvibe-navbar').classList.contains('ovnav-top');
            return new Promise((ok) => requestAnimationFrame(() => ok(JSON.stringify({ now, frame: document.querySelector('.openvibe-navbar').classList.contains('ovnav-top') })))); })()`));
        assert.deepStrictEqual(rerender, { now: false, frame: false }, 'a bar re-rendered further down stays in its scrolled state');

        // Page state as classes on html, not html:has() (4.347.0): a phone's bar going away down the page sets
        // html.ov-nav-hidden, and coming back clears it.
        await p.evaluate("window.scrollTo(0, 2500), new Promise((ok) => setTimeout(ok, 250))");
        const away = JSON.parse(await p.evaluate("JSON.stringify([document.querySelector('.openvibe-navbar').classList.contains('ovnav-hide'), document.documentElement.classList.contains('ov-nav-hidden')])"));
        assert.deepStrictEqual(away, [true, true], 'reading down: the bar away, html.ov-nav-hidden set');
        await p.evaluate("window.scrollTo(0, 2000), new Promise((ok) => setTimeout(ok, 250))");
        const back = JSON.parse(await p.evaluate("JSON.stringify([document.querySelector('.openvibe-navbar').classList.contains('ovnav-hide'), document.documentElement.classList.contains('ov-nav-hidden')])"));
        assert.deepStrictEqual(back, [false, false], 'scrolling up: the bar back, the class cleared');
        const css = fs.readFileSync(path.join(ROOT, 'kit.css'), 'utf8') + fs.readFileSync(path.join(ROOT, 'appbar.js'), 'utf8') + fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
        assert.ok(!/html(\.[\w-]+)*:has\(/.test(css), 'no html:has() rule left in kit.css, appbar.js or navbar.js');
        console.log(`navbar-first-frame-chrome: init read no layout (${reads.length} style reads), the top state, the field mark and the bar height land in the first frame; html.ov-nav-hidden follows the bar`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
