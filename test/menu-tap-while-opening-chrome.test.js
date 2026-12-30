'use strict';
const serveCss = require('./helpers/serve-css');
// A tap while the phone menu is still opening reaches the tab under the finger (plan card 83). The sheet grows as a
// circle from the button that opened it (ovs-reveal, a clip-path); a clip-path also clips where taps land, so for
// those 380 ms a tap on the doors' row outside the circle fell through to the dim background, whose press closes the
// menu: the person tapped Feed and the menu shut; a tab still sliding in missed a tap on its lower edge. Here the
// opening is held still at its first frame (0 ms) and at 200 ms, a tab is tapped where it will be once open, and it must
// be chosen. The first frame, not 10 ms: by 10 ms the circle has already grown to about 140 px, and with the bar's 44 px
// targets (PR #935) the menu button sits 20 px further left, so at 10 ms the circle already covered Feed (131 px away;
// 146 px with the old 34 px button). At 0 ms it is the 28 px circle round the button, wherever the button sits.
// On a computer a click on the dim background beside the panel still closes it. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-tap-while-opening-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Rooms · OpenVibe.Chat</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main><p>Rooms</p></main>
<script>
  window.__realFetch = window.fetch;
  window.fetch = async (u, init) => {
    const url = new URL(String(u), location.href);
    if (url.hostname !== location.hostname) return new Response('{}', { status: 404 });
    return window.__realFetch(u, init);
  };
