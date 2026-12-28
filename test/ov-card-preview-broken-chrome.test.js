'use strict';
// A preview whose file does not come (a 404, a 5xx, a picture that does not load) ends (ov-card-preview.js), in real
// headless Chrome at 1280 px; skipped without Chrome. Before, a failed video stayed as if it played: the card kept
// ovcp-playing and an empty progress line, and a live card's broken preview held the one place, so the next live card on
// screen never played by itself. Now the failed one stops (the card hears it), its card is not picked by itself again on
// this page, and the next card plays; a hand's card that failed is not retried in a loop.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ov-card-preview-broken-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'ov-sync-clock.webm'));
const card = 'display:block;width:300px;height:170px;margin:8px';
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Broken</title><link rel="icon" href="data:,"></head>
<body style="margin:0"><div style="display:flex;flex-wrap:wrap">
<a id="good" href="/g" style="${card}" data-ov-preview="/clip.webm" data-ov-preview-auto>Live, working</a>
<a id="gone" href="/x" style="${card}" data-ov-preview="/missing.mp4" data-ov-preview-auto>Live, its preview a 404</a>
<a id="down" href="/d" style="${card}" data-ov-preview="/down.mp4" data-ov-preview-webm="/down.webm">A recording, its server down</a>
<a id="nopic" href="/n" style="${card}" data-ov-preview-strip="/missing.png">Pictures that do not load</a>
</div><script>window.__events = []; document.addEventListener('ov:card-preview', (e) => window.__events.push([e.target.id, e.detail.on]));</script>
<script src="/ov-card-preview.js"></script></body></html>`;
let asked = 0;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/page') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/clip.webm') {
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (!m) { res.writeHead(200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': CLIP.length }); return res.end(CLIP); }
        const from = Number(m[1]), to = m[2] ? Math.min(Number(m[2]), CLIP.length - 1) : CLIP.length - 1;
        res.writeHead(206, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${CLIP.length}`, 'content-length': to - from + 1 });
        return res.end(CLIP.subarray(from, to + 1));
    }
    if (u.pathname === '/ov-card-preview.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-card-preview.js'))); }
    if (/^\/down\./.test(u.pathname)) { asked++; res.writeHead(503); return res.end(); }
    res.writeHead(404); return res.end();
});
const st = (id) => `(() => { const c = document.getElementById('${id}'), m = c.querySelector('.ovcp-media'); return { playing: c.classList.contains('ovcp-playing'), media: !!m, bar: !!c.querySelector('.ovcp-bar'), paused: m && m.tagName === 'VIDEO' ? m.paused : null }; })()`;
const centre = (id) => `(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-card-preview-broken-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await p.goto(`${base}/page`, { maxMs: 5000 });
        // Both live cards are wholly on screen; the later one is picked first, and its file is a 404.
        await eventually(async () => assert.deepStrictEqual((await p.evaluate('window.__events')).slice(0, 1), [['gone', true]], 'the broken live card was tried'));
        await eventually(async () => { const s = await p.evaluate(st('gone')); assert.ok(!s.playing && !s.media && !s.bar, `a 404 ends it: ${JSON.stringify(s)}`); });
        await eventually(async () => { const s = await p.evaluate(st('good')); assert.ok(s.playing && s.paused === false, `the next live card plays: ${JSON.stringify(s)}`); });
        assert.deepStrictEqual(await p.evaluate('window.__events'), [['gone', true], ['gone', false], ['good', true]], 'the card hears its failed preview stop');

        // A resting mouse on a recording whose server answers 503 (its WebM and its MP4): it ends, and is asked once each.
        const d = await p.evaluate(centre('down'));
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: d.x, y: d.y });
        await eventually(async () => assert.ok((await p.evaluate('window.__events')).some(([id, on]) => id === 'down' && on), 'the hover tried it'));
        await eventually(async () => { const s = await p.evaluate(st('down')); assert.ok(!s.playing && !s.media && !s.bar, `a 503 ends it: ${JSON.stringify(s)}`); });
        await eventually(async () => { const s = await p.evaluate(st('good')); assert.ok(s.playing, `the live card plays again: ${JSON.stringify(s)}`); });
        assert.strictEqual((await p.evaluate('window.__events')).filter(([id, on]) => id === 'down' && on).length, 1, 'the failed one is not tried again while the mouse rests');
        assert.ok(asked <= 2, `each file asked once: ${asked}`);

        // A strip whose picture does not load ends too.
        const n = await p.evaluate(centre('nopic'));
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: n.x, y: n.y });
        await eventually(async () => assert.ok((await p.evaluate('window.__events')).some(([id, on]) => id === 'nopic' && on), 'the hover tried the strip'));
        await eventually(async () => { const s = await p.evaluate(st('nopic')); assert.ok(!s.playing && !s.media && !s.bar, `a picture that does not load ends it: ${JSON.stringify(s)}`); });
        console.log('ov-card-preview-broken-chrome: a 404, a 503 or a missing strip ends the preview; the next live card plays; nothing retried in a loop');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
