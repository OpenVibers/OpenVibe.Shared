'use strict';
const serveCss = require('./helpers/serve-css');
// The menu on a phone has a close button (the owner, 11-07: "This needs a close button"). The menu covers the whole
// screen, the navbar's burger too, so a round x sits at the end of the search pill: a 40 px button with a 48 px hit
// area, named for a screen reader, and a tap closes the menu. On a wide screen the button keeps its word, Close.
// Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-close-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Rooms · OpenVibe.Chat</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main><p>Rooms</p></main>
<script src="/navbar.js"></script>
<script>
  window.__realFetch = window.fetch;
  window.fetch = async (u, init) => {
    const url = new URL(String(u), location.href);
    if (url.hostname !== location.hostname) return new Response('{}', { status: 404 });
    return window.__realFetch(u, init);
  };
  OpenVibeNavbar.init({ service: 'chat', user: null, links: [{ label: 'Rooms', href: '/rooms', icon: 'fa-people-group' }, { label: 'Servers', href: '/servers', icon: 'fa-server' }],
    search: { label: 'OpenVibe.Chat', page: '/search' } });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const name = u.pathname.slice(1);
    if (/^[a-z-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); res.end();
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A phone: the menu's close is the orb in the button's place (4.150.0); a wide screen: the word Close.
const BUTTON = `(() => { const b = innerWidth <= 640 ? document.querySelector('.ovs.is-open .ovs-orb') : document.querySelector('.ovs.is-open .ovs-x'); if (!b) return null; const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
    const svg = b.querySelector('svg'); const word = b.querySelector('span');
    return { shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0, w: Math.round(r.width), h: Math.round(r.height), right: r.right, top: r.top,
        vw: document.documentElement.clientWidth, label: b.getAttribute('aria-label'), icon: !!svg && getComputedStyle(svg).display !== 'none',
        word: !!word && getComputedStyle(word).display !== 'none' }; })()`;

async function openMenu(p) {
    await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); 1');
    for (let i = 0; i < 50 && !(await p.evaluate('!!document.querySelector(".ovs.is-open .ovs-input")')); i++) await wait(100);
    // Sample the close through the whole reveal/doors animation (about 500 ms): its placement must come from the
    // untransformed layout box, never from an animated door's translated/scaled rect that can sit above the viewport.
    const tops = [];
    for (let i = 0; i < 10; i++) {
        await wait(50);
        const top = await p.evaluate(`(() => { const b = document.querySelector('.ovs.is-open .ovs-orb'); return b ? b.getBoundingClientRect().top : null; })()`);
        if (top != null) tops.push(top);
    }
    return tops;
}

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-menu-close-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await wait(200);
        const tops = await openMenu(p);
        assert.ok(tops.length && tops.every((t) => t >= 0), `the close never measures above the viewport while the menu opens: ${JSON.stringify(tops)}`);
        const x = await p.evaluate(BUTTON);
        assert.ok(x && x.shown, 'the close button shows on a phone');
        await eventually(async () => assert.strictEqual(await p.evaluate('document.documentElement.style.overflow + document.body.style.position'), 'hidden', 'the menu locks the page without moving it, or laying it out again'));
        assert.strictEqual(x.vw, 390, 'a phone layout');
        assert.ok(x.w >= 40 && x.h >= 40 && x.right <= x.vw && x.top >= 0, `a 40 px target on screen: ${JSON.stringify(x)}`);
        assert.deepStrictEqual([x.label, x.icon, x.word], ['Close the menu', true, false], 'the orb, named for a screen reader');
        await eventually(async () => assert.strictEqual(await p.evaluate(`(() => { const o = document.querySelector('.ovs.is-open .ovs-orb'); return o.classList.contains('is-x') && [...o.querySelectorAll('.ovmb .ovmb-c, .ovmb .ovmb-f rect')].map((x) => getComputedStyle(x).opacity).join() === '0,0,0,0,0,0' && [...o.querySelectorAll('.ovmb-v')].map((x) => { const m = new DOMMatrix(getComputedStyle(x).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); }).join() === '-11,11'; })()`), true, 'the cards and the front tile have left and the V is a quiet x'));
        await eventually(async () => assert.strictEqual(await p.evaluate(`getComputedStyle(document.querySelector('.ovs.is-open .ovs-x')).display`), 'none', 'one close: the round x steps aside for the orb'));
        // 4.260.0 (the owner, 11-15: "the close button is offset which causes wasted space"): the close's right edge is the
        // tabs' (their gutter), the field ends one 6 px gap before it, and both are centred on one line.
        // 4.411.0 (the owner, 12-12: the doors first, the box under them, a minimal close): the close is centred on the doors'
        // row at its end (the 10 px gutter), clear of the last door; the field under the doors spans the gutter both sides.
        await eventually(async () => {
            const row = await p.evaluate(`(() => { const o = document.querySelector('.ovs.is-open .ovs-orb').getBoundingClientRect(), b = document.querySelector('.ovs.is-open .ovs-bar').getBoundingClientRect();
                const t = document.querySelector('.ovs.is-open .ovs-starttabs'); const tr = t.getBoundingClientRect(); const doors = [...t.querySelectorAll('.ovs-tab')]; const last = doors[doors.length - 1].getBoundingClientRect(), first = doors[0].getBoundingClientRect();
                return { right: Math.round(tr.right - o.right), mid: Math.round((o.top + o.bottom) / 2 - (first.top + first.bottom) / 2), clear: Math.round(o.left - last.right), barL: Math.round(b.left - tr.left), barR: Math.round(tr.right - b.right), below: Math.round(b.top - first.bottom) }; })()`);
            assert.ok(Math.abs(row.right - 10) <= 1 && Math.abs(row.mid) <= 1 && row.clear >= 4 && Math.abs(row.barL - 10) <= 1 && Math.abs(row.barR - 10) <= 1 && row.below >= 0, `the close at the doors' end, the field under them: ${JSON.stringify(row)}`);
        });
        const hit = await p.evaluate(`(() => { const b = document.querySelector('.ovs.is-open .ovs-orb').getBoundingClientRect(); const e = document.elementFromPoint(b.left - 2, b.top + b.height / 2); return !!e && !!e.closest('.ovs-orb'); })()`);
        assert.ok(hit, 'the hit area reaches past the circle');
        await eventually(async () => assert.ok(await p.evaluate('document.activeElement.classList.contains("ovs-orb")'), 'the phone menu keeps focus on its orb'));
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        // Up to three seconds: the fold takes 280 ms, and a slow runner (macOS in CI) has needed more than 450.
        let stillOpen = true;
        for (let i = 0; i < 30 && stillOpen; i += 1) { await wait(100); stillOpen = await p.evaluate('!!document.querySelector(".ovs.is-open")'); }
        assert.strictEqual(stillOpen, false, 'Escape closes the menu from its orb');
        await eventually(async () => assert.strictEqual(await p.evaluate('document.body.style.position'), '', 'closing unlocks the page'));
        await openMenu(p);
        await p.evaluate('document.querySelector(".ovs.is-open .ovs-orb").click(); 1');
        await wait(450);   // the menu folds back into the orb
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.querySelector(".ovs.is-open")'), false, 'a tap closes the menu'));

        const wide = await h.openPage(browser, context, { width: 1280, height: 900 });
        await wide.goto(`${base}/`, { maxMs: 5000 });
        await wait(200);
        await openMenu(wide);
        const d = await wide.evaluate(BUTTON);
        // 4.223.0 (the owner, 11-12: "Close … ICON"): a wide screen has the round × too, named for readers.
        assert.ok(d && d.shown && d.icon && !d.word && d.label === 'Close the menu', `a wide screen has a round × named Close the menu: ${JSON.stringify(d)}`);
        console.log('menu-close-chrome: a phone has a round close button (40 px, 48 px hit area) that closes the menu; wide screens a round × too');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
