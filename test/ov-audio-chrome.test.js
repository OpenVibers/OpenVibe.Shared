'use strict';
const serveCss = require('./helpers/serve-css');
// ov-audio.js in real headless Chrome, with a real sound (4 s: a quiet half, then a loud half). The wave of a sound is
// measured on the device and drawn (quiet bars low, loud bars high); the look links itself (48 px play button, the
// browser's own controls hidden); Play plays and says Pause; pressing a line plays from it and lights it; a second
// player pauses the first; a bad source keeps its words. At 390 px dark and 1280 px light: no sideways scroll, and the
// button takes the theme's accent.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-audio-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
// A 16-bit mono WAV: 2 s of a quiet tone, then 2 s of a loud one.
function wav(seconds = 4, rate = 8000) {
    const n = seconds * rate, data = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / rate * 2 * Math.PI * 440) * (i < n / 2 ? 0.1 : 0.8) * 32767), i * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
    head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}
const SOUND = wav();
const THEMES = `:root{--bg-primary:#0b0f19;--bg-card:#131c2e;--text-primary:#e8eef9;--text-muted:#7386a3;--border:#1f2d47;--border-light:#2c3d5c;--accent:#3b82f6;--on-accent:#fff}
html[data-theme-mode=light]{--bg-primary:#f6f7fb;--bg-card:#ffffff;--text-primary:#141a26;--text-muted:#5b6475;--border:#dde2ec;--border-light:#c5ccd9;--accent:#1d4ed8;--on-accent:#fff}
body{margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font:16px system-ui}`;
const page = (mode) => `<!doctype html><html lang="en" data-theme-mode="${mode}"><head><meta charset="utf-8"><title>Sound</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><style>${THEMES}</style></head>
<body><main id="m"></main><script src="/shared/ov-audio.js"></script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/dark' || u.pathname === '/light') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.pathname.slice(1))); }
    if (u.pathname === '/shared/ov-audio.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-audio.js'))); }
    if (u.pathname === '/tone.wav') {
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (!m) { res.writeHead(200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': SOUND.length }); return res.end(SOUND); }
        const from = Number(m[1]), to = m[2] ? Number(m[2]) : SOUND.length - 1;
        res.writeHead(206, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${SOUND.length}`, 'content-length': to - from + 1 });
        return res.end(SOUND.subarray(from, to + 1));
    }
    res.writeHead(404); return res.end();
});

