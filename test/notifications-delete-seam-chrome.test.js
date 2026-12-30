'use strict';
const serveCss = require('./helpers/serve-css');
// Alerts' Edit, Delete all with Unread on, after the list refreshed in place (12-24): a poll redraws the unread rows and
// the Earlier (read) ones in one pass, so an unread notice and a read one with the same title minutes apart fold into a
// single row "×2" above the Earlier line. Delete all in the Unread view removes the unread notices only: the read one
// stays (it was under the Earlier line before the poll, and it is under it again after). Real headless Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('notifications-delete-seam-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const now = Date.now();
const note = (id, title, read, agoMs) => ({ id, type: 'system', category: 'system', title, message: 'Something happened.', is_read: read ? 1 : 0, created_at: new Date(now - agoMs).toISOString() });
// Two unread (1, 3); the read 2 has unread 1's title, a minute older; then ten older read ones.
let notes = [note(3, 'Fresh one', false, 30e3), note(1, 'Same title', false, 60e3), note(2, 'Same title', true, 120e3),
    ...Array.from({ length: 10 }, (_, i) => note(10 + i, `Older ${i}`, true, (i + 3) * 3600e3))];
const calls = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const url = new URL(req.url, 'http://x');
    const u = url.pathname;
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    req.on('data', () => {});
    req.on('end', () => {
        if (u === '/notification-ui.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'notification-ui.js'))); }
        if (u === '/api/notifications/unread-count') return json({ count: notes.filter((n) => !n.is_read).length });
        if (u === '/api/notifications' && req.method === 'GET') {
            const q = url.searchParams;
            let rows = notes;
            if (q.get('unread_only') === '1') rows = rows.filter((n) => !n.is_read);
            if (q.get('read_only') === '1') rows = rows.filter((n) => n.is_read);
            if (q.get('since')) rows = [];
            const off = Number(q.get('offset') || 0), lim = Number(q.get('limit') || 30);
            return json({ notifications: rows.slice(off, off + lim), total: rows.length, has_more: off + lim < rows.length });
        }
        if (u === '/api/notifications' && req.method === 'DELETE') { calls.push('DELETE all'); notes = []; return json({ ok: true }); }
        const m = /^\/api\/notifications\/(\d+)\/dismiss$/.exec(u);
        if (m && req.method === 'POST') { calls.push(`dismiss ${m[1]}`); notes = notes.filter((n) => String(n.id) !== m[1]); return json({ ok: true }); }
        if (u.startsWith('/api/')) return json({});
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">
<div id="host" style="padding:8px"></div>
<script src="/notification-ui.js"></script>
<script>localStorage.removeItem('ovn-unread'); OpenVibeNotifications.init({ token: 'tok_1', apiBase: location.origin }); window.v = OpenVibeNotifications.renderMenuNotifications(document.getElementById('host'), () => {}); v.showAll();</script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-seam-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const label = "document.querySelector('#host .ovn-ebar [data-e=all]').textContent";
    const until = async (p, expr, what) => { for (let i = 0; i < 160; i++) { if (await p.evaluate(expr)) return; await wait(50); } assert.fail(`${what} (${await p.evaluate("document.querySelector('#host .ovn-ebar [data-e=all]') ? document.querySelector('#host .ovn-ebar [data-e=all]').textContent : ''")})`); };
    const pressAll = "document.querySelector('#host .ovn-ebar [data-e=all]').click(), 1";
    const folded = "!!document.querySelector('#host .openvibe-notif-item.unread[data-ids=\"1,2\"]') && !!document.querySelector('#host .openvibe-nv-earlier')";
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await until(p, "!!document.querySelector('#host .openvibe-nv-earlier') && document.querySelectorAll('#host .openvibe-notif-item').length === 13", 'two unread, then the Earlier ones');
        // A poll (the page shown again) refreshes the open list in place: 1 and 2 are now one unread row.
        await p.evaluate("document.dispatchEvent(new Event('visibilitychange')), 1");
        await until(p, folded, 'the poll folds the read 2 into the unread 1');
        await p.evaluate('v.edit(true), 1');
        await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete everything'`, 'the view picked');
        assert.strictEqual(await p.evaluate("document.querySelector('#host .ovn-ebar-n').textContent"), '2 selected');
        await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete all 2'`, 'armed with the two unread, not the read one folded in');
        await p.evaluate(pressAll);
        await until(p, "document.querySelectorAll('#host .openvibe-notif-item.unread').length === 0 && document.querySelectorAll('#host .openvibe-notif-item').length > 0", 'the unread gone, the read ones listed');
        const gone = calls.filter((c) => c.startsWith('dismiss')).map((c) => Number(c.split(' ')[1])).sort((a, b) => a - b);
        assert.deepStrictEqual(gone, [1, 3], `Unread view: only the unread are dismissed (${calls})`);
        assert.ok(!calls.includes('DELETE all'), 'no account-wide delete');
        assert.ok(notes.some((n) => n.id === 2), 'the read notice folded into the unread row stays on the account');
        console.log('notifications-delete-seam-chrome: after an in-place refresh, Delete all with Unread on removes the unread only, not a read one folded into their row');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
