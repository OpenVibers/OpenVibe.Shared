'use strict';
const serveCss = require('./helpers/serve-css');
// A box the kit gives Try examples rotates those, never the network's trending searches (4.448.0, UI note #1440:
// dig.openvibe.tools' Domain box showed "Nike Dri-FIT Indy Bra" while its Try chips were real domains). In a real
// headless Chrome, on a page shaped like a kit tool (a form, the box, Try chips aimed at it by data-ovk-for):
// - the suggestion line shows a Try example, never a trending search;
// - no chips open on focus (the examples are already under the box).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-try-examples-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const TRIES = ['openvibe.network', 'wikipedia.org', 'example.com'];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dig</title><link rel="icon" href="data:,">
<style>body{margin:0;font:16px/1.4 sans-serif;padding:40px 16px}input{box-sizing:border-box;font:inherit;height:48px;border:1px solid #888;border-radius:14px;padding:0 14px;width:340px}</style>
<script>window.OV_TRENDING_API = location.origin + '/api/frame';</script></head>
<body><main><h1>Online dig</h1><div class="ovk-tool-card"><form class="ovk-tool-form" method="get" action="?" onsubmit="event.preventDefault()"><label for="search-input">Domain</label>
<input id="search-input" name="q" type="text" placeholder="example.com" required>
<p class="ovk-try"><span>Try</span>${TRIES.map((t) => `<a href="?q=${t}" data-ovk-try="${t}" data-ovk-name="q" data-ovk-for="#search-input">${t}</a>`).join('')}</p></form></div></main>
<script src="/ov-trending.js"></script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    if (u.pathname === '/api/frame/trending') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ trending: [{ query: 'Nike Dri-FIT Indy Bra' }, { query: 'qr codes' }] })); }
    if (u.pathname === '/api/frame/searched') { res.writeHead(204); return res.end(); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-try-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 700 });
        await p.goto(`${base}/`);
        const seen = new Set();
        for (let i = 0; i < 12; i++) {
            const t = await p.evaluate(`(() => { const g = [...document.querySelectorAll('.ovt-ghost')].find((x) => !x.hidden); return g ? g.textContent.trim() : ''; })()`);
            if (t) seen.add(t);
            await pause(400);
        }
        const lines = [...seen];
        assert.ok(lines.length > 0, 'the box shows a suggestion line');
        assert.ok(lines.every((t) => TRIES.some((x) => t.includes(x))), `only the Try examples: ${JSON.stringify(lines)}`);
        assert.ok(!lines.some((t) => /Nike|qr codes/i.test(t)), 'never the trending searches');
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
        await p.evaluate(`document.getElementById('search-input').focus(), 1`);
        await pause(500);
        const chips = await p.evaluate(`(() => { const c = document.querySelector('.ovt-chips'); return !!c && !c.hidden && c.getBoundingClientRect().height > 0; })()`);
        assert.strictEqual(chips, false, 'no chips on focus: the examples are under the box already');
        console.log(`trending-try-examples-chrome: ok (${lines.join(' / ')})`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
