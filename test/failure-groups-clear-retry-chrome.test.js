'use strict';
// Real Chrome: both Agents panels fold repeated failures, preserve expansion/focus on refresh,
// retry once, clear, and respect read-only sessions at phone/desktop widths in both themes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('failure groups: Chrome unavailable'); process.exit(0); }
const at = new Date(Date.now() - 4 * 86400000).toISOString();
const failure = { service: 'ai', id: 'run_draft', kind: 'ai_run', skill: 'blog.draft_post', bucket: 'failed', state: 'failed',
    title: 'Draft a blog post', href: 'https://ai.openvibe.services/runs/run_draft', updated_at: at, actions: ['open', 'retry'],
    run_error: { code: 'ai.resting', words: 'AI was resting.', next: 'Try again later.', action: 'retry_later' },
    failure_count: 19, failures: Array.from({ length: 19 }, (_, i) => ({ id: `run_${i}`, at, href: `https://ai.openvibe.services/runs/run_${i}` })) };
// summary-only: a failure from a service or an older Network that gives its reason only as the summary.
const summaryOnly = { service: 'codes', id: 'job_disk', kind: 'code_task', bucket: 'failed', state: 'failed', title: 'Build the site',
    href: 'https://codes.openvibe.services/jobs/job_disk', updated_at: at, actions: ['open'], summary: 'The build stopped: the disk is full.' };
// same-id-separate-services: two services may use one id, and their dated receipts may share ids too.
const receipts = (host) => Array.from({ length: 3 }, (_, i) => ({ id: `try_${i}`, at, href: `https://${host}/runs/try_${i}` }));
const alpha = { ...failure, service: 'ai', id: 'run_same', failure_count: 3, failures: receipts('ai.openvibe.services') };
const beta = { ...failure, service: 'codes', id: 'run_same', kind: 'code_task', title: 'Build the site', failure_count: 3, failures: receipts('codes.openvibe.services'),
    run_error: { code: 'codes.busy', words: 'Codes was busy.', next: 'Try again later.', action: 'retry_later' } };
let fixture = null;
let cleared = false, reads = 0, retries = 0, clears = 0, holdNext = false, held = null, holdRetry = false;
const heldRetries = [];
const answerRetries = (status) => { for (const res of heldRetries.splice(0)) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(status === 200 ? '{}' : '{"title":"Retry did not start"}'); } };
const snapshot = () => ({ buckets: { running: [], waiting: [], scheduled: [], done: [], failed: cleared ? [] : fixture || [failure] },
    counts: { running: 0, waiting: 0, scheduled: 0, done: 0, failed: cleared ? 0 : (fixture || [failure]).length }, sources: {}, generated_at: new Date().toISOString() });
