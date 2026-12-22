'use strict';
// Skip to content, every page's first Tab, reads in Paper and Vibe at 390 and 1280 px, both while navbar.css is still on
// its way (the server bar and the inline critical styles only) and once it has arrived (plan card 50, UX-01: "Skip→main→
// next Tab and Back ... including delayed/no styles", painted contrast in each named theme). Until 12-21 the pill was
// white on Vibe's #3b82f6 (3.68:1), and before navbar.css it had no background at all, drawn over the brand.
// Real key presses in headless Chrome: Tab shows the pill (solid, 4.5:1, inside the viewport), Enter puts focus in the
// main, the next Tab is the first control in the page, and Shift+Tab goes back to the bar.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('skip-link-readable-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const appIcon = require('../app-icon');
const frame = require('../frame');
const { BUILTIN_THEMES } = require('../builtin-themes');

const root = path.join(__dirname, '..');
const LINKS = [{ label: 'Forum', href: '/forum' }, { label: 'Groups', href: '/groups' }];
const vars = (id) => Object.entries(BUILTIN_THEMES.find((t) => t.id === id).variables)
    .filter(([k]) => k.startsWith('--')).map(([k, v]) => `${k}:${v}`).join(';');
const page = (theme) => `<!doctype html><html lang="en" data-theme="${theme}" style="${vars(theme)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Skip</title><link rel="icon" href="data:,">${appIcon.CRITICAL}
<style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:16px/1.5 system-ui}main{padding:16px}</style></head><body>
${frame.serverNav({ name: 'OpenVibe.Community', service: 'community', links: LINKS })}
<main><h1>Forum</h1><button id="first">First in the page</button></main>
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'community', apiBase: 'http://127.0.0.1:9', user: null, presence: false, dock: false, wallet: false,
  messages: false, notifications: false, countViews: false, speculate: false, links: ${JSON.stringify(LINKS)} });</script></body></html>`;

const held = [];
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const m = /^\/shared\/([a-z0-9.-]+\.(css|js))$/.exec(u.pathname);
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('theme'))); }
    if (!m) { res.writeHead(404); return res.end(); }
    const late = new URL(req.headers.referer || 'http://localhost').searchParams.has('late');
    if (late && m[1] === 'navbar.css') { held.push(res); return undefined; } // the bar's styles never arrive
    const file = path.join(root, m[1]);
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'text/javascript' });
    return res.end(fs.readFileSync(file));
});

const KEYS = { Tab: 9, Enter: 13 };
const lum = (rgb) => {
    const c = (/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(rgb) || []).slice(1, 4).map((x) => Number(x) / 255)
        .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const alpha = (rgb) => { const m = /rgba\([^)]*,\s*([\d.]+)\)/.exec(rgb); return m ? Number(m[1]) : (/^rgb\(/.test(rgb) ? 1 : 0); };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-skip-readable-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) for (const late of [true, false]) {
            const label = `${width}px ${theme} ${late ? 'before navbar.css' : 'with navbar.css'}`;
            const tab = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            const press = async (key, shift) => {
                const k = { key, code: key, windowsVirtualKeyCode: KEYS[key], modifiers: shift ? 8 : 0 };
                await tab.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
                await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
            };
            await tab.send('Page.navigate', { url: `${base}/?theme=${theme}${late ? '&late' : ''}` });
            await h.eventually(async () => assert.ok(await tab.evaluate("document.body && document.body.firstElementChild && document.body.firstElementChild.className === 'ovnav-skip'"), `${label}: the skip link is first`), { timeout: 8000 });
            const styled = late ? '!document.querySelector("[data-ov-server-nav]")' : '!!document.querySelector("#openvibe-navbar-styles")?.sheet && !document.querySelector("[data-ov-server-nav]")';
            if (late) assert.equal(await tab.evaluate('!!document.querySelector("[data-ov-server-nav]")'), true, `${label}: the server bar stays while the styles are late`);
            else await h.eventually(async () => assert.ok(await tab.evaluate(styled), `${label}: the styled bar is drawn`), { timeout: 8000 });
            assert.equal(await tab.evaluate('document.activeElement === document.body'), true, `${label}: a clean page starts with nothing focused`);
            await press('Tab');
            await h.eventually(async () => {
                const s = await tab.evaluate(`(() => { const a = document.activeElement, r = a.getBoundingClientRect(), c = getComputedStyle(a);
                    return { cls: a.className, fg: c.color, bg: c.backgroundColor, opacity: c.opacity, left: r.left, top: r.top, right: r.right, bottom: r.bottom,
                        overrun: document.documentElement.scrollWidth - innerWidth, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === a }; })()`);
                assert.equal(s.cls, 'ovnav-skip', `${label}: the first Tab is Skip to content`);
                assert.equal(s.opacity, '1', `${label}: it shows when it has focus`);
                assert.equal(alpha(s.bg), 1, `${label}: it is a solid pill, not text over the brand (${s.bg})`);
                assert.ok(ratio(s.fg, s.bg) >= 4.5, `${label}: its label reads: ${s.fg} on ${s.bg} is ${ratio(s.fg, s.bg).toFixed(2)}:1`);
                assert.ok(s.left >= 0 && s.top >= 0 && s.right <= width && s.bottom <= 800, `${label}: inside the viewport ${JSON.stringify(s)}`);
                assert.equal(s.hit, true, `${label}: nothing covers it`);
                assert.equal(s.overrun, 0, `${label}: no sideways scroll`);
            });
            if (process.env.OV_SKIP_SHOTS) { // the top of the page with the pill showing, for a pull request
                const shot = await tab.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height: 160, scale: 1 } });
                fs.writeFileSync(path.join(process.env.OV_SKIP_SHOTS, `${width}-${theme}-${late ? 'before' : 'with'}-css.png`), shot.data, 'base64');
            }
            await press('Enter');
            await h.eventually(async () => assert.equal(await tab.evaluate("document.activeElement === document.querySelector('main')"), true, `${label}: Enter puts focus in the main`));
            await press('Tab');
            await h.eventually(async () => assert.equal(await tab.evaluate('document.activeElement.id'), 'first', `${label}: the next Tab is the first control in the page`));
            await press('Tab', true);
            await h.eventually(async () => assert.equal(await tab.evaluate("!!document.activeElement.closest('nav.openvibe-navbar')"), true, `${label}: Shift+Tab goes back to the bar`));
        }
        console.log('skip-link-readable-chrome: Skip to content is a readable solid pill in Paper and Vibe at 390 and 1280 px, before and after navbar.css, and leads to the main: passed');
    } finally {
        held.forEach((res) => res.destroy());
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
