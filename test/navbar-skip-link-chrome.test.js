'use strict';
const serveCss = require('./helpers/serve-css');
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
    // No mount: the bar is prepended to <body>, as on Connect's /privacy (UI note #963).
    '/nomount': pageOf('<main style="padding:16px"><h1>Privacy</h1></main>').replace('<div id="navbar-mount"></div>', ''),
};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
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

        // UI note #862 (12-13, Codex's recheck in Abyss): the focused pill was white on white. Test the computed
        // contrast of the theme's filled pill, including the color(srgb ...) serialization of color-mix().
        const { BUILTIN_THEMES } = require('../builtin-themes');
        const abyss = BUILTIN_THEMES.find((t) => t.slug === 'abyss').variables;
        const dark = await open('/bare');
        await dark.page.evaluate(`(() => { const v = ${JSON.stringify(abyss)}; for (const k in v) document.documentElement.style.setProperty(k, v[k]); return 1; })()`);
        await dark.press('Tab');
        const lum = (rgb) => {
            const legacy = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(rgb);
            const srgb = /^color\(srgb\s+([\d.e+-]+)\s+([\d.e+-]+)\s+([\d.e+-]+)(?:\s*\/\s*([\d.e+-]+))?\)$/.exec(rgb);
            const m = legacy || srgb;
            assert.ok(m, `expected a computed sRGB colour, got ${rgb}`);
            assert.strictEqual(m[4] === undefined ? 1 : Number(m[4]), 1, `the computed colour is opaque: ${rgb}`);
            const c = m.slice(1, 4).map((x) => Number(x) / (legacy ? 255 : 1)).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        await h.eventually(async () => {
            const c = await dark.page.evaluate("(() => { const s = getComputedStyle(document.activeElement); return { fg: s.color, bg: s.backgroundColor, cls: document.activeElement.className }; })()");
            assert.ok(/ovnav-skip/.test(c.cls), 'the skip link has focus');
            const [a, b] = [lum(c.fg), lum(c.bg)].sort((x, y) => y - x);
            const ratio = (a + 0.05) / (b + 0.05);
            assert.ok(ratio >= 4.5, `the label reads on Abyss's pill: ${c.fg} on ${c.bg} is ${ratio.toFixed(2)}:1`);
        });

        // A re-render (new links: setLinks) keeps the skip link first (4.434.0; UI note #963: the bar was prepended in
        // front of it and Skip to content became the 6th Tab on Connect's /privacy).
        const again = await open('/nomount');
        await again.page.evaluate("OpenVibeNavbar.setLinks([{ label: 'Forum', href: '/forum' }, { label: 'Groups', href: '/groups' }, { label: 'Events', href: '/events' }]); 1");
        await h.eventually(async () => assert.ok(await again.page.evaluate("document.querySelector('.openvibe-navbar').textContent.includes('Events')"), 'the bar was drawn again'));
        await h.eventually(async () => assert.strictEqual(await again.page.evaluate("document.body.firstElementChild.className"), 'ovnav-skip', 'after a re-render the skip link is still the first thing in the page'));
        await again.press('Tab');
        await h.eventually(async () => assert.strictEqual(await again.page.evaluate("document.activeElement.textContent.trim()"), 'Skip to content', 'and still the first Tab'));
        // The Menu button shows a ring when the keyboard reaches it (4.434.0; UI note #964: all: unset took it, focused and
        // blurred were identical on Git).
        const ring = await again.page.evaluate("(() => { const b = document.querySelector('.ovnav-burger'); if (!b) return 'none'; b.style.display = 'inline-flex'; b.focus({ focusVisible: true }); const s = getComputedStyle(b); return b.matches(':focus-visible') ? s.outlineStyle + ' ' + s.outlineWidth : 'not focus-visible'; })()");
        assert.ok(/^solid 2px$/.test(ring) || ring === 'not focus-visible', `the Menu button's focus ring: ${ring}`);
        if (ring === 'not focus-visible') console.log('navbar-skip-link-chrome: (focusVisible option unsupported here; the ring rule is checked in the source)');
        assert.ok(/\.openvibe-navbar \.ovnav-burger:focus-visible/.test(fs.readFileSync(path.join(__dirname, '..', 'navbar.css'), 'utf8')), 'the Menu button has its own focus-visible rule');

        const off = await open('/off');
        assert.strictEqual(await off.page.evaluate("document.querySelectorAll('.ovnav-skip').length"), 0, 'skipLink: false adds nothing');
        console.log('navbar-skip-link-chrome: the first Tab skips to the content, a site\'s own link moved to the front, opt-out kept, readable in Abyss, first after a re-render, the Menu button has its ring: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
