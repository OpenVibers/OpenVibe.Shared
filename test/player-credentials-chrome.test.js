'use strict';
// Real Chromium verifies the Content Credentials label and that poster checks stay out of playback's way.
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

const PAGE = (k, posterOrigin) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Player</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/player.css"></head><body style="margin:0;background:#0b0f19;color:#fff">
<video data-ov-player controls preload="none" playsinline poster="${posterOrigin}/poster.jpg?k=${k}" src="/missing.mp4" style="width:100%;aspect-ratio:16/9"></video>
<script src="/player.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const kind = u.searchParams.get('k');
    if (u.pathname === '/' && posters[kind]) {
        const posterOrigin = u.searchParams.get('probe') === 'other' ? `http://localhost:${server.address().port}` : '';
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(PAGE(kind, posterOrigin));
    }
    if (u.pathname === '/poster.jpg') { const b = posters[u.searchParams.get('k')] || posters.signed; res.writeHead(200, { 'content-type': 'image/jpeg', 'content-length': b.length }); return res.end(b); }
    if (/^(player|credentials)\.(js|css)$/.test(u.pathname.slice(1))) { const name = u.pathname.slice(1); res.writeHead(200, { 'content-type': name.endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

const CHIP = `(() => { const r = document.querySelector('.ov-player'); const c = r && r.querySelector('.ov-player-cred');
    const box = c && !c.hidden ? c.getBoundingClientRect() : null;
    return { hasPoster: !!(r && r.classList.contains('has-poster')), big: !!(r && r.querySelector('.ov-player-big')),
        words: c ? c.textContent : '', label: c?.getAttribute('aria-label'), invalid: !!(c && c.classList.contains('is-invalid')), shown: !!box,
        within: box ? (box.left >= 0 && box.right <= innerWidth && box.top >= 0) : false, w: box ? Math.round(box.width) : 0 }; })()`;

function installPosterProbe(kind) {
    const probe = window.posterProbe = { requested: 0, chunks: 0, stopped: false, options: null };
    const fetchNormally = window.fetch.bind(window);
    window.fetch = (url, options) => {
        if (new URL(url, location.href).pathname !== '/poster.jpg') return fetchNormally(url, options);
        probe.requested++;
        probe.options = [options.mode, options.redirect, options.credentials];
        options.signal?.addEventListener('abort', () => { probe.stopped = true; });
        if (kind !== 'large') {
            return new Promise((_, reject) => {
                options.signal?.addEventListener('abort', () => reject(options.signal.reason));
            });
        }
        return Promise.resolve({
            ok: true,
            headers: new Headers(),
            body: {
                getReader: () => ({
                    async read() {
                        probe.chunks++;
                        return { done: false, value: new Uint8Array(1_000_000) };
                    },
                    releaseLock() {},
                }),
            },
        });
    };
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-player-cred-'));
    const browser = await h.launch({ tmpDir });
    const port = server.address().port;
    try {
        const base = `http://127.0.0.1:${port}/`;
        for (const width of [390, 1280]) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 700 });
            await page.goto(base + '?k=signed', { maxMs: 8000 });
            const good = await h.eventually(async () => {
                const x = await page.evaluate(CHIP);
                assert.ok(x.hasPoster && x.big && x.shown && !x.invalid && x.within, 'hash status is visible beside Play');
                return x;
            }, { timeout: 15000 });
            assert.strictEqual(good.words, 'Hashes match · signature unchecked');
            assert.match(good.label, /Signature and signer are unverified/);
            assert.ok(good.w > 80 && good.w <= width - 24, `chip fits at ${width}px (${good.w})`);
            await page.close();
            await context.dispose();
        }

        // Tampered: warning chip.
        const p2 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p2.goto(`http://127.0.0.1:${port}/?k=tampered`, { maxMs: 8000 });
        await h.eventually(async () => {
            const x = await p2.evaluate(CHIP);
            assert.ok(x.hasPoster && x.big && x.shown && x.invalid && /failed/.test(x.words) && x.within, `tampered poster chip (${JSON.stringify(x)})`);
            return x;
        }, { timeout: 15000 });

        await p2.close();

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

        await p3.close();

        for (const kind of ['other', 'large', 'slow']) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width: 390, height: 700 });
            await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installPosterProbe})(${JSON.stringify(kind)})` });
            await page.goto(base + '?k=signed&probe=' + kind, { maxMs: 8000 });
            await h.eventually(async () => {
                const ui = await page.evaluate(CHIP);
                assert.ok(ui.big && !ui.shown, `${kind} check leaves Play ready`);
            }, { timeout: 10000 });
            if (kind === 'other') {
                await h.eventually(async () => {
                    assert.strictEqual((await page.evaluate(CHIP)).hasPoster, true);
                }, { timeout: 10000 });
                assert.strictEqual(await page.evaluate('posterProbe.requested'), 0, 'cross-origin posters never start a credential fetch');
            } else {
                const probe = await h.eventually(async () => {
                    const state = await page.evaluate('posterProbe');
                    assert.ok(state.stopped, `${kind} fetch is aborted`);
                    return state;
                }, { timeout: 10000 });
                assert.deepStrictEqual(probe.options, ['same-origin', 'error', 'same-origin']);
                assert.strictEqual(probe.chunks, kind === 'large' ? 5 : 0);
            }
            await page.close();
            await context.dispose();
        }
        console.log('player-credentials: visible hash status, invalid and unsigned fixtures, origin policy, size cap and timeout');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
})().catch((err) => { console.error(err); process.exit(1); });
