'use strict';
// A kit tab strip with more hidden at its end nudges once on a touch screen when it first comes into view (4.446.0;
// Codex's UI note #1391: Design's format tabs ended at Flutter behind a faint fade, with Figma and JSON out of sight).
// In a real headless Chrome:
// - touch: the strip moves along and comes back to its start;
// - touch with motion off: it never moves (the fade still says it);
// - a mouse and keyboard computer: it never moves.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-tabs-nudge-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const TABS = ['CSS', 'Tailwind', 'Android', 'iOS', 'Flutter', 'Figma', 'JSON'].map((t, i) => `<a href="#${t}"${i === 0 ? ' aria-current="page"' : ''}>${t}</a>`).join('');
const page = (motion) => `<!doctype html><html lang="en"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tabs</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css">
<style>.ovk-tabs{display:flex;gap:4px;overflow-x:auto;white-space:nowrap;scrollbar-width:none;width:320px}.ovk-tabs a{flex:none;padding:12px 20px}</style></head>
<body><nav class="ovk-tabs" aria-label="Formats">${TABS}</nav><script src="/kit-web.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('motion'))); }
    const file = { '/kit.css': 'text/css', '/kit-web.js': 'text/javascript' }[u.pathname];
    if (file) { res.writeHead(200, { 'content-type': file }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

// The furthest the strip moved in the first 2 s, and where it ended.
const WATCH = `new Promise((done) => { const s = document.querySelector('.ovk-tabs'); let max = 0; const end = performance.now() + 2000;
    const look = () => { max = Math.max(max, s.scrollLeft); if (performance.now() < end) requestAnimationFrame(look); else done({ max: Math.round(max), last: Math.round(s.scrollLeft), more: s.getAttribute('data-ovk-more') }); };
    requestAnimationFrame(look); })`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kit-tabs-nudge-')) });
    try {
        // The harness emulates a touch screen below 700 px wide.
        const run = async (width, query = '') => {
            const pg = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await pg.goto(`${base}/${query}`);
            return pg.evaluate(WATCH);
        };
        const touch = await run(390);
        assert.strictEqual(touch.more, 'end', 'more hidden at the end');
        assert.ok(touch.max >= 20, `touch: the strip nudged (${touch.max} px)`);
        assert.ok(touch.last <= 4, `and came back to its start (${touch.last} px)`);
        const still = await run(390, '?motion=off');
        assert.strictEqual(still.max, 0, 'motion off: never moves');
        const desk = await run(1280);
        assert.strictEqual(desk.max, 0, 'a mouse and keyboard: never moves');
        console.log(`kit-tabs-nudge-chrome: ok (touch ${touch.max} px and back)`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
