'use strict';
// 2026-12-21: at the top of a page that lays the bar over its picture, a band behind the bar keeps its name and controls
// readable. It was a dark grey smear across the top of a light page, and too weak on a dark one: the accent half of the site's
// name fell under 4.5:1 over a bright picture. Here is the real bar, painted by Chrome, in Paper and Vibe and in the built-in
// themes with the least contrast, over a plain page and a dark, an ordinary and a bright picture; at the top, scrolled and with
// the menu open; at a phone's and a desktop's width. Every pixel behind a word or an icon counts, not an average.
const serveCss = require('./helpers/serve-css');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../theme-sync');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('navbar-band-paint-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const THEMES = ['paper', 'vibe'];   // over every picture, in every state
const FAINT = ['catppuccin-latte', 'meadow', 'neon-tokyo', 'abyss', 'solarized-dark'];   // the least contrast: the two extremes
const ART = {
    plain: 'none',
    dark: 'linear-gradient(#05070c,#05070c)',
    ordinary: 'linear-gradient(90deg,#3b6ea5,#c97b4a 30%,#5c8d53 60%,#b04a6b 85%,#d9b45b)',
    bright: 'linear-gradient(#ffffff,#ffffff)',
};
const themeOf = (slug) => BUILTIN_THEMES.find((t) => t.slug === slug);
const styleOf = (theme) => Object.entries(theme.variables).map(([k, v]) => `${k}:${v}`).join(';').replace(/"/g, '&quot;');
const page = (theme) => `<!doctype html><html lang="en" data-theme="${theme.slug}" data-theme-mode="${theme.mode}" data-ov-motion="off" style="${styleOf(theme)}"><head><meta charset="utf-8"><title>Band</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/navbar.css">
<style>html,body{margin:0;background:var(--bg-primary);color:var(--text-primary)}main{height:3000px;background:var(--art,none)}
.openvibe-navbar,.openvibe-navbar *,.openvibe-navbar::before{transition:none!important} /* the states, not the way between them */</style></head>
<body class="ov-nav-overlay"><div id="navbar-mount"></div><main></main>
<script src="/navbar.js"></script>
<script>
  window.fetch = async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Watch', href: '/' }], networkLinks: false, countViews: false, notifications: false });
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return undefined;
    const u = new URL(req.url, 'http://x');
    const theme = u.pathname.startsWith('/at/') && themeOf(u.pathname.slice(4));
    if (theme) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(theme)); }
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.(js|css)$/.test(name) && fs.existsSync(path.join(ROOT, name))) {
        res.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, name)));
    }
    res.writeHead(404); return res.end();
});

// The words and icons on the bar: their colour and where they are. One that something covers (the open menu) is left out.
const INKS = `(() => {
    const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d', { willReadFrequently: true });
    const rgb = (color) => { x.clearRect(0, 0, 1, 1); x.fillStyle = color; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; };
    const bar = document.querySelector('.openvibe-navbar'), out = [];
    // ground: what the ink is drawn on when that is not the bar: the menu button's V stands on its own front tile.
    const add = (kind, el, mark = el) => {
        const r = mark.getBoundingClientRect(), s = getComputedStyle(mark);
        if (r.width < 3 || r.height < 3 || r.left < 0 || r.right > innerWidth || s.visibility === 'hidden') return;
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !bar.contains(hit)) return;
        out.push({ kind, what: String(el.getAttribute('class') || el.tagName), ink: rgb(mark === el ? s.color : s.stroke), box: [r.left, r.top, r.width, r.height].map(Math.round) });
    };
    [...bar.querySelectorAll('.name .b-sub, .name .b-core, .name .b-tld')].filter((el) => el.textContent.trim()).forEach((el) => add('name', el));
    [...bar.querySelectorAll('button svg, a[aria-label] svg')].filter((el) => !el.closest('.openvibe-navbar-brand')).forEach((el) => el.matches('.ovmb-hand') ? el.querySelectorAll('.ovmb-v').forEach((v) => add('control', el, v)) : add('control', el));
    return out;
})()`;
const HIDE = `(() => {
    const s = document.createElement('style'); s.id = 'no-ink';
    s.textContent = '.openvibe-navbar .name, .openvibe-navbar .name * { color: transparent !important } .openvibe-navbar button svg:not(.ovmb-hand), .openvibe-navbar a svg, .openvibe-navbar .ovmb-hand .ovmb-v { opacity: 0 !important }';
    document.head.append(s); return 1;
})()`;
// The lowest contrast of each ink over every pixel painted behind it.
const worst = (data, inks) => `(async () => {
    const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const pic = new Image(); pic.src = 'data:image/png;base64,${data}'; await pic.decode();
    const c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(pic, 0, 0);
    const k = pic.width / innerWidth;
    return ${JSON.stringify(inks)}.map(({ kind, what, ink, box }) => {
        const px = x.getImageData(...box.map((v) => Math.round(v * k))).data, a = lum(ink.slice(0, 3)), seen = new Map();
        for (let i = 0; i < px.length; i += 4) seen.set(px[i] << 16 | px[i + 1] << 8 | px[i + 2], [px[i], px[i + 1], px[i + 2]]);
        const all = [...seen.values()].map((over) => { const b = lum(over); return [(Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), over]; }).sort((p, q) => p[0] - q[0]);
        return { kind, what, ink: ink.slice(0, 3), over: all[0][1], contrast: Math.round(all[0][0] * 100) / 100 };
    });
})()`;

async function look(p, at, least) {
    const y = await p.evaluate('scrollY');   // a clip is measured on the page, not on the screen
    const shot = async () => (await p.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y, width: p.shotWidth, height: 90, scale: 1 } })).data;
    if (process.env.OVNB_SHOTS) fs.writeFileSync(path.join(process.env.OVNB_SHOTS, `${at.replace(/\W+/g, '-')}.png`), Buffer.from(await shot(), 'base64'));
    const inks = await p.evaluate(INKS);
    await p.evaluate(HIDE);
    const data = await shot();
    await p.evaluate("document.getElementById('no-ink').remove(), 1");
    const got = await p.evaluate(worst(data, inks));
    const bad = got.filter((g) => g.contrast < (g.kind === 'name' ? 4.5 : 3)).map((g) => `${g.what} reads ${g.contrast}:1 (${g.ink} over ${g.over})`);
    assert.deepStrictEqual(bad, [], at);
    const count = (kind) => got.filter((g) => g.kind === kind).length;
    assert.ok(count('name') >= least.name && count('control') >= least.control, `${at}: the name and the controls were measured: ${JSON.stringify(got)}`);
    return got.filter((g) => g.kind === 'name');
}

async function check(browser, base, slug, width) {
    const p = await h.openPage(browser, await browser.newContext(), { width, height: 700 });
    const bar = (expression) => p.evaluate(`(() => { const bar = document.querySelector('.openvibe-navbar'); return ${expression}; })()`);
    const bandIs = (state, opacity) => h.eventually(async () => assert.equal(await bar(`bar && ${state} && getComputedStyle(bar, '::before').opacity`), opacity));
    const menu = (key, selector) => p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true })), 1`)
        .then(() => h.eventually(async () => assert.ok(await p.evaluate(selector))));
    p.shotWidth = width;
    await p.goto(`${base}/at/${slug}`, { maxMs: 6000 });
    const shown = { name: width < 700 ? 1 : 2, control: 1 };   // a phone's bar says only the site's own word
    let low = 99;
    for (const [art, image] of Object.entries(ART).filter(([name]) => THEMES.includes(slug) || name === 'dark' || name === 'bright')) {
        const at = `${slug} ${width} over ${art}`;
        await p.evaluate(`document.documentElement.style.setProperty('--art', ${JSON.stringify(image)}), scrollTo(0, 0), 1`);
        await bandIs("bar.matches('.ovnav-top')", '1');
        const names = await look(p, `${at}, top`, shown);
        low = Math.min(low, ...names.map((g) => g.contrast));
        if (themeOf(slug).mode === 'light' && art === 'plain') {
            // no smear: on a light page the band is the page's own colour, so a plain one does not show it
            const own = await p.evaluate("getComputedStyle(document.body).backgroundColor.match(/\\d+/g).map(Number)");
            assert.ok(names.every((g) => g.over.every((v, i) => Math.abs(v - own[i]) <= 3)), `${at}: the band shows: ${names[0].over} on ${own}`);
        }
        // a phone's bar leaves on the way down and comes back on the way up
        await p.evaluate('scrollTo(0, 900), 1');
        await bandIs("!bar.matches('.ovnav-top')", '0');
        await h.eventually(async () => assert.equal(await bar("bar.matches('.ovnav-hide')"), width < 700));
        await p.evaluate('scrollTo(0, 500), 1');
        await h.eventually(async () => assert.equal(await bar("bar.matches('.ovnav-hide') + ' ' + Math.round(bar.getBoundingClientRect().top)"), 'false 0'));
        await look(p, `${at}, scrolled`, shown);
        if (!THEMES.includes(slug)) continue;
        await p.evaluate('scrollTo(0, 0), 1');
        await bandIs("bar.matches('.ovnav-top')", '1');
        await menu('/', "!!document.querySelector('.ovs.is-open')");
        await bandIs('true', '0');
        await look(p, `${at}, menu open`, { name: 0, control: 0 });
        await menu('Escape', "!document.querySelector('.ovs.is-open')");
    }
    await p.close();
    return low;
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({});
    try {
        const low = {};
        for (const slug of THEMES) low[slug] = Math.min(await check(browser, base, slug, 390), await check(browser, base, slug, 1280));
        for (const slug of FAINT) low[slug] = await check(browser, base, slug, 1280);   // the width with every part of the name
        console.log(`navbar-band-paint-chrome: the name reads over any picture (lowest per theme ${JSON.stringify(low)}); a light page has no smear`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
