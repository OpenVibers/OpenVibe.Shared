'use strict';
const serveCss = require('./helpers/serve-css');
// Every open site of the network, in the Frame's groups, most used first within each: Network's /api/frame sends 40
// entries (the navbar used to keep 12, so 28 sites were missing from the menu, owner 2026-10-17). Since 4.23.0 they are
// the OpenVibe menu's Sites tab (search.js: the launcher and search became one menu, the owner 2026-10-28), opened by
// the magnifier or the drawer's "All sites". Runs in a real headless Chrome (skipped without Chrome or with
// OV_SKIP_BROWSER=1), with the Frame answer served through a stubbed fetch.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('navbar-launcher: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const GROUPS = [{ id: 'watch', name: 'Watch & stream' }, { id: 'talk', name: 'Talk & learn' }, { id: 'you', name: 'Your OpenVibe' }];
const site = (id, name, group, url = `https://openvibe.${id}/`) => ({ id, name, url, icon: id, tagline: `${name} things.`, group });
const nav = [site('live', 'Live', 'watch'), site('chat', 'Chat', 'talk'), site('here', 'Here', 'talk', 'https://127.0.0.1/'),
    site('network', 'Network', 'you'), site('mystery', 'Mystery', 'brand-new-group')];
for (let i = 0; i < 15; i++) nav.push(site(`w${i}`, `Watch ${i}`, 'watch'));   // 20 entries: more than the old cut of 12
nav.push({ id: 'pics', name: 'Pics', url: 'https://openvibe.pics/', icon: 'pics', tagline: 'Share pictures', group: 'watch', of: 'media-hub' });
const FRAME = { nav, groups: GROUPS, soon: [], footer: {} };

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Launcher</title><link rel="icon" href="data:,">
<script>
  const realFetch = window.fetch;
  window.fetch = (u, o) => (String(u).startsWith('https://openvibe.network/api/frame') ? Promise.resolve({ ok: true, json: async () => (${JSON.stringify(FRAME)}) }) : realFetch(u, o));
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-launcher-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 1280, block: ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'] });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 5000 });
        // The navbar asks for the Frame at render; the launcher paints from what it kept.
        await p.evaluate(`new Promise((r) => { const t = setInterval(() => { if (localStorage.getItem('ov_frame_v2')) { clearInterval(t); r(true); } }, 20); })`);
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        // One menu (4.129.0, the owner 11-07): the burger opens the OpenVibe menu, this site's pages first, Display at its foot.
        await p.evaluate(`document.getElementById('openvibe-burger').click(), true`);
        await p.evaluate(`new Promise((r) => { const t = setInterval(() => { if (document.querySelector('.ovs.is-open .ovs-group')) { clearInterval(t); r(true); } }, 20); })`);
        const first = await p.evaluate(`({ head: document.querySelector('.ovs-list .ovs-group').firstChild.textContent, sec: document.querySelector('.ovs-list .ovs-group').getAttribute('data-sec'), display: !!document.querySelector('.ovs-displayrow .ovnav-display'), expanded: document.getElementById('openvibe-burger').getAttribute('aria-expanded') })`);
        assert.strictEqual(first.sec, 'here', 'from the burger, this site\'s pages lead: ' + first.head);
        // 4.149.0: tabs at the top; Display (theme, text size, motion) is the You tab's.
        assert.strictEqual(first.display, false, 'this site\'s tab is its pages and every site');
        await p.evaluate(`document.querySelector('.ovs-starttabs [data-tab="you"]').click(), true`);
        await wait(150);
        await eventually(async () => assert.strictEqual(await p.evaluate(`!!document.querySelector('.ovs-displayrow .ovnav-display')`), true, 'Display is on the You tab'));
        assert.strictEqual(first.expanded, 'true', 'the burger says the menu is open');
        // The drawer's "All sites" (kept for sites that ask for the legacy drawer) opens All apps in the first door
        // (4.411.0: the Apps took the place of the list of every site): every site of the Frame, the one you are on too.
        await p.evaluate(`document.querySelector('#openvibe-drawer [data-open-launcher]').click(), true`);
        await eventually(async () => assert.ok(await p.evaluate(`(() => { const b = document.querySelector('.ovs.is-open .ovs-appshome .ovh-head-t b'); return !!b && b.textContent.startsWith('All apps'); })()`), 'All apps opened'));
        // 4.415.0: All apps opens on its groups (cards); A–Z is every app in one grid.
        await p.evaluate(`[...document.querySelectorAll('.ovs-appshome .ovh-libbar button')].find((b) => /A–Z/.test(b.textContent)).click(), true`);
        await eventually(async () => assert.ok(await p.evaluate(`document.querySelectorAll('.ovs-appshome .ovh-lib .ovh-grid .ovh-app').length > 0`), 'A–Z shows every app'));
        const all = await p.evaluate(`[...document.querySelectorAll('.ovs-appshome .ovh-lib .ovh-grid .ovh-app .ovh-name')].map((b) => b.textContent.trim())`);
        assert.ok(all.length >= 21, `every site of the Frame (${all.length})`);
        assert.ok(all.includes('Pics') && all.includes('Network'), `a product on its own domain and one in an unknown group are there (${all.join(', ')})`);
        // Back to the first door's home grid; then typing searches.
        await p.evaluate(`(() => { const b = document.querySelector('.ovs-appshome .ovh-back'); if (b) b.click(); return true; })()`);
        await wait(200);
        const read = () => p.evaluate(`(() => { const l = document.querySelector('.ovs-list'); return {
            heads: [...l.querySelectorAll('.ovs-group')].map((e) => e.firstChild.textContent.trim()),
            rows: [...l.querySelectorAll('.ovs-item .ovs-title')].map((t) => t.textContent) } })()`);
        // Typing goes to a site by its name, first.
        await p.evaluate(`(() => { const q = document.querySelector('.ovs-input'); q.value = 'pic'; q.dispatchEvent(new Event('input')); return true; })()`);
        // The list redraws after a short debounce: wait for it (up to 5 s; macOS runners are slower than 500 ms).
        let f = await read();
        for (let i = 0; i < 50 && f.heads[0] !== 'Go to'; i++) { await wait(100); f = await read(); }
        assert.strictEqual(f.heads[0], 'Go to', JSON.stringify(f));
        assert.strictEqual(f.rows[0], 'Pics', 'the site whose name starts so is the first answer');
        console.log('navbar-launcher: all checks passed');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
