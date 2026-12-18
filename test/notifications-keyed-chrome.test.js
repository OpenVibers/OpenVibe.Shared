'use strict';
// Keyed notices (M28): one row that updated in place, in a real headless Chrome.
//   • an active keyed row shows its server sightings count (×7), "updated …" for its last sighting and
//     "since …" for its first, and its menu offers Mute this alert;
//   • a resolved keyed row reads settled (is-resolved + a Resolved chip) and offers no mute;
//   • a keyed row the person muted (on any site) opens marked Muted with Unmute in its menu;
//   • pressing Mute / Unmute posts { key } and re-stamps the row in place;
//   • an unkeyed notice is untouched: no data-key, no mute item.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('notifications-keyed-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const ago = (ms) => new Date(Date.now() - ms).toISOString();
const MIN = 60e3, HOUR = 3600e3, DAY = 24 * HOUR;
const NOTES = [
    { id: 'k1', type: 'WEBHOOK_FAILED', category: 'service', service: 'live', title: 'Webhook delivery failed', message: 'account 42 · 3rd try', priority: 'high', is_read: 0,
        created_at: ago(3 * DAY), notif_key: 'webhook:acc-42', key: 'webhook:acc-42', count: 7, first_at: ago(3 * DAY), last_at: ago(5 * MIN), state: 'active', severity: null,
        actions: [{ label: 'Fix it', url: '/dashboard/streams' }, { label: "Don't remind me", dismiss: true }, { label: 'Evil', url: 'https://evil.example/x' }, { label: 'Sneaky', url: '//evil.example/x' }, { label: 'Script', url: 'javascript:alert(1)' }] },
    { id: 'k2', type: 'WEBHOOK_FAILED', category: 'service', service: 'live', title: 'Webhook delivery failed', message: 'account 9 · resolved itself', priority: 'high', is_read: 1,
        created_at: ago(2 * DAY), notif_key: 'webhook:acc-9', key: 'webhook:acc-9', count: 3, first_at: ago(2 * DAY), last_at: ago(1 * DAY), state: 'resolved', severity: null, resolved_at: ago(1 * DAY) },
    { id: 'k3', type: 'DISK_LOW', category: 'system', service: 'network', title: 'Disk almost full', message: 'Root filesystem has less than 10% free', priority: 'normal', is_read: 0,
        created_at: ago(6 * HOUR), notif_key: 'disk:root', key: 'disk:root', count: 2, first_at: ago(6 * HOUR), last_at: ago(6 * HOUR), state: 'active', severity: null },
    { id: 'p1', type: 'STREAM_LIVE', category: 'stream', service: 'live', title: 'Maticus is live!', message: 'ROBOT', priority: 'normal', is_read: 0, created_at: ago(20 * MIN) },
];
const MUTES = [{ target: 'disk:root', kind: 'key', service: 'network', created_at: ago(1 * HOUR) }, { target: 'webhook:acc-9', kind: 'key', service: 'live', created_at: ago(1 * HOUR) }];
const posts = [];
const reads = [];   // every inbox read URL, so a test can wait for the poll to refetch
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (b) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (u.pathname === '/notification-ui.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'notification-ui.js'))); }
    if (u.pathname === '/notification-ui.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(root, 'notification-ui.css'))); }
    if (u.pathname === '/api/notifications/mutes') return json({ ok: true, mutes: MUTES });
    if (u.pathname === '/api/notifications/mute' || u.pathname === '/api/notifications/unmute') {
        let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => { posts.push([u.pathname, body]); json({ ok: true }); });
        return;
    }
    if (u.pathname === '/api/notifications/unread-count') return json({ count: 3 });
    if (u.pathname === '/api/notifications/unread-by-tab') return json({ tabs: { all: 3 } });
    if (u.pathname === '/api/notifications') {
        reads.push(u.pathname + u.search);
        const pool = u.searchParams.get('read_only') === '1' ? [] : NOTES;
        const off = Number(u.searchParams.get('offset') || 0);
        const lim = Number(u.searchParams.get('limit') || pool.length);
        return json({ notifications: pool.slice(off, off + lim), total: pool.length, has_more: off + lim < pool.length });
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7">
<div id="host"></div><script src="/notification-ui.js"></script>
<script>try { localStorage.removeItem('ovn-unread'); } catch (e) {} OpenVibeNotifications.init({ token: 'tok_1', apiBase: location.origin }); const v = OpenVibeNotifications.renderMenuNotifications(document.getElementById('host'), () => {}); v.showAll();</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'notes-keyed-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const end = Date.now() + 8000;
        while (!(await p.evaluate("document.querySelectorAll('#host .openvibe-notif-item').length === 4")) && Date.now() < end) await wait(80);
        const stamped = await p.evaluate("new Promise((done) => { const t = setInterval(() => { const r = document.querySelector('[data-key=\"disk:root\"]'); if (r && r.classList.contains('is-muted')) { clearInterval(t); done(true); } }, 60); setTimeout(() => { clearInterval(t); done(false); }, 5000); })");
        assert.equal(stamped, true, 'a key muted on another site opens marked Muted');
        const rows = await p.evaluate(`[...document.querySelectorAll('#host .openvibe-notif-item')].map((r) => ({
            id: r.dataset.id, key: r.dataset.key || null,
            resolved: r.classList.contains('is-resolved'), muted: r.classList.contains('is-muted'),
            count: (r.querySelector('.meta .count') || {}).textContent || null,
            time: (r.querySelector('.meta span[title]:not(.count)') || {}).textContent || null,
            since: /^since /.test(((r.querySelector('.meta .since') || {}).textContent) || ''),
            resolvedChip: !!r.querySelector('.meta .resolved'), mutedChip: !!r.querySelector('.meta .muted-chip'),
            resolvedContrast: (() => { const chip = r.querySelector('.meta .resolved'); if (!chip) return null;
                const lum = (rgb) => { const nums = (String(rgb).match(/[0-9]+/g) || []).slice(0, 3).map(Number); if (nums.length < 3) return null; const m = nums.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
                let bg = getComputedStyle(r).backgroundColor, node = r;
                while ((bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') && node.parentElement) { node = node.parentElement; bg = getComputedStyle(node).backgroundColor; }
                const a = lum(getComputedStyle(chip).color), b = lum(bg);
                return a == null || b == null ? null : Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 10) / 10; })(),
            muteBtn: (r.querySelector('[data-row="mute"] > span') || {}).textContent || null,
            unmuteBtn: (r.querySelector('[data-row="unmute"] > span') || {}).textContent || null,
        }))`);
        const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
        assert.equal(byId.k1.key, 'webhook:acc-42');
        assert.equal(byId.k1.count, '×7', 'the server sightings count shows, though the row is one id');
        assert.match(byId.k1.time || '', /^updated /, `its time is the last sighting: ${byId.k1.time}`);
        assert.equal(byId.k1.since, true, 'and since when, its first sighting being another day');
        assert.equal(byId.k1.muteBtn, 'Mute this alert');
        // M28 actions (review): a same-site path resolves against the verified service origin, a
        // dismiss action renders as the mute button, and unsafe destinations never render.
        const k1Acts = await p.evaluate(`[...document.querySelector('[data-key="webhook:acc-42"]').querySelectorAll('.ovn-act')].map((b) => [b.textContent, b.dataset.row, b.dataset.url || null])`);
        assert.deepEqual(k1Acts, [
            ['Fix it', 'go', 'https://openvibe.live/dashboard/streams'],
            ["Don't remind me", 'mute-action', null],
        ], `relative path resolves to the service origin, dismiss renders, evil/protocol-relative/javascript dropped: ${JSON.stringify(k1Acts)}`);
        assert.equal(byId.k2.resolved, true); assert.equal(byId.k2.resolvedChip, true);
        assert.ok(byId.k2.resolvedContrast >= 4.5, `the Resolved+muted label reads at ${byId.k2.resolvedContrast}:1 on the real stylesheet (no row opacity over text, 02:49/02:58)`);
        assert.equal(byId.k2.muteBtn, null, 'a resolved row offers no mute');
        assert.equal(byId.k3.muted, true); assert.equal(byId.k3.mutedChip, true);
        assert.equal(byId.k3.unmuteBtn, 'Unmute this alert');
        assert.equal(byId.p1.key, null, 'an unkeyed notice carries no key');
        assert.equal(byId.p1.muteBtn, null);
        // A coalesced repeat (same unread count, sightings 7 -> 8) refreshes the open list
        // without replaying a toast (07:42): the poll path reloads visible lists always.
        NOTES[0].count = 8;
        await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
        const end2 = Date.now() + 6000;
        let refreshed = false;
        while (!refreshed && Date.now() < end2) {
            refreshed = await p.evaluate("((document.querySelector('[data-key=\"webhook:acc-42\"] .meta .count') || {}).textContent === '\u00d78')");
            if (!refreshed) await wait(100);
        }
        assert.equal(refreshed, true, 'the open list shows \u00d78 after a same-count coalesced repeat');
        assert.equal(await p.evaluate("document.querySelectorAll('.ovn-toast').length"), 0, 'the refresh replays no toast');
        // An UNCHANGED poll must not reset an open inbox (07:57): 40 rows loaded across two
        // pages, focus on an older row -- the poll refetches the loaded window in place.
        for (let i = 4; i <= 43; i++) NOTES.push({ id: 'n' + i, type: 'WEBHOOK_FAILED', category: 'service', service: 'live', title: 'Older notice ' + i, message: 'm' + i, priority: 'low', is_read: 1, created_at: ago(i * 60 * 1000) });
        await p.evaluate("(async () => { const h = document.createElement('div'); h.id = 'host2'; document.body.appendChild(h); OpenVibeNotifications.renderInbox(h); })()");
        const end3 = Date.now() + 9000;
        let loaded = 0;
        while (loaded < 44 && Date.now() < end3) {
            loaded = await p.evaluate("document.querySelectorAll('#host2 .openvibe-notif-item').length");
            if (loaded < 44) { await p.evaluate("(() => { const l = document.querySelector('#host2 [data-role=list]'); if (!l) return; l.scrollTop = l.scrollHeight; l.dispatchEvent(new Event('scroll')); const b = l.querySelector('[data-act=more]'); if (b) b.click(); })()"); await wait(150); }
        }
        assert.equal(loaded, 44, 'the inbox loaded two pages (44 rows: 4 fixture + 40 older)');
        const focusId = await p.evaluate("(() => { const rows = document.querySelectorAll('#host2 .openvibe-notif-item'); const el = rows[35].querySelector('[tabindex]') || rows[35].querySelector('a') || rows[35].querySelector('button'); el.focus(); return document.activeElement === el ? rows[35].dataset.id : 'UNFOCUSED:' + document.activeElement.tagName; })()");
        assert.ok(!String(focusId).startsWith('UNFOCUSED'), 'the older row control took focus before the poll');
        const reads0 = reads.length;
        await p.evaluate("document.dispatchEvent(new Event('visibilitychange'))");
        const end4 = Date.now() + 9000;
        while (reads.length <= reads0 && Date.now() < end4) await wait(80);
        assert.ok(reads.length > reads0, 'the unchanged poll refetched the loaded window');
        let kept = false;
        while (!kept && Date.now() < end4) {
            kept = await p.evaluate(`document.querySelectorAll('#host2 .openvibe-notif-item').length === 44 && ((document.activeElement || {}).closest ? ((document.activeElement.closest('[data-id]') || {}).dataset || {}).id : null) === ${JSON.stringify(focusId)}`);
            if (!kept) await wait(80);
        }
        assert.equal(kept, true, 'an unchanged poll keeps every loaded row and the older row focus (no reset to page one)');

        const press = (sel) => p.evaluate(`(() => {
            const item = document.querySelector(${JSON.stringify(sel)});
            item.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            const b = item.querySelector('[data-row="mute"], [data-row="unmute"]');
            if (!b) return 'no-button';
            b.click();
            return b.dataset.row;
        })()`);
        assert.equal(await press('[data-key="webhook:acc-42"]'), 'mute');
        await wait(400);
        assert.deepEqual(posts.map(([u]) => u), ['/api/notifications/mute']);
        assert.match(posts[0][1], /webhook:acc-42/, `the mute posts the key: ${posts[0][1]}`);
        assert.match(posts[0][1], /"service":\s*"live"/, `the mute posts key + service: ${posts[0][1]}`);
        const afterMute = await p.evaluate(`(() => { const r = document.querySelector('[data-key="webhook:acc-42"]');
            return [r.classList.contains('is-muted'), !!r.querySelector('.meta .muted-chip'),
                (r.querySelector('[data-row="unmute"] > span') || {}).textContent]; })()`);
        assert.deepEqual(afterMute, [true, true, 'Unmute this alert'], 'the row re-stamps as muted in place');

        assert.equal(await press('[data-key="webhook:acc-42"]'), 'unmute');
        await wait(400);
        assert.deepEqual(posts.map(([u]) => u), ['/api/notifications/mute', '/api/notifications/unmute']);
        const afterUnmute = await p.evaluate(`(() => { const r = document.querySelector('[data-key="webhook:acc-42"]');
            return [r.classList.contains('is-muted'), !!r.querySelector('.meta .muted-chip')]; })()`);
        assert.deepEqual(afterUnmute, [false, false], 'unmuting clears the mark in place');

        // The dismiss action itself mutes the key (with the row's service), no menu needed.
        await p.evaluate(`document.querySelector('[data-key="webhook:acc-42"] .ovn-act[data-row="mute-action"]').click()`);
        await wait(400);
        assert.deepEqual(posts.map(([u]) => u), ['/api/notifications/mute', '/api/notifications/unmute', '/api/notifications/mute']);
        assert.match(posts[2][1], /webhook:acc-42/);
        assert.match(posts[2][1], /"service":\s*"live"/, `the dismiss action posts key + service: ${posts[2][1]}`);
        const afterDismiss = await p.evaluate(`document.querySelector('[data-key="webhook:acc-42"]').classList.contains('is-muted')`);
        assert.equal(afterDismiss, true, 'the dismiss action muted the row in place');
        console.log('notifications-keyed-chrome: ×7 with updated/since, resolved settled, muted stamped, mute/unmute post the key');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
