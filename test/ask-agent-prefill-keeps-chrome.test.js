'use strict';
const serveCss = require('./helpers/serve-css');
// Ask your agent, filled in and unsent, keeps who it named (plan card 122). A page's agent button that asks first
// (data-ov-agent-who="codes" data-ov-agent-approve="first", through OVAgent.spawn → OpenVibeSearch.ask → askAgent)
// fills the question into Vibe's box without sending it. The agent and the page it was asked on must go with the
// person's send. In a real headless Chrome at 390 and 1280 px, signed in, against a stand-in Frame, starting with a cold menu:
//   • the box holds the words, nothing is sent, and Codes is shown as who answers (its row, its hello);
//   • the send's POST /runs names Codes and the page (site, url, title, kind);
//   • pressed again while that session is open, the words wait in a new session, and its send names Codes again (not a
//     message to the open one);
//   • a send that fails puts the words back with their choice: the retry still names Codes and the page;
//   • two asks at once: the later words and the later agent win;
//   • the next new session the person starts on their own names nobody: the choice was for one send.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ask-agent-prefill-keeps-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const FRAME = { nav: [{ id: 'live', name: 'Live', url: 'https://openvibe.live/', icon: 'live', group: 'play' }], groups: [{ id: 'play', name: 'Play' }], soon: [], footer: {} };
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Night streams in Lisbon</title><link rel="icon" href="data:,">
<script>
  window.__spawns = 0; document.addEventListener('ov-agent:spawned', () => window.__spawns++);
  window.__tabs = []; window.open = (url) => window.__tabs.push(url);
  window.__calls = []; window.__fail = 0; window.__n = 0;
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b), headers: new Headers({ 'content-type': 'application/json' }) });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u); const m = (o && o.method) || 'GET'; window.__calls.push({ u: s, m, body: o && o.body });
    if (s.startsWith('https://openvibe.network/api/frame?')) return J(${JSON.stringify(FRAME)});
    if (s === 'https://openvibe.network/api/frame/actor/faces') return J({ agents: [] });
    if (s.startsWith('https://openvibe.network/api/frame/actor')) return J({ id: 'act_1', name: 'Juniper', enabled: true, status: 'idle', now: {}, asks: [] });
    if (s === 'https://openvibe.network/api/frame/runs' && m === 'POST') {
      if (window.__fail > 0) { window.__fail--; return J({ error: 'Try again' }, false, 500); }
      window.__n++; return J({ id: 'run_' + window.__n, ref: 'codes:tsk_' + window.__n, status: 'running', title: 'Article' }, true, 201);
    }
    if (s.startsWith('https://openvibe.network/api/frame/runs') && m === 'GET' && !/\\/runs\\/[^?]/.test(s)) return J({ runs: [], next: null });
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<main><h1>Night streams in Lisbon</h1><p>An article about walking the city at night.</p>
<button id="ask" type="button" data-ov-agent="Ask Codes" data-ov-agent-task="Make a map of this walk" data-ov-agent-who="codes" data-ov-agent-approve="first"></button></main>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} OpenVibeNavbar.init({ service: 'site', user: { id: 'u1', username: 'ada', display_name: 'Ada' }, token: 'tok-1', countViews: false, notifications: false }); });</script>
</body></html>`;

let holdMenu = null, failMenu = false;
const server = http.createServer(async (req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (m[1] === 'search.js') {
            if (failMenu) { res.writeHead(503); return res.end(); }
            await holdMenu;
        }
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ask-prefill-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(60); } };
    // A thing that must not happen is watched for the whole window, not checked once after a guessed sleep.
    const holds = async (p, expr, what, ms) => { const end = Date.now() + ms; for (;;) { assert.ok(await p.evaluate(expr), what); if (Date.now() >= end) return; await wait(60); } };
    const POSTS = `window.__calls.filter((c) => c.u === 'https://openvibe.network/api/frame/runs' && c.m === 'POST')`;
    const posts = (p) => p.evaluate(`${POSTS}.map((c) => JSON.parse(c.body || '{}'))`);
    const messages = (p) => p.evaluate(`window.__calls.filter((c) => c.m === 'POST' && /\\/runs\\/[^/]+\\/messages/.test(c.u)).length`);
    const box = `document.querySelector('.ovs.is-open .ovs-door-host .ovse-compose textarea')`;
    const boxHas = (p, words, what) => until(p, `(() => { const t = ${box}; return !!t && t.value.startsWith(${JSON.stringify(words)}); })()`, what);
    const load = async (p) => {
        await p.goto(`${base}/`, { maxMs: 8000 });
        await until(p, `!!(window.OpenVibeDock && window.OpenVibeDock.mountInto) && !!window.OVAgent && !window.OVAgent._stub && document.getElementById('ask').hasAttribute('data-ov-agent-drawn')`, 'the Dock and the agent button');
        assert.strictEqual(await p.evaluate('!!window.OpenVibeSearch'), false, 'first use, no menu yet');
    };
    const press = async (p) => {
        await until(p, `document.getElementById('ask').getAttribute('aria-busy') !== 'true'`, 'the button ready again');
        await p.evaluate(`document.getElementById('ask').click(), 1`);
        await boxHas(p, 'Make a map of this walk', 'the question in Vibe\'s box');
    };
    const send = (p) => p.evaluate(`(() => { const t = ${box}; const f = t.closest('form'); if (f && f.requestSubmit) f.requestSubmit(); else t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return 1; })()`);
    const sendNth = async (p, n) => { await send(p); await until(p, `${POSTS}.length >= ${n}`, `send ${n}`); return (await posts(p))[n - 1]; };
    const namesPage = (run, width, what) => {
        assert.strictEqual(run.agent, 'codes', `${width}: ${what}: Codes answers`);
        assert.ok(run.context, `${width}: ${what}: the page goes with it`);
        assert.strictEqual(run.context.kind, 'page', `${width}: ${what}: asked on a page`);
        assert.strictEqual(run.context.title, 'Night streams in Lisbon', `${width}: ${what}: its title`);
        assert.strictEqual(run.context.site, '127.0.0.1', `${width}: ${what}: its site`);
        assert.ok(String(run.context.url).startsWith(base), `${width}: ${what}: its address`);
        assert.match(run.text, /^Make a map of this walk/, `${width}: ${what}: the words`);
    };
    try {
        for (const width of [390, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await load(p);

            // The button fills the box, unsent, with Codes shown as who answers.
            let release;
            holdMenu = new Promise((ok) => { release = ok; });
            try {
                await p.evaluate("document.getElementById('ask').click(), 1");
                await until(p, "getComputedStyle(document.getElementById('ask')).cursor === 'progress' || window.__tabs.length", 'visible loading state');
                await holds(p, "getComputedStyle(document.getElementById('ask')).cursor === 'progress' && document.getElementById('ask').getAttribute('aria-busy') === 'true' && !window.__tabs.length", 'busy here while the menu is held', 1000);
                await p.evaluate("document.getElementById('ask').click(), 1");
            } finally { release(); holdMenu = null; }
            await boxHas(p, 'Make a map of this walk', 'the first press opens Vibe here');
            assert.deepStrictEqual(await p.evaluate('window.__tabs'), [], 'no new tab');
            assert.strictEqual(await p.evaluate('window.__spawns'), 1, 'a second press while busy does not ask twice');
            await holds(p, `${POSTS}.length === 0`, `${width}: the question waits: nothing is sent`, 300);
            assert.ok(await p.evaluate(`!!document.querySelector('.ovs-door-host .ovse-hello-face.is-code')`), `${width}: the hello is Codes'`);
            assert.ok(await p.evaluate(`document.querySelector('.ovs-door-host .ovse-codes').classList.contains('is-on')`), `${width}: Codes' row is marked`);
            assert.strictEqual(await p.evaluate(`JSON.parse(localStorage.getItem('ov:composer:run') || '{}').agent`), undefined, `${width}: the person's own kept choice is not changed`);
            assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), width, `${width}: nothing wider than the page`);
            namesPage(await sendNth(p, 1), width, 'the first send');

            // Pressed again while that session is open: a new session, sent to Codes, not a message to the open one.
            await until(p, `!(${box}) || !${box}.value`, 'the box emptied by the send');
            await press(p);
            namesPage(await sendNth(p, 2), width, 'the second press');
            assert.strictEqual(await messages(p), 0, `${width}: not a message to the open session`);

            // A send that fails: the words come back with their choice, and the retry names Codes and the page.
            await p.evaluate('window.__fail = 1');
            await press(p);
            await send(p);
            await until(p, `${POSTS}.length >= 3 && window.__fail === 0`, 'the failed send');
            await boxHas(p, 'Make a map of this walk', 'the words back in the box');
            assert.ok(await p.evaluate(`document.querySelector('.ovs-door-host .ovse-codes').classList.contains('is-on')`), `${width}: Codes is still who answers`);
            namesPage(await sendNth(p, 4), width, 'the retry');

            // Two asks at once: the later words and agent win.
            await p.evaluate(`(() => { const c = { site: 'x.test', url: 'https://x.test/a', title: 'A', kind: 'page' };
                OpenVibeSearch.ask('First question', { agent: 'codes', context: c, prefill: true });
                OpenVibeSearch.ask('Second question', { agent: 'actor', context: c, prefill: true }); return 1; })()`);
            await boxHas(p, 'Second question', 'the later words in the box');
            await holds(p, `(() => { const t = ${box}; return !!t && t.value === 'Second question'; })()`, `${width}: the earlier words do not come back over the later ones`, 400);
            const both = await sendNth(p, 5);
            assert.deepStrictEqual([both.agent, both.text, both.context && both.context.url], ['actor', 'Second question', 'https://x.test/a'], `${width}: the later ask is sent`);

            // The person's own next new session: the choice was for one send.
            await p.evaluate(`OpenVibeSearch.ask('My own question', { prefill: true }), 1`);
            await boxHas(p, 'My own question', 'the person\'s words');
            await p.evaluate(`OpenVibeSearch.ask('Draw a cat', { agent: 'codes', prefill: true }), 1`);
            await boxHas(p, 'Draw a cat', 'a fresh blank');
            await p.evaluate(`(() => { const b = [...document.querySelectorAll('.ovs-door-host .ovse-actor-who')].find((x) => x.closest('.ovse-actor:not(.ovse-codes)')); b.click(); return 1; })()`);
            await until(p, `JSON.parse(localStorage.getItem('ov:composer:run') || '{}').agent === 'actor'`, 'the person picks their Actor');
            await until(p, `!!(${box})`, 'the box after the pick');
            await p.evaluate(`(() => { const t = ${box}; t.value = 'Plan my week'; t.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
            const own = await sendNth(p, 6);
            assert.deepStrictEqual([own.agent, own.context && own.context.kind], ['actor', undefined], `${width}: the person's pick, and no page context left over`);
        }
        // A failed download is different from an unopened menu: keep the no-menu fallback.
        failMenu = true;
        const failed = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await load(failed);
        await failed.evaluate("document.getElementById('ask').click(), 1");
        await until(failed, "window.__tabs.length === 1 && !document.getElementById('ask').hasAttribute('aria-busy')", 'failed menu falls back once');
        assert.match(await failed.evaluate('window.__tabs[0]'), /^https:\/\/openvibe\.chat\/vibe\?ask=Make%20a%20map/);
        console.log('ask-agent-prefill-keeps-chrome: a button\'s unsent question keeps the agent and page it named, in a new session, after a failed send, and the later of two asks; the person\'s own pick takes over (390, 1280 px)');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
