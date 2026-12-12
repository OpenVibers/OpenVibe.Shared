'use strict';
// ov-transfer (4.416.0; the owner 12-12: "a more powerful, modular … shared system … chunking … fast speeds and ETA … all
// file fields everywhere"), in a real headless Chrome against a server that refuses what Space refuses (sizes, sha256s,
// part numbers): the pieces adapter sends only what the server lacks (small files together, a large one in parts with
// their sha256), rides out a 503, counts bytes and speed as they go, and finishes; the same files sent again after a
// "reload" resume from what arrived; the form adapter sends one file a request; untar opens a .tar.gz in the browser.
//
//   node test/transfer-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('transfer-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const MiB = 1048576;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// A tiny tar (ustar) of dist/index.html + dist/a/b.txt, gzipped.
function tar(entries) {
    const blocks = [];
    for (const [name, data] of entries) {
        const hd = Buffer.alloc(512);
        hd.write(name, 0, 100); hd.write('0000644\0', 100); hd.write('0000000\0', 108); hd.write('0000000\0', 116);
        hd.write(data.length.toString(8).padStart(11, '0') + '\0', 124); hd.write('00000000000\0', 136);
        hd.write('        ', 148); hd.write('0', 156); hd.write('ustar\0', 257); hd.write('00', 263);
        let sum = 0; for (const b of hd) sum += b; hd.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
        blocks.push(hd, data, Buffer.alloc((512 - (data.length % 512)) % 512));
    }
    blocks.push(Buffer.alloc(1024));
    return zlib.gzipSync(Buffer.concat(blocks));
}

