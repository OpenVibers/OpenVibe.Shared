'use strict';
// A hold that has nothing to show is the browser's (ov-card-preview.js), at 390 px with touch in real headless Chrome;
// skipped without Chrome. OpenVibe.Live already writes data-ov-preview on its paste cards, as the JSON of an OvPreview tip
// (server/seo/pages.js, public/js/app-channel.js), and a live card under Calm has only an HLS playlist and no still. A
// finger held on either for 350 ms played nothing, yet the hold was taken as a preview's: the link's menu was held back,
// the card was pressed (no callout, no selection), and the lift was swallowed, so the next tap of the page's own was eaten
// too. Now such a hold leaves the card alone: the menu, the lift and the next click are the page's.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ov-card-preview-no-media-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const card = 'display:block;width:340px;height:190px;margin:16px';
const PAGE = (calm) => `<!doctype html><html lang="en"${calm ? ' data-ov-motion="reduced"' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Holds</title><link rel="icon" href="data:,"></head>
<body style="margin:0"><a id="paste" href="/p/1" style="${card}" data-ov-preview='{"kind":"paste","title":"A paste","lines":["const a = 1;"]}'>A paste</a>
<a id="live" href="/c/live" style="${card}" data-ov-preview-hls="/live/index.m3u8">A live card</a>
<script>
  window.__opened = []; window.__events = []; window.__lifts = []; window.__due = 0;
  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) { window.__opened.push(a.getAttribute('href')); e.preventDefault(); } });
  document.addEventListener('ov:card-preview', (e) => window.__events.push([e.target.id, e.detail.on]));
  window.addEventListener('touchend', (e) => window.__lifts.push(e.defaultPrevented));
  const st = window.setTimeout;
  window.setTimeout = (fn, ms, ...a) => (ms === 350 ? st(() => { fn(); window.__due++; }, ms) : st(fn, ms, ...a));
  window.__menu = (sel) => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector(sel).dispatchEvent(e); return !e.defaultPrevented; };
</script><script src="/ov-card-preview.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/page' || u.pathname === '/calm') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE(u.pathname === '/calm')); }
    if (u.pathname === '/ov-card-preview.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-card-preview.js'))); }
    res.writeHead(404); return res.end();
});
const centre = (sel) => `(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`;
const touch = (p, type, x, y) => p.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });

// A finger held on the card past the 350 ms, then lifted: nothing of the hold is the preview's.
async function hold(p, sel, href) {
    await p.evaluate('window.__opened = []; window.__lifts = []; 1');
    const at = await p.evaluate(centre(sel)), due = await p.evaluate('window.__due');
    await touch(p, 'touchStart', at.x, at.y);
    // The 350 ms were up (or none was armed: then there is nothing to wait for).
    await eventually(async () => assert.ok(await p.evaluate(`window.__due > ${due} || !document.querySelector('${sel}').classList.contains('ovcp-pressing')`), 'the hold is due'));
    assert.strictEqual(await p.evaluate(`document.querySelector('${sel}').classList.contains('ovcp-pressing')`), false, `${sel}: the card is not held as a preview`);
    assert.ok(await p.evaluate(`window.__menu('${sel}')`), `${sel}: the link's menu is the browser's`);
    await touch(p, 'touchEnd');
    await eventually(async () => assert.strictEqual((await p.evaluate('window.__lifts')).length, 1, 'the page saw the lift'));
    assert.deepStrictEqual(await p.evaluate('window.__lifts'), [false], `${sel}: the lift is not swallowed`);
    // The page's own next click (a script's, with no press before it) goes through.
    await p.evaluate(`document.querySelector('${sel}').click(), 1`);
    assert.ok((await p.evaluate('window.__opened')).includes(href), `${sel}: the next click opens the card`);
    assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovcp-media').length"), 0, 'nothing is drawn');
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-card-preview-no-media-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/page`, { maxMs: 5000 });
        await eventually(async () => assert.ok(await p.evaluate("!!(window.OVCardPreview && document.getElementById('ov-card-preview-css').sheet)"), 'the preview is here'));
        await hold(p, '#paste', '/p/1');
        const c = await h.openPage(browser, context, { width: 390, height: 844 });
        await c.goto(`${base}/calm`, { maxMs: 5000 });
        await eventually(async () => assert.ok(await c.evaluate("!!(window.OVCardPreview && document.getElementById('ov-card-preview-css').sheet)"), 'the preview is here'));
        await hold(c, '#live', '/c/live');
        assert.deepStrictEqual(await c.evaluate('window.__events'), [], 'no preview started or stopped');
        console.log('ov-card-preview-no-media-chrome: a hold on a card with nothing to show keeps its menu, its lift and the next click');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
