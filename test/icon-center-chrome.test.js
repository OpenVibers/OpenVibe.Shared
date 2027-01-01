'use strict';
const serveCss = require('./helpers/serve-css');
// Icons are centred in their boxes, everywhere the OpenVibe Frame draws one (4.284.0; the owner, 11-16: "still offset icons
// in some places. You really need to fix this forever and across all sites"). scripts/icon-center.js finds a framed box
// whose only content is one icon and measures the icon's centre (and where its glyph is drawn) against the box's. Here:
//   it catches a planted offset (padding on one side) and passes a centred one; a part at opacity 0 draws nothing, so it
//   neither offsets a centred glyph nor hides one drawn to a side;
//   the navbar, the open menu and the kit's icon buttons have none, at a phone's width.
// Real headless Chrome; skipped without it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { offsetIcons } = require('../scripts/icon-center');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('icon-center-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const kit = require('../kit');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Icons</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css">
<style>.box{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:12px;background:#223;border:0;color:#fff;margin:8px}.box svg{width:20px;height:20px}#bad{padding-left:10px}</style></head>
<body><div id="navbar-mount"></div><main class="ov-base">
<button class="box" id="good" aria-label="Good"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></button>
<button class="box" id="bad" aria-label="Bad"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></button>
<button class="box" id="ghost" aria-label="Ghost"><svg viewBox="0 0 24 24"><g style="opacity:0"><rect x="0" y="-30" width="24" height="4"/></g><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></button>
<button class="box" id="hid" aria-label="Hid"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="3" fill="currentColor"/><circle cx="19" cy="12" r="3" style="opacity:0"/></svg></button>
<p>${kit.iconButton ? kit.iconButton({ icon: 'copy', label: 'Copy' }) : ''} ${kit.button({ href: '#', label: 'Get a key', icon: 'key' })}</p>
<p id="tiles">${[32, 40, 48].map((t) => kit.tile('server', { size: t })).join(' ')} <span class="ovk-heading-icon">${kit.icon('server')}</span></p>
</main>
<script src="/navbar.js"></script>
<script>
  window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  OpenVibeNavbar.init({ service: 'chat', user: null, links: [{ label: 'Rooms', href: '/' }], networkLinks: false, countViews: false, notifications: false });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.(js|css)$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-iconc-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(".openvibe-navbar")')));
        const check = () => p.evaluate(`(${offsetIcons.toString()})({ limit: 1.5 })`);
        let found = await check();
        const planted = found.filter((f) => /#bad/.test(f.box));
        assert.strictEqual(planted.length, 1, `the planted offset is caught (${JSON.stringify(found)})`);
        assert.ok(planted[0].dx > 1.5, `by its offset, past the limit (${planted[0].dx})`);
        assert.ok(!found.some((f) => /#good/.test(f.box)), 'a centred icon passes');
        // What is painted counts, not what is faded out (the open menu's close keeps its hand's cards at opacity 0 above the X):
        // a part at opacity 0 neither offsets a centred glyph nor balances one drawn to a side.
        assert.ok(!found.some((f) => /#ghost/.test(f.box)), `a centred glyph beside a part at opacity 0 passes (${JSON.stringify(found)})`);
        const hid = found.filter((f) => /#hid/.test(f.box));
        assert.ok(hid.length === 1 && hid[0].drawn && hid[0].drawn[0] < -2.4, `a glyph drawn to a side is caught, though a part at opacity 0 balances it (${JSON.stringify(found)})`);
        const others = found.filter((f) => !/#bad|#hid/.test(f.box));
        assert.deepStrictEqual(others, [], `the navbar and the kit's buttons are centred (${JSON.stringify(others)})`);
        // Tiles fit their icon (4.285.0; the owner, 11-16: "the background border … customized so it fits the icon
        // better"): the drawn glyph fills 40 % of its tile or more, centred, and the tile has no outer border.
        const tiles = await p.evaluate(`[...document.querySelectorAll('#tiles .ovk-tile, #tiles .ovk-heading-icon')].map((t) => { const s = t.querySelector('svg'); const r = s.getBoundingClientRect(), b = t.getBoundingClientRect(); const g = s.getBBox(); const k = r.width / s.viewBox.baseVal.width;
            return { fill: Math.round(Math.max(g.width, g.height) * k / b.width * 100), dx: Math.round(((r.left + r.width / 2) - (b.left + b.width / 2)) * 10) / 10, border: getComputedStyle(t).borderTopWidth }; })`);
        assert.ok(tiles.length === 4 && tiles.every((t) => t.fill >= 40 && Math.abs(t.dx) <= 1.5 && t.border === '0px'), `every tile fits its icon (${JSON.stringify(tiles)})`);
        // The menu, open.
        await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })), 1');
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.ovs-tab')")));
        found = (await check()).filter((f) => !/#bad|#hid/.test(f.box));
        assert.deepStrictEqual(found, [], `the open menu's icons are centred (${JSON.stringify(found)})`);
        console.log('icon-center-chrome: a planted offset is caught, a centred icon passes; the navbar, the open menu and the kit\'s buttons are centred');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
