'use strict';
// Plan 83 (dot-backlog: "Feed has a usable and discoverable close/back path from both page and menu, keyboard and
// phone"). menu-feed-close-chrome covers a page button's Feed; this covers the two other ways in, in a real headless
// Chrome at 390 and 1280 px, dark and light:
//   menu:   the bar's menu button, then the Feed tab, by keyboard on a computer (Enter, Tab to Close) and by touch on a
//           phone (the burger, the Feed tab, the orb), and
//   direct: a page address ending #ov-menu=feed, which opens Feed as the page loads.
// Each closes three ways (Close, Escape, the browser's Back), leaves the address and history as they were (no phantom
// entry, Back afterwards still leaves the page) and gives focus back to the bar's menu button.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
const ROOT = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-feed-close-paths-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0);
}

const page = (theme) => {
    const t = BUILTIN_THEMES.find((x) => x.mode === theme);
    const vars = Object.entries(t.variables).map(([name, value]) => name + ':' + value).join(';');
    return '<!doctype html><html lang="en" data-theme="' + t.slug + '" data-theme-mode="' + theme +
        '" data-ov-motion="off" style="color-scheme:' + theme + ';' + vars + '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>' +
        '<body><div id="navbar-mount"></div><main><h1>Live home</h1></main>' +
        '<script src="/navbar.js"></script><script src="/fixture.js"></script></body></html>';
};
const fixture = `
const localFetch = window.fetch.bind(window);
window.fetch = (u,o) => {
    if (new URL(String(u),location.href).origin === location.origin) return localFetch(u,o);
    return Promise.resolve(new Response(JSON.stringify({}),{status:404,headers:{'content-type':'application/json'}}));
};
OpenVibeNavbar.init({service:'live', user:null, links:[{label:'Home',href:'/home'}]});
`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    const theme = u.pathname.split('/').at(-1) === 'light' ? 'light' : 'dark';
    if (u.pathname === '/before' || u.pathname.startsWith('/home/')) {
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(u.pathname === '/before' ? '<!doctype html><meta name="viewport" content="width=device-width"><h1>Previous page</h1>' : page(theme));
    }
    if (u.pathname === '/fixture.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fixture); }
    const file = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.(?:js|woff2)$/.test(file) && fs.existsSync(path.join(ROOT, file))) {
        res.writeHead(200, { 'content-type': file.endsWith('.woff2') ? 'font/woff2' : 'text/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, file)));
    }
    res.writeHead(404); res.end();
});

// The bar's menu button that shows at this width (the burger on a phone, the orb on a computer).
const OPENER = `[...document.querySelectorAll('.openvibe-navbar #openvibe-burger, .openvibe-navbar #openvibe-search-btn')].find((b) => b.getBoundingClientRect().width > 0)`;
const state = `(() => {
  const opener = ${OPENER};
  return {
    open: !!document.querySelector('.ovs.is-open'),
    feed: !!document.querySelector('.ovs.is-open [data-tab="feed"][aria-selected="true"]'),
    openerFocused: !!opener && document.activeElement === opener,
    focus: document.activeElement ? (document.activeElement.id || document.activeElement.className || document.activeElement.tagName) : '',
    expanded: opener ? opener.getAttribute('aria-expanded') : null,
    href: location.pathname + location.search + location.hash,
    menuHistory: !!(history.state && history.state.ovsMenu)
  };
})()`;
// The one named, visible, unobscured Close at this width.
const closeTarget = `(() => [...document.querySelectorAll('.ovs.is-open button[aria-label="Close the menu"]')].flatMap((b) => {
   const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, cs = getComputedStyle(b);
   return !document.querySelector('.ovs.is-entering') && r.width >= 36 && r.height >= 36 && cs.visibility === 'visible' && cs.display !== 'none' &&
     r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && b.contains(document.elementFromPoint(x, y))
     ? [{ x, y, orb: b.classList.contains('ovs-orb') }] : [];
}))()`;
// The centre of an element a finger can hit now (not mid-slide, not under another layer).
const centre = (sel) => `(() => { const e = ${sel}; if (!e) return null; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  return r.width && e.contains(document.elementFromPoint(x, y)) && !document.querySelector('.ovs.is-entering') ? { x, y } : null; })()`;

