'use strict';
// The bar costs a page almost nothing while it opens (12-30). On a phone at 4x, navbar.js caused about 200 style passes in
// a home's first 8 s, and every one of the 50 homes measured on 12-29 had 190 to 280, the small ones too. The largest part
// was the season's fall from the mark: each leaf had its own delay and length, and Chrome restyled the page on every frame
// while leaves started and ended. Now the leaves share one clock. In real headless Chrome, a plain page with the bar in the
// winter season, at 390 px (touch), 1280 px (mouse) and 390 px with Reduce motion, signed out:
//   - Chrome's own count of style passes (RecalcStyleCount, what the 12-29 survey counted) stays within QUIET while the
//     leaves fall, from SETTLED after the first one shows (the mark's intro is over by then) until their box is gone, and
//     within ALL from navigation until then;
//   - the leaves still fall: they appear, move down to the bar's edge and fade there, and are gone by the end;
//   - the bar's height on <html> (--ovnav-real-h) is in force before navbar.js measures it, so its first write restyles
//     nothing (a custom property that changes on <html> restyles every element that uses a var());
//   - no sideways scroll.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('bar-style-passes-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// 12-30, this page, twice each: before, 43 to 91 passes while seven leaves fall (24 to 57 with three) and 116 to 191 in
// all; after, 14 to 16 while they fall and 94 to 100 in all.
const ALL = 180, QUIET = 25;
// The fall starts 0.9 s after the mark is first seen and its box goes 5.2 s later (ov-mark.js); the mark's intro is over
// 1.7 s after it starts. Counted from the fall and the intro, not the clock: on a busy machine either can start late.
const SETTLED = 900, INTRO = 1800, GONE = 5300, MS = 6500;
const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A bar whose links do not fit in one row at 390 or at 1280 px until fitLinks sends some to the menu.
const MANY = Array.from({ length: 14 }, (_, i) => ({ label: `Topic number ${i + 1}`, href: `/topics/${i + 1}` }));
const CARD = '<article class="card"><h2>A story</h2><p>Something <b>new</b> with <i>a picture</i> and <a href="/x">a link</a>.</p></article>';
const PAGE = (q) => `<!doctype html><html lang="en" data-ov-season-mark="winter"${q.motion ? ` data-ov-motion="${q.motion}"` : ''}><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>The bar · OpenVibe.News</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/shared/navbar.css">
<style>*,*::before,*::after{box-sizing:border-box}html,body{background:var(--bg-primary,#0b0f17);color:var(--text-primary,#e6edf7)}body{margin:0;font:16px/1.5 system-ui}main{display:grid;gap:12px;padding:16px}
.card{padding:12px;border:1px solid var(--border,#334);border-radius:12px;background:var(--bg-card,#111827)}.card a{color:var(--accent,#60a5fa)}</style>
<script>
  localStorage.clear();${q.fonts === 'held' ? `
  { const held = new Promise((ok) => { window.__fontsGo = ok; }); Object.defineProperty(document.fonts, 'ready', { configurable: true, get: () => held }); }` : ''}
  window.fetch = async () => new Response('{}', { status: 404 });
  window.__early = null;
  window.__leaves = { seen: 0, at: 0, intro: 0 };
  new MutationObserver((list) => { for (const m of list) {
    for (const n of m.addedNodes) if (n.classList && n.classList.contains('ovm-fall')) { __leaves.seen += n.children.length; __leaves.at = __leaves.at || performance.now(); }
    if (m.attributeName === 'data-ovm-intro' && m.target.hasAttribute('data-ovm-intro')) __leaves.intro = __leaves.intro || performance.now(); } })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-ovm-intro'] });
</script>
</head><body><div id="navbar-mount"></div><main>${CARD.repeat(60)}</main>
<script src="/shared/navbar.js"></script>
<script>
  window.__early = getComputedStyle(document.documentElement).getPropertyValue('--ovnav-real-h').trim();
  OpenVibeNavbar.init({ service: 'news', mount: '#navbar-mount', brandName: 'OpenVibe.News', links: ${q.links === 'many' ? JSON.stringify(MANY) : `[{ label: 'Home', href: '/' }, { label: 'Topics', href: '/topics' }]`},
    user: null, countViews: false, notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false });
</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(js|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'js' ? 'application/javascript' : 'font/woff2' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE(Object.fromEntries(u.searchParams))); }
    res.writeHead(404); res.end();
});

// Chrome's own count of style passes (RecalcStyleCount): from navigation until the fall's box is gone, and while it falls.
// The page is asked the time by a timer of its own, which styles nothing.
async function passes(p, url) {
    const at = async () => (await p.metrics()).RecalcStyleCount || 0;
    const until = (when) => p.evaluate(`new Promise((ok) => { const go = () => (performance.now() >= ${when} ? ok(true) : setTimeout(go, 20)); go(); })`, MS + 8000);
    const t0 = await at();
    await p.send('Page.navigate', { url });
    await h.eventually(async () => { if (!(await p.evaluate('!!(window.__leaves && __leaves.at)'))) throw new Error('no leaf fell'); }, { timeout: 15000 });
    await until(`Math.max(__leaves.at + ${SETTLED}, __leaves.intro ? __leaves.intro + ${INTRO} : 0)`);
    const t1 = await at();
    await until(`__leaves.at + ${GONE}`);
    const t2 = await at();
    return { all: t2 - t0, settled: t2 - t1 };
}
// Only when a limit is broken: the same start again in Chrome's trace, its passes by what forced them.
async function why(p, url) {
    const events = [];
    p.on('Tracing.dataCollected', (e) => { for (const x of e.value || []) if (x.name === 'UpdateLayoutTree' && x.ph === 'X') events.push(x); });
    const done = new Promise((r) => p.on('Tracing.tracingComplete', r));
    await p.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.stack'] }, transferMode: 'ReportEvents' });
    await p.send('Page.navigate', { url });
    await wait(MS);
    await p.send('Tracing.end');
    await done;
    const t0 = Math.min(...events.map((e) => e.ts)), by = {};
    for (const e of events.filter((x) => x.ts - t0 >= 2000 * 1000)) {
        const k = ((e.args.beginData && e.args.beginData.stackTrace) || []).slice(0, 1).map((f) => `${f.functionName || '?'}@${f.url.split('/').pop()}:${f.lineNumber}`).join('') || '(a frame)';
        by[k] = (by[k] || 0) + 1;
    }
    return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${n} ${k}`).join(', ');
}

