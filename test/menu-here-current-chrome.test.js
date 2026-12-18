'use strict';
const serveCss = require('./helpers/serve-css');
// The menu marks the page you are on (owner, 11-08, on openvibe.chat/messages: "highlight based on page"): in "On <site>",
// the link whose path is this page's, or the longest one this page sits under, wears is-here and aria-current; "/" only
// on the home itself. And on a phone the orb opens a menu, not a search: the field is not focused, so the keyboard does
// not come up over the menu (it still is on a computer, and when the menu opens with "/"). A real headless Chrome;
// skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-here-current-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const FRAME = { nav: [{ id: 'chat', name: 'Chat', url: 'https://openvibe.chat/', icon: 'chat', group: 'talk' }], groups: [{ id: 'talk', name: 'Talk' }], soon: [], footer: {} };
const LINKS = [{ label: 'Vibe', href: '/' }, { label: 'Global chat', href: '/global' }, { label: 'Messages', href: '/messages' }, { label: 'Message settings', href: '/messages/settings' }, { label: 'Elsewhere', href: 'https://example.test/messages/abc' }];
// Actor's pages (12-12, the owner's shot of "Pages on openvibe.actor", "bad alignment": nine wore a person).
const ACTOR = ['Your tasks', 'Agents', 'Settings', 'Your agents', 'Memory', 'Connections', 'Skills', 'Compare', 'What you spent']
    .map((label) => ({ label, href: `/${label.toLowerCase().replace(/\s+/g, '-')}` }));
