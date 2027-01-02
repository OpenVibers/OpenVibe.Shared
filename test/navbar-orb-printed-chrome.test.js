'use strict';
// A menu mark a page printed itself keeps its look. OpenVibe.Live's home prints the menu's button in its own markup
// ("Every site is in the menu": a bar, a dot and three tiles, public/fragments/home.html) and leaves its paint to this
// navbar.css, with a wave under a hand (ovmb-wave). The new drawing (four doors, 2026-12-26) dropped those rules, and
// that mark turned into black blocks on a dark page (SVG's own black, no stroke) whose wave named nothing. In a real
// Chrome: the old parts are painted in the text colour as before, the wave is there, Motion off stops it, and the new
// drawing (a hand of three places behind the V, 2027-01-01) has its places' colours.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-orb-printed-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const INK = 'rgb(230, 237, 247)';
// Live's own markup, as it stands on its main (public/fragments/home.html), and its own hover rule (home.css).
const PRINTED = '<svg class="ovmb" viewBox="0 0 24 24" width="22" height="22"><rect class="ovmb-bar" x="4" y="5.2" width="16" height="5.6" rx="1.7"/><circle class="ovmb-dot" cx="7.4" cy="8" r="1.15"/><rect class="ovmb-app ovmb-a0" x="4.2" y="14.6" width="4" height="4" rx="1.3"/><rect class="ovmb-app ovmb-a1" x="10" y="14.6" width="4" height="4" rx="1.3"/><rect class="ovmb-app ovmb-a2" x="15.8" y="14.6" width="4" height="4" rx="1.3"/></svg>';
const LIVE_CSS = '.ovnet-switch.is-hover .ovmb :is(.ovmb-bar), .ovnet-switch.is-hover .ovmb :is(.ovmb-dot), .ovnet-switch.is-hover .ovmb :is(.ovmb-app) { animation: ovmb-wave .7s ease-in-out both; }';
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Mark</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/navbar.css"><style>${LIVE_CSS}</style></head>
<body style="margin:0;background:#0b0f17;color:${INK}"><button type="button" class="ovnet-switch" style="color:inherit;background:none;border:0">${PRINTED}</button>
<script src="/navbar.js"></script><span id="now" style="color:inherit"></span><script>document.getElementById('now').innerHTML = OpenVibeOrb.svg(22);</script></body></html>`;
const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1);
    if (!name) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    if (['navbar.css', 'navbar.js'].includes(name)) { res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-orb-printed-')), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 800, height: 600 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 3000, minMs: 50, quietMs: 50 }).catch(() => {});
        await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('#now .ovmb-c') && [...document.styleSheets].some((s) => (s.href || '').endsWith('/navbar.css'))`)));
        const paint = (sel) => p.evaluate(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((x) => { const s = getComputedStyle(x); return { fill: s.fill, stroke: s.stroke, width: s.strokeWidth, opacity: s.opacity, animation: s.animationName }; })`);

        const [bar] = await paint('.ovnet-switch .ovmb-bar'), [dot] = await paint('.ovnet-switch .ovmb-dot'), apps = await paint('.ovnet-switch .ovmb-app');
        assert.deepStrictEqual([bar.fill, bar.stroke, bar.width], ['rgba(0, 0, 0, 0)', INK, '1.7px'], `the bar is an outline in the text colour (${JSON.stringify(bar)})`);
        assert.strictEqual(dot.fill, INK, `the dot is the text colour (${JSON.stringify(dot)})`);
        assert.ok(apps.length === 3 && apps.every((a) => a.fill === INK && Number(a.opacity) < 1), `the three tiles are the text colour, quieter (${JSON.stringify(apps)})`);

        await p.evaluate(`document.querySelector('.ovnet-switch').classList.add('is-hover'); 1`);
        const waving = await p.evaluate(`document.querySelector('.ovnet-switch .ovmb-bar').getAnimations().map((a) => a.animationName)`);
        assert.deepStrictEqual(waving, ['ovmb-wave'], `under a hand it waves (${JSON.stringify(waving)})`);
        await p.evaluate(`document.documentElement.setAttribute('data-ov-motion', 'off'); 1`);
        assert.deepStrictEqual(await p.evaluate(`document.querySelector('.ovnet-switch .ovmb-bar').getAnimations().length`), 0, 'Motion off: it stands');

        // The drawing of now: three cards, each in its own hue, and a white V on the front tile.
        const hues = await p.evaluate(`[...document.querySelectorAll('#now .ovmb-c')].map((c) => getComputedStyle(c.querySelector('.ovmb-s2')).stopColor)`), vee = await paint('#now .ovmb-v');
        assert.ok(hues.length === 3 && new Set(hues).size === 3, `three places in three colours (${JSON.stringify(hues)})`);
        assert.ok(vee.length === 2 && vee.every((x) => x.stroke === 'rgb(255, 255, 255)' && x.fill === 'none'), `the V in white (${JSON.stringify(vee)})`);
        // A page kept from before it (four doors, 12-26): in the text colour, its close mark out of sight until it is open.
        await p.evaluate(`document.getElementById('now').innerHTML = '<svg class="ovmb" viewBox="0 0 24 24" width="22"><g class="ovmb-g"><g class="ovmb-p ovmb-p0"><rect width="8" height="8"/></g></g><g class="ovmb-x"><path d="M6 6l9 9"/></g></svg>'; 1`);
        const [door] = await paint('#now .ovmb-p'), [mark] = await paint('#now .ovmb-x');
        assert.ok(door.fill === INK && mark.opacity === '0', `the drawing before it keeps its look (${JSON.stringify([door, mark])})`);
        console.log('navbar-orb-printed-chrome: a mark a page printed keeps its look and its wave');
    } finally { await browser.close(); server.close(); }
})().catch((err) => { console.error(err); process.exit(1); });
