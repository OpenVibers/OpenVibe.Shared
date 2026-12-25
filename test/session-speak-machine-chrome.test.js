'use strict';
const serveCss = require('./helpers/serve-css');
// Read aloud on the person's own computer, in a session's Read aloud sheet (plan 141), over a local Frame:
//   • a page that does not turn it on never asks and never offers it;
//   • turned on (speakMachine: true), "My computer · free" is offered once the computer says it can read, finger-sized,
//     at 390 and 1280 px with nothing off the screen; a computer that says no is not offered;
//   • chosen, it lists the computer's voices, and Try it asks the Frame's /speech/machine as the person, never /speech.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');

const root = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('session-speak-machine-chrome: skipped'); process.exit(0); }

const run = { ref: 'actor:tsk_1', kind: 'chat', title: 'Ship it', status: 'done', created_at: new Date().toISOString(), agent: { id: 'actor', name: 'Actor' } };
let machineSays = { ok: true, name: 'Gaming PC', voices: [{ id: 'piper:amy', name: 'Amy', line: 'Piper, American' }] };
const asked = [];
const page = (on) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#0b0f17;color:#e8ecf3;font:15px system-ui}#host{position:fixed;inset:0}</style>
<script>
const fake = { getVoices: () => [{ name: 'Test Voice (en-US)', lang: 'en-US', localService: true }], speak(u) { setTimeout(() => u.onend && u.onend(), 50); }, cancel() {} };
Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
window.SpeechSynthesisUtterance = function (t) { this.text = t; };
localStorage.setItem('ov:speak', JSON.stringify({ on: true, engine: 'device', rate: 1 }));
</script>
<script src="/ov-session.js"></script></head><body><div id="host"></div>
<script>window.__s = OpenVibeSession.mount(document.getElementById('host'), { base: location.origin + '/api/frame', token: 'signed-in-test', sibling: (f) => '/' + f, actor: true, title: 'Vibe', speakMachine: ${on} }); window.__s.open('actor:tsk_1');</script></body></html>`;
const json = (res, s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x'); const p = u.pathname;
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.searchParams.get('m') === '1')); }
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) {
        res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(root, p.slice(1))));
    }
    if (p.startsWith('/api/frame/speech')) {
        let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
            asked.push({ method: req.method, path: p, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
            if (p === '/api/frame/speech/machine' && req.method === 'GET') return json(res, 200, machineSays);
            res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(Buffer.from('not-really-mp3'));
        });
        return undefined;
    }
    if (p === '/api/frame/run-options') return json(res, 200, { agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }], places: [{ kind: 'auto', name: 'Auto' }] });
    if (p === '/api/frame/choices') return json(res, 200, { groups: [] });
    if (p === '/api/frame/runs') return json(res, 200, { runs: [run], partial: [] });
    if (p === '/api/frame/actor') return json(res, 200, { id: 'agt_1', name: 'Juniper', status: 'idle', now: { cost_today: 0 } });
    const m = /^\/api\/frame\/runs\/([^/]+)(\/.*)?$/.exec(p);
    if (m && !m[2]) return json(res, 200, run);
    if (m && m[2] === '/steps') return json(res, 200, { steps: [], next: null });
    return json(res, 404, {});
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expr, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); }
const tabs = "[...document.querySelectorAll('.ovse-speaksheet .ovse-yai-sec')].find((x) => /Voice from/.test(x.textContent)).querySelectorAll('.ovse-use-tab')";
async function openSheet(p, url) {
    await p.goto(url, { maxMs: 8000 });
    await until(p, "(() => { const b = document.querySelector('.ovse-speak'); return b && !b.hidden; })()");
    await p.evaluate("document.querySelector('.ovse-speak').click()");
    await until(p, "!!document.querySelector('.ovse-speaksheet .ovse-switch')");
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-speak-m-')) });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 390, height: 844 });
        const errors = []; p.on('pageerror', (e) => errors.push(e.message));

        // Not turned on by the page: never asked, never offered.
        await openSheet(p, base);
        await pause(500);
        assert.deepStrictEqual(await p.evaluate(`[...${tabs}].map((t) => t.textContent)`), ['This device · free', 'OpenVibe voices'], 'not offered');
        assert.deepStrictEqual(asked, [], 'and nothing asked');

        // Turned on, and the computer says no: still not offered.
        machineSays = { ok: false };
        await openSheet(p, `${base}?m=1`);
        const end = Date.now() + 4000; while (!asked.length && Date.now() < end) await pause(50);
        assert.deepStrictEqual([asked[0].method, asked[0].path, asked[0].auth], ['GET', '/api/frame/speech/machine', 'Bearer signed-in-test'], 'asked of the Frame as the person');
        await pause(300);
        assert.strictEqual(await p.evaluate(`${tabs}.length`), 2, 'a computer that says no is not offered');

        // It says yes: offered, finger-sized, its voices listed; Try it reads on the computer, never the paid voices.
        machineSays = { ok: true, name: 'Gaming PC', voices: [{ id: 'piper:amy', name: 'Amy', line: 'Piper, American' }] };
        asked.length = 0;
        await openSheet(p, `${base}?m=1`);
        await until(p, `[...${tabs}].some((t) => t.textContent === 'My computer · free')`);
        assert.ok(await p.evaluate(`[...${tabs}].every((t) => t.getBoundingClientRect().height >= 44)`), 'each choice is a 44 px target');
        await p.evaluate(`[...${tabs}].find((t) => t.textContent === 'My computer · free').click()`);
        await until(p, "JSON.parse(localStorage.getItem('ov:speak')).engine === 'machine'");
        await until(p, "[...document.querySelectorAll('.ovse-speaksheet .ovse-use-row b')].some((b) => b.textContent === 'Amy')");
        assert.match(await p.evaluate("document.querySelector('.ovse-speaksheet .ovse-speak-note').textContent"), /Gaming PC reads them: free/);
        assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), 390, 'nothing off the screen at 390 px');
        await p.evaluate("[...document.querySelectorAll('.ovse-speaksheet button')].find((b) => /Try it/.test(b.textContent)).click()");
        const end2 = Date.now() + 4000; while (!asked.some((a) => a.method === 'POST') && Date.now() < end2) await pause(50);
        const posts = asked.filter((a) => a.method === 'POST');
        assert.deepStrictEqual(posts, [{ method: 'POST', path: '/api/frame/speech/machine', auth: 'Bearer signed-in-test', body: { text: 'This is how answers will sound.', voice: '', speed: 1 } }], 'the computer reads it, never /speech');

        // 1280 px: still offered, nothing off the screen.
        const wide = await h.openPage(browser, ctx, { width: 1280, height: 800 });
        wide.on('pageerror', (e) => errors.push(e.message));
        await openSheet(wide, `${base}?m=1`);
        await until(wide, `[...${tabs}].some((t) => t.textContent === 'My computer · free')`);
        assert.strictEqual(await wide.evaluate('document.documentElement.scrollWidth'), 1280, 'nothing off the screen at 1280 px');
        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('session-speak-machine-chrome: off unless the page turns it on; offered only on the computer\'s yes; its voices; Try it reads on the computer, never /speech');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
