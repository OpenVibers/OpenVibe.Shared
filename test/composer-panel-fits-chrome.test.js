'use strict';
// A composer's Emoji and GIF panels stay on screen (4.384.0; Codex 12-09 on openvibe.community: the reply box sat high in
// a long server form, the Emoji panel opened above the form with its top at y -28 and its first row behind the site bar).
// In a real headless Chrome:
//   - a box just under the site bar: the panel opens under its button, below the bar, inside the screen;
//   - a box lower on the page, with room above: the panel opens above the box, as before.
// Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-panel-fits-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js' || u === '/ov-emotes.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<nav class="openvibe-navbar" style="position:sticky;top:0;z-index:50;height:56px;background:#111a2b">Site</nav>
<main style="padding:16px">
<form id="server" method="post" action="/t/1/reply"><label>Reply <textarea name="body"></textarea></label><div class="form-actions"><button type="submit">Reply</button></div></form>
<div style="height:900px"></div>
<div id="low"></div>
<div style="height:200px"></div>
</main>
<script>
const real = window.fetch;
window.fetch = async (u, init) => (String(u).includes('openvibe.chat') ? new Response('{"emotes":[]}', { status: 200, headers: { 'content-type': 'application/json' } }) : real(u, init));
</script>
<script src="/ov-composer.js"></script>
<script>
(function () {
  const form = document.getElementById('server');
  const ta = form.querySelector('textarea');
  const host = document.createElement('div');
  const c = OpenVibeComposer.mount(host, { preset: 'comment', name: 'body', tools: ['emoji'], submitLabel: 'Reply' });
  const anchor = ta.closest('label');
  while (c.form.firstChild) anchor.parentNode.insertBefore(c.form.firstChild, anchor);
  anchor.remove();
  form.querySelector('.form-actions').remove();
  form.classList.add('ovt-composer', 'ovc-v2');
})();
window.low = OpenVibeComposer.mount(document.getElementById('low'), { preset: 'comment', id: 'l1', tools: ['emoji'], onSubmit: async () => true });
</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-fits-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        const HIGH = `#server button[aria-label="Emoji"], #server button[title="Emoji"]`;
        assert.ok(await until(`!!document.querySelector('${HIGH}')`), 'the high box has its Emoji button');
        await page.evaluate(`document.querySelector('${HIGH}').click(); 1`);
        assert.ok(await until(`(() => { const p = document.querySelector('#server .ovc-emoji'); return p && !p.hidden; })()`), 'the panel opens');
        const high = await page.evaluate(`(() => { const p = document.querySelector('#server .ovc-emoji').getBoundingClientRect(); const b = document.querySelector('${HIGH}').getBoundingClientRect(); const bar = document.querySelector('.openvibe-navbar').getBoundingClientRect(); return { top: p.top, bottom: p.bottom, btn: b.bottom, bar: bar.bottom, vh: innerHeight }; })()`);
        assert.ok(high.top >= high.bar, `under the site bar (top ${high.top}, bar ${high.bar})`);
        assert.ok(high.top >= high.btn, `under its button (top ${high.top}, button ${high.btn})`);
        assert.ok(high.bottom <= high.vh + 1, `inside the screen (bottom ${high.bottom} of ${high.vh})`);

        // A box with room above it: above the box, as before.
        await page.evaluate(`document.querySelector('#low').scrollIntoView({ block: 'end' }); 1`);
        await wait(100);
        const LOW = `#low button[aria-label="Emoji"], #low button[title="Emoji"]`;
        await page.evaluate(`document.querySelector('${LOW}').click(); 1`);
        assert.ok(await until(`(() => { const p = document.querySelector('#low .ovc-emoji'); return p && !p.hidden; })()`), 'the low panel opens');
        const low = await page.evaluate(`(() => { const p = document.querySelector('#low .ovc-emoji'); const r = p.getBoundingClientRect(); const f = document.querySelector('#low form').getBoundingClientRect(); return { bottom: r.bottom, formTop: f.top, inline: p.style.top }; })()`);
        assert.ok(low.bottom <= low.formTop, `above the box (panel bottom ${low.bottom}, box top ${low.formTop})`);
        assert.equal(low.inline, '', 'no placement written when it fits above');
        console.log('composer-panel-fits-chrome: a panel that would start above the screen opens under its button; one with room opens above the box: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
