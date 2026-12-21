'use strict';
// The player's Content Credentials chip (player.js + credentials.js): a c2patool-signed poster shows the
// creator tool and the pipeline's action; a tampered poster shows the warning chip; an unsigned poster shows
// nothing — and playback chrome (the big play button) is there in every case. Real headless Chrome at 390 px.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('player-credentials-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const signed = fs.readFileSync(path.join(__dirname, 'fixtures', 'c2pa-signed.jpg'));
function stripJumbf(bytes) {
    const out = [];
    let i = 0;
    while (i < bytes.length) {
        if (bytes[i] !== 0xFF) { out.push(bytes[i]); i++; continue; }
        const m = bytes[i + 1];
        if (m === 0xDA || m === 0xD9) { out.push(bytes.subarray(i)); break; }
        if (m === 0xD8 || (m >= 0xD0 && m <= 0xD9)) { out.push(bytes.subarray(i, i + 2)); i += 2; continue; }
        const len = bytes.readUInt16BE(i + 2);
        if (m !== 0xEB) out.push(bytes.subarray(i, i + 2 + len));
        i += 2 + len;
    }
    return Buffer.concat(out.map((c) => Buffer.from(c)));
}
const tampered = Buffer.from(signed);
tampered[tampered.length - 50] ^= 0xFF;
const posters = { signed, unsigned: stripJumbf(signed), tampered };

const PAGE = (k) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Player</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/player.css"></head><body style="margin:0;background:#0b0f19;color:#fff">
<video data-ov-player controls preload="none" playsinline poster="/poster.jpg?k=${k}" src="/missing.mp4" style="width:100%;aspect-ratio:16/9"></video>
<script src="/player.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/' && posters[u.searchParams.get('k')]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE(u.searchParams.get('k'))); }
    if (u.pathname === '/poster.jpg') { const b = posters[u.searchParams.get('k')] || posters.signed; res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': b.length }); return res.end(b); }
    if (/^(player|credentials)\.(js|css)$/.test(u.pathname.slice(1))) { const name = u.pathname.slice(1); res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

const CHIP = `(() => { const r = document.querySelector('.ov-player'); const c = r && r.querySelector('.ov-player-cred');
    const box = c && !c.hidden ? c.getBoundingClientRect() : null;
    return { hasPoster: !!(r && r.classList.contains('has-poster')), big: !!(r && r.querySelector('.ov-player-big')),
        words: c ? c.textContent : '', invalid: !!(c && c.classList.contains('is-invalid')), shown: !!box,
        within: box ? (box.left >= 0 && box.right <= innerWidth && box.top >= 0) : false, w: box ? Math.round(box.width) : 0 }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-player-cred-'));
    const browser = await h.launch({ tmpDir });
    const port = server.address().port;
    try {
        // Signed: verified chip naming creator + action, inside the phone-width viewport, play button intact.
        const p1 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p1.goto(`http://127.0.0.1:${port}/?k=signed`, { maxMs: 8000 });
        const good = await h.eventually(async () => {
            const x = await p1.evaluate(CHIP);
            assert.ok(x.hasPoster && x.big && x.shown && !x.invalid && /OpenVibe Media pipeline/.test(x.words) && /edited/.test(x.words) && x.within, `signed poster chip (${JSON.stringify(x)})`);
            return x;
        }, { timeout: 15000 });
        assert.ok(good.w > 80 && good.w <= 366, `chip fits 390px (${good.w})`);

        // Tampered: warning chip.
        const p2 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p2.goto(`http://127.0.0.1:${port}/?k=tampered`, { maxMs: 8000 });
        await h.eventually(async () => {
            const x = await p2.evaluate(CHIP);
            assert.ok(x.hasPoster && x.big && x.shown && x.invalid && /failed/.test(x.words) && x.within, `tampered poster chip (${JSON.stringify(x)})`);
            return x;
        }, { timeout: 15000 });

        // Unsigned: no chip at all, once the poster itself has loaded and the check had its chance.
        const p3 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p3.goto(`http://127.0.0.1:${port}/?k=unsigned`, { maxMs: 8000 });
        await h.eventually(async () => {
            const x = await p3.evaluate(CHIP);
            assert.ok(x.hasPoster && x.big, `poster loaded (${JSON.stringify(x)})`);
            return x;
        }, { timeout: 15000 });
        await new Promise((r) => setTimeout(r, 1500));
        const none = await p3.evaluate(CHIP);
        assert.strictEqual(none.shown, false, `unsigned poster shows no chip (${JSON.stringify(none)})`);

        console.log('player-credentials: signed chip, tampered warning, unsigned silence — all at 390px');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
})().catch((err) => { console.error(err); process.exit(1); });
