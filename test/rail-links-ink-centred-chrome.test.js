'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const kit = require('../kit');
const h = require('../browser-harness');
const { auditPage, assertAligned, pseudoStates, stateFindings, keepRed } = require('../scripts/icon-alignment');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('rail-links-ink-centred-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const labels = ['See all', 'All of Pulse', 'Browse games', 'Latest pastes'];
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css">
<style>@font-face{font-family:Nunito;src:url(/ov-brand.woff2);font-weight:700 900}
body{margin:16px;background:#fff;color:#111;font:16px Arial;--ovk-accent:#1366ac}
@media(prefers-color-scheme:dark){body{background:#111;color:#fff;--ovk-accent:#8dccff}}
.ovk-rail-head{color:inherit}.ovk-rail:nth-child(n+5){font-family:Nunito,Arial}</style>
${labels.concat(labels).map((label, i) => kit.rail({ id: 'rail-' + i, title: 'Library', more: { href: '#library', label }, items: ['<span>One item</span>'] })).join('')}`;
const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://localhost').pathname;
    if (['/kit.css', '/room.css', '/ov-brand.woff2'].includes(file)) {
        res.setHeader('content-type', file.endsWith('.css') ? 'text/css' : 'font/woff2');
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
            await page.evaluate('document.fonts.ready.then(()=>true)');
            let baseline;
            for (const state of ['default', 'hover', 'focus', 'active']) {
                const selectors = await page.evaluate('[...document.querySelectorAll(".ovk-rail")].map(el=>"#"+el.id+" .ovk-rail-more")');
                await pseudoStates(page, selectors.map(selector => ({ selector, states: state === 'default' ? [] : state === 'focus' ? ['focus', 'focus-visible'] : [state] })));
                await page.settle({ minMs: 200, maxMs: 500 });
                // ICON_AUDIT_RED (the macOS leg): a red state keeps its screenshots and findings, a green one none.
                const red = process.env.ICON_AUDIT_RED;
                const result = await keepRed(red, `rail-links-${width}-${theme}-${state}`, async (seen) => {
                    const result = seen(await auditPage(page, { root: '.ovk-rail-more', fullPage: true, evidence: !!(process.env.ICON_AUDIT_EVIDENCE || red) }));
                    if (baseline) result.findings.push(...stateFindings(baseline, result)); else baseline = result;
                    assert.equal(result.measured, 8, 'four labels in each font are painted');
                    assertAligned(result, `rail links ${width} ${theme} ${state}`);
                    return result;
                });
                if (process.env.ICON_AUDIT_EVIDENCE && state === 'default') {
                    fs.mkdirSync(process.env.ICON_AUDIT_EVIDENCE, { recursive: true });
                    for (const [index, frame] of result.captures.entries()) fs.writeFileSync(path.join(process.env.ICON_AUDIT_EVIDENCE, `rail-${width}-${theme}-${index + 1}.png`), Buffer.from(frame.screenshot, 'base64'));
                }
            }
            await page.close(); await context.dispose();
        }
        console.log('Rail arrows meet four labels in system and brand fonts at both widths and themes through every pseudo-state');
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
