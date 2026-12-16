'use strict';
// A sideways strip says it scrolls on every site with the kit (4.444.0): kit.css carries the edge fades kit-web.js asks
// for (is-more-start / is-more-end), which were only in room.css, so a site with the kit but not the room shell (Live)
// drew no cue at all (UI note #1200: AI Moments' filters cut "Recaps" off with nothing saying the row scrolls). In a real
// headless Chrome, with kit.css alone:
// - a strip with more to the right fades at its right edge; scrolled to the middle, at both; at its end, at its left;
// - a strip that fits has no fade;
// - nothing moves: the strips keep their size.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-scroll-fade-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CHIP = '<span style="flex:none;display:inline-block;padding:10px 24px;border:1px solid #888;border-radius:20px">Filter</span>';
const PAGE = `<!doctype html><html lang="en" data-ov-motion="off"><head><meta charset="utf-8"><title>Strips</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css">
<style>.row{display:flex;gap:8px;overflow-x:auto;width:300px;scrollbar-width:none}</style></head>
<body><div class="row" id="more" data-ovk-scroll data-ovk-scroll-bar="off">${CHIP.repeat(6)}</div>
<div class="row" id="fits" data-ovk-scroll data-ovk-scroll-bar="off">${CHIP}</div>
<script src="/kit-web.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const file = { '/kit.css': 'text/css', '/kit-web.js': 'text/javascript' }[u.pathname];
    if (file) { res.writeHead(200, { 'content-type': file }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

const STATE = `(() => { const m = (id) => { const e = document.getElementById(id); const cs = getComputedStyle(e); return { mask: cs.maskImage || cs.webkitMaskImage, h: e.getBoundingClientRect().height, cls: e.className }; };
    return { more: m('more'), fits: m('fits') }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kit-fade-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); };
    try {
        // Motion off: the fades still say it, and no nudge moves the strip while the test reads it.
        const p = await h.openPage(browser, await browser.newContext(), { width: 400, height: 500 });
        await p.goto(`${base}/`);
        const before = await p.evaluate(`({ more: document.getElementById('more').getBoundingClientRect().height, fits: document.getElementById('fits').getBoundingClientRect().height })`);
        await until(p, `document.getElementById('more').classList.contains('is-more-end')`);
        let s = await p.evaluate(STATE);
        assert.match(s.more.mask, /linear-gradient/, `more to the right: the right edge fades (${s.more.mask})`);
        assert.ok(!/is-more-start/.test(s.more.cls));
        assert.strictEqual(s.fits.mask, 'none', 'a strip that fits has no fade');
        assert.deepStrictEqual([s.more.h, s.fits.h], [before.more, before.fits], 'nothing moves');
        await p.evaluate(`document.getElementById('more').scrollLeft = 120`);
        await until(p, `document.getElementById('more').classList.contains('is-more-start') && document.getElementById('more').classList.contains('is-more-end')`);
        s = await p.evaluate(STATE);
        assert.strictEqual((s.more.mask.match(/transparent|rgba\(0, 0, 0, 0\)/g) || []).length, 2, `in the middle: both edges (${s.more.mask})`);
        await p.evaluate(`(() => { const e = document.getElementById('more'); e.scrollLeft = e.scrollWidth; })()`);
        await until(p, `!document.getElementById('more').classList.contains('is-more-end')`);
        s = await p.evaluate(STATE);
        assert.match(s.more.mask, /linear-gradient/, 'at the end: the left edge fades');
        console.log('kit-scroll-fade-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