</script>
<script src="/navbar.js"></script>
<script>
  OpenVibeNavbar.init({ service: 'chat', user: null, countViews: false, notifications: false,
    links: [{ label: 'Rooms', href: '/rooms', icon: 'fa-people-group' }, { label: 'Servers', href: '/servers', icon: 'fa-server' }] });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); res.end();
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
const OPEN = '!!document.querySelector(".ovs.is-open")';
const tabSel = (id) => `document.querySelector('.ovs.is-open .ovs-starttabs .ovs-tab[data-tab="${id}"]')`;
const box = (id) => `(() => { const r = ${tabSel(id)}.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), bottom: Math.round(r.bottom) }; })()`;
const under = (x, y) => `(() => { const e = document.elementFromPoint(${x}, ${y}); return !e ? null : e.classList.contains('ovs') ? 'background' : e.closest('.ovs-tab') ? 'tab' : e.closest('.ovs-panel') ? 'panel' : 'page'; })()`;
const ANIMS = `document.querySelector('.ovs').getAnimations({ subtree: true })`;
// The menu opened and held still t ms into its opening (every animation in it paused there), as a quick finger finds it.
async function openFrozen(p, t) {
    await pressBurger(p);
    assert.ok(await until(p, `!!(${tabSel('feed')}) && document.querySelector('.ovs').classList.contains('is-entering')`), 'the menu is opening');
    await p.evaluate(`${ANIMS}.forEach((a) => { a.pause(); a.currentTime = ${t}; }), 1`);
}
const resume = (p) => p.evaluate(`${ANIMS}.forEach((a) => { if (a.playState === 'paused') a.play(); }), 1`);
const pressBurger = (p) => p.evaluate(`document.getElementById('openvibe-burger').click(), 1`);
async function closeMenu(p) {
    await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1`);
    assert.ok(await until(p, `!${OPEN}`, 4000), 'Escape closed the menu');
    await wait(300);
}
async function tap(p, x, y) {
    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-menu-tap-open-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');

        // Where the tabs sit once the menu is open and still: opened, left to settle, measured, closed.
        await pressBurger(p);
        assert.ok(await until(p, `!!(${tabSel('feed')})`), 'the menu opened with its doors');
        await wait(1200);
        const feed = await p.evaluate(box('feed')), you = await p.evaluate(box('you'));
        assert.ok(feed.x > 0 && feed.x < 200 && feed.y > 0 && you.bottom > you.y, `Feed sits on the left of the doors' row: ${JSON.stringify({ feed, you })}`);
        await closeMenu(p);

        // The opening's first frame: the circle is still around the button on the right; Feed's place is the background.
        await openFrozen(p, 0);
        assert.strictEqual(await p.evaluate(under(feed.x, feed.y)), 'background', 'the circle has not reached Feed yet: a tap there lands on the background');
        await tap(p, feed.x, feed.y);
        await eventually(async () => assert.strictEqual(await p.evaluate(`${tabSel('feed')}.getAttribute('aria-selected')`), 'true', 'the tap chose Feed, the tab under the finger'));
        // The tap's press came before the click that chose Feed, and a close starts on that press (is-closing at once, or
        // is-open gone), so with Feed chosen a close would already show: no sleep needed to see that none began.
        assert.ok(await p.evaluate(`!!document.querySelector('.ovs.is-open:not(.is-closing)')`), 'a tap while the menu opens does not close it');
        await resume(p);
        assert.strictEqual(await until(p, `${under(feed.x, feed.y)} === 'tab' && 'tab'`, 3000), 'tab', 'the opening plays on to the end after the tap');
        await closeMenu(p);

        // 200 ms in: the circle covers the row, but You still slides down into place; its lower edge is the panel's.
        await openFrozen(p, 200);
        const y = you.bottom - 3;
        assert.strictEqual(await p.evaluate(under(you.x, y)), 'panel', 'You has not slid down yet: a tap on its lower edge lands beside it');
        await tap(p, you.x, y);
        await wait(300);
        await eventually(async () => assert.strictEqual(await p.evaluate(`${tabSel('you')}.getAttribute('aria-selected')`), 'true', 'the tap chose You, the tab under the finger'));
        await resume(p);
        await closeMenu(p);

        // Settled, a tap on Feed is an ordinary tap.
        await pressBurger(p);
        assert.ok(await until(p, `!!(${tabSel('feed')})`), 'the menu opened again');
        await wait(1200);
        await tap(p, feed.x, feed.y);
        await eventually(async () => assert.strictEqual(await p.evaluate(`${tabSel('feed')}.getAttribute('aria-selected')`), 'true', 'a settled tap on Feed chooses it'));
        await closeMenu(p);

        // A computer: the panel drops under the bar; a click on the dim background beside it still closes the menu.
        const wide = await h.openPage(browser, context, { width: 1280, height: 900 });
        await wide.goto(`${base}/`, { maxMs: 5000 });
        assert.ok(await until(wide, `!!document.getElementById('openvibe-burger')`), 'the wide navbar is up');
        await pressBurger(wide);
        assert.ok(await until(wide, OPEN), 'the wide menu opened');
        await wait(800);
        const out = await wide.evaluate(`(() => { const r = document.querySelector('.ovs.is-open .ovs-panel').getBoundingClientRect(); const x = r.left > 60 ? Math.round(r.left / 2) : Math.round((r.right + innerWidth) / 2); const y = Math.round(Math.min(innerHeight - 20, r.bottom + 40)); const e = document.elementFromPoint(x, y); return { x, y, bg: !!e && e.classList.contains('ovs') }; })()`);
        assert.ok(out.bg, `a point beside the panel is the background: ${JSON.stringify(out)}`);
        await wide.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: out.x, y: out.y, button: 'left', clickCount: 1 });
        await wide.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: out.x, y: out.y, button: 'left', clickCount: 1 });
        assert.ok(await until(wide, `!${OPEN}`, 4000), 'a click on the background beside the panel closes the menu');

        // A click on a control the pointer is on is that control's, even while it still moves: the Feed door's rows rise
        // 6 px into place (ovs-rise), and a click on one row's lower edge, where the next row will be, opened the next
        // row (a click on Network opened Live). Held still 60 ms into the rise; links are recorded, not followed.
        await wide.evaluate(`(() => { window.__opened = []; document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) { window.__opened.push(a.textContent.trim()); e.preventDefault(); } }); return 1; })()`);
        await pressBurger(wide);
        assert.ok(await until(wide, `!!(${tabSel('feed')})`), 'the wide menu opened with its doors');
        await wait(1200);
        const fd = await wide.evaluate(box('feed'));
        await wide.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fd.x, y: fd.y });
        await wide.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fd.x, y: fd.y, button: 'left', clickCount: 1 });
        await wide.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fd.x, y: fd.y, button: 'left', clickCount: 1 });
        assert.ok(await until(wide, `${ANIMS}.some((a) => a.animationName === 'ovs-rise' && a.playState === 'running') && (${ANIMS}.forEach((a) => { if (a.playState === 'running') { a.pause(); a.currentTime = 60; } }), true)`, 3000), "the Feed door's rows rise in");
        const row = await wide.evaluate(`(() => {
            const PR = 'a[href], button, input, select, textarea, summary, label, [role="tab"], [role="button"], [role="option"], [role="menuitem"]';
            const list = ${ANIMS}, at = list.map((a) => a.currentTime), seen = [];
            for (let y = 100; y < innerHeight; y += 1) for (let x = 20; x < innerWidth; x += 10) { const e = document.elementFromPoint(x, y); const n = e && e.closest && e.closest('.ovs-panel a.ovs-opt'); if (n) seen.push([x, y, n]); }
            list.forEach((a) => { const end = a.effect.getComputedTiming().endTime; if (Number.isFinite(end)) a.currentTime = end; });
            let found = null;
            for (const [x, y, n] of seen) { const e = document.elementFromPoint(x, y); const s = e && e.closest && e.closest(PR); if (s && s !== n && s.matches('a.ovs-opt')) { found = { x, y, now: n.textContent.trim(), later: s.textContent.trim() }; break; } }
            list.forEach((a, i) => { a.currentTime = at[i]; });
            return found;
        })()`);
        assert.ok(row && row.now !== row.later, `a point on a rising row where the next row will be: ${JSON.stringify(row)}`);
        await wide.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: row.x, y: row.y });
        await wide.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: row.x, y: row.y, button: 'left', clickCount: 1 });
        await wide.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: row.x, y: row.y, button: 'left', clickCount: 1 });
        await eventually(async () => assert.deepStrictEqual(await wide.evaluate('window.__opened'), [row.now], `the click opened the row under the pointer, not the one rising into its place: ${JSON.stringify(row)}`));
        console.log('menu-tap-while-opening-chrome: a tap while the phone menu opens chooses the tab under it; a click beside the wide panel still closes it; a click on a rising row opens that row');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
