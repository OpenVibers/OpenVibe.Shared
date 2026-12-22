'use strict';
const serveCss = require('./helpers/serve-css');
// 2026-12-21: at the top of a page that lays the bar over its hero, a band behind the bar keeps its name and icons readable. The
// band was near-black in every theme, so a light page had a dark grey smear across its top. On a light theme it is the page's own
// colour now, and the name keeps 4.5:1 on it over a plain page, a dark and a bright picture. A dark theme keeps its band.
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

// The band as it is painted behind the middle of the name: its gradient laid over a plain page, a dark and a bright picture.
const READ = `(() => {
    const c = document.createElement('canvas'); c.width = 1; const x = c.getContext('2d', { willReadFrequently: true });
    const bar = document.querySelector('.openvibe-navbar'), name = document.getElementById('name').getBoundingClientRect();
    const band = getComputedStyle(bar, '::before'), top = bar.getBoundingClientRect().top + parseFloat(band.top), tall = Math.round(parseFloat(band.height));
    c.height = tall;
    const stops = [...band.backgroundImage.matchAll(/((?:rgba?|color|oklab|hsla?)\\([^()]*\\)|transparent)\\s*([\\d.]+%)?/g)].map((m) => [m[1], m[2] ? parseFloat(m[2]) / 100 : null]);
    const at = Math.round((name.top + name.bottom) / 2 - top);
    const over = (art, y) => {
        x.clearRect(0, 0, 1, tall); x.fillStyle = art; x.fillRect(0, 0, 1, tall);
        const g = x.createLinearGradient(0, 0, 0, tall);
        stops.forEach(([color, p], i) => g.addColorStop(p ?? (i ? 1 : 0), color === 'transparent' ? stops[i - 1][0].replace(/([\\d.]+)\\)$/, '0)') : color));
        x.fillStyle = g; x.fillRect(0, 0, 1, tall);
        return [...x.getImageData(0, y, 1, 1).data].slice(0, 3);
    };
    const page = getComputedStyle(document.body).backgroundColor;
    x.fillStyle = page; x.fillRect(0, 0, 1, 1); const plain = [...x.getImageData(0, 0, 1, 1).data].slice(0, 3);
    x.fillStyle = getComputedStyle(document.getElementById('name')).color; x.fillRect(0, 0, 1, 1); const words = [...x.getImageData(0, 0, 1, 1).data].slice(0, 3);
    return { stops: stops.length, image: band.backgroundImage, plain, words, top: over(page, 0), page: over(page, at), dark: over('#05070c', at), bright: over('#e8f0ff', at) };
})()`;

async function check(browser, base, name, width) {
    const p = await h.openPage(browser, await browser.newContext(), { width });
    const at = `${name} ${width}`;
    const opacity = () => p.evaluate("getComputedStyle(document.querySelector('.openvibe-navbar'), '::before').opacity");
    await p.goto(`${base}/${name}`, { maxMs: 5000 });
    await h.eventually(async () => assert.equal(await opacity(), '1'));
    const got = await p.evaluate(READ);
    const says = (where) => `${at}: the name reads over ${where} (${contrast(got.words, got[where]).toFixed(2)}:1)`;
    assert.ok(got.stops >= 3, `${at}: the band is there: ${got.image}`);
    if (THEMES[name][0] === 'light') {
        assert.ok(lum(got.top) >= lum(got.plain) * 0.93, `${at}: no dark smear on a light page: ${got.top} over ${got.plain}`);
        for (const where of ['page', 'dark', 'bright']) assert.ok(contrast(got.words, got[where]) >= 4.5, says(where));
    } else {
        // a dark page keeps the band it had: near-black, whatever the theme's own colour is
        assert.match(got.image, /rgba\(4, 7, 14, 0\.62\).*rgba\(4, 7, 14, 0\.28\) 55%.*rgba\(4, 7, 14, 0\)/, at);
        for (const where of ['page', 'dark']) assert.ok(contrast(got.words, got[where]) >= 4.5, says(where));
    }
    // scrolled, the bar has its own surface and the band leaves
    await p.evaluate("document.querySelector('.openvibe-navbar').classList.remove('ovnav-top')");
    await h.eventually(async () => assert.equal(await opacity(), '0'));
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
        console.log('navbar-band-theme-chrome: a light page has a light band its name reads on over any picture; a dark page keeps the one it had');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
