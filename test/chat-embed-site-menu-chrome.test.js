'use strict';
const serveCss = require('./helpers/serve-css');
// The button beside Global Chat opens the site's own menu (ask 34, 12-20, the owner: "the SAME shared site menu as the
// navbar's, not a second one of its own"). In real Chrome, the real navbar and ov-chat-embed.js on a host page, and a
// stand-in Chat on another origin whose header button posts { type: 'ov-chat-menu' } once the host has said it has a menu:
//   - the host says so ({ type: 'ov-chat-menu-host', menu: true }) even when its navbar draws after Chat's hello;
//   - a real click on the button in the frame opens the menu the burger opens: the same rows in the same order, the same
//     class and the same box (a sheet at 390 px, a panel from the menu button at 1280 px);
//   - Escape closes it, and so does a tap outside on a computer; asked twice, it opens then closes, like the burger;
//   - a frame the page has hidden opens nothing; a site with no shared menu (search: false) answers menu: false;
//   - the first press on the page is the button beside Global chat, before the menu's script is here: it opens the menu
//     once that loads, and when that load fails Chat hears menu: false once (a second press during the load is the same
//     press), the bar's button stops waving, and the next press loads it again.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('chat-embed-site-menu-chrome: skipped (no Chrome)'); process.exit(0); }

