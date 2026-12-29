'use strict';
// A short page with the app bar ends where it should (12-29, measured on openvibe.tools, .community and .wiki at
// /nope-xyz: footer.js's floor, a top margin that brought the footer to the window's end, and bottom.js's room, a bottom
// padding that kept the end out from under the bar, worked against each other, and which came first changed the end:
// 45 px of empty scroll with the footer under the bar, or the footer floating at 1,094 of 2,100 px over 149 px of empty
// scroll). Now both are worked out in one read and written together. In real headless Chrome at 390 px wide and 844,
// 1500 and 2100 px high, with the whole Frame (the navbar loads bottom.js and the app bar, footer.js draws the footer):
//   - footer.js first (bottom.js held back) and bottom.js first (footer.js held back), each cold and then from the cache;
//   - a short page whose footer has its own margin, a short page whose body is min-height: 100vh, a short page without a
//     footer: no scroll at all, and the footer's end at the bar's top;
//   - a page a little longer than the room above the bar, and a page longer than the window: scrolled to the end, the
//     last line clears the bar, and no more than that;
//   - a short page that grows later (a feed) and shrinks again, the bar going and coming (a panel open), and the window
//     turned on its side and back: each ends by the same rules (no bar: the footer's end at the window's end).
//   - and at 1280 px, where there is no bar, a short page's footer ends at the window's end.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('short-page-end-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const WIDTH = 390, HEIGHTS = [844, 1500, 2100];
const HOLD = 300;   // ms a held-back script waits on its first (cold) load
const LINKS = "[{ label: 'Home', href: '/', icon: 'fa-house' }, { label: 'Browse', href: '/browse', icon: 'fa-compass' }, { label: 'Chat', href: '/chat', icon: 'fa-comment' }]";

function page(q) {
    const footer = q.kind !== 'none';
    const css = q.kind === 'min' ? 'body{min-height:100vh}' : '#ov-footer{margin-top:40px}';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Not found · OpenVibe.Tools</title><link rel="icon" href="data:,">
<style>*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui;background:#10131a;color:#e6edf7}main{display:block;padding:16px}h1{margin:0 0 8px}p{margin:0}${css}</style>
<script>window.fetch = async () => new Response('{}', { status: 404 }); try { localStorage.clear(); } catch {}</script>
</head><body><div id="navbar-mount"></div><main id="main"><h1>Page not found</h1><p id="last">Nothing lives at this address.</p><div id="fill" style="height:${Number(q.fill) || 0}px"></div></main>
${footer ? '<footer id="ov-footer" class="ovf"></footer>' : ''}
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'tools', mount: '#navbar-mount', brandName: 'OpenVibe.Tools', links: ${LINKS}, appBar: ${LINKS},
  user: null, countViews: false, notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false });</script>
