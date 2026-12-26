'use strict';
const serveCss = require('./helpers/serve-css');
// Alerts' Edit, "Delete all" in a narrowed view (12-24): with Unread on, a tab or a search, Select all and the two presses
// after it remove the notices that view shows, each dismissed on its own; the read ones under the Earlier line and the
// rest of the account stay. Only the plain All view sends DELETE /api/notifications, and its label is the account's total.
// Changing the view after arming disarms it. A stubbed Network with 700 notices (11 unread); real headless Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('notifications-delete-scope-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
// 700 notices, an hour apart, the newest 11 unread; four read ones say "Stream ended" (the search below).
let notes = Array.from({ length: 700 }, (_, i) => ({
    id: 1000 + i, type: 'system', category: 'system',
    title: [40, 41, 42, 43].includes(i) ? `Stream ended ${i}` : `Notice ${i}`, message: 'Something happened.',
    is_read: i < 11 ? 0 : 1, created_at: new Date(Date.now() - i * 3600e3).toISOString(),
}));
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
        if (u === '/api/notifications/unread-by-tab') return json({ tabs: { all: notes.filter((n) => !n.is_read).length } });
        if (u === '/api/notifications' && req.method === 'GET') {
            const q = url.searchParams;
            let rows = notes;
            if (q.get('unread_only') === '1') rows = rows.filter((n) => !n.is_read);
            if (q.get('read_only') === '1') rows = rows.filter((n) => n.is_read);
            if (q.get('tab') && q.get('tab') !== 'system') rows = [];
            if (q.get('q')) rows = rows.filter((n) => n.title.toLowerCase().includes(q.get('q').toLowerCase()));
            const off = Number(q.get('offset') || 0), lim = Number(q.get('limit') || 30);
            return json({ notifications: rows.slice(off, off + lim), total: rows.length, has_more: off + lim < rows.length });
        }
        if (u === '/api/notifications' && req.method === 'DELETE') { calls.push('DELETE all'); notes = []; return json({ ok: true }); }
        const m = /^\/api\/notifications\/(\d+)\/dismiss$/.exec(u);
        if (m && req.method === 'POST') { calls.push(`dismiss ${m[1]}`); notes = notes.filter((n) => String(n.id) !== m[1]); return json({ ok: true }); }
        if (u.startsWith('/api/')) return json({});
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="host" style="padding:8px"></div>
<script src="/notification-ui.js"></script>
<script>localStorage.removeItem('ovn-unread'); OpenVibeNotifications.init({ token: 'tok_1', apiBase: location.origin }); window.v = OpenVibeNotifications.renderMenuNotifications(document.getElementById('host'), () => {}); v.showAll();</script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-scope-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what) => { for (let i = 0; i < 120; i++) { if (await p.evaluate(expr)) return; await wait(50); } assert.fail(`${what} (${await p.evaluate("document.querySelector('#host .ovn-ebar [data-e=all]') && document.querySelector('#host .ovn-ebar [data-e=all]').textContent")})`); };
    const label = "document.querySelector('#host .ovn-ebar [data-e=all]').textContent";
    const pressAll = "document.querySelector('#host .ovn-ebar [data-e=all]').click(), 1";
    const dismissed = () => calls.filter((c) => c.startsWith('dismiss')).length;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        // Unread on (the default): the 11 unread, then the read ones under Earlier.
        await until(p, "!!document.querySelector('#host .openvibe-nv-earlier') && document.querySelectorAll('#host .openvibe-notif-item').length > 11", 'eleven unread and the Earlier ones');
        await p.evaluate('v.edit(true), 1');
        await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete everything'`, 'the view picked');
        assert.strictEqual(await p.evaluate("document.querySelector('#host .ovn-ebar-n').textContent"), '11 selected', 'Select all picks the unread, not the Earlier ones');
        await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete all 11'`, 'armed: Delete all 11');
        await p.evaluate(pressAll);
        for (let i = 0; i < 100 && dismissed() < 11; i++) await wait(50);
        await wait(300);
        assert.ok(!calls.includes('DELETE all'), `Unread view: no account-wide delete (${calls.slice(0, 3)})`);
        assert.deepStrictEqual(calls.filter((c) => c.startsWith('dismiss')).map((c) => Number(c.split(' ')[1])).sort((a, b) => a - b), Array.from({ length: 11 }, (_, i) => 1000 + i), 'the 11 unread dismissed, one by one');
        // Unread off: the other 689 are all still there.
        await p.evaluate("document.querySelector('#host .openvibe-nv-unread').click(), 1");
        await until(p, "/689/.test(document.querySelector('#host [data-role=status]').textContent)", 'Unread off lists 689');
        assert.strictEqual(notes.length, 689);

        // A search: the four it finds go, nothing else.
        calls.length = 0;
        await p.evaluate("(() => { const i = document.querySelector('#host input[type=search]'); i.value = 'Stream ended'; i.dispatchEvent(new Event('input')); })(), 1");
        await until(p, "document.querySelectorAll('#host .openvibe-notif-item').length === 4", 'the search finds four');
        await p.evaluate('v.edit(true), 1');
        await p.evaluate(pressAll); await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete all 4'`, 'armed: Delete all 4');
        await p.evaluate(pressAll);
        await until(p, "document.querySelectorAll('#host .openvibe-notif-item').length === 0", 'the four gone');
        assert.deepStrictEqual([calls.includes('DELETE all'), dismissed(), notes.length], [false, 4, 685], `a search removes what it found (${calls})`);

        // The plain All view: armed, then a tab is chosen: the arming is gone and the next press only picks.
        calls.length = 0;
        await p.evaluate("(() => { document.querySelector('#host .openvibe-nv-search .clear').click(); })(), 1");
        await until(p, "/685/.test(document.querySelector('#host [data-role=status]').textContent)", 'All lists 685');
        await p.evaluate('v.edit(true), 1');
        await p.evaluate(pressAll); await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete all 685'`, 'All view: armed with the account total');
        // The list loaded afresh (as an account switch does): it is no longer armed.
        await p.evaluate('OpenVibeNotifications.refresh(), 1');
        await until(p, `${label} === 'Delete everything'`, 'a reload disarms');
        await wait(300);
        await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete all 685'`, 'armed again after the reload');
        await p.evaluate("document.querySelector('#host [data-tab=system]').click(), 1");
        await until(p, `${label} === 'Select all' && document.querySelectorAll('#host .openvibe-notif-item').length > 0 && !document.querySelector('#host [data-role=list] > .openvibe-nv-more:first-child')`, 'a new view disarms');
        await wait(200);
        await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete everything'`, 'it only picked the tab’s notices');
        await wait(300);   // a DELETE that press had sent would have reached the stub by now
        assert.ok(!calls.includes('DELETE all'), 'a press after the view changed does not delete');
        // Back to All: the third press there deletes the account’s notices.
        await p.evaluate("document.querySelector('#host [data-tab=all]').click(), 1");
        await until(p, `${label} === 'Select all'`, 'All again');
        await wait(300);
        await p.evaluate(pressAll); await p.evaluate(pressAll);
        await until(p, `${label} === 'Delete all 685'`, 'armed again');
        await p.evaluate(pressAll);
        await until(p, "document.querySelectorAll('#host .openvibe-notif-item').length === 0", 'every notice gone');
        assert.deepStrictEqual([calls.filter((c) => c === 'DELETE all').length, dismissed()], [1, 0], 'All view: one DELETE /api/notifications');
        console.log('notifications-delete-scope-chrome: Unread, a search and a tab remove only what they show; only All deletes the account’s notices; a new view disarms');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
