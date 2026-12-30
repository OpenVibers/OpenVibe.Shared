'use strict';
// The Look panel and the glyphs when the account's answer arrives late (plan 148). In a real headless Chrome, signed in,
// theme-loader.js asks the account for its look at load (/api/themes/me/active) and the test holds that answer back:
// - for each icon choice (Auto, Line, Solid), in a dark and a light theme: the person picks it in the Look panel with
//   the keyboard, then the answer arrives saying the other style, dated later (another device whose clock runs ahead).
//   The pick stays: <html data-ov-icons>, the panel's checked choice, focus still on that choice, the glyphs drawn the
//   way openvibe.design/icons draws them (<i data-ov-icon>) at 16, 20 and 24 px, and no write-back of the old style;
// - with nothing picked, a late answer still wins, and the open panel and the glyphs follow it;
// - a community theme the answer names is looked up in the catalog; a theme picked while that lookup runs stays.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('look-late-answer-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = (q) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Look</title><link rel="icon" href="data:,">
<script>
  document.cookie = 'ov_sso_hint=account; path=/';
  try { localStorage.clear(); localStorage.setItem('ov_display', JSON.stringify({ icons: ${JSON.stringify(q.get('was') || 'auto')}, at: Date.now() - 3600e3 }));
    ${q.get('theme') ? `localStorage.setItem('ov_theme', JSON.stringify({ id: ${JSON.stringify(q.get('theme'))}, at: Date.now() - 3600e3 }));` : ''} } catch (e) {}
  window.__puts = []; window.__held = []; window.__catalog = [];
  const J = (b, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => b });
  window.fetch = (u, o) => {
    const s = String(u);
    if (/\\/api\\/themes\\/me(\\/display)?$/.test(s) && o && o.method === 'PUT') { window.__puts.push(JSON.parse(o.body)); return Promise.resolve(J({})); }
    if (s.includes('/api/themes/me/active')) return new Promise((ok) => window.__held.push((b) => ok(J(b))));
    if (s.includes('/api/themes/gallery-moss')) return new Promise((ok) => window.__catalog.push((b) => ok(J(b))));
    return Promise.resolve(J({}, false));
  };
</script>
<script src="/shared/theme-loader.js"></script>
<script src="/shared/ov-glyphs.js"></script><script src="/shared/ov-look.js"></script></head>
<body style="margin:0;background:var(--bg-primary);color:var(--text-primary)"><div id="box"></div>
<p>${[16, 20, 24].map((px) => `<i data-ov-icon="bell" id="g${px}" style="font-size:${px}px"></i>`).join(' ')}</p></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams));
});

