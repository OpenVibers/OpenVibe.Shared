'use strict';
const serveCss = require('./helpers/serve-css');
// The bar holds still (plan §AB.30; the owner: "loads multiple times and then jumps around … the logo will glitch"). In a
// real headless Chrome: telling the navbar the same person again keeps the very same bar element (nothing redrawn,
// nothing jumps); a real change (another person) draws a new bar but moves the mark ov-mark.js already drew into it, so
// its entrance never plays again; a link on this site under the pointer is prefetched once, a sign-out link never.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-steady-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Steady</title><link rel="icon" href="data:,">
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b });
  const realFetch = window.fetch;
  window.fetch = (u, o) => { const s = String(u); if (s.startsWith('https://')) return J({}, false, 404); return realFetch(u, o); };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<main style="padding:20px"><a id="near" href="/next">Next page</a> <a id="out" href="/logout">Sign out</a></main>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} window.__ada = { id: 'u1', username: 'ada', display_name: 'Ada', subject: 'usr_00000000000000000000000001', identity_version: 1 }; OpenVibeNavbar.init({ service: 'site', user: window.__ada, token: 'tok-1', links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false }); });</script>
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
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-steady-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(60); } };
    const check = async (width, id) => {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width, height: 800, block: ['*openvibe.tools*', '*openvibe.media*', '*jsdelivr*'] });
        const theme = BUILTIN_THEMES.find(t => t.id === id);
        try {
            await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `
                const apply = () => {
                    document.documentElement.dataset.theme = ${JSON.stringify(id)};
                    for (const [k, v] of Object.entries(${JSON.stringify(theme.variables)})) document.documentElement.style.setProperty(k, v);
                };
                if (document.documentElement) apply(); else addEventListener('DOMContentLoaded', apply, { once: true });
            ` });
            await p.goto(`${base}/`, { maxMs: 6000 });
            assert.equal(await p.evaluate('document.documentElement.dataset.theme'), id);
            await until(p, "!!document.querySelector('#openvibe-navbar-styles')?.sheet && !!document.querySelector('.openvibe-navbar-brand .ov-mark[data-ov] svg')", 'the styled bar with its drawn mark');
            await p.evaluate("window.__bar = document.querySelector('.openvibe-navbar'); window.__mark = document.querySelector('.openvibe-navbar-brand .ov-mark'); true");
            // The same person again: the same bar.
            await p.evaluate("OpenVibeNavbar.setUser({ ...window.__ada }, 'tok-1'); true");
            // A redraw would happen at once (render is synchronous): the same element, still, after the call returns.
            assert.strictEqual(await p.evaluate("document.querySelector('.openvibe-navbar') === window.__bar"), true, 'the same person: the bar is not drawn again');
            const myLabel = "document.querySelector('#openvibe-user-dropdown .info .name')";
            const meLink = await p.evaluate(`${myLabel}.getAttribute('href')`);
            await p.evaluate("document.dispatchEvent(new CustomEvent('ov:username-changed', { detail: { subject_id: window.__ada.subject, username: 'ada', display_name: 'aDA', identity_version: 2 } })); true");
            assert.strictEqual(await p.evaluate(`${myLabel}.textContent`), 'aDA', 'case-only edits repaint the active account name');
            assert.strictEqual(await p.evaluate(`${myLabel}.getAttribute('href')`), meLink, 'a case-only edit preserves the profile link');
            await p.evaluate("OpenVibeNavbar.setUser({ ...window.__ada }, 'tok-1'); true");
            assert.strictEqual(await p.evaluate(`${myLabel}.textContent`), 'aDA', 'a delayed older session cannot revert the spelling');
            const setOther = (display) => p.evaluate(`localStorage.setItem('openvibe_accounts', JSON.stringify([{ id: 'u3', username: 'other', display_name: ${JSON.stringify(display)} }])); OpenVibeNavbar.setUser({ ...window.__ada }, 'tok-1'); true`);
            const otherLabel = "document.querySelector('#openvibe-user-dropdown .account-item:not(.ud-anon) span').textContent";
            await setOther('Other');
            assert.strictEqual(await p.evaluate(otherLabel), 'Other');
            await setOther('oTHER');
            assert.strictEqual(await p.evaluate(otherLabel), 'oTHER', 'a remembered account with the same ID also repaints');
            await p.evaluate("window.__bar = document.querySelector('.openvibe-navbar'); true");
            // Another person: a new bar, the same mark.
            await p.evaluate("OpenVibeNavbar.setUser({ id: 'u2', username: 'grace', display_name: 'Grace' }, 'tok-2'); true");
            await until(p, "document.querySelector('.openvibe-navbar') !== window.__bar", 'a new bar for another person');
            assert.strictEqual(await p.evaluate("document.querySelector('.openvibe-navbar-brand .ov-mark') === window.__mark && !!window.__mark.querySelector('svg')"), true, 'the drawn mark moves into the new bar');
            assert.strictEqual(await p.evaluate("document.querySelectorAll('.openvibe-navbar').length"), 1, 'one bar');
            // Page hints only: delayed styling can leave valid script warmup hints in the head.
            // A same-site link under the pointer gets one page hint; a sign-out link gets none.
            const at = async (id) => until(p, `(() => {
                const a = document.getElementById('${id}'), r = a.getBoundingClientRect();
                const x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
                return a.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
            })()`, id + ' is visible and hit-testable');
            const near = await at('near'), out = await at('out');
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: near.x, y: near.y });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: near.x + 2, y: near.y });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: out.x, y: out.y });
            await until(p, "[...document.querySelectorAll('link[rel=prefetch]:not([as=script])')].some(l => new URL(l.href).pathname === '/next')", 'the local next-page hint');
            const hints = await p.evaluate("[...document.querySelectorAll('link[rel=prefetch]:not([as=script])')].map((l) => new URL(l.href).pathname)");
            assert.deepStrictEqual(hints, ['/next'], 'the next page is fetched ahead once; sign-out never');
        } finally { await ctx.dispose(); }
    };
    try {
        for (const width of [390, 1280]) for (const id of ['paper', 'vibe']) await check(width, id);
        console.log('navbar-steady-chrome: 390/1280 Paper/Vibe');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
