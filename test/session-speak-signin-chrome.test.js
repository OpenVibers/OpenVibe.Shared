'use strict';
const serveCss = require('./helpers/serve-css');
// Read aloud in a session keeps an answer as the person it arrived for (review of #1482): the session queues a fresh
// answer only once ov-speak.js has loaded, so an account switched while it loads used to have A's answer stamped as B's
// and POSTed to /speech with B's token (B's bill). Over a local Frame at 390 px, with OpenVibe voices on and ov-speak.js
// held back by the server:
//   • turned on, A's answer finishes while ov-speak.js loads, B signs in, ov-speak.js arrives: nothing is sent to /speech, as
//     either person, and the person is told the sign-in changed;
//   • B's own answer after that is read as B.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');

const root = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('session-speak-signin-chrome: skipped'); process.exit(0); }

const tok = (sub) => `x.${Buffer.from(JSON.stringify({ subject_id: sub, sub: 7 })).toString('base64url')}.y`;
const A = tok('usr_01HZZZZZZZZZZZZZZZZZZZZZZA'), B = tok('usr_01HZZZZZZZZZZZZZZZZZZZZZZB');
const run = { ref: 'actor:tsk_1', kind: 'chat', title: 'Ship it', status: 'running', created_at: new Date().toISOString(), agent: { id: 'actor', name: 'Actor' } };
const steps = [
    { seq: 1, kind: 'message', from: 'person', text: 'Is the build green?' },
    { seq: 2, kind: 'message', from: 'agent', text: 'An old answer that stays silent.' },
];
let stream = null, speakHeld = null;
const speechAsked = [];
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#0b0f17;color:#e8ecf3;font:15px system-ui}#host{position:fixed;inset:0}</style>
<script>
window.__tok = ${JSON.stringify(A)};
window.Audio = function () { this.play = () => Promise.resolve(); this.pause = () => {}; setTimeout(() => this.onended && this.onended(), 0); };
localStorage.setItem('ov:speak', JSON.stringify({ on: false, engine: 'openvibe', rate: 1 }));
</script>
<script src="/ov-session.js"></script></head><body><div id="host"></div>
<script>window.__s = OpenVibeSession.mount(document.getElementById('host'), { base: location.origin + '/api/frame', token: () => window.__tok, sibling: (f) => '/' + f, actor: true, title: 'Vibe' }); window.__s.open('actor:tsk_1');</script></body></html>`;
const json = (res, s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const sendFile = (res, p) => {
    res.writeHead(200, { 'content-type': p.endsWith('.css') ? 'text/css' : 'application/javascript; charset=utf-8' });
    res.end(fs.readFileSync(path.join(root, p.slice(1))));
};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x'); const p = u.pathname;
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    // ov-speak.js is held until the test lets it go: the answer finishes, and the account switches, while it loads.
    if (p === '/ov-speak.js') { speakHeld = () => sendFile(res, p); return undefined; }
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) return sendFile(res, p);
    if (p === '/api/frame/speech' && req.method === 'POST') {
        let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => { speechAsked.push({ auth: req.headers.authorization, text: JSON.parse(raw).text }); res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(Buffer.from('not-really-mp3')); });
        return undefined;
    }
    if (p === '/api/frame/run-options') return json(res, 200, { agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }], places: [{ kind: 'auto', name: 'Auto' }] });
    if (p === '/api/frame/choices') return json(res, 200, { groups: [] });
    if (p === '/api/frame/runs') return json(res, 200, { runs: [run], partial: [] });
    if (p === '/api/frame/actor') return json(res, 200, { id: 'agt_1', name: 'Juniper', status: 'idle', now: { cost_today: 0 } });
    if (p === '/api/frame/resources') return json(res, 404, {});
    const m = /^\/api\/frame\/runs\/([^/]+)(\/.*)?$/.exec(p);
    if (m) {
        if (!m[2]) return json(res, 200, run);
        if (m[2] === '/steps') return json(res, 200, { steps, next: null });
        if (m[2] === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write(': open\n\n'); stream = res; return undefined; }
    }
    return json(res, 404, {});
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expr, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(50); } throw new Error(`Timed out: ${expr}`); }
async function serverSide(test, what, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return; await pause(50); } throw new Error(`Timed out: ${what}`); }
const step = (seq, text) => stream.write(`id: ${seq}\nevent: step\ndata: ${JSON.stringify({ step: { seq, kind: 'message', from: 'agent', text } })}\n\n`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-speak-signin-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        const errors = []; p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(base, { maxMs: 8000 });
        await until(p, "!!document.querySelector('.ovse-say')", 15000);
        await serverSide(() => stream, 'the session follows the run', 15000);
        assert.strictEqual(speakHeld, null, 'reading aloud off: ov-speak.js is not asked for yet');

        // Turned on (OpenVibe voices), A's answer finishes while ov-speak.js loads; then B signs in; then it arrives.
        // (Held only that long: ov-session.js gives up on a file after 8 s.)
        await p.evaluate("localStorage.setItem('ov:speak', JSON.stringify({ on: true, engine: 'openvibe', rate: 1 }))");
        step(3, 'Words for A only.');
        await serverSide(() => speakHeld, 'the answer asks for ov-speak.js');
        await until(p, "[...document.querySelectorAll('.ovse-say')].some((n) => n.textContent.includes('Words for A only.'))");
        await p.evaluate(`window.__tok = ${JSON.stringify(B)}`);
        speakHeld();
        // Whichever comes first: the person told, or words at /speech.
        let told = null;
        await serverSide(async () => speechAsked.length || (told = await p.evaluate("(document.querySelector('.ovse-flash-t') || {}).textContent || null")), 'the person told, or words sent');
        assert.deepStrictEqual(speechAsked, [], 'A\'s answer is not sent to /speech, as A or as B');
        assert.strictEqual(told, 'The sign-in changed: reading stopped', 'and the person is told');

        // B's own answer is read, as B.
        step(4, 'Words for B.');
        await serverSide(() => speechAsked.length, 'B\'s answer is asked for');
        assert.deepStrictEqual(speechAsked, [{ auth: `Bearer ${B}`, text: 'Words for B.' }], 'B\'s own answer, as B');
        assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), 390, 'nothing off the screen');
        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('session-speak-signin-chrome: an answer that finished while ov-speak.js loaded is never read as the next sign-in; theirs is read as them');
    } finally {
        if (stream) stream.end();
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
