'use strict';
// Escape inside a navbar dropdown (4.385.0; Codex 12-09 on openvibe.codes: Escape from the More menu's keyboard-focused
// Run locally left focus on the page body). In a real headless Chrome at 1280: focus a link inside More, press Escape:
// focus is back on More, the menu is shut (it opens on focus-within, so it must stay shut while More has focus), and
// it opens again once focus leaves or the pointer comes back.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-dd-escape-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const LINKS = [{ id: 'chat', label: 'Chat', href: '/chat', icon: 'fa-circle' }, { id: 'tasks', label: 'Tasks', href: '/tasks', icon: 'fa-circle' },
    { id: 'run', label: 'Run locally', href: '/run', icon: 'fa-circle', more: true }, { id: 'docs', label: 'Docs', href: '/docs', icon: 'fa-circle', more: true }];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title></head><body style="margin:0;min-height:120vh">
<script>const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b) });
  window.fetch = (u) => { const s = String(u); if (s.includes('/api/frame?')) return J({ nav: [], groups: [], soon: [], footer: {} }); return J({}, false, 404); };</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'codes', auth: 'external', apiBase: 'https://openvibe.network', user: null, presence: false, dock: false, links: ${JSON.stringify(LINKS)} });</script>
<main><button id="after">After</button></main></body></html>`;
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); } res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-navdd-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 700 });
        await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        const end = Date.now() + 6000;
        while (Date.now() < end && !(await page.evaluate("!!document.querySelector('.ovnav-dd .ovnav-dd-menu a')"))) await wait(100);
        assert.ok(await page.evaluate("!!document.querySelector('.ovnav-dd .ovnav-dd-menu a')"), 'More has its links');
        const shown = "(() => { const m = document.querySelector('.ovnav-dd .ovnav-dd-menu'); return getComputedStyle(m).display !== 'none'; })()";
        // As a keyboard person gets there: Tab onto More (the menu opens on focus-within), then into its first link.
        await page.evaluate("document.querySelector('.ovnav-dd > a').focus(); 1");
        await wait(30);
        await page.evaluate("document.querySelector('.ovnav-dd .ovnav-dd-menu a').focus(); 1");
        assert.ok(await page.evaluate(shown), 'focus inside keeps the menu open');
        assert.equal(await page.evaluate("document.activeElement.textContent.trim()"), 'Run locally', 'on Run locally');
        await page.evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); 1");
        await wait(50);
        const after = await page.evaluate("({ id: document.activeElement && document.activeElement.getAttribute('data-link-id'), body: document.activeElement === document.body })");
        assert.equal(after.body, false, 'focus is not lost to the page');
        assert.equal(after.id, 'ovnav-more', 'focus is back on More');
        assert.equal(await page.evaluate(shown), false, 'the menu is shut while More has focus');
        await page.evaluate("document.getElementById('after').focus(); document.querySelector('.ovnav-dd > a').focus(); 1");
        assert.ok(await page.evaluate(shown), 'it opens again once focus left and came back');
        console.log('navbar-dd-escape-chrome: Escape in a dropdown puts focus back on its link and shuts it: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
