'use strict';
const serveCss = require('./helpers/serve-css');
// Alerts' Edit, Mark read (12-27): the picked notices are read the way a row's own read is. When the account takes it,
// the bell's count comes from the answer at once (no wait for the next poll), the tabs' counts are asked again and the
// other tab of the same browser shows the same count. When it does not (a 500, a dropped connection), the rows stand
// unread again and the count is asked of the account. Real headless Chrome, two tabs of one browser.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('notifications-edit-read-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const notes = Array.from({ length: 5 }, (_, i) => ({ id: 300 + i, type: 'system', category: 'system', title: `Notice ${i + 1}`, message: 'Something happened.', is_read: 0, created_at: new Date(Date.now() - i * 3600e3).toISOString() }));
const unread = () => notes.filter((n) => !n.is_read).length;
// mode: 'ok' takes the read; '500' answers an error; 'drop' closes the connection (as offline does).
const st = { mode: 'ok', counts: 0, tabs: 0, reads: 0, countOverride: null };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
        if (u === '/notification-ui.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'notification-ui.js'))); }
        if (u === '/api/notifications/unread-count') { st.counts++; return json({ count: st.countOverride ?? unread() }); }
        if (u === '/api/notifications/unread-by-tab') { st.tabs++; return json({ tabs: { all: unread(), system: unread() } }); }
        if (u === '/api/notifications' && req.method === 'GET') return json({ notifications: notes, total: notes.length, has_more: false });
        const one = /^\/api\/notifications\/(\d+)\/read$/.exec(u);
        if ((u === '/api/notifications/read-batch' || one) && req.method === 'POST') {
            st.reads++;
            if (st.mode === 'drop') return req.socket.destroy();
            if (st.mode === '500') return json({ error: 'internal' }, 500);
            const ids = one ? [one[1]] : (JSON.parse(body || '{}').ids || []).map(String);
            notes.forEach((n) => { if (ids.includes(String(n.id))) n.is_read = 1; });
            return json({ ok: true, changed: ids.length, unread: unread() });
        }
        if (u.startsWith('/api/')) return json({});
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif">
<div id="host" style="padding:8px"></div>
<script src="/notification-ui.js"></script>
<script>OpenVibeNotifications.init({ token: 'tok_1', apiBase: location.origin }); window.v = OpenVibeNotifications.renderMenuNotifications(document.getElementById('host'), () => {}); v.showAll();</script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-edit-read-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what) => { for (let i = 0; i < 100; i++) { if (await p.evaluate(expr)) return; await wait(50); } assert.fail(`${what} (${JSON.stringify(await p.evaluate(`({ count: OpenVibeNotifications.unreadCount, unread: [...document.querySelectorAll('#host .openvibe-notif-item.unread')].map((r) => r.dataset.id) })`))})`); };
    const pick = (p, idx) => p.evaluate(`(() => { const r = document.querySelectorAll('#host .openvibe-notif-item'); ${JSON.stringify(idx)}.forEach((i) => r[i].click()); document.querySelector('#host .ovn-ebar [data-e=read]').click(); })(), 1`);
    const unreadIds = (p) => p.evaluate(`[...document.querySelectorAll('#host .openvibe-notif-item.unread')].map((r) => r.dataset.id).join(',')`);
    try {
        const ctx = await browser.newContext();
        const base = `http://127.0.0.1:${server.address().port}/`;
        const a = await h.openPage(browser, ctx, { width: 390, height: 844 });
        await a.goto(base, { maxMs: 6000 });
        const b = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        await b.goto(base, { maxMs: 6000 });
        for (const p of [a, b]) await until(p, "document.querySelectorAll('#host .openvibe-notif-item.unread').length === 5 && OpenVibeNotifications.unreadCount === 5", 'five unread, the bell says 5');
        await a.evaluate('v.edit(true), 1');
        await until(a, "!!document.querySelector('#host .ovn-ebar:not([hidden])')", 'the edit bar shows');

        // 1. The account answers 500: the rows stay unread and the count is asked again.
        st.mode = '500';
        let counts = st.counts, reads = st.reads;
        await pick(a, [0, 1]);
        await until(a, `document.querySelectorAll('#host .openvibe-notif-item.is-picked').length === 0`, 'picks cleared');
        for (let i = 0; i < 100 && st.counts === counts; i++) await wait(50);
        assert.ok(st.reads > reads, 'the read was sent');
        assert.ok(st.counts > counts, 'after the failed read the count is asked of the account');
        await until(a, "document.querySelectorAll('#host .openvibe-notif-item.unread').length === 5", 'after a 500 every picked row is still unread');
        assert.equal(await a.evaluate('OpenVibeNotifications.unreadCount'), 5, 'the bell still says 5');
        assert.equal(await b.evaluate("document.querySelectorAll('#host .openvibe-notif-item.unread').length"), 5, 'the other tab still shows them unread');

        // 2. The connection drops (as offline): the same.
        st.mode = 'drop';
        await a.evaluate('v.edit(true), 1');
        counts = st.counts;
        await pick(a, [2]);
        for (let i = 0; i < 100 && st.counts === counts; i++) await wait(50);
        await until(a, "document.querySelectorAll('#host .openvibe-notif-item.unread').length === 5", 'after a dropped connection the row is still unread');
        assert.equal(await unreadIds(a), '300,301,302,303,304');

        // 3. The account takes it: the bell, the other tab and the tabs' counts follow the answer, not the next poll
        // (the count asked of the account would still say 5 here).
        st.mode = 'ok'; st.countOverride = 5;
        await a.evaluate('v.edit(true), 1');
        const tabs = st.tabs;
        await pick(a, [0, 1]);
        await until(a, 'OpenVibeNotifications.unreadCount === 3', 'the bell says 3 from the answer');
        await until(a, "document.querySelectorAll('#host .openvibe-notif-item.unread').length === 3", 'the two read rows lose their unread look');
        await until(b, 'OpenVibeNotifications.unreadCount === 3', 'the other tab says 3');
        await until(b, "document.querySelectorAll('#host .openvibe-notif-item.unread').length === 3", 'and greys the same two rows');
        for (let i = 0; i < 100 && st.tabs === tabs; i++) await wait(50);
        assert.ok(st.tabs > tabs, 'the tabs\' counts are asked again');
        console.log('notifications-edit-read-chrome: Mark read keeps rows unread when the account refuses it or the line drops; when it works the bell, the tabs and the other tab follow the answer');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
