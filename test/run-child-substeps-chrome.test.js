'use strict';
// Plan 126: a child step in ov-run.js is a link to the child run (a tap, Enter or Space opens it), and it can carry the
// sub-agent's own steps (sub_steps), each a <details> that opens to say what that step did. Pressing Enter on a
// sub-step, or clicking it, opens that sub-step in place and does not leave for the child run; Enter on the row itself
// still opens the child run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('run-child-substeps-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const T = '2026-12-23T09:00:00Z', E = '2026-12-23T09:04:00Z';
const RUN = { id: 'tsk_1', ref: 'actor:tsk_1', kind: 'task', title: 'Compare A and B', status: 'done', agent: { id: 'actor', name: 'Actor', product: 'actor' }, created_at: T, updated_at: E };
const STEPS = [
    { run_id: 'tsk_1', seq: 1, kind: 'message', from: 'person', text: 'Compare A and B', started_at: T },
    { run_id: 'tsk_1', seq: 2, kind: 'child', title: 'Price of A', started_at: T, ended_at: E, child_run: 'tsk_2',
        child: { run_id: 'tsk_2', ref: 'actor:tsk_2', title: 'Price of A', status: 'done', result_summary: 'A costs 40 a month.', ended_at: E },
        sub_steps: { list: [{ title: 'Opened the price page', full: 'Opened example.com/pricing', ok: true }, { title: 'Read the table', ok: true }] } },
];
const CHILD = { id: 'tsk_2', ref: 'actor:tsk_2', kind: 'task', title: 'Price of A', status: 'done', agent: { id: 'actor', name: 'Actor' }, created_at: T, updated_at: E };
const json = (res, s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const opened = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/run') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="host" style="position:fixed;inset:0"></div><script src="/ov-run.js"></script><script>window.__v = OpenVibeRun.mount(document.getElementById("host"), { base: location.origin + "/api/frame", token: () => "tok_1", me: { name: "Sam" } });</script>');
    }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p === '/api/frame/run-options') return json(res, 200, { agents: [], places: [] });
    if (p === '/api/frame/choices') return json(res, 200, { groups: [] });
    if (p === '/api/frame/runs' && req.method === 'GET') return json(res, 200, { runs: [RUN], next: null, partial: [] });
    const m = /^\/api\/frame\/runs\/([^/]+)(\/.*)?$/.exec(p);
    const ref = m && decodeURIComponent(m[1]);
    if (ref === RUN.ref) return m[2] === '/steps' ? json(res, 200, { steps: STEPS, next: null }) : json(res, 200, RUN);
    if (ref === CHILD.ref) { if (!m[2]) opened.push(ref); return m[2] === '/steps' ? json(res, 200, { steps: [], next: null }) : json(res, 200, CHILD); }
    res.writeHead(404); res.end();
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expr, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(40); } throw new Error(`Timed out: ${expr}`); }
const key = async (p, k, code, vk) => {
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, text: k === 'Enter' ? '\r' : ' ' });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
};
const SUB = "document.querySelector('.ovr-step.is-child .ovr-substeps details')";

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-run-substeps-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        const errors = []; p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(`${base}/run`, { maxMs: 8000 });
        await p.evaluate("window.__v.open('actor:tsk_1')");
        await until(p, `!!${SUB}`);
        assert.ok(await p.evaluate("document.querySelector('.ovr-step.is-child').classList.contains('is-link')"), 'the child row is a link');

        // Enter on a sub-step: it opens in place, the child run is not opened.
        await p.evaluate(`${SUB}.querySelector('summary').focus()`);
        await key(p, 'Enter', 'Enter', 13);
        await until(p, `${SUB}.open === true`, 2000).catch(() => {});
        assert.deepEqual(opened, [], 'Enter on a sub-step does not open the child run');
        assert.equal(await p.evaluate(`!!${SUB} && ${SUB}.open`), true, 'Enter on a sub-step opens it');
        // Space closes it again, in place.
        await key(p, ' ', 'Space', 32);
        await until(p, `${SUB}.open === false`, 2000).catch(() => {});
        assert.deepEqual(opened, [], 'Space on a sub-step does not open the child run');
        assert.equal(await p.evaluate(`${SUB}.open`), false, 'Space on a sub-step closes it');
        // A click on a sub-step opens it in place too.
        await p.evaluate(`${SUB}.querySelector('summary').click()`);
        assert.equal(await p.evaluate(`!!${SUB} && ${SUB}.open`), true, 'a click on a sub-step opens it');
        assert.deepEqual(opened, [], 'a click on a sub-step does not open the child run');

        // Enter on the row itself still opens the child run.
        await p.evaluate("document.querySelector('.ovr-step.is-child').focus()");
        await key(p, 'Enter', 'Enter', 13);
        await until(p, "document.body.textContent.includes('Price of A') && !document.querySelector('.ovr-step.is-child')");
        const t0 = Date.now(); while (!opened.length && Date.now() - t0 < 4000) await pause(40);
        assert.deepEqual(opened, ['actor:tsk_2'], 'Enter on the child row opens the child run by its ref');
        assert.deepEqual(errors, []);
        await p.close();
        console.log('run-child-substeps-chrome: a sub-step opens in place and the child row opens the child run ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
