'use strict';
// Task W (the owner, 12-17 00:52: "if this is open [the menu panel] then you can't see dropdown menu areas"): in a
// real headless Chrome at 1280, with the anchored menu panel open from the bar's search button, opening the bar's More
// dropdown shows it above the panel's scrim and every entry is hit-testable and clickable (elementFromPoint).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-dropdown-above-panel-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const FRAME = { nav: [{ id: 'chat', name: 'Chat', url: 'https://openvibe.chat/', icon: 'chat', group: 'talk' }], groups: [{ id: 'talk', name: 'Talk' }], soon: [], footer: {} };
const LINKS = [
    { id: 'chat', label: 'Chat', href: '/chat', icon: 'fa-comments' },
    { id: 'tasks', label: 'Tasks', href: '/tasks', icon: 'fa-list-check' },
    { id: 'run', label: 'Run locally', href: '/run', icon: 'fa-code', more: true },
    { id: 'docs', label: 'Docs', href: '/docs', icon: 'fa-book', more: true },
    // Since 4.463.0 a site's More links sit in the bar while they fit: enough long ones that More is there.
    ...Array.from({ length: 4 }, (_, i) => ({ id: `extra${i}`, label: `Another place with a long name ${i + 1}`, href: `/extra/${i}`, icon: 'fa-circle', more: true })),
];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body style="margin:0">
<div id="navbar-mount"></div>
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b) });
  window.fetch = (u) => { const s = String(u); if (s.includes('/api/frame?')) return J(${JSON.stringify(FRAME)}); return J({}, false, 404); };
</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'codes', auth: 'external', apiBase: 'https://openvibe.network', user: { id: 'u1', username: 'ada', display_name: 'Ada' }, token: 't', presence: false, dock: false, notifications: false, countViews: false, links: ${JSON.stringify(LINKS)} });</script>
<main style="padding:20px"><button id="after">After</button></main></body></html>`;
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) {
            res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' });
            return res.end(fs.readFileSync(f));
        }
        res.writeHead(404); return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ddpanel-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await p.goto(`${base}/`, { maxMs: 8000 });
        assert.ok(await until(p, "!!document.getElementById('openvibe-avatar-btn')"), 'the bar has the account picture');
        await p.evaluate("document.getElementById('openvibe-avatar-btn').click(), true");
        assert.ok(await until(p, "!!document.querySelector('.ovs.is-open.ovs-anchored .ovs-panel')"), 'the menu panel opens anchored under the bar');
        await wait(450);
        const more = await p.evaluate("(() => { const a = document.querySelector('.ovnav-dd > a'); const r = a.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()");
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: more.x, y: more.y });
        assert.ok(await until(p, "(() => { const m = document.querySelector('.ovnav-dd .ovnav-dd-menu'); return !!m && getComputedStyle(m).display !== 'none'; })()", 3000), 'hovering More shows its dropdown over the open panel');
        const hit = await p.evaluate(`(() => {
            const a = document.querySelector('.ovnav-dd .ovnav-dd-menu a');
            const r = a.getBoundingClientRect();
            const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
            const top = document.elementFromPoint(x, y);
            window.__clicked = null;
            a.addEventListener('click', (e) => { e.preventDefault(); window.__clicked = a.textContent.trim(); }, { once: true });
            return { x, y, inMenu: !!top && !!top.closest('.ovnav-dd-menu'), tag: top && top.tagName, text: top && top.textContent.trim() };
        })()`);
        assert.strictEqual(hit.inMenu, true, `the dropdown entry is on top at its centre (${JSON.stringify(hit)})`);
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: hit.x, y: hit.y, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hit.x, y: hit.y, button: 'left', clickCount: 1 });
        assert.ok(await until(p, "!!window.__clicked", 2000), 'the dropdown entry receives the click');
        assert.strictEqual(await p.evaluate('window.__clicked'), 'Run locally');
        console.log('menu-dropdown-above-panel-chrome: the bar dropdown draws above the open menu panel and clicks work');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