// What a person sees: the preference on <html>, the panel's checked choice and focus, each glyph solid or line (a glyph
// with a solid drawing shows it when its lines go to 0) and whether it stands out from the page.
const STATE = `(() => {
    const g = (px) => { const s = document.querySelector('#g' + px + ' svg.has-s'); if (!s) return null; const b = s.getBoundingClientRect();
        return { solid: getComputedStyle(s).strokeWidth === '0px', size: Math.round(b.width), ink: getComputedStyle(s).color !== getComputedStyle(document.body).backgroundColor }; };
    const on = [...document.querySelectorAll('#box [data-look-icons][aria-checked=true]')].map((b) => b.getAttribute('data-look-icons'));
    const f = document.activeElement;
    return { attr: document.documentElement.getAttribute('data-ov-icons') || 'auto', panel: on.join(','), focus: f && f.getAttribute('data-look-icons'),
        g16: g(16), g20: g(20), g24: g(24), puts: __puts.filter((p) => 'icons' in p).map((p) => p.icons), theme: document.documentElement.getAttribute('data-theme'),
        held: __held.length, catalog: __catalog.length };
})()`;
// Auto: line, solid below 18.4 px (the glyphs' switch point); Line and Solid: every size.
const SOLID = { auto: { g16: true, g20: false, g24: false }, line: { g16: false, g20: false, g24: false }, solid: { g16: true, g20: true, g24: true } };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-look-late-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    const open = async (q, width) => {
        const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
        await p.goto(`${base}/?${new URLSearchParams(q)}`, { maxMs: 6000 });
        assert.ok(await until(p, "!!window.OVLook && __held.length === 1 && !!document.querySelector('#g24 svg')"), 'the page asked the account and drew its glyphs');
        await p.evaluate("OVLook.mount(document.getElementById('box'), { signedIn: true }), true");
        return p;
    };
    const glyphs = (s, want, what) => {
        for (const px of ['g16', 'g20', 'g24']) {
            assert.ok(s[px], `${what}: the ${px.slice(1)} px glyph is drawn`);
            assert.strictEqual(s[px].solid, SOLID[want][px], `${what}: the ${px.slice(1)} px glyph is ${SOLID[want][px] ? 'solid' : 'line'} for ${want}`);
            assert.ok(s[px].size >= Number(px.slice(1)) && s[px].ink, `${what}: the ${px.slice(1)} px glyph has its size and stands out`);
        }
    };
    let checked = 0;
    try {
        for (const [theme, width] of [['midnight', 390], ['paper', 1280]]) {
            for (const pick of ['auto', 'line', 'solid']) {
                const other = pick === 'solid' ? 'line' : 'solid';
                const what = `${theme}, ${pick} picked, the answer late`;
                const p = await open({ was: other, theme }, width);
                await p.evaluate(`(() => { const b = document.querySelector('#box [data-look-icons=${pick}]'); b.focus(); b.click(); return true; })()`);
                assert.deepStrictEqual((await p.evaluate(STATE)).puts, [pick], `${what}: the pick is saved to the account`);
                await p.evaluate(`__held.forEach((f) => f({ display: { icons: '${other}' }, display_at: Date.now() + 120000 })), true`);
                await wait(250);
                const s = await p.evaluate(STATE);
                assert.strictEqual(s.theme, theme, `${what}: the page wears ${theme}`);
                assert.strictEqual(s.attr, pick, `${what}: <html data-ov-icons> keeps the pick`);
                assert.strictEqual(s.panel, pick, `${what}: the panel shows the pick checked`);
                assert.strictEqual(s.focus, pick, `${what}: focus stays on the choice`);
                assert.deepStrictEqual(s.puts, [pick], `${what}: the old style is not written back`);
                glyphs(s, pick, what);
                checked++;
            }
        }
        for (const want of ['auto', 'line', 'solid']) {
            const what = `${want} from the account, the panel open`;
            const p = await open({ was: want === 'line' ? 'solid' : 'line' }, 390);
            await p.evaluate(`__held.forEach((f) => f({ display: { icons: '${want}' }, display_at: Date.now() })), true`);
            assert.ok(await until(p, `(${STATE}).attr === '${want}'`, 3000), `${what}: the late answer applies`);
            const s = await p.evaluate(STATE);
            assert.strictEqual(s.panel, want, `${what}: the panel follows`);
            assert.deepStrictEqual(s.puts, [], `${what}: an adopted look is not written back`);
            glyphs(s, want, what);
            checked++;
        }
        {
            const p = await open({ theme: 'midnight' }, 390);
            await p.evaluate("__held.forEach((f) => f({ theme_id: 'gallery-moss', theme_at: Date.now() })), true");
            assert.ok(await until(p, '__catalog.length === 1', 3000), 'the community theme is looked up in the catalog');
            await p.evaluate("document.querySelector('#box [data-look=paper]').click(), true");
            await p.evaluate("__catalog.forEach((f) => f({ theme: { name: 'Gallery Moss', variables: { '--bg-primary': '#120024', '--accent': '#ff00aa', '--text-primary': '#ffffff' } } })), true");
            await wait(250);
            const s = await p.evaluate("({ theme: document.documentElement.getAttribute('data-theme'), saved: JSON.parse(localStorage.getItem('ov_theme')).id, panel: (document.querySelector('#box [data-look][aria-checked=true]') || {}).getAttribute?.('data-look') })");
            assert.deepStrictEqual(s, { theme: 'paper', saved: 'paper', panel: 'paper' }, 'a theme picked while the catalog answered stays');
            checked++;
        }
        console.log(`look-late-answer-chrome: ${checked} late answers; every pick, the panel, focus and the 16/20/24 px glyphs held`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
