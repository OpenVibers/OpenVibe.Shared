'use strict';
// Real Chromium verifies the Content Credentials label and that poster checks stay out of playback's way.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');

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

const PAGE = (poster, posterAttrs = '', { src = '/missing.mp4', preload = 'none', html = '' } = {}) => `<!doctype html><html lang="en" ${html}><head><meta charset="utf-8"><title>Player</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<link rel="stylesheet" href="/player.css"></head><body style="margin:0;background:#0b0f19;color:#fff">
<video data-ov-player controls preload="${preload}" playsinline poster="${poster}" ${posterAttrs} src="${src}" style="width:100%;aspect-ratio:16/9"></video>
<script src="/player.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const kind = u.searchParams.get('k');
    if (u.pathname === '/' && posters[kind]) {
        const posterOrigin = u.searchParams.get('probe') === 'other' ? `http://localhost:${server.address().port}` : '';
        res.writeHead(200, { 'content-type': 'text/html' });
        return res.end(PAGE(`${posterOrigin}/poster.jpg?k=${kind}`));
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

async function testWatchPoster(browser, { name, width = 390, mode = 'watch', race, result = signed }) {
    const context = await browser.newContext();
    const page = await h.openPage(browser, context, { width, height: 700 });
    const pageOrigin = mode === 'wrong-site' ? 'https://openvibe.live' : 'https://openvibe.video';
    const original = `https://openvibe.media/t/${name}.jpg`;
    const preview = mode === 'wrong-pair' ? original.replace(name, 'vod-90-123456') : original;
    const attrs = `${mode !== 'ordinary' ? 'data-ovv-video' : ''} data-ovv-hls="/playlist.m3u8" data-ov-thumb="${preview}?w=32&amp;fmt=webp"`;
    const requests = [];
    let deferred;
    let interceptError;
    try {
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `
            window.posterChecks = [];
            window.posterRequests = [];
            const fetchNormally = window.fetch.bind(window);
            window.fetch = (source, options) => {
                if (new URL(source, location.href).origin === 'https://openvibe.media') {
                    posterRequests.push([options.mode, options.credentials, options.redirect]);
                }
                return fetchNormally(source, options);
            };
            Object.defineProperty(window, 'OpenVibeCredentials', { configurable: true, set(api) {
                Object.defineProperty(window, 'OpenVibeCredentials', { value: { ...api, async verifyCredentials(bytes) {
                    const result = await api.verifyCredentials(bytes);
                    if (${race === 'play'}) await new Promise((resolve) => { window.finishPosterCheck = resolve; });
                    posterChecks.push(result.status);
                    return result;
                }} });
            }});
        ` });
        page.on('Fetch.requestPaused', ({ requestId, request, resourceType }) => {
            const url = new URL(request.url);
            function reply(body, contentType, responseCode = 200) {
                return page.send('Fetch.fulfillRequest', { requestId, responseCode, body: Buffer.from(body).toString('base64'),
                    responseHeaders: [{ name: 'Content-Type', value: contentType }, { name: 'Access-Control-Allow-Origin', value: '*' }],
                }).catch((err) => { interceptError = err; });
            }
            if (url.href === original && (resourceType === 'Fetch' || resourceType === 'XHR')) {
                requests.push(url.href);
                deferred = () => reply(result || '', 'image/jpeg', result ? 200 : 404);
                if (!race || race === 'play') void deferred();
            } else if (url.origin === 'https://openvibe.media' && url.pathname.startsWith('/t/')) {
                void reply(posters.unsigned, 'image/jpeg');
            } else if (url.origin === pageOrigin && url.pathname === '/') {
                void reply(PAGE(`${original}?w=1280&amp;fmt=webp`, attrs), 'text/html');
            } else if (url.origin === pageOrigin && /^\/(player|credentials)\.(js|css)$/.test(url.pathname)) {
                void reply(fs.readFileSync(path.join(ROOT, url.pathname.slice(1))), url.pathname.endsWith('.js') ? 'application/javascript' : 'text/css');
            } else {
                void reply('', 'text/plain', 404);
            }
        });
        await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
        await page.goto(`${pageOrigin}/`, { maxMs: 2500 });
        await h.eventually(async () => {
            assert.ifError(interceptError);
            const state = await page.evaluate(CHIP);
            assert.ok(state.hasPoster && state.big, `${mode}: resized poster and Play are ready`);
        }, { timeout: 5000 });

        if (mode !== 'watch') {
            assert.deepStrictEqual(requests, [], `${mode} must not authorize the Media original`);
            assert.strictEqual((await page.evaluate(CHIP)).shown, false);
            return;
        }
        await h.eventually(async () => {
            assert.deepStrictEqual(requests, [original], `only the paired original is requested for verification (${JSON.stringify(page.state.urls)})`);
        }, { timeout: 4000 });
        assert.deepStrictEqual(await page.evaluate('posterRequests'), [['cors', 'omit', 'error']]);
        if (race === 'playlist') {
            await page.evaluate("document.querySelector('video').src = '/playlist.m3u8'; true");
        } else if (race === 'swap') {
            await page.evaluate("document.querySelector('video').poster = '/next-poster.jpg'; true");
        } else if (race === 'restart') {
            await page.evaluate("document.querySelector('video').src = '/different.mp4'; true");
            await page.evaluate("document.querySelector('video').src = '/missing.mp4'; true");
        } else if (race === 'play') {
            await h.eventually(async () => assert.strictEqual(await page.evaluate('typeof finishPosterCheck'), 'function'));
            await page.evaluate("document.querySelector('video').dispatchEvent(new Event('play')); finishPosterCheck(); true");
        }
        if (race && race !== 'play') await deferred();
        if (['swap', 'restart', 'play'].includes(race) || !result || result === posters.unsigned) {
            if (result === posters.unsigned || race === 'play') {
                const expected = race === 'play' ? 'hashes-match' : 'unsigned';
                await h.eventually(async () => assert.deepStrictEqual(await page.evaluate('posterChecks'), [expected]));
            }
            await page.settle({ quietMs: 200, maxMs: 2500 });
            assert.strictEqual((await page.evaluate(CHIP)).shown, false, 'a stale, failed, or unsigned check never displays a status');
            return;
        }
        await h.eventually(async () => {
            const state = await page.evaluate(CHIP);
            assert.ok(state.shown && state.within, 'the original poster status is visible');
            assert.strictEqual(state.words, 'Original poster hashes match · signature unchecked');
        }, { timeout: 5000 });
        await page.evaluate("document.querySelector('video').dispatchEvent(new Event('play')); true");
        assert.strictEqual((await page.evaluate(CHIP)).shown, false, 'play hides an already displayed poster status');
    } finally {
        await page.close();
        await context.dispose();
    }
}

