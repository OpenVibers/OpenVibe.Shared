'use strict';
// ov-termcard.js (plan-link-graph-1218 piece 1) in real Chrome with the shared navbar: a term link loads the card
// lazily, the mouse's rest and the keyboard's focus show it (name, one line, the site chip, Read more and Ask Vibe
// about this), leaving/Escape hide it, Tab moves into its actions, a normal touch tap follows the link and a long
// press opens the card instead.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('termcard-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Term card</title><link rel="icon" href="data:,">
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });</script>
<script src="/shared/navbar.js" defer></script></head><body>
<main id="main" style="padding:140px 30px;font:20px/1.6 system-ui">
  <p><a id="t1" class="ov-term" href="https://openvibe.live/docs/whip" data-ov-term="whip" data-ov-tip="WHIP ingest" data-ov-tip-sub="Publish a stream to OpenVibe.Live with WHIP">WHIP</a></p>
  <p><a id="t2" class="ov-term" href="#landed" data-ov-term="link-app" data-ov-tip="OpenVibe Link">the Link app</a></p>
  <p><a id="plain" href="/plain">Plain link</a></p>
</main>
<script>document.addEventListener('DOMContentLoaded', function () {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });
});</script></body></html>`;

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (u.pathname === '/shared/ov-home.js' || u.pathname === '/shared/ov-related.js') { res.writeHead(404); return res.end(); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') });
        return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-termcard-'));
    const browser = await h.launch({ tmpDir: tmp });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(40); } };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`${base}/`, { maxMs: 15000 });
        assert.ok(await until(p, `!!window.OVTermcard && document.getElementById('t1').getAttribute('data-ov-tip') === null`), 'the navbar loaded the term card and took over the term link');
        const ready = await p.evaluate(`({
            name: document.getElementById('t1').getAttribute('data-ov-term-name'),
            hasPopup: document.getElementById('t1').getAttribute('aria-haspopup'),
            expanded: document.getElementById('t1').getAttribute('aria-expanded'),
            plain: document.getElementById('plain').getAttribute('aria-haspopup'),
            cards: document.querySelectorAll('.ovtc').length
        })`);
        assert.deepStrictEqual([ready.name, ready.hasPopup, ready.expanded], ['WHIP ingest', 'dialog', 'false']);
        assert.strictEqual(ready.plain, null, 'a plain link is untouched');
        assert.strictEqual(ready.cards, 0, 'no card element is built until needed');

        const boxOf = async (id) => { const b = await p.evaluate(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`); return b; };
        const move = (x, y) => p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, pointerType: 'mouse' });
        const t1 = await boxOf('t1');
        await move(t1.x, t1.y);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on')`), 'a mouse rest shows the card');
        assert.ok(await until(p, `!!document.getElementById('ov-termcard-css') && document.getElementById('ov-termcard-css').sheet !== null`), 'its stylesheet loads from beside itself');
        const shown = JSON.parse(await p.evaluate(`JSON.stringify((() => {
            const box = document.querySelector('.ovtc');
            const r = box.getBoundingClientRect();
            return {
                hidden: box.hidden, role: box.getAttribute('role'), label: box.getAttribute('aria-label'),
                css: document.getElementById('ov-termcard-css').getAttribute('href'),
                name: box.querySelector('.ovtc-name').textContent, site: box.querySelector('.ovtc-site').textContent,
                line: box.querySelector('.ovtc-line').textContent,
                more: [box.querySelector('.ovtc-more').textContent, box.querySelector('.ovtc-more').getAttribute('href')],
                ask: [box.querySelector('.ovtc-ask').textContent, box.querySelector('.ovtc-ask').getAttribute('href')],
                onScreen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
                expanded: document.getElementById('t1').getAttribute('aria-expanded'),
                position: getComputedStyle(box).position,
            };
        })())`));
        assert.match(shown.css, /\/shared\/ov-termcard\.css\?v=[0-9a-f]{12}$/, `the card links its stylesheet from beside itself (${shown.css})`);
        assert.deepStrictEqual([shown.hidden, shown.role, shown.label, shown.expanded], [false, 'dialog', 'About WHIP ingest', 'true']);
        assert.deepStrictEqual([shown.name, shown.site, shown.line], ['WHIP ingest', 'OpenVibe.Live', 'Publish a stream to OpenVibe.Live with WHIP']);
        assert.deepStrictEqual(shown.more, ['Read more', 'https://openvibe.live/docs/whip']);
        assert.match(shown.ask[1], /^https:\/\/openvibe\.chat\/vibe\?ask=WHIP(%20| )ingest(%20| )on(%20| )OpenVibe$/, `Ask Vibe carries the term (${shown.ask[1]})`);
        assert.strictEqual(shown.ask[0], 'Ask Vibe about this');
        assert.ok(shown.onScreen, 'the card stays on the screen');
        assert.strictEqual(shown.position, 'fixed');

        // Leaving hides it.
        await move(20, 650);
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').hidden`), 'leaving hides the card');

        // Keyboard focus shows it; Tab moves into Read more; Escape from the action hides it and returns focus.
        await p.evaluate(`document.getElementById('t1').focus(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on')`), 'keyboard focus shows the card');
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        assert.ok(await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-more')`), 'Tab moves from the link into its actions');
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on') && document.activeElement && document.activeElement.id === 't1'`), 'Escape closes it and returns focus to the term link');
        await p.evaluate(`document.getElementById('t1').blur(), true`);
        await wait(200);

        // Touch: a normal tap follows the link (no card); a long press opens the card and swallows that click.
        await p.evaluate(`(() => { const a = document.getElementById('t2'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.click(); return true; })()`);
        assert.ok(await until(p, `location.hash === '#landed'`), 'a normal touch tap follows the link');
        assert.strictEqual(await p.evaluate(`!!document.querySelector('.ovtc.is-on')`), false, 'a normal tap shows no card');
        const t1b = await boxOf('t1');
        await p.evaluate(`(() => { const a = document.getElementById('t1'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 })); return true; })()`);
        await wait(620);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on')`), 'holding a touch link opens the card');
        await p.evaluate(`(() => { const a = document.getElementById('t1'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.click(); return true; })()`);
        await wait(120);
        assert.strictEqual(await p.evaluate(`location.pathname + location.hash`), `/#landed`, 'the long press swallows the click, so the page stays');
        assert.ok(await p.evaluate(`!!document.querySelector('.ovtc.is-on')`), 'and the card stays open');
        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('termcard-chrome: lazy navbar load, hover and focus card with site/actions, Escape/Tab, tap vs long-press');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