// The bar's links fit in one row, read as fitLinks reads it, and the page does not scroll sideways.
const FIT = `(() => { const nav = document.querySelector('.openvibe-navbar'), box = nav.querySelector('.openvibe-navbar-links');
    const shown = [...box.children].filter((k) => !k.classList.contains('ovnav-out') && k.offsetWidth > 0).length;
    const fits = nav.scrollWidth <= nav.clientWidth + 1 && box.scrollWidth <= box.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth;
    return { shown, of: box.children.length, scroll: Math.max(nav.scrollWidth, box.scrollWidth), fits }; })()`;
// replacement-fit-then-stale-font-ready (12-30, the review on f37127e8): bar A is fitted and its fit waits for the fonts;
// setLinks replaces it with bar B, whose links overflow until they are fitted. Every bar's fit has one key in the Frame's
// read phase, and one frame is held while the timers run: with `stale` last, B's own timer asks for B's fit and then A's
// timer from the fonts asks after it; with `stale` first, A's comes before B's. Then the frame runs and B must fit.
async function replaced(p, base, stale) {
    await p.send('Page.navigate', { url: `${base}/page?fonts=held` });
    await h.eventually(async () => { if (!(await p.evaluate(`!!(window.OpenVibeNavbar && window.__fontsGo && document.querySelector('.openvibe-navbar .openvibe-navbar-links'))`))) throw new Error('no bar yet'); }, { timeout: 15000 });
    return p.evaluate(`(async () => {
        const stale = ${JSON.stringify(stale)};
        const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        await frame(); await frame();
        const A = document.querySelector('.openvibe-navbar'), real = window.requestAnimationFrame, held = [], measure = OpenVibeFrame.measure;
        let calls = 0, wake = null;
        const after = (n) => new Promise((r) => { wake = () => { if (calls >= n) { wake = null; r(); } }; wake(); });
        OpenVibeFrame.measure = function (key) { if (key === 'navbar-links') { calls += 1; if (wake) wake(); } return measure.apply(this, arguments); };
        // A's fonts callback runs first (it was registered first) and starts its 60 ms timer; one of 60 ms started after it
        // fires after it.
        const fonts = () => { __fontsGo(); return new Promise((r) => document.fonts.ready.then(() => setTimeout(r, 60))); };
        window.requestAnimationFrame = (cb) => { held.push(cb); return held.length; };
        OpenVibeNavbar.setLinks(${JSON.stringify(MANY)});
        const B = document.querySelector('.openvibe-navbar');
        if (stale === 'last') { await after(calls + 1); await fonts(); }
        else { await fonts(); const n = calls; B.appendChild(document.createElement('span')); await after(n + 1); }
        const replaced = B !== A && !A.isConnected, waiting = held.length;
        window.requestAnimationFrame = real;
        for (const cb of held.splice(0)) cb(performance.now());
        OpenVibeFrame.measure = measure;
        return Object.assign(${FIT}, { replaced, waiting, calls });
    })()`, 15000);
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-bar-passes-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    try {
        for (const [width, height] of [[390, 844], [1280, 860]]) {
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width, height });
            try {
                await p.send('Page.navigate', { url: `${base}/page?links=many` });
                // Up to 860 px the links row is not shown (navbar.css), so a phone has no link to fit: there the bar must fit too.
                const row = width > 860;
                await h.eventually(async () => { if (!(await p.evaluate(`!!document.querySelector('.openvibe-navbar .openvibe-navbar-links${row ? ' .ovnav-out' : ''}')`))) throw new Error('not fitted yet'); }, { timeout: 15000 });
                const only = await p.evaluate(FIT);
                assert.ok(only.fits && (row ? only.shown > 0 && only.shown < only.of : only.shown === 0), `${width}px: bar B alone fits, ${row ? 'some' : 'none'} of its links in the bar (${JSON.stringify(only)})`);
                for (const stale of ['first', 'last']) {
                    const v = await replaced(p, base, stale);
                    const label = `${width}px replacement-fit-then-stale-font-ready, A's timer ${stale}`;
                    report.push(`${label}: ${v.shown} of ${v.of} links shown, ${v.scroll} px wide`);
                    assert.ok(v.replaced && v.waiting > 0, `${label}: A is replaced by B while a frame waits (${JSON.stringify(v)})`);
                    assert.ok(v.fits && (row ? v.shown > 0 : v.shown === 0), `${label}: the bar on the page fits in one row (${JSON.stringify(v)})`);
                }
            } finally { await p.close(); await ctx.dispose(); }
        }
        for (const [width, height, motion] of [[390, 844, ''], [1280, 860, ''], [390, 844, 'reduced']]) {
            const label = `${width}px${motion ? ' ' + motion : ''}`;
            const url = `${base}/page?motion=${motion}`;
            // Counted: nothing in the page reads a style while it runs.
            {
                const ctx = await browser.newContext();
                const p = await h.openPage(browser, ctx, { width, height });
                try {
                    const { all, settled } = await passes(p, url);
                    const v = await p.evaluate(`({ mark: !!document.querySelector('.openvibe-navbar .ov-mark svg'), seen: __leaves.seen, left: document.querySelectorAll('.ovm-fall').length,
                        early: __early, inline: document.documentElement.style.getPropertyValue('--ovnav-real-h'), bar: document.querySelector('.openvibe-navbar').offsetHeight,
                        wide: document.documentElement.scrollWidth > innerWidth })`);
                    report.push(`${label}: ${all} style passes until the leaves are gone, ${settled} of them while they fall`);
                    assert.ok(v.mark, `${label}: the bar draws its mark`);
                    assert.equal(v.seen, motion ? 3 : 7, `${label}: the season's leaves fall from the mark`);
                    assert.equal(v.left, 0, `${label}: and are gone by the end`);
                    assert.equal(v.inline, `${v.bar}px`, `${label}: navbar.js writes the bar's height on <html>`);
                    assert.equal(v.early, v.inline, `${label}: and that height is in force before it measures, so the write restyles nothing`);
                    assert.ok(!v.wide, `${label}: no sideways scroll`);
                    const over = all > ALL || settled > QUIET;
                    const who = over ? await why(p, url) : '';
                    assert.ok(all <= ALL, `${label}: at most ${ALL} style passes until the leaves are gone (${all}); after 2 s: ${who}`);
                    assert.ok(settled <= QUIET, `${label}: at most ${QUIET} style passes while the leaves fall (${settled}); after 2 s: ${who}`);
                } finally { await p.close(); await ctx.dispose(); }
            }
            // Watched: the leaves are seen moving down and fading out (reading their style restyles, so not counted).
            {
                const ctx = await browser.newContext();
                const p = await h.openPage(browser, ctx, { width, height });
                try {
                    await p.send('Page.navigate', { url });
                    await p.evaluate(`new Promise((done) => { window.__look = []; const t0 = performance.now(); const tick = () => {
                        for (const [i, el] of [...document.querySelectorAll('.ovm-fall i')].entries()) { const cs = getComputedStyle(el); __look.push([i, +cs.opacity, new DOMMatrix(cs.transform).m42]); }
                        if (performance.now() - t0 < ${MS - 500}) setTimeout(tick, 100); else done(); }; setTimeout(tick, 300); })`, MS + 5000);
                    const look = await p.evaluate('__look');
                    const lit = look.filter(([, o]) => o > 0.9), low = look.filter(([, , y]) => y > 10);
                    assert.ok(lit.length > 0, `${label}: a leaf is seen in full`);
                    assert.ok(low.length > 0, `${label}: a leaf is seen far below where it starts`);
                    assert.ok(look.some(([, o, y]) => o < 0.1 && y > 10), `${label}: a leaf fades out where it lands`);
                } finally { await p.close(); await ctx.dispose(); }
            }
        }
    } finally {
        await browser.close();
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(report.join('\n'));
    console.log('bar-style-passes-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
