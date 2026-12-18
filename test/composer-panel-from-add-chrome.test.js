'use strict';
const serveCss = require('./helpers/serve-css');
// A panel opened from the Add sheet stays on screen (4.387.0; Codex 12-09 on openvibe.community at 390x844: Add, then
// GIF opened the GIF panel at 887-1302 px under an 844 px screen, its search out of sight). The reply box sits at the
// page's end just above the phone's bottom bar, so the page cannot scroll it up: the panel opens above the box, its
// search in sight between the top bar and the bottom bar. The bar slides away while the Add sheet is open (appbar.js:
// body.ov-panel-open) and comes back when it closes: the panel is fitted to where the bar rests. Real Chrome at 390x844.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-panel-from-add-chrome: skipped (no Chrome)'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<nav class="openvibe-navbar" style="position:sticky;top:0;z-index:50;height:56px;background:#111a2b">Site</nav>
<main style="padding:16px 16px 66px"><div style="height:1400px">The thread</div>
<form class="paste-form reply-form" method="post" action="/forum/general/welcome/reply" id="box" data-ovc-compose data-ovc-skin="classic" data-ovc-preset="comment" style="padding:12px;border:1px solid #334;border-radius:14px">
<h2>Reply</h2><label class="field"><span>Your reply</span><textarea name="body" rows="7" placeholder="Say it, own it."></textarea></label>
<div class="form-actions"><button type="submit">Post reply</button></div></form><footer style="height:800px">The footer</footer></main>
<style>body.ov-panel-open .ovnav-appbar { transform: translateY(calc(100% + 24px)); visibility: hidden; }</style>
<nav class="ovnav-appbar" style="position:fixed;left:0;right:0;bottom:0;height:58px;background:#111a2b;z-index:60">App bar</nav>
<script>
const real = window.fetch;
// Twelve GIFs, as trending answers: the panel fills to its full height, as it does on the site (an empty one stayed short
// and never reached the bar). Their pictures are data: images, so nothing leaves the machine.
const px = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const gifs = JSON.stringify({ results: Array.from({ length: 12 }, (_, i) => ({ title: 'gif ' + i, preview_url: 'https://static.klipy.example/' + i + '.gif', full_url: 'https://static.klipy.example/' + i + '-full.gif', width: 200, height: 150 + (i % 3) * 30 })), emotes: [] });
window.fetch = async (u, init) => (String(u).includes('openvibe.chat') ? new Response(gifs, { status: 200, headers: { 'content-type': 'application/json' } }) : real(u, init));
</script>
<script>
// As panels.js does on the sites: body.ov-panel-open while a sheet is open (the app bar slides away under it).
new MutationObserver(() => document.body.classList.toggle('ov-panel-open', !!document.querySelector('dialog[open]'))).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
</script>
<script src="/ov-composer.js"></script>
<script>
// As OpenVibe.Community's composer.js does: the shared composer mounted into the site's own reply form, its tools Emoji
// only (GIF and the rest are in the Add sheet), the form's box replaced by the composer's parts.
(function () {
  const form = document.getElementById('box'), ta = form.querySelector('textarea'), host = document.createElement('div');
  const c = OpenVibeComposer.mount(host, { preset: 'comment', name: 'body', placeholder: ta.placeholder, submitLabel: 'Post reply', tools: ['emoji'], label: 'Write' });
  const anchor = ta.closest('label');
  while (c.form.firstChild) anchor.parentNode.insertBefore(c.form.firstChild, anchor);
  anchor.remove();
  form.querySelector('.form-actions').remove();
  form.classList.add('ovt-composer', 'ovc-v2');
  form.setAttribute('data-ovc', '');
})();
</script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = req.url.split('?')[0];
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'composer-add-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('#box button[aria-label^=\"Add\"]')"), 'the Add button'));
        await p.evaluate("(() => { const f = document.getElementById('box'); scrollTo(0, f.getBoundingClientRect().top + scrollY - 380); })(); document.querySelector('#box button[aria-label^=\"Add\"]').click(); 1");
        // The Add sheet: its GIF row.
        await h.eventually(async () => assert.ok(await p.evaluate("[...document.querySelectorAll('.ovc-sheet button, .ovc-add button, [role=dialog] button')].some((b) => /^GIF\\b/.test((b.textContent || '').trim()))"), 'the Add sheet lists GIF'));
        await p.evaluate("[...document.querySelectorAll('.ovc-sheet button, .ovc-add button, [role=dialog] button')].find((b) => /^GIF\\b/.test((b.textContent || '').trim())).click(); 1");
        let m;
        await h.eventually(async () => {
            m = await p.evaluate(`(() => {
                const panel = document.querySelector('#box .ovc-gif');
                if (!panel || panel.hidden) return null;
                const r = panel.getBoundingClientRect(), i = panel.querySelector('input').getBoundingClientRect();
                return { top: Math.round(r.top), bottom: Math.round(r.bottom), search: Math.round(i.top), searchBottom: Math.round(i.bottom),
                    bar: Math.round(document.querySelector('.openvibe-navbar').getBoundingClientRect().bottom), app: Math.round(document.querySelector('.ovnav-appbar').getBoundingClientRect().top) };
            })()`);
            assert.ok(m, 'the GIF panel opens');
            assert.ok(m.bottom <= m.app, `the panel ends above the bottom bar (${m.top}-${m.bottom}, bar at ${m.app})`);
            assert.ok(m.top >= m.bar, `and starts under the top bar (${m.top}, bar ends ${m.bar})`);
            assert.ok(m.search >= m.bar && m.searchBottom <= m.app, `its search is in sight (${m.search}-${m.searchBottom})`);
        }, { timeout: 6000 });
        console.log(`composer-panel-from-add-chrome: Add then GIF at the page's end opens on screen (${m.top}-${m.bottom}, bars ${m.bar} and ${m.app}): passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
