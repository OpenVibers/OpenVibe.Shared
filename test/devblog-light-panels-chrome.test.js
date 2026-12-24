'use strict';
// A devblog post's parts follow a light theme (plan 133, UI note #2628): under Bright the prose panel stayed a
// near-black slab at 390 and 1280 px, because devblog.css painted the parts' floor (#0d0f13) and panel
// (rgb(8 10 14 / .82), ink #d9dee6) dark whatever the theme. Blog fixed its own copy (Blog #618); the rules now live
// here, so every site that uses the devblog look follows a light theme. In a real headless Chrome, with devblog.css
// alone and the built-in themes' tokens:
//   • Bright and Daylight at 390 and 1280 px: each panel is the theme's solid light card; its words read at 7:1 or
//     better, its links, h3 and quote at 4.5:1; the part's floor is light and its author reads on it; nothing scrolls
//     sideways and no panel leaves the screen;
//   • every light theme: the panel's words, links, h3, quote and quote label, and the author on the floor, read at 4.5:1;
//   • a part with a picture behind it keeps the light card;
//   • Abyss (dark) keeps the dark panel.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('devblog-light-panels-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const D = require('../devblog');
const { BUILTIN_THEMES } = require('../builtin-themes');
const ROOT = path.join(__dirname, '..');

const post = { title: 'One sign-in now opens Actor, AI and Network', hue: 65, author: { name: 'Eve', url: '/@openvibe/authors/eve' } };
const parts = (image) => [
    D.section({ heading: 'One sign-in, three sites', html: '<p>Actor, AI and Network share a sign-in. <a href="/help">Read the guide</a>.</p><h3>What changed</h3><p>One cookie, three sites. Use <code>ov login</code> once.</p>'
        + '<blockquote><p><strong>From the report, part 9</strong></p><p>The second sign-in is gone.</p></blockquote>', image }, post),
    D.section({ heading: 'Home on a desktop', hue: 200, html: '<p>The feed takes the whole row. <a href="/feed">Open the feed</a>.</p><details><summary>How it was made</summary><p>By hand.</p></details>', image }, post),
].join('\n');
const styleOf = (t) => Object.entries(t.variables).map(([k, v]) => `${k}:${v}`).join(';');
const theme = (slug) => BUILTIN_THEMES.find((t) => t.slug === slug);
const doc = (slug, art) => `<!doctype html><html lang="en" data-theme="${slug}" data-theme-mode="${theme(slug).mode}" style="${styleOf(theme(slug))}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/shared/devblog.css"></head>
<body style="margin:0;background:var(--bg-primary);font:16px system-ui"><main>${parts(art ? '/pic.svg' : '')}</main></body></html>`;
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64" height="36" fill="#203040"/><circle cx="40" cy="14" r="9" fill="#f0c040"/></svg>';
const LIGHT = BUILTIN_THEMES.filter((t) => t.mode === 'light').map((t) => ({ slug: t.slug, style: styleOf(t) }));

// Colours as Chrome reports them (rgb()/rgba(), or color(srgb …) for color-mix()), and WCAG contrast.
const LIB = `const rgb = (s) => { let m = s.match(/^rgba?\\(([^)]+)\\)/); if (m) { const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] == null ? 1 : p[3]]; }
        m = s.match(/^color\\(srgb ([^)]+)\\)/); if (m) { const p = m[1].split(/[ \\/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] == null ? 1 : p[3]]; } return null; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const cs = (el, p) => getComputedStyle(el)[p];
    const read = () => {
        const panels = [...document.querySelectorAll('.ovdb-sec-panel')].map((el) => {
            const bg = rgb(cs(el, 'backgroundColor')), r = el.getBoundingClientRect();
            const on = (sel, base = bg) => { const t = el.querySelector(sel); return t ? ratio(rgb(cs(t, 'color')), base) : null; };
            const q = el.querySelector('blockquote'), qbg = q ? rgb(cs(q, 'backgroundColor')) : null;
            return { bg, bgLum: lum(bg), text: ratio(rgb(cs(el, 'color')), bg), link: on('a'), h3: on('h3'),
                quote: q ? on('blockquote p:last-child', qbg[3] === 1 ? qbg : bg) : null, label: q ? on('blockquote strong', qbg[3] === 1 ? qbg : bg) : null,
                left: r.left, right: r.right };
        });
        const sec = document.querySelector('.ovdb-sec'), floor = rgb(cs(sec, 'backgroundColor')), author = sec.querySelector('.ovdb-author span:last-child');
        return { panels, floor, floorLum: lum(floor), author: ratio(rgb(cs(author, 'color')), floor), vw: innerWidth, sw: document.documentElement.scrollWidth };
    };`;
