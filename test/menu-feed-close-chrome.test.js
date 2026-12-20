'use strict';
// Regression: the Live home link opens Feed directly, while Feed's own search stays tucked.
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
    console.log('menu-feed-close-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0);
}

const page = (theme) => {
    const t = BUILTIN_THEMES.find((x) => x.mode === theme);
    const vars = Object.entries(t.variables).map(([name, value]) => name + ':' + value).join(';');
    return '<!doctype html><html lang="en" data-theme="' + t.slug + '" data-theme-mode="' + theme +
        '" data-ov-motion="off" style="color-scheme:' + theme + ';' + vars + '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>' +
        '<body><div id="navbar-mount"></div><main><h1>Live home</h1><button type="button" id="open-feed" ' +
        'data-ov-menu="feed" aria-haspopup="dialog" aria-expanded="false">Open the feed</button></main>' +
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

const state = `(() => ({
  open: !!document.querySelector('.ovs.is-open'),
  feed: !!document.querySelector('.ovs.is-open [data-tab="feed"][aria-selected="true"]'),
  tucked: !!document.querySelector('.ovs.is-open.ovs-bar-tucked'),
  focused: document.activeElement && document.activeElement.id,
  opener: document.getElementById('open-feed')?.getAttribute('aria-expanded'),
  theme: document.documentElement.dataset.themeMode,
  href: location.pathname + location.search + location.hash,
  menuHistory: !!(history.state && history.state.ovsMenu)
}))()`;
const targets = `(() => [...document.querySelectorAll('.ovs.is-open button[aria-label="Close the menu"]')].flatMap(b => {
   const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
   const cs = getComputedStyle(b);
   return r.width >= 36 && r.height >= 36 && cs.visibility === 'visible' && cs.display !== 'none' &&
     r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && b.contains(document.elementFromPoint(x,y))
     ? [{ x, y, id: b.classList.contains('ovs-orb') ? 'orb' : 'close', contrast: cs.color }] : [];
}))()`;
async function press(p, x, y, mobile) {
    if (mobile) {
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
        for (const type of ['mousePressed', 'mouseReleased']) {
            await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        }
    }
}
async function tabTo(p, index) {
    // Chromium traverses its real history, including genuine same-document menu entries.
    const hst = await p.send('Page.getNavigationHistory');
    assert.ok(hst.entries[index], 'real browser entry exists');
    await p.send('Page.navigateToHistoryEntry', { entryId: hst.entries[index].id });
}
async function verify(browser, base, width, theme) {
    const ctx = await browser.newContext();
    const mobile = width === 390;
    const end = '/home/' + theme + '?keep=1#activity';
    try {
        const p = await h.openPage(browser, ctx, { width, height: 844 });
        await p.goto(base + '/before', { minMs: 100, quietMs: 100, maxMs: 4500 });
        await p.goto(base + end, { minMs: 100, quietMs: 100, maxMs: 4500 });
        const initial = await p.send('Page.getNavigationHistory');
        assert.ok(initial.currentIndex > 0 && initial.entries[initial.currentIndex - 1].url.endsWith('/before'));
        const idx = initial.currentIndex;
        const finish = async (kind) => h.eventually(async () => {
            const x = await p.evaluate(state);
            assert.deepEqual([x.open, x.focused, x.opener, x.href, x.menuHistory],
                [false, 'open-feed', 'false', end, false], width + ' ' + theme + ' ' + kind + ': closed, restored focus and original history');
            assert.equal((await p.send('Page.getNavigationHistory')).currentIndex, idx, 'no phantom history entry');
        });
        async function open() {
            const pt = await p.evaluate(`(() => { const r = document.getElementById('open-feed').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
            await press(p, pt.x, pt.y, mobile);
            await h.eventually(async () => {
                const x = await p.evaluate(state);
                assert.deepEqual([x.open, x.feed, x.tucked, x.opener, x.theme, x.href, x.menuHistory],
                    [true, true, true, 'true', theme, end, true], 'the page button opened Feed without revealing global search');
                assert.equal((await p.send('Page.getNavigationHistory')).currentIndex, idx + 1, 'one menu entry');
            });
            let buttons;
            await h.eventually(async () => {
                buttons = await p.evaluate(targets);
                assert.equal(buttons.length, 1, width + ' ' + theme + ' Feed must have one visible reachable, named Close control');
            });
            assert.equal(buttons[0].id, mobile ? 'orb' : 'close', 'same Close as the ordinary menu, not an extra control');
            assert.ok(buttons[0].contrast, 'the control paints with the selected theme');
            return buttons[0];
        }
        // Native Back on the cold, first open goes to the underlying page entry, not the page before it.
        await open();
        await tabTo(p, idx);
        await finish('browser Back');
        const b = await open();
        await press(p, b.x, b.y, mobile);
        await finish('Close button');
        await open();
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await finish('Escape');
        await tabTo(p, idx - 1);
        await h.eventually(async () => assert.equal(await p.evaluate('location.pathname'), '/before', 'next Back still navigates normally'));
        await tabTo(p, idx);
        await h.eventually(async () => {
            const x = await p.evaluate(state);
            assert.equal(x.href, end);
            assert.equal(x.open, false, 'Forward does not reopen a dismissed menu');
        });
        console.log(width + 'px ' + theme + ': Feed click, Back, Close, Escape, focus and history passed');
    } finally { await browser.send('Target.disposeBrowserContext', { browserContextId: ctx.id }); }
}

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-close-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir, args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] });
        for (const width of [1280, 390]) for (const theme of ['dark','light']) await verify(browser, base, width, theme);
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
