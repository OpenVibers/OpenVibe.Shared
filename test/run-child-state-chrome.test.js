'use strict';
// Plan 126, agents.step@1 1.4.0: a child step's CHILD (the sub-agent run itself) in both run views, ov-run.js (Chat's
// Vibe, Codes) and ov-session.js (the menu's sessions, Actor), over a stub Frame at 390 and 1280 px: its status, what it
// does, what it waits for (an approval says to open it), its answer, who ran it, its steps and spend. A step re-sent on
// the stream moves it on, but a late copy never brings an ended child back, and a tap opens the child run.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('run-child-state-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const T = '2026-12-23T09:00:00Z', E = '2026-12-23T09:04:00Z';
const RUN = { id: 'tsk_1', ref: 'actor:tsk_1', kind: 'task', title: 'Compare A and B', status: 'running', agent: { id: 'actor', name: 'Actor', product: 'actor' }, created_at: T, updated_at: T };
const CHILD_RUN = { id: 'tsk_3', ref: 'actor:tsk_3', kind: 'task', title: 'Email the quote', status: 'waiting', waiting: { for: 'approval' }, agent: { id: 'actor', name: 'Actor' }, created_at: T, updated_at: T };
const kid = (seq, child) => ({ run_id: 'tsk_1', seq, kind: 'child', title: child.title, started_at: T, ended_at: null, cost: null, child_run: child.run_id, child });
const STEPS = [
    { run_id: 'tsk_1', seq: 1, kind: 'message', from: 'person', text: 'Compare A and B', started_at: T },
    kid(2, { run_id: 'tsk_2', ref: 'actor:tsk_2', title: 'Price of B', agent: { name: 'Researcher' }, status: 'running', doing: { text: 'Reading example.com' }, cost: { usd: 0.004, steps: 3 } }),
    kid(3, { run_id: 'tsk_3', ref: 'actor:tsk_3', title: 'Email the quote', status: 'waiting', waiting: { for: 'approval', what: 'Send the quote to Ana', approval: 'apr_1' }, cost: { tokens: 812 } }),
    kid(4, { run_id: 'tsk_4', ref: 'actor:tsk_4', title: 'Price of A', agent: { name: 'Researcher' }, status: 'done', result_summary: 'A costs 40 a month.', cost: { usd: 0.03, steps: 5 }, ended_at: E }),
    kid(5, { run_id: 'tsk_5', ref: 'actor:tsk_5', title: 'Check reviews', status: 'stopped', result_summary: 'Stopped by you after 2 of 6 sites.', ended_at: E }),
    kid(6, { run_id: 'tsk_6', ref: 'actor:tsk_6', title: 'Translate', status: 'failed', result_summary: 'The page did not load.', doing: { text: 'never shown' }, ended_at: E }),
    // Born before 1.4.0: no CHILD, only the id and words. And a status agents.run@1 does not have: not read as an end.
    { run_id: 'tsk_1', seq: 8, kind: 'child', title: 'Old helper', text: 'It looked up the hours.', started_at: T, child_run: 'actor:tsk_8' },
    kid(9, { run_id: 'tsk_9', title: 'Odd helper', status: 'finished', result_summary: 'Not read' }),
];
const PAGES = {
    '/run': '<script src="/ov-run.js"></script><script>window.__v = OpenVibeRun.mount(document.getElementById("host"), { base: location.origin + "/api/frame", token: () => "tok_1", me: { name: "Sam" } });</script>',
    '/session': '<script src="/ov-session.js"></script><script>window.__v = OpenVibeSession.mount(document.getElementById("host"), { base: location.origin + "/api/frame", token: "tok_1", sibling: (f) => "/" + f, title: "Vibe" });</script>',
};
const json = (res, s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
let send = null; const opened = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (PAGES[p]) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0"><div id="host" style="position:fixed;inset:0"></div>${PAGES[p]}`);
    }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p === '/api/frame/run-options') return json(res, 200, { agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }], places: [{ kind: 'auto', name: 'Auto' }] });
    if (p === '/api/frame/choices') return json(res, 200, { groups: [] });
    if (p === '/api/frame/runs' && req.method === 'GET') return json(res, 200, { runs: [RUN], next: null, partial: [] });
    const m = /^\/api\/frame\/runs\/([^/]+)(\/.*)?$/.exec(p);
    const ref = m && decodeURIComponent(m[1]);
    if (ref === RUN.ref) {
        if (!m[2]) return json(res, 200, RUN);
        if (m[2] === '/steps') return json(res, 200, { steps: STEPS, next: null });
        if (m[2] === '/events') {
            res.writeHead(200, { 'content-type': 'text/event-stream' });
            send = (step) => res.write(`id: ${step.seq}\nevent: step\ndata: ${JSON.stringify({ type: 'step', step })}\n\n`);
            return;
        }
    }
    if (ref === CHILD_RUN.ref) { if (!m[2]) { opened.push(ref); return json(res, 200, CHILD_RUN); } if (m[2] === '/steps') return json(res, 200, { steps: [], next: null }); if (m[2] === '/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return; } }
    res.writeHead(404); res.end();
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(p, expr, ms = 8000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await pause(40); } throw new Error(`Timed out: ${expr}`); }

// Each view's names for the same things.
const VIEWS = {
    '/run': { row: '.ovr-step.is-child', st: '.ovr-child-st', doing: '.ovr-child-doing', wait: '.ovr-child-wait', answer: '.ovr-child-answer', meta: '.ovr-child-meta' },
    '/session': { row: '.ovse-child', st: '.ovse-child-st', doing: '.ovse-child-doing', wait: '.ovse-child-wait', answer: '.ovse-child-answer', meta: '.ovse-child-meta' },
};
const read = (v) => `[...document.querySelectorAll('${v.row}')].map((r) => ({
    cls: r.className,
    st: (r.querySelector('${v.st}') || {}).textContent || '',
    doing: (r.querySelector('${v.doing}') || {}).textContent || '',
    wait: (r.querySelector('${v.wait}') || {}).textContent || '',
    answer: (r.querySelector('${v.answer}') || {}).textContent || '',
    meta: (r.querySelector('${v.meta}') || {}).textContent || '',
    h: r.getBoundingClientRect().height,
}))`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-run-child-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const [where, v] of Object.entries(VIEWS)) {
            for (const width of [390, 1280]) {
                send = null; opened.length = 0;
                const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
                const errors = []; p.on('pageerror', (e) => errors.push(e.message));
                await p.goto(`${base}${where}`, { maxMs: 8000 });
                await p.evaluate("window.__v.open('actor:tsk_1')");
                await until(p, `document.querySelectorAll('${v.row}').length === 7`);
                const rows = await p.evaluate(read(v));
                const tag = `${where} at ${width}`;
                assert.deepEqual(rows.map((r) => r.st), ['Working', 'Waiting for you', 'Done', 'Stopped', 'Did not finish', '', ''], tag);
                assert.deepEqual([rows[5].answer + rows[5].meta, rows[6].answer + rows[6].meta], ['', ''], `${tag}: an old or unknown child keeps the old row`);
                assert.ok(!rows[6].cls.includes('is-child-') && !(await p.evaluate("document.body.textContent.includes('Not read')")), `${tag}: an unknown status is no state`);
                assert.equal(rows[0].doing, 'Reading example.com', tag);
                assert.equal(rows[0].meta, 'Researcher · 3 steps · under 1¢', tag);
                assert.ok(rows[0].cls.includes('is-running') && !rows[2].cls.includes('is-running'), `${tag}: only the child at work pulses`);
                assert.equal(rows[1].wait, 'Needs your approval: Send the quote to Ana. Open it to answer.', tag);
                assert.equal(rows[1].meta, '812 tokens', tag);
                assert.equal(rows[2].answer, 'A costs 40 a month.', tag);
                assert.equal(rows[2].meta, 'Researcher · 5 steps · $0.03', tag);
                assert.equal(rows[3].answer, 'Stopped by you after 2 of 6 sites.', tag);
                assert.equal(rows[4].doing, '', `${tag}: an ended child does nothing now`);
                assert.equal(rows[4].answer, 'The page did not load.', tag);
                if (width === 390) for (const r of rows) assert.ok(r.h >= 44, `${tag}: a child row is a 44 px target (${r.h})`);
                assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= ${width}`), `${tag}: nothing wider than the screen`);

                const end = Date.now() + 8000;
                while (!send && Date.now() < end) await pause(40);
                assert.ok(send, `${tag}: the view follows the run`);
                // The child at work ends: the same seq again moves it on.
                send(kid(2, { ...STEPS[1].child, status: 'done', doing: null, result_summary: 'B costs 42 a month.', cost: { usd: 0.012, steps: 6 }, ended_at: E }));
                await until(p, `(${read(v)})[0].st === 'Done'`);
                // Late copies: the one at work ("running") and the stopped one ended as done; neither comes back.
                send(kid(2, STEPS[1].child));
                send(kid(5, { ...STEPS[4].child, status: 'done', result_summary: 'All 6 sites read.' }));
                send({ run_id: 'tsk_1', seq: 7, kind: 'message', from: 'agent', text: 'Both prices are in.', started_at: E });
                await until(p, "document.body.textContent.includes('Both prices are in.')");
                const after = await p.evaluate(read(v));
                assert.equal(after[0].st, 'Done', `${tag}: a late "running" does not revive an ended child`);
                assert.equal(after[0].answer, 'B costs 42 a month.', tag);
                assert.equal(after[0].doing, '', tag);
                assert.equal(after[0].meta, 'Researcher · 6 steps · $0.01', tag);
                assert.equal(after[3].st, 'Stopped', `${tag}: a late "done" does not overwrite a stop`);
                assert.equal(after[3].answer, 'Stopped by you after 2 of 6 sites.', tag);

                // A tap on the waiting child opens it, where its approval is answered.
                await p.evaluate(`document.querySelectorAll('${v.row}')[1].click()`);
                await until(p, "document.body.textContent.includes('Email the quote')");
                const t0 = Date.now(); while (!opened.length && Date.now() - t0 < 4000) await pause(40);
                assert.deepEqual(opened, ['actor:tsk_3'], `${tag}: the tap opens the child run by its ref`);
                assert.deepEqual(errors, [], tag);
                await p.close();
            }
        }
        console.log('run-child-state-chrome: a child step shows its status, work, approval, answer and spend in both views ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