const PROBE = `JSON.stringify((() => { ${LIB} return read(); })())`;
const SWEEP = `JSON.stringify((() => { ${LIB} const root = document.documentElement;
    return LIGHT.map((t) => { root.setAttribute('style', t.style); root.dataset.theme = t.slug; root.dataset.themeMode = 'light'; return { slug: t.slug, ...read() }; }); })())`.replace('LIGHT', () => JSON.stringify(LIGHT));

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = /^\/(bright|daylight|abyss)(\/art)?$/.exec(u.pathname);
    if (m) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(doc(m[1], !!m[2])); }
    if (u.pathname === '/shared/devblog.css') { res.writeHead(200, { 'content-type': 'text/css; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, 'devblog.css'))); }
    if (u.pathname === '/pic.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(PIC); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-devblog-light-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        const ctx = await browser.newContext();
        for (const width of [390, 1280]) for (const slug of ['bright', 'daylight', 'abyss']) for (const art of ['', '/art']) {
            const page = await h.openPage(browser, ctx, { width, height: 900 });
            await page.goto(`${base}/${slug}${art}`, { maxMs: 10000 });
            const got = JSON.parse(await page.evaluate(PROBE));
            const at = `${slug}${art ? ' with a picture' : ''} at ${width}px`;
            assert.equal(got.vw, width, at);
            assert.ok(got.sw <= width, `${at}: nothing scrolls sideways (${got.sw})`);
            assert.equal(got.panels.length, 2, `${at}: both parts have a panel`);
            for (const p of got.panels) {
                assert.ok(p.left >= 0 && p.right <= width, `${at}: the panel stays on screen (${p.left}..${p.right})`);
                if (slug === 'abyss') { assert.ok(p.bgLum < 0.05, `${at}: a dark theme keeps the dark panel (${p.bg})`); continue; }
                assert.ok(p.bgLum > 0.85 && p.bg[3] === 1, `${at}: the panel is the theme's solid light card, not the dark slab (${p.bg})`);
                assert.ok(p.text >= 7, `${at}: the panel's words read at 7:1 or better (${p.text.toFixed(2)})`);
                for (const k of ['link', 'h3', 'quote', 'label']) if (p[k] != null) assert.ok(p[k] >= 4.5, `${at}: the panel's ${k} reads at 4.5:1 or better (${p[k].toFixed(2)})`);
            }
            if (slug !== 'abyss' && !art) {
                assert.ok(got.floorLum > 0.8, `${at}: the part's floor is light (${got.floor})`);
                assert.ok(got.author >= 4.5, `${at}: the part's author reads on the light floor (${got.author.toFixed(2)})`);
            }
            await page.close();
        }
        const page = await h.openPage(browser, ctx, { width: 390, height: 900 });
        await page.goto(`${base}/bright`, { maxMs: 10000 });
        const all = JSON.parse(await page.evaluate(SWEEP));
        assert.equal(all.length, LIGHT.length, 'every light theme measured');
        assert.ok(all.length >= 10, `the built-in light themes (${all.length})`);
        for (const t of all) {
            assert.ok(t.author >= 4.5, `${t.slug}: the part's author reads on its floor (${t.author.toFixed(2)})`);
            assert.ok(t.sw <= t.vw, `${t.slug}: nothing scrolls sideways (${t.sw})`);
            for (const p of t.panels) {
                assert.ok(p.bg[3] === 1 && p.bgLum > 0.5, `${t.slug}: the panel is the theme's light card (${p.bg})`);
                for (const k of ['text', 'link', 'h3', 'quote', 'label']) if (p[k] != null) assert.ok(p[k] >= 4.5, `${t.slug}: the panel's ${k} reads at 4.5:1 or better (${p[k].toFixed(2)})`);
            }
        }
        await page.close();
        console.log(`devblog-light-panels-chrome: Bright and Daylight parts are light and readable at 390 and 1280 px, with and without a picture; ${all.length} light themes read at 4.5:1; Abyss stays dark`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
