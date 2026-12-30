'use strict';
// The offer card's terms and source lines (plan 87 PRODUCT-02) in real Chrome with kit.css and kit-data.css: at 390 px
// with touch and at 1280 px, in a dark and a light theme, a long unbroken source name and long terms never push the page
// sideways, each line spans the card under the title and the price, their colours are the theme's, and on touch the
// source and Full terms links are 44 px high.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
const { offerCard } = require('../offer-card');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('offer-card-lines-chrome: skipped'); process.exit(0); }

const THEMES = {
    dark: { '--bg-card': '#101828', '--text-secondary': '#96a7c2', '--accent': '#6ea8fe', mode: 'dark' },
    light: { '--bg-card': '#ffffff', '--text-secondary': '#3a4556', '--accent': '#1d4ed8', mode: 'light' },
};
const terms = Array.from({ length: 60 }, (_, i) => `condition${i}`).join(' ');
const card = offerCard({
    title: 'Desk lamp, brass, with a long name that wraps', url: 'https://shop.example/lamp', store: 'Shop', price: 39.5, shipping: 0,
    terms, terms_url: '/c/42', source: { url: 'https://deals.example/p/1', name: 'a-source-name-without-any-break-'.repeat(6) },
    checked_at: new Date().toISOString(),
});
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const t = THEMES[new URL(req.url, 'http://x').searchParams.get('theme')] || THEMES.dark;
    const vars = Object.entries(t).filter(([k]) => k.startsWith('--')).map(([k, v]) => `${k}:${v}`).join(';');
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html data-theme-mode="${t.mode}" style="${vars}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/kit-data.css"><body style="margin:0;padding:16px">${card}</body></html>`);
});
const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
const measure = `(() => {
    const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; };
    return { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
        card: box('.ov-offer'), terms: box('.ov-offer-terms'), source: box('.ov-offer-source'), price: box('.ov-offer-price'), main: box('.ov-offer-main'),
        more: box('.ov-offer-terms a'), link: box('.ov-offer-source a'),
        termsColor: getComputedStyle(document.querySelector('.ov-offer-terms')).color,
        linkColor: getComputedStyle(document.querySelector('.ov-offer-source a')).color };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-offer-lines-')) });
    try {
        for (const [width, touch] of [[390, true], [1280, false]]) {
            for (const name of Object.keys(THEMES)) {
                const page = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
                if (touch) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
                await page.goto(`http://127.0.0.1:${server.address().port}/?theme=${name}`, { maxMs: 6000 });
                if (touch) await h.eventually(async () => assert.ok(await page.evaluate("matchMedia('(pointer: coarse)').matches"), 'a touch screen'));
                let m;
                await h.eventually(async () => {
                    m = await page.evaluate(measure);
                    assert.equal(m.termsColor, rgb(THEMES[name]['--text-secondary']), `${width} ${name}: the terms wear the theme's secondary text`);
                });
                const at = `${width} px, ${name}`;
                assert.ok(m.scroll <= m.client, `${at}: the page never scrolls sideways (${m.scroll} > ${m.client})`);
                assert.ok(m.terms.r <= m.card.r + 0.5 && m.source.r <= m.card.r + 0.5, `${at}: the lines stay inside the card`);
                assert.ok(m.terms.t >= Math.max(m.main.b, m.price.b) - 0.5 && m.source.t >= m.terms.b - 0.5, `${at}: terms, then source, under the title and the price`);
                assert.ok(m.terms.r - m.terms.l > (m.card.r - m.card.l) * 0.8, `${at}: the terms span the card, not the title's column`);
                assert.equal(m.linkColor, rgb(THEMES[name]['--accent']), `${at}: the source link wears the theme's accent`);
                if (touch) assert.ok(m.link.h >= 44 && m.more.h >= 44, `${at}: the source and Full terms links are 44 px high on touch (${m.link.h}, ${m.more.h})`);
                await page.close();
            }
        }
        console.log('offer-card-lines-chrome: terms and source fit 390 and 1280, dark and light, 44 px on touch');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
