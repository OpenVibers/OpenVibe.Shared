'use strict';
// The card that plays by itself (data-ov-preview-auto, ov-card-preview.js), in real headless Chrome; skipped without Chrome.
//   1. A page's own sound stops it, and it comes back when the sound ends, also when the page took the sound away while it
//      played (the Feed's search detaches its list: a track playing in it is paused off the page, and that pause never
//      reaches the document) or muted it. Before, the gone sound counted as playing for good: no live card played again.
//   2. A card that becomes auto later (the attribute set on a card already on the page, as when it goes live) plays by
//      itself, and one that loses the attribute (its stream ended) stops. Before, only added nodes were watched, and a
//      card kept playing by itself after it was no longer marked.
//   3. A playing card whose preview the page takes away (the item hidden or made private) stops; a new address plays anew.
//      Before, the old preview went on playing until the card was left.
//   4. muted-start-then-unmute: a sound that starts muted, then is turned up while it still plays, stops the card; paused,
//      the card plays again. Before, only a sound that started aloud counted, so the card went on moving under it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ov-card-preview-auto-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'ov-sync-clock.webm'));
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sound</title><link rel="icon" href="data:,"></head>
<body style="margin:0"><main><a id="auto" href="/watch/auto" style="display:block;width:320px;height:180px" data-ov-preview="/clip.webm" data-ov-preview-auto>Live</a>
<div id="list"><p>A track</p></div><a id="later" href="/watch/later" style="display:block;width:320px;height:180px" data-ov-preview="/clip.webm">Goes live later</a></main><script src="/ov-card-preview.js"></script></body></html>`;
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
    res.writeHead(404); return res.end();
});
const at = (id) => `(() => { const m = document.querySelector('#${id} .ovcp-media'); return m ? (m.paused ? 'paused' : 'playing') : 'none'; })()`;
const auto = at('auto');

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-card-preview-auto-'));
    const browser = await h.launch({ tmpDir, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 1280, height: 800 });
        await p.goto(`${base}/page`, { maxMs: 5000 });
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'playing', 'the live card plays by itself on screen'));

        // A track starts: the card stops. The track ends while on the page: the card plays again.
        await p.evaluate("(() => { const a = document.createElement('audio'); a.id = 'track'; a.src = '/clip.webm'; document.getElementById('list').append(a); a.play(); return 1; })()");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'none', 'a sound of the page stops it'));
        await p.evaluate("document.getElementById('track').pause(), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'playing', 'the sound paused: it plays again'));

        // A track plays, and the page takes its list away (a search), then puts it back: the sound is gone, the card plays.
        await p.evaluate("document.getElementById('track').play(), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'none', 'the sound again stops it'));
        await p.evaluate("(() => { const l = document.getElementById('list'); window.__kept = l; l.remove(); return 1; })()");
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__kept.querySelector("audio").paused'), true, 'the browser paused the track it took off the page'));
        await p.evaluate("document.querySelector('main').append(window.__kept), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'playing', 'with no sound left the live card plays again'));

        // A track that the page mutes while it plays no longer counts as a sound either.
        await p.evaluate("document.getElementById('track').play(), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'none', 'a third sound stops it'));
        await p.evaluate("document.getElementById('track').muted = true, 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'playing', 'muted, it is no sound: the card plays'));
        // 4. The same track, muted and still playing, is turned up: the card stops; the track paused, it plays again.
        assert.strictEqual(await p.evaluate("document.getElementById('track').paused"), false, 'the muted track still plays');
        await p.evaluate("document.getElementById('track').muted = false, 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'none', 'turned up while playing, it stops the card'));
        await p.evaluate("document.getElementById('track').pause(), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'playing', 'the track paused: the card plays again'));
        // A track that starts muted holds nothing back; turned up, it stops the card.
        await p.evaluate("(() => { const t = document.getElementById('track'); t.muted = true; t.play(); return 1; })()");
        await eventually(async () => assert.strictEqual(await p.evaluate("document.getElementById('track').paused"), false, 'the track plays muted'));
        assert.strictEqual(await p.evaluate(auto), 'playing', 'a muted start is no sound: the card plays on');
        await p.evaluate("document.getElementById('track').muted = false, 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'none', 'a muted start turned up stops the card'));
        await p.evaluate("document.getElementById('track').muted = true, 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'playing', 'muted again: the card plays'));
        // The live card's stream ends: the page takes the attribute away, and the card stops (nothing else plays by itself).
        await p.evaluate("document.getElementById('auto').removeAttribute('data-ov-preview-auto'), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(auto), 'none', 'no longer marked auto, it stops'));
        // Another card on the page goes live: the attribute set in place, no node added. It plays by itself.
        assert.strictEqual(await p.evaluate(at('later')), 'none', 'the other card waits for a hand');
        await p.evaluate("document.getElementById('later').setAttribute('data-ov-preview-auto', ''), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(at('later')), 'playing', 'marked auto later, it plays by itself'));
        assert.strictEqual(await p.evaluate(auto), 'none', 'and the first card stays still');
        // 3. The playing card's preview is taken away while it plays (the item was hidden or made private): it stops at once,
        //    and a new address in its place plays the new one.
        await p.evaluate("document.getElementById('later').setAttribute('data-ov-preview', '/clip.webm?v=2'), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate("(document.querySelector('#later .ovcp-media') || {}).src || ''"), `${base}/clip.webm?v=2`, 'a new address plays the new one'));
        await p.evaluate("document.getElementById('later').removeAttribute('data-ov-preview'), 1");
        await eventually(async () => assert.strictEqual(await p.evaluate(at('later')), 'none', 'its preview taken away, it stops'));
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovcp-media').length"), 0, 'and nothing else plays');
        console.log('ov-card-preview-auto-chrome: a sound stops the live card; paused, removed or muted, it plays again; a muted sound turned up stops it; auto set later plays, taken away stops; a preview taken away stops');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
