'use strict';
const serveCss = require('./helpers/serve-css');
// The Dock's Chat is OpenVibe.Chat's own app (4.405.0; the owner, 12-11: "Just use openvibe.chat, like use the interface
// from there … make sure that it just uses the same code unified from openvibe.chat"). On another site the panel frames
// Chat's /embed/app; the frame says hello and gets this person's token, posted only to Chat's origin; a frame that keeps
// no sign-in, or never answers, gives way to the list of conversations. A local page plays the site (127.0.0.1), the
// same server under another name (localhost) plays OpenVibe.Chat with its embed protocol.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('dock-chat-app-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
// A clock the test moves on (?clock): the Dock's 12-second no-answer wait waits for __tick(), so the deadline passes at once.
const fakeClock = `<script>(() => {
    const st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window); window.__clocks = [];
    window.setTimeout = (fn, ms, ...a) => { if (ms !== 12000) return st(fn, ms, ...a); const id = st(() => {}, 0x7fffffff); window.__clocks.push({ fn, id, live: true }); return id; };
    window.clearTimeout = (id) => { window.__clocks.forEach((c) => { if (c.id === id) c.live = false; }); return ct(id); };
    window.__tick = () => window.__clocks.filter((c) => c.live).forEach((c) => { c.live = false; c.fn(); });
})();</script>`;
const site = (chatBase, clock) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    html,body{margin:0;height:100%;font:14px system-ui;background:#161820;color:#eee}#host{position:fixed;inset:0;display:flex;flex-direction:column}</style>
    ${clock ? fakeClock : ''}<script src="/dock.js"></script></head><body><div id="host"></div>
    <script>OpenVibeDock.mount({token:()=>'person-token',me:'local',apiBase:location.origin,chatBase:${JSON.stringify(chatBase)},actorBase:location.origin,agentBase:location.origin,sibling:(n)=>'/'+n,status:()=>{},openMenu:()=>{}});
    setTimeout(() => { window.m = OpenVibeDock.mountInto(document.getElementById('host'), { tab: 'chats' }); }, 30);</script></body></html>`;
// OpenVibe.Chat's embed protocol (server/web/app-embed-pages.js, public/web/embed-app.js), as a stand-in: hello to the
// parent, then "ready" with whether the token stuck (?keeps=0: a browser that keeps no cookie in a frame).
const chatEmbed = (keeps) => `<!doctype html><html><body><p>OpenVibe.Chat</p><script>
    window.addEventListener('message', (e) => {
        if (!e.data || e.data.type !== 'ov-chat-token') return;
        fetch('/got?origin=' + encodeURIComponent(e.origin) + '&token=' + encodeURIComponent(e.data.token || ''));
        e.source.postMessage({ type: 'ov-chat-ready', signed_in: ${keeps ? '!!e.data.token' : 'false'} }, e.origin);
    });
    parent.postMessage({ type: 'ov-chat-hello', path: '/' }, '*');
</script></body></html>`;
// Chat's sign-in step that never finishes (its /embed/session hangs): it says hello as /embed/app, takes the token and
// never opens the room, so no room ever says hello.
const stuckSignin = `<!doctype html><html><body><p>Signing in</p><script>
    window.addEventListener('message', (e) => { if (e.data && e.data.type === 'ov-chat-token') fetch('/stuck-token'); });
    parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '*');
