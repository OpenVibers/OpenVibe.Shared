'use strict';
// Mount the real Shared feed and its revisioned stylesheet in Chrome. All requests stay on the fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
const fixture = require('./helpers/coupon-feed-fixture');
const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_CHROME === '1') throw new Error('Coupons feed requires Chrome in this lane');
    console.log('coupon-feed-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0);
}
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const script = "OpenVibeHome.feed(document.querySelector('main'), { frameBase: '/api', glimpse: 8, siteLines: false, views: false });";
const html = (theme) => {
    const vars = Object.entries(theme.variables).map(([name, value]) => name + ':' + value).join(';');
    return '<!doctype html><html lang="en" data-theme="' + theme.slug + '" data-theme-mode="' + theme.mode +
        '" data-ov-motion="off" style="color-scheme:' + theme.mode + ';' + vars +
        '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Coupon feed fixture</title><link rel="icon" href="data:,"></head><body style="margin:0;padding:8px;' +
        'background:var(--bg-primary);color:var(--text-primary);font:15px system-ui"><button id="start">Feed start</button>' +
        '<main></main><script src="/shared/ov-home.js"></script><script src="/fixture.js"></script></body></html>';
};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    const write = (type, data) => { res.writeHead(200, { 'content-type': type }); return res.end(data); };
    if (u.pathname === '/api/feed') {
        const data = fixture('http://127.0.0.1:' + server.address().port);
        // Picture-card behavior is covered by the DOM check; this fixture has no remote media.
        data.items[0].media = null;
        return write('application/json', JSON.stringify({ items: data.items, next_cursor: null }));
    }
    if (u.pathname === '/api/feed/examples') return write('application/json', '{}');
    if (u.pathname === '/fixture.js') return write('application/javascript', script);
    if (u.pathname === '/shared/ov-home.js') return write('application/javascript', fs.readFileSync(path.join(ROOT, 'ov-home.js')));
    if (u.pathname === '/feed') {
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'self'");
        return write('text/html', html(BUILTIN_THEMES.find((t) => t.slug === u.searchParams.get('theme'))));
    }
    if (/^\/c\/[a-z-]+$/.test(u.pathname) || u.pathname === '/') return write('text/plain', u.pathname);
    res.writeHead(404); res.end();
});

async function when(page, expr) {
    for (let i = 0; i < 60; i++) {
        try { if (await page.evaluate(expr)) return true; }
        catch (e) { if (!/context|navigat/i.test(String(e))) throw e; }
        await new Promise((r) => setTimeout(r, 50));
    }
    return false;
}
async function key(page, value, code) {
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: value, code: value, windowsVirtualKeyCode: code });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: value, code: value, windowsVirtualKeyCode: code });
}
async function check(browser, base, width, theme, paths) {
    const ctx = await browser.newContext();
    try {
        const page = await h.openPage(browser, ctx, { width, height: 844 });
        const end = '/feed?theme=' + theme;
        const load = async () => {
            await page.goto(base + end, { minMs: 50, quietMs: 100, maxMs: 5500 });
            assert.ok(await when(page, "document.querySelectorAll('main article').length === 4 && !!document.querySelector('#ovh-styles')?.sheet"),
                'the real feed and fetched styles mounted');
        };
        await load();
        const state = await page.evaluate("JSON.stringify((() => {" +
            "const rows = [...document.querySelectorAll('.ovfd-group.is-coupons a.ovfd-group-i')];" +
            "const wrap = (x) => { const css = getComputedStyle(x); return css.whiteSpace === 'normal' && css.overflowWrap === 'anywhere' && " +
            "x.scrollHeight <= x.clientHeight + 1 && x.scrollWidth <= x.clientWidth + 1; };" +
            "const text = [...document.querySelectorAll('.is-coupon .ovfd-text,.is-coupons .ovfd-group-terms,.is-coupons .ovfd-group-n')];" +
            "return { theme:document.documentElement.dataset.theme, width:innerWidth, overflow:document.documentElement.scrollWidth > innerWidth," +
            "links:rows.map(x=>[new URL(x.href).pathname, x.getBoundingClientRect().height, !!x.parentElement.closest('a')])," +
            "text: text.map(x=>[x.textContent,wrap(x)]) }; })())");
        const got = JSON.parse(state);
        assert.equal(got.theme, theme); assert.equal(got.width, width); assert.equal(got.overflow, false);
        assert.deepEqual(got.links.map(([p]) => p), [...paths, '/c/old-first', '/c/old-other']);
        assert.ok(got.links.every(([, height, nested]) => height >= 44 && !nested));
        assert.ok(got.text.every(([, wraps]) => wraps), 'all visible terms wrap without truncation or overflow');
        assert.match(got.text.map(([t]) => t).join(' '), /New customers only.*regional pickup.*Expires Jan 2.*Pickup only in the Northwest/i);

        await page.evaluate("document.querySelector('#start').focus()");
        const seen = [];
        // Traverse real keyboard focus, including the ordinary action row between cards.
        for (let i = 0; seen.length < got.links.length && i < 36; i++) {
            await key(page, 'Tab', 9);
            const focused = JSON.parse(await page.evaluate("JSON.stringify((() => { const a = document.activeElement;" +
                "return a.matches('.is-coupons a.ovfd-group-i') ? [new URL(a.href).pathname, a.matches(':focus-visible'),getComputedStyle(a).outlineStyle] : []; })())"));
            if (focused.length) {
                assert.deepEqual(focused.slice(1), [true, 'solid'], 'the focused offer has a visible indicator');
                seen.push(focused[0]);
            }
        }
        assert.deepEqual(seen, got.links.map(([p]) => p));
        await key(page, 'Enter', 13);
        assert.ok(await when(page, "location.pathname === '/c/old-other'"), 'Enter follows the focused exact offer');

        await load();
        const hit = await page.evaluate("(() => {const a = document.querySelector('.is-coupons a[href$=\"/c/pickup\"]');" +
            "a.scrollIntoView({block:'center'}); const r = a.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;" +
            "return a.contains(document.elementFromPoint(x,y)) && [x,y];})()");
        assert.ok(hit, 'a real pointer can reach the offer');
        const [x,y] = hit;
        if (width === 390) {
            await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{x,y}] });
            await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else for (const type of ['mousePressed', 'mouseReleased']) {
            await page.send('Input.dispatchMouseEvent', { type, x, y, button:'left', clickCount:1 });
        }
        assert.ok(await when(page, "location.pathname === '/c/pickup'"), 'tap/click follows that distinct offer');
        console.log('coupon-feed-chrome: ' + width + ' ' + theme + ' terms, links, focus, pointer and fit passed');
    } finally { await ctx.dispose(); }
}

(async () => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-coupon-feed-'));
    let browser;
    try {
        await listen(server);
        browser = await h.launch({ tmpDir: profile, args: ['--disable-background-networking', '--no-proxy-server',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
        const base = 'http://127.0.0.1:' + server.address().port;
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) await check(browser, base, width, theme, fixture(base).paths);
    } finally {
        if (browser) await browser.close();
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(profile, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
