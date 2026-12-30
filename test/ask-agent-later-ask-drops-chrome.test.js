'use strict';
const serveCss = require('./helpers/serve-css');
// Ask your agent (plan card 122): a page's button that asks first holds who it named and the page it was asked on for
// the person's send. A later ask that names nobody (the Dock's "Ask your agent", OpenVibeSearch.prefill, or
// OpenVibeSearch.ask without an agent) puts other words in the box: they must not go to the button's agent with the
// button's page. In a real headless Chrome at 390 px, signed in, against a stand-in Frame:
//   • the button's question waits with Codes named; the Dock's ask then fills the box with a chat's words: Codes is no
//     longer shown, and the send names no agent and no page;
//   • the same after OpenVibeSearch.ask(words, { prefill: true }) with no agent.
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

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ask-later-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(60); } };
    const POSTS = `window.__calls.filter((c) => c.u === 'https://openvibe.network/api/frame/runs' && c.m === 'POST')`;
    const posts = (p) => p.evaluate(`${POSTS}.map((c) => JSON.parse(c.body || '{}'))`);
    const messages = (p) => p.evaluate(`window.__calls.filter((c) => c.m === 'POST' && /\\/runs\\/[^/]+\\/messages/.test(c.u)).length`);
    const box = `document.querySelector('.ovs.is-open .ovs-door-host .ovse-compose textarea')`;
    const boxHas = (p, words, what) => until(p, `(() => { const t = ${box}; return !!t && t.value.startsWith(${JSON.stringify(words)}); })()`, what);
    const load = async (p) => {
        await p.goto(`${base}/`, { maxMs: 8000 });
        await until(p, `!!(window.OpenVibeDock && window.OpenVibeDock.mountInto) && !!window.OVAgent && !window.OVAgent._stub && document.getElementById('ask').hasAttribute('data-ov-agent-drawn')`, 'the Dock and the agent button');
        // The person has opened the menu once on this page (search.js is loaded on first use), then closed it.
        await p.evaluate(`(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn')).click(), 1`);
        await until(p, `!!document.querySelector('.ovs.is-open .ovs-input') && !!window.OpenVibeSearch`, 'the menu opened');
        await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1`);
        await until(p, `!document.querySelector('.ovs.is-open')`, 'the menu closed');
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
        const width = 390;
        const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
        await load(p);
        const codesOn = () => p.evaluate(`(() => { const c = document.querySelector('.ovs-door-host .ovse-codes'); return !!c && c.classList.contains('is-on'); })()`);

        // The button's question waits, Codes named; then the Dock's ask puts a chat's words in the box.
        await press(p);
        assert.ok(await codesOn(), 'the button names Codes');
        await p.evaluate(`OpenVibeDock.ask({ text: 'Summarise my chat with Bo' }), 1`);
        await boxHas(p, 'Summarise my chat with Bo', 'the Dock\'s words in the box');
        await until(p, `(() => { const c = document.querySelector('.ovs-door-host .ovse-codes'); return !!c && !c.classList.contains('is-on'); })()`, 'Codes no longer shown as who answers');
        const dock = await sendNth(p, 1);
        assert.deepStrictEqual([dock.text, dock.agent, dock.context], ['Summarise my chat with Bo', undefined, undefined], 'the Dock\'s words go to the person\'s own pick, without the button\'s page');

        // The same with an ask that names nobody.
        await until(p, `!(${box}) || !${box}.value`, 'the box emptied by the send');
        await press(p);
        assert.ok(await codesOn(), 'the button names Codes again');
        await p.evaluate(`OpenVibeSearch.ask('Plan my week', { prefill: true }), 1`);
        await boxHas(p, 'Plan my week', 'the later words in the box');
        const own = await sendNth(p, 2);
        assert.deepStrictEqual([own.text, own.agent, own.context], ['Plan my week', undefined, undefined], 'an ask that names nobody does not inherit the button\'s agent and page');
        console.log('ask-agent-later-ask-drops-chrome: a later ask that names nobody drops the button\'s held agent and page (390 px)');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
