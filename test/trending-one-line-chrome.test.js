'use strict';
const serveCss = require('./helpers/serve-css');
// A box's suggestion lines change one at a time (4.450.0, UI note #1260: on Exchange's /models at 390 px the outgoing and
// incoming model names drew over each other). Under Calm the lines move a third as far (--ov-move .35), so a crossfade
// left both half visible in the same place. In a real headless Chrome, sampling every 30 ms through two turns: no frame
// shows two lines that are both visible and overlap inside the box.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-one-line-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const ITEMS = ['claude-opus-5-5', 'gpt-5-nano', 'deepseek-flash', 'llama-4-scout'];
const PAGE = `<!doctype html><html lang="en" style="--ov-move:.35"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Models</title><link rel="icon" href="data:,">
<style>body{margin:0;font:16px/1.4 sans-serif;padding:40px 16px}input{box-sizing:border-box;font:inherit;height:48px;border:1px solid #888;border-radius:14px;padding:0 14px;width:340px}</style></head>
<body><main><h1>Models</h1><form role="search" onsubmit="event.preventDefault()"><input id="q" name="q" type="search" placeholder="Search models" data-ov-trending-items='${JSON.stringify(ITEMS)}'></form></main>
<script src="/ov-trending.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-one-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p.goto(`${base}/`);
        // Sample inside the page: lines visible (opacity > .05) whose boxes overlap inside the ghost.
        const r = await p.evaluate(`new Promise((done) => {
            let frames = 0, crossed = 0, turns = 0, last = '';
            const end = Date.now() + 7500;
            const tick = () => {
                const g = [...document.querySelectorAll('.ovt-ghost')].find((x) => !x.hidden);
                if (g) {
                    const box = g.getBoundingClientRect();
                    const vis = [...g.querySelectorAll('.ovt-line')].map((l) => ({ o: parseFloat(getComputedStyle(l).opacity), r: l.getBoundingClientRect(), t: l.textContent }))
                        .filter((x) => x.o > 0.05 && x.r.bottom > box.top + 2 && x.r.top < box.bottom - 2);
                    frames++;
                    if (vis.length > 1 && vis[0].r.bottom > vis[1].r.top + 2 && vis[1].r.bottom > vis[0].r.top + 2) crossed++;
                    const now = vis.map((x) => x.t).join('|');
                    if (vis.length === 1 && now !== last) { turns++; last = now; }
                }
                if (Date.now() < end) setTimeout(tick, 30); else done({ frames, crossed, turns });
            };
            tick();
        })`);
        assert.ok(r.frames > 100, `sampled: ${JSON.stringify(r)}`);
        assert.ok(r.turns >= 2, `the line turned at least once: ${JSON.stringify(r)}`);
        assert.strictEqual(r.crossed, 0, `no two visible lines overlap: ${JSON.stringify(r)}`);
        console.log(`trending-one-line-chrome: ok (${r.frames} frames, ${r.turns - 1} turns, none crossed)`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
