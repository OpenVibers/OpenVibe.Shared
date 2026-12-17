'use strict';
// Task W (the owner: icons flicker and go invisible when moving between pages and sites). In a real headless Chrome:
//   - navbar init preloads and starts nav-icons.js at once and stores the adopted icon set (and the ov-glyphs drawing
//     the bar needed) in localStorage under NAV_ICONS_REV;
//   - the next page on that site paints every bar icon from the cache synchronously, with the icon scripts blocked,
//     so no empty slot ever appears.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-icon-cache-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const REV = crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'nav-icons.js'))).digest('hex').slice(0, 12);
const KEY = `ov_nav_icons_${REV}`;
const LINKS = [
    { id: 'camera', label: 'Camera', href: '/camera', icon: 'fa-camera' },
    { id: 'links', label: 'Links', href: '/links', icon: 'fa-link' },
    { id: 'look', label: 'Look', href: '/look', icon: 'eye' },
];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body style="margin:0">
<div id="navbar-mount"></div>
<script>window.fetch = async () => new Response('{}', { status: 404 });</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'site', auth: 'external', apiBase: 'https://openvibe.network', user: null, links: ${JSON.stringify(LINKS)}, countViews: false, notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false, search: false });</script>
</body></html>`;
const requests = [];
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    requests.push(u);
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) {
            res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
            return res.end(fs.readFileSync(f));
        }
        res.writeHead(404); return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-iconcache-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    try {
        const context = await browser.newContext();
        const first = await h.openPage(browser, context, { width: 1280, height: 700 });
        await first.goto(`${base}/`, { maxMs: 8000 });
        assert.ok(await until(first, "!!document.querySelector('.openvibe-navbar-links a .icon svg')"), 'the bar is drawn');
        assert.ok(await until(first, `(() => { try { const c = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || 'null'); return !!(c && c.icons && c.glyphs && c.glyphs.eye); } catch { return false; } })()`), 'the adopted set and the bar glyph are cached under NAV_ICONS_REV');
        const cached = await first.evaluate(`(() => { const c = JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})); return { icons: !!c.icons['fa-camera'], glyph: c.glyphs.eye[0], preload: (() => { const l = document.getElementById('ov-nav-icons-preload'); return l && { rel: l.rel, as: l.as, href: l.getAttribute('href') }; })() }; })()`);
        assert.ok(cached.icons, 'the adopted icon set is in the cache');
        assert.ok(cached.glyph && cached.glyph.length > 10, 'the glyph the bar drew is in the cache');
        assert.deepStrictEqual(cached.preload, { rel: 'preload', as: 'script', href: `${base}/shared/nav-icons.js?v=${REV}` }, 'nav-icons.js is preloaded as soon as the bar starts');
        const timing = await first.evaluate(`(() => { const e = performance.getEntriesByType('resource').find((r) => /nav-icons\\.js/.test(r.name)); return e ? { start: Math.round(e.startTime), dcl: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd) } : null; })()`);
        assert.ok(timing && timing.start <= timing.dcl, `nav-icons.js starts fetching before DOMContentLoaded (${JSON.stringify(timing)})`);
        assert.ok(requests.some((u) => u.startsWith('/shared/nav-icons.js')), 'nav-icons.js is requested on the first visit');
        assert.ok(requests.some((u) => u.startsWith('/shared/ov-glyphs.js')), 'ov-glyphs.js is requested for the bar glyph');

        // The next page on the same site: both icon scripts are blocked, yet every bar icon is already drawn from localStorage.
        const second = await h.openPage(browser, context, { width: 1280, height: 700, block: ['*/shared/nav-icons.js*', '*/shared/ov-glyphs.js*'] });
        await second.goto(`${base}/next`, { maxMs: 8000 });
        assert.ok(await until(second, "!!document.querySelector('.openvibe-navbar-links')"), 'the next page bar is drawn');
        const icons = await second.evaluate(`[...document.querySelectorAll('.openvibe-navbar-links a .icon')].map((i) => { const el = i.firstElementChild; return { text: i.parentElement.textContent.trim(), tag: el && el.tagName, drawn: !!(el && el.tagName === 'svg' && el.childElementCount > 0), lazy: !!i.querySelector('[data-ovnav-ic]'), glyph: !!i.querySelector('[data-ov-icon]') }; })`);
        assert.strictEqual(icons.length, 3, `three bar links (${JSON.stringify(icons)})`);
        for (const icon of icons) {
            assert.strictEqual(icon.drawn, true, `${icon.text} paints from the cache on the first frame`);
            assert.strictEqual(icon.lazy, false, `${icon.text} waits for no nav-icons slot`);
            assert.strictEqual(icon.glyph, false, `${icon.text} waits for no ov-glyphs draw`);
        }
        console.log('navbar-icon-cache-chrome: nav-icons preloaded and started at init; adopted icons and bar glyphs cached under NAV_ICONS_REV and painted synchronously with the scripts blocked');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
