'use strict';
const serveCss = require('./helpers/serve-css');
// OpenVibe.Chat in any page (4.454.0; the owner, 12-16: "access all the other features of our chat system like friends,
// servers … from the chat tab of live … a modular and versatile system we can reuse on other sites for different purposes
// … servers or even a specific channel being a whole page on a site"). In real Chrome, with a stand-in Chat on another
// origin that says hello like OpenVibe.Chat's embed-app.js:
//   - mount() puts the frame (no box of its own) and the mark in the box, at Chat's /embed/app with the path asked;
//   - at Chat's hello: the page's look first (its theme's colours, dark, blend, the shell asked), then the token, both to
//     Chat's origin only;
//   - shown once Chat's own page says hello (not the sign-in step); onReady once;
//   - a frame that never answers gives way (onFallback 'no answer'), and destroy() leaves nothing behind;
//   - look() is the same message for a page that frames Chat itself.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
assert.ok(require('../files').isBrowserFile('ov-chat-embed.js'), 'sites serve it');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-chat-embed-chrome: skipped (no Chrome)'); process.exit(0); }

let hostPort = 0;
// The stand-in Chat: /embed/app says hello as the sign-in step, echoes what it gets, then opens the path, which says hello too.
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
    if (u.pathname === '/silent') return res.end('<!doctype html><p>nothing</p>');
    return res.end(`<!doctype html><body style="background:transparent"><script>parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '${host}');</script>`);
});
const page = (chatPort) => `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--bg-primary:#0b1220;--accent:#2dd4bf;--text-primary:#f0f2f6;--border:rgba(255,255,255,.08)}body{margin:0;background:#0b1220}#box{width:600px;height:400px}#box2{width:300px;height:200px}</style>
<div id="box"></div><div id="box2"></div>
<script>window.__echo = []; window.__ready = 0; window.__fallback = [];
window.addEventListener('message', (e) => { if (e.data && e.data.type === 'echo') window.__echo.push(e.data); });</script>
<script src="/ov-chat-embed.js"></script>
<script>window.__h = OpenVibeChatEmbed.mount(document.getElementById('box'), { base: 'http://127.0.0.1:${chatPort}', path: '/s/robots/general', shell: 'channel', token: async () => 'tok.123', onReady: () => { window.__ready++; } });
window.__h2 = OpenVibeChatEmbed.mount(document.getElementById('box2'), { base: 'http://127.0.0.1:${chatPort}', path: '/x', timeoutMs: 400, onFallback: (why) => window.__fallback.push(why) });
window.__h2.frame.src = 'http://127.0.0.1:${chatPort}/silent';</script>`;
let chatPort = 0;
const host = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-chat-embed.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-chat-embed.js'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(chatPort));
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-embed-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${hostPort}/`, { maxMs: 6000 });
        await pause(1200);
        const r = await p.evaluate(`(() => { const w = document.querySelector('#box .ov-chat-embed'), cs = getComputedStyle(w), f = w.querySelector('iframe');
            return { src: f.getAttribute('src'), border: cs.borderTopWidth, bg: cs.backgroundColor, mark: !!w.querySelector('.ov-chat-embed-wait .ov-mark'),
                ready: w.classList.contains('is-ready'), readyCalls: window.__ready, echo: window.__echo.map((x) => x.got.type),
                look: (window.__echo.find((x) => x.got.type === 'ov-chat-theme') || {}).got, token: (window.__echo.find((x) => x.got.type === 'ov-chat-token') || {}).got,
                origins: [...new Set(window.__echo.map((x) => x.origin))], fallback: window.__fallback.slice(), box2: document.querySelectorAll('#box2 .ov-chat-embed').length }; })()`);
        assert.strictEqual(r.src, `http://127.0.0.1:${chatPort}/embed/app?path=%2Fs%2Frobots%2Fgeneral`, "Chat's /embed/app with the path asked");
        assert.strictEqual(r.border, '0px', 'no box of its own');
        assert.strictEqual(r.bg, 'rgba(0, 0, 0, 0)');
        assert.ok(r.mark, 'the mark while it opens');
        assert.deepStrictEqual(r.echo, ['ov-chat-theme', 'ov-chat-token'], 'the look first, then the token');
        assert.strictEqual(r.look.shell, 'channel', 'the shell asked');
        assert.strictEqual(r.look.blend, true);
        assert.strictEqual(r.look.scheme, 'dark');
        assert.strictEqual(r.look.vars['--accent'], '#2dd4bf', "the page's theme colours");
        assert.strictEqual(r.look.vars['--border-color'], 'rgba(255,255,255,.08)', 'the border under Chat\'s name for it too');
        assert.deepStrictEqual(r.token, { type: 'ov-chat-token', token: 'tok.123' });
        assert.deepStrictEqual(r.origins, [`http://127.0.0.1:${hostPort}`], "sent to Chat's origin, from this page");
        assert.ok(r.ready && r.readyCalls === 1, "shown once Chat's own page said hello, onReady once");
        assert.deepStrictEqual(r.fallback, ['no answer'], 'a frame that never answers gives way');
        assert.strictEqual(r.box2, 0, 'and leaves nothing behind');
        const same = await p.evaluate(`OpenVibeChatEmbed.look({ shell: 'server' }).shell + ':' + OpenVibeChatEmbed.look({ shell: 'nope' }).shell`);
        assert.strictEqual(same, 'server:app');
        await p.evaluate(`window.__h.destroy()`);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('.ov-chat-embed').length`), 0, 'destroy leaves nothing');
        assert.deepStrictEqual(errors, []);
        console.log('ov-chat-embed-chrome: Chat in a page, its look and token at hello, shown on its own page, gives way when silent');
    } finally { await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
