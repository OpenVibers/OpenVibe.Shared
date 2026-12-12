'use strict';
// OVUpload.enhance (4.417.0; the owner 12-12: "make all our file upload workflows way smoother … ETA … for all file
// fields everywhere"): a plain multipart form marked data-ov-upload, in a real headless Chrome:
//   1. the same fields as a normal submit (the hidden token, the pressed button, the file's bytes), a busy 503 with
//      Retry-After waited out, a meter under the form while it goes, then the page the server redirects to;
//   2. a refusal (400 HTML) keeps the person on the form with the file still chosen and the server's words shown;
//   3. no file chosen: the browser's own submit, untouched.
//
//   node test/upload-form-enhance-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('upload-form-enhance-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const st = { busy: 1, posts: [] };
const form = (action) => `<form data-ov-upload method="post" action="${action}" enctype="multipart/form-data"><input type="hidden" name="csrf" value="tok"><input type="file" name="file"><button name="go" value="yes">Upload</button></form>`;
const page = (body) => `<!doctype html><meta charset="utf-8"><title>t</title><body>${body}<script src="/ov-upload.js"></script>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ov-upload.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(root, 'ov-upload.css'))); }
    if (u.pathname === '/ov-upload.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-upload.js'))); }
    if (req.method === 'GET' && u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(form('/up'))); }
    if (req.method === 'GET' && u.pathname === '/bad') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(form('/refuse'))); }
    if (req.method === 'GET' && u.pathname === '/plain') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(form('/plain-post'))); }
    if (req.method === 'GET' && /^\/(done|plain-done)$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(`<h1>${u.pathname.slice(1)}</h1>`)); }
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
        const body = Buffer.concat(chunks).toString('latin1');
        st.posts.push({ path: u.pathname, body, type: req.headers['content-type'] || '' });
        if (u.pathname === '/up') {
            if (st.busy-- > 0) { res.writeHead(503, { 'retry-after': '1', 'content-type': 'text/html' }); return res.end('<h1>busy</h1>'); }
            res.writeHead(303, { location: '/done' }); return res.end();
        }
        if (u.pathname === '/refuse') { res.writeHead(400, { 'content-type': 'text/html' }); return res.end(page('<p role="alert">That file is too big for a sound (2 MB at most).</p>')); }
        if (u.pathname === '/plain-post') { res.writeHead(303, { location: '/plain-done' }); return res.end(); }
        res.writeHead(404); res.end();
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-form-'));
    const browser = await h.launch({ tmpDir });
    const until = async (p, fn, ms = 15000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out: ' + fn); await new Promise((r) => setTimeout(r, 100)); } };
    const choose = `(() => { const f = document.querySelector('form'); const dt = new DataTransfer(); const bytes = new Uint8Array(300000); for (let i = 0; i < bytes.length; i++) bytes[i] = i & 255; dt.items.add(new File([bytes], 'tone.mp3', { type: 'audio/mpeg' })); f.querySelector('input[type=file]').files = dt.files; f.querySelector('button').click(); return true; })()`;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });

        // 1. Busy, then redirected; the meter shows while it waits.
        await p.goto(base + '/', { maxMs: 5000 });
        await p.evaluate(choose);
        const label = await until(p, `(() => { const l = document.querySelector('.ov-upload-form__meter .ov-progress__label'); return l && l.textContent === 'Reconnecting' ? l.textContent : null; })()`);
        assert.equal(label, 'Reconnecting');
        assert.ok(await p.evaluate(`!!document.querySelector('link[rel=stylesheet][href$="/ov-upload.css"]')`), 'the meter brings its look');
        const landed = await until(p, `location.pathname === '/done' && document.querySelector('h1') ? document.querySelector('h1').textContent : null`);
        assert.equal(landed, 'done');
        const ups = st.posts.filter((x) => x.path === '/up');
        assert.equal(ups.length, 2, 'one busy answer, one retry');
        const last = ups[1];
        assert.match(last.type, /^multipart\/form-data; boundary=/);
        assert.match(last.body, /name="csrf"\r\n\r\ntok/, 'the hidden token');
        assert.match(last.body, /name="go"\r\n\r\nyes/, 'the pressed button');
        assert.match(last.body, /filename="tone\.mp3"/);
        assert.ok(last.body.length > 300000, 'the file bytes');

        // 2. Refused: still on the form, the file still chosen, the server's words in the meter.
        await p.goto(base + '/bad', { maxMs: 5000 });
        await p.evaluate(choose);
        const said = await until(p, `(() => { const m = document.querySelector('.ov-upload-form__meter'); return m && m.dataset.state === 'failed' ? { detail: m.querySelector('.ov-progress__detail').textContent, path: location.pathname, files: document.querySelector('input[type=file]').files.length } : null; })()`);
        assert.equal(said.path, '/bad');
        assert.equal(said.files, 1, 'the file is still chosen');
        assert.match(said.detail, /too big for a sound/);

        // 3. No file: the browser's own submit.
        await p.goto(base + '/plain', { maxMs: 5000 });
        await p.evaluate(`document.querySelector('button').click()`);
        const plain = await until(p, `location.pathname === '/plain-done' ? 'ok' : null`);
        assert.equal(plain, 'ok');
        assert.ok(!(await p.evaluate(`!!document.querySelector('.ov-upload-form__meter')`)), 'no meter for a form without a file');
        console.log('upload-form-enhance-chrome: the same fields, a 503 waited out with the meter showing, the redirect followed; a refusal keeps the file and shows why; no file submits natively');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
