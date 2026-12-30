'use strict';
const serveCss = require('./helpers/serve-css');
// The agent sheet's Memory and Access change where they are read (plan 57), in a real headless Chrome against a local
// stand-in for Network's Frame relay (/api/frame/agents/:id/sheet, PATCH and DELETE …/memory/:mem, DELETE …/access/:allow):
//   • a note is edited (PATCH { text }, the saved words come from the answer) and forgotten after "Forget this for good?";
//   • Take back removes a rule on a 2xx; a 404 keeps the rule and says "Not taken back" (an error is never "gone");
//   • every write asks for the token at that moment and sends no cookie; a double tap sends one request;
//   • a write that answers after the window closed changes nothing and throws nothing;
//   • a Codes sheet has no buttons (no such routes); a sheet from before Access says its permissions are not listed;
//   • at 390 and 1280 px, dark and light: nothing runs sideways, readable buttons, 44 px on touch.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('agent-sheet-manage-chrome: skipped'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const AGT = 'agt_01KAGENT0000000000000000AA';
const MEM1 = 'mem_01KNOTE00000000000000000A1';
const MEM2 = 'mem_01KNOTE00000000000000000A2';
const LONG = `Posts go out on Fridays, ${'and the long tail of this note keeps going '.repeat(8)}to the end.`;
const fresh = () => ({
    agent: { id: AGT, name: 'Blog', state: 'idle', instructions: 'Help with the blog.',
        access: [{ id: 'alw_1', what: 'Run a command on its computer', since: new Date(Date.now() - 3 * 86400000).toISOString() },
            { id: 'alw_2', what: 'Post <img src=x onerror="window.pwned=1">', since: new Date().toISOString() }] },
    now: null, work: [], asks: [], schedules: [], computer: null,
    memory: [{ id: MEM1, text: LONG, source: 'person' }, { id: MEM2, text: 'Mail is short.', source: 'agent' }],
});
let sheet = fresh();
const calls = [];
const held = [];
const page = (theme) => `<!doctype html><html lang="en" data-theme-mode="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sheet</title>
<style>:root{--bg-primary:#0b1220;--bg-elevated:#111a2b;--bg-secondary:#0f1726;--text-primary:#e6edf7;--text-secondary:#a8b3c4;--border:rgba(255,255,255,.14);--accent:#3b82f6;--on-accent:#fff;--danger-text:#f87171}
:root[data-theme-mode=light]{--bg-primary:#fff;--bg-elevated:#fff;--bg-secondary:#f4f6fa;--text-primary:#18202f;--text-secondary:#5d6779;--border:#dce0e8;--accent:#2365dc;--on-accent:#fff;--danger-text:#b42318}
body{margin:0;background:var(--bg-primary);color:var(--text-primary);font:15px system-ui}</style>
<script src="/ov-window.js"></script><script src="/agent-sheet.js"></script></head><body>
<script>window.__tok = 'tok-1'; window.__errs = [];
window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => window.__errs.push(String(e.reason)));
window.openSheet = (kind) => { window.__s = OVAgentSheet.open({ kind: kind || 'actor', id: kind === 'codes' ? 'claude' : '${AGT}', token: async () => window.__tok, frameBase: location.origin + '/api/frame' }); };</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('theme') || 'dark')); }
    if (/^\/[a-z0-9-]+\.js$/.test(u.pathname) && fs.existsSync(path.join(ROOT, u.pathname.slice(1)))) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.pathname.slice(1)))); }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
        const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(b == null ? '' : JSON.stringify(b)); };
        if (req.method === 'GET' && /^\/api\/frame\/(codes-)?agents\/[^/]+\/sheet$/.test(u.pathname)) return json(200, sheet);
        const call = { method: req.method, path: u.pathname, auth: req.headers.authorization || '', cookie: req.headers.cookie || '', body: body ? JSON.parse(body) : null };
        if (u.pathname.startsWith('/api/')) calls.push(call);
        const answer = () => {
            const mem = /\/memory\/(mem_\w+)$/.exec(u.pathname);
            if (mem && req.method === 'PATCH') return json(200, { id: mem[1], text: `${call.body.text} (saved)`, source: 'person' });
            if (mem && req.method === 'DELETE') return json(204);
            if (/\/access\/alw_1$/.test(u.pathname)) return json(404, { error: 'not found' });
            if (/\/access\/alw_2$/.test(u.pathname)) return json(204);
            return json(404, { error: 'not found' });
        };
        if (held.hold) return held.push(answer);
        return answer();
    });
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expr, ms = 6000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(40); } throw new Error(`Timed out: ${expr}`); }
const cards = (pane) => `[...document.querySelectorAll('#ovas-p-${pane} .ovas-card')].map((c) => ({ title: c.querySelector('b').textContent, buttons: [...c.querySelectorAll('.ovas-btn')].map((b) => b.textContent), msg: (c.querySelector('.ovas-msg') || {}).textContent || '' }))`;
const click = (p, pane, i, label) => p.evaluate(`[...document.querySelectorAll('#ovas-p-${pane} .ovas-card')[${i}].querySelectorAll('.ovas-btn')].find((b) => b.textContent === ${JSON.stringify(label)}).click()`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-agent-sheet-manage-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/?theme=dark`, { maxMs: 6000 });
        await p.evaluate('openSheet()');
        await until(p, "!!document.querySelector('#ovas-t-access')");
        assert.deepStrictEqual(await p.evaluate("[...document.querySelectorAll('.ovas-tab')].map((t) => t.firstChild.textContent)"), ['Now', 'Asks', 'Work', 'Schedule', 'Memory', 'Access', 'Computer']);

        // Memory: each note has Edit and Forget; the edit starts from the whole note, not the shown 300 characters.
        await p.evaluate("document.querySelector('#ovas-t-memory').click()");
        assert.deepStrictEqual((await p.evaluate(cards('memory'))).map((c) => c.buttons), [['Edit', 'Forget'], ['Edit', 'Forget']]);
        await click(p, 'memory', 0, 'Edit');
        assert.strictEqual(await p.evaluate("document.querySelector('#ovas-p-memory .ovas-field').value"), LONG);
        assert.strictEqual(await p.evaluate('document.activeElement.className'), 'ovas-field', 'the field takes the focus');
        // Empty words are refused here and nothing is sent.
        await p.evaluate("(() => { const f = document.querySelector('#ovas-p-memory .ovas-field'); f.value = '   '; })()");
        await click(p, 'memory', 0, 'Save');
        assert.strictEqual((await p.evaluate(cards('memory')))[0].msg, 'Write a few words, or Forget it.');
        assert.deepStrictEqual(calls, []);
        // The account changed since the read: the write carries the token of now. A double tap sends one PATCH.
        await p.evaluate("window.__tok = 'tok-2'; document.querySelector('#ovas-p-memory .ovas-field').value = 'Posts go out on Mondays.'");
        held.hold = true;
        await p.evaluate("(() => { const b = [...document.querySelectorAll('#ovas-p-memory .ovas-card')[0].querySelectorAll('.ovas-btn')].find((x) => x.textContent === 'Save'); b.click(); b.click(); })()");
        await pause(300);
        assert.strictEqual(held.length, 1, 'a double tap sends one request');
        held.hold = false; held.splice(0).forEach((f) => f());
        await until(p, `(${cards('memory')})[0].msg === 'Saved.'`);
        assert.deepStrictEqual(calls.splice(0), [{ method: 'PATCH', path: `/api/frame/agents/${AGT}/memory/${MEM1}`, auth: 'Bearer tok-2', cookie: '', body: { text: 'Posts go out on Mondays.' } }]);
        assert.deepStrictEqual((await p.evaluate(cards('memory')))[0], { title: 'Posts go out on Mondays. (saved)', buttons: ['Edit', 'Forget'], msg: 'Saved.' }, 'the saved words are the answer\'s');

        // Forget asks first; Keep sends nothing; Forget it removes the note.
        await click(p, 'memory', 1, 'Forget');
        assert.deepStrictEqual((await p.evaluate(cards('memory')))[1].buttons, ['Forget it', 'Keep']);
        await click(p, 'memory', 1, 'Keep');
        assert.strictEqual(calls.length, 0);
        await click(p, 'memory', 1, 'Forget');
        await click(p, 'memory', 1, 'Forget it');
        await until(p, "document.querySelectorAll('#ovas-p-memory .ovas-card').length === 1");
        assert.deepStrictEqual(calls.splice(0).map((c) => [c.method, c.path, c.auth]), [['DELETE', `/api/frame/agents/${AGT}/memory/${MEM2}`, 'Bearer tok-2']]);
        await click(p, 'memory', 0, 'Forget');
        await click(p, 'memory', 0, 'Forget it');
        await until(p, "document.querySelector('#ovas-p-memory').textContent === 'Nothing remembered yet.'");
        calls.length = 0;

        // Access: what it may always do, as text; a 404 keeps the rule and says so; a 204 takes it back.
        await p.evaluate("document.querySelector('#ovas-t-access').click()");
        const rules = await p.evaluate(cards('access'));
        assert.deepStrictEqual(rules.map((r) => [r.title, r.buttons]), [['Run a command on its computer', ['Take back']], ['Post <img src=x onerror="window.pwned=1">', ['Take back']]]);
        assert.match(await p.evaluate("document.querySelector('#ovas-p-access .ovas-line').textContent"), /^Given 3 days ago$/);
        await click(p, 'access', 0, 'Take back');
        await until(p, `(${cards('access')})[0].msg === 'Not taken back. Try again.'`);
        assert.strictEqual(await p.evaluate("document.querySelectorAll('#ovas-p-access .ovas-card').length"), 2, 'a refused take-back keeps the rule');
        await click(p, 'access', 1, 'Take back');
        await until(p, "document.querySelectorAll('#ovas-p-access .ovas-card').length === 1");
        assert.deepStrictEqual(calls.splice(0).map((c) => [c.method, c.path, c.auth, c.cookie]),
            [['DELETE', `/api/frame/agents/${AGT}/access/alw_1`, 'Bearer tok-2', ''], ['DELETE', `/api/frame/agents/${AGT}/access/alw_2`, 'Bearer tok-2', '']]);
        assert.strictEqual(await p.evaluate('window.pwned'), undefined, 'what a rule says is text');

        // A write that answers after the window closed changes nothing and throws nothing.
        held.hold = true;
        await click(p, 'access', 0, 'Take back');
        await pause(300);
        assert.strictEqual(held.length, 1);
        await p.evaluate('window.__s.close()');
        await until(p, "!document.querySelector('.ovas')");
        held.hold = false; held.splice(0).forEach((f) => f());
        await pause(300);
        assert.deepStrictEqual(await p.evaluate('window.__errs'), []);
        calls.length = 0;

        // A sheet from before Access says it is not listed (never "nothing allowed"); a Codes sheet has no buttons.
        sheet = fresh(); delete sheet.agent.access;
        await p.evaluate('openSheet()');
        await until(p, "!!document.querySelector('#ovas-p-access') && document.querySelector('.ovas-name b').textContent === 'Blog'");
        assert.strictEqual(await p.evaluate("document.querySelector('#ovas-p-access').textContent"), 'Its permissions are not listed here.');
        await p.evaluate('window.__s.close()');
        await until(p, "!document.querySelector('.ovas')");
        sheet = fresh();
        await p.evaluate("openSheet('codes')");
        await until(p, "!!document.querySelector('#ovas-p-memory .ovas-card')");
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovas-btn').length"), 0, 'Codes has no routes to change these');
        await p.evaluate('window.__s.close()');
        await p.close();

        // 390 and 1280 px, dark and light: nothing sideways, readable buttons, 44 px on touch.
        const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        for (const width of [390, 1280]) {
            for (const theme of ['dark', 'light']) {
                sheet = fresh();
                const q = await h.openPage(browser, context, { width, height: 860 });
                await q.goto(`${base}/?theme=${theme}`, { maxMs: 6000 });
                await q.evaluate('openSheet()');
                await until(q, "!!document.querySelector('#ovas-t-memory')");
                await q.evaluate("document.querySelector('#ovas-t-memory').click(); [...document.querySelectorAll('#ovas-p-memory .ovas-btn')][0].click()");
                const seen = await q.evaluate(`(() => {
                    const bg = (n) => { for (; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (/^rgb\\(/.test(c)) return c; } return getComputedStyle(document.body).backgroundColor; };
                    const btns = [...document.querySelectorAll('#ovas-p-memory .ovas-btn')];
                    return { wide: document.documentElement.scrollWidth, inner: innerWidth, coarse: matchMedia('(pointer: coarse)').matches,
                        heights: btns.map((b) => Math.round(b.getBoundingClientRect().height)),
                        pairs: btns.filter((b) => !b.classList.contains('is-main')).map((b) => [getComputedStyle(b).color, bg(b)]),
                        field: Math.round(document.querySelector('.ovas-field').getBoundingClientRect().right), right: Math.round(document.querySelector('.ovw').getBoundingClientRect().right) };
                })()`);
                assert.ok(seen.wide <= seen.inner, `${width} ${theme}: nothing runs sideways (${seen.wide} > ${seen.inner})`);
                assert.ok(seen.field <= seen.right, `${width} ${theme}: the field stays in the window`);
                if (width === 390) { assert.ok(seen.coarse, 'the phone is touch'); assert.ok(seen.heights.every((x) => x >= 44), `${theme}: 44 px on touch ${seen.heights}`); }
                for (const [fg, back] of seen.pairs) {
                    const [a, b] = [lum(fg), lum(back)].sort((x, y) => y - x);
                    assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${width} ${theme}: ${fg} on ${back} is readable`);
                }
                await q.close();
            }
        }
        console.log('agent-sheet-manage-chrome: Memory edits and forgets, Access takes back, a 404 keeps the rule, the token of now, one request per tap, late answers ignored, Codes read-only, old sheets honest, 390/1280 dark/light ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