let hostPort = 0, chatPort = 0;
// The stand-in Chat: /embed/app says hello first (Chat's sign-in step, as the real one does), then opens the room once
// it has the token; the room is a header with the button beside "Global chat", and it tells the host what it hears.
const chat = http.createServer((req, res) => {
    const host = `http://127.0.0.1:${hostPort}`;
    res.writeHead(200, { 'content-type': 'text/html' });
    if (new URL(req.url, 'http://x').pathname === '/embed/app') {
        return res.end(`<!doctype html><script>
window.addEventListener('message', (e) => { if (e.origin === '${host}' && e.data && e.data.type === 'ov-chat-token') location.replace('/'); });
parent.postMessage({ type: 'ov-chat-hello', path: '/embed/app' }, '${host}');
</script>`);
    }
    res.end(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:transparent;font:16px sans-serif">
<header style="display:flex;align-items:center;gap:8px;height:56px"><button id="menu" aria-label="Menu" style="width:44px;height:44px;margin-left:8px">=</button><h1 style="font-size:16px">Global chat</h1></header>
<script>
window.addEventListener('message', (e) => { if (e.origin !== '${host}' || !e.data || e.data.type !== 'ov-chat-menu-host') return; parent.postMessage({ type: 'echo', got: e.data }, '${host}'); });
document.getElementById('menu').addEventListener('click', () => parent.postMessage({ type: 'ov-chat-menu' }, '${host}'));
parent.postMessage({ type: 'ov-chat-hello', path: '/' }, '${host}');
</script>`);
});
const FRAME = { nav: [{ id: 'chat', name: 'Chat', url: 'https://openvibe.chat/', icon: 'chat', group: 'talk' }], groups: [{ id: 'talk', name: 'Talk' }], soon: [], footer: {} };
const LINKS = [{ label: 'Home', href: '/' }, { label: 'Content', href: '/content' }, { label: 'Chat', href: '/chat' }, { label: 'Rundown', href: '/rundown' }];
// The navbar draws 700 ms after the frame is mounted: Chat's hello comes first, as on Live where the bar loads deferred.
const page = (search) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chat</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#0b1220}#box{height:420px}</style>
<script>
  const realFetch = window.fetch;
  window.fetch = (u, o) => (String(u).startsWith('https://openvibe.network/api/frame?') ? Promise.resolve({ ok: true, json: async () => (${JSON.stringify(FRAME)}) }) : String(u).startsWith('https://') ? Promise.resolve({ ok: false, status: 404, json: async () => ({}) }) : realFetch(u, o));
  window.__echo = []; window.addEventListener('message', (e) => { if (e.data && e.data.type === 'echo') window.__echo.push(e.data.got); });
</script>
<script src="/shared/navbar.js"></script><script src="/shared/ov-chat-embed.js"></script></head><body><div id="navbar-mount"></div><main><div id="box"></div></main>
<script>window.__h = OpenVibeChatEmbed.mount(document.getElementById('box'), { base: 'http://127.0.0.1:${chatPort}', path: '/' });
setTimeout(() => OpenVibeNavbar.init({ service: 'site', user: null, links: ${JSON.stringify(LINKS)}, countViews: false, notifications: false${search ? '' : ', search: false'} }), 700);</script>
</body></html>`;
// On a page opened with ?held=1 the menu's script (search.js, loaded by the first press) waits here until the test answers
// it: fail() or serve(). Its idle prefetch gets a 404, so the press itself has to load it.
const held = [];
let onHeld = null;
const nextHeld = () => new Promise((ok) => { if (held.length) ok(held.shift()); else onHeld = ok; });
const host = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m && m[1] === 'search.js' && /[?&]held=1/.test(String(req.headers.referer || ''))) {
        if (req.headers['sec-fetch-dest'] !== 'script') { res.writeHead(404); return res.end(); }
        const one = { fail: () => { res.writeHead(503); res.end(); }, serve: () => { res.writeHead(200, { 'content-type': 'application/javascript' }); res.end(fs.readFileSync(path.join(ROOT, 'search.js'))); } };
        if (onHeld) { const f = onHeld; onHeld = null; f(one); } else held.push(one);
        return;
    }
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(!u.searchParams.has('nomenu')));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (p, expr, ms = 30000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
// The menu's opening or closing has run its course: nothing of the menu, its button or the bar is still moving (its glide,
// fade and orb, each under a second; the sign-in icon's slow turn and a word's shine are not the menu), then a frame is
// drawn. A check of where it is, or a press on what it covered, comes after that, however slow the machine.
const STILL = `(async () => { const end = performance.now() + 20000;
    const menu = (a) => { const t = a.effect && a.effect.target; return !!t && (t.matches('.openvibe-navbar') || !!t.closest('.ovs, #openvibe-burger')); };
    for (;;) {
        const moving = document.getAnimations().filter((a) => a.playState === 'running' && menu(a) && a.effect.getComputedTiming().endTime <= 1000);
        if (!moving.length || performance.now() > end) break;
        await Promise.race([Promise.all(moving.map((a) => a.finished.catch(() => {}))), new Promise((ok) => setTimeout(ok, 1000))]);
    }
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    return true; })()`;
const still = (p) => p.evaluate(STILL, 30000);
const OPEN = `!!document.querySelector('.ovs.is-open .ovs-links')`;
const CLOSED = `!document.querySelector('.ovs.is-open')`;
// What the person sees: the rows in order, the menu's class and the box of its panel.
const SEEN = `(() => { const el = document.querySelector('.ovs.is-open'); const panel = el && el.querySelector('.ovs-panel, .ovs-box, [role="dialog"]') || el;
    const r = panel.getBoundingClientRect();
    return { rows: [...el.querySelectorAll('.ovs-links .ovs-link')].map((a) => a.textContent.trim()), cls: [...el.classList].filter((c) => !/^is-(closing|from|gone|entering)$|^ovs-fresh$/.test(c)).sort().join(' '),
        box: [r.left, r.top, r.width, r.height].map(Math.round), wide: document.documentElement.scrollWidth > innerWidth }; })()`;

async function click(p, x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
async function key(p, k) {
    for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: k === 'Escape' ? 27 : 0 });
}

/** Chat's page asks for the menu itself (what its button does), whatever covers the frame. With `mark`, the frame then
 *  posts an echo the host page keeps: messages from one window arrive in order, so once the mark is there the host has
 *  handled the ask (a check that nothing happened waits for that, not for a guessed time). */
async function askFromFrame(p, base, mark) {
    const frames = await p.send('Page.getFrameTree');
    const child = frames.frameTree.childFrames && frames.frameTree.childFrames[0];
    assert.ok(child, 'the chat frame is there');
    const world = await p.send('Page.createIsolatedWorld', { frameId: child.frame.id });
    const then = mark ? `; parent.postMessage({ type: 'echo', got: { mark: ${JSON.stringify(mark)} } }, '${base}')` : '';
    await p.send('Runtime.evaluate', { expression: `parent.postMessage({ type: 'ov-chat-menu' }, '${base}')${then}`, contextId: world.executionContextId });
}

/** The frame posts a mark the host keeps, asking nothing: once it is there, every answer the host sent before it is too. */
async function markFromFrame(p, base, mark) {
    const frames = await p.send('Page.getFrameTree');
    const child = frames.frameTree.childFrames[0];
    const world = await p.send('Page.createIsolatedWorld', { frameId: child.frame.id });
    await p.send('Runtime.evaluate', { expression: `parent.postMessage({ type: 'echo', got: { mark: ${JSON.stringify(mark)} } }, '${base}')`, contextId: world.executionContextId });
    assert.ok(await until(p, `window.__echo.some((m) => m.mark === ${JSON.stringify(mark)})`), `the frame's mark ${mark} is back`);
}
const FALSES = `window.__echo.filter((m) => m.menu === false).length`;
const AT = `(() => { const r = document.querySelector('#box iframe').getBoundingClientRect(); return [r.left + 8 + 22, r.top + 6 + 22]; })()`;

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port;
    const base = `http://127.0.0.1:${hostPort}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-menu-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        for (const [w, hgt] of [[390, 844], [1280, 900]]) {
            const p = await h.openPage(browser, context, { width: w, height: hgt, block: ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'] });
            await p.goto(`${base}/chat`, { maxMs: 6000 });
            assert.ok(await until(p, `window.__echo.some((m) => m.menu === true)`), `${w}: the host tells Chat it has the site menu once its navbar is drawn`);
            // The button in the frame, where it is on screen.
            const at = await p.evaluate(AT);

            // The first press on the page is the button beside Global chat: the menu's script is not here yet, and it
            // opens once that press has loaded it.
            assert.strictEqual(await p.evaluate(`typeof OpenVibeSearch`), 'undefined', `${w}: the menu's script loads on the first press`);
            await click(p, at[0], at[1]);
            assert.ok(await until(p, OPEN), `${w}: the first press, beside Global chat, opens the site menu`);
            assert.strictEqual(await p.evaluate(`document.getElementById('openvibe-burger').getAttribute('aria-expanded')`), 'true', `${w}: the bar's button says it is open`);
            await key(p, 'Escape');
            assert.ok(await until(p, CLOSED), `${w}: Escape closes the first one`);
            await markFromFrame(p, base, `first-${w}`);
            assert.strictEqual(await p.evaluate(FALSES), 0, `${w}: a menu that opened never tells Chat menu: false`);

            // The menu the burger opens, as the reference: its second opening (the first fetches what it shows below the
            // rows, so it grows once, whoever opened it).
            for (let i = 0; i < 2; i++) {
                await p.evaluate(`document.getElementById('openvibe-burger').click(), true`);
                assert.ok(await until(p, OPEN), `${w}: the burger opens the menu`);
                if (i === 0) await p.settle({ minMs: 0, quietMs: 300, maxMs: 30000 });   // what it shows below the rows is here
                await still(p);
                if (i === 0) { await key(p, 'Escape'); assert.ok(await until(p, CLOSED), `${w}: closed`); await still(p); }
            }
            const ref = await p.evaluate(SEEN);
            await key(p, 'Escape');
            assert.ok(await until(p, CLOSED), `${w}: Escape closes the burger's menu`);
            await still(p);

            // The button beside Global chat: the same menu.
            await click(p, at[0], at[1]);
            assert.ok(await until(p, OPEN), `${w}: the button beside Global chat opens the site menu`);
            await still(p);
            const got = await p.evaluate(SEEN);
            assert.deepStrictEqual(got.rows, ref.rows, `${w}: the same rows in the same order`);
            assert.ok(got.rows.length >= LINKS.length, `${w}: this site's pages are in it (${JSON.stringify(got.rows)})`);
            assert.strictEqual(got.cls, ref.cls, `${w}: the same menu (sheet or panel)`);
            assert.deepStrictEqual(got.box, ref.box, `${w}: in the same place, the same size`);
            assert.strictEqual(got.wide, false, `${w}: no sideways scroll`);
            assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovs').length`), 1, `${w}: one menu, never a second`);
            assert.strictEqual(await p.evaluate(`document.getElementById('openvibe-burger').getAttribute('aria-expanded')`), 'true', `${w}: the bar's menu button says it is open`);

            // Escape closes it (focus may have been in the frame when it opened).
            await key(p, 'Escape');
            assert.ok(await until(p, CLOSED), `${w}: Escape closes it`);
            await still(p);

            // A tap outside closes it: on a computer, open again and press the page beside the panel. (A phone's sheet
            // grows to the whole screen as its parts arrive, from the burger too: there Escape and its own close are the way.)
            if (w >= 1000) {
                await click(p, at[0], at[1]);
                assert.ok(await until(p, OPEN), `${w}: opens again`);
                assert.strictEqual(await until(p, `document.elementFromPoint(40, innerHeight - 40) === document.querySelector('.ovs.is-open')`), true, `${w}: the page beside the panel is outside it`);
                await click(p, 40, hgt - 40);
                assert.ok(await until(p, CLOSED), `${w}: a tap outside closes it`);
                await still(p);
            }

            // Asked twice, it opens then closes, as the burger pressed twice (the frame's script, under the menu's backdrop).
            await askFromFrame(p, base);
            assert.ok(await until(p, OPEN), `${w}: asked once, open`);
            await still(p);
            await askFromFrame(p, base);
            assert.ok(await until(p, CLOSED), `${w}: asked again, closed`);
            await still(p);

            // A frame the page has hidden (another route of a one-page site) opens nothing.
            await p.evaluate(`document.getElementById('box').style.display = 'none', true`);
            await askFromFrame(p, base, 'hidden');
            assert.ok(await until(p, `window.__echo.some((m) => m.mark === 'hidden')`), `${w}: the hidden chat's ask has been handled`);
            assert.ok(await p.evaluate(`${CLOSED} && document.getElementById('openvibe-burger').getAttribute('aria-expanded') !== 'true'`), `${w}: a hidden chat opens no menu`);
            await p.close();
        }

        // The menu's script fails to load on the first press: Chat hears menu: false, once, and opens its own.
        for (const [w, hgt] of [[390, 844], [1280, 900]]) {
            const r = await h.openPage(browser, context, { width: w, height: hgt, block: ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'] });
            await r.goto(`${base}/chat?held=1`, { maxMs: 6000 });
            assert.ok(await until(r, `window.__echo.some((m) => m.menu === true)`), `${w} held: the host offers the menu`);
            assert.strictEqual(await r.evaluate(`typeof OpenVibeSearch`), 'undefined', `${w} held: the menu's script is not here before the press`);
            const at = await r.evaluate(AT);
            await click(r, at[0], at[1]);
            const first = await nextHeld();
            // Pressed again while it loads: the same press (the bar's own button does the same), one answer.
            await askFromFrame(r, base, `again-${w}`);
            assert.ok(await until(r, `window.__echo.some((m) => m.mark === 'again-${w}')`), `${w} held: the second press has been handled`);
            assert.strictEqual(await r.evaluate(FALSES), 0, `${w} held: nothing is answered while the script loads`);
            assert.ok(await r.evaluate(`!!document.querySelector('.openvibe-navbar .is-busy')`), `${w} held: the bar's menu button waves while it loads`);
            first.fail();
            assert.ok(await until(r, `${FALSES} > 0`), `${w} held: a failed load tells Chat menu: false`);
            await markFromFrame(r, base, `failed-${w}`);
            assert.strictEqual(await r.evaluate(FALSES), 1, `${w} held: once, for the two presses`);
            assert.ok(await r.evaluate(`${CLOSED} && !document.querySelector('.openvibe-navbar .is-busy') && document.getElementById('openvibe-burger').getAttribute('aria-expanded') !== 'true'`), `${w} held: no menu, the button stopped waving`);
            // The next press loads it again; this time it comes, and the menu opens with no menu: false.
            await click(r, at[0], at[1]);
            (await nextHeld()).serve();
            assert.ok(await until(r, OPEN), `${w} held: the next press opens the site menu`);
            await markFromFrame(r, base, `served-${w}`);
            assert.strictEqual(await r.evaluate(FALSES), 1, `${w} held: an opened menu adds no menu: false`);
            await r.close();
        }

        // A site with no shared menu: the frame hears menu: false only when it asks, and keeps its own.
        const q = await h.openPage(browser, context, { width: 390, height: 844 });
        await q.goto(`${base}/chat?nomenu=1`, { maxMs: 6000 });
        // The bar is drawn (it is what would tell Chat) and Chat's page is up, its button under the pointer.
        assert.ok(await until(q, `!!document.getElementById('openvibe-burger') && OpenVibeNavbar.hasMenu() === false && !!document.querySelector('#box .is-ready')`), 'no menu: the bar is drawn, without the shared menu');
        const at = await q.evaluate(`(() => { const r = document.querySelector('#box iframe').getBoundingClientRect(); return [r.left + 30, r.top + 28]; })()`);
        await click(q, at[0], at[1]);
        assert.ok(await until(q, `window.__echo.some((m) => m.menu === false)`), 'no menu: asked, it answers menu: false');
        assert.ok(!(await q.evaluate(`window.__echo.some((m) => m.menu === true)`)), 'no menu: Chat is never told there is one');
        assert.ok(await q.evaluate(CLOSED), 'and opens nothing');
        await q.close();
        console.log('chat-embed-site-menu-chrome: the button beside Global chat opens the bar\'s own menu at 390 and 1280; Escape and a tap outside close it');
    } finally { await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
