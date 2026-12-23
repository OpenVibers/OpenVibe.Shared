'use strict';
// ov-termcard.js (plan-link-graph-1218 piece 1) in real Chrome with the shared navbar: a term link loads the card
// lazily, the mouse's rest and the keyboard's focus show it (name, one line, the site chip, Read more and Ask Vibe
// about this), leaving/Escape hide it, keyboard focus stays tied to its term while tabbing through both actions,
// a normal touch tap follows the link, a canceled long press does not swallow the next tap, and a cold stylesheet is
// applied before the card is placed.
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
  <p style="display:none"><a id="hidden-next" href="/hidden">Hidden next</a></p>
  <p><a id="t2" class="ov-term" href="#landed" data-ov-term="link-app" data-ov-tip="OpenVibe Link">the Link app</a></p>
  <p><a id="plain" href="/plain">Plain link</a></p>
</main>
<p style="position:fixed;left:24px;bottom:4px;margin:0;font:16px/1.4 system-ui"><a id="t3" class="ov-term" href="https://openvibe.wiki/glossary/tailscale-funnel" data-ov-term="tailscale-funnel" data-ov-tip="Tailscale Funnel" data-ov-tip-sub="Reach a local service from the public internet without opening a port on your router, using a managed TLS endpoint">Tailscale Funnel</a></p>
<p style="margin:20px"><a id="after" href="/after">After the term</a></p>
<script>document.addEventListener('DOMContentLoaded', function () {
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) {}
  OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });
});</script></body></html>`;

// ?long=1: a term far below the fold, right after a plain link, so a real Tab scrolls the page to it.
// ?brokencss=1: the page already has its own #ov-termcard-css link, which fails (404) before the card script is added
// (the script is added from that link's error event, so the order is not left to the network).
const pageFor = (q) => {
    let out = page;
    if (q.get('long')) out = out.replace('<p style="margin:20px"><a id="after"', '<p style="margin:20px"><a id="start" href="/start">Start</a></p><div style="height:3000px"></div><p><a id="t4" class="ov-term" href="https://openvibe.wiki/glossary/whip" data-ov-term="whip-wiki" data-ov-tip="WHIP on the wiki" data-ov-tip-sub="Far below the fold">WHIP wiki</a></p><p style="margin:20px"><a id="after"');
    if (q.get('brokencss')) {
        out = out.replace('<script src="/shared/navbar.js" defer></script>', '<link id="ov-termcard-css" rel="stylesheet" href="/shared/missing-termcard.css">'
            + '<script>document.getElementById("ov-termcard-css").addEventListener("error", function () { var s = document.createElement("script"); s.src = "/shared/ov-termcard.js"; document.head.appendChild(s); });</script>'
            + '<script src="/shared/navbar.js" defer></script>');
    }
    return out;
};
let cssDelayMs = 0;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(pageFor(u.searchParams)); }
    if (u.pathname === '/shared/ov-home.js' || u.pathname === '/shared/ov-related.js') { res.writeHead(404); return res.end(); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        const send = () => {
            if (res.destroyed) return;
            res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') });
            res.end(fs.readFileSync(path.join(ROOT, m[1])));
        };
        if (m[1] === 'ov-termcard.css' && cssDelayMs) { setTimeout(send, cssDelayMs); return; }
        return send();
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-termcard-'));
    const browser = await h.launch({ tmpDir: tmp });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr).catch(() => false); if (v || Date.now() > end) return v; await wait(40); } };
    const key = async (p, name, code, vk, modifiers = 0) => {
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code, windowsVirtualKeyCode: vk, modifiers });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: vk, modifiers });
    };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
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

        const boxOf = async (pg, id) => await pg.evaluate(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        const move = (pg, x, y) => pg.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, pointerType: 'mouse' });
        const t1 = await boxOf(p, 't1');
        await move(p, t1.x, t1.y);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on')`), 'a mouse rest shows the card');
        assert.ok(await until(p, `!!document.getElementById('ov-termcard-css') && document.getElementById('ov-termcard-css').sheet !== null && document.querySelector('.ovtc').style.visibility === ''`), 'its stylesheet loads from beside itself and positions the card');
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
        await move(p, 20, 650);
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').hidden`), 'leaving hides the card');

        // Hover B queues a timer, then focusing A within 160 ms makes keyboard focus own the card; the queued hover
        // must not retarget it away from A, and Tab from A still enters the card.
        await p.evaluate(`(() => {
            const b = document.getElementById('t2'); const r = b.getBoundingClientRect();
            b.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
            document.getElementById('t1').focus();
            return true;
        })()`);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').getAttribute('aria-label') === 'About WHIP ingest'`), 'focus takes ownership from a queued hover');
        // Let the cancelled 160 ms hover timer's window pass inside the page and report the settled state in one read.
        const afterHover = await p.evaluate(`new Promise((resolve) => setTimeout(() => resolve({
            label: document.querySelector('.ovtc').getAttribute('aria-label'),
            t2: document.getElementById('t2').getAttribute('aria-expanded'),
            t1: document.getElementById('t1').getAttribute('aria-expanded'),
        }), 260))`);
        assert.strictEqual(afterHover.label, 'About WHIP ingest', 'the earlier hover timer does not retarget the focused term');
        assert.strictEqual(afterHover.t2, 'false');
        assert.strictEqual(afterHover.t1, 'true');
        await key(p, 'Tab', 'Tab', 9);
        assert.ok(await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-more')`), 'Tab still reaches Read more after the cancelled hover');
        await key(p, 'Escape', 'Escape', 27);
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on') && document.activeElement && document.activeElement.id === 't1'`), 'Escape closes the card and returns to its term');
        await p.evaluate(`document.activeElement.blur(), true`);
        await until(p, `!document.querySelector('.ovtc.is-on')`);

        // Keyboard focus stays tied to its term: Tab and Shift+Tab move through Read more and Ask, Shift+Tab from
        // Read more returns to the link (not another term), hovering another term does not retarget the card, Escape
        // still returns focus to the original trigger, and Tab after Ask continues to the next page link.
        await p.evaluate(`document.getElementById('t1').focus(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').getAttribute('aria-label') === 'About WHIP ingest'`), 'keyboard focus shows the card');
        await key(p, 'Tab', 'Tab', 9);
        assert.ok(await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-more')`), 'Tab moves from the link into Read more');
        await key(p, 'Tab', 'Tab', 9, 8);
        assert.ok(await until(p, `document.activeElement && document.activeElement.id === 't1'`), 'Shift+Tab from Read more returns to its own term link');
        await key(p, 'Tab', 'Tab', 9);
        await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-more')`);
        await key(p, 'Tab', 'Tab', 9);
        assert.ok(await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-ask')`), 'Tab reaches Ask Vibe');
        const t2 = await boxOf(p, 't2');
        const retargeted = await p.evaluate(`new Promise((resolve) => {
            const box = document.querySelector('.ovtc');
            let changed = false;
            const mo = new MutationObserver(() => { if (box.getAttribute('aria-label') !== 'About WHIP ingest') changed = true; });
            mo.observe(box, { attributes: true, attributeFilter: ['aria-label'] });
            const a = document.getElementById('t2');
            a.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', clientX: ${t2.x}, clientY: ${t2.y} }));
            setTimeout(() => { mo.disconnect(); resolve(changed); }, 300);
        })`);
        assert.strictEqual(retargeted, false, 'hovering another term does not retarget the focused card');
        assert.strictEqual(await p.evaluate(`document.getElementById('t1').getAttribute('aria-expanded')`), 'true');
        assert.strictEqual(await p.evaluate(`document.getElementById('t2').getAttribute('aria-expanded')`), 'false');
        await key(p, 'Escape', 'Escape', 27);
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on') && document.activeElement && document.activeElement.id === 't1'`), 'Escape closes it and returns focus to the original term link, not the hovered one');
        await p.evaluate(`document.getElementById('t1').blur(), true`);
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on')`), 'blur hides the card');
        assert.strictEqual(await p.evaluate(`document.getElementById('t2').textContent`), 'the Link app');

        await p.evaluate(`document.getElementById('t1').focus(), true`);
        await until(p, `!!document.querySelector('.ovtc.is-on')`);
        await key(p, 'Tab', 'Tab', 9);
        await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-more')`);
        await key(p, 'Tab', 'Tab', 9);
        await until(p, `document.activeElement && document.activeElement.classList.contains('ovtc-ask')`);
        await key(p, 'Tab', 'Tab', 9);
        assert.ok(await until(p, `document.activeElement && document.activeElement.id === 't2'`), 'Tab after Ask skips the hidden link and reaches the next visible link in the page');
        assert.ok(!(await p.evaluate(`document.activeElement && document.activeElement.id === 'hidden-next'`)), 'the hidden link never takes focus');
        await key(p, 'Escape', 'Escape', 27);
        assert.ok(await until(p, `!document.querySelector('.ovtc.is-on')`), 'Escape hides the next term card');
        await p.evaluate(`document.activeElement.blur(), true`);
        await until(p, `!document.querySelector('.ovtc.is-on')`);

        // Touch: a normal tap follows the link; a canceled long press must not swallow the next normal tap; a
        // completed long press opens the card and swallows only its own click.
        await p.evaluate(`history.replaceState(null, '', '/'), true`);
        await p.evaluate(`(() => { const a = document.getElementById('t2'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.click(); return true; })()`);
        assert.ok(await until(p, `location.hash === '#landed'`), 'a normal touch tap follows the link');
        assert.strictEqual(await p.evaluate(`!!document.querySelector('.ovtc.is-on')`), false, 'a normal tap shows no card');

        await p.evaluate(`history.replaceState(null, '', '/'), true`);
        await p.evaluate(`(() => { const a = document.getElementById('t2'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 })); return true; })()`);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').getAttribute('aria-label') === 'About OpenVibe Link'`), 'holding a touch link opens its card');
        await p.evaluate(`(() => { const a = document.getElementById('t2'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 })); return true; })()`);
        await p.evaluate(`(() => { const a = document.getElementById('t2'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.click(); return true; })()`);
        assert.ok(await until(p, `location.hash === '#landed'`), 'a canceled long press does not swallow the next normal tap');
        await until(p, `!document.querySelector('.ovtc.is-on')`);

        await p.evaluate(`history.replaceState(null, '', '/'), true`);
        await p.evaluate(`(() => { const a = document.getElementById('t1'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 })); return true; })()`);
        assert.ok(await until(p, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').getAttribute('aria-label') === 'About WHIP ingest'`), 'holding a touch link opens the card');
        const stayed = await p.evaluate(`(() => { const a = document.getElementById('t1'); const r = a.getBoundingClientRect();
            a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', clientX: r.left + 4, clientY: r.top + 4 }));
            a.click(); return location.pathname + location.hash; })()`);
        assert.strictEqual(stayed, '/', 'the long press swallows the click, so the page stays');
        assert.ok(await p.evaluate(`!!document.querySelector('.ovtc.is-on')`), 'and the card stays open');

        // A cold stylesheet load: the card near the bottom is placed only after its styles apply, so its actions
        // remain inside the viewport instead of falling below the bottom edge. While the card is still hidden waiting
        // for its stylesheet, native Tab stays available instead of focusing an invisible action.
        cssDelayMs = 800;
        const cold = await h.openPage(browser, await browser.newContext(), { width: 390, height: 600 });
        await cold.goto(`${base}/`, { maxMs: 15000 });
        assert.ok(await until(cold, `!!window.OVTermcard && !!document.getElementById('t3')`), 'the cold page loads the term card');
        await cold.evaluate(`document.getElementById('t3').focus(), true`);
        assert.ok(await until(cold, `!!document.querySelector('.ovtc.is-on')`), 'the cold card opens');
        assert.strictEqual(await cold.evaluate(`document.querySelector('.ovtc').style.visibility`), 'hidden', 'the cold card waits hidden for its stylesheet');
        await key(cold, 'Tab', 'Tab', 9);
        assert.ok(await until(cold, `document.activeElement && document.activeElement.id === 'after'`), 'native Tab moves on while the cold card cannot receive focus');
        assert.ok(!(await cold.evaluate(`document.activeElement && document.activeElement.classList.contains('ovtc-more')`)), 'Tab does not focus an invisible card action');
        await until(cold, `!!document.getElementById('ov-termcard-css') && document.getElementById('ov-termcard-css').sheet !== null`);
        await cold.evaluate(`document.getElementById('t3').focus(), true`);
        assert.ok(await until(cold, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').style.visibility === ''`), 'the card is positioned after its cold stylesheet applies');
        const coldBox = await cold.evaluate(`(() => {
            const box = document.querySelector('.ovtc');
            const r = box.getBoundingClientRect();
            const links = [...box.querySelectorAll('.ovtc-link')].map((a) => { const b = a.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth; });
            return { onScreen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, links, position: getComputedStyle(box).position };
        })()`);
        assert.strictEqual(coldBox.position, 'fixed');
        assert.strictEqual(coldBox.onScreen, true, 'the cold card stays inside the viewport');
        assert.ok(coldBox.links.every(Boolean), 'its actions are not below the viewport');
        cssDelayMs = 0;

        // Keyboard focus on a term below the fold: the page scrolls to it, and the card follows instead of closing,
        // so Tab still enters Read more and Ask. A card the mouse opened still closes on scroll, and Escape is only
        // taken (preventDefault) when focus is on the term or in the card.
        const long = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        await long.goto(`${base}/?long=1`, { maxMs: 15000 });
        assert.ok(await until(long, `!!window.OVTermcard && document.getElementById('t4').getAttribute('data-ov-tip') === null`), 'the long page loads the term card');
        const frames = (pg) => pg.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
        const lt1 = await boxOf(long, 't1');
        await move(long, lt1.x, lt1.y);
        assert.ok(await until(long, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').style.visibility === ''`), 'a mouse rest shows the card on the long page');
        const escHover = await long.evaluate(`(() => {
            const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            const notPrevented = document.body.dispatchEvent(ev);
            return { notPrevented, open: !!document.querySelector('.ovtc.is-on'), focus: document.activeElement === document.body };
        })()`);
        assert.strictEqual(escHover.focus, true, 'focus is not on the term or the card');
        assert.strictEqual(escHover.open, false, 'Escape still closes a card the mouse opened');
        assert.strictEqual(escHover.notPrevented, true, 'and leaves the key unprevented for the page\'s own handlers');
        await move(long, 20, 650);
        await move(long, lt1.x, lt1.y);
        assert.ok(await until(long, `!!document.querySelector('.ovtc.is-on')`), 'the mouse opens it again');
        await long.evaluate(`window.scrollTo(0, 1500), true`);
        assert.ok(await until(long, `!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').hidden`), 'a scroll closes a card the mouse opened');
        await long.evaluate(`window.scrollTo(0, 0), true`);
        await move(long, 20, 650);
        await frames(long);

        await long.evaluate(`document.getElementById('start').focus(), true`);
        await frames(long);
        assert.strictEqual(await long.evaluate(`!!document.querySelector('.ovtc.is-on')`), false, 'no card on a plain link');
        await key(long, 'Tab', 'Tab', 9);
        assert.ok(await until(long, `document.activeElement && document.activeElement.id === 't4'`), 'Tab reaches the term below the fold');
        assert.ok(await until(long, `window.scrollY > 1000`), 'focusing it scrolled the page');
        await frames(long);
        const below = await long.evaluate(`(() => {
            const box = document.querySelector('.ovtc'); const r = box.getBoundingClientRect(); const a = document.getElementById('t4').getBoundingClientRect();
            return { on: box.classList.contains('is-on') && !box.hidden, label: box.getAttribute('aria-label'), expanded: document.getElementById('t4').getAttribute('aria-expanded'),
                onScreen: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, near: r.top >= a.bottom || r.bottom <= a.top, gap: Math.min(Math.abs(r.top - a.bottom), Math.abs(a.top - r.bottom)) };
        })()`);
        assert.strictEqual(below.on, true, 'the scroll that focus caused does not close the card');
        assert.deepStrictEqual([below.label, below.expanded], ['About WHIP on the wiki', 'true']);
        assert.ok(below.onScreen && below.near && below.gap < 40, `the card moved next to its term (${JSON.stringify(below)})`);
        await key(long, 'Tab', 'Tab', 9);
        assert.ok(await until(long, `document.activeElement && document.activeElement.classList.contains('ovtc-more')`), 'Tab enters Read more');
        await key(long, 'Tab', 'Tab', 9);
        assert.ok(await until(long, `document.activeElement && document.activeElement.classList.contains('ovtc-ask')`), 'and Ask Vibe');
        const escOwned = await long.evaluate(`(() => {
            const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
            const notPrevented = document.activeElement.dispatchEvent(ev);
            return { notPrevented, open: !!document.querySelector('.ovtc.is-on') };
        })()`);
        assert.deepStrictEqual(escOwned, { notPrevented: false, open: false }, 'Escape from the card is taken and closes it');
        assert.deepStrictEqual(long.state.errors.filter((e) => e.source === 'exception'), [], 'the long page has no browser exceptions');
        await long.close && await long.close().catch(() => {});

        // A page's own #ov-termcard-css link that failed before this script ran: its error event is gone, so the card
        // asks for its own stylesheet too and is not left hidden forever.
        const broken = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        await broken.goto(`${base}/?brokencss=1`, { maxMs: 15000 });
        assert.ok(await until(broken, `!!window.OVTermcard && document.getElementById('t1').getAttribute('data-ov-tip') === null`), 'the page with its own failed link loads the card script');
        assert.strictEqual(await broken.evaluate(`(() => { const l = document.getElementById('ov-termcard-css'); return l.sheet === null || l.sheet.cssRules.length === 0; })()`), true, 'the page\'s own link did fail and brought no rules');
        const bt1 = await boxOf(broken, 't1');
        await move(broken, bt1.x, bt1.y);
        assert.ok(await until(broken, `!!document.querySelector('.ovtc.is-on') && document.querySelector('.ovtc').style.visibility === ''`), 'the card is shown, not left hidden for a stylesheet that will never apply');
        assert.ok(await broken.evaluate(`(() => { const r = document.querySelector('.ovtc').getBoundingClientRect(); return getComputedStyle(document.querySelector('.ovtc')).position === 'fixed' && r.top >= 0 && r.bottom <= innerHeight; })()`), 'styled by the card\'s own copy and on the screen');
        await broken.close && await broken.close().catch(() => {});

        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception'), [], 'the main page has no browser exceptions');
        assert.deepStrictEqual(cold.state.errors.filter((e) => e.source === 'exception'), [], 'the cold page has no browser exceptions');
        await cold.close && await cold.close().catch(() => {});
        console.log('termcard-chrome: lazy navbar load, hover and focus card with site/actions, tied keyboard focus, Escape/Tab, tap/long-press cancel and cold styles');
    } finally {
        cssDelayMs = 0;
        await browser.close();
        server.close();
        fs.rmSync(tmp, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
