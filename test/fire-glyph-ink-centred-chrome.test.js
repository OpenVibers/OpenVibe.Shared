'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const h = require('../browser-harness');
const { auditPage, assertAligned, keepRed } = require('../scripts/icon-alignment');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('fire-glyph-ink-centred-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:20px;background:#fff;color:#111}@media(prefers-color-scheme:dark){body{background:#111;color:#fff}}
section{margin:12px 0}button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:0;background:#8883;color:inherit}
button i{width:var(--size)!important;height:var(--size)!important}</style>
${[20, 26].flatMap(size => ['ovg-line', 'ovg-solid'].map(kind => `<section><button style="--size:${size}px" aria-label="Fire ${size} ${kind}"><i data-ov-icon="fire" class="${kind}"></i></button></section>`)).join('')}
<script src="/ov-glyphs.js"></script>`;
const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://localhost').pathname;
    if (['/ov-glyphs.js', '/ov-glyphs.css'].includes(file)) {
        res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : 'application/javascript');
        res.end(fs.readFileSync(path.join(__dirname, '..', file.slice(1))));
    } else { res.setHeader('content-type', 'text/html'); res.end(html); }
});
(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await h.launch({});
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 900 });
            await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 2, mobile: width < 700 });
            await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
            await page.goto('http://127.0.0.1:' + server.address().port + '/');
            // ICON_AUDIT_RED (the macOS leg): a red state keeps its screenshot and findings, a green one none.
            const red = process.env.ICON_AUDIT_RED;
            await keepRed(red, `fire-glyph-${width}-${theme}`, async (seen) => {
                const result = seen(await auditPage(page, { evidence: !!red }));
                assert.equal(result.measured, 4, 'outline and solid fire at both 20 and 26 px are painted');
                assertAligned(result, `fire ${width} ${theme}`);
            });
            await page.close();
            await context.dispose();
        }
        console.log('fire outline and solid painted ink stays centred at 20 and 26 px');
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