async function key(p, k) {
    const codes = { Enter: 13, Escape: 27, Tab: 9 };
    const base = { key: k, code: k, windowsVirtualKeyCode: codes[k], nativeVirtualKeyCode: codes[k] };
    await p.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, base, k === 'Enter' ? { text: '\r' } : {}));
    await p.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
}
async function tap(p, pt) {
    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function historyTo(p, index) {
    const hst = await p.send('Page.getNavigationHistory');
    assert.ok(hst.entries[index], 'real browser entry exists');
    await p.send('Page.navigateToHistoryEntry', { entryId: hst.entries[index].id });
}

async function verify(browser, base, width, theme) {
    const ctx = await browser.newContext();
    const phone = width === 390;
    const end = '/home/' + theme + '?keep=1';
    const tag = width + 'px ' + theme;
    try {
        const p = await h.openPage(browser, ctx, { width, height: 844 });
        await p.goto(base + '/before', { minMs: 100, quietMs: 100, maxMs: 4500 });
        await p.goto(base + end, { minMs: 100, quietMs: 100, maxMs: 4500 });
        const idx = (await p.send('Page.getNavigationHistory')).currentIndex;

        const onFeed = async (how) => {
            await h.eventually(async () => {
                const x = await p.evaluate(state);
                assert.deepEqual([x.open, x.feed, x.expanded, x.href, x.menuHistory], [true, true, 'true', end, true], tag + ' ' + how + ': Feed is open');
                assert.equal((await p.send('Page.getNavigationHistory')).currentIndex, idx + 1, tag + ' ' + how + ': one menu entry');
            });
        };
        const closed = async (how) => h.eventually(async () => {
            const x = await p.evaluate(state);
            assert.deepEqual([x.open, x.expanded, x.href, x.menuHistory], [false, 'false', end, false], tag + ' ' + how + ': closed, the address as it was');
            assert.ok(x.openerFocused, tag + ' ' + how + ': focus is back on the bar\'s menu button, not ' + x.focus);
            assert.equal((await p.send('Page.getNavigationHistory')).currentIndex, idx, tag + ' ' + how + ': no phantom history entry');
        });

        // From the menu: the bar's menu button, then the Feed tab.
        const fromMenu = async () => {
            if (phone) {
                let at;
                await h.eventually(async () => { at = await p.evaluate(centre(OPENER)); assert.ok(at, tag + ': the bar shows a menu button'); });
                await tap(p, at);
            } else {
                await p.evaluate(`(${OPENER}).focus(), 1`);
                await key(p, 'Enter');
            }
            await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ovs.is-open [data-tab="feed"]')`), tag + ': the menu shows a Feed tab'));
            if (phone) {
                let at;
                await h.eventually(async () => { at = await p.evaluate(centre(`document.querySelector('.ovs.is-open [data-tab="feed"]')`)); assert.ok(at); });
                await tap(p, at);
            } else {
                await p.evaluate(`document.querySelector('.ovs.is-open [data-tab="feed"]').focus(), 1`);
                await key(p, 'Enter');
            }
            await onFeed('menu, then Feed');
        };
        // Directly: an address ending #ov-menu=feed opens Feed as the page loads, and the hash leaves the address.
        const direct = async () => {
            await p.evaluate(`location.replace(${JSON.stringify(end + '#ov-menu=feed')}), 1`);
            await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ovs.is-open')`)), { timeout: 8000 });
            await onFeed('#ov-menu=feed');
        };
        // Close as a person would at this width: a tap on the orb on a phone; on a computer, Tab from the Feed tab to Close
        // and Enter (it must be reachable by Tab, not only by pointer).
        const pressClose = async (how) => {
            let t;
            await h.eventually(async () => {
                t = await p.evaluate(closeTarget);
                assert.equal(t.length, 1, tag + ' ' + how + ': one visible, named Close');
            });
            assert.equal(t[0].orb, phone, tag + ': the orb on a phone, the bar\'s Close on a computer');
            if (phone) { await tap(p, t[0]); return; }
            let reached = false;
            for (let i = 0; i < 80 && !reached; i++) {
                await key(p, 'Tab');
                reached = await p.evaluate(`document.activeElement && document.activeElement.getAttribute('aria-label') === 'Close the menu'`);
            }
            assert.ok(reached, tag + ' ' + how + ': Tab reaches Close');
            await key(p, 'Enter');
        };

        for (const [name, openIt] of [['menu, then Feed', fromMenu], ['#ov-menu=feed', direct]]) {
            await openIt(); await pressClose(name); await closed(name + ' / Close');
            await openIt(); await key(p, 'Escape'); await closed(name + ' / Escape');
            await openIt(); await historyTo(p, idx); await closed(name + ' / Back');
        }
        await historyTo(p, idx - 1);
        await h.eventually(async () => assert.equal(await p.evaluate('location.pathname'), '/before', tag + ': the next Back still leaves the page'));
        console.log(tag + ': Feed from the menu and from #ov-menu=feed closes by Close, Escape and Back');
    } finally { await browser.send('Target.disposeBrowserContext', { browserContextId: ctx.id }); }
}

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-paths-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
        for (const width of [1280, 390]) for (const theme of ['dark', 'light']) await verify(browser, base, width, theme);
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
