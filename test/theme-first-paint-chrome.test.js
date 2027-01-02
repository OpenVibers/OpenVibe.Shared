'use strict';
// The first thing painted is already in the right colours (12-29: openvibe.live, .network and .tools painted the default
// blue, rgb(10,15,28) and #3b82f6, and turned teal one to two seconds later, when the deferred theme-loader.js found the
// season; a chosen theme the same, a second late). In real headless Chrome, processor 4x slower, theme-loader.js held back
// until the first frame has been read, so that frame shows only what the stylesheets and theme-first.js give, on a page
// with its own head (the two lines of docs/first-paint.md) and on shell.page()'s:
//   - the first frame (the pixel, and --accent and the canvas in the frame's own callback) is right for: no theme in season,
//     no theme out of season, a chosen dark theme, a chosen light theme, a custom theme, seasons off, a larger text with
//     OLED, and the first day after a season with yesterday's page and stylesheet;
//   - once theme-loader.js has run, no colour is written on <html> where nothing differs, and nothing moves;
//   - with theme-first.js blocked the page ends in the person's theme, as before.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const express = require('express');
const h = require('../browser-harness');
const serve = require('../serve');
const season = require('../theme-season');
const shell = require('../shell');
const { DEFAULT_VARS } = require('../builtin-themes');
const { KEYS } = require('../look-boot');   // theme-loader.js's own token names

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('theme-first-paint-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (y, m, d, hh = 12, mm = 0, ss = 0) => new Date(y, m - 1, d, hh, mm, ss);
const rgb = (c) => `rgb(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(', ')})`;
const ROOT_VARS = Object.entries(DEFAULT_VARS).map(([k, v]) => `${k}:${v}`).join(';');
const CARDS = '<article class="card"><h2>A stream</h2><p>Someone is <b>live</b> with <a href="/x">a link</a>.</p></article>'.repeat(4);
// A site's own head, as Live's: its own :root (the default), then the two lines, then theme-loader.js deferred.
const ownPage = (when) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>First paint</title><link rel="icon" href="data:,">
<style>:root{${ROOT_VARS}}html{background:var(--bg-primary);color:var(--text-primary);color-scheme:dark}body{margin:0;font:1rem/1.5 system-ui}main{padding:16px}.card{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:12px;margin:0 0 12px}</style>
<link rel="stylesheet" href="/shared/theme-season.css?v=${season.hash(when)}">
<script src="${serve.url('theme-first.js')}"></script>
<script src="/shared/theme-loader.js" defer></script>
</head><body><main>${CARDS}</main></body></html>`;

// Before any script of the page: the browser's clock on the case's day, no network, and the first frame's colours.
const PROBE = (now) => `(() => {
    const D = Date, off = ${now} - D.now();
    window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } };
    window.fetch = async () => new Response('{}', { status: 404 });
    window.__writes = []; window.__shift = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) __shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
    requestAnimationFrame(() => {
        const cs = getComputedStyle(document.documentElement);
        window.__first = { accent: cs.getPropertyValue('--accent').trim(), bg: cs.backgroundColor, size: cs.fontSize, loader: !!window.OpenVibeThemeLoader };
        const P = CSSStyleDeclaration.prototype, set = P.setProperty, del = P.removeProperty;
        const theme = new Set(${JSON.stringify([...KEYS, 'background', 'color', 'color-scheme'])});
        const mine = (s, k) => s === document.documentElement.style && theme.has(k);
        P.setProperty = function (k, v, p) { if (mine(this, k)) __writes.push('set ' + k); return set.call(this, k, v, p); };
        P.removeProperty = function (k) { if (mine(this, k)) __writes.push('remove ' + k); return del.call(this, k); };
    });
})();`;

// The colour of one painted pixel (a 1x1 PNG from Chrome: one row, so every filter leaves the bytes as they are).
function pixel(b64) {
    const png = Buffer.from(b64, 'base64'), idat = [];
    let type = 0;
    for (let o = 8; o < png.length;) {
        const len = png.readUInt32BE(o), name = png.toString('ascii', o + 4, o + 8), data = png.subarray(o + 8, o + 8 + len);
        if (name === 'IHDR') type = data[9];
        if (name === 'IDAT') idat.push(data);
        o += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat));
    assert.ok(type === 2 || type === 6, `an RGB picture (${type})`);
    return `rgb(${raw[1]}, ${raw[2]}, ${raw[3]})`;
}

let serverNow = new Date(), page = '', hold = false, visits = 0;
// A held theme-loader.js answers only once the test has read the first frame, however long that frame takes on a busy
// machine: the first frame cannot be its work.
const holding = [];
const letGo = () => { hold = false; for (const next of holding.splice(0)) next(); };
const app = express();
app.get('/shared/theme-loader.js', (req, res, next) => (hold ? holding.push(next) : next()));
app.use('/shared', serve.handler({ now: () => serverNow }));
app.get('/page', (req, res) => res.type('html').set('Cache-Control', 'no-store').send(page));
const server = http.createServer(app);

// Once the page has loaded, two rounds of a frame and a task: theme-loader.js's own late work (its frame for the browser's
// UI, the kept look it writes a task later) is done, however slow the machine.
const SETTLED = `new Promise((ok) => { const round = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    const done = () => round().then(round).then(() => ok(true));
    if (document.readyState === 'complete') done(); else addEventListener('load', done, { once: true }); })`;
const until = (p, expr, what) => h.eventually(async () => { if (!(await p.evaluate(expr))) throw new Error(`${what}: not yet`); }, { timeout: 30000 });
async function visit(p, base, { now, html, held = false }) {
    const { identifier } = await p.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE(now.getTime()) });
    // A new address each visit: the held loader is never one the browser kept.
    serverNow = now; page = html.replace(/theme-loader\.js(\?[^"]*)?"/, () => `theme-loader.js?visit=${++visits}"`); hold = held;
    try {
        await p.send('Page.navigate', { url: `${base}/page` });
        await until(p, '!!window.__first', 'the first frame');
        const first = await p.evaluate('window.__first');
        const { height } = await p.evaluate('({ height: innerHeight })');
        const shot = await p.send('Page.captureScreenshot', { format: 'png', clip: { x: 3, y: height - 3, width: 1, height: 1, scale: 1 } });
        first.pixel = pixel(shot.data);
        letGo();
        await until(p, '!!window.OpenVibeThemeLoader', 'theme-loader.js');
        await p.evaluate(SETTLED, 30000);   // its frame, the browser's UI, the kept look
        const after = await p.evaluate(`({ writes: __writes, shift: __shift, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), bg: getComputedStyle(document.documentElement).backgroundColor, wide: document.documentElement.scrollWidth > innerWidth })`);
        return { first, after };
    } finally { await p.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }); letGo(); }
}

