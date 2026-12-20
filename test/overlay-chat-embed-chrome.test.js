'use strict';
const serveCss = require('./helpers/serve-css');
// M8-PIPCHAT: the shared mini-player's Chat button must open OpenVibe.Chat's embeddable channel room
// (GET /embed/channel/:username in Chat), signed in silently with the token this site already has, beside a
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

let hostPort = 0, host2Port = 0;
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
    return res.end(`<!doctype html><body style="background:transparent"><script>parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '${host}');</script>`);
});
const page = (chatBase, embedPath) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{color-scheme:dark}body{margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif}</style><body>
<script>window.__echo = []; window.OpenVibeNavbar = { token: () => 'tok.test' }; window.OpenVibeChatBase = '${chatBase}';
window.addEventListener('message', (e) => { if (e.data && e.data.type === 'echo') window.__echo.push(e.data); });</script>
<script src="/overlay.js"></script>
<script>window.__card = OVOverlay.open({ id: 'live-bob', src: 'https://openvibe.live/embed/bob', title: 'bob', live: true, side: { src: 'https://openvibe.live/popout/bob', title: 'bob chat' } });</script>`;
function hostServer(withEmbed) {
    return http.createServer((req, res) => {
        if (serveCss(req, res)) return;
        const u = req.url.split('?')[0];
        if (u === '/overlay.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'overlay.js'))); }
        if (u === '/ov-chat-embed.js') {
            if (!withEmbed) { res.writeHead(404); return res.end('no embed here'); }
            res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-chat-embed.js')));
        }
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(page(withEmbed ? `http://127.0.0.1:${chatPort}` : 'https://openvibe.chat'));
    });
}
const host = hostServer(true);
const host2 = hostServer(false);
let chatPort = 0;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host2.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port; host2Port = host2.address().port;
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
        await pause(900);
        const r = await p.evaluate(`(() => { const s = document.querySelector('.ovo-side');
            const frames = [...s.querySelectorAll('iframe')].map((f) => f.src);
            const main = document.querySelector('.ovo-frame');
            return { frames, mainSrc: main ? main.src : '', sideOpen: s.classList.contains('is-open'),
                echo: window.__echo.map((x) => x.got && x.got.type), token: (window.__echo.find((x) => x.got.type === 'ov-chat-token') || {}).got }; })()`);
        assert.ok(r.sideOpen, 'the side sheet is open beside the picture');
        assert.ok(r.frames.some((src) => src.startsWith(`http://127.0.0.1:${chatPort}/embed/app?path=`) && decodeURIComponent(src).includes('/embed/channel/bob')),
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
        assert.ok(fb.href.startsWith('https://openvibe.chat/embed/channel/bob'), `the fallback opens Chat\u2019s room (${fb.href})`);
        assert.strictEqual(fb.liveFrames, 0, 'and still never frames Live');
        await p2.close();
        assert.deepStrictEqual(errors, []);
        console.log('overlay-chat-embed-chrome: player chat frames Chat\u2019s channel room with the site token, picture untouched, Live never framed, fallback links to Chat');
    } finally { await browser.close(); host.close(); host2.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
