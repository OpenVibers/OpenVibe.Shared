'use strict';
// The Frame starts without restyling the whole page again and again (12-29, openvibe.live and openvibe.network as a visitor's
// phone: while a page loaded, the Frame's own scripts restyled all 1,000 to 2,100 elements at least eight times, 100 to 260 ms
// each at 4x, because each wrote a style, class or custom property on <html> and then read a size at once). In real headless
// Chrome, a page of about 1,500 elements with the whole Frame (theme-loader, the navbar with its app bar, bottom.js and panels,
// the footer), whose own stylesheet carries the default theme like Live's does, at 390 and 1280 px, signed out and in, in the
// default theme dark and light and in a chosen one:
//   - from navigation until it settles, the trace's style recalculations (UpdateLayoutTree) of more than half the document
//     stay within EACH for one start and ALL for the twelve;
//   - the default theme writes none of its colours, its canvas or its color-scheme on <html> (the stylesheet's are already in
//     force), and theme-loader removes no attribute that is not there; a chosen theme still paints before the Frame's scripts;
//   - in a season (12-29), with theme-season.css linked, neither does the season's theme: its colours are in force too (two
//     more starts, signed out, counted on their own);
//   - nothing moves: no layout shift, no sideways scroll;
//   - once it has settled, a class written on <html> or <body> restyles a few elements, not the page (12-29: theme-loader.css's
//     ::placeholder rule tested [class], and Chrome restyled all of openvibe.live, 2,354 elements, for each such class).
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
const { DEFAULT_VARS } = require('../builtin-themes');
const season = require('../theme-season');
const WINTER = new Date(2026, 11, 29, 12).getTime();   // a day of the Winter season: Frost stands in for the default

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('frame-start-restyles-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// 12-29, this page, twice each: today's code 5 to 8 a start, 69 and 70 in all; reading together before writing together 3 to
// 6 a start, 50 and 51 in all. Then ov-mark.js reads its stylesheet in the read phase, bottom.js reads the page's room there
// and writes it in the write phase, and a class on <html> no longer restyles the page: 2 to 5 a start, 44 and 46 in all.
// What is left: the page's own first styles (the frame, and the footer's first read), and the navbar fitting its links.
// 01-01, CI at 0982eb54: 51, as the bar's face (item 124) read img.width at start, one more for each member; it reads its
// width attribute now.
const EACH = 6, ALL = 50;
const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const USER = "{ id: 42, username: 'moosely', display_name: 'moosely', avatar_url: null }";
const ROOT_VARS = Object.entries(DEFAULT_VARS).map(([k, v]) => `${k}:${v}`).join(';');
// About 1,500 elements: 75 cards of ten, and the Frame's own.
const CARD = '<article class="card"><h2>A stream</h2><p>Someone is <b>live</b> with <i>a game</i> and <a href="/x">a link</a>.</p><ul><li>one</li><li>two</li></ul></article>';
const PAGE = (q) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Frame start · OpenVibe.Live</title><link rel="icon" href="data:,">
<style>:root{${ROOT_VARS}}html{background:var(--bg-primary);color:var(--text-primary);color-scheme:dark}body{margin:0;font:16px/1.5 system-ui;background:var(--bg-primary);color:var(--text-primary)}main{display:grid;gap:12px;padding:16px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}.card{background:var(--bg-card);border:1px solid var(--border);border-radius:12px;padding:12px}.card h2{margin:0;font-size:1.1rem}</style>
${q.theme === 'season' ? '<link rel="stylesheet" href="/shared/theme-season.css">' : ''}
<script>
  localStorage.clear();
  ${q.theme === 'season' ? `{ const D = Date, off = ${WINTER} - D.now(); window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } }; }`
    : `localStorage.setItem('ov_display', JSON.stringify({ seasonal: 'off', scheme: '${q.theme === 'light' ? 'auto' : 'manual'}', at: 1 }));`}
  ${q.theme === 'forest' ? "localStorage.setItem('ov_theme', JSON.stringify({ id: 'forest', at: 1 }));" : ''}
  window.fetch = async () => new Response('{}', { status: 404 });
  window.__writes = [];
  { const P = CSSStyleDeclaration.prototype, set = P.setProperty, del = P.removeProperty, ra = Element.prototype.removeAttribute;
    P.setProperty = function (k, v, p) { if (this === document.documentElement.style && /^(--(bg|text|accent|border)-|background$|color$|color-scheme$)/.test(k)) __writes.push('set ' + k); return set.call(this, k, v, p); };
    Element.prototype.removeAttribute = function (k) { if (this === document.documentElement && !this.hasAttribute(k)) __writes.push('remove absent ' + k); return ra.call(this, k); }; }
  // 01-01: the bar measured its own face (img.width) while it started, a whole-page restyle more for every member. (The
  // idle keyboard scan reads every box's clientWidth, faces too, reading only: not counted here.)
  window.__measured = [];
  for (const [proto, k] of [[HTMLImageElement.prototype, 'width'], [HTMLElement.prototype, 'offsetWidth']]) {
    const d = Object.getOwnPropertyDescriptor(proto, k);
    Object.defineProperty(proto, k, { ...d, get() { if (this.hasAttribute('data-ov-who')) __measured.push(k); return d.get.call(this); } });
  }
  { const r = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () { if (this.hasAttribute('data-ov-who')) __measured.push('getBoundingClientRect'); return r.call(this); }; }
  window.__shift = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) __shift += e.value; }).observe({ type: 'layout-shift', buffered: true });
