'use strict';
// Sideways strips say they scroll (11-09, the owner: "it's not very apparent you can horizontal scroll… a little bounce…
// or auto scroll until you tap"), in a real headless Chrome: a kit rail's track and any [data-ovk-scroll] get edge fades
// where more is hidden and a position bar under them; data-ovk-scroll="drift" peeks once by itself, then holds still,
// and a touch stops the peek at once; a strip with nothing hidden shows neither. Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('rails-scroll-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const chips = (n) => Array.from({ length: n }, (_, i) => `<span style="flex:none;padding:10px 16px;border:1px solid #444;border-radius:999px">Chip number ${i + 1}</span>`).join('');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Rails</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head><body style="margin:0;padding:16px">
<div id="plain" data-ovk-scroll style="display:flex;gap:8px">${chips(12)}</div>
<div id="drift" data-ovk-scroll="drift" style="display:flex;gap:8px;margin-top:24px">${chips(12)}</div>
<div id="short" data-ovk-scroll style="display:flex;gap:8px;margin-top:24px">${chips(1)}</div>
<div style="height:3000px"></div>
<section id="farsec" style="content-visibility:auto;contain-intrinsic-size:auto 200px"><div id="far" data-ovk-scroll style="display:flex;gap:8px">${chips(12)}</div></section>
<script src="/kit-web.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/kit.css' || u.pathname === '/room.css' || u.pathname === '/kit-web.js') { res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-rails-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        // A browser with no fine pointer gets the one nudge (along and back, done about 1.2 s after the strip is seen), under
        // Calm too since 4.183.0 (a macOS runner asks for less motion and used to skip it): read the edges after it.
        await wait(1600);
        const first = await p.evaluate(`({ endFade: document.getElementById('plain').classList.contains('is-more-end'), startFade: document.getElementById('plain').classList.contains('is-more-start'),
            bar: !document.querySelector('#plain + .ovk-scroll-bar').hidden, shortBar: document.querySelector('#short + .ovk-scroll-bar').hidden, shortFade: document.getElementById('short').classList.contains('is-more-end') })`);
        assert.ok(first.endFade && !first.startFade, `the far edge fades where more is hidden (${JSON.stringify(first)})`);
        assert.ok(first.bar, 'a position bar under a strip with more');
        assert.ok(first.shortBar && !first.shortFade, 'a strip with nothing hidden shows neither');
        await p.evaluate("document.getElementById('plain').scrollLeft = 99999");
        await wait(150);
        const end = await p.evaluate(`({ endFade: document.getElementById('plain').classList.contains('is-more-end'), startFade: document.getElementById('plain').classList.contains('is-more-start'), thumb: document.querySelector('#plain + .ovk-scroll-bar > i').style.transform })`);
        assert.ok(!end.endFade && end.startFade, 'at the end only the near edge fades');
        assert.ok(/translateX\((?!0%)/.test(end.thumb), `the bar's thumb moved (${end.thumb})`);
        // A strip in a section that skips its rendering off screen is not measured until it comes near (4.327.0: reading it
        // made the browser render the whole section), then it fades like any other.
        assert.strictEqual(await p.evaluate("document.getElementById('far').classList.contains('is-more-end')"), false, 'far below in a skipped section: not measured yet');
        await p.evaluate("document.getElementById('farsec').scrollIntoView()");
        await eventually(async () => assert.ok(await p.evaluate("document.getElementById('far').classList.contains('is-more-end')"), 'near: measured, its far edge fades'));
        // Drift: one peek by itself (out and back), then still for good; a touch stops the peek at once.
        // A slow runner (CI) gets more time. Calm shortens the peek, it does not remove it.
        const q = await h.openPage(browser, context, { width: 390, height: 844 });
        await q.goto(`${base}/`);
        let seen = 0;
        for (let i = 0; i < 50 && !seen; i++) { await wait(100); seen = await q.evaluate("document.getElementById('drift').scrollLeft"); }
        assert.ok(seen > 0, `a drifting strip peeks by itself (reached ${seen})`);
        await eventually(async () => assert.strictEqual(await q.evaluate("document.getElementById('drift').scrollLeft"), 0, 'the peek glides back'));
        await wait(2000);
        assert.strictEqual(await q.evaluate("document.getElementById('drift').scrollLeft"), 0, 'and then holds still without a touch');
        await q.goto(`${base}/`);
        await wait(450);
        await q.evaluate("document.getElementById('drift').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
        const c = await q.evaluate("document.getElementById('drift').scrollLeft");
        await wait(700);
        await eventually(async () => assert.strictEqual(await q.evaluate("document.getElementById('drift').scrollLeft"), c, 'and a touch stops the peek'));
        await q.close();
        console.log('rails-scroll-chrome: edge fades, the position bar, one drift peek then still, nothing on a short strip');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
