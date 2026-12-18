'use strict';
const serveCss = require('./helpers/serve-css');
// Site families (4.364.0; the owner, 2026-12-05, on connect.openvibe.link: its menu listed "Connect" and "All OpenVibe
// sites" and nothing else of Link). In a real headless Chrome, the page loaded as connect.openvibe.link (the name mapped to
// this test's server): the menu's first group is "Pages on Link" with Connect's own page and every other Link page
// (Your machines, Pair, Add a computer, Install, Home on openvibe.link), the page you are on highlighted; typing finds a
// family page. A site outside any family keeps "Pages on <site>" with its own pages only.
// Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('search-family-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const page = (title, links) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main></main><script src="/navbar.js"></script>
<script>
  window.__realFetch = window.fetch;
  window.fetch = async (u, init) => { const url = new URL(String(u), location.href); if (url.port !== location.port) return new Response('{}', { status: 404 }); return window.__realFetch(u, init); };
  OpenVibeNavbar.init({ service: 'x', user: null, links: ${JSON.stringify(links)} });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = String(req.headers.host || '').split(':')[0];
    if (u.pathname === '/') {
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(host === 'connect.openvibe.link' ? page('Connect · OpenVibe.Link', [{ label: 'Connect', href: '/', icon: 'fa-plug' }]) : page('Rooms · OpenVibe.Chat', [{ label: 'Rooms', href: '/rooms' }]));
    }
    const name = u.pathname.slice(1);
    if (/^[a-z-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-family-'));
    const browser = await h.launch({ tmpDir, args: ['--host-resolver-rules=MAP connect.openvibe.link 127.0.0.1,MAP chat.example.test 127.0.0.1'] });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const menu = async (p) => {
        await p.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); 1');
        for (let i = 0; i < 50 && !(await p.evaluate('!!document.querySelector(".ovs.is-open .ovs-input")')); i++) await wait(100);
        await wait(200);
        return p.evaluate(`({ groups: [...document.querySelectorAll('.ovs-group')].map((g) => g.firstChild.textContent),
            links: [...document.querySelectorAll('.ovs-link span')].map((t) => t.textContent),
            here: [...document.querySelectorAll('.ovs-link.is-here span, .ovs-link[aria-current] span')].map((t) => t.textContent) })`);
    };
    try {
        const context = await browser.newContext();
        let p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`http://connect.openvibe.link:${port}/`, { maxMs: 6000 });
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.getElementById("openvibe-search-btn")'), true, 'the bar is up'));
        let v = await menu(p);
        assert.strictEqual(v.groups[0], 'Pages on Link', `the family names the group (${JSON.stringify(v.groups)})`);
        for (const want of ['Connect', 'Your machines', 'Pair a computer', 'Add a computer', 'Install Link']) assert.ok(v.links.includes(want), `${want} is listed (${JSON.stringify(v.links)})`);
        assert.strictEqual(v.links.filter((x) => x === 'Connect').length, 1, 'Connect once: the family does not repeat what the site lists');
        await p.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = 'machin'; i.dispatchEvent(new Event('input')); return 1; })()`);
        await eventually(async () => assert.ok((await p.evaluate(`[...document.querySelectorAll('.ovs-link span, .ovs-row b, .ovs-item b')].map((t) => t.textContent)`)).some((t) => /Your machines/.test(t)), 'typing finds a family page'));
        await p.close();
        p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`http://chat.example.test:${port}/`, { maxMs: 6000 });
        await eventually(async () => assert.strictEqual(await p.evaluate('!!document.getElementById("openvibe-search-btn")'), true));
        v = await menu(p);
        assert.ok(!v.links.includes('Your machines') && v.links.includes('Rooms'), `outside a family: its own pages only (${JSON.stringify(v.links)})`);
        console.log('search-family-chrome: on connect.openvibe.link the menu is "Pages on Link" with every Link page, Connect once, typing finds them; other sites keep their own: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
