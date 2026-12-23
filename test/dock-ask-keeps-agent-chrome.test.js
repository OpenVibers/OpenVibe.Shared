'use strict';
const serveCss = require('./helpers/serve-css');
// Ask your agent keeps the agent you picked (plan card 122). A page's "Ask your agent" (a [data-ov-ask] button, which
// goes through OpenVibeDock.ask) fills the question into Vibe's box, unsent. It must not switch who answers back to the
// default. In a real headless Chrome at 390 and 1280 px, signed in, against a stand-in Frame:
//   • the person picks Codes in the menu's Vibe and closes the menu;
//   • the page's Ask button opens Vibe with its words in the box, Codes still chosen (its hello, its row marked), and
//     nothing is sent;
//   • the person sends, and the Frame's POST /runs names Codes;
//   • picking your Actor works the same way, so the kept choice is the person's, not a fixed one;
//   • with nothing picked, the default (Auto) stays: no agent is named.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('dock-ask-keeps-agent-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const QUESTION = 'About this article: Night streams in Lisbon. What is it about?';
const FRAME = { nav: [{ id: 'live', name: 'Live', url: 'https://openvibe.live/', icon: 'live', group: 'play' }], groups: [{ id: 'play', name: 'Play' }], soon: [], footer: {} };
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Article</title><link rel="icon" href="data:,">
<script>
  window.__calls = [];
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b, text: async () => JSON.stringify(b), headers: new Headers({ 'content-type': 'application/json' }) });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u); window.__calls.push({ u: s, m: (o && o.method) || 'GET', body: o && o.body });
    if (s.startsWith('https://openvibe.network/api/frame?')) return J(${JSON.stringify(FRAME)});
    if (s === 'https://openvibe.network/api/frame/actor/faces') return J({ agents: [] });
    if (s.startsWith('https://openvibe.network/api/frame/actor')) return J({ id: 'act_1', name: 'Juniper', enabled: true, status: 'idle', now: {}, asks: [] });
    if (s.startsWith('https://openvibe.network/api/frame/runs') && (!o || !o.method || o.method === 'GET')) return J({ runs: [], next: null });
    if (s === 'https://openvibe.network/api/frame/runs') return J({ id: 'run_1', ref: 'actor:tsk_1', status: 'running', title: 'Article' }, true, 201);
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<main><h1>Night streams in Lisbon</h1><button id="ask" type="button" data-ov-ask="${QUESTION}">Ask your agent</button></main>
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
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ask-keeps-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(60); } };
    const posted = (p) => p.evaluate(`window.__calls.filter((c) => c.u === 'https://openvibe.network/api/frame/runs' && c.m === 'POST').map((c) => JSON.parse(c.body || '{}'))`);
    const box = `document.querySelector('.ovs.is-open .ovs-door-host .ovse-compose textarea')`;
    const load = async (p) => {
        await p.goto(`${base}/`, { maxMs: 8000 });
        await until(p, `!!(window.OpenVibeDock && window.OpenVibeDock.mountInto)`, 'the Dock beside the navbar');
    };
    // The person opens the menu's Vibe and taps an agent's row (Codes, or your Actor), then closes the menu.
    const pick = async (p, slot, what) => {
        await p.evaluate(`(document.getElementById('openvibe-burger') || document.getElementById('openvibe-search-btn')).click(), 1`);
        await until(p, `!!document.querySelector('.ovs.is-open .ovs-input')`, 'the menu opened');
        await p.evaluate(`OpenVibeSearch.door('vibe'), 1`);
        await until(p, `(() => { const b = document.querySelector('.ovs-door-host ${slot} .ovse-actor-who'); return !!b && !b.closest('[hidden]'); })()`, `${what}'s row in Vibe`);
        await p.evaluate(`document.querySelector('.ovs-door-host ${slot} .ovse-actor-who').click(), 1`);
        await until(p, `(() => { const k = JSON.parse(localStorage.getItem('ov:composer:run') || '{}'); return k.agent; })()`, `${what} kept as the choice`);
        await p.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), 1`);
        await until(p, `!document.querySelector('.ovs.is-open')`, 'the menu closed');
    };
    // The page's Ask button: Vibe opens with its words in the box, focused, unsent.
    const askFromPage = async (p) => {
        await p.evaluate(`document.getElementById('ask').click(), 1`);
        await until(p, `(() => { const t = ${box}; return !!t && t.value === ${JSON.stringify(QUESTION)}; })()`, 'the question in Vibe\'s box');
        await wait(300);
        assert.strictEqual((await posted(p)).length, 0, 'the question waits: nothing is sent');
    };
    const send = (p) => p.evaluate(`(() => { const t = ${box}; const f = t.closest('form'); if (f && f.requestSubmit) f.requestSubmit(); else t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return 1; })()`);
    const sent = async (p) => { await send(p); await until(p, `window.__calls.some((c) => c.u === 'https://openvibe.network/api/frame/runs' && c.m === 'POST')`, 'the question sent'); return (await posted(p))[0]; };
    try {
        for (const width of [390, 1280]) {
            // Codes picked: the page's question keeps Codes.
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await load(p);
            await pick(p, '.ovse-codes', 'Codes');
            await askFromPage(p);
            assert.strictEqual(await p.evaluate(`JSON.parse(localStorage.getItem('ov:composer:run') || '{}').agent`), 'codes', `${width}: the kept choice is still Codes`);
            assert.ok(await p.evaluate(`!!document.querySelector('.ovs-door-host .ovse-hello-face.is-code')`), `${width}: the hello is Codes', not the default's`);
            assert.ok(await p.evaluate(`document.querySelector('.ovs-door-host .ovse-codes').classList.contains('is-on')`), `${width}: Codes' row stays marked`);
            assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), width, `${width}: nothing wider than the page`);
            const run = await sent(p);
            assert.strictEqual(run.agent, 'codes', `${width}: Codes answers the page's question`);
            assert.match(JSON.stringify(run), /Night streams in Lisbon/);

            // Your Actor picked: the same, so the kept choice is the person's own.
            const a = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await load(a);
            await pick(a, '.ovse-actor:not(.ovse-codes)', 'your Actor');
            await askFromPage(a);
            assert.ok(await a.evaluate(`document.querySelector('.ovs-door-host .ovse-actor:not(.ovse-codes)').classList.contains('is-on')`), `${width}: your Actor's row stays marked`);
            assert.strictEqual((await sent(a)).agent, 'actor', `${width}: your Actor answers the page's question`);

            // Nothing picked: the default (Auto) names no agent.
            const d = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await load(d);
            await askFromPage(d);
            assert.strictEqual((await sent(d)).agent, undefined, `${width}: with no pick, Auto chooses`);
        }
        console.log('dock-ask-keeps-agent-chrome: a page\'s Ask fills Vibe\'s box unsent and keeps the picked agent (Codes, your Actor) at 390 and 1280 px; with no pick, Auto');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
