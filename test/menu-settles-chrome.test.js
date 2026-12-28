'use strict';
const serveCss = require('./helpers/serve-css');
// The menu is drawn once and then only changed (12-27, the owner: "less flashing/loading of shit multiple times and
// blinking stuff, update stuff in better ways"): its Apps, tools and live numbers arrive one after another, and each
// used to empty the list and the five places and build them again. Here every row and place is marked as the menu opens;
// after everything has arrived, and after a redraw with nothing new, the same nodes stand there. The menu is also a size
// the person chooses on a computer (the corner dragged with a real mouse, kept, a double press gives the first size
// back), and it never opens with the cursor in the search box unless a shortcut asked for the box. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-settles-chrome: skipped (no Chrome)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const SITES = Array.from({ length: 16 }, (_, i) => ({ id: `s${i}`, name: `Site ${i}`, url: `https://openvibe.s${i}.example/`, icon: 'live', group: i < 8 ? 'play' : 'more' }));
const FRAME = { nav: SITES, groups: [{ id: 'play', name: 'Play' }, { id: 'more', name: 'More' }], soon: [], footer: {} };
const CATALOG = { tools: [{ name: 'Resize a picture', url: 'https://openvibe.tools/resize', icon: 'tools' }] };
const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Here</title><link rel="icon" href="data:,">
<script>
  const J = (b, ms = 0) => new Promise((ok) => setTimeout(() => ok({ ok: true, status: 200, json: async () => b }), ms));
  const realFetch = window.fetch;
  window.fetch = (u, o) => { const s = String(u);
    if (s.startsWith('https://openvibe.network/api/frame?')) return J(${JSON.stringify(FRAME)});
    if (s.includes('/api/catalog.json')) return J(${JSON.stringify(CATALOG)}, 500);
    if (s.includes('/api/frame/pulse')) return J({ live: [], updated: 1 }, 700);
    if (s.includes('/changelog')) return J({ entries: [] }, 850);
    if (s.startsWith('https://')) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    return realFetch(u, o); };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, mount: '#navbar-mount', links: [{ label: 'Home', href: '/' }, { label: 'News', href: '/news' }] }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(new URL(req.url, 'http://x').pathname);
    if (m) { if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page());
});
const BURGER = `(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn'))`;
const BOX = `(() => { const r = document.querySelector('.ovs-panel').getBoundingClientRect(), g = document.querySelector('.ovs-size--xy').getBoundingClientRect();
    return JSON.stringify({ w: Math.round(r.width), h: Math.round(r.height), left: r.left, right: r.right, gx: g.left + g.width / 2, gy: g.top + g.height / 2, right_side: document.querySelector('.ovs').classList.contains('is-right'), saved: localStorage.getItem('ov-menu-size') }); })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-settles-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 1280, height: 900 });
        await p.goto(`${base}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate(`!!${BURGER}`)));
        await p.evaluate(`${BURGER}.click(), true`);
        await h.eventually(async () => assert.ok(await p.evaluate(`document.querySelectorAll('.ovs.is-open .ovs-appshome .ovh-grid > *').length >= 6`), 'the apps are drawn'), { timeout: 8000 });

        // Every row and place marked; the tools, the numbers and the news still arrive after this.
        await p.evaluate(`document.querySelectorAll('.ovs-list > li, .ovs-starttabs > .ovs-tab').forEach((n, i) => { n.__mark = i + 1; }); window.__was = document.querySelectorAll('.ovs-list > li').length; true`);
        await wait(1500);
        await p.evaluate(`document.dispatchEvent(new CustomEvent('ov:boost:load')); true`);   // a redraw with nothing new
        await wait(120);
        const kept = JSON.parse(await p.evaluate(`(() => { const l = [...document.querySelectorAll('.ovs-list > li')], t = [...document.querySelectorAll('.ovs-starttabs > .ovs-tab')];
            return JSON.stringify({ was: window.__was, rows: l.length, kept: l.filter((n) => n.__mark).length, order: l.filter((n) => n.__mark).every((n, i, a) => !i || a[i - 1].__mark < n.__mark), tabs: t.length, tabsKept: t.filter((n) => n.__mark).length,
                numbers: [...document.querySelectorAll('.ovs-list .ovs-opt')].every((o, i) => o.getAttribute('data-i') === String(i) && o.id === 'ovs-o' + i) }); })()`));
        assert.strictEqual(kept.kept, kept.was, `every row that said the same is the same row: ${JSON.stringify(kept)}`);
        assert.ok(kept.order && kept.tabs > 0 && kept.tabsKept === kept.tabs, `in their places, the places at the top too: ${JSON.stringify(kept)}`);
        assert.ok(kept.numbers, 'each row carries its own number, for the arrow keys');

        // Opened with a press: nothing has the cursor in the search box, and no list of old searches is over the menu.
        assert.deepStrictEqual(JSON.parse(await p.evaluate(`JSON.stringify([document.activeElement.classList.contains('ovs-input'), document.querySelector('.ovs-recent').hidden])`)), [false, true]);

        // Its size, by its corner on the side away from the button.
        const box = async () => JSON.parse(await p.evaluate(BOX));
        const a = await box();
        const out = a.right_side ? -1 : 1;
        const mouse = (type, x, y, more = {}) => p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...more });
        const drag = async (dx, dy) => { const g = await box(); await mouse('mousePressed', g.gx, g.gy); for (let k = 1; k <= 6; k++) await mouse('mouseMoved', g.gx + dx * k / 6, g.gy + dy * k / 6); await mouse('mouseReleased', g.gx + dx, g.gy + dy); await wait(80); };
        await drag(out * 180, 60);
        const big = await box();
        assert.ok(Math.abs(big.w - a.w - 180) <= 2 && Math.abs(big.h - a.h - 60) <= 2, `the corner follows the mouse: ${JSON.stringify([a, big])}`);
        assert.ok(Math.abs((a.right_side ? big.right - a.right : big.left - a.left)) <= 1, 'the side at the button stays');
        assert.deepStrictEqual(JSON.parse(big.saved), { w: big.w, h: big.h });
        // As wide as the window, the grip still pulls the edge it sits on; the arrow keys move that edge too.
        await drag(out * 3000, 0);
        const full = await box();
        await drag(out * -100, 0);
        const back = await box();
        assert.ok(Math.abs(full.w - back.w - 100) <= 2, `from full width the corner follows the mouse back: ${JSON.stringify([full, back])}`);
        await p.evaluate(`document.querySelector('.ovs-size--xy').dispatchEvent(new KeyboardEvent('keydown', { key: '${out < 0 ? 'ArrowRight' : 'ArrowLeft'}', bubbles: true, cancelable: true })), true`);
        assert.ok(Math.abs(back.w - (await box()).w - 24) <= 2, 'an arrow moves the free edge its way');
        // Opened again as wide as the window, the grip is on the free side still.
        await drag(out * 3000, 0);
        await p.evaluate('OpenVibeSearch.close(), true');
        await wait(500);
        await p.evaluate(`${BURGER}.click(), true`);
        await h.eventually(async () => assert.strictEqual((await box()).right_side, a.right_side, 'the same free side at full width'), { timeout: 4000 });
        await wait(400);
        // The edge at the button never moves, whichever way and however far the other one goes; the grip keeps its side.
        for (const step of [-500, 200, -90, 340]) {
            await drag(out * step, 0);
            const x = await box();
            assert.ok(x.right_side === a.right_side && Math.abs(a.right_side ? x.right - a.right : x.left - a.left) <= 1, `the fixed edge: ${JSON.stringify([a, x])}`);
        }
        await drag(out * -2000, -2000);
        const small = await box();
        assert.ok(small.w >= 380 && small.h >= 340, `never too small to use: ${JSON.stringify(small)}`);
        await p.evaluate('OpenVibeSearch.close(), true');
        await wait(500);
        await p.evaluate(`${BURGER}.click(), true`);
        await h.eventually(async () => { const again = await box(); assert.deepStrictEqual([again.w, again.h], [small.w, small.h], 'the size is kept for the next opening'); }, { timeout: 4000 });
        await p.evaluate(`document.querySelector('.ovs-size--xy').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), true`);
        await h.eventually(async () => { const first = await box(); assert.deepStrictEqual([first.w, first.saved], [a.w, null], 'a double press gives the first size back'); });
        // Its height alone, after that and in a window made narrower: the width stays what it is.
        const down = async () => { const from = await box(); await p.evaluate(`document.querySelector('.ovs-size--xy').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })), true`); const to = await box(); assert.strictEqual(to.w, from.w, `only the height: ${JSON.stringify([from, to])}`); };
        await down();
        // Made narrow and the window only lower: it stays where it is, its grip too.
        await drag(out * -200, 0);
        const slim = await box(), size = JSON.parse(await p.evaluate('JSON.stringify([innerWidth, innerHeight])'));
        await p.send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1] - 1, deviceScaleFactor: 1, mobile: false });
        await wait(300);
        const lower = await box();
        assert.deepStrictEqual([lower.left, lower.w, lower.right_side], [slim.left, slim.w, slim.right_side], 'a lower window moves no side');
        await p.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 800, deviceScaleFactor: 1, mobile: false });
        await wait(300);
        await down();
        const narrow = await box();
        assert.ok(narrow.left >= 0 && narrow.right <= 800, `inside the narrower window: ${JSON.stringify(narrow)}`);
        await p.evaluate('OpenVibeSearch.close(), true');
        await wait(500);

        // A shortcut that asks for the search has the cursor in it.
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '/', code: 'Slash', text: '/', windowsVirtualKeyCode: 191 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '/', code: 'Slash', windowsVirtualKeyCode: 191 });
        await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.ovs.is-open') && document.activeElement.classList.contains('ovs-input')`), 'the shortcut asks for the box'), { timeout: 4000 });

        // A phone has no corner to drag.
        const s = await h.openPage(browser, context, { width: 390, height: 844 });
        await s.goto(`${base}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await s.evaluate(`!!${BURGER}`)));
        await s.evaluate(`${BURGER}.click(), true`);
        await h.eventually(async () => assert.ok(await s.evaluate(`!!document.querySelector('.ovs.is-open .ovs-size')`)), { timeout: 6000 });
        assert.strictEqual(await s.evaluate(`[...document.querySelectorAll('.ovs-size')].filter((n) => n.getClientRects().length).length`), 0);
        console.log('menu settles: drawn once and then only changed, any size on a computer, the search box only when asked: passed');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
