'use strict';
const serveCss = require('./helpers/serve-css');
// A composer whose parts a site moves into its own server form (OpenVibe.Community's public/js/composer.js: mount into a
// detached host, then move every child of the composer's form into the page's <form>). Codex 12-09: Emoji opened nothing
// there, because its panel went into the composer's own form, left detached and empty. In a real headless Chrome:
//   - the Emoji button opens a visible panel inside the server form, and a second press closes it;
//   - picking an emoji puts it in the box;
//   - an ordinary mount still opens its panel in the composer's own form.
// Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-moved-panels-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js' || u === '/ov-emotes.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<form id="server" method="post" action="/t/1/reply"><label>Reply <textarea name="body"></textarea></label><div class="form-actions"><button type="submit">Reply</button></div></form>
<div id="plain"></div>
<script>
// No emote list in this test: the panel must open without it.
const real = window.fetch;
window.fetch = async (u, init) => (String(u).includes('openvibe.chat') ? new Response('{"emotes":[]}', { status: 200, headers: { 'content-type': 'application/json' } }) : real(u, init));
</script>
<script src="/ov-composer.js"></script>
<script>
// What OpenVibe.Community's composer.js does with its server form.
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
  window.moved = c;
})();
window.plain = OpenVibeComposer.mount(document.getElementById('plain'), { preset: 'comment', id: 'p1', tools: ['emoji'], onSubmit: async () => true });
</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-moved-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        const EMOJI = `#server button[aria-label="Emoji"], #server button[title="Emoji"]`;
        assert.ok(await until(`!!document.querySelector('${EMOJI}')`), 'the moved composer has its Emoji button');
        await page.evaluate(`document.querySelector('${EMOJI}').click(); 1`);
        const shown = `(() => { const p = document.querySelector('#server .ovc-emoji'); if (!p || p.hidden) return false; const r = p.getBoundingClientRect(); return r.width > 0 && r.height > 0; })()`;
        assert.ok(await until(shown), 'the panel opens inside the server form, and is on the page');
        await page.evaluate(`[...document.querySelectorAll('#server .ovc-emoji > button')][0].click(); 1`);
        assert.ok(await until(`document.querySelector('#server textarea').value.length > 0`), 'a pick goes in the box');
        assert.ok(await page.evaluate(`document.querySelector('#server .ovc-emoji').hidden`), 'and the panel closes');
        await page.evaluate(`document.querySelector('${EMOJI}').click(); 1`);
        assert.ok(await until(shown), 'it opens again');
        await page.evaluate(`document.querySelector('${EMOJI}').click(); 1`);
        assert.ok(await page.evaluate(`document.querySelector('#server .ovc-emoji').hidden`), 'a second press closes it');
        assert.equal(await page.evaluate(`document.querySelectorAll('.ovc-emoji').length`), 1, 'one panel, not a new one each press');
        const PLAIN = `#plain button[aria-label="Emoji"], #plain button[title="Emoji"]`;
        await page.evaluate(`document.querySelector('${PLAIN}').click(); 1`);
        assert.ok(await until(`(() => { const p = document.querySelector('#plain form .ovc-emoji'); return !!p && !p.hidden; })()`), 'an ordinary mount opens its panel in its own form');
        console.log('composer-moved-panels-chrome: a composer moved into a server form opens its Emoji panel there; a plain mount still opens in its own: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
