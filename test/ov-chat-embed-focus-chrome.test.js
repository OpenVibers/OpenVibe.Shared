'use strict';
const serveCss = require('./helpers/serve-css');
// The chat embed never strands focus (plan W3-CHAT-03, 12-21: "return to the originating trigger on Escape … do not strand
// focus behind player or iframe"). In real Chrome, with a stand-in Chat on another origin that answers late:
//   - while the frame is not shown it is inert: Tab from the opener skips it; once Chat is up, Tab enters it;
//   - focus() before it shows waits on the "Opening chat" words, then enters the chat when it is up;
//   - Escape in Chat (ov-chat-escape) puts focus back on the opener and calls onEscape; the same message from
//     another window does nothing;
//   - destroy() with focus in the chat, and the fallback of a silent frame, give focus back to the opener.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-chat-embed-focus-chrome: skipped (no Chrome)'); process.exit(0); }

let hostPort = 0;
let chatPort = 0;
// The stand-in Chat: /embed/app says hello late (the sign-in step), then opens the path; its page says hello, has a text
// field, and tells the host when Escape is pressed in it.
const chat = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = `http://127.0.0.1:${hostPort}`;
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u.pathname === '/embed/app') {
        return res.end(`<!doctype html><script>
window.addEventListener('message', (e) => { if (e.data && e.data.type === 'ov-chat-token') location.replace('/'); });
setTimeout(() => parent.postMessage({ type: 'ov-chat-hello', path: '/embed/app' }, '${host}'), 900);
</script>`);
    }
    if (u.pathname === '/silent') return res.end('<!doctype html><button>inside</button>');
    return res.end(`<!doctype html><input id="say" autofocus><script>
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') parent.postMessage({ type: 'ov-chat-escape' }, '${host}'); });
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '${host}');
</script>`);
});
const page = () => `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<style>#box{width:600px;height:300px}#box2{width:300px;height:200px}</style>
<button id="open">Chat</button><div id="box"></div><button id="after">After</button>
<button id="open2">Chat 2</button><div id="box2"></div>
<script>window.__esc = 0; window.__fallback = [];</script>
<script src="/ov-chat-embed.js"></script>
<script>
window.go = () => { document.getElementById('open').focus();
    window.__h = OpenVibeChatEmbed.mount(document.getElementById('box'), { base: 'http://127.0.0.1:${chatPort}', token: async () => 'tok.1', onEscape: () => { window.__esc++; } }); };
window.go2 = () => { window.__h2 = OpenVibeChatEmbed.mount(document.getElementById('box2'), { base: 'http://127.0.0.1:${chatPort}', opener: document.getElementById('open2'),
    timeoutMs: 700, onFallback: (why) => window.__fallback.push(why) });
    window.__h2.frame.src = 'http://127.0.0.1:${chatPort}/silent'; window.__h2.focus(); };
</script>`;
const host = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-chat-embed.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-chat-embed.js'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page());
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const KEY = { Tab: 9, Escape: 27 };

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-embed-focus-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        const press = async (key) => {
            const k = { key, code: key, windowsVirtualKeyCode: KEY[key] };
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
        };
        const where = `(() => { const a = document.activeElement; return a ? (a.id || (a.tagName === 'IFRAME' ? 'frame' : a.className || a.tagName)) : ''; })()`;
        await p.goto(`http://127.0.0.1:${hostPort}/`, { maxMs: 6000 });
        await p.evaluate('window.go(); 1');

        // Opening: the frame is not shown, so Tab from the opener skips it.
        assert.strictEqual(await p.evaluate(`window.__h.frame.hasAttribute('inert')`), true, 'inert while it opens');
        await press('Tab');
        assert.strictEqual(await p.evaluate(where), 'after', 'Tab skips the invisible frame');
        // Asked for focus while it opens: the words hold it, then the chat takes it.
        await p.evaluate('window.__h.focus(); 1');
        assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait', 'focus waits on "Opening chat"');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('#box .ov-chat-embed').classList.contains('is-ready')`), true), { timeout: 6000 });
        assert.strictEqual(await p.evaluate(`window.__h.frame.hasAttribute('inert')`), false, 'shown, no longer inert');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(where), 'frame', 'into the chat once it is up'));

        // Escape in Chat: back on the opener.
        await pause(150);
        await press('Escape');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(where), 'open', 'Escape returns to the opener'));
        assert.strictEqual(await p.evaluate('window.__esc'), 1, 'onEscape once');
        // The same message from this page (not the frame) does nothing.
        await p.evaluate(`document.getElementById('after').focus(); window.postMessage({ type: 'ov-chat-escape' }, '*'); 1`);
        await pause(200);
        assert.strictEqual(await p.evaluate(where), 'after', 'a forged escape is ignored');
        assert.strictEqual(await p.evaluate('window.__esc'), 1);

        // Shown: Tab from the opener enters the chat.
        await p.evaluate(`document.getElementById('open').focus(); 1`);
        await press('Tab');
        assert.strictEqual(await p.evaluate(where), 'frame', 'Tab enters the shown chat');
        // Destroyed with focus in it: back on the opener, not the page's body.
        await p.evaluate('window.__h.destroy(); 1');
        assert.strictEqual(await p.evaluate(where), 'open', 'destroy gives focus back');

        // A silent frame gives way while focus waits on it: the opener takes it back.
        await p.evaluate('window.go2(); 1');
        assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait');
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__fallback'), ['no answer']), { timeout: 4000 });
        assert.strictEqual(await p.evaluate(where), 'open2', 'the fallback gives focus back');
        assert.deepStrictEqual(errors, []);
        console.log('ov-chat-embed-focus-chrome: inert while it opens, focus waits then enters, Escape and fallback return to the opener');
    } finally { await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
