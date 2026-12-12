'use strict';
// OVTransfer.receive (4.417.0; the owner 12-12: "fast speeds and ETA features for downloads"), in a real headless Chrome:
//   1. a 6 MiB download cut off after 2 MiB picks up where it stopped (Range + If-Range), the bytes exact, the meter
//      moving with a speed and a time left, one 'retrying' on the way;
//   2. the file changed between the two requests (the server answers 200 to If-Range): it starts over, still exact;
//   3. a server without ranges: a cut-off download starts over;
//   4. a busy 503 with Retry-After is waited out; a 404 fails at once with its status;
//   5. the progress meter (ov-upload.js) says Downloading / Reconnecting / Downloaded for direction: 'down'.
//
//   node test/transfer-receive-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('transfer-receive-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const MiB = 1048576;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const fileA = crypto.randomBytes(6 * MiB);
const fileB = crypto.randomBytes(6 * MiB);

const st = { log: [], cutA: 1, changed: 1, cutPlain: 1, busy: 1, cutOff: 1 };
function sendRange(req, res, body, tag, { cut = 0 } = {}) {
    const range = /^bytes=(\d+)-$/.exec(req.headers.range || '');
    const ifRange = req.headers['if-range'];
    const base = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', etag: tag };
    let start = 0;
    if (range && (!ifRange || ifRange === tag)) {
        start = Number(range[1]);
        res.writeHead(206, { ...base, 'content-length': body.length - start, 'content-range': `bytes ${start}-${body.length - 1}/${body.length}` });
    } else res.writeHead(200, { ...base, 'content-length': body.length });
    if (cut) {
        // Send `cut` bytes, then drop the connection mid-body.
        res.write(body.subarray(start, start + cut), () => setTimeout(() => res.socket.destroy(), 50));
        return;
    }
    res.end(body.subarray(start));
}
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    st.log.push(`${u.pathname} ${req.headers.range || '-'} ${req.headers['if-range'] || '-'}`);
    if (u.pathname === '/ov-transfer.js' || u.pathname === '/ov-upload.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1)))); }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><body><div id="meter"></div><script src="/ov-transfer.js"></script><script src="/ov-upload.js"></script>'); }
    if (u.pathname === '/a.bin') { const cut = st.cutA-- > 0 ? 2 * MiB : 0; return sendRange(req, res, fileA, '"a1"', { cut }); }
    if (u.pathname === '/off.bin') { const cut = st.cutOff-- > 0 ? MiB : 0; return sendRange(req, res, fileA, '"o1"', { cut }); }
    if (u.pathname === '/changes.bin') {
        // First answer: version 1, cut at 1 MiB. Then the file is version 2: If-Range "v1" no longer matches → 200 whole.
        if (st.changed-- > 0) return sendRange(req, res, fileA, '"v1"', { cut: MiB });
        return sendRange(req, res, fileB, '"v2"');
    }
    if (u.pathname === '/plain.bin') {
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fileA.length });
        if (st.cutPlain-- > 0) { res.write(fileA.subarray(0, MiB), () => setTimeout(() => res.socket.destroy(), 50)); return; }
        return res.end(fileA);
    }
    if (u.pathname === '/busy.bin') {
        if (st.busy-- > 0) { res.writeHead(503, { 'retry-after': '1' }); return res.end('busy'); }
        res.writeHead(200, { 'content-type': 'text/plain', 'content-length': 2 }); return res.end('ok');
    }
    res.writeHead(404); res.end('no');
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'transfer-receive-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await page.goto(base + '/', { maxMs: 5000 });
        // A browser that says it is online for cases 1-5 (CI's sandboxed Chrome says offline: case 6 is that one).
        await page.evaluate(`(Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => true }), true)`);
        const pull = (url) => page.evaluate(`(async () => {
            const seen = [];
            const meter = OVUpload.progress(document.getElementById('meter'), { direction: 'down' });
            const labels = new Set();
            const job = OVTransfer.receive(${JSON.stringify(url)}, { onProgress: (p) => { seen.push({ state: p.state, done: p.done, total: p.total, speed: p.speed, eta: p.eta, restarts: p.restarts }); meter.update({ state: p.state, done: p.done, total: p.total, message: p.message }); labels.add(document.querySelector('#meter .ov-progress__label').textContent); } });
            let blob = null, error = null;
            try { blob = await job.done; } catch (e) { error = { message: e.message, status: e.status, code: e.code }; }
            const bytes = blob ? new Uint8Array(await blob.arrayBuffer()) : null;
            const hex = bytes ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('') : null;
            const recv = seen.filter((p) => p.state === 'receiving');
            return { hex, size: bytes ? bytes.length : 0, error, states: [...new Set(seen.map((p) => p.state))], labels: [...labels],
                speed: recv.some((p) => p.speed > 0), eta: recv.some((p) => p.eta != null && p.eta > 0), total: recv.length ? recv[recv.length - 1].total : 0,
                restarts: seen.length ? seen[seen.length - 1].restarts : 0, lastDone: seen.length ? seen[seen.length - 1].done : 0 };
        })()`);

        // 1. Cut after 2 MiB: resumed from there.
        st.log = [];
        const r1 = await pull('/a.bin');
        assert.equal(r1.error, null, JSON.stringify(r1.error));
        assert.equal(r1.hex, sha(fileA), 'the bytes exact');
        assert.equal(r1.total, 6 * MiB);
        assert.ok(r1.states.includes('retrying') && r1.states.includes('done'), r1.states.join(','));
        assert.ok(r1.speed && r1.eta, 'a speed and a time left while receiving');
        assert.equal(r1.restarts, 0, 'never started over');
        assert.match(st.log[1], /^\/a\.bin bytes=\d+- "a1"$/, `resumed with Range + If-Range: ${st.log[1]}`);
        assert.ok(Number(/bytes=(\d+)-/.exec(st.log[1])[1]) >= MiB, 'from where it stopped, not from zero');
        assert.deepEqual(r1.labels.filter((l) => ['Downloading', 'Reconnecting', 'Downloaded'].includes(l)).sort(), ['Downloaded', 'Downloading', 'Reconnecting']);

        // 2. The file changed meanwhile: the server sends it whole; it starts over and is exact.
        const r2 = await pull('/changes.bin');
        assert.equal(r2.hex, sha(fileB), 'the new version, whole');
        assert.equal(r2.restarts, 1);

        // 3. No ranges: a cut-off download starts over.
        st.log = [];
        const r3 = await pull('/plain.bin');
        assert.equal(r3.hex, sha(fileA));
        assert.equal(st.log[1], '/plain.bin - -', 'no Range to a server that never offered one');

        // 4. Busy, then fine; a 404 fails at once.
        const t0 = Date.now();
        const r4 = await pull('/busy.bin');
        assert.equal(r4.size, 2);
        assert.ok(Date.now() - t0 >= 900, 'Retry-After waited out');
        const r5 = await pull('/nope.bin');
        assert.equal(r5.error.status, 404);
        assert.equal(r5.error.code, 'http.404');
        assert.ok(r5.labels.includes('Download failed'));
        // 6. A browser that says it is offline while the server answers (CI's sandboxed Chrome did, and the wait hung
        //    there): the backoff still ends the wait, the download resumes and finishes; the meter says it waited.
        await page.evaluate(`(Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false }), true)`);
        const r6 = await pull('/off.bin');
        assert.equal(r6.hex, sha(fileA), 'finished although the browser says offline');
        assert.ok(r6.states.includes('paused'), r6.states.join(','));
                console.log('transfer-receive-chrome: resumed after a cut (Range + If-Range, exact, speed and time left), started over when the file changed or ranges are off, 503 waited out, 404 at once, the meter says Downloading, a browser that wrongly says offline does not hang');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
