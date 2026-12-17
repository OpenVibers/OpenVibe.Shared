'use strict';
const serveCss = require('./helpers/serve-css');
// The footer sits at the window's bottom on a short page (4.386.0; the owner, 12-09, on OpenRestream's "Stream not
// found": "kinda ugly if the page height isnt tall enough … the footer aint out here looking weird"). In a real headless
// Chrome at 1280x900:
//   - a short page: the footer's bottom is the window's bottom, the room above it;
//   - the page grows past the window: the footer follows the content, no added room;
//   - it shrinks again: the footer goes back to the bottom.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('footer-floor-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Short</title></head>
<body style="margin:0;background:#000;color:#fff"><main id="main"><h1>Stream not found</h1><div id="grow"></div></main><footer id="ov-footer" class="ovf"></footer>
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/footer.js"></script>
<script>OpenVibeFooter.init({ service: 'openre', variant: 'compact', mount: '#ov-footer', structuredData: false });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(f)); } res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-footfloor-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        const read = "(() => { const f = document.getElementById('ov-footer').getBoundingClientRect(); return { bottom: Math.round(f.bottom + scrollY), vh: innerHeight, doc: document.documentElement.scrollHeight, h: Math.round(f.height) }; })()";
        await h.eventually(async () => {
            const r = await page.evaluate(read);
            assert.ok(r.h > 0, 'the footer is drawn');
            assert.ok(Math.abs(r.bottom - r.vh) <= 1, `short page: the footer ends at the window's bottom (${r.bottom} of ${r.vh})`);
            assert.ok(r.doc <= r.vh + 1, 'and the page does not scroll');
        });
        // The page grows taller than the window: the footer follows the content, no room added.
        await page.evaluate("document.getElementById('grow').style.height = '2000px'; 1");
        await h.eventually(async () => {
            const r = await page.evaluate(read);
            assert.equal(await page.evaluate("document.getElementById('ov-footer').style.marginTop"), '', 'no added room on a tall page');
            assert.ok(r.doc > r.vh, 'the page scrolls');
        });
        // It shrinks again: back to the bottom.
        await page.evaluate("document.getElementById('grow').style.height = '0px'; 1");
        await h.eventually(async () => {
            const r = await page.evaluate(read);
            assert.ok(Math.abs(r.bottom - r.vh) <= 1, `short again: at the bottom (${r.bottom} of ${r.vh})`);
        });
        console.log('footer-floor-chrome: a short page keeps its footer at the window bottom; a tall page leaves it after the content: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
