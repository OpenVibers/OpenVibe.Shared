'use strict';
// Plan 336: the pricing block's own section at 390 and 1280 px, dark and light: no sideways scroll, 44 px links,
// colours from the theme's tokens.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const sc = require('../showcase');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('showcase-pricing-own-chrome: skipped'); process.exit(0); }
const block = sc.pricing({ title: 'Plans', tiers: [{ name: 'Free', price: 0, items: ['One room'] }, { name: 'Pro', price: '$5', per: 'month', highlight: true }], own: {
    licence: 'AGPL-3.0-or-later', source: 'https://github.com/OpenVibers/OpenVibe.Live', licenceHref: '/LICENSE', selfHost: '/docs/self-host',
} });
const THEMES = {
    dark: '--bg-primary:#0b1220;--bg-secondary:#101828;--text-primary:#e6edf7;--text-secondary:#96a7c2;--accent-light:#60a5fa',
    light: '--bg-primary:#ffffff;--bg-secondary:#f3f5f9;--text-primary:#111827;--text-secondary:#374151;--accent-light:#1d4ed8',
};
const server = http.createServer((req, res) => {
    const theme = THEMES[new URL(req.url, 'http://x').searchParams.get('t')] || THEMES.dark;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>:root{${theme}}body{margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font-family:sans-serif}${sc.CSS}</style><body>${block}</body>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-sc-own-')) });
    try {
        for (const [width, height] of [[390, 844], [1280, 900]]) {
            for (const t of ['dark', 'light']) {
                const page = await h.openPage(browser, await browser.newContext(), { width, height });
                await page.goto(`http://127.0.0.1:${server.address().port}/?t=${t}`, { maxMs: 6000 });
                const got = await page.evaluate(`(() => {
                    const own = document.querySelector('.sc-own');
                    const links = [...own.querySelectorAll('a')].map((a) => a.getBoundingClientRect().height);
                    const items = [...own.querySelectorAll('.sc-own-i')].map((i) => i.getBoundingClientRect());
                    const p = getComputedStyle(own.querySelector('.sc-own-i p')).color;
                    const a = getComputedStyle(own.querySelector('.sc-own-links a')).color;
                    const bg = getComputedStyle(own.querySelector('.sc-own-i')).backgroundColor;
                    return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, links, n: items.length,
                        tops: new Set(items.map((r) => Math.round(r.top))).size, p, a, bg };
                })()`);
                const where = `${width} px, ${t}`;
                assert.ok(got.sw <= got.cw, `${where}: no sideways scroll (${got.sw} > ${got.cw})`);
                assert.equal(got.n, 3, `${where}: three items`);
                assert.ok(got.links.length === 4 && got.links.every((x) => x >= 44), `${where}: every link is 44 px tall (${got.links})`);
                if (width === 390) assert.equal(got.tops, 3, `${where}: one column on a phone`);
                else assert.equal(got.tops, 1, `${where}: one row on a computer`);
                const want = t === 'dark' ? ['rgb(150, 167, 194)', 'rgb(96, 165, 250)', 'rgb(16, 24, 40)'] : ['rgb(55, 65, 81)', 'rgb(29, 78, 216)', 'rgb(243, 245, 249)'];
                assert.deepEqual([got.p, got.a, got.bg], want, `${where}: colours come from the theme's tokens`);
                await page.close();
            }
        }
        console.log('showcase-pricing-own-chrome: 390 and 1280 px, dark and light, 44 px links, no sideways scroll');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
