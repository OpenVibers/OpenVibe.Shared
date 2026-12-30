'use strict';
// A sub-agent's own steps (plan 126) in Shared's agent-session: one nested row under the delegate/helper step, each
// with its title and how it ended (Done., Failed., or no result recorded — never a success that was not reported).
// Works from Actor's task page lines (tool_result.sub_steps) and from the AG-UI TOOL_CALL_RESULT metadata.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('agent-session-subagent-steps-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Session</title><link rel="icon" href="data:,"></head>
<body><div id="s"></div><div id="g"></div><script src="/agent-session.js"></script>
<script>window.v = OpenVibeAgentSession.mount(document.getElementById('s'), { title: 'Compare A and B', status: 'running' });
window.g = OpenVibeAgentSession.mount(document.getElementById('g'), { title: 'AG-UI', status: 'running' });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (req.url === '/agent-session.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'agent-session.js'))); }
    if (req.url === '/agent-session.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'agent-session.css'))); }
    res.writeHead(404); return res.end();
});
const SUB = {
    list: [
        { title: 'Read example.com', full: 'Read example.com — in full: https://example.com/pricing', ok: false },
        { title: 'Searched the web for B price', ok: true },
        { title: 'Checked the time', ok: null },
    ],
    more: 2,
};
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-agent-session-sub-'));
    const browser = await h.launch({ tmpDir });
    const push = (p, e) => p.evaluate(`window.v.push(${JSON.stringify(e)}), 1`);
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, probe: true });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 5000 });
        // Actor's task page line shape (agent-session receives tool_result with id and structured sub_steps).
        await push(p, { t: 'tool', id: 'd1', name: 'delegate', what: 'Price of B', input: { description: 'Price of B' } });
        await push(p, { t: 'tool_result', id: 'd1', ok: true, output: 'Sub-agent: 5 steps, 1 finding. B costs 42.', sub_steps: SUB });
        const v = await p.evaluate(`(() => {
            const step = document.querySelector('.ovas-step[data-id="d1"]');
            const rows = [...document.querySelectorAll('.ovas-substeps .ovas-substep:not(.ovas-substep-more)')];
            return {
                open: step.open,
                n: rows.length,
                states: rows.map((r) => r.dataset.s),
                titles: rows.map((r) => (r.querySelector('.ovas-substep-t') || r).textContent),
                bodies: rows.map((r) => (r.querySelector('.ovas-substep-body') || {}).textContent || ''),
                more: (document.querySelector('.ovas-substep-more') || {}).textContent || '',
                title: step.querySelector('.ovas-sum b').textContent,
                html: document.querySelector('.ovas-substeps').textContent,
            };
        })()`);
        assert.deepStrictEqual(v.states, ['fail', 'ok', 'none'], 'each step says how it ended, an unknown one is not a success');
        assert.strictEqual(v.n, 3);
        assert.deepStrictEqual(v.titles, ['Read example.com', 'Searched the web for B price', 'Checked the time']);
        assert.ok(v.bodies[0].includes('Failed.') && v.bodies[0].includes('https://example.com/pricing'));
        assert.ok(v.bodies[1].includes('Done.'));
        assert.ok(v.bodies[2].includes('No result was recorded for this step.'));
        assert.strictEqual(v.more, 'And 2 more steps by the sub-agent');
        assert.strictEqual(v.title, 'Sub-agent');
        assert.ok(v.open, 'a failed sub-step opens its delegate row');
        // AG-UI path: TOOL_CALL_RESULT with metadata.ov.sub_steps reaches the same nested rows.
        await p.evaluate(`(() => { const ev = { type: 'TOOL_CALL_START', toolCallId: 't9', toolCallName: 'delegate', metadata: { ov: { title: 'Asked an agent to work on Price of B', kind: 'agent' } } };
            window.g.push(ev); window.g.push({ type: 'TOOL_CALL_RESULT', toolCallId: 't9', content: 'Sub-agent: 3 steps, 1 finding. B costs 42.', metadata: { ov: { title: 'Asked an agent to work on Price of B', kind: 'agent', sub_steps: ${JSON.stringify(SUB)} } } }); return 1; })()`);
        const g = await p.evaluate(`(() => ({ rows: [...document.querySelectorAll('#g .ovas-substep:not(.ovas-substep-more)')].map((r) => [r.dataset.s, (r.querySelector('.ovas-substep-t') || {}).textContent]), more: (document.querySelector('#g .ovas-substep-more') || {}).textContent }))()`);
        assert.strictEqual(g.rows.length, 3);
        assert.deepStrictEqual(g.rows[0], ['fail', 'Read example.com']);
        assert.strictEqual(g.more, 'And 2 more steps by the sub-agent');
        // A text field that looks like a step list is not parsed into rows; only structured sub_steps make rows.
        await p.evaluate(`window.g.push({ t: 'tool', id: 'd2', name: 'delegate', what: 'Legacy' }), window.g.push({ t: 'tool_result', id: 'd2', ok: true, output: 'Sub-agent: 2 steps.\\n✓ Fake step one' }), 1`);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('#g .ovas-substeps').length`), 1, 'prose never becomes nested steps');
        console.log('agent-session-subagent-steps-chrome: nested rows, states and AG-UI sub_steps ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
