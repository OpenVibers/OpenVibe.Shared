'use strict';
const serveCss = require('./helpers/serve-css');
// Icons are centred in their boxes, everywhere the OpenVibe Frame draws one (4.284.0; the owner, 11-16: "still offset icons
// in some places. You really need to fix this forever and across all sites"). scripts/icon-center.js finds a framed box
// whose only content is one icon and measures the icon's centre (and where its glyph is drawn) against the box's. Here:
//   it catches a planted offset (padding on one side) and passes a centred one;
//   the navbar, the open menu and the kit's icon buttons have none, at a phone's width.
// Real headless Chrome; skipped without it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { offsetIcons } = require('../scripts/icon-center');
const { STILL_JS } = require('./helpers/shared-icon-alignment');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('icon-center-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const kit = require('../kit');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Icons</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css">
<style>.box{display:inline-grid;place-items:center;width:44px;height:44px;border-radius:12px;background:#223;border:0;color:#fff;margin:8px}.box svg{width:20px;height:20px}#bad{padding-left:10px}</style></head>
<body><div id="navbar-mount"></div><main class="ov-base">
<button class="box" id="good" aria-label="Good"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></button>
<button class="box" id="bad" aria-label="Bad"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg></button>
<button class="box" id="ghost" aria-label="Ghost"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6" fill="currentColor"/><rect x="0" y="-30" width="24" height="10" opacity="0"/></svg></button>
<button class="box" id="aside" aria-label="Aside"><svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="4" fill="currentColor"/><rect x="14" y="4" width="10" height="16" opacity="0"/></svg></button>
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
        // An icon is measured at rest: the open menu's close mark slides into place (its tile up 6.3 px, the button to its
        // corner), and measured in that motion it reads as drawn low (01-01, CI at 34931806: drawn [0, 7]).
        const check = async () => { await p.evaluate(STILL_JS, 30000); return p.evaluate(`(${offsetIcons.toString()})({ limit: 1.5 })`); };
        let found = await check();
        const planted = found.filter((f) => /#bad/.test(f.box));
        assert.strictEqual(planted.length, 1, `the planted offset is caught (${JSON.stringify(found)})`);
        assert.ok(planted[0].dx > 1.5, `by its offset, past the limit (${planted[0].dx})`);
        assert.ok(!found.some((f) => /#good/.test(f.box)), 'a centred icon passes');
        // 01-01 (the menu's close mark keeps its faded cards in its drawing): a shape nobody sees does not move the glyph,
        // and one drawn off-centre beside a hidden shape is still caught.
        assert.ok(!found.some((f) => /#ghost/.test(f.box)), `a centred icon with a hidden shape beside it passes (${JSON.stringify(found)})`);
        const aside = found.filter((f) => /#aside/.test(f.box));
        assert.ok(aside.length === 1 && aside[0].drawn[0] < -1.5 * 1.6, `an icon drawn off-centre beside a hidden shape is caught (${JSON.stringify(found)})`);
        const others = found.filter((f) => !/#bad|#aside/.test(f.box));
        assert.deepStrictEqual(others, [], `the navbar and the kit's buttons are centred (${JSON.stringify(others)})`);
        // Tiles fit their icon (4.285.0; the owner, 11-16: "the background border … customized so it fits the icon
        // better"): the drawn glyph fills 40 % of its tile or more, centred, and the tile has no outer border.
        const tiles = await p.evaluate(`[...document.querySelectorAll('#tiles .ovk-tile, #tiles .ovk-heading-icon')].map((t) => { const s = t.querySelector('svg'); const r = s.getBoundingClientRect(), b = t.getBoundingClientRect(); const g = s.getBBox(); const k = r.width / s.viewBox.baseVal.width;
            return { fill: Math.round(Math.max(g.width, g.height) * k / b.width * 100), dx: Math.round(((r.left + r.width / 2) - (b.left + b.width / 2)) * 10) / 10, border: getComputedStyle(t).borderTopWidth }; })`);
        assert.ok(tiles.length === 4 && tiles.every((t) => t.fill >= 40 && Math.abs(t.dx) <= 1.5 && t.border === '0px'), `every tile fits its icon (${JSON.stringify(tiles)})`);
        // last-stroke: when the shape beside a straight stroke fades out, the stroke alone is the glyph. Its box is a line
        // (one dimension zero), and it still says where the glyph is drawn: a stroke at x=5 (or y=5) of 24 is −5.8 px off
        // centre at 20 px whether its circle shows or not; one at x=12 is centred throughout.
        await p.evaluate(`(() => { const m = document.createElement('p'); m.id = 'strokes';
            const one = (id, d, cx, cy) => '<button class="box" id="' + id + '" aria-label="' + id + '"><svg viewBox="0 0 24 24"><path d="' + d + '" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="' + cx + '" cy="' + cy + '" r="3" fill="currentColor"/></svg></button>';
            m.innerHTML = one('vstroke', 'M5 4L5 20', 5, 12) + one('hstroke', 'M4 5L20 5', 12, 5) + one('cstroke', 'M12 4L12 20', 12, 12);
            document.querySelector('main').appendChild(m); return 1; })()`);
        for (const opacity of ['1', '0', '1']) {
            await p.evaluate(`document.querySelectorAll('#strokes circle').forEach((c) => c.setAttribute('opacity', '${opacity}')), 1`);
            const strokes = (await check()).filter((f) => /stroke/.test(f.box));
            const v = strokes.filter((f) => /#vstroke/.test(f.box)), hz = strokes.filter((f) => /#hstroke/.test(f.box));
            assert.ok(v.length === 1 && v[0].drawn && Math.abs(v[0].drawn[0] + 5.8) <= 0.1, `a vertical stroke at x=5 is drawn −5.8 px off, circle at opacity ${opacity} (${JSON.stringify(strokes)})`);
            assert.ok(hz.length === 1 && hz[0].drawn && Math.abs(hz[0].drawn[1] + 5.8) <= 0.1, `a horizontal stroke at y=5 is drawn −5.8 px off, circle at opacity ${opacity} (${JSON.stringify(strokes)})`);
            assert.ok(!strokes.some((f) => /#cstroke/.test(f.box)), `a stroke at x=12 is centred, circle at opacity ${opacity} (${JSON.stringify(strokes)})`);
        }
        await p.evaluate("document.getElementById('strokes').remove(), 1");
        // The menu, open.
        await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })), 1');
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('.ovs-tab')")));
        // The close mark is made by motion (navbar.css: its front tile moves up 6.3 px over .42 s, the cards fade): measured
        // while it moves, the X still reads 6.3 px low. Its centre is where it comes to rest, so the check waits for the
        // motion that ends (not a looping one) to end.
        await p.evaluate(`Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity && a.effect.target && a.effect.target.closest && a.effect.target.closest('.ovs-orb')).map((a) => a.finished.catch(() => null))).then(() => 1)`);
        found = (await check()).filter((f) => !/#bad|#aside/.test(f.box));
        assert.deepStrictEqual(found, [], `the open menu's icons are centred (${JSON.stringify(found)})`);
        console.log('icon-center-chrome: a planted offset is caught, a centred icon passes; the navbar, the open menu and the kit\'s buttons are centred');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
