'use strict';
// player-prefs across two sites (M25) in real Chrome: a choice made on site 1 syncs to the
// account and arrives on site 2 (a different origin, fresh localStorage); the newest change
// wins back the other way; a signed-out page never reaches the account endpoint; and the
// first read on a fresh site is the local default (no flash of the wrong state beyond the
// local copy — the account copy merges in per setting when it lands).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('player-prefs-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');
const prefsJs = fs.readFileSync(path.join(root, 'player-prefs.js'), 'utf8');

let accountBlob = null;
let accountHits = 0;
const account = http.createServer((req, res) => {
    // Credentialed CORS, as the real Network endpoint sends.
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, accept');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(''); }
    const p = req.url.split('?')[0];
    if (p === '/api/themes/me/player') {
        accountHits++;
        if (!/^Bearer \S+/.test(req.headers.authorization || '')) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"no"}'); }
        if (req.method === 'PUT') {
            let body = '';
            req.on('data', (c) => { body += c; });
            req.on('end', () => { try { accountBlob = JSON.parse(body); } catch { accountBlob = null; } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, player: accountBlob })); });
            return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ player: accountBlob }));
    }
    res.writeHead(404); res.end('');
});

function makeSite(accountBase, signedIn, seedJson) {
    const page = `<!doctype html><meta charset="utf-8"><body>
<script>${signedIn ? `window.OpenVibeNavbar = { token: () => 'tok-site' };` : ''}${seedJson ? `localStorage.setItem('ov_player_prefs', ${JSON.stringify(seedJson)});` : ''}</script>
<script src="/player-prefs.js"></script>
<script>
window.__events = [];
OVPlayerPrefs.init({ apiBase: '${accountBase}' });
OVPlayerPrefs.on((k, v) => window.__events.push([k, v]));
window.__ready = true;
</script></body>`;
    return http.createServer((req, res) => {
        if (req.url === '/player-prefs.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(prefsJs); }
        res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
    });
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    await new Promise((ok) => account.listen(0, '127.0.0.1', ok));
    const accountBase = `http://127.0.0.1:${account.address().port}`;
    const site1 = makeSite(accountBase, true);
    const site2 = makeSite(accountBase, true, JSON.stringify({ v: { volume: 0.9 }, at: { volume: Date.now() + 100000 } }));
    const siteOut = makeSite(accountBase, false);
    for (const s of [site1, site2, siteOut]) await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
    const url1 = `http://127.0.0.1:${site1.address().port}/`;
    const url2 = `http://127.0.0.1:${site2.address().port}/`;
    const urlOut = `http://127.0.0.1:${siteOut.address().port}/`;

    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovprefs-')) });
    try {
        // Site 1: choose captions off + volume 0.4; the account copy lands.
        const ctx1 = await browser.newContext();
        const p1 = await h.openPage(browser, ctx1, { width: 900, height: 600 });
        await p1.goto(url1, { maxMs: 8000 });
        const until1 = async (expr) => { const end = Date.now() + 8000; while (Date.now() < end) { const v = await p1.evaluate(expr); if (v) return v; await wait(60); } return false; };
        assert.ok(await until1(`!!window.__ready`), 'site 1 mounts player-prefs');
        await p1.evaluate(`OVPlayerPrefs.set('captions', false); OVPlayerPrefs.set('volume', 0.4);`);
        const pushed = await until1(`!!(window.__events.length >= 2)`);
        assert.ok(pushed, 'site 1 reports its own changes');
        const end1 = Date.now() + 8000;
        while (Date.now() < end1 && !accountBlob) await wait(80);
        assert.ok(accountBlob && accountBlob.v.captions === false && accountBlob.v.volume === 0.4, `the account copy landed (${JSON.stringify(accountBlob && accountBlob.v)})`);

        // Site 2 (fresh storage): the first read is the local default; the account copy then merges in.
        const p2 = await h.openPage(browser, await browser.newContext(), { width: 900, height: 600 });
        await p2.goto(url2, { maxMs: 8000 });
        const firstRead = await p2.evaluate(`OVPlayerPrefs.get('volume')`);
        assert.strictEqual(firstRead, 0.9, 'site 2 reads its local copy synchronously (before/regardless of the pull)');
        const end2 = Date.now() + 8000;
        let adopted = false;
        while (Date.now() < end2) {
            adopted = await p2.evaluate(`OVPlayerPrefs.get('captions') === false`);
            if (adopted) break;
            await wait(120);
        }
        assert.ok(adopted, 'site 2 adopts the account captions choice per setting');
        const localNewerKept = await p2.evaluate(`OVPlayerPrefs.get('volume')`);
        assert.strictEqual(localNewerKept, 0.9, 'site 2 locally newer volume survives the pull (newest wins per setting)');
        const ls2 = await p2.evaluate(`localStorage.getItem('ov_player_prefs')`);
        assert.ok(ls2 && JSON.parse(ls2).v.captions === false, 'the adopted copy is in site 2 localStorage');

        // Site 2 turns captions back on; site 1 (reloaded) follows — newest wins.
        await p2.evaluate(`OVPlayerPrefs.set('captions', true)`);
        const end3 = Date.now() + 8000;
        while (Date.now() < end3 && !(accountBlob && accountBlob.v.captions === true)) await wait(80);
        assert.ok(accountBlob && accountBlob.v.captions === true, 'the newer choice reaches the account');
        await p1.goto(url1, { maxMs: 8000 });
        const end4 = Date.now() + 8000;
        let followed = false;
        while (Date.now() < end4) {
            followed = await p1.evaluate(`OVPlayerPrefs.get('captions') === true`);
            if (followed) break;
            await wait(120);
        }
        assert.ok(followed, 'site 1 follows the newest choice');

        // Signed out: local only, the account endpoint is never called.
        const hitsBefore = accountHits;
        const pOut = await h.openPage(browser, await browser.newContext(), { width: 900, height: 600 });
        await pOut.goto(urlOut, { maxMs: 8000 });
        await pOut.evaluate(`OVPlayerPrefs.set('captions', false); OVPlayerPrefs.get('volume');`);
        await wait(700);
        assert.strictEqual(accountHits, hitsBefore, 'a signed-out page makes no account calls');
        const outVal = await pOut.evaluate(`OVPlayerPrefs.get('captions')`);
        assert.strictEqual(outVal, false, 'the signed-out choice still persists locally');

        console.log('player-prefs-chrome: two sites sync per setting, newest wins, signed-out stays local');
    } finally {
        await browser.close().catch(() => {});
        for (const s of [site1, site2, siteOut, account]) s.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
