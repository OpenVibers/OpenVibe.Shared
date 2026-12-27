'use strict';
const serveCss = require('./helpers/serve-css');
// The agent sheet's writes against what Actor really answers (OpenVibe.Actor server/http/api.js through Network's Frame
// relay), in a real headless Chrome against a stand-in that keeps the notes and rules like Actor does:
//   • a Forget or Take back whose answer was lost (the relay's 502 after its timeout) is tried again: Actor answers 404
//     because the row is already gone, and the sheet reads itself again and removes the row instead of saying
//     "Try again" for ever; a 404 while the row is still listed (a route not deployed yet) or a re-read that fails keeps it;
//   • a note Actor refuses (422 with its reason: a secret, an instruction that widens) says that reason;
//   • with more notes than the 30 shown, forgetting the shown ones never says "Nothing remembered yet.".
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('agent-sheet-manage-retry-chrome: skipped'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const AGT = 'agt_01KAGENT0000000000000000AA';
const mem = (i) => `mem_01KNOTE000000000000000${String(i).padStart(3, '0')}`;
const SECRET = 'That looks like a secret (a key, token, password, card number or one-time code), so it was not saved.';
let notes; let rules; let failRead = false;
const reset = (n) => {
    notes = Array.from({ length: n }, (_, i) => ({ id: mem(i), text: `Note ${i}`, source: 'person' }));
    rules = [{ id: 'alw_A', what: 'Run a command on its computer', since: new Date().toISOString() },
        { id: 'alw_B', what: 'Send an email', since: new Date().toISOString() }];
};
// What the next write answers before Actor's own answer: 'lost' does the write and answers 502 (the relay timed out).
const plan = [];
const calls = [];
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sheet</title>
<script src="/ov-window.js"></script><script src="/agent-sheet.js"></script></head><body>
<script>window.__errs = [];
window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason)));
window.openSheet = () => { window.__s = OVAgentSheet.open({ kind: 'actor', id: '${AGT}', token: async () => 'tok-1', frameBase: location.origin + '/api/frame' }); };</script></body></html>`;

const problem = (res, status, code, detail) => { res.writeHead(status, { 'content-type': 'application/problem+json' }); res.end(JSON.stringify({ type: 'about:blank', status, code, detail })); };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    if (/^\/[a-z0-9-]+\.js$/.test(u.pathname) && fs.existsSync(path.join(ROOT, u.pathname.slice(1)))) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
        calls.push(`${req.method} ${u.pathname.replace(`/api/frame/agents/${AGT}`, '')}`);
        const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(b == null ? '' : JSON.stringify(b)); };
        if (req.method === 'GET' && u.pathname === `/api/frame/agents/${AGT}/sheet`) {
            if (failRead) return json(503, { error: 'The Dock service did not answer' });
            return json(200, { agent: { id: AGT, name: 'Blog', state: 'idle', access: rules.slice() }, now: null, work: [], asks: [], schedules: [], computer: null, memory: notes.slice() });
        }
        const lost = plan.shift() === 'lost';
        const m = /\/memory\/(mem_\w+)$/.exec(u.pathname);
        const a = /\/access\/(alw_\w+)$/.exec(u.pathname);
        let status; let out = null;
        if (m && req.method === 'DELETE') {
            const i = notes.findIndex((n) => n.id === m[1]);
            if (i < 0) return problem(res, 404, 'actor.agent.not_found', 'No such note.');
            notes.splice(i, 1); status = 204;
        } else if (m && req.method === 'PATCH') {
            const text = JSON.parse(body || '{}').text;
            if (/password/i.test(text)) return problem(res, 422, 'actor.agent.invalid', SECRET);
            const n = notes.find((x) => x.id === m[1]);
            if (!n) return problem(res, 404, 'actor.agent.not_found', 'No such note.');
            n.text = text; status = 200; out = n;
        } else if (a && req.method === 'DELETE' && a[1] === 'alw_B') {
            return json(404, { error: 'not found' }); // a route that is not there: the rule is still listed
        } else if (a && req.method === 'DELETE') {
            const i = rules.findIndex((r) => r.id === a[1]);
            if (i < 0) return problem(res, 404, 'actor.access.not_found', 'No such permission.');
            rules.splice(i, 1); status = 204;
        } else return json(404, { error: 'not found' });
        if (lost) return json(502, { error: 'The Dock service did not answer' });
        return json(status, out);
    });
});
async function until(p, expr, ms = 6000) {
    const end = Date.now() + ms;
    for (;;) { const v = await p.evaluate(expr); if (v) return v; if (Date.now() > end) throw new Error(`Timed out: ${expr}`); await p.evaluate('new Promise((ok) => requestAnimationFrame(() => ok()))'); }
}
const cards = (pane) => `[...document.querySelectorAll('#ovas-p-${pane} .ovas-card')].map((c) => ({ title: c.querySelector('b').textContent, msg: (c.querySelector('.ovas-msg') || {}).textContent || '' }))`;
const click = (p, pane, i, label) => p.evaluate(`[...document.querySelectorAll('#ovas-p-${pane} .ovas-card')[${i}].querySelectorAll('.ovas-btn')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);
const idle = (p, pane, i) => until(p, `![...document.querySelectorAll('#ovas-p-${pane} .ovas-card')[${i}].querySelectorAll('.ovas-btn')].some((b) => b.disabled)`);
async function openFresh(p, base, n) {
    reset(n); calls.length = 0; plan.length = 0; failRead = false;
    await p.goto(`${base}/`, { maxMs: 6000 });
    await p.evaluate('openSheet()');
    await until(p, "!!document.querySelector('#ovas-t-access')");
    calls.length = 0;
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-agent-sheet-retry-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 1280, height: 860 });

        // 1. Forget: Actor forgets the note but the answer is lost (502). The sheet says so; the retry is Actor's 404
        // "No such note." and the sheet, read again, no longer lists it: the row goes.
        await openFresh(p, base, 2);
        await p.evaluate("document.querySelector('#ovas-t-memory').click()");
        plan.push('lost');
        await click(p, 'memory', 0, 'Forget');
        await click(p, 'memory', 0, 'Forget it');
        await until(p, `(${cards('memory')})[0].msg === 'Not forgotten. Try again.'`);
        assert.strictEqual(notes.length, 1, 'Actor forgot it although the answer was lost');
        await idle(p, 'memory', 0);
        await click(p, 'memory', 0, 'Forget it');
        await until(p, "document.querySelectorAll('#ovas-p-memory .ovas-card').length === 1");
        assert.deepStrictEqual((await p.evaluate(cards('memory'))).map((c) => c.title), ['Note 1'], 'the forgotten note is gone, the other stays');
        assert.deepStrictEqual(calls.splice(0), [`DELETE /memory/${mem(0)}`, `DELETE /memory/${mem(0)}`, 'GET /sheet']);

        // A 404 while the re-read fails is not known to be gone: the note stays and says so.
        notes.shift();
        failRead = true;
        await click(p, 'memory', 0, 'Forget');
        await click(p, 'memory', 0, 'Forget it');
        await until(p, `(${cards('memory')})[0].msg === 'Not forgotten. Try again.'`);
        assert.strictEqual(await p.evaluate("document.querySelectorAll('#ovas-p-memory .ovas-card').length"), 1, 'a failed re-read never counts as gone');
        failRead = false;

        // 2. Take back: the same lost answer and retry; Actor's 404 "No such permission." and a re-read without it.
        await openFresh(p, base, 1);
        await p.evaluate("document.querySelector('#ovas-t-access').click()");
        plan.push('lost');
        await click(p, 'access', 0, 'Take back');
        await until(p, `(${cards('access')})[0].msg === 'Not taken back. Try again.'`);
        await idle(p, 'access', 0);
        await click(p, 'access', 0, 'Take back');
        await until(p, "document.querySelectorAll('#ovas-p-access .ovas-card').length === 1");
        assert.deepStrictEqual((await p.evaluate(cards('access'))).map((c) => c.title), ['Send an email']);
        // A 404 from a route that is not deployed, with the rule still listed, keeps the rule (never "gone").
        await click(p, 'access', 0, 'Take back');
        await until(p, `(${cards('access')})[0].msg === 'Not taken back. Try again.'`);
        assert.strictEqual(await p.evaluate("document.querySelectorAll('#ovas-p-access .ovas-card').length"), 1);
        assert.deepStrictEqual(calls.splice(0), ['DELETE /access/alw_A', 'DELETE /access/alw_A', 'GET /sheet', 'DELETE /access/alw_B', 'GET /sheet']);

        // 3. Actor refuses a note with its reason (422): the sheet says that reason, not "Write a few words".
        await openFresh(p, base, 1);
        await p.evaluate("document.querySelector('#ovas-t-memory').click()");
        await click(p, 'memory', 0, 'Edit');
        await p.evaluate("document.querySelector('#ovas-p-memory .ovas-field').value = 'My password is hunter22'");
        await click(p, 'memory', 0, 'Save');
        await until(p, `(${cards('memory')})[0].msg === ${JSON.stringify(SECRET)}`);
        assert.strictEqual(notes[0].text, 'Note 0', 'nothing was saved');

        // 4. 31 notes, 30 shown: forgetting all 30 never says "Nothing remembered yet." while one is still kept.
        await openFresh(p, base, 31);
        await p.evaluate("document.querySelector('#ovas-t-memory').click()");
        assert.strictEqual(await p.evaluate("document.querySelectorAll('#ovas-p-memory .ovas-card').length"), 30);
        for (let left = 30; left > 0; left--) {
            await click(p, 'memory', 0, 'Forget');
            await click(p, 'memory', 0, 'Forget it');
            await until(p, `document.querySelectorAll('#ovas-p-memory .ovas-card').length === ${left - 1}`);
        }
        assert.strictEqual(notes.length, 1, 'one note is still remembered');
        const said = await p.evaluate("document.querySelector('#ovas-p-memory').textContent");
        assert.notStrictEqual(said, 'Nothing remembered yet.', 'a note is still remembered');
        assert.strictEqual(said, '1 more not shown here. Open the sheet again to see them.');
        assert.deepStrictEqual(await p.evaluate('window.__errs'), []);
        await p.close();
        console.log('agent-sheet-manage-retry-chrome: a retried Forget/Take back after a lost answer removes the row, a listed or unreadable 404 keeps it, Actor\'s refusal reason shown, hidden notes never read as nothing remembered');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
