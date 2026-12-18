'use strict';
// S1: measure the actual mark-to-word gap using the linked navbar CSS under a strict style policy.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');

const required = process.env.OV_REQUIRE_CHROME === '1';
if (!h.findChrome()) {
    if (required) { console.error('navbar-brand-gap-chrome: Chrome is required under OV_REQUIRE_CHROME'); process.exit(1); }
    console.log('navbar-brand-gap-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const sitePage = (tld, label) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>OpenVibe.${label}</title><link rel="icon" href="data:,"></head><body><div id="navbar-mount"></div><script src="/navbar.js"></script><script>OpenVibeNavbar.init({ service: ${JSON.stringify(tld)}, user: null, links: [{ label: 'Home', href: '/' }], brand: { tld: ${JSON.stringify(tld)}, tldLabel: ${JSON.stringify(label)} } });</script></body></html>`;
const pages = { '/live': sitePage('live', 'Live'), '/community': sitePage('community', 'Community') };
const assets = {
    '/navbar.js': 'application/javascript',
    '/navbar.css': 'text/css',
    '/ov-brand.woff2': 'font/woff2',
};
const server = http.createServer((req, res) => {
    const at = new URL(req.url, 'http://fixture').pathname;
    if (Object.hasOwn(pages, at)) {
        res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "style-src 'self'" });
        return res.end(pages[at]);
    }
    if (Object.hasOwn(assets, at)) {
        res.writeHead(200, { 'content-type': assets[at] });
        return res.end(fs.readFileSync(path.join(__dirname, '..', at.slice(1))));
    }
    res.writeHead(404); res.end();
});
(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-brand-gap-'));
    const browser = await h.launch({ tmpDir: dir });
    const measurements = [];
    try {
        for (const [width, expected] of [[390, 9], [1280, 10]]) {
            for (const at of Object.keys(pages)) {
                const ctx = await browser.newContext();
                const p = await h.openPage(browser, ctx, { width, height: 844 });
                await p.goto(base + at, { maxMs: 5000 });
                const result = JSON.parse(await p.evaluate(`(async () => {
                    for (let i = 0; i < 40 && !document.querySelector('link#openvibe-navbar-styles')?.sheet; i++) {
                        await new Promise((resolve) => setTimeout(resolve, 50));
                    }
                    const link = document.querySelector('link#openvibe-navbar-styles');
                    if (!link?.sheet) return '{}';
                    const mark = document.querySelector('.flame').getBoundingClientRect();
                    const name = document.querySelector('.name').getBoundingClientRect();
                    return JSON.stringify({
                        actual: name.left - mark.right,
                        css: getComputedStyle(document.querySelector('.ovnav-brand')).gap,
                        href: new URL(link.href).pathname + new URL(link.href).search,
                        styles: document.querySelectorAll('style').length,
                    });
                })()`));
                assert.match(result.href || '', /^\/navbar\.css\?v=[0-9a-f]{12}$/, `${at}/${width}: linked revision`);
                assert.strictEqual(result.styles, 0, `${at}/${width}: no inline style element`);
                assert.strictEqual(result.css, `${expected}px`, `${at}/${width}: CSS gap`);
                assert.ok(Math.abs(result.actual - expected) < 1.5, `${at}/${width}: measured ${result.actual}px`);
                const line = `${at.slice(1)}: ${result.actual}px at ${width}px`;
                measurements.push(line);
                console.log('navbar-brand-gap-chrome: ' + line);
            }
        }
        if (process.env.NAVBAR_GAP_MEASUREMENTS) fs.writeFileSync(process.env.NAVBAR_GAP_MEASUREMENTS, measurements.join('\n') + '\n');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exit(1); });