const html = (mode, theme, readonly) => `<!doctype html><html data-theme="${theme}"><meta charset="utf-8"><link rel="stylesheet" href="/dock.css"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html{font:15px system-ui;--accent:#2563eb;--accent-light:#2563eb;--on-accent:#fff;--bg-primary:#fff;--bg-secondary:#f3f4f7;--bg-elevated:#fff;--text-primary:#171923;--text-secondary:#4b5264;--text-muted:#5a6273;--border:#d4d8e1;background:var(--bg-primary);color:var(--text-primary)}
html[data-theme=dark]{--accent:#3b82f6;--accent-light:#93c5fd;--bg-primary:#15161d;--bg-secondary:#1d1f27;--bg-elevated:#1d1f27;--text-primary:#ececf1;--text-secondary:#b6b6c0;--text-muted:#a0a7b7;--border:#414550}body{margin:0;padding:16px;box-sizing:border-box}#panel{max-width:420px;margin:auto;border:1px solid var(--border);border-radius:18px}h1{font-size:20px}</style>
<h1>Agents</h1><div id="panel"></div><script>
window.finishedReads = 0; const originalFetch = window.fetch;
window.fetch = async (...args) => { const response = await originalFetch(...args); const json = response.json.bind(response);
    response.json = async () => { const body = await json(); if (String(args[0]).endsWith('/api/v1/me/actions')) window.finishedReads++; return body; }; return response; };
</script><script src="/${mode === 'dock' ? 'dock-runs' : 'action-center'}.js"></script><script>
const options = { token: 'fixture', apiBase: location.origin, scopes: ${JSON.stringify(readonly ? ['actions.read'] : ['actions.read', 'actions.decide'])} };
${mode === 'dock' ? `window.ui = OpenVibeDockRuns.mount(document.querySelector('#panel'), { ...options, state: () => ({ agent_filter: 'failed' }), save() {}, active: () => true,
call: async (url, init) => { const r = await fetch(url, init); if (!r.ok) throw Error('request failed'); return r.json(); } });` : 'OpenVibeActionCenter.open(options);'}
</script></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://fixture');
    if (serveCss(req, res)) return;
    if (['/action-center.js', '/dock-runs.js'].includes(u.pathname)) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(__dirname, '..', u.pathname.slice(1))));
    }
    if (u.pathname.startsWith('/api/') && u.pathname.endsWith('/retry') && holdRetry) { assert.equal(req.method, 'POST'); retries++; heldRetries.push(res); return; }
    if (u.pathname.startsWith('/api/')) {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        if (u.pathname.endsWith('/retry')) { assert.equal(req.method, 'POST'); retries++; return setTimeout(() => res.end('{}'), 30); }
        if (u.pathname.endsWith('/clear')) { assert.equal(req.method, 'POST'); cleared = true; clears++; }
        else {
            reads++;
            if (holdNext) { holdNext = false; const old = JSON.stringify(snapshot()); held = () => { res.end(old); held = null; }; return; }
        }
        return res.end(JSON.stringify(snapshot()));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html(u.searchParams.get('mode'), u.searchParams.get('theme'), u.searchParams.has('readonly')));
});
(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-failure-groups-')) });
    try {
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) for (const mode of ['center', 'dock']) {
            cleared = false; fixture = null; reads = retries = clears = 0;
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 900 });
            const base = `http://127.0.0.1:${server.address().port}/?mode=${mode}&theme=${theme}`;
            const row = mode === 'center' ? '.ovac-list .ovac-item' : '.ovdk-runs > .ovdk-run';
            const details = mode === 'center' ? '.ovac-repeats' : '.ovdk-run-repeats';
            const retry = mode === 'center' ? '[data-do="retry"]' : '.ovdk-run-actions button';
            const clear = mode === 'center' ? '[data-act="clear"]' : '.ovdk-run-clear';
            const wait = expr => p.evaluate(`new Promise(resolve => { const end = Date.now() + 10000; function check() { if (${expr}) return resolve(true); if (Date.now() > end) return resolve(false); requestAnimationFrame(check); } check(); })`);
            try {
                await p.goto(base);
                assert.ok(await wait(`document.querySelector('${details}')`), `${mode} loaded`);
                assert.equal(await p.evaluate(`document.querySelectorAll('${row}').length`), 1);
                assert.match(await p.evaluate(`document.querySelector('${row}').textContent`), /AI was resting/);
                assert.match(await p.evaluate(`document.querySelector('${details} summary').textContent`), /19 times.*4 d/);
                assert.ok(await p.evaluate(`document.documentElement.scrollWidth <= innerWidth`), `${mode} ${width} fits`);
                assert.ok(await p.evaluate(`document.querySelector('${details} summary').getBoundingClientRect().height >= 44`));
                if (process.env.OV_AGENT_SHOTS) {
                    fs.mkdirSync(process.env.OV_AGENT_SHOTS, { recursive: true });
                    const shot = await p.send('Page.captureScreenshot', { format: 'png' });
                    fs.writeFileSync(path.join(process.env.OV_AGENT_SHOTS, `${mode}-${width}-${theme}.png`), Buffer.from(shot.data, 'base64'));
                }
                await p.evaluate(`document.querySelector('${details} summary').click(); document.querySelector('${details} summary').focus()`);
                assert.equal(await p.evaluate(`document.querySelectorAll('${details} a').length`), 19);
                const before = reads;
                await p.evaluate(`window.oldSummary = document.querySelector('${details} summary')`);
                await p.evaluate(mode === 'center' ? `document.querySelector('[data-act="refresh"]').click()` : 'ui.refresh()');
                assert.ok(await wait(`!window.oldSummary.isConnected && document.querySelector('${details}[open]') && document.activeElement === document.querySelector('${details} summary')`), 'refresh keeps expansion and focus');
                assert.ok(reads > before);
                holdNext = true;
                await p.evaluate(`document.querySelector('${retry}').click(); document.querySelector('${retry}').click()`);
                assert.ok(await wait(`document.querySelector('${retry}').disabled`));
                await p.settle();
                assert.equal(retries, 1, 'one click or a double tap starts one retry');
                const end = Date.now() + 10000;
                while (!held && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20));
                assert.ok(held, 'the post-retry refresh holds a stale failure snapshot');
                const finished = await p.evaluate('window.finishedReads');
                await p.evaluate(`document.querySelector('${clear}').click()`);
                assert.ok(await wait(`!document.querySelector('${row}')`));
                assert.equal(clears, 1);
                held();
                assert.ok(await wait(`window.finishedReads > ${finished}`));
                await p.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
                assert.equal(await p.evaluate(`document.querySelectorAll('${row}').length`), 0, 'a stale refresh cannot restore cleared failures');
                assert.deepEqual(p.state.errors, [], 'no browser errors');
                cleared = false;
                // retry-repaint: a repaint while a retry is out puts a new node in the row's place. The new node shows
                // the retry as busy and a click on it sends nothing; the answer lands on the row on screen.
                await p.goto(base);
                assert.ok(await wait(`document.querySelector('${retry}') && !document.querySelector('${retry}').disabled`), 'retry ready');
                retries = 0; holdRetry = true;
                await p.evaluate(`window.oldRow = document.querySelector('${row}'); document.querySelector('${retry}').click()`);
                const until = Date.now() + 10000;
                while (!heldRetries.length && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 20));
                assert.equal(heldRetries.length, 1, 'the retry is out');
                await p.evaluate(mode === 'center' ? `document.querySelector('[data-act="refresh"]').click()` : 'ui.refresh()');
                assert.ok(await wait(`!window.oldRow.isConnected && document.querySelector('${retry}')`), 'the repaint replaced the row');
                await p.evaluate(`document.querySelector('${retry}').click()`);
                await p.settle();
                assert.equal(retries, 1, 'a click on the repainted row sends no second retry');
                assert.ok(await p.evaluate(`document.querySelector('${retry}').disabled && document.querySelector('${retry}').getAttribute('aria-busy') === 'true'`), 'the repainted row shows the retry as busy');
                answerRetries(500); holdRetry = false;
                assert.ok(await wait(`!document.querySelector('${retry}').disabled`), 'a failed retry gives the repainted row its button back');
                if (mode === 'center') assert.match(await p.evaluate(`document.querySelector('${row} .ovac-err').textContent`), /Retry did not start/);
                // summary-only: no run_error and no error, so the summary is the reason shown, not nothing or a generic line.
                fixture = [summaryOnly];
                await p.goto(base);
                assert.ok(await wait(`document.querySelector('${row}')`), 'summary-only loaded');
                assert.match(await p.evaluate(`document.querySelector('${row}').textContent`), /The build stopped: the disk is full\./, 'summary-only: the given reason shows');
                // same-id-separate-services and dated-link-focus: only alpha's repeats are open and its second dated
                // receipt has focus; a repaint keeps exactly that, by service, id and receipt, not by id alone.
                fixture = [alpha, beta];
                await p.goto(base);
                assert.ok(await wait(`document.querySelectorAll('${row}').length === 2`), 'both services listed');
                const alphaRow = `${row}[data-service="ai"]`, betaRow = `${row}[data-service="codes"]`;
                await p.evaluate(`document.querySelector('${alphaRow} ${details} summary').click()`);
                await p.evaluate(`window.oldLink = document.querySelectorAll('${alphaRow} ${details} a')[1]; window.oldLink.focus()`);
                assert.ok(await p.evaluate('document.activeElement === window.oldLink'), 'the second dated link has focus');
                await p.evaluate(mode === 'center' ? `document.querySelector('[data-act="refresh"]').click()` : 'ui.refresh()');
                assert.ok(await wait(`!window.oldLink.isConnected && document.querySelector('${alphaRow} ${details}')`), 'the repaint replaced the rows');
                assert.ok(await p.evaluate(`document.querySelector('${alphaRow} ${details}').open`), 'same-id-separate-services: alpha stays open');
                assert.equal(await p.evaluate(`document.querySelector('${betaRow} ${details}').open`), false, 'same-id-separate-services: beta stays closed');
                assert.ok(await p.evaluate(`document.activeElement === document.querySelectorAll('${alphaRow} ${details} a')[1]`), 'dated-link-focus: the same receipt link keeps focus');
                fixture = null;
                await p.goto(base + '&readonly=1');
                assert.ok(await wait(`document.querySelector('${details}')`));
                assert.equal(await p.evaluate(`document.querySelectorAll('${retry}').length`), 0, 'read-only cannot retry');
                assert.ok(await p.evaluate(`!document.querySelector('${clear}') || document.querySelector('${clear}').hidden`), 'read-only cannot clear');
            } finally { if (held) held(); fixture = null; holdNext = false; holdRetry = false; answerRetries(200); await p.close(); await context.dispose(); }
            console.log(`${mode}: ${width}px ${theme}, grouping, retry, clear, summary reason, focus by receipt, identity by service and read-only passed`);
        }
    } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(err => { console.error(err); server.close(); process.exitCode = 1; });