// A real sound file: one second of 8 kHz mono PCM, so the browser reads metadata with no picture track.
function silentWav(seconds = 1, rate = 8000) {
    const size = rate * seconds * 2;
    const b = Buffer.alloc(44 + size);
    b.write('RIFF', 0); b.writeUInt32LE(36 + size, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
    b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(size, 40);
    return b;
}
const MEDIA = {
    audio: { path: '/recording.wav', type: 'audio/wav', body: silentWav() },
    picture: { path: '/recording.webm', type: 'video/webm', body: fs.readFileSync(path.join(__dirname, 'fixtures', 'ov-sync-clock.webm')) },
};
const THEMES = Object.fromEntries(BUILTIN_THEMES.filter(({ slug }) => ['paper', 'vibe'].includes(slug)).map((t) => [t.slug,
    `data-theme="${t.slug}" data-theme-mode="${t.mode}" style="color-scheme:${t.mode};${Object.entries(t.variables).map(([k, v]) => `${k}:${v}`).join(';')}"`]));
const LAYOUT = `(() => { const r = document.querySelector('.ov-player'); const v = r.querySelector('video');
    const box = (e) => { if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return b.width && b.height ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
    const chip = r.querySelector('.ov-player-cred'), tag = r.querySelector('.ov-player-audio-tag'), big = r.querySelector('.ov-player-big');
    const p = big.getBoundingClientRect(), hit = document.elementFromPoint(p.left + p.width / 2, p.top + p.height / 2);
    return { audio: r.classList.contains('is-audio'), meta: [v.readyState, v.videoWidth, v.videoHeight], poster: r.classList.contains('has-poster'),
        player: box(r), chip: box(chip), tag: box(tag), big: box(big), words: chip.textContent, tagWords: tag ? tag.textContent : '',
        chipClipped: chip.scrollWidth > chip.clientWidth || chip.scrollHeight > chip.clientHeight, tagClipped: !!tag && tag.scrollWidth > tag.clientWidth,
        tagLines: tag ? Math.round(tag.getBoundingClientRect().height / parseFloat(getComputedStyle(tag).lineHeight)) : 0,
        playShown: getComputedStyle(big).opacity === '1', playHit: !!hit && big.contains(hit) }; })()`;
const overlaps = (a, b) => !!(a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b);
const inside = (a, outer) => !!(a && outer && a.l >= outer.l && a.r <= outer.r && a.t >= outer.t && a.b <= outer.b);

// Video's recording, clip and upload players with a signed poster: the status, "Audio only" and Play stay apart.
async function testLabels(browser, { width, theme, media, kind }) {
    const context = await browser.newContext();
    const page = await h.openPage(browser, context, { width, height: 800 });
    const origin = 'https://openvibe.video';
    const name = kind === 'clip' ? 'clip-21-123456-af9f10' : 'vod-21-123456';
    const original = `https://openvibe.media/t/${name}.jpg`;
    const poster = kind === 'upload' ? '/poster.jpg' : `${original}?w=1280&amp;fmt=webp`;
    const attrs = `data-ovv-video data-ovv-hls="/playlist.m3u8" data-ov-thumb="${original}?w=32&amp;fmt=webp"`;
    const file = MEDIA[media];
    const where = `${kind} ${media} ${theme} ${width}px`;
    let interceptError;
    try {
        page.on('Fetch.requestPaused', ({ requestId, request }) => {
            const url = new URL(request.url);
            const reply = (body, contentType, responseCode = 200) => page.send('Fetch.fulfillRequest', { requestId, responseCode,
                body: Buffer.from(body).toString('base64'),
                responseHeaders: [{ name: 'Content-Type', value: contentType }, { name: 'Access-Control-Allow-Origin', value: '*' }],
            }).catch((err) => { interceptError = err; });
            if (url.href === original || (url.origin === origin && url.pathname === '/poster.jpg')) void reply(signed, 'image/jpeg');
            else if (url.origin === 'https://openvibe.media' && url.pathname === `/t/${name}.jpg`) void reply(posters.unsigned, 'image/jpeg');
            else if (url.origin === origin && url.pathname === '/') void reply(PAGE(poster, attrs, { src: file.path, preload: 'metadata', html: THEMES[theme] }), 'text/html');
            else if (url.origin === origin && url.pathname === file.path) void reply(file.body, file.type);
            else if (url.origin === origin && /^\/(player|credentials)\.(js|css)$/.test(url.pathname)) {
                void reply(fs.readFileSync(path.join(ROOT, url.pathname.slice(1))), url.pathname.endsWith('.js') ? 'application/javascript' : 'text/css');
            } else void reply('', 'text/plain', 404);
        });
        await page.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*' }] });
        await page.goto(`${origin}/`, { maxMs: 2500 });
        const x = await h.eventually(async () => {
            assert.ifError(interceptError);
            const state = await page.evaluate(LAYOUT);
            assert.ok(state.poster && state.chip && state.meta[0] >= 1, `${where}: signed poster status and metadata (${JSON.stringify(state)})`);
            assert.strictEqual(state.audio, media === 'audio', `${where}: the metadata decides the audio cover (${JSON.stringify(state.meta)})`);
            return state;
        }, { timeout: 8000 });
        assert.strictEqual(x.words, kind === 'upload' ? 'Hashes match · signature unchecked' : 'Original poster hashes match · signature unchecked', where);
        assert.ok(inside(x.chip, x.player) && !x.chipClipped, `${where}: the status is whole and inside the player (${JSON.stringify(x)})`);
        assert.ok(x.playShown && x.playHit && !overlaps(x.chip, x.big), `${where}: Play is clear (${JSON.stringify(x)})`);
        if (media === 'audio') {
            assert.strictEqual(x.tagWords, 'Audio only');
            assert.ok(inside(x.tag, x.player) && !x.tagClipped && x.tagLines === 1, `${where}: "Audio only" is whole (${JSON.stringify(x)})`);
            assert.ok(!overlaps(x.chip, x.tag) && x.chip.r + 8 <= x.tag.l, `${where}: the status leaves "Audio only" uncovered (chip ${JSON.stringify(x.chip)}, tag ${JSON.stringify(x.tag)})`);
            assert.ok(!overlaps(x.tag, x.big), `${where}: "Audio only" stays off Play`);
        } else {
            assert.ok(!x.tag && x.meta[1] > 0, `${where}: a picture track shows no audio cover`);
        }
    } finally {
        await page.close();
        await context.dispose();
    }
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
        for (const test of [
            { name: 'vod-7-123456' },
            { name: 'clip-7-123456-af9f10', width: 1280, race: 'playlist' },
            { name: 'vod-8-123456', race: 'play' },
            { name: 'vod-9-123456', race: 'swap' },
            { name: 'vod-15-123456', race: 'restart' },
            { name: 'vod-10-123456', result: null },
            { name: 'vod-11-123456', result: posters.unsigned },
            { name: 'vod-12-123456', mode: 'ordinary' },
            { name: 'vod-13-123456', mode: 'wrong-pair' },
            { name: 'vod-14-123456', mode: 'wrong-site' },
            { name: 'stream-live-123456', mode: 'watch-disallowed' },
        ]) await testWatchPoster(browser, test);
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            for (const kind of ['vod', 'clip', 'upload']) await testLabels(browser, { width, theme, media: 'audio', kind });
            for (const kind of ['vod', 'upload']) await testLabels(browser, { width, theme, media: 'picture', kind });
        }
        console.log('player-credentials: scoped Media originals, stale results, playback, invalid and unsigned fixtures, size cap and timeout, labels beside Audio only and Play');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
})().catch((err) => { console.error(err); process.exit(1); });
