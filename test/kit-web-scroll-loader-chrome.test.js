'use strict';
// Scrollbars by default (chat-overhaul §4, 12-16: "Applied by default through kit.css/kit-web.js"): a page
// with only kit-web.js (no ov-scroll script tag of its own) gets ov-scroll loaded beside kit-web.js, once,
// and its scrollers attach. In a real headless Chrome:
// - a [data-ov-scroll] list and strip attach (handles exist), a "off" one does not, ov-scroll.js fetched once;
// - a page with no scroller never fetches ov-scroll.js;
// - a failed ov-scroll.js load leaves the page native and working (no handle, no throw).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-web-scroll-loader-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const ITEMS = '<li style="height:30px">row</li>'.repeat(12);
const CHIPS = '<span style="flex:none;display:inline-block;padding:10px 24px">Chip</span>'.repeat(6);
const page = (body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Kit scroll</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/ov-scroll.css">
<style>#list,#off{height:100px;overflow-y:auto}#strip{display:flex;overflow-x:auto;width:300px}</style></head>
<body>${body}<script src="/kit-web.js"></script></body></html>`;
const WITH = page(`<ul id="list" data-ov-scroll="overlay">${ITEMS}</ul><div id="strip" data-ov-scroll="strip">${CHIPS}</div><ul id="off" data-ov-scroll="off">${ITEMS}</ul>`);
const WITHOUT = page('<p>plain</p>');

let scrollStatus = 200;
const hits = { scroll: 0 };
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/with') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(WITH); }
    if (u.pathname === '/without') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(WITHOUT); }
    if (u.pathname === '/ov-scroll.js') {
        hits.scroll++;
        if (scrollStatus !== 200) { res.writeHead(scrollStatus); return res.end('no'); }
        res.writeHead(200, { 'content-type': 'text/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, 'ov-scroll.js')));
    }
    const file = { '/kit.css': 'text/css', '/kit-web.js': 'text/javascript', '/ov-scroll.css': 'text/css' }[u.pathname];
    if (file) { res.writeHead(200, { 'content-type': file }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-kit-scroll-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); };
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 400, height: 600 });
        await p.goto(`${base}/with`);
        await until(p, `window.OpenVibeScroll && OpenVibeScroll.handleOf(document.getElementById('list')) && OpenVibeScroll.handleOf(document.getElementById('strip'))`);
        assert.strictEqual(await p.evaluate(`OpenVibeScroll.handleOf(document.getElementById('off'))`), null, 'data-ov-scroll="off" stays unattached');
        assert.strictEqual(hits.scroll, 1, `ov-scroll.js fetched once, got ${hits.scroll}`);
        await p.close();

        const p2 = await h.openPage(browser, ctx, { width: 400, height: 600 });
        await p2.goto(`${base}/without`);
        await pause(700);
        assert.strictEqual(await p2.evaluate(`typeof window.OpenVibeScroll`), 'undefined', 'no scroller: ov-scroll never loads');
        assert.strictEqual(hits.scroll, 1, `no scroller: no further fetch, got ${hits.scroll}`);
        await p2.close();

        scrollStatus = 404;
        const p3 = await h.openPage(browser, ctx, { width: 400, height: 600 });
        await p3.goto(`${base}/with`);
        await until(p3, `document.getElementById('ov-scroll-loader') !== null`);
        await pause(700);
        assert.strictEqual(await p3.evaluate(`typeof window.OpenVibeScroll`), 'undefined', 'failed load: stays native');
        assert.strictEqual(await p3.evaluate(`document.getElementById('list') !== null`), true, 'failed load: page content intact');
        await p3.close();
        console.log('kit-web-scroll-loader-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