const st = { uploads: new Map(), known: new Set(), calls: [], fail503: 1, forms: [] };
function readBody(req) { return new Promise((ok) => { const c = []; req.on('data', (x) => c.push(x)); req.on('end', () => ok(Buffer.concat(c))); }); }
const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (u.pathname === '/ov-transfer.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-transfer.js'))); }
    if (u.pathname === '/site.tgz') { res.writeHead(200, { 'content-type': 'application/gzip' }); return res.end(tar([['dist/index.html', Buffer.from('<h1>t</h1>')], ['dist/a/b.txt', Buffer.from('bee')]])); }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><body><script src="/ov-transfer.js"></script>'); }
    const body = await readBody(req);
    let m = null;
    st.calls.push(`${req.method} ${u.pathname}`);
    if (req.headers['x-ov-csrf'] !== 'tok') return json(403, { code: 'form.invalid' });
    if (req.method === 'POST' && u.pathname === '/sites/s1/deploys') {
        const b = JSON.parse(body.toString());
        const fresh = new Map(); for (const f of b.files) if (!st.known.has(f.sha256)) fresh.set(f.sha256, f.size);
        if (!fresh.size) return json(201, { deploy_id: 'dpl_0', redirect: '/deploys/dpl_0' });
        const up = { id: `upl_${st.uploads.size + 1}`, state: 'open', part_bytes: 5 * MiB, required: [...fresh].map(([s, n]) => ({ sha256: s, size: n })), files: new Map(), parts: new Map() };
        st.uploads.set(up.id, up);
        return json(202, { upload: view(up) });
    }
    m = /^\/uploads\/([^/]+)(\/.*)?$/.exec(u.pathname);
    if (m) {
        const up = st.uploads.get(m[1]); if (!up) return json(404, { code: 'upload.not_found' });
        const rest = m[2] || '';
        if (req.method === 'GET' && !rest) return json(200, { upload: view(up) });
        let p;
        if (req.method === 'PUT' && (p = /^\/files\/([0-9a-f]{64})(?:\/parts\/(\d+))?$/.exec(rest))) {
            const r = up.required.find((x) => x.sha256 === p[1]); if (!r) return json(404, { code: 'upload.file_unknown' });
            const parts = Math.max(1, Math.ceil(r.size / up.part_bytes));
            if (!p[2]) { if (parts > 1 || body.length !== r.size || sha(body) !== r.sha256) return json(422, { code: 'upload.sha256_mismatch' }); up.files.set(r.sha256, body); return json(200, { done: true }); }
            const n = Number(p[2]);
            if (n === 2 && st.fail503 > 0) { st.fail503--; return json(503, { code: 'upload.busy' }); }
            const want = n < parts ? up.part_bytes : r.size - up.part_bytes * (parts - 1);
            if (n < 1 || n > parts || body.length !== want) return json(422, { code: 'upload.part_size' });
            if (req.headers['x-ov-part-sha256'] !== sha(body)) return json(422, { code: 'upload.part_sha256' });
            if (!up.parts.has(r.sha256)) up.parts.set(r.sha256, new Map());
            up.parts.get(r.sha256).set(n, body);
            if (up.parts.get(r.sha256).size === parts) { const whole = Buffer.concat([...up.parts.get(r.sha256)].sort((a, b) => a[0] - b[0]).map((x) => x[1])); if (sha(whole) === r.sha256) up.files.set(r.sha256, whole); up.parts.delete(r.sha256); }
            return json(200, { done: up.files.has(r.sha256) });
        }
        if (req.method === 'POST' && rest === '/files') {
            const boundary = /boundary=(.+)$/.exec(req.headers['content-type'] || '')[1];
            const sep = Buffer.from(`--${boundary}`); const got = [];
            let at = body.indexOf(sep);
            while (at >= 0) { const next = body.indexOf(sep, at + sep.length); if (next < 0) break; const part = body.subarray(at + sep.length + 2, next - 2); const he = part.indexOf('\r\n\r\n'); const name = /filename="([^"]+)"/.exec(part.subarray(0, he).toString())[1]; const data = part.subarray(he + 4); const r = up.required.find((x) => x.sha256 === name); if (r && sha(data) === name) { up.files.set(name, Buffer.from(data)); got.push(name); } at = next; }
            return json(200, { received: got, problems: [] });
        }
        if (req.method === 'POST' && rest === '/finish') {
            const missing = up.required.filter((r) => !up.files.has(r.sha256));
            if (missing.length) return json(409, { code: 'upload.incomplete', missing });
            for (const r of up.required) st.known.add(r.sha256);
            up.state = 'done';
            return json(201, { deploy_id: 'dpl_1', redirect: '/deploys/dpl_1' });
        }
        if (req.method === 'DELETE' && !rest) { up.state = 'cancelled'; return json(200, {}); }
    }
    if (req.method === 'POST' && u.pathname === '/form') { st.forms.push(body.length); return json(200, { ok: true, n: st.forms.length }); }
    if (req.method === 'PUT' && (m = /^\/echo\/(\d+)$/.exec(u.pathname))) { (st.echo = st.echo || []).push(Number(m[1])); return json(200, { ok: true }); }
    if (req.method === 'POST' && u.pathname === '/v/start') { const size = Number(u.searchParams.get('size')); st.video = { id: 'v1', size, part_size: 5 * MiB, parts: new Map(), drops: 1 }; return json(201, { id: 'v1', part_size: 5 * MiB, parts_expected: Math.ceil(size / (5 * MiB)), parts_received: [] }); }
    if ((m = /^\/v\/v1\/parts\/(\d+)$/.exec(u.pathname)) && req.method === 'PUT') {
        const n = Number(m[1]);
        st.inflight = (st.inflight || 0) + 1; st.most = Math.max(st.most || 0, st.inflight);
        await new Promise((r) => setTimeout(r, 40)); st.inflight--;
        if (n === 2 && st.video.drops > 0) { st.video.drops--; req.socket.destroy(); return; }
        const parts = Math.ceil(st.video.size / st.video.part_size), want = n < parts ? st.video.part_size : st.video.size - st.video.part_size * (parts - 1);
        if (body.length !== want) return json(422, { code: 'part_size' });
        st.video.parts.set(n, body); return json(200, { ok: true });
    }
    if (req.method === 'POST' && u.pathname === '/v/v1/finish') { const parts = Math.ceil(st.video.size / st.video.part_size); return st.video.parts.size === parts ? json(200, { id: 'v1', ready: true }) : json(409, { code: 'incomplete' }); }
    json(404, { code: 'test.no_route' });
});
function view(up) {
    const required = up.required.map((r) => { const parts = Math.max(1, Math.ceil(r.size / up.part_bytes)); const row = { sha256: r.sha256, size: r.size, done: up.files.has(r.sha256) }; if (parts > 1) { row.parts = parts; row.parts_received = row.done ? [] : [...(up.parts.get(r.sha256) || new Map()).keys()]; } return row; });
    return { id: up.id, state: up.state, part_bytes: up.part_bytes, required, missing: required.filter((r) => !r.done).length };
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'transfer-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await page.goto(base + '/', { maxMs: 5000 });
        // 1. pieces: 30 small files, one 12 MiB file in 3 parts (one 503 on the way), the finish.
        const r1 = await page.evaluate(`(async () => {
            const files = Array.from({ length: 30 }, (_, i) => new File(['small ' + i], 'f' + i + '.txt', { type: 'text/plain' }));
            const big = new Uint8Array(12 * 1048576 + 99); for (let i = 0; i < big.length; i += 4096) big[i] = (i / 4096) & 255;
            files.push(new File([big], 'big.mp4', { type: 'video/mp4' }));
            const seen = [];
            const job = OVTransfer.send(files, { adapter: OVTransfer.pieces({ begin: '/sites/s1/deploys', base: '/uploads', headers: { 'X-OV-CSRF': 'tok' } }), onProgress: (p) => seen.push({ phase: p.phase, done: p.done, total: p.total, speed: p.speed, filesDone: p.filesDone }), resumeKey: 'deploy-s1' });
            const out = await job.done;
            const sending = seen.filter((p) => p.phase === 'sending');
            return { out, phases: [...new Set(seen.map((p) => p.phase))], maxDone: Math.max(...sending.map((p) => p.done)), total: sending.length ? sending[sending.length - 1].total : 0, speed: sending.some((p) => p.speed > 0), filesDone: seen[seen.length - 1].filesDone, kept: Object.keys(localStorage).filter((k) => k.startsWith('ovt:')).length };
        })()`, 60000);
        assert.deepEqual(r1.out, { deploy_id: 'dpl_1', redirect: '/deploys/dpl_1' });
        assert.deepEqual(r1.phases, ['hashing', 'checking', 'sending', 'publishing', 'done']);
        assert.equal(r1.maxDone, r1.total, 'every byte counted once (the 503 part gave its bytes back)');
        assert.ok(r1.total > 12 * MiB, 'the total is what had to be sent');
        assert.ok(r1.speed, 'a speed is reported');
        assert.equal(r1.filesDone, 31, 'every file counted');
        assert.equal(r1.kept, 0, 'a finished upload leaves nothing to resume');
        const parts = st.calls.filter((c) => /\/parts\//.test(c));
        assert.equal(parts.length, 4, '3 parts, one sent twice after a 503');
        assert.equal(st.calls.filter((c) => /^POST \/uploads\/upl_1\/files$/.test(c)).length, 1, '30 small files in one request');

        // 2. The same files again: nothing new to send (201 at once).
        const r2 = await page.evaluate(`(async () => {
            const files = Array.from({ length: 30 }, (_, i) => new File(['small ' + i], 'f' + i + '.txt', { type: 'text/plain' }));
            return await OVTransfer.send(files, { adapter: OVTransfer.pieces({ begin: '/sites/s1/deploys', base: '/uploads', headers: { 'X-OV-CSRF': 'tok' } }) }).done;
        })()`, 30000);
        assert.deepEqual(r2, { deploy_id: 'dpl_0', redirect: '/deploys/dpl_0' });

        // 3. A stop part way, then the same files again ("after a reload"): it resumes and sends only what is missing.
        const before = st.calls.length;
        const r3 = await page.evaluate(`(async () => {
            const make = () => { const b = new Uint8Array(11 * 1048576); b[7] = 7; b[b.length - 1] = 9; return [new File([b], 'resume.mp4', { type: 'video/mp4', lastModified: 1 }), new File(['x'], 'new.txt', { lastModified: 1 })]; };
            const ad = () => OVTransfer.pieces({ begin: '/sites/s1/deploys', base: '/uploads', headers: { 'X-OV-CSRF': 'tok' } });
            const a = OVTransfer.send(make(), { adapter: ad(), concurrency: 1, resumeKey: 'r3', onProgress: (p) => { if (p.phase === 'sending' && p.done >= 5 * 1048576) a.pause(); } });
            const t0 = Date.now(); while (a.progress().done < 5 * 1048576 && Date.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 50));
            await new Promise((r) => setTimeout(r, 300));
            const kept = Object.keys(localStorage).filter((k) => k.startsWith('ovt:')).length;
            const b = OVTransfer.send(make(), { adapter: ad(), resumeKey: 'r3' });
            const out = await b.done;
            a.cancel();
            return { out, kept };
        })()`, 60000);
        assert.equal(r3.kept, 1, 'an unfinished upload is kept to resume');
        assert.equal(r3.out.deploy_id, 'dpl_1');
        const resumed = st.calls.slice(before);
        assert.equal(resumed.filter((c) => c === 'POST /sites/s1/deploys').length, 1, 'the second run did not begin again: it resumed');

        // 4. form: one file a request.
        const r4 = await page.evaluate(`(async () => {
            const files = [new File(['aaa'], 'a.png'), new File(['bbbb'], 'b.png'), new File(['c'], 'c.png')];
            return await OVTransfer.send(files, { adapter: OVTransfer.form({ url: '/form', headers: { 'X-OV-CSRF': 'tok' } }), resumeKey: false }).done;
        })()`, 30000);
        assert.equal(r4.length, 3);
        assert.equal(st.forms.length, 3);

        // 4b. parts: one 13 MiB file in 5 MiB numbered parts on a MediaHub-like server, several at once, a dropped part retried.
        const r4b = await page.evaluate(`(async () => {
            const f = new File([new Uint8Array(13 * 1048576)], 'clip.mp4', { type: 'video/mp4' });
            const j = (u, init) => fetch(u, Object.assign({ headers: { 'X-OV-CSRF': 'tok' } }, init)).then((r) => r.json());
            return await OVTransfer.send([f], { resumeKey: false, adapter: OVTransfer.parts({
                start: (blob) => j('/v/start?size=' + blob.size, { method: 'POST' }),
                part: (id, n) => '/v/' + id + '/parts/' + n, headers: { 'X-OV-CSRF': 'tok' },
                finish: (id) => j('/v/' + id + '/finish', { method: 'POST' }),
            }) }).done;
        })()`, 60000);
        assert.deepEqual(r4b, { id: 'v1', ready: true });
        assert.ok(st.most >= 2, `parts went several at once (${st.most})`);
        assert.equal(st.video.parts.size, 3);

        // 4c. parts that already arrived are not sent again, whether the server says parts_received or `missing` (the drive).
        const r4c = await page.evaluate(`(async () => {
            const f = new File([new Uint8Array(13 * 1048576)], 'held.mp4');
            return await OVTransfer.send([f], { resumeKey: false, adapter: OVTransfer.parts({
                start: async () => ({ id: 'e1', part_size: 5 * 1048576, parts_expected: 3, missing: [2] }),
                part: (id, n) => '/echo/' + n, headers: { 'X-OV-CSRF': 'tok' },
                finish: async () => ({ ok: true }),
            }) }).done;
        })()`, 60000);
        assert.deepEqual(r4c, { ok: true });
        assert.deepEqual(st.echo, [2], 'only the missing part went');

        // 5. untar: a .tar.gz opened in the browser, its shared top folder taken off.
        const r5 = await page.evaluate(`(async () => { const blob = await (await fetch('/site.tgz')).blob(); const files = await OVTransfer.untar(blob); return await Promise.all(files.map(async (f) => f.path + '=' + (await f.blob.text()))); })()`, 30000);
        assert.deepEqual(r5.sort(), ['a/b.txt=bee', 'index.html=<h1>t</h1>']);
        console.log('transfer-chrome: pieces (batch, parts, 503 retried, bytes once, phases), nothing-new, resume after a stop, form, numbered parts (parallel, a drop retried), untar');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
