'use strict';
const serveCss = require('./helpers/serve-css');
// A navbar dropdown opens when it is asked to, not when its link takes focus (4.386.0; UI notes #199 #201, Codex 12-09
// on Exchange and Deals: "Tab goes from More straight into Rankings … without activating More"). In a real headless
// Chrome at 1280, with real key presses:
//   - Tab onto More: the menu stays shut, More says aria-expanded=false; the next Tab leaves the bar's dropdown
//     (it does not walk into the closed menu);
//   - Enter on More opens it (aria-expanded=true) and the next Tab goes to its first entry;
//   - Tab past its last entry closes it;
//   - ArrowDown on More opens it and goes to the first entry.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-dd-keyboard-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const LINKS = [{ id: 'chat', label: 'Chat', href: '/chat', icon: 'fa-circle' }, { id: 'tasks', label: 'Tasks', href: '/tasks', icon: 'fa-circle' },
    { id: 'run', label: 'Run locally', href: '/run', icon: 'fa-circle', more: true }, { id: 'docs', label: 'Docs', href: '/docs', icon: 'fa-circle', more: true },
    // Since 4.463.0 a site's More links sit in the bar while they fit: enough of them that they do not, so More is there.
    ...Array.from({ length: 4 }, (_, i) => ({ id: `extra${i}`, label: `Another place with a long name ${i + 1}`, href: `/extra/${i}`, icon: 'fa-circle', more: true }))];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title></head><body style="margin:0;min-height:120vh">
<script>const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b) });
  window.fetch = (u) => { const s = String(u); if (s.includes('/api/frame?')) return J({ nav: [], groups: [], soon: [], footer: {} }); return J({}, false, 404); };</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'codes', auth: 'external', apiBase: 'https://openvibe.network', user: null, presence: false, dock: false, links: ${JSON.stringify(LINKS)} });</script>
<main><button id="after">After</button></main></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); } res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
const KEYS = { Tab: 9, Enter: 13, ArrowDown: 40 };
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-navddkb-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 700 });
        await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        const press = async (key) => {
            const k = { key, code: key, windowsVirtualKeyCode: KEYS[key] };
            await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
            await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        };
        const state = `(() => { const dd = document.querySelector('.ovnav-dd'); const m = dd.querySelector('.ovnav-dd-menu'); const a = document.activeElement;
            return { shown: getComputedStyle(m).display !== 'none', expanded: dd.querySelector(':scope > a').getAttribute('aria-expanded'),
                inMenu: m.contains(a), onMore: a === dd.querySelector(':scope > a'), label: (a && a.textContent || '').trim().slice(0, 30) }; })()`;
        await h.eventually(async () => assert.ok(await page.evaluate("!!document.querySelector('.ovnav-dd .ovnav-dd-menu a')"), 'More has its links'));
        // The pointer away from the bar, so :hover plays no part.
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 640, y: 600 });

        await page.evaluate("document.querySelector('.ovnav-dd > a').focus(); 1");
        let s = await page.evaluate(state);
        assert.equal(s.shown, false, 'focus on More leaves the menu shut');
        assert.equal(s.expanded, 'false', 'More says it is shut');
        await press('Tab');
        s = await page.evaluate(state);
        assert.equal(s.inMenu, false, `Tab from a shut More does not walk into its menu (went to "${s.label}")`);

        await page.evaluate("document.querySelector('.ovnav-dd > a').focus(); 1");
        await press('Enter');
        await h.eventually(async () => {
            s = await page.evaluate(state);
            assert.equal(s.shown, true, 'Enter on More opens it');
            assert.equal(s.expanded, 'true', 'More says it is open');
        });
        await press('Tab');
        s = await page.evaluate(state);
        assert.equal(s.inMenu, true, 'then Tab goes into the menu');
        assert.equal(s.label, 'Run locally', 'to its first entry');
        // Through every entry (the menu has as many as the site's More links), then one more Tab leaves it.
        const entries = await page.evaluate("document.querySelector('.ovnav-dd').querySelectorAll(':scope > .ovnav-dd-menu a').length");
        for (let i = 0; i < entries; i++) await press('Tab');
        await h.eventually(async () => {
            s = await page.evaluate(state);
            assert.equal(s.inMenu, false, 'Tab past the last entry leaves the menu');
            assert.equal(s.shown, false, 'and closes it');
            assert.equal(s.expanded, 'false');
        });

        await page.evaluate("document.querySelector('.ovnav-dd > a').focus(); 1");
        await press('ArrowDown');
        await h.eventually(async () => {
            s = await page.evaluate(state);
            assert.equal(s.shown, true, 'ArrowDown on More opens it');
            assert.equal(s.label, 'Run locally', 'and goes to its first entry');
        });
        console.log('navbar-dd-keyboard-chrome: a dropdown opens when asked (Enter, ArrowDown), Tab never walks into a shut one: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
