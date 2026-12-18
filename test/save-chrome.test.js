'use strict';
const serveCss = require('./helpers/serve-css');
// ov-save.js in a real headless Chrome (4.378.0; plan 10.1, UI note #290). Against a stand-in for Network's frame:
//   - the buttons are hidden in the markup and shown by the script, read once (one state request for the page);
//   - one already saved shows Saved (aria-pressed), the other Save;
//   - a press saves (PUT with the item and the person's token), a second press removes (DELETE), each once;
//   - a signed-out press (401) says so and goes to the page's own sign-in link.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('save-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const button = (id, title) => `<button data-ov-save data-site="openvibe.news" data-kind="brief" data-id="${id}" data-title="${title}" data-url="https://openvibe.news/briefs/${id}" hidden></button>`;
const page = (signedIn) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Brief</title><link rel="icon" href="data:,"></head><body>
<nav class="openvibe-navbar"><a href="/login?return=x">Sign in</a></nav>
${button('1', 'Rain in Seattle')}${button('2', 'Geese at dawn')}
<script>window.OVSaveFrame = location.origin + '/frame'; window.OpenVibeNavbar = { token: () => ${signedIn ? "'tok_123'" : 'null'} };</script>
<script src="/ov-save.js" defer></script></body></html>`;

const saved = new Set(['openvibe.news|brief|2']);
const asked = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/' || u.pathname === '/out') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.pathname === '/')); }
    if (u.pathname === '/ov-save.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-save.js'))); }
    if (u.pathname === '/login') { asked.push(['LOGIN']); res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<p>sign in</p>'); }
    if (u.pathname.startsWith('/frame/saved')) {
        const auth = req.headers.authorization || '';
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
            asked.push([req.method, u.pathname, auth, body ? JSON.parse(body) : null, u.search]);
            if (auth !== 'Bearer tok_123') return json(401, { error: 'sign in to save' });
            if (u.pathname === '/frame/saved/state') return json(200, { saved: String(u.searchParams.get('keys') || '').split(',').filter((k) => saved.has(k)) });
            const key = (q) => `${q.site}|${q.kind}|${q.id}`;
            if (req.method === 'PUT') { const it = JSON.parse(body); saved.add(key(it)); return json(200, { item: it, saved: true }); }
            if (req.method === 'DELETE') { const q = Object.fromEntries(u.searchParams); return json(200, { removed: saved.delete(key(q)) }); }
            return json(404, {});
        });
        return;
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-save-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        let p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        const states = () => p.evaluate("[...document.querySelectorAll('[data-ov-save]')].map((b) => [b.hidden, b.getAttribute('aria-pressed'), b.textContent.trim()])");
        await eventually(async () => assert.deepStrictEqual(await states(), [[false, 'false', 'Save'], [false, 'true', 'Saved']], 'shown, and the saved one says so'));
        assert.strictEqual(asked.filter((a) => a[1] === '/frame/saved/state').length, 1, 'one state read for the page');
        assert.strictEqual(asked[0][2], 'Bearer tok_123', "the person's token goes along");

        await p.evaluate("document.querySelector('[data-ov-save][data-id=\"1\"]').click()");
        await eventually(async () => assert.deepStrictEqual((await states())[0], [false, 'true', 'Saved'], 'a press saves'));
        const put = asked.find((a) => a[0] === 'PUT');
        assert.deepStrictEqual(put[3], { site: 'openvibe.news', kind: 'brief', id: '1', title: 'Rain in Seattle', url: 'https://openvibe.news/briefs/1' });
        await p.evaluate("document.querySelector('[data-ov-save][data-id=\"1\"]').click()");
        await eventually(async () => assert.deepStrictEqual((await states())[0], [false, 'false', 'Save'], 'a second press removes'));
        assert.ok(asked.some((a) => a[0] === 'DELETE' && /id=1/.test(a[4])));
        assert.ok(!saved.has('openvibe.news|brief|1'));
        await p.close();

        p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`${base}/out`, { maxMs: 5000 });
        await eventually(async () => assert.strictEqual(await p.evaluate("document.querySelector('[data-ov-save]').hidden"), false));
        await p.evaluate("document.querySelector('[data-ov-save]').click()");
        await eventually(async () => assert.ok(asked.some((a) => a[0] === 'LOGIN'), 'signed out: a press goes to sign-in'));
    } finally {
        await browser.close();
        server.close();
    }
    console.log('save-chrome: shown by the script, one state read, save and remove by press, signed out goes to sign-in: passed');
    process.exit(0);
})().catch((e) => { console.error(e); server.close(); process.exit(1); });
