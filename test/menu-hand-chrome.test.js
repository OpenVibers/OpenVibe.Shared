'use strict';
// The menu's button is a hand of the person's own places (2027-01-01): three app tiles behind the V, the first three of
// their menu whose colours differ. In a real Chrome, with the shared files as a site serves them:
//   - the hand is spread, also on a page whose own CSS has short names (Live's --sp folded it on the first try);
//   - the menu hands its tiles over (ov-home.js handOf, OpenVibeOrb.hand): kept on the device, drawn at once in every button, back after a reload;
//   - what is kept is drawn only when it is shapes: anything else on the device is never put into the page;
//   - something new lifts the middle card; open, the cards are gone and the front tile is the close mark in the middle;
//   - the same bar has the same markup, whatever was drawn before it (the bar is redrawn only when it differs);
//   - Motion off: nothing moves.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-hand-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hand</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/navbar.css"><link rel="stylesheet" href="/search.css">
<style>:root { --sp: 4px; --up: 1rem; --a: #fff; --h: none; }</style></head><body style="margin:0;background:#0b0f17"><nav class="openvibe-navbar" style="display:flex;height:56px"><button type="button" class="ovnav-orb" id="one"></button></nav>
<script src="/ov-icons.js"></script><script src="/navbar.js"></script><script src="/ov-home.js"></script><script>document.getElementById('one').innerHTML = OpenVibeOrb.svg(32);</script></body></html>`;
const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1);
    if (!name) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (['navbar.css', 'search.css', 'navbar.js', 'ov-icons.js', 'ov-home.js'].includes(name)) { res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-menu-hand-')), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 600 }), url = `http://127.0.0.1:${server.address().port}/`;
        const open = async () => { await p.goto(url, { maxMs: 3000, minMs: 50, quietMs: 50 }).catch(() => {}); await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('#one .ovmb-c')`))); };
        // Where each card's own tile stands on the screen (its second box: the first is the gap round it).
        const at = () => p.evaluate(`(() => { const s = document.querySelector('#one svg').getBoundingClientRect(); return { w: s.width, cards: [0, 1, 2].map((i) => { const c = document.querySelector('#one .ovmb-c' + i), r = c.querySelectorAll('rect')[1].getBoundingClientRect(); return { x: r.left + r.width / 2 - s.left - s.width / 2, y: r.top - s.top, seen: getComputedStyle(c).opacity }; }),
            front: (() => { const r = document.querySelectorAll('#one .ovmb-f rect')[1].getBoundingClientRect(); return r.top + r.height / 2 - s.top - s.height / 2; })() }; })()`);
        const shapes = () => p.evaluate(`[0, 1, 2].map((i) => document.querySelector('#one .ovmb-c' + i + ' .ovmb-i').innerHTML)`);
        await open();
        await p.evaluate(`document.documentElement.setAttribute('data-ov-motion', 'off'); 1`);
        let now = await at();
        assert.ok(now.cards[0].x < -5 && Math.abs(now.cards[1].x) < .6 && now.cards[2].x > 5, `the hand is spread, whatever the page's own --sp, --up, --a and --h say (${JSON.stringify(now.cards)})`);
        assert.ok(now.w >= 38, `as large as the controls beside it (${now.w})`);
        const first = await shapes();
        assert.strictEqual(new Set(first).size, 3, 'three different glyphs');

        // Their own places: Games, then two whose colours differ from those before them (tools is Live's green).
        assert.strictEqual(await p.evaluate(`OpenVibeOrb.hand(OpenVibeHome._handOf(['games', 'live', 'tools', 'pics', 'chat'], OpenVibeIcons))`), true);
        assert.deepStrictEqual(await p.evaluate(`JSON.parse(localStorage.getItem('ov_menu_hand')).map((c) => c[0])`), ['games', 'live', 'pics']);
        const mine = await shapes();
        assert.notDeepStrictEqual(mine, first, 'the button on the page changed at once');
        assert.strictEqual(await p.evaluate(`OpenVibeHome._handOf(['games', 'games'], OpenVibeIcons)`), null, 'fewer than three places: it stays as it is');
        await open();
        assert.deepStrictEqual(await shapes(), mine, 'and it is the same after a reload');

        const twice = await p.evaluate(`(() => { OpenVibeNavbar.init({ service: 'video', brandName: 'OpenVibe.Video', notifications: false }); const a = document.querySelector('.openvibe-navbar .ovnav-orb svg'); OpenVibeOrb.svg(20);
            OpenVibeNavbar.setLinks(null); const b = document.querySelector('.openvibe-navbar .ovnav-orb svg'); return [!!a, a === b, a.querySelector('[id$="-e"]').id]; })()`);
        assert.ok(twice[0] && twice[1] && !/\d/.test(twice[2]), `the bar keeps its button over a redraw that changes nothing (${JSON.stringify(twice)})`);
        await open();

        // What is kept is data: only shapes are drawn.
        for (const bad of [`[["live",1,"<path d=\\"M0 0\\"/><image href=\\"x\\" onerror=\\"window.bad=1\\"/>"],["chat",1,"<path d=\\"M0 0\\"/>"],["pics",1,"<path d=\\"M0 0\\"/>"]]`,
            `[["live",1,"<path d=\\"M0 0\\" onload=\\"window.bad=1\\"/>"],["chat",1,"<path d=\\"M0 0\\"/>"],["pics",1,"<path d=\\"M0 0\\"/>"]]`,
            `[["live\\"><script>window.bad=1</script>",1,"<path d=\\"M0 0\\"/>"],["chat",1,"<path d=\\"M0 0\\"/>"],["pics",1,"<path d=\\"M0 0\\"/>"]]`, '[1,2,3]', '{', 'null']) {
            await p.evaluate(`localStorage.setItem('ov_menu_hand', ${JSON.stringify(bad)}); 1`);
            await open();
            assert.deepStrictEqual([await shapes(), await p.evaluate('window.bad === undefined')], [first, true], `not drawn: ${bad.slice(0, 60)}`);
        }

        await p.evaluate(`localStorage.removeItem('ov_menu_hand'); document.documentElement.setAttribute('data-ov-motion', 'off'); 1`);
        const rest = await at();
        await p.evaluate(`document.getElementById('one').insertAdjacentHTML('beforeend', '<span class="ovs-feed-dot"></span>'); 1`);
        now = await at();
        assert.ok(now.cards[1].y < rest.cards[1].y - 2 && Math.abs(now.cards[0].y - rest.cards[0].y) < .1, `something new lifts the middle card alone (${rest.cards[1].y} to ${now.cards[1].y})`);
        await p.evaluate(`document.getElementById('one').setAttribute('aria-expanded', 'true'); 1`);
        now = await at();
        assert.ok(now.cards.every((c) => c.seen === '0') && Math.abs(now.front) < .6, `open: the cards are gone, the front tile stands in the middle (${JSON.stringify(now)})`);
        // Each stroke's two ends on the screen: one middle for both, each at 45 degrees.
        const cross = await p.evaluate(`[...document.querySelectorAll('#one .ovmb-v')].map((v) => { const m = v.getScreenCTM(), [q, r] = [0, v.getTotalLength()].map((d) => v.getPointAtLength(d).matrixTransform(m)); return { x: (q.x + r.x) / 2, y: (q.y + r.y) / 2, turn: Math.round(Math.atan2(r.y - q.y, r.x - q.x) * 180 / Math.PI) }; })`);
        assert.ok(Math.abs(cross[0].x - cross[1].x) < .5 && Math.abs(cross[0].y - cross[1].y) < .5 && Math.abs(cross[0].turn - 45) <= 1 && Math.abs(cross[1].turn - 135) <= 1, `the V's strokes cross in one point (${JSON.stringify(cross)})`);
        assert.strictEqual(await p.evaluate(`document.querySelector('#one svg').getAnimations({ subtree: true }).length`), 0, 'Motion off: nothing moves');
        console.log('menu-hand-chrome: the button is a spread hand of the person\'s own places, kept as shapes only, and turns into the close mark');
    } finally { await browser.close(); server.close(); }
})().catch((err) => { console.error(err); process.exit(1); });
