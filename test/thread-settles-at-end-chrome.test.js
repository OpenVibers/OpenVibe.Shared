'use strict';
// Arriving, a conversation opens at its end and stays there while the page settles (4.388.0; UI note #423, Codex's
// phone walk of 12-09: an Actor task opened at its top, its Try again and Details under the fixed composer, because the
// composer, its chips and the space kept under it grew the page after ov-thread.js's one scroll). In Chrome at 360 px:
//   - the page grows twice after the thread starts (as a composer mounting and its reserved space do): it ends at the end;
//   - a person who scrolls up before the page grows is left where they are;
//   - an address with a #fragment is left to the browser, as before.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('thread-settles-at-end-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const turns = Array.from({ length: 6 }, (_, i) => `<li class="ovt-turn" id="t${i}"><p style="margin:0;padding:16px;min-height:160px">Turn ${i + 1}</p></li>`).join('');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div class="ovt" data-ovt><ol class="ovt-thread" data-ovt-thread style="list-style:none;margin:0;padding:0">${turns}</ol></div>
<div id="late"></div>
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/ov-thread.js"></script>
<script>
  // What Actor's page does after the thread starts: the composer mounts, then the space kept under it grows.
  setTimeout(() => { document.getElementById('late').style.height = '300px'; }, 250);
  setTimeout(() => { document.body.style.paddingBottom = '260px'; }, 700);
</script>`;
const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const where = "({ y: Math.round(scrollY), max: document.documentElement.scrollHeight - innerHeight })";

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'thread-settle-')) });
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const open = async (p) => {
            const page = await h.openPage(browser, await browser.newContext(), { width: 360, height: 780 });
            await page.goto(base + p, { maxMs: 6000 });
            return page;
        };

        const plain = await open('/task');
        await h.eventually(async () => {
            const w = await plain.evaluate(where);
            assert.strictEqual(await plain.evaluate('document.body.style.paddingBottom'), '260px', 'the page grew a second time');
            assert.ok(Math.abs(w.y - w.max) <= 1, `it ends at the end after the page grew twice (${JSON.stringify(w)})`);
        }, { timeout: 4000 });

        const reader = await open('/task');
        await h.eventually(async () => assert.ok((await reader.evaluate('scrollY')) > 0, 'it arrives at the end'));
        await reader.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 180, y: 400, deltaX: 0, deltaY: -400 });
        await h.eventually(async () => {
            const w = await reader.evaluate(where);
            assert.strictEqual(await reader.evaluate('document.body.style.paddingBottom'), '260px', 'the page grew a second time');
            assert.ok(w.max - w.y > 300, `a person who scrolled up is left where they are (${JSON.stringify(w)})`);
        }, { timeout: 4000 });

        const anchored = await open('/task#t1');
        await h.eventually(async () => assert.strictEqual(await anchored.evaluate('document.body.style.paddingBottom'), '260px', 'the page grew a second time'), { timeout: 4000 });
        const w = await anchored.evaluate(where);
        assert.ok(w.max - w.y > 300, `an address with a #fragment is left to the browser (${JSON.stringify(w)})`);
        console.log('thread-settles-at-end-chrome: a conversation opens at its end and stays there while the page settles: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
