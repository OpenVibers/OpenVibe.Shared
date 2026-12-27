'use strict';
const serveCss = require('./helpers/serve-css');
// Every kit sidebar's button goes into the navbar on a phone (12-12, the owner's phone on openvibe.actor/chat/settings,
// circling the sidebar button left of the logo: "use navbar based left panel on sites that don't yet but have a left
// sidebar"). Before, only a thread's head (ov-thread.js) and a Codes session (ov-session.js) moved theirs; a page that
// draws kit.withSidebar with kit.sidebarButton in its own head kept a second button under the bar. In a real Chrome:
// - 390 px: the navbar's top-left slot opens the page's drawer, the page's own button is hidden, focus goes in;
// - the navbar loads kit-web.js by itself for a page that only draws a sidebar;
// - 1280 px: no slot shows, the sidebar stands beside the page;
// - a page with no sidebar has no slot. No sideways scroll.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('kit-sidebar-nav-lead-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const sidebar = kit.sidebar({ id: 'rooms-side', label: 'Rooms', nav: [{ href: '/', label: 'Night owls', icon: 'chat', active: true }, { href: '/', label: 'Robot arms', icon: 'chat' }] });
const page = (withSidebar) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit.css"><style>body{margin:0;background:#0b0f1a;color:#e8edf6;font:15px system-ui}</style>
</head><body><div id="nav"></div>
${withSidebar ? kit.withSidebar({ sidebar, body: `<div class="page-head">${kit.sidebarButton({ id: 'rooms-side', label: 'Your rooms' })}<h1>Night owls</h1></div><p>The room.</p>` }) : '<h1>No sidebar here</h1>'}
<script src="/navbar.js"></script><script>OpenVibeNavbar.init({ mount: '#nav', site: 'chat', siteName: 'Chat', dock: false, messages: false, links: [] });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' || p === '/plain') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(p === '/')); }
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kitlead-')) });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); };
    let failed = 0;
    const check = async (name, fn) => { try { await fn(); console.log(`  ok  ${name}`); } catch (e) { failed++; console.log(`  FAIL ${name}\n${e && e.stack}`); } };
    try {
        await check('390 px: the navbar\'s top-left slot opens the drawer; the page\'s own button is hidden', async () => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
            await p.goto(`${base}/`);
            await until(p, "!!document.getElementById('ovnav-lead') && document.documentElement.classList.contains('ovk-nav-lead')");
            const shape = await p.evaluate(`(() => {
                const lead = document.getElementById('ovnav-lead'); const own = document.querySelector('.page-head .ovk-sidebar-open');
                const brand = document.querySelector('.openvibe-navbar-brand');
                return { label: lead.getAttribute('aria-label'), controls: lead.getAttribute('aria-controls'), first: brand.firstElementChild === lead,
                    leadShown: getComputedStyle(lead).display !== 'none', ownShown: getComputedStyle(own).display !== 'none',
                    kitWeb: !!window.OpenVibeKitWeb, wide: document.documentElement.scrollWidth <= innerWidth };
            })()`);
            assert.deepStrictEqual(shape, { label: 'Your rooms', controls: 'rooms-side', first: true, leadShown: true, ownShown: false, kitWeb: true, wide: true });
            await p.evaluate("document.getElementById('ovnav-lead').click()");
            await until(p, "document.getElementById('rooms-side').classList.contains('is-open')");
            const open = await p.evaluate(`({ expanded: document.getElementById('ovnav-lead').getAttribute('aria-expanded'), inside: document.getElementById('rooms-side').contains(document.activeElement) })`);
            assert.deepStrictEqual(open, { expanded: 'true', inside: true });
            await p.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
            await until(p, "!document.getElementById('rooms-side').classList.contains('is-open')");
            await p.close();
        });

        await check('1280 px: no slot shows, the sidebar stands beside the page', async () => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
            await p.goto(`${base}/`);
            await until(p, "!!document.getElementById('ovnav-lead')");
            const shape = await p.evaluate(`({ leadShown: getComputedStyle(document.getElementById('ovnav-lead')).display !== 'none', side: getComputedStyle(document.getElementById('rooms-side')).visibility, wide: document.documentElement.scrollWidth <= innerWidth })`);
            assert.deepStrictEqual(shape, { leadShown: false, side: 'visible', wide: true });
            assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ovk-sidebar-open, .ovk-sidebar-close')].map((b) => getComputedStyle(b).display)`), ['none', 'none'], 'nothing to open or close beside a standing sidebar');
            await p.close();
        });

        await check('a page with no sidebar has no slot', async () => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
            await p.goto(`${base}/plain`);
            await until(p, "!!document.querySelector('.openvibe-navbar-brand')");
            await pause(900);
            assert.strictEqual(await p.evaluate("!!document.getElementById('ovnav-lead') && getComputedStyle(document.getElementById('ovnav-lead')).display !== 'none'"), false);
            await p.close();
        });
    } finally {
        await browser.close();
        server.close();
    }
    if (failed) { console.log(`${failed} failed`); process.exit(1); }
    console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
