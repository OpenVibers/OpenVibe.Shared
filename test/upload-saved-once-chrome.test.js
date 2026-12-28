'use strict';
// An upload that may already be saved is not sent again by itself (the owner, audit 12-24), in a real headless Chrome
// against a local server that saves every POST it reads in full:
//   OVUpload.enhance (a form[data-ov-upload]):
//     1. a 502 after the server read the whole form: sent once, and the meter says it may have been saved (Retry shown);
//     2. the connection dropped after the whole form went: sent once, the same words;
//     3. the connection dropped part way (the server never had it all): sent again by itself, and the page it redirects
//        to opens;
//   OVTransfer.form (one file a request):
//     4. a 502: sent once, the job fails with `unconfirmed`;
//     5. a drop after the whole file went: sent once, `unconfirmed`;
//     6. a busy 503: sent again by itself, and it finishes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('upload-saved-once-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const saved = {};   // path -> how many POSTs arrived in full
const seen = {};    // path -> how many POSTs started
const form = (action) => `<form data-ov-upload method="post" action="${action}" enctype="multipart/form-data"><input type="file" name="file"><button>Post</button></form>`;
const page = (body) => `<!doctype html><meta charset="utf-8"><title>t</title><body>${body}<script src="/ov-upload.js"></script><script src="/ov-transfer.js"></script>`;
const server = http.createServer((req, res) => {
    // A fresh connection for every request: Chrome resends a request on its own when a reused connection closes with no
    // answer, which is the browser's, not the page's; this counts what the page sends.
    res.setHeader('connection', 'close');
    const u = new URL(req.url, 'http://x');
    const file = /^\/(ov-upload\.(js|css)|ov-transfer\.js)$/.exec(u.pathname);
    if (file) { res.writeHead(200, { 'content-type': file[1].endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, file[1]))); }
    if (req.method === 'GET' && u.pathname.startsWith('/form/')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(form('/' + u.pathname.slice(6)))); }
    if (req.method === 'GET' && u.pathname === '/done') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page('<h1>done</h1>')); }
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page('<p>transfer</p>')); }
    const at = u.pathname;
    const n = seen[at] = (seen[at] || 0) + 1;
    if (at === '/mid' && n === 1) { req.once('data', () => req.socket.destroy()); return; }   // gone before it all arrived
    req.on('data', () => {});
    req.on('end', () => {
        saved[at] = (saved[at] || 0) + 1;
        if (at === '/save502' || at === '/t502') { res.writeHead(502, { 'content-type': 'text/html' }); return res.end('<h1>Bad gateway</h1>'); }
        if (at === '/savedrop' || at === '/tdrop') return req.socket.destroy();
        if (at === '/t503' && n === 1) { res.writeHead(503, { 'retry-after': '1', 'content-type': 'application/json' }); return res.end('{"code":"busy"}'); }
        if (at === '/mid') { res.writeHead(303, { location: '/done' }); return res.end(); }
        res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}');
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-once-'));
    const browser = await h.launch({ tmpDir });
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, fn, ms = 20000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out: ' + fn); await pause(100); } };
    const choose = (bytes) => `(() => { const f = document.querySelector('form'); const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${bytes})], 'beach.jpg', { type: 'image/jpeg' })); f.querySelector('input[type=file]').files = dt.files; f.querySelector('button').click(); return true; })()`;
    const failed = `(() => { const m = document.querySelector('.ov-upload-form__meter'); return m && m.dataset.state === 'failed' ? { detail: m.querySelector('.ov-progress__detail').textContent, retry: [...m.querySelectorAll('.ov-progress__retry')].some((b) => !b.hidden && b.textContent === 'Retry') } : null; })()`;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });

        // 1. A 502 after the server read it all.
        await p.goto(base + '/form/save502', { maxMs: 5000 });
        await p.evaluate(choose(200000));
        const f1 = await until(p, failed);
        await pause(2500);   // longer than the first automatic retry would wait (1 s, ±25 %)
        assert.equal(seen['/save502'], 1, 'a 502 is not sent again by itself');
        assert.match(f1.detail, /may have been saved/, f1.detail);
        assert.ok(f1.retry, 'Retry is offered');

        // 2. A drop after it all went.
        await p.goto(base + '/form/savedrop', { maxMs: 5000 });
        await p.evaluate(choose(200000));
        const f2 = await until(p, failed);
        await pause(2500);
        assert.equal(saved['/savedrop'], 1);
        assert.equal(seen['/savedrop'], 1, 'a drop after the whole form went is not sent again by itself');
        assert.match(f2.detail, /may have been saved/, f2.detail);

        // 3. A drop part way: it cannot have been saved, so it goes again and lands.
        await p.goto(base + '/form/mid', { maxMs: 5000 });
        await p.evaluate(choose(48 * 1024 * 1024));
        const landed = await until(p, `location.pathname === '/done' && document.querySelector('h1') ? document.querySelector('h1').textContent : null`, 40000);
        assert.equal(landed, 'done');
        assert.equal(seen['/mid'], 2, 'sent again after a drop part way');
        assert.equal(saved['/mid'], 1, 'and saved once');

        // 4–6. OVTransfer.form.
        await p.goto(base + '/t', { maxMs: 5000 });
        const run = (url) => p.evaluate(`(async () => {
            const job = OVTransfer.send([new File([new Uint8Array(200000)], 'beach.jpg', { type: 'image/jpeg' })], { adapter: OVTransfer.form({ url: ${JSON.stringify(url)} }), resumeKey: false });
            try { const r = await job.done; return { ok: true, r }; } catch (e) { return { ok: false, status: e.status, unconfirmed: !!e.unconfirmed, message: e.message }; }
        })()`);
        const t502 = await run('/t502');
        await pause(2500);
        assert.deepEqual([t502.ok, t502.status, t502.unconfirmed, seen['/t502']], [false, 502, true, 1], 'a 502 is sent once and fails as unconfirmed');
        assert.match(t502.message, /may have been saved/);
        const tdrop = await run('/tdrop');
        await pause(2500);
        assert.deepEqual([tdrop.ok, tdrop.status, tdrop.unconfirmed, seen['/tdrop']], [false, 0, true, 1], 'a drop after the whole file went is sent once');
        const t503 = await run('/t503');
        assert.deepEqual([t503.ok, seen['/t503'], saved['/t503']], [true, 2, 2], 'a busy 503 is sent again and finishes');
        console.log('upload-saved-once-chrome: a 502 or a drop after it all went is sent once and says it may have been saved; a drop part way and a busy 503 are sent again');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