${footer ? `<script async src="/shared/footer.js" onload="OpenVibeFooter.init({ service: 'tools', variant: 'compact', mount: '#ov-footer', structuredData: false, shipped: false })"></script>` : ''}
</body></html>`;
}

let held = '';   // the script the page being loaded holds back: 'bottom.js' or 'footer.js'
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/page') {
        held = u.searchParams.get('held') || '';
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(page(Object.fromEntries(u.searchParams)));
    }
    if (serveCss(req, res)) return;
    const m = /^\/shared\/([a-z0-9-]+\.(js|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        const send = () => { res.writeHead(200, { 'content-type': m[2] === 'js' ? 'application/javascript' : 'font/woff2', 'cache-control': 'public, max-age=600' }); res.end(fs.readFileSync(path.join(ROOT, m[1]))); };
        return m[1] === held ? setTimeout(send, HOLD) : send();
    }
    res.writeHead(404); res.end();
});

// Numbers only: where the footer, its last line, the bar and the page's end are.
const STATE = `(() => {
    const se = document.scrollingElement, f = document.getElementById('ov-footer'), bar = document.querySelector('.ovnav-appbar');
    const bs = bar && getComputedStyle(bar), br = bar && bar.getBoundingClientRect();
    const shown = !!(br && br.height && bs.display !== 'none' && bs.visibility !== 'hidden' && !document.body.classList.contains('ov-panel-open'));
    const fr = f && f.getBoundingClientRect(), fs = f && getComputedStyle(f);
    const last = f ? fr.bottom - parseFloat(fs.paddingBottom) - parseFloat(fs.borderBottomWidth) : document.getElementById('last').getBoundingClientRect().bottom;
    return { H: innerHeight, scroll: se.scrollHeight - se.clientHeight, top: se.scrollTop, bar: shown, barH: shown ? br.height : 0, barTop: shown ? br.top : innerHeight,
        foot: f ? fr.bottom : null, last, drawn: !f || !!f.querySelector('a'), wide: se.scrollWidth > innerWidth,
        main: document.getElementById('main').getBoundingClientRect().bottom + se.scrollTop, footH: f ? fr.height : 0 };
})()`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const frames = (p) => p.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))))');

// A short page: nothing to scroll, the footer's end at the bar's top (the window's end without a bar).
async function short(p, label, { bar = true } = {}) {
    await h.eventually(async () => {
        const v = await p.evaluate(STATE);
        const at = `${label}: ${JSON.stringify(v)}`;
        assert.ok(v.drawn, `${at}: the footer is drawn`);
        assert.equal(v.bar, bar, `${at}: the bar is ${bar ? 'shown' : 'away'}`);
        assert.ok(!v.wide, `${at}: no sideways scroll`);
        assert.equal(v.scroll, 0, `${at}: no scroll at all`);
        if (v.foot != null) assert.ok(Math.abs(v.foot - v.barTop) <= 1, `${at}: the footer ends at the ${bar ? 'bar\'s top' : 'window\'s end'} (${v.foot} for ${v.barTop})`);
        else assert.ok(v.last <= v.barTop, `${at}: the last line is above the bar`);
    }, { timeout: 4000, every: 60 });
    // and it stays there
    await wait(150);
    const v = await p.evaluate(STATE);
    assert.equal(v.scroll, 0, `${label}: still no scroll: ${JSON.stringify(v)}`);
    if (v.foot != null) assert.ok(Math.abs(v.foot - v.barTop) <= 1, `${label}: still at the end: ${JSON.stringify(v)}`);
}
// A longer page: scrolled to the end, the last line clears the bar, no more.
async function longer(p, label, { bar = true } = {}) {
    await h.eventually(async () => {
        await p.evaluate('document.scrollingElement.scrollTop = 1e7, 0');
        await frames(p);
        const v = await p.evaluate(STATE);
        const at = `${label}: ${JSON.stringify(v)}`;
        assert.ok(v.drawn, `${at}: the footer is drawn`);
        assert.equal(v.bar, bar, `${at}: the bar is ${bar ? 'shown' : 'away'}`);
        assert.ok(!v.wide, `${at}: no sideways scroll`);
        assert.ok(v.scroll > 0, `${at}: the page scrolls`);
        assert.ok(v.last <= v.barTop + 0.5, `${at}: the last line clears the bar (${v.last} for ${v.barTop})`);
        assert.ok(v.last >= v.barTop - 4, `${at}: and no more than that (${v.barTop - v.last} px of room)`);
    }, { timeout: 4000, every: 60 });
    await p.evaluate('document.scrollingElement.scrollTop = 0, 0');
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-short-end-'));
    const browser = await h.launch({ tmpDir });
    let loads = 0;
    try {
        for (const height of HEIGHTS) {
            // How long the page is without any room added: the content, the footer's own 40 px and the footer.
            const ctx0 = await browser.newContext();
            const p0 = await h.openPage(browser, ctx0, { width: WIDTH, height });
            await p0.goto(`${base}/page?kind=short`, { maxMs: 8000, quietMs: 250 });
            let size;
            await h.eventually(async () => { size = await p0.evaluate(STATE); assert.ok(size.drawn && size.bar && size.footH > 0); }, { timeout: 5000 });
            await p0.close(); await ctx0.dispose();
            const natural = size.main + 40 + size.footH;
            const fills = { near: Math.round(height - size.barH / 2 - natural), long: Math.round(height + 80 - natural) };
            for (const held of ['bottom.js', 'footer.js']) {
                const first = held === 'bottom.js' ? 'footer.js first' : 'bottom.js first';
                const ctx = await browser.newContext();
                const p = await h.openPage(browser, ctx, { width: WIDTH, height });
                try {
                    // A page without a footer loads no footer.js: once, not once for each order.
                    for (const kind of held === 'bottom.js' ? ['short', 'min', 'none', 'near', 'long'] : ['short', 'min', 'near', 'long']) {
                        for (const files of ['cold', 'cached']) {
                            const label = `390x${height} ${kind}, ${first}, ${files}`;
                            await p.send('Network.setCacheDisabled', { cacheDisabled: files === 'cold' });
                            await p.goto(`${base}/page?kind=${kind}&held=${held}&fill=${fills[kind] || 0}`, { maxMs: 8000, quietMs: 150, minMs: 100 });
                            if (kind === 'near' || kind === 'long') await longer(p, label); else await short(p, label);
                            loads++;
                        }
                        // The page as it lives on, once for each height: footer.js came first here, bottom.js the other time.
                        if (kind === 'short' && (held === 'bottom.js') === (height !== 1500)) {
                            const label = `390x${height} short, ${first}`;
                            // A page that grows later (a feed), then shrinks again.
                            await p.evaluate(`document.getElementById('fill').style.height = '${height + 300}px', 0`);
                            await longer(p, `${label}, grown`);
                            await p.evaluate("document.getElementById('fill').style.height = '0px', 0");
                            await short(p, `${label}, shrunk again`);
                            // The bar goes (a panel opens over the page) and comes back.
                            await p.evaluate("document.body.classList.add('ov-panel-open'), 0");
                            await short(p, `${label}, the bar away`, { bar: false });
                            await p.evaluate("document.body.classList.remove('ov-panel-open'), 0");
                            await short(p, `${label}, the bar back`);
                            // The window turns on its side (wider than 760 px: no bar) and back.
                            await p.send('Emulation.setDeviceMetricsOverride', { width: height, height: WIDTH, deviceScaleFactor: 1, mobile: true });
                            const turned = await h.eventually(async () => { const v = await p.evaluate(STATE); assert.equal(v.H, WIDTH); assert.equal(v.bar, false); return v; });
                            // Short or not by its own length: the content, the footer's own 40 px and the footer at this width.
                            if (turned.main + 40 + turned.footH <= WIDTH) await short(p, `${label}, turned`, { bar: false });
                            else await longer(p, `${label}, turned`, { bar: false });
                            await p.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height, deviceScaleFactor: 1, mobile: true });
                            await short(p, `${label}, turned back`);
                        }
                    }
                } finally { await p.close(); await ctx.dispose(); }
            }
            console.log(`ok 390x${height}: short, min-height, no footer, a little longer and longer, both orders, cold and cached; grown, bar away, turned`);
        }
        // A computer's window has no bar: a short page's footer ends at the window's end, by either order.
        for (const held of ['bottom.js', 'footer.js']) {
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width: 1280, height: 900 });
            try {
                await p.send('Network.setCacheDisabled', { cacheDisabled: true });
                await p.goto(`${base}/page?kind=short&held=${held}`, { maxMs: 8000, quietMs: 150, minMs: 100 });
                await short(p, `1280x900 short, ${held === 'bottom.js' ? 'footer.js' : 'bottom.js'} first`, { bar: false });
                loads++;
            } finally { await p.close(); await ctx.dispose(); }
        }
        assert.equal(loads, HEIGHTS.length * 9 * 2 + 2);
    } finally {
        await browser.close();
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    console.log(`short-page-end-chrome: ${loads} loads end where they should: passed`);
})().catch((e) => { console.error(e); process.exit(1); });