const FROST = { accent: '#2dd4bf', bg: rgb('#08111b') }, VIBE = { accent: '#3b82f6', bg: rgb('#0a0f1c') };
const DEC29 = at(2026, 12, 29), MAR10 = at(2027, 3, 10);
const CASES = [
    { label: 'no theme, in season', day: DEC29, want: FROST },
    { label: 'no theme, out of season', day: MAR10, want: VIBE },
    { label: 'a chosen dark theme', day: DEC29, store: { ov_theme: { id: 'forest', at: 1 } }, want: { accent: '#4ade80', bg: rgb('#0a120a') } },
    { label: 'a chosen light theme', day: DEC29, store: { ov_theme: { id: 'snow', at: 1 } }, want: { accent: '#0275b0', bg: rgb('#ffffff') } },
    { label: 'a custom theme', day: DEC29, store: { ov_theme: { id: 'mine', custom: true, variables: { ...DEFAULT_VARS, '--bg-primary': '#101418', '--accent': '#ff00aa' }, at: 1 } }, want: { accent: '#ff00aa', bg: rgb('#101418') } },
    { label: 'seasons off', day: DEC29, store: { ov_display: { seasonal: 'off', at: 1 } }, want: VIBE },
    { label: 'larger text and OLED', day: DEC29, store: { ov_display: { text: '125', oled: 'on', at: 1 } }, want: { accent: FROST.accent, bg: 'rgb(0, 0, 0)', size: '20px' } },
    // The page and its stylesheet from the season's last second (New Year's, 01-01); the first day after it, the same page again.
    { label: 'the first day after a season, yesterday\'s page and stylesheet', day: at(2027, 1, 1, 23, 59, 58), next: at(2027, 1, 2, 0, 0, 1), want: VIBE },
    { label: 'theme-first.js blocked', day: DEC29, store: { ov_theme: { id: 'forest', at: 1 } }, block: true, want: FROST, end: { accent: '#4ade80', bg: rgb('#0a120a') } },
];

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-theme-first-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    try {
        for (const c of CASES) {
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width: 390, height: 844 });
            try {
                await p.send('Emulation.setCPUThrottlingRate', { rate: 4 });
                const html = ownPage(c.day);
                // The visit before: what the person chose, then theme-loader.js keeps the look (ov_paint).
                await p.send('Page.navigate', { url: `${base}/shared/theme-season.css` });
                await until(p, "location.pathname === '/shared/theme-season.css' && document.readyState === 'complete'", 'the site\'s origin');
                await p.evaluate(`localStorage.clear(); ${Object.entries(c.store || {}).map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(JSON.stringify(v))});`).join(' ')} true`);
                await visit(p, base, { now: c.day, html });
                if (c.next) await wait(c.next.getTime() - c.day.getTime() > 0 ? 2300 : 0);   // yesterday's sheet, max-age=2, runs out
                if (c.block) await p.send('Network.setBlockedURLs', { urls: ['*theme-first.js*'] });
                const { first, after } = await visit(p, base, { now: c.next || c.day, html, held: true });
                report.push(`${c.label}: first frame ${first.accent} ${first.pixel}, then ${after.accent}; ${after.writes.length} colour writes, shift ${after.shift.toFixed(3)}`);
                assert.equal(first.loader, false, `${c.label}: theme-loader.js had not run at the first frame`);
                assert.equal(first.accent, c.want.accent, `${c.label}: the first frame's --accent`);
                assert.equal(first.bg, c.want.bg, `${c.label}: the first frame's canvas`);
                assert.equal(first.pixel, c.want.bg, `${c.label}: the first painted pixel`);
                if (c.want.size) assert.equal(first.size, c.want.size, `${c.label}: the first frame's text size`);
                const end = c.end || c.want;
                assert.equal(after.accent, end.accent, `${c.label}: theme-loader.js ends in the same theme`);
                if (!c.want.size) assert.equal(after.bg, end.bg, `${c.label}: and the same canvas`);
                if (!c.block) assert.deepEqual(after.writes, [], `${c.label}: no colour written on <html> when nothing differs`);
                assert.ok(after.shift < 0.001, `${c.label}: nothing moves (${after.shift})`);
                assert.ok(!after.wide, `${c.label}: no sideways scroll`);
            } finally { await p.close(); await ctx.dispose(); }
        }

        // shell.page(): the pin alone, today's answer (the day this runs), at a phone's and a desktop's width.
        const today = new Date(), want = { accent: (/--accent:([^;]+)/.exec(season.css(today)) || [])[1], bg: rgb(/--bg-primary:([^;]+)/.exec(season.css(today))[1]) };
        for (const [width, height] of [[390, 844], [1280, 860]]) {
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width, height });
            try {
                await p.send('Emulation.setCPUThrottlingRate', { rate: 4 });
                const html = shell.page({ name: 'blog', title: 'First paint', body: `<main>${CARDS}</main>`, navbar: { notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false, countViews: false } });
                const { first, after } = await visit(p, base, { now: today, html, held: true });
                report.push(`shell.page ${width}px: first frame ${first.accent} ${first.pixel}, then ${after.accent}`);
                assert.equal(first.loader, false, `shell ${width}px: theme-loader.js is no longer waited on`);
                assert.deepEqual([first.accent, first.bg], [want.accent, want.bg], `shell ${width}px: the first frame is today's look`);
                assert.equal(after.accent, want.accent, `shell ${width}px: and stays`);
                assert.deepEqual(after.writes, [], `shell ${width}px: no colour written on <html>`);
                assert.ok(!after.wide, `shell ${width}px: no sideways scroll`);
            } finally { await p.close(); await ctx.dispose(); }
        }
    } finally {
        await browser.close();
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(report.join('\n'));
    console.log('theme-first-paint-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
