'use strict';
const serveCss = require('./helpers/serve-css');
// The suggestion lines are placed again only by a scroll that can move their box (4.444.0). A sideways strip that drifts
// by itself (kit-web data-ovk-scroll="drift") scrolls every frame, and each of those scrolls measured and placed every
// line on the page: openvibe.tools' home, sitting idle, ran 2.2 s of script and 4,000 style recalcs a half-minute. In a
// real headless Chrome:
// - a strip beside the box scrolling every frame for a second: the box is measured only by the line's own slow check
//   (a few times a second), never once a frame;
// - the page's own scroller that holds the box: the line is placed again, and stays on its box.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-own-scrolls-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Own scrolls</title><link rel="icon" href="data:,">
<style>body{margin:0;font:16px/1.4 sans-serif}#pane{height:300px;overflow-y:auto;position:relative}#pane .room{height:900px;padding:40px 16px}
input{box-sizing:border-box;font:inherit;height:48px;border:1px solid #888;border-radius:14px;padding:0 14px;width:340px}
#strip{overflow-x:auto;white-space:nowrap;width:360px}#strip span{display:inline-block;width:160px;height:40px;margin-right:8px;background:#ddd}</style>
<script>window.OV_TRENDING_API = location.origin + '/api/frame';</script></head>
<body><div id="pane"><div class="room"><form action="/search" method="get" onsubmit="event.preventDefault()"><input id="q" name="q" type="search" placeholder="Search the tools" aria-label="Search"></form></div></div>
<nav id="strip">${'<span></span>'.repeat(14)}</nav>
<script src="/ov-trending.js"></script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    if (u.pathname === '/api/frame/trending') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ trending: [{ query: 'qr codes' }, { query: 'unit converter' }, { query: 'json formatter' }] })); }
    if (u.pathname === '/api/frame/searched') { res.writeHead(204); return res.end(); }
    res.writeHead(404); return res.end();
});

// How many times the box was measured (getComputedStyle on it) while `run` scrolls something every frame for `ms`.
const MEASURED = (what, ms) => `(async () => {
    const box = document.getElementById('q');
    const real = window.getComputedStyle; let n = 0;
    window.getComputedStyle = function (el, ...rest) { if (el === box) n += 1; return real.call(this, el, ...rest); };
    const el = document.getElementById('${what}');
    const end = performance.now() + ${ms};
    await new Promise((done) => { const step = () => { el.${what === 'strip' ? 'scrollLeft' : 'scrollTop'} += 2; if (performance.now() < end) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.getComputedStyle = real;
    return n; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-scrolls-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 600 });
        await p.goto(`${base}/`);
        await until(p, `[...document.querySelectorAll('.ovt-ghost')].filter((g) => !g.hidden).length === 1`);
        await pause(400);

        // The strip beside the box, every frame for a second: only the line's own check (every 250 ms) measures the box.
        const byStrip = await p.evaluate(MEASURED('strip', 1000));
        assert.ok(byStrip <= 8, `a strip that holds no box never measures it once a frame (${byStrip} in a second)`);

        // The box's own scroller: the line is placed again with it, and sits on its box.
        const byPane = await p.evaluate(MEASURED('pane', 500));
        assert.ok(byPane > byStrip / 2 && byPane >= 10, `a scroller that holds the box places its line (${byPane} in half a second)`);
        const gap = await p.evaluate(`(() => { const g = [...document.querySelectorAll('.ovt-ghost')].find((x) => !x.hidden); const a = g.getBoundingClientRect(), b = document.getElementById('q').getBoundingClientRect(); return Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)); })()`);
        assert.ok(gap < 4, `the line stays on its box (${gap.toFixed(1)} px off)`);
        console.log(`trending-own-scrolls-chrome: ok (strip ${byStrip}, own scroller ${byPane})`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
