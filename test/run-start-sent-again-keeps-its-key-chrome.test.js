'use strict';
// A new session sent again after its answer was lost starts one run, not two (the owner, audit 12-24), in a real
// headless Chrome over a local Frame that starts the run and then answers 502, as a proxy does when the answer is lost:
//   - the session sheet (ov-session.js): Send, a lost answer, Send again with the same words carries the same
//     Idempotency-Key (so the service hands back the run it started); other words, another account or a run that came
//     back make a new key; a refreshed token of the same account keeps it; a plain refusal (402) makes a new one;
//   - the run thread (ov-run.js): the same.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const serveCss = require('./helpers/serve-css');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('run-start-sent-again-keeps-its-key-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (sub, iat) => `${b64({ alg: 'HS256' })}.${b64({ sub, iat })}.sig`;
const TOK = { ada: jwt('usr_ada', 1), adaLater: jwt('usr_ada', 2), bo: jwt('usr_bo', 1) };
const posts = [];
let answers = [];   // what the next POST /runs answers: 'lost' (started, then a 502), 'ok', or 'refused' (402)
const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const read = (req) => new Promise((ok) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch { ok({}); } }); });
const page = (which) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/${which}.js"></script></head><body><div id="host" style="height:100vh"></div><script>
window.__tok = ${JSON.stringify(TOK.ada)};
const o = { base: location.origin + '/api/frame', token: () => window.__tok, sibling: (f) => '/' + f, agent: 'vibe' };
window.__v = ${which === 'ov-session' ? 'OpenVibeSession' : 'OpenVibeRun'}.mount(document.getElementById('host'), o);
</script></body></html>`;
let n = 0;
const server = http.createServer(async (req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/session') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page('ov-session')); }
    if (p === '/run') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page('ov-run')); }
    if (/^\/[a-z0-9-]+\.(js|css)$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': p.endsWith('.js') ? 'application/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p === '/api/frame/runs' && req.method === 'GET') return json(res, 200, { runs: [], partial: [] });
    if (p === '/api/frame/runs' && req.method === 'POST') {
        const body = await read(req);
        const how = answers.shift() || 'ok';
        posts.push({ key: req.headers['idempotency-key'] || '', text: body.text, how });
        if (how === 'refused') return json(res, 402, { error: 'Not enough credit for this run' });
        const run = { ref: `vibe:run_${++n}`, kind: 'chat', title: body.text, status: 'done', created_at: new Date().toISOString(), agent: { id: 'vibe', name: 'Vibe' } };
        if (how === 'lost') { res.writeHead(502, { 'content-type': 'text/html' }); return res.end('<h1>Bad gateway</h1>'); }
        return json(res, 201, run);
    }
    const m = /^\/api\/frame\/runs\/([^/]+)(\/.*)?$/.exec(p);
    if (m && !m[2]) return json(res, 200, { ref: decodeURIComponent(m[1]), kind: 'chat', title: 'A run', status: 'done', agent: { id: 'vibe', name: 'Vibe' } });
    if (m && m[2] === '/steps') return json(res, 200, { steps: [] });
    if (m && m[2] === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return res.end('event: end\ndata: {}\n\n'); }
    return json(res, 404, { error: 'Not found' });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-run-key-'));
    const browser = await h.launch({ tmpDir });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const until = async (p, expr, what, ms = 8000) => { const t0 = Date.now(); for (;;) { if (await p.evaluate(expr).catch(() => false)) return; if (Date.now() - t0 > ms) throw new Error(`timed out: ${what}`); await pause(50); } };
    const posted = async (count) => { for (let i = 0; i < 160 && posts.length < count; i++) await pause(50); assert.strictEqual(posts.length, count, `${count} starts`); return posts[count - 1]; };
    try {
        // ── The session sheet: the person presses Send, then Send again ──
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(base + '/session', { maxMs: 6000 });
        await until(p, "!!document.querySelector('.ovse-compose textarea')", 'the box');
        const send = async (words) => {
            await p.evaluate(`(() => { const t = document.querySelector('.ovse-compose textarea'); t.focus(); t.value = ${JSON.stringify(words)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await p.evaluate("document.querySelector('.ovse-compose form') ? document.querySelector('.ovse-compose form').requestSubmit() : document.querySelector('.ovse-compose textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))");
        };
        answers = ['lost', 'lost'];
        await send('Plan my week');
        const first = await posted(1);
        assert.ok(first.key, 'a start carries an Idempotency-Key');
        await until(p, "(document.querySelector('.ovse-compose textarea') || {}).value === 'Plan my week'", 'the words come back to the box');
        await send('Plan my week');
        const again = await posted(2);
        assert.strictEqual(again.key, first.key, 'sent again unchanged: the same key, so the run it started is the one');
        await until(p, "(document.querySelector('.ovse-compose textarea') || {}).value === 'Plan my week'", 'the words come back again');
        // A refreshed token of the same account keeps the key; the answer comes back this time.
        await p.evaluate(`window.__tok = ${JSON.stringify(TOK.adaLater)}`);
        answers = ['ok'];
        await send('Plan my week');
        assert.strictEqual((await posted(3)).key, first.key, 'a refreshed token of the same person keeps the key');
        // A run came back: the same words later are a new message.
        await p.evaluate('window.__v.blank()');
        answers = ['lost'];
        await p.evaluate("window.__v.start('Plan my week')");
        const after = await posted(4);
        assert.notStrictEqual(after.key, first.key, 'after a run came back, the next start has a new key');
        // Other words: a new key.
        answers = ['lost'];
        await p.evaluate("window.__v.start('Plan my weekend')");
        const other = await posted(5);
        assert.notStrictEqual(other.key, after.key, 'other words, a new key');
        // Another account: never the first account's key.
        await p.evaluate(`window.__tok = ${JSON.stringify(TOK.bo)}`);
        answers = ['lost'];
        await p.evaluate("window.__v.start('Plan my weekend')");
        assert.notStrictEqual((await posted(6)).key, other.key, 'another account, a new key');
        // A plain refusal: nothing started, so the next send is a new start.
        answers = ['refused', 'ok'];
        await p.evaluate("window.__v.start('Plan my weekend')");
        const refused = await posted(7);
        await p.evaluate("window.__v.start('Plan my weekend')");
        assert.notStrictEqual((await posted(8)).key, refused.key, 'after a refusal (402), a new key');
        await p.close();

        // ── The run thread (ov-run.js) ──
        posts.length = 0;
        const r = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await r.goto(base + '/run', { maxMs: 6000 });
        await until(r, '!!window.__v', 'the run view');
        answers = ['lost', 'ok', 'lost'];
        await r.evaluate("window.__v.start('Find a quiet cafe')");
        const r1 = await posted(1);
        assert.ok(r1.key, 'a start carries an Idempotency-Key');
        await r.evaluate("window.__v.start('Find a quiet cafe')");
        assert.strictEqual((await posted(2)).key, r1.key, 'sent again unchanged after a lost answer: the same key');
        await r.evaluate("window.__v.start('Find a quiet cafe')");
        assert.notStrictEqual((await posted(3)).key, r1.key, 'after the run came back, a new key');
        answers = ['lost'];
        await r.evaluate("window.__v.start('Find a quiet bar')");
        const r4 = await posted(4);
        assert.notStrictEqual(r4.key, posts[2].key, 'other words, a new key');
        await r.close();
        console.log('run-start-sent-again-keeps-its-key-chrome: the sheet and the run thread send one key for one message across a lost answer; new words, another account, a run that came back or a refusal make a new one');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
