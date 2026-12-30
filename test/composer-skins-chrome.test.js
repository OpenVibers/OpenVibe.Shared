'use strict';
const serveCss = require('./helpers/serve-css');
// Composer skins (4.364.0; the owner, 2026-12-05: "make the composer look way nicer and like make it like adjustable on a
// per site basis"). In a real headless Chrome, comment composers mounted side by side:
//   - with no skin the box is as before (comment preset: 18 px corners, a border);
//   - data-ovc-skin on an ancestor and mount({ skin }) both apply: flat has no border and a tinted fill, classic has
//     10 px corners, raised has a shadow;
//   - a site's own token (--ovc-radius on the host) wins, and the send button takes --ovc-send-bg.
// Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-skins-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="plain"></div><div data-ovc-skin="flat"><div id="flat"></div></div><div id="classic"></div><div id="raised"></div>
<div id="own" style="--ovc-radius: 4px; --ovc-send-bg: rgb(255, 0, 0)"></div>
<script src="/ov-composer.js"></script>
<script>
const m = (id, o = {}) => OpenVibeComposer.mount(document.getElementById(id), { preset: 'comment', onSubmit: async () => true, ...o });
m('plain'); m('flat'); m('classic', { skin: 'classic' }); m('raised', { skin: 'raised' }); m('own');
window.ready = true;
</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-skins-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        const end = Date.now() + 5000;
        while (Date.now() < end && !(await page.evaluate('document.querySelectorAll("form.ovc-v2").length === 5'))) await new Promise((r) => setTimeout(r, 40));
        const look = await page.evaluate(`Object.fromEntries(['plain', 'flat', 'classic', 'raised', 'own'].map((id) => {
            const f = document.querySelector('#' + id + ' form'); const cs = getComputedStyle(f); const send = f.querySelector('.ovt-send');
            return [id, { radius: cs.borderTopLeftRadius, border: cs.borderTopColor, bg: cs.backgroundColor, shadow: cs.boxShadow, send: send ? getComputedStyle(send).backgroundImage : '' }];
        }))`);
        assert.equal(look.plain.radius, '18px', `no skin: the comment box keeps its 18 px corners (${JSON.stringify(look.plain)})`);
        assert.notEqual(look.plain.border, 'rgba(0, 0, 0, 0)', 'no skin: it has its border');
        assert.equal(look.flat.border, 'rgba(0, 0, 0, 0)', `flat (from an ancestor): no border (${JSON.stringify(look.flat)})`);
        assert.notEqual(look.flat.bg, look.plain.bg, 'flat: its own tinted fill');
        assert.equal(look.classic.radius, '10px', `classic (mount option): 10 px corners (${JSON.stringify(look.classic)})`);
        assert.notEqual(look.raised.shadow, 'none', 'raised: a shadow');
        assert.equal(look.plain.shadow, 'none', 'no skin: no shadow at rest');
        assert.equal(look.own.radius, '4px', 'a site token wins');
        assert.match(look.own.send, /rgb\(255, 0, 0\)|color\(srgb 1 0 0/, `the send button takes --ovc-send-bg (${look.own.send.slice(0, 120)})`);
        console.log('composer-skins-chrome: default look unchanged; flat, classic and raised apply from an ancestor or mount({ skin }); site tokens win: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
