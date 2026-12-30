'use strict';
const serveCss = require('./helpers/serve-css');
// The bell's panel keeps its own rules for which controls show (PR #1253's review): the shared icon cell lays a control
// out, it never decides whether it is there. In real headless Chrome, the panel the bell opens:
//   - on a computer (1280 px) it has no ×: a tap outside or Escape closes it (notification-ui.css hides
//     [data-act="close"] there; the icon cell's :is() outweighed that rule and drew a second way out);
//   - on a phone (390 px) it is a sheet with a × and without Open inbox;
//   - at both widths the search field's ✕ shows only once something is typed, its drawing in the middle of its cell.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('notifications-panel-controls-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const NOTES = Array.from({ length: 3 }, (_, i) => ({ id: 100 + i, type: 'system', category: 'system', title: `Notice ${i + 1}`, message: 'Something happened.', is_read: 0, created_at: new Date(Date.now() - i * 3600e3).toISOString() }));
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/notification-ui.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'notification-ui.js'))); }
    if (u === '/api/notifications/unread-count') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"count":3}'); }
    if (u === '/api/notifications/unread-by-tab') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"tabs":{"all":3,"system":3}}'); }
    if (u === '/api/notifications') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ notifications: NOTES, total: NOTES.length, has_more: false })); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<script src="/notification-ui.js"></script>
<script>OpenVibeNotifications.init({ token: 'tok_1', apiBase: location.origin }); OpenVibeNotifications.togglePanel();</script>`);
});

const SEEN = `(() => {
    const panel = document.querySelector('.openvibe-notif-panel.open');
    if (!panel) return null;
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    const clear = panel.querySelector('.openvibe-nv-search .clear'), cr = clear.getBoundingClientRect(), g = clear.querySelector('svg');
    const gr = g ? g.getBoundingClientRect() : null;
    return {
        close: shown(panel.querySelector('[data-act="close"]')), inbox: shown(panel.querySelector('[data-act="inbox"]')), clear: shown(clear),
        off: gr && shown(clear) ? [Math.abs(gr.left + gr.width / 2 - (cr.left + cr.width / 2)), Math.abs(gr.top + gr.height / 2 - (cr.top + cr.height / 2))] : null,
    };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-panel-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const [width, close, inbox] of [[1280, false, true], [390, true, false]]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            let g = null;
            await h.eventually(async () => { g = await p.evaluate(SEEN); assert.ok(g, `${width}: the panel opens`); }, { timeout: 5000 });
            assert.strictEqual(g.close, close, `${width}: the panel's × ${close ? 'shows on a phone sheet' : 'is left out on a computer'} (${JSON.stringify(g)})`);
            assert.strictEqual(g.inbox, inbox, `${width}: Open inbox ${inbox ? 'shows' : 'steps out'} (${JSON.stringify(g)})`);
            assert.strictEqual(g.clear, false, `${width}: no ✕ in the search until something is typed`);
            await p.evaluate("(() => { const i = document.querySelector('.openvibe-notif-panel .openvibe-nv-search input'); i.value = 'notice'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
            await h.eventually(async () => { g = await p.evaluate(SEEN); assert.ok(g.clear, `${width}: the ✕ once something is typed`); }, { timeout: 3000 });
            assert.ok(g.off && g.off[0] <= 0.5 && g.off[1] <= 0.5, `${width}: the ✕ drawing sits in the middle of its cell (${JSON.stringify(g.off)})`);
            await p.close();
        }
        console.log('notifications-panel-controls-chrome: no × on a computer, × and no Open inbox on a phone, the search ✕ only once typed and centred');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
