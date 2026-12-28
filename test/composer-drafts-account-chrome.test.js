'use strict';
const serveCss = require('./helpers/serve-css');
// Unsent drafts belong to the person who wrote them (12-27). The home feed's box (OpenVibeComposer.mount) keeps what
// a signed-in person types under their account; another account opening the same page in this browser finds an empty
// box, nobody signed in keeps no draft, a draft from the release before (no account in its key) is dropped unseen, and
// signing out in the page empties the box and drops every draft. Real headless Chrome; the navbar is a stand-in whose
// viewer the page sets from ?who=.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-drafts-account-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const A = 'usr_00000000000000000000000001', B = 'usr_00000000000000000000000002';
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-composer.js'))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;padding:12px;background:#0b1220;color:#e6edf7"><div id="d"></div>
<script>
window.__who = new URLSearchParams(location.search).get('who') || null;
window.OpenVibeNavbar = { token: () => null, viewerToken: () => (window.__who ? 'tok' : ''), viewer: () => (window.__who ? { signedIn: true, id: window.__who } : { signedIn: false, id: null }) };
window.fetch = () => Promise.resolve(new Response('{}', { status: 404 }));
// A draft written by the release before: no account in its key.
if (location.search.includes('legacy')) localStorage.setItem('ov:draft:/#ovh-feed-composer', JSON.stringify({ t: 'old words', at: Date.now() }));
</script>
<script src="/ov-composer.js"></script>
<script>window.box = OpenVibeComposer.mount(document.getElementById('d'), { preset: 'post', id: 'ovh-feed-composer', placeholder: 'Share something', onSubmit: async () => true });</script>`);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-drafts-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const ctx = await browser.newContext();
        const base = `http://127.0.0.1:${server.address().port}/`;
        const p = await h.openPage(browser, ctx, { width: 390, height: 844 });
        const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await p.evaluate(expr)) return; await wait(50); } assert.fail(`${what} (${await p.evaluate(`JSON.stringify({ box: document.querySelector('#d textarea') && document.querySelector('#d textarea').value, keys: Object.keys(localStorage) })`)})`); };
        const open = async (q) => { await p.goto(base + q, { maxMs: 6000 }); await until(`!!document.querySelector('#d textarea')`, 'the box is drawn'); };
        const type = (words) => p.evaluate(`(() => { const t = document.querySelector('#d textarea'); t.value = ${JSON.stringify(words)}; t.dispatchEvent(new Event('input', { bubbles: true })); })(), 1`);
        const box = () => p.evaluate(`document.querySelector('#d textarea').value`);
        const drafts = () => p.evaluate(`Object.keys(localStorage).filter((k) => k.startsWith('ov:draft:')).sort().join(' ')`);

        // 1. A types and leaves without sending: the draft is kept under A.
        await open(`?who=${A}`);
        await type('Hello from A');
        await until(`Object.keys(localStorage).some((k) => k.startsWith('ov:draft:${A}:'))`, 'A\'s draft is kept under A');
        assert.equal(await drafts(), `ov:draft:${A}:/#ovh-feed-composer`, 'one draft, and its key names A');

        // 2. B opens the same page in this browser (with a draft of the release before waiting too): an empty box.
        await open(`?who=${B}&legacy=1`);
        await wait(100);
        assert.equal(await box(), '', 'B\'s box is empty');
        assert.ok(!(await drafts()).includes('ov:draft:/'), 'the draft without an account is dropped');

        // 3. Nobody signed in: an empty box, and what is typed is not kept.
        await open('?legacy=1');
        assert.equal(await box(), '', 'a signed-out box is empty');
        await type('Guest words');
        await wait(600);
        assert.equal(await drafts(), `ov:draft:${A}:/#ovh-feed-composer`, 'nothing kept for nobody (only A\'s own draft is there)');

        // 4. A comes back: their own draft is there.
        await open(`?who=${A}`);
        await until(`document.querySelector('#d textarea').value === 'Hello from A'`, 'A finds their draft');

        // 5. A signs out in the page: the box empties and no draft is left in this browser.
        await p.evaluate(`window.__who = null; window.dispatchEvent(new CustomEvent('openvibe-viewer', { detail: { signedIn: false, id: null } })), 1`);
        await until(`document.querySelector('#d textarea').value === ''`, 'the box empties on sign-out');
        assert.equal(await drafts(), '', 'no draft is left after the sign-out');
        console.log('composer-drafts-account-chrome: a draft is its writer\'s; another account or nobody finds an empty box; a sign-out drops them all');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
