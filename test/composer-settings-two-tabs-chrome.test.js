'use strict';
const serveCss = require('./helpers/serve-css');
// Composer settings in two tabs of one browser (12-27). A setting changed in tab A and a /command added in tab B both
// stay on the account: B takes A's settings and their version through the storage event and saves on top of them. A
// save refused as out of date (409, another device saved first) reads the account's copy, puts the person's change on
// top of it and saves again with that version. The Network's /api/v1/me/composer is a small local stand-in with a
// version check; real headless Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-settings-two-tabs-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const acct = { rev: 1, prefs: { send_key: 'enter', voice: true, density: 'comfy', snippets: [] } };
const st = { puts: 0, conflicts: 0 };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
        if (u === '/ov-composer.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-composer.js'))); }
        if (u === '/me/composer' && req.method === 'GET') return json(acct);
        if (u === '/me/composer' && req.method === 'PUT') {
            st.puts++;
            const b = JSON.parse(body || '{}');
            if (b.rev !== acct.rev) { st.conflicts++; return json({ error: 'stale' }, 409); }
            acct.prefs = b.prefs; acct.rev += 1;
            return json({ ok: true, rev: acct.rev });
        }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7">
<script>
// Before the composer's own listener: the version another tab's save made, as this tab hears of it.
window.addEventListener('storage', (e) => { if (e.key === 'ov:composer:rev') window.__revHeard = e.newValue; });
window.OpenVibeNavbar = { token: () => 'tok_1', viewer: () => ({ signedIn: true, id: 'usr_00000000000000000000000001' }), viewerToken: () => 'tok_1' };
const real = window.fetch.bind(window);
window.fetch = (url, init) => (String(url) === 'https://openvibe.network/api/v1/me/composer' ? real('/me/composer', init) : Promise.resolve(new Response('{}', { status: 404 })));
</script>
<script src="/ov-composer.js"></script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-two-tabs-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await wait(50); } assert.fail(`${what} (${JSON.stringify(acct)})`); };
    const snips = (p) => p.evaluate(`OpenVibeComposer.prefs.snippets.map((s) => s.trigger).join(',')`);
    try {
        const ctx = await browser.newContext();
        const base = `http://127.0.0.1:${server.address().port}/`;
        const a = await h.openPage(browser, ctx, { width: 390, height: 844 });
        await a.goto(base, { maxMs: 6000 });
        const b = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        await b.goto(base, { maxMs: 6000 });
        for (const p of [a, b]) await until(() => p.evaluate(`!!window.OpenVibeComposer && localStorage.getItem('ov:composer') !== null`), 'each tab has the account\'s settings');

        // 1. A changes a setting; B, holding A's settings from the storage event, adds /sig.
        await a.evaluate(`OpenVibeComposer.setPrefs({ density: 'compact' }), 1`);
        await until(() => acct.rev === 2, 'A\'s setting is saved');
        await until(() => b.evaluate(`OpenVibeComposer.prefs.density === 'compact' && window.__revHeard === '2'`), 'B has A\'s setting and its version');
        await b.evaluate(`OpenVibeComposer.setPrefs({ snippets: OpenVibeComposer.prefs.snippets.concat([{ trigger: 'sig', text: 'Thanks, Sam' }]) }), 1`);
        await until(() => acct.rev === 3, 'B\'s /sig is saved on the account');
        assert.deepStrictEqual([acct.prefs.density, acct.prefs.snippets.map((s) => s.trigger)], ['compact', ['sig']], 'the account keeps both changes');
        assert.equal(st.conflicts, 0, 'B saved with the version A\'s save made (it came with the storage event)');
        assert.equal(await snips(b), 'sig', 'B still has /sig');
        await until(async () => (await snips(a)) === 'sig', 'A gets /sig too');

        // 2. Another device saved first (the account is at a newer version than both tabs know): B's change is put on top.
        acct.prefs = { ...acct.prefs, voice: false }; acct.rev = 10;
        const conflicts = st.conflicts;
        await b.evaluate(`OpenVibeComposer.setPrefs({ send_key: 'mod' }), 1`);
        await until(() => acct.rev === 11, 'B saves again with the account\'s version');
        assert.ok(st.conflicts > conflicts, 'the first save was refused as out of date');
        assert.deepStrictEqual([acct.prefs.voice, acct.prefs.send_key, acct.prefs.density, acct.prefs.snippets.map((s) => s.trigger).join(',')], [false, 'mod', 'compact', 'sig'], 'the other device\'s setting and B\'s change are both kept');
        assert.equal(await b.evaluate(`JSON.stringify([OpenVibeComposer.prefs.voice, OpenVibeComposer.prefs.send_key])`), '[false,"mod"]', 'B shows both');

        // 3. Two changes at once in one tab: one save after the other, each with the version the one before made.
        const c3 = st.conflicts;
        await a.evaluate(`OpenVibeComposer.setPrefs({ voice: true }), OpenVibeComposer.setPrefs({ density: 'comfy' }), 1`);
        await until(() => acct.rev === 13, 'both are saved');
        assert.equal(st.conflicts, c3, 'neither was refused');
        assert.deepStrictEqual([acct.prefs.voice, acct.prefs.density, acct.prefs.send_key], [true, 'comfy', 'mod'], 'the account has both, and B\'s earlier change');
        console.log('composer-settings-two-tabs-chrome: a setting in one tab and a /command in another both stay; an out-of-date save goes again on top of the account\'s copy');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
