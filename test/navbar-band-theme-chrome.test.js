'use strict';
const serveCss = require('./helpers/serve-css');
// 2026-12-21: at the top of a page that lays the bar over its hero, a band behind the bar keeps its name and icons readable. The
// band was near-black in every theme, so a light page had a dark grey smear across its top. It is the page's own colour now:
// nothing darker than the page on a light theme, and the bar's words keep 4.5:1 on it in both.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('navbar-band-theme-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const THEMES = {
    paper: ['light', { '--bg-primary': '#faf8f5', '--bg-secondary': '#f0ece6', '--text-primary': '#2c2416' }],
    'gruvbox-light': ['light', { '--bg-primary': '#fbf1c7', '--bg-secondary': '#ebdbb2', '--text-primary': '#3c3836' }],
    vibe: ['dark', { '--bg-primary': '#0a0e17', '--bg-secondary': '#111827', '--text-primary': '#f1f5f9' }],
};
const page = (mode, vars) => `<!doctype html><html lang="en" data-theme-mode="${mode}" style="${Object.entries(vars).map((v) => v.join(':')).join(';')}"><head><meta charset="utf-8"><title>Band</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/shared/navbar.css">
<style>html,body{margin:0;background:var(--bg-primary);color:var(--text-primary)}main{height:2000px}</style></head>
<body class="ov-nav-overlay"><div id="navbar-mount"><nav class="openvibe-navbar ovnav-top" style="height:52px"><b id="name" style="color:var(--text-primary)">OpenVibe.Live</b></nav></div><main></main></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const t = THEMES[u.pathname.slice(1)];
    if (t) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(...t)); }
    if (u.pathname === '/shared/navbar.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'navbar.css'))); }
    if (serveCss(req, res)) return undefined;
    res.writeHead(404); return res.end();
});
const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// The band as it is painted: its first stop laid over the page's colour, read back from a canvas.
const READ = `(() => {
    const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d', { willReadFrequently: true });
    const px = (...layers) => { x.clearRect(0, 0, 1, 1); layers.forEach((l) => { x.fillStyle = l; x.fillRect(0, 0, 1, 1); }); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const bg = getComputedStyle(document.body).backgroundColor;
    const image = getComputedStyle(document.querySelector('.openvibe-navbar'), '::before').backgroundImage;
    const stops = image.match(/(?:rgba?|color|oklab|hsla?)\\([^()]*\\)/g) || [];
    return { page: px(bg), band: stops.length ? px(bg, stops[0]) : null, words: px(getComputedStyle(document.getElementById('name')).color), stops: stops.length, image };
})()`;

async function check(browser, base, name, width) {
    const p = await h.openPage(browser, await browser.newContext(), { width });
    const at = `${name} ${width}`;
    await p.goto(`${base}/${name}`, { maxMs: 5000 });
    await h.eventually(async () => assert.equal(await p.evaluate("getComputedStyle(document.querySelector('.openvibe-navbar'), '::before').opacity"), '1'));
    const got = await p.evaluate(READ);
    assert.ok(got.stops >= 2, `${at}: the band is there: ${got.image}`);
    if (THEMES[name][0] === 'light') assert.ok(lum(got.band) >= lum(got.page) * 0.93, `${at}: no dark smear on a light page: ${got.band} over ${got.page}`);
    else assert.ok(lum(got.band) <= lum(got.page) + 0.01, `${at}: a dark page keeps its dark band: ${got.band} over ${got.page}`);
    assert.ok(contrast(got.words, got.band) >= 4.5, `${at}: the name reads on the band (${contrast(got.words, got.band).toFixed(1)}:1)`);
    await p.close();
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({});
    try {
        for (const name of Object.keys(THEMES)) {
            await check(browser, base, name, 390);
            await check(browser, base, name, 1280);
        }
        console.log('navbar-band-theme-chrome: the band is the page\'s own colour on Paper, Gruvbox Light and Vibe, at 390 and 1280');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
