'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's You → Alerts on a computer (12-12, the owner's desktop shot: "improve desktop bad sizing and padding etc
// weird card outline"). In a real headless Chrome at 1280 × 860, signed in, 40 alerts and Actor's invitation:
// - your row and the invitation sit side by side across the whole width (they took half of it, nothing beside them);
// - the invitation's name shows whole ("Your own AI" was cut to "Your": its words kept grid places in a flex row);
// - the list's sticky tools are on the menu's own colour, not a second grey band;
// - the swipe hint (a finger's lesson) does not slide a row aside under a mouse.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-alerts-desktop-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const SITES = ['live', 'chat', 'community', 'video', 'pics', 'download', 'design', 'games', 'space', 'codes']
    .map((id) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), url: `https://openvibe.${id}/`, icon: id, group: 'play' }));
const FRAME = { nav: SITES, groups: [{ id: 'play', name: 'Play' }], soon: [], footer: {} };
const NOTES = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, type: 'follow', title: `Person ${i + 1} followed you`, body: 'Say hello back.',
    url: `https://openvibe.live/p${i + 1}`, is_read: i > 5, created_at: new Date(Date.now() - i * 600e3).toISOString(), service: 'live' }));

const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Alerts</title><link rel="icon" href="data:,">
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, headers: new Headers({ 'content-type': 'application/json' }) });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u);
    if (s.startsWith('https://openvibe.network/api/frame?')) return J(${JSON.stringify(FRAME)});
    if (s.includes('/api/notifications/unread-count')) return J({ count: 6 });
    if (s.includes('/api/notifications/unread-by-tab')) return J({ tabs: {} });
    if (s.includes('/api/notifications?')) { const q = new URL(s).searchParams; const off = Number(q.get('offset') || 0), lim = Number(q.get('limit') || 20);
      const all = ${JSON.stringify(NOTES)}; return J({ notifications: all.slice(off, off + lim), total: all.length, has_more: off + lim < all.length }); }
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div><main style="height:2000px">Page</main>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} OpenVibeNavbar.init({ service: 'site', user: { id: 'u1', username: 'ada', display_name: 'Ada' }, token: 'tok-1', links: [], countViews: false }); });</script>
</body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page());
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-alerts-desk-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    let failed = 0;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 860, block: ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'] });
        await p.goto(`${base}/`, { maxMs: 6000 });
        await until(p, "!!document.getElementById('openvibe-burger') || !!document.getElementById('openvibe-search-btn')");
        await p.evaluate("(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn')).click(), true");
        assert.ok(await until(p, "!!document.querySelector('.ovs.is-open [data-tab=\"you\"]')"), 'the menu opened');
        await p.evaluate("document.querySelector('.ovs [data-tab=\"you\"]').click(), true");
        assert.ok(await until(p, "!!document.querySelector('.ovh-tab[data-tab=\"notifications\"]')"), 'You, with its tabs');
        await p.evaluate("document.querySelector('.ovh-tab[data-tab=\"notifications\"]').click(), true");
        assert.ok(await until(p, "document.querySelectorAll('.ovs.is-open .openvibe-notif-item').length >= 10"), 'the list is drawn');
        // The swipe hint waits 1.1 s and slides for 1.3 s: look across that whole time.
        const swiped = await p.evaluate(`new Promise((ok) => { let seen = false; const end = Date.now() + 2800; (function look() { if (document.querySelector('.ovs.is-open .openvibe-notif-item[data-swipe]')) seen = true; if (Date.now() > end) ok(seen); else requestAnimationFrame(look); })(); })`);
        const shape = await p.evaluate(`(() => {
            const top = document.querySelector('.ovs.is-open .ovh-top').getBoundingClientRect();
            const me = document.querySelector('.ovs.is-open .ovh-me').getBoundingClientRect();
            const inv = document.querySelector('.ovs.is-open .ovh-notice .ovh-actor').getBoundingClientRect();
            const name = document.querySelector('.ovs.is-open .ovh-notice .ovh-actor-txt b');
            const panel = getComputedStyle(document.querySelector('.ovs.is-open .ovs-panel')).backgroundColor;
            const tools = getComputedStyle(document.querySelector('.ovs.is-open .openvibe-nv-tools')).backgroundColor;
            return { sideBySide: Math.abs(me.top - inv.top) < 4 && inv.left > me.right, span: Math.round((inv.right - me.left) / top.width * 100),
                name: name.textContent, nameWhole: name.scrollWidth <= name.clientWidth + 1, toolsOnPanel: tools === panel, wide: document.documentElement.scrollWidth <= innerWidth };
        })()`);
        assert.ok(shape.sideBySide, `your row and the invitation side by side (${JSON.stringify(shape)})`);
        assert.ok(shape.span >= 97, `across the whole width (${shape.span}%)`);
        assert.deepStrictEqual([shape.name, shape.nameWhole], ['Your own AI', true], 'the invitation\'s name whole');
        assert.ok(shape.toolsOnPanel, 'the tools on the menu\'s own colour');
        assert.ok(shape.wide, 'no sideways scroll');
        assert.strictEqual(swiped, false, 'no swipe hint under a mouse');
        console.log('  ok  1280: side by side, the name whole, one colour, no swipe hint under a mouse');
    } catch (e) { failed++; console.log(`  FAIL ${e && e.stack}`); }
    await browser.close();
    server.close();
    if (failed) process.exit(1);
    console.log('menu-alerts-desktop-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
