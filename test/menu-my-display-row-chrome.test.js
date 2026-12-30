'use strict';
// The menu's My tab (the owner, 12-27): the "Display and theme" row stands in line with the rows above it: the same left
// edge, icon size, words, height and gap, and its fold arrow under their locks. Signed out it follows the locked places;
// signed in, where the home screen is not there, it follows "Jump back in". Measured at 390 and 1280 px, each edge within
// 1 px. A real headless Chrome; skipped without Chrome.
const serveCss = require('./helpers/serve-css');
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-my-display-row-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const FRAME = { nav: [{ id: 'chat', name: 'Chat', url: 'https://openvibe.chat/', icon: 'chat', group: 'talk' }], groups: [{ id: 'talk', name: 'Talk' }], soon: [], footer: {} };
const now = Date.now();
const HISTORY = { items: [
    { id: 1, type: 'page', title: 'Late night synth jam', url: 'https://openvibe.live/kim', service: 'live', updated_at: new Date(now - 6e5).toISOString() },
    { id: 2, type: 'page', title: 'Pixel art basics', url: 'https://openvibe.chat/art', service: 'chat', updated_at: new Date(now - 36e5).toISOString() },
], services: [] };
const PAGE = (user) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My</title><link rel="icon" href="data:,">
<script>
  const realFetch = window.fetch;
  const json = (body) => Promise.resolve({ ok: true, status: 200, json: async () => body });
  window.fetch = (u, o) => { const s = String(u);
    if (s.startsWith('https://openvibe.network/api/frame?')) return json(${JSON.stringify(FRAME)});
    if (s.startsWith('https://openvibe.network/api/history?limit=')) return json(${JSON.stringify(HISTORY)});
    return s.startsWith('https://') ? Promise.resolve({ ok: false, status: 404, json: async () => ({}) }) : realFetch(u, o); };
</script>
<script src="/shared/theme-loader.js"></script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: ${JSON.stringify(user)}, token: ${user ? "'tok'" : 'null'}, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u.pathname);
    if (m) {
        // Signed in, My shows this row only where the home screen is not there: the run leaves it out.
        const noHome = /\/in$/.test(new URL(req.headers.referer || 'http://x/').pathname) && m[1] === 'ov-home.js';
        if (noHome || !fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(PAGE(u.pathname === '/in' ? { id: 1, username: 'kim', display_name: 'Kim' } : null));
});

// Each row: its box, its icon, where its words begin, and the centre of what sits at its right end (a lock, the arrow).
const MEASURE = `(() => {
    const box = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, width: b.width, height: b.height, mid: b.left + b.width / 2 }; };
    const rows = [...document.querySelectorAll('.ovs-list > .ovs-item[data-sec="' + window.__ovSec + '"] > a')].map((a) => ({ row: box(a), icon: box(a.querySelector('.ovs-ic')), words: box(a.querySelector('.ovs-title')).left, lock: a.querySelector('.ovs-lock') ? box(a.querySelector('.ovs-lock')).mid : null }));
    const d = document.querySelector('.ovs-list > .ovs-displayrow a.ovnav-disp-row');
    const disp = d && { row: box(d), icon: box(d.querySelector('.ovnav-disp-ic')), words: box(d.querySelector('b')).left, arrow: box(d.querySelector(':scope > svg:last-child')).mid };
    return { rows, disp, scroll: document.documentElement.scrollWidth, vw: innerWidth };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-mydisp-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a} vs ${b}`);
    try {
        for (const [who, sec, label] of [['/', 'locked', 'signed out'], ['/in', 'back', 'signed in']]) for (const width of [390, 1280]) {
            const at = `${label}, ${width} px`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 1000 });
            await p.goto(`${base}${who}`, { maxMs: 6000 });
            assert.ok(await until(p, `!!(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn'))`), `${at}: the menu button is there`);
            await p.evaluate(`(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn')).click(), true`);
            assert.ok(await until(p, `!!document.querySelector('.ovs.is-open')`), `${at}: the menu opened`);
            await p.evaluate(`window.__ovSec = ${JSON.stringify(sec)}; (() => { const t = document.querySelector('.ovs [data-tab="you"]'); if (t) t.click(); return true; })()`);
            assert.ok(await until(p, `!!document.querySelector('.ovs-list > .ovs-displayrow a.ovnav-disp-row') && document.querySelectorAll('.ovs-list > .ovs-item[data-sec="${sec}"] > a').length >= 2`), `${at}: My draws its rows and Display and theme`);
            await wait(400);   // the list's arrival motion settles
            const m = await p.evaluate(MEASURE);
            const top = m.rows[0], d = m.disp;
            // The rows above agree with each other, so they are the line to stand in.
            m.rows.forEach((r) => { near(r.row.left, top.row.left, `${at}: the rows above share a left edge`); near(r.icon.left, top.icon.left, `${at}: and an icon edge`); });
            near(d.row.left, top.row.left, `${at}: Display and theme begins where the rows above begin`);
            near(d.row.right, top.row.right, `${at}: and ends where they end`);
            near(d.icon.left, top.icon.left, `${at}: its icon begins at their icons`);
            near(d.icon.width, top.icon.width, `${at}: its icon is as wide as theirs`);
            near(d.icon.height, top.icon.height, `${at}: its icon is as tall as theirs`);
            near(d.words - d.icon.right, top.words - top.icon.right, `${at}: the same gap between icon and words`);
            near(d.words, top.words, `${at}: its words begin at theirs`);
            near(d.row.height, top.row.height, `${at}: it is as tall as the rows above`);
            assert.ok(d.row.height >= 44, `${at}: a finger tall (${d.row.height})`);
            // The fold arrow sits where a row's lock sits: 10 px in from the right and a 28 px box (signed out, the locks).
            near(d.arrow, d.row.right - 24, `${at}: the fold arrow at a lock's place`);
            if (top.lock != null) near(d.arrow, top.lock, `${at}: the fold arrow under their locks`);
            assert.strictEqual(m.scroll, m.vw, `${at}: no sideways scroll`);
            await p.close();
        }
        console.log('menu-my-display-row-chrome: Display and theme stands in line with the rows above it, signed out and in, at 390 and 1280 px');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
