'use strict';
const serveCss = require('./helpers/serve-css');
// GIFs in every composer (4.364.0; the owner, 2026-12-05: "you can't even put GIFs and emotes"). In a real headless Chrome,
// a comment composer (the preset openvibe.video's comments use) with OpenVibe.Chat's GIF search stood in by the page:
//   - the GIF button is there (post, chat and comment presets);
//   - it opens a panel with trending GIFs, and typing searches (Chat's /api/chat/gif/search, no credentials);
//   - a pick goes with the message as a picture (a .gif file chip); "Powered by KLIPY" is shown.
// Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-gif-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const GIF = 'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==';
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;padding-top:460px;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="d"></div>
<script>
window.asked = [];
const real = window.fetch;
const gif = (n) => ({ id: String(n), title: 'dance ' + n, preview_url: 'https://static.klipy.com/p' + n + '.gif', full_url: 'https://static.klipy.com/f' + n + '.gif', width: 220, height: 164 });
window.fetch = async (u, init) => {
  const url = new URL(String(u), location.href);
  if (url.hostname === 'openvibe.chat') { window.asked.push({ path: url.pathname, q: url.searchParams.get('q'), credentials: init && init.credentials });
    return new Response(JSON.stringify({ provider: 'klipy', results: url.pathname.endsWith('/search') ? [gif(3)] : [gif(1), gif(2)] }), { status: 200, headers: { 'content-type': 'application/json' } }); }
  if (url.hostname === 'static.klipy.com') return new Response(Uint8Array.from(atob('${GIF}'), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'image/gif' } });
  return real(u, init);
};
</script>
<script src="/ov-composer.js"></script>
<script>
window.reply = OpenVibeComposer.mount(document.getElementById('d'), { preset: 'comment', id: 'r1', onSubmit: async () => true });
</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-gif-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        assert.ok(await until(`!!document.querySelector('#d form')`), 'the comment composer mounts');
        assert.ok(await until(`!!document.querySelector('#d button[aria-label="GIF"], #d button[title="GIF"]')`), 'it has a GIF button');
        await page.evaluate(`document.querySelector('#d button[aria-label="GIF"], #d button[title="GIF"]').click(); 1`);
        assert.ok(await until(`document.querySelectorAll('.ovc-gif-grid button').length === 2`), 'the panel opens with the trending GIFs');
        assert.ok(await page.evaluate(`document.querySelector('.ovc-gif-by').textContent === 'Powered by KLIPY'`), 'KLIPY is credited');
        await page.evaluate(`(() => { const i = document.querySelector('.ovc-gif input'); i.value = 'dance'; i.dispatchEvent(new Event('input')); return 1; })()`);
        assert.ok(await until(`document.querySelectorAll('.ovc-gif-grid button').length === 1`), 'typing searches');
        const asked = await page.evaluate('window.asked');
        assert.deepEqual(asked.map((a) => [a.path, a.q]), [['/api/chat/gif/trending', null], ['/api/chat/gif/search', 'dance']]);
        assert.ok(asked.every((a) => a.credentials === 'omit'), 'no credentials go to the GIF search');
        await page.evaluate(`document.querySelector('.ovc-gif-grid button').click(); 1`);
        assert.ok(await until(`(document.querySelector('#d form').__ovc && document.querySelector('#d form').__ovc.files().length === 1) || document.querySelectorAll('#d .ovc-file').length === 1`), 'the pick goes with the message as a picture');
        const name = await page.evaluate(`(() => { const f = document.querySelector('#d form').__ovc; return f ? f.files()[0].name : document.querySelector('#d .ovc-file').textContent; })()`);
        assert.match(name, /dance-3\.gif/, `a .gif named after it (${name})`);
        assert.ok(await page.evaluate(`document.querySelector('.ovc-gif').hidden`), 'the panel closes');
        console.log('composer-gif-chrome: the GIF button opens trending, typing searches without credentials, a pick is a .gif attachment, KLIPY credited: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
