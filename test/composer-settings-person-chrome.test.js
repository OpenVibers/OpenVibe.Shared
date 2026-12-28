'use strict';
const serveCss = require('./helpers/serve-css');
// Composer settings belong to their person (12-27). A save still queued when the page moves to another account is
// dropped, never sent with the next person's token (even when the two accounts' versions happen to match, which would
// let it overwrite theirs whole); the one before's /commands leave the page and the new person's are read from their
// account. This browser's copy is shown to its owner only: another person (or nobody) loading a page later finds the
// defaults, even when their account cannot be read; a copy of the release before (no owner) is nobody's. The Network's
// /api/v1/me/composer is a small local stand-in with one account per token and a version check; real headless Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-settings-person-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const acct = {
    tok_1: { rev: 1, prefs: { send_key: 'enter', density: 'comfy', snippets: [] } },
    tok_2: { rev: 2, prefs: { send_key: 'enter', density: 'comfy', snippets: [{ trigger: 'bee', text: 'B words' }] } },
};
const st = { puts: [], hold: null, failGet: new Set() };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    const json = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const tok = String(req.headers.authorization || '').replace(/^Bearer /, '');
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', async () => {
        if (u === '/ov-composer.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-composer.js'))); }
        const a = acct[tok];
        if (u === '/me/composer' && !a) return json({ error: 'unauthorized' }, 401);
        if (u === '/me/composer' && req.method === 'GET') return st.failGet.has(tok) ? json({ error: 'down' }, 500) : json(a);
        if (u === '/me/composer' && req.method === 'PUT') {
            const b = JSON.parse(body || '{}');
            st.puts.push({ tok, snippets: ((b.prefs && b.prefs.snippets) || []).map((s) => s.trigger).join(',') });
            if (st.hold && tok === 'tok_1') await st.hold;
            if (b.rev !== a.rev) return json({ error: 'stale' }, 409);
            a.prefs = b.prefs; a.rev += 1;
            return json({ ok: true, rev: a.rev });
        }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7">
<script>
const P = { A: { tok: 'tok_1', id: 'usr_00000000000000000000000001' }, B: { tok: 'tok_2', id: 'usr_00000000000000000000000002' } };
window.__who = new URLSearchParams(location.search).get('who') || null;
window.OpenVibeNavbar = { token: () => (window.__who ? P[window.__who].tok : null), viewer: () => (window.__who ? { signedIn: true, id: P[window.__who].id } : { signedIn: false, id: null }) };
// The navbar's in-page switch: the token and the person change, and openvibe-viewer fires (setUser can change the token
// before its render says who: the event may come later).
window.__as = (w, later) => { window.__who = w; if (!later) dispatchEvent(new CustomEvent('openvibe-viewer')); };
const real = window.fetch.bind(window);
window.fetch = (url, init) => (String(url) === 'https://openvibe.network/api/v1/me/composer' ? real('/me/composer', init) : Promise.resolve(new Response('{}', { status: 404 })));
if (location.search.includes('legacy')) { localStorage.setItem('ov:composer', JSON.stringify({ snippets: [{ trigger: 'old', text: 'Old words' }] })); localStorage.removeItem('ov:composer:of'); }
</script>
<script src="/ov-composer.js"></script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-person-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const ctx = await browser.newContext();
        const base = `http://127.0.0.1:${server.address().port}/`;
        const p = await h.openPage(browser, ctx, { width: 390, height: 844 });
        const snips = () => p.evaluate(`OpenVibeComposer.prefs.snippets.map((s) => s.trigger).join(',')`);
        const until = async (check, what) => { for (let i = 0; i < 100; i++) { if (await check()) return; await wait(50); } assert.fail(`${what} (${JSON.stringify({ acct, puts: st.puts, snips: await snips().catch(() => '?') })})`); };
        const open = async (q) => { await p.goto(base + q, { maxMs: 6000 }); await until(() => p.evaluate(`!!window.OpenVibeComposer`), 'the composer loads'); };

        // 1. A adds /sig and changes a setting at once; the first save is still on its way when the page moves to B (the
        // token first, the navbar's event after the answer).
        await open('?who=A');
        await until(() => p.evaluate(`localStorage.getItem('ov:composer') !== null`), 'A\'s settings are read');
        let release; st.hold = new Promise((ok) => { release = ok; });
        await p.evaluate(`OpenVibeComposer.setPrefs({ snippets: [{ trigger: 'sig', text: 'A private words' }] }), OpenVibeComposer.setPrefs({ density: 'compact' }), 1`);
        await until(() => st.puts.length === 1, 'A\'s first save reaches the account');
        await p.evaluate(`window.__as('B', true), 1`);
        st.hold = null; release();
        await until(() => acct.tok_1.rev === 2, 'A\'s first save is answered');
        // B's account is at A's next version (2): a save sent with B's token and A's version would be taken whole.
        await p.evaluate(`dispatchEvent(new CustomEvent('openvibe-viewer')), 1`);

        // 2. The page shows B's own /commands, read from B's account, not A's.
        await until(async () => (await snips()) === 'bee', 'B sees B\'s /bee and not A\'s /sig');
        // B changes a setting: it queues after anything A left, so once it is saved A's queued save has had its turn.
        await p.evaluate(`OpenVibeComposer.setPrefs({ send_key: 'mod' }), 1`);
        await until(() => acct.tok_2.prefs.send_key === 'mod', 'B\'s own change is saved');
        assert.deepStrictEqual(st.puts.filter((x) => x.tok === 'tok_2').map((x) => x.snippets), ['bee'], 'nothing of A\'s was sent with B\'s token');
        assert.equal(acct.tok_2.rev, 3, 'B\'s account was saved once, by B');
        assert.deepStrictEqual([acct.tok_2.prefs.density, acct.tok_2.prefs.snippets.map((s) => s.trigger).join(',')], ['comfy', 'bee'], 'B\'s account keeps B\'s settings');

        // 3. This browser's copy is its owner's. A's copy is here again; B loads a page while B's account cannot be read.
        await open('?who=A');
        await until(async () => (await snips()) === 'sig', 'A has /sig back from the account');
        st.failGet.add('tok_2');
        await open('?who=B');
        assert.equal(await snips(), '', 'B never sees A\'s /sig, even when B\'s account cannot be read');
        await open('');
        assert.equal(await snips(), '', 'nobody signed in never sees A\'s /sig');
        st.failGet.add('tok_1');
        await open('?who=A');
        assert.equal(await snips(), 'sig', 'A, offline, still has their own copy');

        // 4. A copy of the release before says no owner: nobody's.
        await open('?who=B&legacy=1');
        assert.equal(await snips(), '', 'an owner-less copy is not shown to a signed-in person');
        console.log('composer-settings-person-chrome: a queued save never reaches the next account; settings and /commands are shown to their owner only');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