</script></body></html>`;
const got = [];
const FIX = {
    '/api/dm/conversations': { conversations: [] },
    '/api/v1/me/friends': { friends: [] },
    '/api/chat/servers': { mine: [], popular: [] },
    '/api/chat/global/history': { messages: [] },
};
let keeps = true;
let silent = false;
let stuck = false;
let stuckTokens = 0;   // tokens the stuck sign-in step was given
let remembered = null;   // a conversation the Dock remembers (12-12: it opened /inbox/<id>, "Inbox not found")
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://local');
    // The site (127.0.0.1) reads Chat's API (localhost) across origins, as openvibe.live reads openvibe.chat.
    if (req.headers.origin) {
        res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
        if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    }
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const html = (body) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(body); };
    const port = server.address().port;
    if (u.pathname === '/') return html(site(`http://localhost:${port}`, u.searchParams.has('clock')));
    if (u.pathname === '/stuck-token') { stuckTokens++; return json(200, {}); }
    if (u.pathname === '/same') return html(site(`http://127.0.0.1:${port}`));
    // A site whose CSP leaves Chat out of frame-src (12-11: most sites did).
    if (u.pathname === '/csp') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "frame-src 'self'" }); return res.end(site(`http://localhost:${port}`)); }
    if (u.pathname === '/embed/app' && stuck) return html(stuckSignin);
    if (u.pathname === '/embed/app') return silent ? html('<p>nothing</p>') : html(chatEmbed(keeps));
    if (u.pathname === '/got') { got.push({ origin: u.searchParams.get('origin'), token: u.searchParams.get('token'), path: req.headers.referer || '' }); return json(200, {}); }
    const file = /^\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (file && fs.existsSync(path.join(ROOT, file[1]))) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, file[1]))); }
    if (u.pathname === '/api/dm/conversations' && req.method === 'POST') return json(200, { conversation: { id: 77 } });
    if (FIX[u.pathname]) return json(200, FIX[u.pathname]);
    if (u.pathname === '/api/v1/me/dock') return json(200, { state: { open: false, tab: 'chats', pinned: true, place: { phone: {}, desktop: {} }, ...(remembered ? { chat: remembered } : {}) }, counts: { unread: 0 } });
    if (u.pathname === '/api/dm/unread') return json(200, { unread: 0 });
    return json(404, {});
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function eventually(fn, ms = 6000, what = 'condition') {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await pause(50); }
    throw new Error(`Timed out: ${what}`);
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-chat-app-')) });
    try {
        const ctx = await browser.newContext();
        // On another site: Chat's app in the panel, and the token reaches it.
        const p = await h.openPage(browser, ctx, { width: 390, height: 780 });
        await p.goto(base, { maxMs: 6000 });
        const src = await eventually(() => p.evaluate("(() => { const f = document.querySelector('.ovdk-chatapp iframe'); return f && f.src; })()"), 6000, 'the frame');
        assert.strictEqual(src, `http://localhost:${port}/embed/app?path=%2F`);
        {   // A conversation remembered on the account from long ago is not opened (the owner, 01-01), and it is forgotten.
            remembered = '42';
            const ctx2 = await browser.newContext();
            const p2 = await h.openPage(browser, ctx2, { width: 390, height: 780 });
            await p2.goto(base, { maxMs: 6000 });
            const src2 = await eventually(() => p2.evaluate("(() => { const f = document.querySelector('.ovdk-chatapp iframe'); return f && f.src; })()"), 6000, 'the frame (remembered)');
            assert.strictEqual(src2, `http://localhost:${port}/embed/app?path=%2F`, "Chat's start, not the old conversation");
            // "Message @name" from the search asks for one conversation: that one opens, in the frame that is there.
            const ran = await p2.evaluate(`(async () => { const P = (window.OVSearchProviders || []).find((x) => x.id === 'chat'); const key = Object.keys(P).find((k) => typeof P[k] === 'function' && k !== 'when'); const rows = await P[key]('@velvet', { token: 't' }); const row = (rows || []).find((r) => /^Message @velvet/.test(r.title)); if (!row) return JSON.stringify(rows); await row.run(); return 'ran'; })()`);
            assert.strictEqual(ran, 'ran', `the row "Message @velvet" runs (${ran})`);
            await eventually(async () => (await p2.evaluate("document.querySelector('.ovdk-chatapp iframe').src")) === `http://localhost:${port}/embed/app?path=%2Fmessages%2F77`, 6000, 'the conversation asked for');
            remembered = null;
        }
        await eventually(() => got.length > 0, 6000, 'the token');
        assert.deepStrictEqual(got[0].origin, `http://127.0.0.1:${port}`, 'the token came from the site');
        assert.strictEqual(got[0].token, 'person-token');
        await eventually(() => p.evaluate("!!document.querySelector('.ovdk-chatapp.is-ready')"), 6000, 'ready');
        const fill = await p.evaluate("(() => { const f = document.querySelector('.ovdk-chatapp iframe').getBoundingClientRect(); return [Math.round(f.width), Math.round(f.height)]; })()");
        assert.ok(fill[0] >= 380 && fill[1] >= 600, `the frame fills the panel: ${fill}`);
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovdk-seg').length"), 0, 'no list of conversations under it');
        console.log('dock-chat-app-chrome: on another site the Chat panel is OpenVibe.Chat itself, signed in with the token');

        // A browser that keeps no sign-in in a frame: the list, as before.
        keeps = false;
        const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        await q.goto(base, { maxMs: 6000 });
        await eventually(() => q.evaluate("!document.querySelector('.ovdk-chatapp') && document.querySelectorAll('.ovdk-seg').length === 4"), 8000, 'the list');
        console.log('dock-chat-app-chrome: a frame that keeps no sign-in gives way to the list');

        // 12-31 (the twin of ov-chat-embed.js's 12-22 rule): the sign-in step's hello is not Chat's own page. A sign-in that
        // never finishes leaves the wait while it may still finish, then gives way to the list at the 12-second deadline.
        stuck = true;
        const s = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        const s0 = Date.now();
        await s.goto(base, { maxMs: 6000 });
        await eventually(() => s.evaluate("!!document.querySelector('.ovdk-chatapp iframe')"), 6000, 'the frame (stuck sign-in)');
        await pause(2000);
        assert.deepStrictEqual(await s.evaluate("[!!document.querySelector('.ovdk-chatapp'), !!document.querySelector('.ovdk-chatapp.is-ready')]"),
            [true, false], 'the sign-in step is not shown as the chat');
        await eventually(() => s.evaluate("!document.querySelector('.ovdk-chatapp') && document.querySelectorAll('.ovdk-seg').length === 4"), 16000, 'the list after a stuck sign-in');
        assert.ok(Date.now() - s0 >= 11000, 'not before the deadline');
        stuck = false;
        console.log('dock-chat-app-chrome: a sign-in step that never opens the room gives way to the list at the deadline');

        // The menu left Chat (another place, or the menu closed) while the sign-in step still ran: its frame is gone and can
        // never answer, so the deadline passing then is not "Chat does not answer". Chat back: Chat's app again, not the
        // list for the rest of the page.
        stuck = true; keeps = true;
        const l = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        const given = stuckTokens;
        await l.goto(`${base}?clock`, { maxMs: 6000 });
        await eventually(() => stuckTokens > given, 6000, 'the sign-in step has the token');
        await l.evaluate("window.m.show('code')");
        await eventually(() => l.evaluate("!document.querySelector('.ovdk-chatapp')"), 6000, 'Chat left');
        await l.evaluate('window.__tick()');   // the 12 seconds pass while Chat is not shown
        stuck = false;
        await l.evaluate("window.m.show('chats')");
        await eventually(() => l.evaluate("!!document.querySelector('.ovdk-chatapp.is-ready') || document.querySelectorAll('.ovdk-seg').length === 4"), 8000, 'Chat back');
        assert.deepStrictEqual(await l.evaluate("[!!document.querySelector('.ovdk-chatapp.is-ready'), document.querySelectorAll('.ovdk-seg').length]"),
            [true, 0], 'Chat back is Chat\'s app, not the list');
        console.log('dock-chat-app-chrome: a deadline that passes after Chat was left does not take Chat\'s app away');

        // A site whose CSP refuses Chat's frame: the list at once (the browser says so), not after the 12-second wait.
        keeps = true;
        const c = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        const t0 = Date.now();
        await c.goto(`${base}csp`, { maxMs: 6000 });
        await eventually(() => c.evaluate("!document.querySelector('.ovdk-chatapp') && document.querySelectorAll('.ovdk-seg').length === 4"), 5000, 'the list on a refusing site');
        assert.ok(Date.now() - t0 < 6000, 'well before the 12-second wait');
        console.log('dock-chat-app-chrome: a site whose CSP refuses the frame shows the list at once');

        // On OpenVibe.Chat itself (the same origin): the list; the site is the app.
        keeps = true;
        const r = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        await r.goto(`${base}same`, { maxMs: 6000 });
        await eventually(() => r.evaluate("document.querySelectorAll('.ovdk-seg').length === 4"), 6000, 'the list on Chat itself');
        assert.strictEqual(await r.evaluate("!!document.querySelector('.ovdk-chatapp')"), false);
        console.log('dock-chat-app-chrome: on OpenVibe.Chat itself the panel keeps the list');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
