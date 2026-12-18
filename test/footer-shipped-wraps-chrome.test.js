'use strict';
const serveCss = require('./helpers/serve-css');
// The footer's "shipped" line on a phone (4.388.0; UI note #384, the 360 px walk of 12-09): one line cut the update's
// title to "Submit a code: one tidy form; an…", so nobody could tell what shipped. In a real headless Chrome:
//   - 360 px: the title sits under "shipped … ago", whole (two lines, nothing hidden), inside the window;
//   - 1280 px: still the one-line pill.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('footer-shipped-wraps-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const SUBJECT = 'Submit a code: one tidy form, and the shop picked for you';
const entries = [{ id: 'chg_1', service: 'coupons', kind: 'feature', subject: SUBJECT, deployed_at: new Date(Date.now() - 4 * 3600e3).toISOString() }];
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Code</title></head>
<body style="margin:0;background:#000;color:#fff;font-family:sans-serif"><main id="main"><h1>A coupon</h1></main><footer id="ov-footer" class="ovf"></footer>
<script>const ENTRIES = ${JSON.stringify(entries)};
window.fetch = (url) => String(url).includes('/api/v1/changelog')
    ? Promise.resolve({ ok: true, status: 200, json: async () => ({ entries: ENTRIES }) })
    : Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/footer.js"></script>
<script>OpenVibeFooter.init({ service: 'coupons', variant: 'compact', mount: '#ov-footer', structuredData: false });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); res.end(fs.readFileSync(f)); return; } res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});
const read = `(() => {
    const a = document.querySelector('.ovf-shipped.ov-shipped-latest'); if (!a || a.hidden) return null;
    const b = a.querySelector('b'); const ar = a.getBoundingClientRect(); const br = b.getBoundingClientRect();
    const line = parseFloat(getComputedStyle(b).lineHeight) || br.height;
    return { text: b.textContent, pillH: Math.round(ar.height), pillR: Math.round(ar.right), vw: innerWidth, bW: Math.round(br.width), aW: Math.round(ar.width),
        clipped: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1, lines: Math.round(br.height / line), below: br.top >= a.querySelector('.ov-shipped-when').getBoundingClientRect().bottom - 2, pr: /\(#\d+\)$/.test(b.textContent) };
})()`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-footship-'));
    const browser = await h.launch({ tmpDir });
    try {
        const phone = await h.openPage(browser, await browser.newContext(), { width: 360, height: 780 });
        await phone.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => {
            const r = await phone.evaluate(read);
            assert.ok(r, 'the shipped line is drawn');
            assert.equal(r.text, SUBJECT);
            assert.ok(!r.clipped, `360 px: the whole title shows (${JSON.stringify(r)})`);
            assert.ok(r.lines <= 2, `in at most two lines (${r.lines})`);
            assert.ok(r.below, 'under "shipped … ago", on its own line');
            assert.ok(r.pillR <= r.vw, `inside the window (${r.pillR} of ${r.vw})`);
        });
        const desk = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await desk.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => {
            const r = await desk.evaluate(read);
            assert.ok(r && r.below && r.lines === 1 && !r.clipped, `1280 px: the change on one line under "Shipped · …" (${JSON.stringify(r)})`);
        });
        console.log('footer-shipped-wraps-chrome: the shipped card: the whole change under "Shipped · … ago", two lines at most on a phone, one on a desktop: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
