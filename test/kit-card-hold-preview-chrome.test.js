'use strict';
const serveCss = require('./helpers/serve-css');
// On a phone, holding a kit card's picture plays its preview, as hovering does with a mouse (the owner, ask 57: previews
// "never seem to work properly" on a phone). In a real headless Chrome at 390 px with touch: a short tap opens the card
// and loads nothing; a 350 ms hold plays the muted preview; sliding moves through it; letting go ends it and opens
// nothing, not even a button that slid under the finger (Live #2078); a finger that scrolls first never arms a preview;
// a card the page replaces before its 350 ms are up never starts one;
// the next hold on the same card and a hold on the title are left to the browser's own menu; under Calm and Data: Saver
// the hold shows a still from the middle. At 1280 the mouse's hover still plays it. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('kit-card-hold-preview-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'ov-sync-clock.webm'));   // VP8, 30 s
const cards = ['a', 'b', 'c'].map((k) => `<div id="card-${k}" style="margin:0 16px 24px">${kit.card({ href: `/${k}`, title: `Card ${k.toUpperCase()}`, type: 'clip', video: `/clip-${k}.webm` })}</div>`).join('');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Cards</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head>
<body style="margin:0"><p id="plain" style="margin:0;padding:24px 16px">Plain words, not a link.</p>${cards}<div style="height:2400px"></div><script>
  // What a press opened: a link is recorded, never followed; a plain tap is counted too.
  window.__opened = []; window.__plain = 0; window.__touches = 0;
  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) { window.__opened.push(a.getAttribute('href')); e.preventDefault(); } if (e.target.id === 'plain') window.__plain++; });
  document.addEventListener('touchstart', () => { window.__touches++; if (window.__swap) window.__swap(); }, { passive: true });
  // Every play() a preview asks for, and whether its card was still on the page.
  window.__plays = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { window.__plays.push({ src: this.getAttribute('data-src'), connected: this.isConnected }); return play.call(this); };
  // The 350 ms timers waiting now: a hold's preview can only start from one of them.
  window.__armed = new Set();
  const st = window.setTimeout, ct = window.clearTimeout;
  window.setTimeout = (fn, ms, ...a) => { if (ms !== 350) return st(fn, ms, ...a); const id = st(() => { window.__armed.delete(id); fn(); }, ms); window.__armed.add(id); return id; };
  window.clearTimeout = (id) => { window.__armed.delete(id); return ct(id); };
  // Whether the browser's own menu for a card's link would open now (a long press sends contextmenu to it).
  window.__menu = (k) => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector('#card-' + k + ' .ovk-card-link').dispatchEvent(e); return !e.defaultPrevented; };
