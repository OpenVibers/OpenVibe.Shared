'use strict';
const serveCss = require('./helpers/serve-css');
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
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js' || u === '/ov-emotes.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<nav class="openvibe-navbar" style="position:sticky;top:0;z-index:50;height:56px;background:#111a2b">Site</nav>
<main style="padding:16px">
<form id="server" method="post" action="/t/1/reply"><div style="height:520px">The thread's fields above the box</div><label>Reply <textarea name="body"></textarea></label><div class="form-actions"><button type="submit">Reply</button></div></form>
<div style="height:900px"></div>
<div id="low"></div>
<div style="height:200px"></div>
</main>
<nav class="ovnav-appbar" style="position:fixed;left:0;right:0;bottom:0;height:58px;background:#111a2b;z-index:60">App bar</nav>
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
  const c = OpenVibeComposer.mount(host, { preset: 'comment', name: 'body', tools: ['emoji', 'gif'], submitLabel: 'Reply' });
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
        const high = await page.evaluate(`(() => { const p = document.querySelector('#server .ovc-emoji').getBoundingClientRect(); const b = document.querySelector('${HIGH}').getBoundingClientRect(); const bar = document.querySelector('.openvibe-navbar').getBoundingClientRect(); const app = document.querySelector('.ovnav-appbar').getBoundingClientRect(); const first = document.querySelector('#server .ovc-emoji button').getBoundingClientRect(); return { top: p.top, bottom: p.bottom, btn: b.bottom, bar: bar.bottom, app: app.top, firstBottom: first.bottom }; })()`);
        assert.ok(high.top >= high.bar, `under the site bar (top ${high.top}, bar ${high.bar})`);
        assert.ok(high.top >= high.btn, `under its button (top ${high.top}, button ${high.btn})`);
        // 4.385.0 (Codex 12-09 at 390): the panel ends above the app's bottom bar, its first row in sight.
        assert.ok(high.bottom <= high.app + 1, `above the bottom bar (bottom ${high.bottom}, bar top ${high.app})`);
        assert.ok(high.firstBottom <= high.app, `its first row in sight (${high.firstBottom} above ${high.app})`);
        // The GIF panel too: its search box above the bottom bar (Codex 12-09: at y806-846, behind the bar at 786).
        await page.evaluate(`document.querySelector('${HIGH}').click(); 1`);
        const GIF = `#server button[aria-label="GIF"], #server button[title="GIF"]`;
        if (await page.evaluate(`!!document.querySelector('${GIF}')`)) {
            await page.evaluate(`document.querySelector('${GIF}').click(); 1`);
            assert.ok(await until(`(() => { const p = document.querySelector('#server .ovc-gif'); return p && !p.hidden; })()`), 'the GIF panel opens');
            const gif = await page.evaluate(`(() => { const i = document.querySelector('#server .ovc-gif input').getBoundingClientRect(); const app = document.querySelector('.ovnav-appbar').getBoundingClientRect(); const bar = document.querySelector('.openvibe-navbar').getBoundingClientRect(); return { top: i.top, bottom: i.bottom, app: app.top, bar: bar.bottom }; })()`);
            assert.ok(gif.bottom <= gif.app && gif.top >= gif.bar, `the GIF search is in sight (${gif.top}-${gif.bottom}, bars ${gif.bar} and ${gif.app})`);
        }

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
