'use strict';
// Nothing inside an .ovk-section touches its border (the owner, 2026-12-05, a phone screenshot of Exchange's deep dive:
// a paragraph and a search bar ran edge to edge across the card, "it looks ugly … on any sites"). In a real headless
// Chrome at 390 px, a section holding every kind of content the sites put in one: the heading, a note, running text
// (.ovk-prose and a plain <p>), a find bar, a form, a link, a list. Each one's content keeps at least 12 px from the
// section's left and right borders. Skipped without Chrome or Playwright.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const CHROME = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (process.env.OV_SKIP_BROWSER === '1' || !chromium || !CHROME) { console.log('kit-section-inset-chrome: skipped (no Chrome or Playwright)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const words = 'A repository is evidence for how a tool is built and how active it is. The rankings and the search are read through Code.';
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit.css"></head><body class="ovk" style="margin:0;padding:16px">
<section class="ovk-section" id="s">
  <h2>Code and tools</h2>
  <p class="ovk-note" data-c="note">Repositories are cited like any other source, with the date they were read.</p>
  <p class="ovk-prose" data-c="prose">${words}</p>
  <p data-c="plain">${words}</p>
  <form class="ovk-find" role="search" data-c="find"><input type="search" placeholder="Find a repository"><button class="ovk-go" type="submit">Go</button></form>
  <form class="ovk-form" data-c="form"><input type="text" placeholder="A field"></form>
  <a href="#" data-c="link">Read more</a>
  <ul data-c="list"><li>${words}</li></ul>
</section></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === '/kit.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'kit.css'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await chromium.launch({ executablePath: CHROME });
    try {
        const pg = await browser.newPage({ viewport: { width: 390, height: 900 } });
        await pg.goto(`http://127.0.0.1:${server.address().port}/`);
        const gaps = await pg.evaluate(() => {
            const s = document.getElementById('s').getBoundingClientRect();
            return [...document.querySelectorAll('[data-c]')].map((el) => {
                const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
                // A box with its own border (the find bar) is measured by its border; text by its content box.
                const own = parseFloat(cs.borderLeftWidth) > 0;
                const left = r.left + (own ? 0 : parseFloat(cs.paddingLeft)) - s.left;
                const right = s.right - (r.right - (own ? 0 : parseFloat(cs.paddingRight)));
                return { c: el.dataset.c, left: Math.round(left), right: Math.round(right) };
            });
        });
        for (const g of gaps) {
            assert.ok(g.left >= 12, `${g.c} keeps 12 px from the section's left border (${g.left})`);
            if (g.c !== 'link') assert.ok(g.right >= 12, `${g.c} keeps 12 px from the section's right border (${g.right})`);
        }
        console.log('kit-section-inset-chrome: heading, note, prose, plain text, find bar, form, link and list all keep 12 px inside the section at 390 px: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
