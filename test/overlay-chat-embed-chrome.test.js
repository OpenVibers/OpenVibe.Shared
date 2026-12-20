'use strict';
const serveCss = require('./helpers/serve-css');
// M8-PIPCHAT: the shared mini-player's Chat button must open OpenVibe.Chat's embeddable channel room
// (GET /channel/:username in Chat), signed in silently with the token this site already has, beside a
// picture that keeps playing — and never frame Live's own page (openvibe.live refuses framing in Firefox).
// Here Chat is a stand-in on another origin that answers the embed hello like embed-app.js does, and the
// framing site stands in for any OpenVibe site the player followed the person to.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const ROOT = path.join(__dirname, '..');
assert.doesNotThrow(() => require('../overlay'), 'overlay.js loads (browser-only: Node takes the early return)');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('overlay-chat-embed-chrome: skipped (no Chrome)'); process.exit(0); }

let hostPort = 0, host2Port = 0, host3Port = 0;
// Stand-in Chat: /embed/app says hello, echoes what it is sent, and opens the path asked (which says hello too).
const chat = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = `http://127.0.0.1:${hostPort}`;
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u.pathname === '/embed/app') {
        return res.end(`<!doctype html><script>
window.addEventListener('message', (e) => { parent.postMessage({ type: 'echo', got: e.data, origin: e.origin }, '${host}'); if (e.data && e.data.type === 'ov-chat-token') setTimeout(() => location.replace(${JSON.stringify(u.searchParams.get('path') || '/')}), 50); });
parent.postMessage({ type: 'ov-chat-hello', path: '/embed/app' }, '${host}');
</script>`);
    }
    if (u.pathname === '/channel/ghost') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('No such channel'); }
    return res.end(`<!doctype html><body style="background:transparent"><div id="room-marker">ROOM-FIXTURE bob</div><button id="room-signin" type="button">Sign in</button><script>parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '${host}');parent.postMessage({ type: 'echo', got: { type: 'room-marker', text: document.getElementById('room-marker').textContent } }, '${host}');document.getElementById('room-signin').addEventListener('click', () => parent.postMessage({ type: 'ov-chat-signin' }, '${host}'));setTimeout(() => document.getElementById('room-signin').click(), 800);</script>`);
});
const page = (chatBase, embedPath, channel = 'bob') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{color-scheme:dark}body{margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif}</style><body>
<a id="openvibe-login-btn" href="https://openvibe.network/login">Sign in</a>
<script>window.__echo = []; window.__loginClicks = 0; document.getElementById('openvibe-login-btn').addEventListener('click', (e) => { e.preventDefault(); window.__loginClicks++; });
window.OpenVibeNavbar = { token: () => 'tok.test' }; window.OpenVibeChatBase = '${chatBase}';
window.addEventListener('message', (e) => { if (e.data && e.data.type === 'echo') window.__echo.push(e.data); });</script>
<script src="/overlay.js"></script>
<script>window.__card = OVOverlay.open({ id: 'live-${channel}', src: 'https://openvibe.live/embed/${channel}', title: '${channel}', live: true, side: { src: 'https://openvibe.live/popout/${channel}', title: '${channel} chat' } });</script>`;
function hostServer(withEmbed, channel = 'bob') {
    return http.createServer((req, res) => {
        if (serveCss(req, res)) return;
        const u = req.url.split('?')[0];
        if (u === '/overlay.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'overlay.js'))); }
        if (u === '/ov-chat-embed.js') {
            if (!withEmbed) { res.writeHead(404); return res.end('no embed here'); }
            res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-chat-embed.js')));
        }
        if (u === '/picture-fixture') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><body style="margin:0;background:#123"><div id="pic-marker" style="color:#fff">PICTURE-FIXTURE</div>'); }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(page(withEmbed ? `http://127.0.0.1:${chatPort}` : 'https://openvibe.chat', null, channel));
    });
}
const host = hostServer(true);
const host2 = hostServer(false);
const host3 = hostServer(true, 'ghost');
let chatPort = 0;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host2.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host3.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port; host2Port = host2.address().port; host3Port = host3.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-chat-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${hostPort}/`, { maxMs: 6000 });
        const until = async (expr) => { const end = Date.now() + 8000; while (Date.now() < end) { if (await p.evaluate(expr).catch(() => false)) return true; await pause(120); } return false; };
        assert.ok(await until(`!!window.__card`), 'the carried live card opens on this site');
        await p.evaluate(`document.querySelector('[data-ovo="side"]').click()`);
        assert.ok(await until(`!!document.querySelector('.ovo-side iframe')`), 'the chat side opens');
        assert.ok(await until(`!!document.querySelector('.ovo-side .ov-chat-embed.is-ready')`), 'the final room (not just the bootstrap) marks the embed ready');
        await pause(400);
        // The final room itself loaded (its own hello + marker announcement), not only the bootstrap URL.
        assert.ok(await until(`window.__echo.some((x) => x.got && x.got.type === 'room-marker' && /ROOM-FIXTURE/.test(x.got.text || ''))`), 'the final room’s own content announced itself');
        // Chat's Sign in inside the frame (the fixture clicks it) reaches the host's sign-in button.
        assert.ok(await until(`window.__loginClicks === 1`), 'the frame’s Sign in clicks the host login button');
        const r = await p.evaluate(`(() => { const s = document.querySelector('.ovo-side');
            const frames = [...s.querySelectorAll('iframe')].map((f) => f.src);
            const main = document.querySelector('.ovo-frame');
            return { frames, mainSrc: main ? main.src : '', sideOpen: s.classList.contains('is-open'),
                echo: window.__echo.map((x) => x.got && x.got.type), token: (window.__echo.find((x) => x.got.type === 'ov-chat-token') || {}).got }; })()`);
        assert.ok(r.sideOpen, 'the side sheet is open beside the picture');
        assert.ok(r.frames.some((src) => src.startsWith(`http://127.0.0.1:${chatPort}/embed/app?path=`) && decodeURIComponent(src).includes('/channel/bob')),
            `the side frames Chat's channel room (${JSON.stringify(r.frames)})`);
        assert.ok(!r.frames.some((src) => src.includes('openvibe.live')), 'Live\u2019s own page is never framed for chat');
        assert.deepStrictEqual(r.token, { type: 'ov-chat-token', token: 'tok.test' }, 'signed in silently with this site\u2019s token');
        assert.ok(r.mainSrc.includes('openvibe.network/frame/live/bob'), 'the picture keeps its bridge frame (it never stopped)');
        // Closing the side takes the embed with it.
        await p.evaluate(`document.querySelector('.ovo-side-h button').click()`);
        await pause(500);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ovo-side .ov-chat-embed').length`), 0, 'closing the side destroys the embed');
        await p.close();

        // No embed module to load: a plain fallback pointing at Chat itself, still never Live's page.
        const p2 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p2.goto(`http://127.0.0.1:${host2Port}/`, { maxMs: 6000 });
        const until2 = async (expr) => { const end = Date.now() + 8000; while (Date.now() < end) { if (await p2.evaluate(expr).catch(() => false)) return true; await pause(120); } return false; };
        assert.ok(await until2(`!!window.__card`), 'the card opens without the embed module');
        await p2.evaluate(`document.querySelector('[data-ovo="side"]').click()`);
        assert.ok(await until2(`!!document.querySelector('.ovo-side-fallback a')`), 'the side falls back to a link');
        const fb = await p2.evaluate(`(() => ({ href: document.querySelector('.ovo-side-fallback a').href,
            liveFrames: [...document.querySelectorAll('.ovo-side iframe')].filter((f) => f.src.includes('openvibe.live')).length }))()`);
        assert.ok(fb.href.startsWith('https://openvibe.chat/channel/bob'), `the fallback opens Chat\u2019s room (${fb.href})`);
        assert.strictEqual(fb.liveFrames, 0, 'and still never frames Live');
        await p2.close();

        // Actual picture readiness with a local fixture: the card's own frame loads and the card is
        // really on screen (not just a bridge URL string), and stays there when chat opens beside it.
        const p3 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p3.goto(`http://127.0.0.1:${hostPort}/`, { maxMs: 6000 });
        const until3 = async (expr) => { const end = Date.now() + 10000; while (Date.now() < end) { if (await p3.evaluate(expr).catch(() => false)) return true; await pause(120); } return false; };
        assert.ok(await until3(`!!window.__card`), 'the fixture page’s card opens');
        await p3.evaluate(`window.__card.close && window.__card.close()`);
        await pause(300);
        await p3.evaluate(`window.__pic = OVOverlay.open({ id: 'pic-bob', src: 'http://127.0.0.1:${hostPort}/picture-fixture', title: 'bob', live: true, side: { src: 'https://openvibe.live/popout/bob', title: 'bob chat' } })`);
        assert.ok(await until3(`!!window.__pic`), 'the local-fixture picture card opens');
        // The fixture is same-origin with the host page, so its loaded content is readable from here.
        assert.ok(await until3(`(() => { const f = [...document.querySelectorAll('iframe')].find((x) => x.src.includes('/picture-fixture')); try { return !!(f && f.contentDocument && f.contentDocument.body.innerText.includes('PICTURE-FIXTURE')); } catch { return false; } })()`), 'the picture fixture actually loaded');
        const picRect = await p3.evaluate(`(() => { const b = document.querySelector('.ovo-card'); if (!b) return null; const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return { w: r.width, h: r.height, display: cs.display, visibility: cs.visibility }; })()`);
        assert.ok(picRect && picRect.w > 100 && picRect.h > 60 && picRect.display !== 'none' && picRect.visibility !== 'hidden', `the picture card is really on screen (${JSON.stringify(picRect)})`);
        await p3.evaluate(`document.querySelector('[data-ovo="side"]').click()`);
        assert.ok(await until3(`!!document.querySelector('.ovo-side .ov-chat-embed.is-ready')`), 'chat reaches ready beside the fixture picture');
        const picStill = await p3.evaluate(`(() => { const b = document.querySelector('.ovo-card'); const r = b && b.getBoundingClientRect(); return r ? { w: r.width, h: r.height } : null; })()`);
        assert.ok(picStill && picStill.w > 100, 'the picture stays on screen with chat open');
        await p3.close();

        // Error fallback: a channel that never answers (404 after the bootstrap hello) must reach the
        // fallback link when the deadline the bootstrap restarted fires — never spin forever.
        const p4 = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p4.goto(`http://127.0.0.1:${host3Port}/`, { maxMs: 6000 });
        const until4 = async (expr) => { const end = Date.now() + 35000; while (Date.now() < end) { if (await p4.evaluate(expr).catch(() => false)) return true; await pause(250); } return false; };
        assert.ok(await until4(`!!window.__card`), 'the ghost card opens');
        await p4.evaluate(`document.querySelector('[data-ovo="side"]').click()`);
        assert.ok(await until4(`!!document.querySelector('.ovo-side iframe')`), 'the ghost side opens its frame');
        assert.ok(await until4(`!!document.querySelector('.ovo-side-fallback a')`), 'a channel that never arrives falls back to the link (deadline kept through readiness)');
        const ghost = await p4.evaluate(`(() => ({ href: document.querySelector('.ovo-side-fallback a').href,
            ready: !!document.querySelector('.ovo-side .ov-chat-embed.is-ready'),
            liveFrames: [...document.querySelectorAll('.ovo-side iframe')].filter((f) => f.src.includes('openvibe.live')).length }))()`);
        assert.ok(ghost.href.startsWith(`http://127.0.0.1:${chatPort}/channel/ghost`), `the ghost fallback opens Chat’s room (${ghost.href})`);
        assert.strictEqual(ghost.ready, false, 'the ghost room never claimed ready');
        assert.strictEqual(ghost.liveFrames, 0, 'and still never frames Live');
        await p4.close();
        assert.deepStrictEqual(errors, []);
        console.log('overlay-chat-embed-chrome: final room ready + sign-in wired, picture fixture loaded and on screen, ghost channel falls back after the deadline, Live never framed');
    } finally { await browser.close(); host.close(); host2.close(); host3.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
