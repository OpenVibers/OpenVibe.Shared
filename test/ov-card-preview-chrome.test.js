'use strict';
const serveCss = require('./helpers/serve-css');
// One moving preview for every video card (ov-card-preview.js; the owner, ask 57: previews "never seem to work properly").
// Real headless Chrome on docs/card-preview-demo.html, whose cards are plain links with nothing but the attributes.
// 390 px with touch, light: a short tap opens the card and loads nothing; a 350 ms hold plays it muted with its progress
// line; sliding moves through it without scrolling; letting go ends it and opens nothing (not even a button that slid
// under the finger); a scroll never starts one; the next hold on the same card is the browser's menu; a card removed, or
// swapped out and back, before its 350 ms never starts; Calm shows the video's middle, Data: Saver the poster without
// loading the video, a strip moves frame by frame. A kit.card() does the same in its picture. 1280 px, dark: a resting
// mouse plays one card at a time, keyboard focus plays it, a card marked auto plays by itself on screen and Calm stops it.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;
const kit = require('../kit');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ov-card-preview-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'ov-sync-clock.webm'));   // VP8, 30 s
// What a press opened (recorded, never followed), every play() asked for, the 350 ms holds waiting, the link's menu.
const HOOKS = `<script>
  window.__opened = []; window.__plain = 0; window.__touches = 0; window.__events = [];
  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('a[href]'); if (a) { window.__opened.push(a.getAttribute('href')); e.preventDefault(); } if (e.target.id === 'how') window.__plain++; });
  document.addEventListener('touchstart', () => { window.__touches++; if (window.__swap) window.__swap(); }, { passive: true });
  document.addEventListener('ov:card-preview', (e) => window.__events.push([e.target.id, e.detail.on]));
  window.__plays = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { const c = this.closest('[id]'); window.__plays.push({ card: c && c.id, connected: this.isConnected }); return play.call(this); };
  window.__armed = new Set();
  const st = window.setTimeout, ct = window.clearTimeout;
  window.setTimeout = (fn, ms, ...a) => { if (ms !== 350) return st(fn, ms, ...a); const id = st(() => { window.__armed.delete(id); fn(); }, ms); window.__armed.add(id); return id; };
  window.clearTimeout = (id) => { window.__armed.delete(id); return ct(id); };
  window.__menu = (sel) => { const e = new MouseEvent('contextmenu', { bubbles: true, cancelable: true }); document.querySelector(sel).dispatchEvent(e); return !e.defaultPrevented; };
</script>`;
const DEMO = fs.readFileSync(path.join(ROOT, 'docs', 'card-preview-demo.html'), 'utf8').replace('<script src="../ov-card-preview.js">', `${HOOKS}<script src="../ov-card-preview.js">`);
assert.ok(DEMO.includes(HOOKS), 'the demo page loads the file');
const KIT = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kit</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/room.css"></head>
<body style="margin:0"><p id="how" style="margin:0;padding:24px 16px">Kit cards.</p><div id="kit" style="margin:0 16px">${kit.card({ href: '/k', title: 'Kit card', type: 'clip', video: '/test/fixtures/ov-sync-clock.webm' })}</div>${HOOKS}<script src="/ov-card-preview.js"></script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/docs/card-preview-demo.html' || u.pathname === '/kit') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(u.pathname === '/kit' ? KIT : DEMO); }
    if (u.pathname === '/test/fixtures/ov-sync-clock.webm') {
        const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
        if (!m) { res.writeHead(200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': CLIP.length }); return res.end(CLIP); }
        const from = Number(m[1]), to = m[2] ? Math.min(Number(m[2]), CLIP.length - 1) : CLIP.length - 1;
        res.writeHead(206, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/${CLIP.length}`, 'content-length': to - from + 1 });
        return res.end(CLIP.subarray(from, to + 1));
    }
    if (/^\/docs\/card-preview-[a-z]+\.svg$/.test(u.pathname)) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname))); }
    const name = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); return res.end();
});

const box = (sel) => `(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), left: r.left, width: r.width }; })()`;
const state = (sel) => `(() => { const c = document.querySelector('${sel}'), m = c.querySelector('.ovcp-media'), v = m && m.tagName === 'VIDEO' ? m : null;
    return { playing: c.classList.contains('ovcp-playing'), pressing: c.classList.contains('ovcp-pressing'), tag: m ? m.tagName : null, on: !!(m && m.classList.contains('is-on')), bar: !!c.querySelector('.ovcp-bar'),
        paused: v ? v.paused : null, muted: v ? v.muted : null, t: v ? v.currentTime : null, d: v ? v.duration : null, pos: m ? m.style.backgroundPosition : '', all: document.querySelectorAll('.ovcp-media').length }; })()`;
const touch = (p, type, x, y) => p.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const clipLoads = (p) => p.state.urls.filter((u) => /ov-sync-clock\.webm/.test(u)).length;
// A finger down, once the page has seen it.
async function down(p, x, y) {
    const n = await p.evaluate('window.__touches');
    await touch(p, 'touchStart', x, y);
    await eventually(async () => assert.strictEqual(await p.evaluate('window.__touches'), n + 1, 'the page saw the finger'));
}
const ready = (p) => eventually(async () => assert.ok(await p.evaluate("!!(window.OVCardPreview && document.getElementById('ov-card-preview-css').sheet)"), 'the preview and its look are here'));
const noSideways = async (p, what) => assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${what}: no sideways scroll`);
// The page has stopped scrolling (12 frames unmoved): a swipe may fling on after the finger lifts.
const rested = (p) => p.evaluate('new Promise((ok) => { let y = scrollY, n = 0; const f = () => { if (scrollY === y) n++; else { y = scrollY; n = 0; } if (n >= 12) ok(1); else requestAnimationFrame(f); }; requestAnimationFrame(f); })');

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-card-preview-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        // ── 390 px, touch, light ──
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
        await p.goto(`${base}/docs/card-preview-demo.html`, { maxMs: 5000 });
        await ready(p);
        assert.strictEqual(await p.evaluate("matchMedia('(hover: hover) and (pointer: fine)').matches"), false, 'a phone: no mouse');
        assert.strictEqual(await p.evaluate("document.querySelector('#video').className"), '', 'the card has no classes, only its attributes');
        const v = await p.evaluate(box('#video'));

        // A short tap opens the card and loads nothing.
        await down(p, v.x, v.y);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__opened'), ['/watch/video'], 'a short tap opens the card'));
        assert.deepStrictEqual(await p.evaluate('[...window.__armed]'), [], 'the tap left no preview waiting');
        assert.strictEqual((await p.evaluate(state('#video'))).tag, null, 'a tap draws no preview');
        assert.strictEqual(clipLoads(p), 0, 'nothing is loaded before a hold');

        // Hold: the muted preview plays in the card with its progress line; the link's menu waits.
        await down(p, v.x, v.y);
        assert.ok(await p.evaluate('!window.__menu("#video")'), 'while the hold is the preview\'s, the link\'s menu does not open');
        await eventually(async () => { const s = await p.evaluate(state('#video')); assert.ok(s.playing && s.on && !s.paused && s.t > 0, `the hold plays the preview: ${JSON.stringify(s)}`); });
        const s1 = await p.evaluate(state('#video'));
        assert.ok(s1.muted && s1.bar && s1.all === 1, `muted, with its line, the only one: ${JSON.stringify(s1)}`);
        assert.ok(clipLoads(p) > 0, 'the hold loads the preview');
        assert.deepStrictEqual(await p.evaluate('window.__events'), [['video', true]], 'the card hears it start');

        // Slide: the finger moves through the recording, and the page does not scroll.
        const y0 = await p.evaluate('scrollY');
        await touch(p, 'touchMove', Math.round(v.left + v.width * 0.9), v.y + 4);
        await eventually(async () => { const s = await p.evaluate(state('#video')); assert.ok(s.paused && Math.abs(s.t - s.d * 0.9) < 1.5, `sliding moves to 90 %: ${JSON.stringify(s)}`); });
        await touch(p, 'touchMove', Math.round(v.left + v.width * 0.2), v.y + 4);
        await eventually(async () => { const s = await p.evaluate(state('#video')); assert.ok(Math.abs(s.t - s.d * 0.2) < 1.5, `and back to 20 %: ${JSON.stringify(s)}`); });
        assert.strictEqual(await p.evaluate('scrollY'), y0, 'the slide does not scroll the page');
        await noSideways(p, '390');

        // Let go: the preview ends, and nothing is opened.
        await touch(p, 'touchEnd');
        await eventually(async () => { const s = await p.evaluate(state('#video')); assert.ok(!s.playing && s.tag === null, `letting go ends it: ${JSON.stringify(s)}`); });
        const plain = await p.evaluate(box('#how'));
        await down(p, plain.x, plain.y);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__plain'), 1, 'the next tap is an ordinary one'));
        assert.deepStrictEqual(await p.evaluate('window.__opened'), ['/watch/video'], 'letting go opened nothing');
        assert.deepStrictEqual(await p.evaluate('window.__events'), [['video', true], ['video', false]], 'the card hears it stop');

        // The next hold on the same card is the browser's: its menu, no preview.
        await down(p, v.x, v.y);
        assert.deepStrictEqual(await p.evaluate('[...window.__armed]'), [], 'a second hold arms no preview');
        assert.ok(await p.evaluate('window.__menu("#video")'), 'a second hold reaches the link\'s menu');
        assert.strictEqual((await p.evaluate(state('#video'))).pressing, false, 'and the menu is not held back');
        await touch(p, 'touchEnd');
        await p.evaluate('window.__opened = [], 1');

        // A scroll that starts on a card never starts its preview.
        const loads = clipLoads(p);
        const st = await p.evaluate(box('#still'));
        await down(p, st.x, st.y);
        assert.strictEqual(await p.evaluate('window.__armed.size'), 1, 'a finger on the picture arms a hold');
        for (const dy of [12, 40, 90]) await touch(p, 'touchMove', st.x, st.y - dy);
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__armed.size'), 0, 'moving first is a scroll: the hold is dropped'));
        await touch(p, 'touchEnd');
        assert.strictEqual((await p.evaluate(state('#still'))).tag, null, 'the scrolled card drew nothing');
        assert.strictEqual(clipLoads(p), loads, 'and loaded nothing');
        assert.deepStrictEqual(await p.evaluate('window.__opened'), [], 'and opened nothing');
        await rested(p);
        await p.evaluate('window.scrollTo(0, 0), 1');

        // removed-card-never-starts: the page swaps the held card for new markup before its 350 ms are up.
        const plays = (await p.evaluate('window.__plays')).length;
        await p.evaluate("(() => { window.__swap = () => { window.__swap = null; const old = document.getElementById('video'); window.__gone = old; window.__armedAtSwap = window.__armed.size; const n = old.cloneNode(true); n.classList.remove('ovcp-pressing'); old.replaceWith(n); }; return 1; })()");
        await down(p, v.x, v.y);
        assert.strictEqual(await p.evaluate('window.__armedAtSwap'), 1, 'the card was replaced while its hold was waiting');
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__armed.size'), 0, 'the hold\'s 350 ms ran out'));
        const gone = await p.evaluate("(() => { const c = window.__gone; return { connected: c.isConnected, playing: c.classList.contains('ovcp-playing'), pressing: c.classList.contains('ovcp-pressing'), media: !!c.querySelector('.ovcp-media') }; })()");
        assert.deepStrictEqual(gone, { connected: false, playing: false, pressing: false, media: false }, 'the removed card started no preview');
        assert.strictEqual((await p.evaluate(state('#video'))).tag, null, 'nor the new card in its place');
        await touch(p, 'touchEnd');
        assert.deepStrictEqual((await p.evaluate('window.__plays')).slice(plays), [], 'no preview was played');
        assert.deepStrictEqual(await p.evaluate('window.__opened'), [], 'and nothing was opened');
        // The same card taken out and put back (a search cleared, a list redrawn) starts nothing either.
        await p.evaluate("(() => { window.__swap = () => { window.__swap = null; const c = document.getElementById('strip'), at = c.parentNode, next = c.nextSibling; c.remove(); at.insertBefore(c, next); }; return 1; })()");
        const sp = await p.evaluate(box('#strip'));
        await down(p, sp.x, sp.y);
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__armed.size'), 0, 'the hold\'s 350 ms ran out'));
        assert.strictEqual((await p.evaluate(state('#strip'))).tag, null, 'a card put back during its hold starts nothing');
        await touch(p, 'touchEnd');

        // A strip of pictures plays frame by frame, and sliding picks the frame.
        await down(p, sp.x, sp.y);
        await eventually(async () => { const s = await p.evaluate(state('#strip')); assert.ok(s.playing && s.tag === 'SPAN' && s.on && s.bar, `the strip plays: ${JSON.stringify(s)}`); });
        await touch(p, 'touchMove', Math.round(sp.left + sp.width * 0.95), sp.y);
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#strip'))).pos, '100% 0%', 'sliding to the end shows the last picture'));
        await touch(p, 'touchMove', Math.round(sp.left + sp.width * 0.05), sp.y);
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#strip'))).pos, '0% 0%', 'and back to the first'));
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#strip'))).tag, null, 'letting go ends it'));

        // Calm: a hold shows a still from the middle, and a slide does not move it.
        await p.evaluate("document.documentElement.setAttribute('data-ov-motion', 'reduced'), 1");
        await down(p, v.x, v.y);
        await eventually(async () => { const s = await p.evaluate(state('#video')); assert.ok(s.playing && s.on && s.paused && Math.abs(s.t - s.d / 2) < 0.5 && !s.bar, `Calm: a still from the middle: ${JSON.stringify(s)}`); });
        await touch(p, 'touchMove', Math.round(v.left + v.width * 0.9), v.y);
        const calm = await p.evaluate(state('#video'));
        assert.ok(calm.paused && Math.abs(calm.t - calm.d / 2) < 0.5, `Calm: the slide keeps the still: ${JSON.stringify(calm)}`);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#video'))).playing, false, 'Calm: letting go ends it'));
        await p.evaluate("document.documentElement.removeAttribute('data-ov-motion'), 1");

        // Data: Saver: the poster, and the video is not loaded for it.
        await p.evaluate("document.documentElement.setAttribute('data-ov-data', 'saver'), 1");
        const before = clipLoads(p);
        await down(p, st.x, st.y);
        await eventually(async () => { const s = await p.evaluate(state('#still')); assert.ok(s.playing && s.tag === 'IMG' && s.on, `Saver: the poster: ${JSON.stringify(s)}`); });
        assert.strictEqual(clipLoads(p), before, 'Saver: the video is not loaded');
        // A button slides in under the still finger; letting go presses neither it nor the card (Live #2078).
        await p.evaluate(`(() => { window.__btn = 0; const b = document.createElement('button'); b.id = 'slid'; b.textContent = 'Slid in'; b.style.cssText = 'position:fixed;left:${st.x - 40}px;top:${st.y - 22}px;width:80px;height:44px;z-index:99'; b.onclick = () => { window.__btn++; }; document.body.append(b); return 1; })()`);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#still'))).playing, false, 'Saver: letting go ends it'));
        await p.evaluate("document.getElementById('slid').remove(), 1");
        await down(p, plain.x, plain.y);
        await touch(p, 'touchEnd');
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__plain'), 2, 'the next tap is an ordinary one'));
        assert.strictEqual(await p.evaluate('window.__btn'), 0, 'letting go did not press the button that slid under the finger');
        assert.deepStrictEqual(await p.evaluate('window.__opened'), [], 'no hold opened a card');
        await p.evaluate("document.documentElement.removeAttribute('data-ov-data'), 1");

        // Bad values: an address that is not https or this site plays nothing; a frame count that is not one is counted
        // from the strip's own shape (four pictures here).
        const plays2 = (await p.evaluate('window.__plays')).length;
        await p.evaluate("document.getElementById('video').setAttribute('data-ov-preview', 'javascript:alert(1)'), document.getElementById('strip').setAttribute('data-ov-preview-frames', 'four'), 1");
        await down(p, v.x, v.y);
        await eventually(async () => assert.strictEqual(await p.evaluate('window.__armed.size'), 0, 'the hold ran its 350 ms'));
        assert.strictEqual((await p.evaluate(state('#video'))).tag, null, 'a javascript: address draws nothing');
        assert.deepStrictEqual((await p.evaluate('window.__plays')).slice(plays2), [], 'and plays nothing');
        await touch(p, 'touchEnd');
        await down(p, sp.x, sp.y);
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#strip'))).tag, 'SPAN', 'the strip still plays'));
        await touch(p, 'touchMove', Math.round(sp.left + sp.width * 0.95), sp.y);
        await eventually(async () => assert.strictEqual((await p.evaluate(state('#strip'))).pos, '100% 0%', 'its pictures counted from its shape'));
        await touch(p, 'touchEnd');

        // A kit card plays in its picture; a hold on its title is the browser's.
        const k = await h.openPage(browser, context, { width: 390, height: 844 });
        await k.goto(`${base}/kit`, { maxMs: 5000 });
        await ready(k);
        const title = await k.evaluate(box('.ovk-card-title'));
        await down(k, title.x, title.y);
        assert.deepStrictEqual(await k.evaluate('[...window.__armed]'), [], 'a hold on the kit card\'s title arms no preview');
        await touch(k, 'touchEnd');
        const pic = await k.evaluate(box('.ovk-card-media'));
        await down(k, pic.x, pic.y);
        await eventually(async () => { const s = await k.evaluate(state('.ovk-card')); assert.ok(s.playing && s.on && !s.paused, `the kit card plays: ${JSON.stringify(s)}`); });
        assert.ok(await k.evaluate("!!document.querySelector('.ovk-card-media > video.ovcp-media')"), 'in its picture');
        await touch(k, 'touchEnd');
        await noSideways(k, 'kit 390');
        console.log('ov-card-preview-chrome 390: tap opens, hold plays muted with its line, slide moves, letting go opens nothing, scroll and removed cards never start, the menu stays, strip, Calm, Saver');

        // ── 1280 px, mouse and keyboard, dark ──
        const w = await h.openPage(browser, context, { width: 1280, height: 800 });
        await w.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
        await w.goto(`${base}/docs/card-preview-demo.html`, { maxMs: 5000 });
        await ready(w);
        assert.strictEqual(clipLoads(w), 0, 'nothing is loaded before a hover');
        const wv = await w.evaluate(box('#video')), ws = await w.evaluate(box('#still')), wh = await w.evaluate(box('#how'));
        await w.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: wv.x, y: wv.y });
        await eventually(async () => { const s = await w.evaluate(state('#video')); assert.ok(s.playing && s.on && !s.paused && s.muted && s.bar, `a resting mouse plays it: ${JSON.stringify(s)}`); });
        await w.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: ws.x, y: ws.y });
        await eventually(async () => { const s = await w.evaluate(state('#still')); assert.ok(s.playing && !s.paused && s.all === 1, `one at a time: ${JSON.stringify(s)}`); });
        assert.strictEqual((await w.evaluate(state('#video'))).playing, false, 'the first one stopped');
        await w.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: wh.x, y: wh.y });
        await eventually(async () => assert.strictEqual((await w.evaluate(state('#still'))).all, 0, 'leaving stops it'));
        // The keyboard: Tab to a card plays it, Tab on moves it to the next, leaving stops it.
        const tab = async () => { await w.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); await w.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }); };
        await tab();
        await eventually(async () => assert.strictEqual(await w.evaluate('document.activeElement.id'), 'video', 'Tab reaches the first card'));
        await eventually(async () => { const s = await w.evaluate(state('#video')); assert.ok(s.playing && !s.paused, `focus plays it: ${JSON.stringify(s)}`); });
        await tab();
        await eventually(async () => { const s = await w.evaluate(state('#still')); assert.ok(s.playing && s.all === 1, `Tab on plays the next: ${JSON.stringify(s)}`); });
        await w.evaluate('document.activeElement.blur(), 1');
        await eventually(async () => assert.strictEqual((await w.evaluate(state('#still'))).all, 0, 'leaving the card stops it'));
        // A card marked auto plays by itself once most of it is on screen; Calm stops it and keeps it still.
        assert.strictEqual((await w.evaluate(state('#auto'))).tag, null, 'off screen, the auto card waits');
        await w.evaluate("document.getElementById('auto').scrollIntoView({ block: 'center' }), 1");
        await eventually(async () => { const s = await w.evaluate(state('#auto')); assert.ok(s.playing && !s.paused && s.muted, `on screen it plays by itself: ${JSON.stringify(s)}`); });
        await w.evaluate("document.documentElement.setAttribute('data-ov-motion', 'reduced'); window.dispatchEvent(new Event('ov:display')), 1");
        await eventually(async () => assert.strictEqual((await w.evaluate(state('#auto'))).tag, null, 'Calm stops it'));
        await noSideways(w, '1280');
        const kw = await h.openPage(browser, context, { width: 1280, height: 800 });
        await kw.goto(`${base}/kit`, { maxMs: 5000 });
        await ready(kw);
        const kp = await kw.evaluate(box('.ovk-card-media'));
        await kw.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: kp.x, y: kp.y });
        await eventually(async () => { const s = await kw.evaluate(state('.ovk-card')); assert.ok(s.playing && !s.paused, `a hover plays the kit card: ${JSON.stringify(s)}`); });
        console.log('ov-card-preview-chrome 1280: hover plays one at a time, focus plays, leaving stops, an auto card plays on screen and Calm stops it, kit cards too');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