</script>
<script src="/shared/theme-loader.js"></script>
<script>window.__painted = getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim();</script>
</head><body><div id="navbar-mount"></div><main>${CARD.repeat(75)}</main><footer id="ov-footer" class="ovf"></footer>
<script src="/shared/navbar.js"></script><script src="/shared/footer.js"></script>
<script>
  const links = [{ label: 'Home', href: '/', icon: 'fa-house' }, { label: 'Browse', href: '/browse', icon: 'fa-compass' }, { label: 'Chat', href: '/chat', icon: 'fa-comment' }];
  OpenVibeNavbar.init({ service: 'live', mount: '#navbar-mount', className: 'navbar', brandName: 'OpenVibe.Live', links, appBar: links,
    ${q.who === 'member' ? `token: 'x', user: ${USER},` : 'user: null,'} countViews: false, notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false });
  OpenVibeFooter.init({ service: 'live', mount: '#ov-footer', structuredData: false, shipped: false${q.who === 'member' ? `, user: ${USER}` : ''} });
</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/shared/theme-season.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(season.css(new Date(WINTER))); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'js' ? 'application/javascript' : 'font/woff2' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE(Object.fromEntries(u.searchParams))); }
    res.writeHead(404); res.end();
});

// Every style recalculation from navigation until the page settles, from Chrome's own trace.
async function traced(p, url, ms) {
    const events = [];
    p.on('Tracing.dataCollected', (e) => { for (const x of e.value || []) if (x.name === 'UpdateLayoutTree' && x.ph === 'X') events.push(x); });
    const done = new Promise((r) => p.on('Tracing.tracingComplete', r));
    await p.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.stack'] }, transferMode: 'ReportEvents' });
    await p.goto(url, { maxMs: 8000 });
    await wait(ms);
    await p.send('Tracing.end');
    await done;
    return events;
}
// The most elements one write restyles, once the page has settled.
async function restyledBy(p, expr) {
    const counts = [];
    p.on('Tracing.dataCollected', (e) => { for (const x of e.value || []) if (x.name === 'UpdateLayoutTree' && x.ph === 'X') counts.push(x.args.elementCount || 0); });
    const done = new Promise((r) => p.on('Tracing.tracingComplete', r));
    await p.evaluate('getComputedStyle(document.body).color, true');
    await p.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline'] }, transferMode: 'ReportEvents' });
    await p.evaluate(`${expr}; getComputedStyle(document.body).color, true`);
    await p.send('Tracing.end');
    await done;
    return Math.max(0, ...counts);
}
const who = (e) => ((e.args.beginData && e.args.beginData.stackTrace) || []).slice(0, 2).map((f) => `${f.functionName || '?'}@${f.url.split('/').pop()}:${f.lineNumber}`).join(' < ') || '(the frame)';

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-frame-start-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    let all = 0;
    try {
        for (const [width, height] of [[390, 844], [1280, 860]]) for (const theme of ['dark', 'light', 'forest', 'season']) for (const whom of ['guest', 'member']) {
            if (theme === 'season' && whom === 'member') continue;
            const label = `${width}px ${theme} ${whom}`;
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width, height });
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme === 'light' ? 'light' : 'dark' }] });
                const events = await traced(p, `${base}/page?theme=${theme}&who=${whom}`, 3500);
                const v = await p.evaluate(`({ n: document.getElementsByTagName('*').length, writes: __writes, measured: __measured, faces: document.querySelectorAll('[data-ov-who]').length, shift: __shift, painted: __painted,
                    bg: getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim(), wide: document.documentElement.scrollWidth > innerWidth,
                    nav: !!document.querySelector('.openvibe-navbar'), foot: !!document.querySelector('#ov-footer a'), bar: !!document.querySelector('.ovnav-appbar') })`);
                const big = events.filter((e) => (e.args.elementCount || 0) > v.n / 2);
                if (theme !== 'season') all += big.length;
                report.push(`${label}: ${big.length} whole-page restyles of ${events.length} (${v.n} elements), layout shift ${v.shift.toFixed(3)}`);
                assert.ok(v.n >= 1500, `${label}: the page has about 1,500 elements (${v.n})`);
                assert.ok(v.nav && v.foot && v.bar, `${label}: the navbar, the footer and the app bar are drawn`);
                assert.ok(big.length <= EACH, `${label}: at most ${EACH} restyles of more than half the page while it starts (${big.length}):\n  ${big.map((e) => `${e.args.elementCount} ${who(e)}`).join('\n  ')}`);
                assert.ok(!v.wide, `${label}: no sideways scroll`);
                if (whom === 'member') assert.ok(v.faces > 0, `${label}: the bar draws the member's face (data-ov-who)`);
                assert.deepEqual(v.measured, [], `${label}: the bar does not measure its faces while the page starts (each read restyles the page)`);
                for (const el of ['documentElement', 'body']) {
                    const n = await restyledBy(p, `document.${el}.classList.toggle('ov-probe-class')`);
                    assert.ok(n < 50, `${label}: a class written on <${el === 'body' ? 'body' : 'html'}> restyles ${n} of ${v.n} elements (at most 50)`);
                }
                // Today's code shifts 0.043 at 1280 px as a guest (the footer's floor); nothing more may move.
                assert.ok(v.shift < 0.05, `${label}: no more layout shift than before (${v.shift})`);
                if (theme === 'forest') {
                    assert.notEqual(v.painted, DEFAULT_VARS['--bg-primary'], `${label}: the chosen theme paints before the Frame runs (${v.painted})`);
                    assert.equal(v.bg, v.painted, `${label}: and stays`);
                } else {
                    assert.deepEqual(v.writes.filter((w) => w.startsWith('remove')), [], `${label}: theme-loader removes no attribute that is not there`);
                    if (theme === 'dark') assert.deepEqual(v.writes, [], `${label}: the default theme, already in the stylesheet, writes no colour`);
                    if (theme === 'season') {
                        assert.deepEqual(v.writes, [], `${label}: the season's theme, already in theme-season.css, writes no colour`);
                        assert.deepEqual([v.painted, v.bg], ['#08111b', '#08111b'], `${label}: Frost from the first paint`);
                    }
                }
            } finally { await p.close(); await ctx.dispose(); }
        }
        assert.ok(all <= ALL, `at most ${ALL} restyles of more than half the page over all twelve starts (${all}):\n${report.join('\n')}`);
    } finally {
        await browser.close();
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(report.join('\n'));
    console.log('frame-start-restyles-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
