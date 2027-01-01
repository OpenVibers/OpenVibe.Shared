'use strict';
// Live mode in a real headless Chrome (01-01): at 390 and 1280 px, dark and light, a person live on Twitch gets the mark
// beside their picture (44 px, no sideways scroll), what the page marks private is not painted, a tap shows it, the
// choices open inside the screen, and the next load is covered before the first paint (theme-first.js).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('live-mode-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const USER = { id: 'u1', subject_id: 'usr_01HZZZZZZZZZZZZZZZZZZZZZZZ', username: 'ada', display_name: 'Ada' };
const LINKS = [{ id: 'chat', label: 'Chat', href: '/chat', icon: 'fa-comments' }, { id: 'tasks', label: 'Tasks', href: '/tasks', icon: 'fa-list-check' }];
const DARK = '--bg-primary:#0f1117;--bg-secondary:#161922;--bg-tertiary:#1d2130;--bg-card:#1b1d27;--bg-hover:#242838;--text-primary:#f1f2f6;--text-secondary:#b7bccb;--text-muted:#8d93a5;--border:#2c3142;--accent:#7c5cff';
const LIGHT = '--bg-primary:#ffffff;--bg-secondary:#f3f4f8;--bg-tertiary:#e6e8ef;--bg-card:#ffffff;--bg-hover:#eceef4;--text-primary:#15171f;--text-secondary:#4a5063;--text-muted:#676d80;--border:#d5d8e2;--accent:#5b3df5';
const page = (mode, live = true) => `<!doctype html><html lang="en" data-theme-mode="${mode}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Live mode</title><link rel="icon" href="data:,">
<script src="/shared/theme-first.js"></script>
<script>window.__first = document.documentElement.getAttribute('data-ov-live-mode');</script>
<style>:root{${mode === 'light' ? LIGHT : DARK}}body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:16px system-ui}</style></head><body>
<div id="navbar-mount"></div>
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b) });
  window.__asked = 0;
  window.fetch = (u) => { const s = String(u); if (s.includes('/api/v1/me/live-now')) { window.__asked++; return J({ openvibe: false, twitch: ${live}, kick: null, youtube: null }); } if (s.includes('/api/frame?')) return J({ nav: [], groups: [], soon: [], footer: {} }); return J({}, false, 404); };
</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'chat', auth: 'external', apiBase: 'https://openvibe.network', user: ${JSON.stringify(USER)}, token: 't', liveMode: true, presence: false, dock: false, notifications: false, countViews: false, wallet: false, messages: false, releaseWatch: false, links: ${JSON.stringify(LINKS)} });</script>
<main style="padding:16px"><a id="row" href="/dm/1" style="display:block;padding:12px 0"><b>Ann</b> <span id="text" data-ov-private="message">see you at 5</span></a><p id="mail" data-ov-private="mail">ann@example.test</p><img id="qr" data-ov-private="code" alt="" width="40" height="40" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"></main></body></html>`;
const server = http.createServer((req, res) => {
    const [u, q] = req.url.split('?');
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); }
        res.writeHead(404); return res.end();
    }
    // ?hint=1: the site's sign-in hint, as a signed-in person's first visit here carries it.
    res.writeHead(200, Object.assign({ 'content-type': 'text/html; charset=utf-8' }, /hint=1/.test(q || '') ? { 'set-cookie': 'ov_sso_hint=account; Path=/' } : {}));
    return res.end(page(/mode=light/.test(q || '') ? 'light' : 'dark', !/live=0/.test(q || '')));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-livemode-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    try {
        for (const [width, mode] of [[390, 'dark'], [390, 'light'], [1280, 'dark'], [1280, 'light']]) {
            const label = `${width} px ${mode}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await p.goto(`${base}/?mode=${mode}`, { maxMs: 8000 });
            assert.strictEqual(await p.evaluate('window.__first'), null, `${label}: a first visit is not covered before anyone knows`);
            assert.ok(await until(p, "document.documentElement.getAttribute('data-ov-live-mode') === 'live' && !!document.getElementById('ov-live-mark') && getComputedStyle(document.getElementById('ov-live-mark')).width === '44px'"), `${label}: live on Twitch, covered, marked`);
            const look = await p.evaluate(`(() => {
                const m = document.getElementById('ov-live-mark').getBoundingClientRect(), t = document.getElementById('text');
                return { w: Math.round(m.width), h: Math.round(m.height), right: m.right, color: getComputedStyle(t).color, pic: document.getElementById('ov-live-mark').nextElementSibling.className,
                    scroll: document.documentElement.scrollWidth - innerWidth, said: document.getElementById('ov-live-mark').getAttribute('aria-label') };
            })()`);
            assert.deepStrictEqual([look.w, look.h], [44, 44], `${label}: a 44 px target`);
            assert.ok(look.right <= width && look.scroll <= 0, `${label}: inside the screen, no sideways scroll (${JSON.stringify(look)})`);
            assert.strictEqual(look.pic, 'ovnav-avatar-wrap', `${label}: beside the picture`);
            assert.strictEqual(look.color, 'rgba(0, 0, 0, 0)', `${label}: the message is not painted`);
            assert.strictEqual(look.said, 'Live: private things are covered');
            assert.strictEqual(await p.evaluate("getComputedStyle(document.getElementById('qr')).opacity"), '0', `${label}: a marked picture is not painted (#1518 review (5))`);
            // A tap on the covered line shows it, and the link does not open.
            await p.evaluate("document.getElementById('text').click(), true");
            const shown = await p.evaluate("[location.pathname, getComputedStyle(document.getElementById('text')).color, getComputedStyle(document.getElementById('mail')).color]");
            assert.strictEqual(shown[0], '/', `${label}: the first tap opens nothing`);
            assert.notStrictEqual(shown[1], 'rgba(0, 0, 0, 0)', `${label}: shown`);
            assert.strictEqual(shown[2], 'rgba(0, 0, 0, 0)', `${label}: the rest stays covered`);
            // The mark opens its choices inside the screen, each one 44 px tall.
            await p.evaluate("document.getElementById('ov-live-mark').click(), true");
            assert.ok(await until(p, "!!document.querySelector('.ovlm-pop .ovlm-opt')"), `${label}: the choices open`);
            const pop = await p.evaluate("(() => { const r = document.querySelector('.ovlm-pop').getBoundingClientRect(); return { left: r.left, right: r.right, opts: [...document.querySelectorAll('.ovlm-opt')].map((b) => Math.round(b.getBoundingClientRect().height)), scroll: document.documentElement.scrollWidth - innerWidth, bg: getComputedStyle(document.querySelector('.ovlm-pop')).backgroundColor }; })()");
            assert.ok(pop.left >= 0 && pop.right <= width && pop.scroll <= 0, `${label}: the choices fit (${JSON.stringify(pop)})`);
            assert.ok(pop.opts.length === 3 && pop.opts.every((x) => x >= 44), `${label}: three 44 px choices`);
            assert.strictEqual(pop.bg, mode === 'light' ? 'rgb(255, 255, 255)' : 'rgb(27, 29, 39)', `${label}: the card wears the theme`);
            assert.strictEqual(await p.evaluate('window.__asked'), 1, `${label}: asked once`);
            // The next load: covered before the first paint, from what this visit kept.
            await p.goto(`${base}/?mode=${mode}`, { maxMs: 8000 });
            assert.strictEqual(await p.evaluate('window.__first'), 'on', `${label}: the next load is covered before the first paint`);
            assert.strictEqual(await p.evaluate("getComputedStyle(document.getElementById('text')).color"), 'rgba(0, 0, 0, 0)', `${label}: and its text is not painted`);
            await p.close();
        }
        // #1518 review (5): a signed-in first visit here is covered from its first frame until Network answers: kept when
        // live, lifted when not.
        for (const [live, want] of [[1, 'live'], [0, null]]) {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
            await p.goto(`${base}/?hint=1&live=${live}`, { maxMs: 8000 });
            assert.strictEqual(await p.evaluate('window.__first'), 'on', `live=${live}: a signed-in first visit is covered before the first paint`);
            assert.ok(await until(p, `window.__asked === 1 && document.documentElement.getAttribute('data-ov-live-mode') === ${JSON.stringify(want)}`), `live=${live}: then as Network says`);
            await p.close();
        }
        console.log('live-mode-chrome: covered at 390 and 1280 px, dark and light, a 44 px mark, shown on a tap, a marked picture hidden, covered before the next first paint and a signed-in first one');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
