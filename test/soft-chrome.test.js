'use strict';
const serveCss = require('./helpers/serve-css');
// soft.js in a real headless Chrome: the speculation rules are in the page, a hover prefetches, the navbar mark starts
// at the press and ends on the next page, the bar has exactly one view-transition name (kit.css's duplicate would skip
// the transition), and Calm/Off and on/off/exclude behave. Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('soft-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const page = (title, assets = '/shared', motion = 'full') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<link rel="icon" href="data:,">
<script>window.__vt = null; window.__nav = []; addEventListener('pagereveal', function (e) { window.__vt = e.viewTransition ? 'yes' : 'no'; const css = document.getElementById('ov-soft-css'); window.__softReady = !!css?.sheet; window.__softBlocksPaint = css?.hasAttribute('blocking'); });
addEventListener('pageswap', (e) => sessionStorage.setItem('soft-test-outgoing-transition', e.viewTransition ? 'yes' : 'no'));
window.OVMark = { navStart: function (k) { window.__nav.push('start:' + k); }, navEnd: function (k) { window.__nav.push('end:' + k); } };</script>
<script>document.documentElement.setAttribute('data-ov-motion','${motion}');</script>
<script src="${assets}/soft.js"></script></head>
<body><div id="navbar-mount"><nav class="openvibe-navbar" aria-label="Site">bar</nav></div>
<span class="ov-mark" data-ov-nav aria-hidden="true"></span>
<main id="top"><h1>${title}</h1>
<a id="ok" href="/two">two</a>
<a id="home" href="/">home</a>
<a id="slow" href="/slow" data-ov-no-prefetch>very slow CSS</a>
<a id="incoming-off" href="/incoming-off" data-ov-no-prefetch>motion Off on destination</a>
<a id="login" href="/login">login</a>
<a id="logout" href="/logout">logout</a>
<a id="download" href="/file.zip" download>zip</a>
<a id="query" href="/two?delete=1">query</a>
<a id="marked" href="/two" data-ov-no-prefetch>marked</a>
<a id="hash" href="#top">top</a></main></body></html>`;
const PAGES = {
    '/': page('Home'), '/two': page('Two', '/shared/two'), '/slow': page('Slow', '/shared/slow'),
    '/incoming-off': page('Off', '/shared/incoming-off', 'off'),
};
// 12-26: six more cold moves, each sheet 300 ms late (inside soft.js's 1000 ms wait). With the opt-in only in soft.css,
// Chrome revealed about one such page in two before the inserted sheet applied ("ViewTransition opt-in disabled").
const COLD_MOVES = 6;
for (let i = 1; i <= COLD_MOVES; i++) PAGES[`/cold-${i}`] = page(`Cold ${i}`, `/shared/cold-${i}`);
const softJs = fs.readFileSync(path.join(ROOT, 'soft.js'));
const softCss = fs.readFileSync(path.join(ROOT, 'soft.css'));
const hits = {};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    hits[u.pathname] = (hits[u.pathname] || 0) + 1;
    if (PAGES[u.pathname]) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(PAGES[u.pathname]); }
    if (/^\/shared\/(?:(?:two|slow|incoming-off|cold-\d)\/)?soft\.js$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(softJs); }
    const incoming = /^\/shared\/(two|slow|incoming-off|cold-\d)\/soft\.css$/.exec(u.pathname);
    if (incoming) {
        // Cold incoming opt-in CSS. The outgoing document cannot prime this distinct, no-store path.
        // The cold sheet comes 250 ms late (12-18: 550 ms against soft.js's 1000 ms limit failed about one run in five,
        // alone and on CI, and kept Shared main red); the arriving page still paints sooner, so the wait is proven.
        // 12-18: the cold sheet arrives in 60 ms (was 250): soft.js waits VT_CSS_WAIT_MS (1000) for it, and on a loaded hosted
        // runner 250 ms plus the page load ran past that, so the transition was abandoned (Shared #873/#874 red, main flaky).
        // Still cold (no-store, a fresh request); 'slow' (1600 ms) still proves the fallback.
        // 12-26: the flake was not the wait. Chrome can reveal the page before the inserted sheet applies, so soft.js now
        // opts in with an adopted sheet at once; the cold-N pages (300 ms) are the moves that caught it.
        const late = incoming[1] === 'slow' ? 1600 : incoming[1].startsWith('cold-') ? 300 : 60;
        return setTimeout(() => { res.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' }); res.end(softCss); }, late);
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-soft-'));
    // Headless Chrome reports no pointer by default; this is a desktop with a mouse, as the hover prefetch expects.
    const browser = await h.launch({ tmpDir, args: ['--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4'] });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 1280, block: ['*openvibe.network*'] });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await p.evaluate(`new Promise((r) => (window.OpenVibeSoft ? r() : addEventListener('load', () => r())))`);

        const waitSheet = (id) => p.evaluate(`new Promise((r) => { const t = () => { const l = document.getElementById('${id}'); if (l && l.sheet && l.sheet.cssRules && l.sheet.cssRules.length) r(); else setTimeout(t, 20); }; t(); })`);
        const activeCss = () => p.evaluate(`(async () => { const isOff = (document.adoptedStyleSheets || []).some((s) => [...s.cssRules].some((r) => r.cssText.includes('navigation: none'))); if (isOff) return '@view-transition{navigation:none}'; const l = document.getElementById('ov-soft-css'); return l ? await (await fetch(l.href)).text() : ''; })()`);
        const seen = await p.evaluate(`(async () => {
            const rules = document.querySelector('script[type="speculationrules"]');
            const isOff = (document.adoptedStyleSheets || []).some((s) => [...s.cssRules].some((r) => r.cssText.includes('navigation: none')));
            const l = document.getElementById('ov-soft-css');
            const style = isOff ? '@view-transition{navigation:none}' : (l ? await (await fetch(l.href)).text() : '');
            const named = [...document.querySelectorAll('*')]
                .map((el) => getComputedStyle(el).viewTransitionName)
                .filter((n) => n && n !== 'none');
            return {
                rules: rules ? JSON.parse(rules.textContent) : null,
                api: Object.keys(window.OpenVibeSoft || {}).sort(),
                style,
                named,
                mount: getComputedStyle(document.getElementById('navbar-mount')).viewTransitionName,
                bar: getComputedStyle(document.querySelector('.openvibe-navbar')).viewTransitionName,
            };
        })()`);
        assert.deepStrictEqual(seen.api, ['exclude', 'off', 'on'], 'window.OpenVibeSoft = { on, off, exclude }');
        assert.ok(seen.rules && seen.rules.prefetch, 'the speculation rules are in the page');
        assert.strictEqual(seen.rules.prerender, undefined, 'no prerender rule');
        assert.strictEqual(seen.rules.prefetch[0].eagerness, 'conservative', 'the same-origin prefetch starts at the press');
        assert.strictEqual(seen.rules.prefetch[1].where.and[0].selector_matches, '[data-ov-net-link]', 'the navbar\'s cross-site links are kept');
        const where = seen.rules.prefetch[0].where.and;
        const paths = where.find((c) => c.not && c.not.href_matches).not.href_matches;
        const selectors = where.find((c) => c.not && c.not.selector_matches).not.selector_matches;
        assert.ok(paths.includes('/logout*') && paths.includes('/login*') && paths.includes('/api/*'), 'sign-in/out and the API are out');
        assert.ok(paths.includes('/*.zip'), 'downloads by extension are out');
        assert.ok(selectors.includes('[download]'), 'a download link is out');
        assert.ok(selectors.includes('[href*="?"]'), 'a query link is out');
        assert.ok(selectors.includes('[data-ov-no-prefetch]'), 'a marked link is out');

        assert.ok(seen.style.includes('@view-transition{navigation:auto}'), 'cross-document transitions are on');
        assert.strictEqual(seen.mount, 'ov-soft-bar', 'the bar mount is the named element');
        assert.strictEqual(seen.bar, 'none', 'the nested bar is not named a second time');
        assert.strictEqual(seen.named.filter((n) => n === 'ov-soft-bar').length, 1, 'exactly one element has the bar name');
        assert.ok(!seen.named.includes('ov-navbar'), 'no leftover kit.css name');

        // A hover on a computer prefetches after 80 ms; the press starts the mark before the click is dispatched.
        const before = hits['/two'] || 0;
        await p.evaluate(`(() => { const a = document.getElementById('ok'); a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return 1; })()`);
        await p.evaluate(`new Promise((r) => setTimeout(r, 160))`);
        assert.ok((hits['/two'] || 0) > before, 'the hover fetched /two before any click');
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('link[rel="prefetch"]').length`), 1, 'one prefetch link');
        await p.evaluate(`(() => { const a = document.getElementById('ok'); a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })); return 1; })()`);
        assert.deepStrictEqual(await p.evaluate(`window.__nav`), ['start:page'], 'the mark started on the press');

        // Calm keeps the fade and shortens it; Off removes the transition; on()/off()/exclude() work.
        await p.evaluate("document.documentElement.setAttribute('data-ov-motion','reduced'); 1");
        const calm = await activeCss();
        assert.ok(calm.includes('navigation:auto') && calm.includes('--ov-soft-fade:.12s'), 'Calm keeps a shorter fade');
        await p.evaluate("document.documentElement.setAttribute('data-ov-motion','off'); 1");
        const still = await activeCss();
        assert.ok(still.includes('@view-transition{navigation:none}'), 'Off has no transition');
        await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','full'); OpenVibeSoft.off(); 1`);
        const off = await p.evaluate(`({ rules: !!document.querySelector('script[type="speculationrules"]') })`);
        assert.strictEqual(off.rules, false, 'off() removes the rules');
        assert.ok((await activeCss()).includes('navigation:none'), 'off() has no transition');
        const back = await p.evaluate(`({ rules: (OpenVibeSoft.on(), OpenVibeSoft.exclude('#marked'), JSON.parse(document.querySelector('script[type="speculationrules"]').textContent)) })`);
        assert.ok((await activeCss()).includes('navigation:auto'), 'on() restores the transition');
        assert.ok(JSON.stringify(back.rules).includes('"#marked"'), 'exclude(selector) joins the rule');

        // A real move between two pages runs a cross-document transition and ends the ring on the next page.
        await waitSheet('ov-soft-css');
        await p.evaluate('new Promise((r) => setTimeout(r, 100))');
        await p.evaluate(`document.getElementById('ok').click(); 1`);
        await p.settle({ quietMs: 300, maxMs: 5000 });
        assert.strictEqual(await p.evaluate('location.pathname'), '/two', 'the link moved to the next page');
        assert.strictEqual(await p.evaluate('window.__vt'), 'yes', 'the arriving page got a view transition despite cold opt-in CSS');
        assert.strictEqual(await p.evaluate('window.__softReady'), true, 'the delayed opt-in stylesheet was ready at pagereveal');
        assert.strictEqual(hits['/shared/two/soft.css'], 1, 'the stylesheet was not detached and requested again');
        assert.deepStrictEqual(await p.evaluate('window.__nav'), ['end:page'], 'the mark finished once on the next page');

        // Every move keeps its transition while its look is still on the way, not only the lucky ones.
        const missed = [];
        for (let i = 1; i <= COLD_MOVES; i++) {
            await waitSheet('ov-soft-css');
            await p.evaluate(`location.assign('/cold-${i}'); 1`);
            await p.settle({ quietMs: 300, maxMs: 5000 });
            assert.strictEqual(await p.evaluate('location.pathname'), `/cold-${i}`, `the move reached /cold-${i}`);
            assert.strictEqual(await p.evaluate(`sessionStorage.getItem('soft-test-outgoing-transition')`), 'yes', `the page before /cold-${i} offered a transition`);
            if (await p.evaluate('window.__vt') !== 'yes') missed.push(`/cold-${i}`);
            assert.strictEqual(hits[`/shared/cold-${i}/soft.css`], 1, `/cold-${i} asked for its sheet once`);
        }
        assert.deepStrictEqual(missed, [], 'every arriving page whose look came 300 ms late still got its view transition');

        // With motion Off on the outgoing page there is no transition into the next one.
        await p.evaluate(`document.documentElement.setAttribute('data-ov-motion','off'); new Promise((r) => setTimeout(r, 50))`);
        assert.ok((await activeCss()).includes('navigation:none'), 'the outgoing page turned its transition off');
        await p.evaluate(`document.getElementById('home').click(); 1`);
        await p.settle({ quietMs: 300, maxMs: 5000 });
        assert.strictEqual(await p.evaluate('location.pathname'), '/', 'the link moved back');
        assert.strictEqual(await p.evaluate('window.__vt'), 'no', 'motion Off has no transition');

        // The transition is optional, so a request past the render budget cannot hold the incoming page until it loads.
        await p.evaluate(`document.getElementById('slow').click(); 1`);
        await p.settle({ quietMs: 300, maxMs: 5500 });
        assert.strictEqual(await p.evaluate('location.pathname'), '/slow');
        assert.strictEqual(await p.evaluate(`sessionStorage.getItem('soft-test-outgoing-transition')`), 'yes', 'the old page qualified for a transition');
        assert.strictEqual(await p.evaluate('window.__vt'), 'no', 'the slow stylesheet falls back to a plain navigation');
        assert.strictEqual(await p.evaluate('window.__softReady'), false, 'the browser revealed before the overdue stylesheet');
        await waitSheet('ov-soft-css');
        assert.strictEqual(hits['/shared/slow/soft.css'], 1, 'the browser can still finish the deferred sheet once');

        await p.evaluate(`document.getElementById('incoming-off').click(); 1`);
        await p.settle({ quietMs: 300, maxMs: 5000 });
        assert.strictEqual(await p.evaluate('location.pathname'), '/incoming-off');
        assert.strictEqual(await p.evaluate(`sessionStorage.getItem('soft-test-outgoing-transition')`), 'yes', 'the old page allowed a transition');
        assert.strictEqual(await p.evaluate('window.__vt'), 'no', 'the arriving page can still turn the transition Off');
        assert.strictEqual(await p.evaluate('window.__softBlocksPaint'), false, 'the incoming Off page did not block first paint for transition CSS');
        await waitSheet('ov-soft-css');

        assert.deepStrictEqual(p.state.errors.filter((e) => /speculation|view.?transition|CSSViewTransition/i.test(e.text)), [], 'no speculation or view-transition error in the page');
    } finally {
        await browser.close();
        server.close();
    }
    console.log('soft-chrome: rules, a hover prefetch, the mark start/end, one bar name, Calm/Off and on/off/exclude in real Chrome');
})().catch((err) => { console.error(err); process.exit(1); });
