'use strict';
// The first Tab on every page (4.388.0; Codex's keyboard walk of 12-09, UI notes #365-#367: Community and Tips had no
// skip link, Codes' own came at the 27th Tab, after the whole bar). Real key presses in Chrome at 1280:
//   - a page with a <main> and no skip link: the first Tab is "Skip to content", Enter puts focus in the main;
//   - a page whose own skip link sits after the bar: the first Tab is that link (moved, not doubled);
//   - skipLink: false leaves the page alone.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-skip-link-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const pageOf = (body, opts) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="navbar-mount"></div>${body}
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/navbar.js"></script>
<script>OpenVibeNavbar.init(Object.assign({ service: 'community', apiBase: 'http://127.0.0.1:9', links: [{ label: 'Forum', href: '/forum' }, { label: 'Groups', href: '/groups' }] }, ${JSON.stringify(opts || {})}));</script>`;
const PAGES = {
    '/bare': pageOf('<main style="padding:16px"><h1>Forum</h1><button id="first">First in the page</button></main>'),
    '/own': pageOf('<a class="skip" href="#main">Skip to content</a><main id="main" style="padding:16px"><h1>Codes</h1></main>'),
    '/off': pageOf('<main style="padding:16px"><h1>Off</h1></main>', { skipLink: false }),
};
const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGES[p] || PAGES['/bare']);
});
const KEY = { Tab: 9, Enter: 13 };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'navbar-skip-')) });
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const open = async (p) => {
            const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
            await page.goto(base + p, { maxMs: 6000 });
            await h.eventually(async () => assert.ok(await page.evaluate("!!document.querySelector('.openvibe-navbar')"), 'the bar is drawn'));
            const press = async (key) => {
                const k = { key, code: key, windowsVirtualKeyCode: KEY[key] };
                await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
                await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
            };
            return { page, press };
        };
        const focused = "(() => { const a = document.activeElement; return { tag: a.tagName, text: (a.textContent || '').trim().slice(0, 40), href: a.getAttribute && a.getAttribute('href'), visible: a.getBoundingClientRect().bottom > 0 }; })()";

        const bare = await open('/bare');
        await bare.press('Tab');
        await h.eventually(async () => {
            const f = await bare.page.evaluate(focused);
            assert.deepStrictEqual([f.tag, f.text, f.href], ['A', 'Skip to content', '#main'], `the first Tab is the skip link (${JSON.stringify(f)})`);
            assert.ok(f.visible, 'and it shows when it has focus');
        });
        await bare.press('Enter');
        await h.eventually(async () => assert.strictEqual(await bare.page.evaluate("document.activeElement === document.querySelector('main')"), true, 'Enter puts focus in the main'));
        await bare.press('Tab');
        await h.eventually(async () => assert.strictEqual(await bare.page.evaluate('document.activeElement.id'), 'first', 'the next Tab is the first control in the page, not the bar'));

        const own = await open('/own');
        assert.strictEqual(await own.page.evaluate("document.querySelectorAll('a[href=\"#main\"]').length"), 1, 'the site\'s own link is kept, not doubled');
        assert.strictEqual(await own.page.evaluate("document.querySelector('a.skip').classList.contains('ovnav-skip')"), true, 'and it takes the shared look (UI note #400)');
        await own.press('Tab');
        await h.eventually(async () => {
            const f = await own.page.evaluate(focused);
            assert.deepStrictEqual([f.text, f.href], ['Skip to content', '#main'], `the site's own skip link comes first (${JSON.stringify(f)})`);
        });

        const off = await open('/off');
        assert.strictEqual(await off.page.evaluate("document.querySelectorAll('.ovnav-skip').length"), 0, 'skipLink: false adds nothing');
        console.log('navbar-skip-link-chrome: the first Tab skips to the content, a site\'s own link moved to the front, opt-out kept: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
