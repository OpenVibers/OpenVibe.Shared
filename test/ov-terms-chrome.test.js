'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('openvibe-shared/browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-terms-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

(async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'ov-terms.js'));
    const server = http.createServer((req, res) => {
        if (req.url === '/shared/ov-terms.js') {
            res.setHeader('Content-Type', 'text/javascript');
            return res.end(source);
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', "script-src 'self'; require-trusted-types-for 'script'; trusted-types 'none'");
        res.end('<!doctype html><main><p title="Version > Cloudflare Tunnel">Cloudflare Tunnel</p><h2>Next</h2>' +
            '<p data-ov-noterms>Cloudflare Tunnel<p>Cloudflare Tunnel</p>' +
            '<p>More on <em>Live</em>; <code>Cloudflare Tunnel</code>.</p>' +
            '<textarea>literal </div> and Cloudflare Tunnel</textarea></main><script src="/shared/ov-terms.js"></script>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-terms-chrome-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir: tmp });
        const context = await browser.newContext();
        try {
            const page = await h.openPage(browser, context, { width: 390, height: 844 });
            await page.goto(base + '/', { maxMs: 15000 });
            const result = JSON.parse(await page.evaluate("(() => {\n                const main = document.querySelector('main');\n                const matcher = OVTerms.compile([\n                    { id: 'cloud', label: 'Cloudflare Tunnel', url: '/wiki/cloudflare' },\n                    { id: 'live', label: 'Live', url: '/live' },\n                ]);\n                let violated = false;\n                document.addEventListener('securitypolicyviolation', () => { violated = true; });\n                const mentions = OVTerms.linkDom(main, { matcher, density: 0 });\n                const linked = [...main.querySelectorAll('a.ov-term')];\n                return JSON.stringify({\n                    title: main.querySelector('p[title]').getAttribute('title'),\n                    marks: linked.map(a => [a.parentElement.localName, a.getAttribute('href'), a.textContent]),\n                    noterms: main.querySelector('[data-ov-noterms]').innerHTML,\n                    code: main.querySelector('code').innerHTML,\n                    textarea: main.querySelector('textarea').value,\n                    mentions: mentions.map(t => t.id),\n                    violated,\n                });\n            })()"));
            assert.deepStrictEqual(result, {
                title: 'Version > Cloudflare Tunnel',
                marks: [['p', '/wiki/cloudflare', 'Cloudflare Tunnel'], ['p', '/wiki/cloudflare', 'Cloudflare Tunnel'], ['em', '/live', 'Live']],
                noterms: 'Cloudflare Tunnel',
                code: 'Cloudflare Tunnel',
                textarea: 'literal </div> and Cloudflare Tunnel',
                mentions: ['cloud', 'live'],
                violated: false,
            });
        } finally { await context.dispose(); }
    } finally {
        if (browser) await browser.close();
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(tmp, { recursive: true, force: true });
    }
    console.log('ov-terms-chrome: actual HTML parsing and DOM linking pass with Trusted Types enforcement');
})().catch((error) => { console.error(error); process.exit(1); });
