'use strict';
// Skip to content, every page's first Tab, reads at 390 and 1280 px (plan card 50, UX-01: "Skip→main→next Tab and Back
// ... including delayed/no styles", painted contrast in each named theme), in every combination of:
//   - styles: cold (navbar.css never arrives: the server bar and the inline critical styles only), delayed (it arrives
//     while the pill has focus) and warm (loaded before the first Tab);
//   - theme: Paper and Vibe, a legacy theme with only --accent/--on-accent (white on #3b82f6 is 3.68:1), and one with a
//     light strong accent whose ink tokens are missing (white on #4ade80 is 1.8:1);
//   - host: a plain page; a page whose own `a { color: var(--accent) }` beat the cold pair (Vibe's #3b82f6 label on its
//     #3472d8 pill); and Chat's own retained skip link under Chat's a / .oc-skip:focus rules (its panel background under
//     the bar's white ink was 1.18:1 in Paper once navbar.css arrived).
// Until 12-21 the pill was white on Vibe's #3b82f6, and before navbar.css it had no background at all, drawn over the
// brand. Real key presses in headless Chrome: Tab shows the pill (solid, 4.5:1, inside the viewport), Enter puts focus in
// the main, the next Tab is the first control in the page, and Shift+Tab goes back to the bar.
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
const builtin = (id) => ({ ...BUILTIN_THEMES.find((t) => t.id === id).variables });
const without = (v, ...keys) => { keys.forEach((k) => delete v[k]); return v; };
const THEMES = {
    paper: builtin('paper'),
    vibe: builtin('vibe'),
    legacy: without(builtin('vibe'), '--accent-strong', '--on-accent-strong'), // --accent #3b82f6, --on-accent #fff
    missing: without(builtin('forest'), '--on-accent-strong', '--on-accent'), // --accent-strong #4ade80, no ink
};
const vars = (id) => Object.entries(THEMES[id]).filter(([k]) => k.startsWith('--')).map(([k, v]) => `${k}:${v}`).join(';');
// OpenVibe.Chat's public/web/chat.css (lines 4-11, 30-34) and server/web/layout.js: its own skip link stays in the page.
const CHAT_CSS = ':root{--oc-panel:var(--bg-secondary,#111a2c);--oc-accent:var(--accent,#60a5fa)}a{color:var(--oc-accent)}'
    + 'a:focus-visible,button:focus-visible{outline:2px solid var(--oc-accent);outline-offset:2px}.oc-skip{position:absolute;left:-9999px}'
    + '.oc-skip:focus{left:16px;top:8px;background:var(--oc-panel);padding:6px 10px;z-index:2147483000;position:fixed}';
const page = (theme, host) => `<!doctype html><html lang="en" data-theme="${theme}" style="${vars(theme)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Skip</title><link rel="icon" href="data:,">${appIcon.CRITICAL}
<style>body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:16px/1.5 system-ui}main{padding:16px}</style>
${host === 'chat' ? `<style>${CHAT_CSS}</style>` : ''}${host === 'links' ? '<style>a{color:var(--accent,#3b82f6)}</style>' : ''}</head><body>
${host === 'chat' ? '<a class="oc-skip" href="#main">Skip to content</a>' : ''}
${frame.serverNav({ name: 'OpenVibe.Community', service: 'community', links: LINKS })}
<main${host === 'chat' ? ' id="main"' : ''}><h1>Forum</h1><button id="first">First in the page</button></main>
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'community', apiBase: 'http://127.0.0.1:9', user: null, presence: false, dock: false, wallet: false,
  messages: false, notifications: false, countViews: false, speculate: false, links: ${JSON.stringify(LINKS)} });</script></body></html>`;

const held = [];
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://localhost');
    const m = /^\/shared\/([a-z0-9.-]+\.(css|js))$/.exec(u.pathname);
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('theme'), u.searchParams.get('host'))); }
    if (!m) { res.writeHead(404); return res.end(); }
    const late = new URL(req.headers.referer || 'http://localhost').searchParams.has('late');
    if (late && m[1] === 'navbar.css') { held.push(res); return undefined; } // the bar's styles arrive late, or never
    const file = path.join(root, m[1]);
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'text/javascript' });
    return res.end(fs.readFileSync(file));
});