</script><script src="/kit-web.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (/^\/clip-[a-z]\.webm$/.test(u.pathname)) {
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (!m) { res.writeHead(200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': CLIP.length }); return res.end(CLIP); }
        const from = Number(m[1]), to = m[2] ? Math.min(Number(m[2]), CLIP.length - 1) : CLIP.length - 1;
        res.writeHead(206, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${CLIP.length}`, 'content-length': to - from + 1 });
        return res.end(CLIP.subarray(from, to + 1));
    }
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.(js|css)$/.test(name) && fs.existsSync(path.join(ROOT, name))) {
        res.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, name)));
    }
    res.writeHead(404); return res.end();
});

const box = (sel) => `(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: r.left, width: r.width }; })()`;
const at = (k, part) => box(`#card-${k} ${part}`);
const video = (k) => `document.querySelector('#card-${k} video')`;
const state = (k) => `(() => { const v = ${video(k)}, c = document.querySelector('#card-${k} .ovk-card'); return { playing: c.classList.contains('is-playing'), pressing: c.classList.contains('is-pressing'), src: v.getAttribute('src'), paused: v.paused, t: v.currentTime, d: v.duration }; })()`;
const touch = (p, type, x, y) => p.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const clipLoads = (p) => p.state.urls.filter((u) => /\/clip-[a-z]\.webm/.test(u));
// A finger down, once the page has seen it (the card's own listener runs in the same dispatch as the page's).
async function down(p, x, y) {
    const n = await p.evaluate('window.__touches');
    await touch(p, 'touchStart', x, y);
    await eventually(async () => assert.strictEqual(await p.evaluate('window.__touches'), n + 1, 'the page saw the finger'));
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-card-hold-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await eventually(async () => assert.strictEqual(await p.evaluate("document.querySelector('#card-a .ovk-card').dataset.ovkHoldWired"), '1', 'the card is wired'));
        assert.strictEqual(await p.evaluate("matchMedia('(hover: hover) and (pointer: fine)').matches"), false, 'a phone: no mouse');
        const a = await p.evaluate(at('a', '.ovk-card-media'));

        // A short tap opens the card as before and loads nothing.
        await down(p, a.x, a.y);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__opened'), ['/a'], 'a short tap opens the card'));
        assert.deepStrictEqual(await p.evaluate('[...window.__armed]'), [], 'the tap left no preview waiting');
        assert.strictEqual((await p.evaluate(state('a'))).src, null, 'a tap loads no preview');
        assert.deepStrictEqual(clipLoads(p), [], 'nothing is loaded before a hold');

        // Hold: the muted preview plays in the card; the link's menu waits.
        await down(p, a.x, a.y);
        assert.ok(await p.evaluate('!window.__menu("a")'), 'while the hold is the preview\'s, the link\'s menu does not open');
        await eventually(async () => { const s = await p.evaluate(state('a')); assert.ok(s.playing && !s.paused && s.t > 0, `the hold plays the preview: ${JSON.stringify(s)}`); });
        assert.strictEqual(await p.evaluate(`${video('a')}.muted`), true, 'silently');
        assert.ok(clipLoads(p).length > 0, 'the hold loads the preview');
        assert.ok(await p.evaluate('!window.__menu("a")'), 'nor while it plays');

        // Slide: the finger moves through the recording, and the page does not scroll.
        const y0 = await p.evaluate('scrollY');
        await touch(p, 'touchMove', Math.round(a.left + a.width * 0.9), a.y + 4);
        await eventually(async () => { const s = await p.evaluate(state('a')); assert.ok(s.paused && Math.abs(s.t - s.d * 0.9) < 1.5, `sliding moves to 90 %: ${JSON.stringify(s)}`); });
        await touch(p, 'touchMove', Math.round(a.left + a.width * 0.2), a.y + 4);
        await eventually(async () => { const s = await p.evaluate(state('a')); assert.ok(Math.abs(s.t - s.d * 0.2) < 1.5, `and back to 20 %: ${JSON.stringify(s)}`); });
        assert.strictEqual(await p.evaluate('scrollY'), y0, 'the slide does not scroll the page');
        assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'no sideways scroll');

        // Let go: the preview ends, and the card is not opened.
        await touch(p, 'touchEnd');
        await eventually(async () => { const s = await p.evaluate(state('a')); assert.ok(!s.playing && s.paused, `letting go ends it: ${JSON.stringify(s)}`); });
        // The next press is an ordinary one, and anything the lift sent came before it.
        const plain = await p.evaluate(box('#plain'));
        await down(p, plain.x, plain.y);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__plain'), 1, 'the next tap is an ordinary one'));
        assert.deepStrictEqual(await p.evaluate('window.__opened'), ['/a'], 'letting go opened nothing');

        // The next hold on the same card is the browser's: its menu, no preview.
        await down(p, a.x, a.y);
        assert.deepStrictEqual(await p.evaluate('[...window.__armed]'), [], 'a second hold arms no preview');
        assert.ok(await p.evaluate('window.__menu("a")'), 'a second hold reaches the link\'s menu');
        assert.strictEqual((await p.evaluate(state('a'))).pressing, false, 'and the menu is not held back');
        await touch(p, 'touchEnd');

        // A hold on the title is the browser's too.
        const title = await p.evaluate(at('b', '.ovk-card-title'));
        await down(p, title.x, title.y);
        assert.deepStrictEqual(await p.evaluate('[...window.__armed]'), [], 'a hold on the title arms no preview');
        assert.ok(await p.evaluate('window.__menu("b")'), 'a hold on the title reaches the link\'s menu');
        await touch(p, 'touchEnd');
        await p.evaluate('window.__opened = [], 1');

        // A scroll that starts on a card never starts its preview.
        const b = await p.evaluate(at('b', '.ovk-card-media'));
        await down(p, b.x, b.y);
        assert.strictEqual(await p.evaluate('window.__armed.size'), 1, 'a finger on the picture arms a hold');
        for (const dy of [12, 40, 90]) await touch(p, 'touchMove', b.x, b.y - dy);
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__armed.size'), 0, 'moving first is a scroll: the hold is dropped'));
        await touch(p, 'touchEnd');
        const scrolled = await p.evaluate(state('b'));
        assert.ok(!scrolled.playing && scrolled.src === null, `the scrolled card loaded and played nothing: ${JSON.stringify(scrolled)}`);
        assert.deepStrictEqual(await p.evaluate('window.__opened'), [], 'and opened nothing');
        // The swipe may fling on after the finger lifts: back to the top once it has come to rest (12 frames unmoved).
        await p.evaluate('new Promise((ok) => { let y = scrollY, n = 0; const f = () => { if (scrollY === y) n++; else { y = scrollY; n = 0; } if (n >= 12) ok(1); else requestAnimationFrame(f); }; requestAnimationFrame(f); })');
        await p.evaluate('window.scrollTo(0, 0), 1');
        assert.strictEqual(await p.evaluate('scrollY'), 0, 'back at the top');

        // removed-card-never-starts: a boosted swap brings the held card's place new markup before its 350 ms are up.
        // The removed card plays, loads and marks nothing; the new one in its place is wired and plays nothing either.
        const plays = (await p.evaluate('window.__plays')).length;
        const fresh = JSON.stringify(kit.card({ href: '/b', title: 'Card B', type: 'clip', video: '/clip-b.webm' }));
        await p.evaluate(`(() => { window.__swap = () => { window.__swap = null; const box = document.getElementById('card-b'); window.__gone = box.querySelector('.ovk-card'); window.__armedAtSwap = window.__armed.size; box.innerHTML = ${fresh}; document.dispatchEvent(new Event('ov:boost:load')); }; return 1; })()`);
        const held = await p.evaluate(at('b', '.ovk-card-media'));
        await down(p, held.x, held.y);
        assert.strictEqual(await p.evaluate('window.__armedAtSwap'), 1, 'the card was replaced while its hold was waiting');
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__armed.size'), 0, 'the hold\'s 350 ms ran out'));
        const gone = await p.evaluate("(() => { const c = window.__gone, v = c.querySelector('video'); return { connected: c.isConnected, playing: c.classList.contains('is-playing'), pressing: c.classList.contains('is-pressing'), src: v.getAttribute('src'), paused: v.paused }; })()");
        assert.deepStrictEqual(gone, { connected: false, playing: false, pressing: false, src: null, paused: true }, 'the removed card started no preview');
        assert.deepStrictEqual((await p.evaluate('window.__plays')).slice(plays), [], 'no preview was played');
        const kept = await p.evaluate(`(() => { const c = document.querySelector('#card-b .ovk-card'); return { wired: c.dataset.ovkHoldWired, s: ${state('b')} }; })()`);
        assert.ok(kept.wired === '1' && !kept.s.playing && kept.s.src === null, `the new card in its place is wired and plays nothing: ${JSON.stringify(kept)}`);
        await touch(p, 'touchEnd');
        assert.deepStrictEqual(await p.evaluate('window.__opened'), [], 'and nothing was opened');

        // Calm: a hold shows a still from the middle, and a slide does not move it.
        await p.evaluate("document.documentElement.setAttribute('data-ov-motion', 'reduced'), 1");
        const b2 = await p.evaluate(at('b', '.ovk-card-media'));
        await down(p, b2.x, b2.y);
        await eventually(async () => { const s = await p.evaluate(state('b')); assert.ok(s.playing && s.paused && Math.abs(s.t - s.d / 2) < 0.5, `Calm: a still from the middle: ${JSON.stringify(s)}`); });
        await touch(p, 'touchMove', Math.round(b2.left + b2.width * 0.9), b2.y);
        const calm = await p.evaluate(state('b'));
        assert.ok(calm.paused && Math.abs(calm.t - calm.d / 2) < 0.5, `Calm: the slide keeps the still: ${JSON.stringify(calm)}`);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual((await p.evaluate(state('b'))).playing, false, 'Calm: letting go ends it'));
        await p.evaluate("document.documentElement.removeAttribute('data-ov-motion'), 1");

        // Data: Saver: the same still.
        await p.evaluate("document.documentElement.setAttribute('data-ov-data', 'saver'), 1");
        const c = await p.evaluate(at('c', '.ovk-card-media'));
        await down(p, c.x, c.y);
        await eventually(async () => { const s = await p.evaluate(state('c')); assert.ok(s.playing && s.paused && Math.abs(s.t - s.d / 2) < 0.5, `Saver: a still from the middle: ${JSON.stringify(s)}`); });
        // A button slides in under the still finger; letting go presses neither it nor the card (Live #2078).
        await p.evaluate(`(() => { window.__btn = 0; const b = document.createElement('button'); b.id = 'slid'; b.textContent = 'Slid in'; b.style.cssText = 'position:fixed;left:${c.x - 40}px;top:${c.y - 22}px;width:80px;height:44px;z-index:99'; b.onclick = () => { window.__btn++; }; document.body.append(b); return 1; })()`);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual((await p.evaluate(state('c'))).playing, false, 'Saver: letting go ends it'));
        await down(p, plain.x, plain.y);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__plain'), 2, 'the next tap is an ordinary one'));
        assert.strictEqual(await p.evaluate('window.__btn'), 0, 'letting go did not press the button that slid under the finger');
        assert.deepStrictEqual(await p.evaluate('window.__opened'), [], 'no hold opened a card');

        // A computer: the mouse's hover still plays the preview.
        const wide = await h.openPage(browser, context, { width: 1280, height: 900 });
        await wide.goto(`${base}/`, { maxMs: 5000 });
        await eventually(async () => assert.strictEqual(await wide.evaluate("document.querySelector('#card-a .ovk-card').dataset.ovkPeekWired"), '1', 'the wide card is wired for hover'));
        const w = await wide.evaluate(at('a', '.ovk-card-media'));
        await wide.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: w.x, y: w.y });
        await eventually(async () => { const s = await wide.evaluate(state('a')); assert.ok(s.playing && !s.paused, `hover plays it: ${JSON.stringify(s)}`); });
        console.log('kit-card-hold-preview-chrome: hold plays, slide moves through, letting go opens nothing, a tap opens, a scroll never previews, a removed card never starts, the menu stays, Calm and Saver show a still');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