const PAGE_OF = (links) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Here</title><link rel="icon" href="data:,">
<script>
  const realFetch = window.fetch;
  window.fetch = (u, o) => (String(u).startsWith('https://openvibe.network/api/frame?') ? Promise.resolve({ ok: true, json: async () => (${JSON.stringify(FRAME)}) }) : String(u).startsWith('https://') ? Promise.resolve({ ok: false, status: 404, json: async () => ({}) }) : realFetch(u, o));
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, links: ${JSON.stringify(links)}, countViews: false, notifications: false }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    // Network's own links (4.261.0): its home named "Network" and Link with an icon the menu's set does not have.
    const NET = [{ label: 'Network', href: '/' }, { label: 'Link', href: 'https://openvibe.link/', icon: 'fa-desktop' }, { label: 'Wallet', href: '/wallet' }];
    // Live's own links (4.262.0): icons the menu's set does not have (fa-film, fa-comment) and one nobody knows.
    const LIVE = [{ label: 'Home', href: '/', icon: 'fa-house' }, { label: 'Content', href: '/content', icon: 'fa-film' }, { label: 'Chat', href: '/chat', icon: 'fa-comment' }, { label: 'Zzq', href: '/zzq', icon: 'fa-nothing-like-this' }];
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE_OF(u.searchParams.has('actor') ? ACTOR : u.searchParams.has('live') ? LIVE : u.searchParams.has('net') ? NET : u.searchParams.has('nohome') ? LINKS.filter((l) => l.href !== '/') : LINKS));
});
const HERE = `[...document.querySelectorAll('.ovs-links .ovs-link')].filter((a) => a.classList.contains('is-here') || a.getAttribute('aria-current')).map((a) => a.textContent + ':' + a.getAttribute('aria-current'))`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-here-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    const openWith = async (p, how) => {
        if (how === 'button') await p.evaluate(`(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn')).click(), true`);
        else await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true })), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open .ovs-links')`), 'the menu opened with this site\'s links');
        await wait(120);
    };
    const visit = async (p, where) => {
        await p.goto(`${base}${where}`, { maxMs: 5000 });
        assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the phone menu button is there');
        await openWith(p, 'button');
        return p.evaluate(HERE);
    };
    try {
        const context = await browser.newContext();
        const blocked = ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'];
        // A page under Messages, on a phone, opened from the orb.
        const p = await h.openPage(browser, context, { width: 390, height: 844, block: blocked });
        assert.deepStrictEqual(await visit(p, '/messages/abc'), ['Messages:page'], 'the longest link this page sits under; not Vibe ("/"), not another site');
        assert.notStrictEqual(await p.evaluate(`!!(document.activeElement && document.activeElement.classList.contains('ovs-input'))`), true, 'on a phone the field is not focused (no keyboard over the menu)');
        assert.strictEqual(await p.evaluate(`!!(document.activeElement && document.activeElement.closest('.ovs'))`), true, 'focus is inside the menu');
        // An exact match wins over a shorter one; the home marks "/" only on itself; a page with no link marks none.
        assert.deepStrictEqual(await visit(p, '/messages/settings'), ['Message settings:page'], 'the exact page');
        assert.deepStrictEqual(await visit(p, '/'), ['Vibe:page'], 'the home');
        assert.deepStrictEqual(await visit(p, '/nowhere'), [], 'a page with no link of its own marks none');
        // A site whose links never name its home (Exchange, 11-09) gets Home first, and the home page wears it.
        assert.deepStrictEqual(await visit(p, '/?nohome=1'), ['Home:page'], 'Home is added and marked on the home');
        assert.strictEqual(await p.evaluate(`(document.querySelector('.ovs-links .ovs-link') || {}).textContent`), 'Home', 'Home leads the list');
        assert.deepStrictEqual(await visit(p, '/messages?nohome=1'), ['Messages:page'], 'elsewhere Home is not marked');
        assert.strictEqual(await p.evaluate(`[...document.querySelectorAll('.ovs-links .ovs-link')].filter((a) => a.textContent === 'Home').length`), 1, 'one Home');
        assert.strictEqual(await (async () => { await visit(p, '/'); return p.evaluate(`[...document.querySelectorAll('.ovs-links .ovs-link')].filter((a) => a.textContent === 'Home').length`); })(), 0, 'a site that names its home gets no second one');

        // Every page row wears an icon, never the arrow (4.261.0; the owner's shot of "Pages on Network": Network and Link
        // had the chevron): Network its own, Link the nearest of fa-desktop.
        await visit(p, '/wallet?net=1');
        const marks = await p.evaluate(`[...document.querySelectorAll('.ovs-links .ovs-link')].map((a) => [a.textContent, (a.querySelector('svg') || {}).innerHTML || ''])`);
        const net = marks.find(([n]) => n === 'Network'), link = marks.find(([n]) => n === 'Link'), wallet = marks.find(([n]) => n === 'Wallet');
        assert.ok(net && link && wallet, JSON.stringify(marks.map(([n]) => n)));
        assert.ok(net[1] && link[1] && net[1] !== link[1] && link[1] !== wallet[1], 'Network, Link and Wallet each draw their own icon');
        // What a page is comes before whose it is: Actor's nine pages draw nine different icons (a gear, a robot, memory …).
        await visit(p, '/settings?actor=1');
        const act = await p.evaluate(`[...document.querySelectorAll('.ovs-links .ovs-link')].filter((a) => a.textContent !== 'Home').map((a) => [a.textContent, (a.querySelector('svg') || {}).innerHTML || ''])`);
        // Agents and Your agents are both agents (the same robot); the seven others each their own, none the site's mark.
        const kinds = new Set(act.filter(([n]) => n !== 'Your agents').map(([, d]) => d));
        assert.strictEqual(kinds.size, act.length - 1, `each kind of page has its own icon (${JSON.stringify(act.map(([n, d]) => [n, d.slice(0, 30)]))})`);
        await visit(p, '/content?live=1');
        const live = await p.evaluate(`[...document.querySelectorAll('.ovs-links .ovs-link')].map((a) => [a.textContent, (a.querySelector('svg') || {}).innerHTML || ''])`);
        const arrow = (live.find(([n]) => n === 'Home') || [])[1];
        assert.ok(['Content', 'Chat', 'Zzq'].every((n) => { const row = live.find(([m]) => m === n); return row && row[1] && row[1] !== arrow; }) && new Set(live.map(([, d]) => d)).size === live.length,
            `Content (fa-film), Chat (fa-comment) and an unknown icon each draw an icon of their own, never the arrow (${JSON.stringify(live.map(([n, d]) => [n, d.slice(0, 40)]))})`);

        // On a computer the menu is a search: the field is focused.
        const d = await h.openPage(browser, context, { width: 1280, height: 900, block: blocked });
        await d.goto(`${base}/global`, { maxMs: 5000 });
        assert.ok(await until(d, `!!document.querySelector('.openvibe-navbar')`), 'the navbar is up');
        await openWith(d, 'key');
        assert.deepStrictEqual(await d.evaluate(HERE), ['Global chat:page'], 'the same highlight on a computer');
        assert.ok(await until(d, `!!(document.activeElement && document.activeElement.classList.contains('ovs-input'))`, 1500), 'opened from the keyboard, the field is focused');
        // 4.391.0 (the owner, 12-10: "having this open automatically and focus … is annoying"): opened with a click, the
        // menu is to look at: the field is not focused and nothing drops over the page.
        await d.goto(`${base}/global`, { maxMs: 5000 });
        assert.ok(await until(d, `!!document.querySelector('.openvibe-navbar')`), 'the navbar is up again');
        await d.evaluate(`document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })), (document.getElementById('openvibe-search-btn') || document.getElementById('openvibe-burger')).click(), true`);
        assert.ok(await until(d, `!!document.querySelector('.ovs.is-open .ovs-links')`), 'the menu opened from a click');
        assert.ok(await until(d, `!!(document.activeElement && document.activeElement.closest('.ovs') && !document.activeElement.classList.contains('ovs-input'))`, 1500), 'opened with a click, focus rests in the menu (the panel or its close orb), not on the field');
        assert.ok(await d.evaluate(`!document.querySelector('.ovs-recent:not([hidden])')`), 'and no suggestions drop over the page');
        console.log('menu-here-current-chrome: ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
