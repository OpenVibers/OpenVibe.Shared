'use strict';
const serveCss = require('./helpers/serve-css');
// The chat embed never strands focus (plan W3-CHAT-03, 12-21: "return to the originating trigger on Escape … do not strand
// focus behind player or iframe"). In real Chrome, with a stand-in Chat on another origin that answers late:
//   - while the frame is not shown it is inert: Tab from the opener skips it; once Chat is up, Tab enters it;
//   - focus() before it shows waits on the "Opening chat" words, then enters the chat when it is up;
//   - Escape in Chat (ov-chat-escape) puts focus back on the opener and calls onEscape; the same message from
//     another window does nothing;
//   - destroy() with focus in the chat, and the fallback of a silent frame, give focus back to the opener;
//   - (12-22 review) a sign-in step that says hello and never opens a room still gives way at the deadline, on the first
//     page and on a page open(path) put in its place, and focus goes back to the opener;
//   - (12-22, 12-23 review) an old room's hello still in flight when open(path) put a new page in its place (another path,
//     or the same path), delivered before the new bootstrap's hello or after it, shows nothing, keeps the new deadline and
//     leaves focus on the words; open(path) puts a fresh frame in place, so the old room's window is not the frame's; the
//     new page's own room then shows it and hands focus over, and a stuck replacement still gives way;
//   - (12-22 review) a click outside while it opens keeps focus outside: the chat takes focus only from the words;
//   - (12-23 review) an ov-chat-escape while the frame does not hold focus (a field of this page has it, an Escape already
//     handled, or the frame is still inert and the words hold it) moves no focus and calls no onEscape.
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
// field, and tells the host when Escape is pressed in it. For path=/quick the sign-in step says hello at once; for
// path=/stuck it says hello at once and never gets further (a sign-in that does not finish). Paths that start with /slow
// arrive 700 ms late, so the page open(path) replaces is still there meanwhile; /slow-stuck is slow and stuck. For
// paths that start with /hold the sign-in step says hello at once and opens a room of that very path only once the test
// says { type: 'go' }, so a message can be delivered between the bootstrap's hello and the room's. The room's Escape
// sender stands in for Chat's: Chat's bridge (embed-app.js) does not send ov-chat-escape yet.
const chat = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = `http://127.0.0.1:${hostPort}`;
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u.pathname === '/embed/app') {
        const want = u.searchParams.get('path') || '/';
        const stuck = want === '/stuck' || want === '/slow-stuck';
        const slow = /^\/slow/.test(want);
        const hold = /^\/hold/.test(want);
        const late = stuck || want === '/quick' || slow || hold ? 0 : 900;
        const to = slow || hold ? want : '/';
        const body = `<!doctype html><script>
let token = false, go = !${hold};
window.addEventListener('message', (e) => { if (!e.data) return; if (e.data.type === 'ov-chat-token') token = true; if (e.data.type === 'go') go = true;
    if (e.data.type === 'esc-probe') { parent.postMessage({ type: 'ov-chat-escape' }, '${host}'); parent.postMessage({ type: 'probe-done' }, '${host}'); }
    if (!${stuck} && token && go) location.replace('${to}'); });
setTimeout(() => parent.postMessage({ type: 'ov-chat-hello', path: '/embed/app' }, '${host}'), ${late});
</script>`;
        return slow ? setTimeout(() => res.end(body), 700) : res.end(body);
    }
    if (u.pathname === '/silent') return res.end('<!doctype html><button>inside</button>');
    return res.end(`<!doctype html><input id="say" autofocus><script>
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') parent.postMessage({ type: 'ov-chat-escape' }, '${host}'); });
window.addEventListener('message', (e) => { if (e.data && e.data.type === 'esc-probe') { parent.postMessage({ type: 'ov-chat-escape' }, '${host}'); parent.postMessage({ type: 'probe-done' }, '${host}'); } });
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '${host}');
</script>`);
});
const page = () => `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,">
<style>#box{width:600px;height:300px}#box2{width:300px;height:200px}#box3,#box4,#box5,#box6{width:200px;height:60px}#away{width:200px;height:40px;margin:0}</style>
<p id="away">Elsewhere on the page</p>
<button id="open">Chat</button><div id="box"></div><button id="after">After</button>
<button id="open2">Chat 2</button><div id="box2"></div>
<button id="open3">Chat 3</button><div id="box3"></div>
<button id="open4">Chat 4</button><div id="box4"></div>
<button id="open5">Chat 5</button><div id="box5"></div>
<button id="open6">Chat 6</button><div id="box6"></div>
<script>window.__esc = 0; window.__fallback = []; window.__fb3 = []; window.__fb4 = []; window.__ready4 = 0; window.__fb6 = []; window.__ready6 = 0; window.__hellos = [];
window.__probes = 0;
window.addEventListener('message', (e) => { if (e.data && e.data.type === 'ov-chat-hello') window.__hellos.push(e.data.path); if (e.data && e.data.type === 'probe-done') window.__probes++; });</script>
<script src="/ov-chat-embed.js"></script>
<script>
window.go = () => { document.getElementById('open').focus();
    window.__h = OpenVibeChatEmbed.mount(document.getElementById('box'), { base: 'http://127.0.0.1:${chatPort}', token: async () => 'tok.1', onEscape: () => { window.__esc++; } }); };
window.go2 = () => { window.__h2 = OpenVibeChatEmbed.mount(document.getElementById('box2'), { base: 'http://127.0.0.1:${chatPort}', opener: document.getElementById('open2'),
    timeoutMs: 700, onFallback: (why) => window.__fallback.push(why) });
    window.__h2.frame.src = 'http://127.0.0.1:${chatPort}/silent'; window.__h2.focus(); };
window.go3 = () => { window.__h3 = OpenVibeChatEmbed.mount(document.getElementById('box3'), { base: 'http://127.0.0.1:${chatPort}', path: '/stuck',
    opener: document.getElementById('open3'), token: async () => 'tok.3', timeoutMs: 900, onFallback: (why) => window.__fb3.push(why) });
    window.__h3.focus(); };
window.go4 = () => { window.__h4 = OpenVibeChatEmbed.mount(document.getElementById('box4'), { base: 'http://127.0.0.1:${chatPort}', path: '/quick',
    opener: document.getElementById('open4'), token: async () => 'tok.4', timeoutMs: 2500, onReady: () => { window.__ready4++; },
    onFallback: (why) => window.__fb4.push(why) }); };
window.go5 = () => { window.__h5 = OpenVibeChatEmbed.mount(document.getElementById('box5'), { base: 'http://127.0.0.1:${chatPort}',
    opener: document.getElementById('open5'), token: async () => 'tok.5' });
    window.__h5.focus(); };
window.go6 = (path, ms) => { if (window.__h6) window.__h6.destroy(); window.__fb6 = []; window.__ready6 = 0; document.getElementById('open6').focus();
    window.__h6 = OpenVibeChatEmbed.mount(document.getElementById('box6'), { base: 'http://127.0.0.1:${chatPort}', path, opener: document.getElementById('open6'),
        token: async () => 'tok.6', timeoutMs: ms, onReady: () => { window.__ready6++; }, onFallback: (why) => window.__fb6.push(why) }); };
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

        // The frame itself sends ov-chat-escape while focus is not in it (here on 'after', a control of this page, the second
        // time it sends one): focus stays where the person put it and onEscape is not called. The frame says probe-done
        // right after its escape; messages from one window arrive in order, so once that is in, the escape was handled.
        const probe = async (handle) => {
            const n = await p.evaluate('window.__probes');
            await p.evaluate(`${handle}.frame.contentWindow.postMessage({ type: 'esc-probe' }, 'http://127.0.0.1:${chatPort}'); 1`);
            await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__probes'), n + 1, 'the frame answered the probe'), { timeout: 4000 });
        };
        await probe('window.__h');
        assert.strictEqual(await p.evaluate(where), 'after', "an escape from the frame while focus is outside it does not take focus");
        assert.strictEqual(await p.evaluate('window.__esc'), 1, 'and does not call onEscape');
        await p.evaluate(`document.getElementById('open').focus(); 1`);
        await probe('window.__h');
        assert.strictEqual(await p.evaluate(where), 'open', 'focus already on the opener stays there');
        assert.strictEqual(await p.evaluate('window.__esc'), 1, 'a repeated escape does not call onEscape again');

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

        // A sign-in step that says hello and never opens a room: its hello does not stop the deadline.
        const seen3 = await p.evaluate('window.__hellos.length');
        await p.evaluate('window.go3(); 1');
        assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait');
        // The sign-in step is not shown and inert, so no key reached it: its escape leaves focus on the words.
        await h.eventually(async () => assert.ok((await p.evaluate(`window.__hellos.slice(${seen3}).includes('/embed/app')`))), { timeout: 4000 });
        await probe('window.__h3');
        assert.strictEqual(await p.evaluate(`window.__h3.frame.hasAttribute('inert')`), true);
        assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait', "an inert frame's escape does not move focus off the words");
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__fb3'), ['no answer'], 'a stuck sign-in step gives way'), { timeout: 6000 });
        assert.strictEqual(await p.evaluate(where), 'open3', 'and focus is back on the opener, not left on "Opening chat"');

        // A page open(path) puts in place of a shown one gets the deadline again.
        await p.evaluate('window.go4(); 1');
        await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__ready4'), 1), { timeout: 6000 });
        await p.evaluate('window.__h4.focus(); 1');
        assert.strictEqual(await p.evaluate(where), 'frame');
        await p.evaluate(`window.__h4.open('/stuck'); 1`);
        assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait', 'the replacement keeps focus with the chat');
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__fb4'), ['no answer'], 'a stuck replacement gives way'), { timeout: 8000 });
        assert.strictEqual(await p.evaluate(where), 'open4', 'and focus is back on the opener');

        // An old room's hello still in flight when open(path) replaced its page: it is not the new page, whether it arrives
        // before the new bootstrap's hello or after it, of another path or the same one. Chat's hello carries only the
        // pathname; what tells them apart is the window it comes from. The old room is gone once open(path) runs, so its
        // late hello is delivered here as the browser would: from the window the old room was in.
        const chatOrigin = `http://127.0.0.1:${chatPort}`;
        const shown6 = `document.querySelector('#box6 .ov-chat-embed').classList.contains('is-ready')`;
        const oldHello = (room) => p.evaluate(`window.dispatchEvent(new MessageEvent('message', { data: { type: 'ov-chat-hello', path: ${JSON.stringify(room)} },
            origin: '${chatOrigin}', source: window.__old6 })); 1`);
        const bootHello = (since) => h.eventually(async () => assert.ok((await p.evaluate(`window.__hellos.slice(${since}).includes('/embed/app')`)),
            'the new page\'s sign-in step said hello'), { timeout: 6000 });
        const goOn = () => p.evaluate(`window.__h6.frame.contentWindow.postMessage({ type: 'go' }, '${chatOrigin}'); 1`);
        const untouched = async (why) => {
            assert.strictEqual(await p.evaluate(shown6), false, `${why}: the old room's hello does not show the replacement`);
            assert.strictEqual(await p.evaluate(`window.__h6.frame.hasAttribute('inert')`), true, `${why}: still inert`);
            assert.strictEqual(await p.evaluate('window.__ready6'), 1, `${why}: onReady not called again for it`);
            assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait', `${why}: focus stays on the words`);
        };
        const replaced = async (first, next) => {
            const seen0 = await p.evaluate('window.__hellos.length');
            await p.evaluate(`window.go6(${JSON.stringify(first)}, 5000); 1`);
            await bootHello(seen0);
            await goOn();
            await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__ready6'), 1), { timeout: 6000 });
            await p.evaluate('window.__h6.focus(); 1');
            assert.strictEqual(await p.evaluate(where), 'frame');
            const seen = await p.evaluate('window.__hellos.length');
            await p.evaluate(`window.__old6 = window.__h6.frame.contentWindow; window.__oldFrame6 = window.__h6.frame; window.__h6.open(${JSON.stringify(next)}); 1`);
            assert.strictEqual(await p.evaluate(`window.__h6.frame !== window.__oldFrame6 && !window.__oldFrame6.isConnected
                && document.querySelectorAll('#box6 iframe').length === 1`), true, 'open(path) puts a fresh frame in place');
            await oldHello(first);
            await untouched(`${first} → ${next}, old hello first`);
            await bootHello(seen);
            await oldHello(first);
            await untouched(`${first} → ${next}, old hello after the new bootstrap's`);
            // The new page's own room shows it and hands focus over.
            await goOn();
            await h.eventually(async () => assert.strictEqual(await p.evaluate(shown6), true), { timeout: 8000 });
            assert.strictEqual(await p.evaluate('window.__ready6'), 2);
            await h.eventually(async () => assert.strictEqual(await p.evaluate(where), 'frame', 'into the new page'));
            assert.deepStrictEqual(await p.evaluate('window.__fb6'), [], 'no fallback once it is up');
        };
        await replaced('/hold-one', '/hold-other');
        await replaced('/hold-same', '/hold-same');

        // Its stale hello, before and after the new bootstrap's, does not stop the new deadline either: a stuck
        // replacement still gives way.
        await p.evaluate(`window.go6('/quick', 2000); 1`);
        await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__ready6'), 1), { timeout: 6000 });
        await p.evaluate('window.__h6.focus(); 1');
        const seen6 = await p.evaluate('window.__hellos.length');
        await p.evaluate(`window.__old6 = window.__h6.frame.contentWindow; window.__h6.open('/slow-stuck'); 1`);
        await oldHello('/');
        await bootHello(seen6);
        await oldHello('/');
        assert.strictEqual(await p.evaluate(shown6), false);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('window.__fb6'), ['no answer'], 'the stuck replacement gives way'), { timeout: 8000 });
        assert.strictEqual(await p.evaluate(where), 'open6', 'and focus is back on the opener');

        // Asked for focus, then a click elsewhere while it opens: once it is up, Chat does not take focus back.
        await p.evaluate('window.go5(); 1');
        assert.strictEqual(await p.evaluate(where), 'ov-chat-embed-wait');
        const at = await p.evaluate(`(() => { const r = document.getElementById('away').getBoundingClientRect(); return { x: r.left + 20, y: r.top + 10 }; })()`);
        await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        assert.strictEqual(await p.evaluate(where), 'BODY', 'the click moved focus off the words');
        assert.strictEqual(await p.evaluate(`document.querySelector('#box5 .ov-chat-embed').classList.contains('is-ready')`), false, 'still opening when clicked');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('#box5 .ov-chat-embed').classList.contains('is-ready')`), true), { timeout: 6000 });
        assert.strictEqual(await p.evaluate(where), 'BODY', 'the chat does not steal focus after a click outside');
        assert.strictEqual(await p.evaluate(`window.__h5.frame.hasAttribute('inert')`), false);
        await p.evaluate('window.__h5.destroy(); 1');
        assert.strictEqual(await p.evaluate(where), 'BODY', 'destroy leaves focus where the person put it');
        assert.deepStrictEqual(errors, []);
        console.log('ov-chat-embed-focus-chrome: inert while it opens, focus waits then enters, Escape and fallback return to the opener, a stuck sign-in gives way, a click outside keeps focus');
    } finally { await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