const until = (cond) => `new Promise((ok, no) => { const t0 = Date.now(); (function f() { let v; try { v = (${cond})(); } catch (e) { return no(e); }
    if (v) return ok(v); if (Date.now() - t0 > 5000) return no(new Error('timed out: ' + ${JSON.stringify(cond)})); setTimeout(f, 40); })(); })`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-audio-'));
    const browser = await h.launch({ tmpDir, args: ['--autoplay-policy=no-user-gesture-required'] });
    try {
        // ── 390 px, dark ──
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`${base}/dark`, { maxMs: 6000 });
        await p.evaluate(`(() => {
            const one = OVAudio.create({ src: '/tone.wav', seconds: 4, by: 'Ana', title: 'On the call about the long sound test', when: 'Dec 22', measure: true, bars: 16,
                lines: [{ at: 2, text: 'The loud part, a line long enough to wrap on a phone without pushing the page sideways' }, { at: 0, text: 'The quiet <b>part</b>' }] });
            one.id = 'one';
            const two = OVAudio.create({ src: '/tone.wav', seconds: 4, title: 'Another' }); two.id = 'two';
            const bad = OVAudio.create({ src: 'javascript:alert(1)', lines: [{ at: 0, text: 'Still here' }] }); bad.id = 'bad';
            document.getElementById('m').append(one, two, bad);
        })()`);
        const drawn = await p.evaluate(until(`() => { const f = document.getElementById('one'); return !f.hasAttribute('data-measuring') && getComputedStyle(f.querySelector('.ov-audio-play')).width === '48px' && f.dataset.peaks; }`));
        assert.strictEqual(drawn.length, 16, drawn);
        const lows = [...drawn.slice(1, 7)].map((c) => parseInt(c, 36)), highs = [...drawn.slice(9, 15)].map((c) => parseInt(c, 36));
        assert.ok(Math.max(...lows) < 8 && Math.min(...highs) > 30, `the wave is the sound's own: quiet low, loud high (${drawn})`);
        const look = await p.evaluate(`(() => {
            const f = document.getElementById('one'), b = f.querySelector('.ov-audio-play'), r = b.getBoundingClientRect();
            return { w: r.width, h: r.height, bg: getComputedStyle(b).backgroundColor, own: getComputedStyle(f.querySelector('audio')).display,
                bar: getComputedStyle(f.querySelector('.ov-audio-bar')).display, links: document.querySelectorAll('link[href*="ov-audio.css"]').length,
                order: [...f.querySelectorAll('.ov-audio-line')].map((l) => l.dataset.at), bold: !!f.querySelector('.ov-audio-words b'),
                wide: document.documentElement.scrollWidth - innerWidth, out: [...document.querySelectorAll('.ov-audio, .ov-audio *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5).length,
                at: f.querySelector('.ov-audio-at').getBoundingClientRect().height };
        })()`);
        assert.deepStrictEqual([look.w, look.h], [48, 48], 'a 48 px play button');
        assert.strictEqual(look.bg, 'rgb(59, 130, 246)', 'the dark theme\'s accent');
        assert.deepStrictEqual([look.own, look.bar, look.links], ['none', 'flex', 1], 'our bar, not the browser\'s, with the look linked once');
        assert.deepStrictEqual([look.order, look.bold], [['0', '2'], false], 'lines in time order, as text');
        assert.deepStrictEqual([look.wide, look.out], [0, 0], 'nothing sideways at 390 px');
        assert.ok(look.at >= 40, 'a line\'s time is a target');

        // Play: it plays, says Pause, and the time counts down.
        await p.evaluate(`document.querySelector('#one .ov-audio-play').click()`);
        const playing = await p.evaluate(until(`() => { const f = document.getElementById('one'); return f.hasAttribute('data-playing') && f.querySelector('audio').currentTime > 0.2 && f.querySelector('.ov-audio-play').getAttribute('aria-label'); }`));
        assert.ok(/^Pause: Ana · On the call/.test(playing), playing);
        assert.ok(await p.evaluate(`document.querySelector('#one .ov-audio-line[data-at="0"]').hasAttribute('data-now')`), 'the line being said is lit');
        // A line plays from its time and lights.
        await p.evaluate(`document.querySelector('#one .ov-audio-line[data-at="2"] .ov-audio-at').click()`);
        await p.evaluate(until(`() => { const f = document.getElementById('one'); return f.querySelector('audio').currentTime >= 2 && f.querySelector('.ov-audio-line[data-at="2"]').hasAttribute('data-now') && !f.querySelector('.ov-audio-line[data-at="0"]').hasAttribute('data-now'); }`));
        const lit = await p.evaluate(`getComputedStyle(document.querySelector('#one .ov-audio-line[data-now]')).backgroundColor`);
        assert.notStrictEqual(lit, 'rgba(0, 0, 0, 0)', 'the lit line shows');
        // One at a time: the second pauses the first.
        await p.evaluate(`document.querySelector('#two .ov-audio-play').click()`);
        await p.evaluate(until(`() => document.getElementById('two').hasAttribute('data-playing') && !document.getElementById('one').hasAttribute('data-playing') && document.querySelector('#one audio').paused`));
        await p.evaluate(`document.querySelector('#two .ov-audio-play').click()`);
        await p.evaluate(until(`() => document.querySelector('#two audio').paused && !document.getElementById('two').hasAttribute('data-playing')`));
        const bad = await p.evaluate(`(() => { const f = document.getElementById('bad'); return [!!f.querySelector('audio'), f.textContent]; })()`);
        assert.deepStrictEqual(bad, [false, 'This recording is not available.0:00 Still here'], 'a bad source keeps its words');
        assert.deepStrictEqual(p.state.errors, [], JSON.stringify(p.state.errors));
        await p.close();

        // ── 1280 px, light ──
        const q = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await q.goto(`${base}/light`, { maxMs: 6000 });
        await q.evaluate(`document.getElementById('m').append(OVAudio.create({ src: '/tone.wav', seconds: 4, peaks: '0123456789abcdefghijklmnopqrstuvwxyz', lines: [{ at: 0, text: 'Hello' }] }))`);
        const light = await q.evaluate(until(`() => { const b = document.querySelector('.ov-audio-play'); const s = getComputedStyle(b);
            return s.width === '48px' && { bg: s.backgroundColor, card: getComputedStyle(document.querySelector('.ov-audio')).backgroundColor, wide: document.documentElement.scrollWidth - innerWidth }; }`));
        assert.deepStrictEqual(light, { bg: 'rgb(29, 78, 216)', card: 'rgb(255, 255, 255)', wide: 0 }, 'the light theme\'s accent and card, nothing sideways');
        assert.deepStrictEqual(q.state.errors, [], JSON.stringify(q.state.errors));
        await q.close();
        console.log('ov-audio-chrome: all checks passed');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
