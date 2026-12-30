'use strict';
// Shared's run view (ov-run.js, plan 126): a delegate step carrying structured sub_steps in its result draws one
// nested row per sub-agent step under the step, with Done./Failed./No result and the full description when opened.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('run-subagent-steps-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const T = '2026-12-22T09:00:00Z';
const SUB = { list: [
    { title: 'Read example.com', full: 'Read example.com — in full: https://example.com/pricing', ok: false },
    { title: 'Searched the web for B price', full: 'Searched the web for B price', ok: true },
    { title: 'Checked the time', ok: null },
], more: 2 };
const RUN = { id: 'tsk_1', ref: 'actor:tsk_1', kind: 'task', title: 'Compare A and B', status: 'running', agent: { id: 'actor', name: 'Actor', product: 'actor' }, updated_at: T };
const STEPS = [
    { seq: 1, kind: 'message', from: 'person', text: 'Compare A and B' },
    { seq: 2, kind: 'tool', title: 'Sub-agent', glyph: 'child', tool_call: { name: 'delegate', input: { description: 'Price of B' } } },
    { seq: 3, kind: 'tool', title: 'Sub-agent', glyph: 'child', result: { text: 'Sub-agent: 4 steps, 1 finding. B costs 42.', sub_steps: SUB } },
];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ov-run.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-run.js'))); }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="host" style="height:100vh"></div><script src="/ov-run.js"></script>'); }
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const rest = decodeURIComponent(u.pathname.slice('/api/frame/runs'.length));
    if (rest === '') return json(200, { runs: [RUN], next: null, partial: [] });
    if (rest === '/actor:tsk_1') return json(200, RUN);
    if (rest === '/actor:tsk_1/steps') return json(200, { steps: STEPS, next: null });
    if (rest === '/actor:tsk_1/events') { res.writeHead(200, { 'content-type': 'text/event-stream' }); return; }
    return json(404, { error: 'No such run' });
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-run-subagent-'));
    const browser = await h.launch({ tmpDir });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 820 });
        await page.goto(`${base}/`, { maxMs: 6000 });
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        await page.evaluate(`window.view = OpenVibeRun.mount(document.getElementById('host'), { base: '${base}/api/frame', token: () => 'tok_1', me: { name: 'Sam' } })`);
        await page.evaluate(`view.open('actor:tsk_1')`);
        const v = await until(`(() => {
            const rows = [...document.querySelectorAll('.ovr-substeps .ovr-step.is-substep')];
            return rows.length ? {
                n: rows.length,
                titles: rows.map((r) => r.querySelector('.ovr-substep-t').textContent),
                states: rows.map((r) => [...r.classList].find((c) => c.startsWith('is-') && !['is-row','is-substep','is-ok','is-fail','is-none'].includes(c)) || r.querySelector('.ovr-row-step svg') ? r.querySelector('.ovr-row-step').textContent : ''),
                classes: rows.map((r) => r.className),
                bodies: rows.map((r) => r.querySelector('.ovr-substep-body').textContent),
                more: (document.querySelector('.ovr-substep-more') || {}).textContent || '',
            } : null;
        })()`);
        assert.ok(v, 'the nested step rows draw under the delegate result');
        assert.strictEqual(v.n, 3);
        assert.deepStrictEqual(v.titles, ['Read example.com', 'Searched the web for B price', 'Checked the time']);
        assert.ok(v.classes[0].includes('is-fail') && v.classes[1].includes('is-ok') && v.classes[2].includes('is-none'));
        assert.ok(v.bodies[0].includes('Failed.') && v.bodies[0].includes('https://example.com/pricing'));
        assert.ok(v.bodies[1].includes('Done.'));
        assert.ok(v.bodies[2].includes('No result was recorded for this step.'));
        assert.strictEqual(v.more, 'And 2 more steps by the sub-agent');
        assert.equal(await page.evaluate('document.documentElement.scrollWidth'), 390, 'nothing wider than the phone');
        assert.ok(!(await page.evaluate(`document.body.textContent.includes('Fake step')`)));
        console.log('run-subagent-steps-chrome: nested sub-agent step rows ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
