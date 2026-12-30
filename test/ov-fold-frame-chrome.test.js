'use strict';
// The fold and the Frame from the first frame (Network's home, 12-29, #1918), in real Chrome at 320, 390 and 1280 px:
//   - frame.serverNav (the bar a server prints) fits the screen with no script and no FRAME_CRITICAL_CSS: the document is
//     as wide as the screen in every frame, from the first one (navbar.js held back) to after navbar.js has taken over,
//     signed out and signed in, and the page below the bar does not move when it takes over;
//   - a page wider than its screen (a phone's layout viewport grows to it) keeps and reads its places under the
//     screen's width, not the page's (it was w420 at 390 px: every visit guessed);
//   - navbar.js, ov-trending.js, ov-icons.js and ov-glyphs.js measure and fill nothing inside a folded block (each
//     getBoundingClientRect, getClientRects, scroll and client size, getComputedStyle, innerHTML and replaceChildren
//     there is counted), and do it all once it opens: icons drawn, the search box's line attached, a field's ring
//     marked, a scroller reachable by keyboard;
//   - the printed bar's name and links are readable (4.5:1) on its ground before any script, on a page without theme
//     tokens and on a light theme's tokens;
//   - a block that opens exactly as tall as its guess is kept for the next visit.
//   node test/ov-fold-frame-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const h = require('../browser-harness');
const serve = require('../serve');
const frame = require('../frame');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-fold-frame-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const WIDTHS = [320, 390, 1280];
const LINKS = ['Home', 'Sites', 'Tools', 'Games', 'Updates', 'About'].map((label) => ({ label, href: '/' + label.toLowerCase() }));
const USER = { id: 'u1', username: 'ada', display_name: 'Ada' };
const FRAMES = 'new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
// WCAG contrast of two computed colours (rgb() or rgba() with no alpha).
const luminance = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { const x = Number(v) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// The printed bar's ground, and the colour of its name and of each link, before any script.
const COLOURS = `(() => { const n = document.querySelector('#navbar-mount > nav[data-ov-server-nav]'), c = (el) => getComputedStyle(el).color;
    return { ground: getComputedStyle(n).backgroundColor, brand: c(n.querySelector('a:not([data-ov-nav-link])')), links: [...n.querySelectorAll('a[data-ov-nav-link]')].map(c) }; })()`;

// Every frame from the first one: how wide the document is against the screen, where the bar and the page are.
const WATCH = `<script>window.frames_ = []; (function tick() { var d = document.documentElement, n = document.querySelector('#navbar-mount > nav'), m = document.querySelector('main');
    frames_.push({ doc: d.scrollWidth, inner: innerWidth, client: d.clientWidth, took: !!n && !n.hasAttribute('data-ov-server-nav'),
        bar: n ? Math.round(n.getBoundingClientRect().height) : 0, main: m ? Math.round(m.getBoundingClientRect().top) : null, fold: window.OVFold && OVFold.width ? OVFold.width() : null });
    if (frames_.length < 2000) requestAnimationFrame(tick); })();</script>`;
const head = (extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fold and frame</title><link rel="icon" href="data:,"><style>body { margin: 0; font: 16px/1.5 system-ui, sans-serif; } section { margin: 0; }</style>
${extra}<script src="/shared/ov-fold-first.js"></script>`;
const NAVBAR = (user) => `<script src="/shared/navbar.js" defer></script><script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'network',
    user: ${JSON.stringify(user)}, ${user ? "token: 'tok-1', " : ''}links: ${JSON.stringify(LINKS)}, countViews: false, notifications: false, wallet: false, messages: false,
    presence: false, dock: false, releaseWatch: false, networkLinks: false, speculate: false, appBar: false }); });</script>`;

// A theme's light tokens, as theme-loader.js sets them on a light theme.
const LIGHT = '<style>:root { --bg-secondary: #f4f4f7; --border: #d4d4dc; --text-primary: #14141a; }</style>';
// Network's home as it is printed: its own head (no FRAME_CRITICAL_CSS, no theme tokens unless given), the server's bar,
// a folded page below.
const BAR_PAGE = (user, wide, tokens = '') => head(WATCH + tokens) + NAVBAR(user) + `</head><body>
${frame.serverNav({ name: 'OpenVibe.Network', service: 'network', home: '/', links: LINKS })}
<main data-ov-fold-root><h1>Go live, chat, play</h1>${wide ? '<div id="wide" style="width: 600px; height: 20px">A row wider than a phone</div>' : ''}
<div style="height: 8000px"></div><section data-ov-fold="far" id="far"><div style="height: 300px">Far</div></section></main></body></html>`;

// A folded block holding what each shared script fills or measures.
const PROBE = `<script>window.touched = []; (function () {
    var inside = function (el) { return !!el && el.nodeType === 1 && document.documentElement.hasAttribute('data-ov-folding') && !!el.parentElement && !!el.parentElement.closest('[data-ov-fold]:not([data-ov-open])'); };
    var note = function (what, el) { if (inside(el)) touched.push(what + ' ' + (el.id || el.className || el.tagName)); };
    var E = Element.prototype;
    ['getBoundingClientRect', 'getClientRects', 'replaceChildren', 'insertAdjacentElement', 'insertAdjacentHTML'].forEach(function (k) {
        var f = E[k]; E[k] = function () { note(k, this); return f.apply(this, arguments); };
    });
    [[E, 'innerHTML', 'set'], [E, 'scrollWidth', 'get'], [E, 'scrollHeight', 'get'], [E, 'clientWidth', 'get'], [HTMLElement.prototype, 'offsetWidth', 'get'], [HTMLElement.prototype, 'offsetParent', 'get']].forEach(function (x) {
        var d = Object.getOwnPropertyDescriptor(x[0], x[1]), w = {}; w[x[2]] = function (v) { note(x[1], this); return x[2] === 'set' ? d.set.call(this, v) : d.get.call(this); };
        Object.defineProperty(x[0], x[1], Object.assign({}, d, w));
    });
    var gcs = window.getComputedStyle; window.getComputedStyle = function (el) { note('getComputedStyle', el); return gcs.apply(this, arguments); };
})();</script>`;
const FILL_PAGE = head(PROBE) + `<script src="/shared/ov-glyphs.js" defer></script><script src="/shared/ov-icons.js" defer></script>${NAVBAR(null)}</head><body>
<div id="navbar-mount"></div><main data-ov-fold-root><h1>Folded insides are left alone</h1><div style="height: 4000px"></div>
<section data-ov-fold="far" id="far"><h2>Far heading</h2>
<p><i id="glyph" data-ov-icon="eye"></i> <span id="ring-icon" class="ov-icon" data-icon="live"></span> <span id="app" class="ov-appicon" data-icon="live"></span></p>
<form action="/search" role="search"><input id="q" type="search" name="q" placeholder="Search"></form>
<div style="border: 1px solid; padding: 4px; width: 260px"><input id="field" type="text" style="border: 0; width: 240px"></div>
<div id="scroller" style="overflow: auto; height: 60px"><div style="height: 300px">Tall</div></div></section></main></body></html>`;

// A block whose insides are exactly as tall as its guess, with no margins.
const GUESS_PAGE = head() + `</head><body><main data-ov-fold-root><div style="height: 3000px"></div>
<section data-ov-fold="exact" id="exact" style="--ov-fold-guess: 400px"><div style="height: 400px">As tall as the guess</div></section>
<div style="height: 2000px"></div></main></body></html>`;

async function server() {
    const pages = new Map();
    let hold = null;
    const app = express();
    // navbar.js waits while the test holds it, so the first frames are the server's bar alone.
    app.use('/shared', (req, res, next) => (req.path === '/navbar.js' && hold ? hold.then(next) : next()));
    app.use('/shared', serve.handler());
    app.get('/p/:name', (req, res) => res.type('html').set('Cache-Control', 'no-store').send(pages.get(req.params.name)));
    app.get('/other', (req, res) => res.type('html').send('<!doctype html><title>Other</title><p>Another page.</p>'));
    const srv = http.createServer(app);
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    return {
        base: `http://127.0.0.1:${srv.address().port}`, pages,
        hold: () => { let release; hold = new Promise((ok) => { release = ok; }); return () => { hold = null; release(); }; },
        close: () => srv.close(),
    };
}

