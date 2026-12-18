'use strict';
const serveCss = require('./helpers/serve-css');
// The composer's round buttons are a finger's target on a touch screen (4.388.0; Codex's 360 px walk of 12-09, UI notes
// #391 #393: Add and Emoji measured 36 x 36 in Live's chat and 40 x 41 in Community's thread). Real Chrome at 360x780
// with touch emulation (pointer: coarse): every round button in a chat composer and a thread composer answers a hit
// test across a 44 px box around its centre.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-touch-targets-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="chat" style="padding:16px"></div><div id="thread" style="padding:16px"></div>
<script src="/ov-composer.js"></script>
<script>
OpenVibeComposer.mount(document.getElementById('chat'), { preset: 'chat', id: 'c1', onSubmit: async () => true });
OpenVibeComposer.mount(document.getElementById('thread'), { preset: 'comment', id: 't1', onSubmit: async () => true });
</script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = req.url.split('?')[0];
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const measure = `(() => [...document.querySelectorAll('#chat .ovt-btn, #thread .ovt-btn')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => {
    const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === b || b.contains(e)); };
    return { name: b.getAttribute('aria-label') || b.title || '?', w: Math.round(r.width), h: Math.round(r.height),
        reach: hits(cx, cy - 21) && hits(cx, cy + 21) && hits(cx - 21, cy) && hits(cx + 21, cy) };
}))()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'composer-touch-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 360, height: 780 });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate("matchMedia('(pointer: coarse)').matches"), 'a touch screen'));
        let m;
        await h.eventually(async () => {
            m = await p.evaluate(measure);
            assert.ok(m.length >= 3, `the composers' round buttons are drawn (${m.length})`);
            const short = m.filter((b) => !b.reach);
            assert.deepStrictEqual(short, [], `every round button answers across 44 px: ${JSON.stringify(short)}`);
            assert.ok(m.every((b) => b.w >= 44 && b.h >= 44), `each is 44 px: ${JSON.stringify(m.map((b) => [b.name, b.w, b.h]))}`);
        }, { timeout: 6000 });
        const boxes = await p.evaluate(`(() => [...document.querySelectorAll('#chat .ovc-v2, #thread .ovc-v2')].map((f) => ({
            preset: f.dataset.preset,
            box: Math.round(f.querySelector('textarea').getBoundingClientRect().height),
            send: Math.round(f.querySelector('[data-ovt-send]').getBoundingClientRect().height),
        })))()`);
        assert.ok(boxes.length >= 2 && boxes.every((b) => b.box >= 44), `every composer text box is at least 44 px on touch: ${JSON.stringify(boxes)}`);
        assert.ok(boxes.every((b) => b.send >= 44), `every composer send is at least 44 px high on touch: ${JSON.stringify(boxes)}`);
        console.log(`composer-touch-targets-chrome: ${m.length} round buttons, text boxes and sends are 44 px targets on a touch screen: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