const KEYS = { Tab: 9, Enter: 13 };
// A computed colour as [r, g, b] in 0..1 and its alpha: rgb()/rgba(), or color(srgb ...) (what a color-mix computes to).
const parse = (c) => {
    let m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(c);
    if (m) return { rgb: m.slice(1, 4).map((x) => Number(x) / 255), a: m[4] === undefined ? 1 : Number(m[4]) };
    m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.]+))?\)$/.exec(c);
    if (m) return { rgb: m.slice(1, 4).map(Number), a: m[4] === undefined ? 1 : Number(m[4]) };
    throw new Error(`unknown colour ${c}`);
};
const lum = (col) => {
    const c = parse(col).rgb.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const alpha = (col) => parse(col).a;
const NAVBAR_CSS = fs.readFileSync(path.join(root, 'navbar.css'));

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-skip-readable-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        for (const width of [390, 1280]) for (const theme of Object.keys(THEMES)) for (const host of ['plain', 'links', 'chat']) for (const styles of ['cold', 'delayed', 'warm']) {
            const label = `${width}px ${theme} ${host} ${styles}`;
            const late = styles !== 'warm';
            const context = await browser.newContext();
            const tab = await h.openPage(browser, context, { width, height: 800 });
            const press = async (key, shift) => {
                const k = { key, code: key, windowsVirtualKeyCode: KEYS[key], modifiers: shift ? 8 : 0 };
                await tab.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
                await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
            };
            const pill = async (when) => h.eventually(async () => {
                const s = await tab.evaluate(`(() => { const a = document.activeElement, r = a.getBoundingClientRect(), c = getComputedStyle(a);
                    return { skip: a.classList.contains('ovnav-skip'), fg: c.color, bg: c.backgroundColor, opacity: c.opacity, left: r.left, top: r.top, right: r.right, bottom: r.bottom,
                        overrun: document.documentElement.scrollWidth - innerWidth, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === a }; })()`);
                assert.equal(s.skip, true, `${label} ${when}: the first Tab is Skip to content`);
                assert.equal(s.opacity, '1', `${label} ${when}: it shows when it has focus`);
                assert.equal(alpha(s.bg), 1, `${label} ${when}: it is a solid pill, not text over the brand (${s.bg})`);
                assert.ok(ratio(s.fg, s.bg) >= 4.5, `${label} ${when}: its label reads: ${s.fg} on ${s.bg} is ${ratio(s.fg, s.bg).toFixed(2)}:1`);
                assert.ok(s.left >= 0 && s.top >= 0 && s.right <= width && s.bottom <= 800, `${label} ${when}: inside the viewport ${JSON.stringify(s)}`);
                assert.equal(s.hit, true, `${label} ${when}: nothing covers it`);
                assert.equal(s.overrun, 0, `${label} ${when}: no sideways scroll`);
            });
            await tab.send('Page.navigate', { url: `${base}/?theme=${theme}&host=${host}${late ? '&late' : ''}` });
            await h.eventually(async () => assert.ok(await tab.evaluate("!!document.body?.firstElementChild?.classList.contains('ovnav-skip')"), `${label}: the skip link is first`), { timeout: 8000 });
            if (host === 'chat') assert.equal(await tab.evaluate("document.querySelectorAll('a[href=\"#main\"]').length"), 1, `${label}: Chat's own link is kept, not doubled`);
            const styled = '!!document.querySelector("#openvibe-navbar-styles")?.sheet && !document.querySelector("[data-ov-server-nav]")';
            if (late) assert.equal(await tab.evaluate('!!document.querySelector("[data-ov-server-nav]")'), true, `${label}: the server bar stays while the styles are late`);
            else await h.eventually(async () => assert.ok(await tab.evaluate(styled), `${label}: the styled bar is drawn`), { timeout: 8000 });
            assert.equal(await tab.evaluate('document.activeElement === document.body'), true, `${label}: a clean page starts with nothing focused`);
            await press('Tab');
            await pill(styles === 'delayed' ? 'before navbar.css' : 'first Tab');
            if (process.env.OV_SKIP_SHOTS && host === 'plain' && styles !== 'delayed' && (theme === 'paper' || theme === 'vibe')) { // the pill, for a pull request
                const shot = await tab.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height: 160, scale: 1 } });
                fs.writeFileSync(path.join(process.env.OV_SKIP_SHOTS, `${width}-${theme}-${late ? 'before' : 'with'}-css.png`), shot.data, 'base64');
            }
            if (styles === 'delayed') { // the bar's styles arrive while the pill has focus: it keeps focus and stays readable
                for (const res of held.splice(0)) { res.writeHead(200, { 'content-type': 'text/css' }); res.end(NAVBAR_CSS); }
                await h.eventually(async () => assert.ok(await tab.evaluate(styled), `${label}: the styled bar is drawn once navbar.css arrives`), { timeout: 8000 });
                await pill('after navbar.css arrived');
            }
            await press('Enter');
            await h.eventually(async () => assert.equal(await tab.evaluate("document.activeElement === document.querySelector('main')"), true, `${label}: Enter puts focus in the main`));
            await press('Tab');
            await h.eventually(async () => assert.equal(await tab.evaluate('document.activeElement.id'), 'first', `${label}: the next Tab is the first control in the page`));
            await press('Tab', true);
            await h.eventually(async () => assert.equal(await tab.evaluate("!!document.activeElement.closest('nav.openvibe-navbar')"), true, `${label}: Shift+Tab goes back to the bar`));
            held.splice(0).forEach((res) => res.destroy());
            await tab.close();
            await context.dispose();
        }
        console.log('skip-link-readable-chrome: Skip to content is a readable solid pill at 390 and 1280 px in Paper, Vibe, a legacy and a token-less theme, on a plain page, under a page\'s own link colour and under Chat\'s own link rules, with navbar.css cold, delayed and warm, and leads to the main: passed');
    } finally {
        held.forEach((res) => res.destroy());
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