async function fresh(browser, width) {
    const ctx = await browser.newContext();
    const page = await h.openPage(browser, ctx, { width, height: 844, block: ['*://openvibe.network/*', '*://*.openvibe.network/*'] });
    return { page, done: async () => { await page.close(); await ctx.dispose(); } };
}
/** A fresh visit, from another page of the same origin; `loaded` waits for the load event. */
async function go(page, url, loaded = true) {
    await page.send('Page.navigate', { url });
    if (loaded) await h.eventually(async () => assert.ok(await page.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`), `${url} loaded`), { timeout: 15000 });
}

(async () => {
    const srv = await server();
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fold-frame-')) });
    const report = [];
    try {
        // The server's bar fits the screen before any script, and after navbar.js; nothing below moves. On a white page
        // with no theme tokens its name and links are readable on its fallback ground, and on a light theme's tokens too.
        for (const width of WIDTHS) {
            for (const [user, tokens] of [[null, ''], [USER, ''], ...(width === 390 ? [[null, LIGHT]] : [])]) {
                const label = `${width} px, ${user ? 'signed in' : 'signed out'}${tokens ? ', light tokens' : ''}`;
                const { page, done } = await fresh(browser, width);
                try {
                    srv.pages.set('bar', BAR_PAGE(user, false, tokens));
                    await go(page, srv.base + '/other');
                    const release = srv.hold();
                    await go(page, srv.base + '/p/bar', false);
                    await h.eventually(async () => assert.ok(await page.evaluate('(window.frames_ || []).length >= 3 && !!document.querySelector("main")'), `${label}: frames before navbar.js`), { timeout: 10000 });
                    const before = await page.evaluate('frames_.slice()');
                    assert.ok(before.every((f) => !f.took), `${label}: navbar.js was held back`);
                    const colours = await page.evaluate(COLOURS);
                    const ratios = [colours.brand, ...colours.links].map((c) => contrast(c, colours.ground));
                    assert.equal(ratios.length, 1 + LINKS.length, `${label}: the name and every link measured`);
                    for (const [i, r] of ratios.entries()) assert.ok(r >= 4.5, `${label}: ${i ? `link ${LINKS[i - 1].label}` : 'the name'} is readable before any script (${r.toFixed(2)}:1, ${i ? colours.links[i - 1] : colours.brand} on ${colours.ground})`);
                    release();
                    await h.eventually(async () => assert.ok(await page.evaluate('document.readyState === "complete" && frames_[frames_.length - 1].took && !!document.getElementById("openvibe-navbar-styles")?.sheet'), `${label}: navbar.js took over`), { timeout: 15000 });
                    await page.evaluate(FRAMES); await sleep(300); await page.evaluate(FRAMES);
                    const all = await page.evaluate('frames_.slice()');
                    for (const f of all) {
                        // On a phone the window grows to a page wider than the screen; a computer's scrollbar is not the page's.
                        assert.ok(f.doc <= f.client && f.client <= width && f.inner === width, `${label}: the document is as wide as the screen in every frame (${f.took ? 'after' : 'before'} navbar.js: ${f.doc} px in ${f.client} px, window ${f.inner} px)`);
                    }
                    const printed = before[before.length - 1], taken = all[all.length - 1];
                    assert.equal(printed.bar, 53, `${label}: the printed bar is 53 px tall, its line included`);
                    assert.equal(taken.bar, printed.bar, `${label}: the bar keeps its height when navbar.js takes over`);
                    assert.equal(taken.main, printed.main, `${label}: the page below the bar does not move`);
                    assert.equal(taken.fold, width, `${label}: the fold reads the screen's width`);
                    report.push(`${label}: ${all.length} frames as wide as the screen, bar ${printed.bar} → ${taken.bar} px, page at ${printed.main} → ${taken.main} px, name and links at least ${Math.min(...ratios).toFixed(2)}:1 before any script`);
                } finally { await done(); }
            }
        }

        // A page wider than its screen: places are kept and read under the screen's width.
        for (const width of WIDTHS) {
            const { page, done } = await fresh(browser, width);
            try {
                srv.pages.set('wide', BAR_PAGE(null, true));
                await go(page, srv.base + '/other');
                await page.evaluate(`localStorage.setItem('ov_fold', JSON.stringify({ '/p/wide': { w${width}: { far: [777, 0, 0] } } }))`);
                await go(page, srv.base + '/p/wide');
                await page.evaluate(FRAMES);
                const s = await page.evaluate('({ inner: innerWidth, fold: OVFold.width(), folded: !document.getElementById("far").hasAttribute("data-ov-open"), h: Math.round(document.getElementById("far").getBoundingClientRect().height), })');
                if (width < 600) assert.ok(s.inner > width, `${width} px: the page is wider than its screen (window ${s.inner} px), as the test means`);
                assert.equal(s.fold, width, `${width} px: the fold's width is the screen's`);
                assert.ok(s.folded, `${width} px: the far block is folded`);
                assert.equal(s.h, 777, `${width} px: the place kept at ${width} px is the one taken, not the guess`);
                await page.evaluate('document.getElementById("far").scrollIntoView()');
                await h.eventually(async () => assert.ok(await page.evaluate('document.getElementById("far").hasAttribute("data-ov-open")')), { timeout: 5000 });
                await page.evaluate(FRAMES);
                await go(page, srv.base + '/other');
                const kept = await page.evaluate('JSON.parse(localStorage.getItem("ov_fold"))["/p/wide"]');
                assert.deepEqual(Object.keys(kept), [`w${width}`], `${width} px: kept under the screen's width only (window ${s.inner} px)`);
                assert.deepEqual(kept[`w${width}`].far, [300, 0, 0], `${width} px: the height it took open`);
                report.push(`${width} px, a window ${s.inner} px wide: places read and kept under w${width}`);
            } finally { await done(); }
        }

        // The shared scripts leave a folded block alone, and fill it once it opens.
        for (const width of WIDTHS) {
            const { page, done } = await fresh(browser, width);
            try {
                srv.pages.set('fill', FILL_PAGE);
                await go(page, srv.base + '/other');
                await go(page, srv.base + '/p/fill');
                // navbar.js reads the page's scrollers when it is idle, 3 s and 4 s after it starts; the fold opens what is
                // left 10 s after load. In between, everything has had its turn at the folded block.
                await h.eventually(async () => assert.ok(await page.evaluate('!!window.OVGlyphs && !!window.OpenVibeIcons && !!window.OVTrending')), { timeout: 10000 });
                await sleep(6500);
                const asleep = await page.evaluate(`({ folded: !document.getElementById('far').hasAttribute('data-ov-open'), touched: touched.slice(),
                    glyph: !!document.querySelector('#glyph svg'), icon: !!document.querySelector('#ring-icon svg'), app: !!document.querySelector('#app .ov-icon'),
                    line: !!document.querySelector('#far .ovt-ghost'), ring: document.getElementById('field').hasAttribute('data-ov-field'), scroller: document.getElementById('scroller').hasAttribute('tabindex') })`);
                assert.ok(asleep.folded, `${width} px: the block is still folded`);
                assert.deepEqual(asleep.touched, [], `${width} px: nothing measured or written inside the folded block`);
                assert.deepEqual([asleep.glyph, asleep.icon, asleep.app, asleep.line, asleep.ring, asleep.scroller], [false, false, false, false, false, false], `${width} px: nothing drawn or attached while folded`);
                await page.evaluate("OVFold.open(document.getElementById('far'))");
                await h.eventually(async () => assert.deepEqual(await page.evaluate(`[!!document.querySelector('#glyph svg'), !!document.querySelector('#ring-icon svg'), !!document.querySelector('#app .ov-icon svg'),
                    !!document.querySelector('#far .ovt-ghost'), document.getElementById('field').hasAttribute('data-ov-field'), document.getElementById('scroller').getAttribute('tabindex')]`),
                [true, true, true, true, true, '0'], `${width} px: once open, the icons are drawn, the line attached, the ring marked, the scroller reachable`), { timeout: 8000 });
                report.push(`${width} px: no read or write inside the folded block in 6.5 s; all of it done once it opened`);
            } finally { await done(); }
        }

        // A block as tall as its guess is kept.
        for (const width of WIDTHS) {
            const { page, done } = await fresh(browser, width);
            try {
                srv.pages.set('guess', GUESS_PAGE);
                await go(page, srv.base + '/other');
                await go(page, srv.base + '/p/guess');
                assert.ok(await page.evaluate('!document.getElementById("exact").hasAttribute("data-ov-open") && OVFold.watching'), `${width} px: the block is folded`);
                assert.equal(await page.evaluate('Math.round(document.getElementById("exact").getBoundingClientRect().height)'), 400, `${width} px: folded at its guess`);
                await page.evaluate('document.getElementById("exact").scrollIntoView()');
                await h.eventually(async () => assert.ok(await page.evaluate('document.getElementById("exact").hasAttribute("data-ov-open")')), { timeout: 5000 });
                await page.evaluate(FRAMES);
                await go(page, srv.base + '/other');
                const kept = await page.evaluate('JSON.parse(localStorage.getItem("ov_fold") || "{}")["/p/guess"] || {}');
                assert.deepEqual(kept[`w${width}`], { exact: [400, 0, 0] }, `${width} px: a block that opened as tall as its guess is kept`);
                report.push(`${width} px: a block as tall as its guess kept as [400, 0, 0]`);
            } finally { await done(); }
        }
    } finally {
        await browser.close();
        srv.close();
    }
    for (const line of report) console.log('  ' + line);
    console.log('ov-fold-frame-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
