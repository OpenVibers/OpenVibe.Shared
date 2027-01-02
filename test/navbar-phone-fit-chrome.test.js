'use strict';
const serveCss = require('./helpers/serve-css');
// The navbar on a phone, signed in with balances (4.22.1), in a real headless Chrome. On openvibe.games the site's
// name was drawn under the launcher and the magnifier (the owner's screenshot, 2026-10-28): the right-hand group
// (magnifier, balances, bell, picture, menu) left the brand ~19px and the name did not clip. Now, from 320px to 430px:
// nothing in the bar overlaps or runs off the screen, the site's word reads whole from 360px, the folded balances
// show the first one, and a signed-in phone keeps the launcher in the menu. Since 4.25.0 both balances show at every
// width and the menu's orb sits beside the brand. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('navbar-phone-fit-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const PAGE = (signedIn) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Games · OpenVibe.Games</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main><h1>Games</h1></main>
<script>
  localStorage.setItem('ov-wallet:42', JSON.stringify({ coins: 161000, vibes: 400 }));
  // The signed-in bar's balances come from the wallet read (4.173: an unreadable wallet shows no chips at all).
  window.fetch = async (u) => (String(u).endsWith('/api/v1/me/wallet')
    ? new Response(JSON.stringify({ balances: { coins: { amount: '161000', scale: 0, currency: 'opencoins' }, vibes: { amount: '400', scale: 0, currency: 'vibes-bits' }, balance: { amount: '0', scale: 9, currency: 'USD' } } }), { status: 200, headers: { 'content-type': 'application/json' } })
    : new Response('{}', { status: 404 }));
</script>
<script src="/navbar.js"></script>
<script>
  OpenVibeNavbar.init({ service: 'games', brandName: 'OpenVibe.Games', wallet: true, messages: { href: 'https://openvibe.chat/messages' }, ${signedIn ? "token: 'x', user: { id: 42, username: 'moosely', display_name: 'moosely', avatar_url: null }," : 'user: null,'}
    links: [{ label: 'Games', href: '/', icon: 'fa-gamepad' }, { label: 'Leaderboard', href: '/top', icon: 'fa-star' }] });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/in' || u.pathname === '/out') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE(u.pathname === '/in')); }
    const name = u.pathname.slice(1);
    if (/^[a-z-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

const MEASURE = `(() => {
    const bar = document.querySelector('.openvibe-navbar');
    const vis = (el) => el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    const box = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; };
    const name = bar.querySelector('.openvibe-navbar-brand .name');
    const parts = [['name', name], ['launcher', bar.querySelector('.ovnav-launch')], ['search', bar.querySelector('#openvibe-search-btn')],
        ['balances', bar.querySelector('.ovnav-chip--all')], ['menu', bar.querySelector('#openvibe-burger')],
        ['sign in', bar.querySelector('#openvibe-login-btn')], ['picture', bar.querySelector('#openvibe-avatar-btn')]].filter(([, el]) => vis(el)).map(([k, el]) => [k, box(el)]);
    const all = [...bar.querySelectorAll('.ovnav-chip--all .ovnav-chip-mini')];
    const minis = all.filter((m) => getComputedStyle(m).opacity === '1').length + ' of ' + all.length;
    const menu = bar.querySelector('#openvibe-burger');
    const orbMenu = !!(menu && menu.classList.contains('ovnav-orb') && menu.querySelectorAll('.ovmb .ovmb-c').length === 3 && menu.querySelectorAll('.ovmb-v').length === 2 && !menu.querySelector('span'));
    const blocked = [...bar.querySelectorAll('button,a')].filter(vis).filter(b => {
        const r = b.getBoundingClientRect();
        return r.height && !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }).map(b => b.id || b.getAttribute('aria-label') || b.textContent.trim());
    return { parts, blocked, clipped: name.scrollWidth > name.clientWidth + 1, visibleText: name.innerText, minis, width: innerWidth, orbMenu, docW: document.documentElement.scrollWidth };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-navfit-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        for (const width of [320, 360, 393, 412, 430]) {
            for (const who of ['in', 'out']) {
                const p = await h.openPage(browser, context, { width });
                await p.goto(`${base}/${who}`, { maxMs: 5000 });
                await wait(300);
                const v = await p.evaluate(MEASURE);
                const at = `${width}px signed ${who}`;
                assert.deepEqual(v.blocked, [], `${at}: every navbar control receives its own tap, including beside balances`);
                for (let i = 1; i < v.parts.length; i++) {
                    const [a, ra] = v.parts[i - 1]; const [b, rb] = v.parts[i];
                    assert.ok(rb[0] >= ra[1] - 1, `${at}: ${a} ${JSON.stringify(ra)} runs into ${b} ${JSON.stringify(rb)}`);
                }
                const last = v.parts[v.parts.length - 1];
                assert.ok(last[1][1] <= width, `${at}: ${last[0]} runs off the screen`);
                if (width >= 360) assert.ok(!v.clipped && /Games/.test(v.visibleText), `${at}: the site's word reads whole (${v.visibleText})`);
                if (who === 'in') assert.strictEqual(v.minis, '1 of 2', `${at}: one pill, one balance showing, the other a turn away (4.189.0)`);
                // One menu button on a phone (4.137.0, the owner: "these buttons do the same shit"): the burger opens the
                // OpenVibe menu, and the orb that opened the same menu steps aside.
                assert.ok(v.parts.some(([k]) => k === 'menu'), `${at}: the menu button is there`);
                // …and it is the menu's own drawing (the open O of its five tabs and a V), not three lines (4.148.0, the
                // owner: "replace the hamburger with that button").
                assert.ok(v.orbMenu, `${at}: the menu button draws the orb, not a burger`);
                // Nothing in the bar (a tap area included) pushes the page past the screen (4.148.0: the orb's reached 6 px past it).
                assert.ok(v.docW <= width, `${at}: the page is ${v.docW} px wide`);
                assert.ok(!v.parts.some(([k]) => k === 'search'), `${at}: no second button for the same menu (4.137.0)`);
                assert.ok(!v.parts.some(([k]) => k === 'launcher'), `${at}: no launcher button: the magnifier opens the one menu (4.23.0)`);
                await p.close();
            }
        }
        console.log('navbar-phone-fit-chrome: signed in or out, 320-430px, nothing overlaps; the name reads whole from 360px ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
