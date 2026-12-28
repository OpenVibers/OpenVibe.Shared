'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { findChrome } = require('../browser-harness');
let pw;
try { pw = require('playwright'); } catch {}
if (!pw || !findChrome() || process.env.OV_SKIP_BROWSER === '1') {
    if (process.env.OV_REQUIRE_CHROME === '1') throw Error('Chrome and Playwright are required');
    console.log('session buttons: skipped (browser unavailable)'); process.exit(0);
}
const root = path.join(__dirname, '..');
const fixture = { empty: false, unknown: false, failOptions: false, failRuns: false };
const approvals = [];
const runs = [
    { ref: 'actor:one', title: 'Actor session', agent: { id: 'openvibe-runtime', product: 'actor', harness: 'openvibe' }, kind: 'task', status: 'done' },
    { ref: 'actor:two', title: 'Personal agent session', agent: { id: 'agt_personal', product: 'actor', harness: 'codex' }, kind: 'task', status: 'done' },
    { ref: 'chat:three', title: 'Chat session', agent: { id: 'chat', product: 'chat' }, kind: 'chat', status: 'done' },
];
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://test');
    const file = path.join(root, u.pathname);
    if (/^\/[\w-]+\.(js|css)$/.test(u.pathname) && fs.existsSync(file)) {
        res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(u.pathname === '/ov-session.js' && process.env.OV_SESSION_SCRIPT || file));
    }
    if (u.pathname === '/') return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}#host{height:100vh}.ovse.is-wide.is-drawer{grid-template-columns:460px minmax(0,1fr)!important}</style><div id="host"></div><script src="/ov-session.js"></script><script>
window.surface=OpenVibeSession.mount(document.querySelector('#host'),{base:location.origin+'/frame',token:'signed-in-fixture',actor:true,sibling:f=>'/'+f});
window.trace=[];window.responses=[];const inputEnds=new WeakMap();
['pointerup','keyup','keydown'].forEach(type=>document.addEventListener(type,e=>{const b=e.target.closest('button');if(b&&(type==='pointerup'||type==='keyup'&&e.key===' '||type==='keydown'&&e.key==='Enter'))inputEnds.set(b,performance.now());},true));
['pointerdown','pointerup','click'].forEach(type=>document.addEventListener(type,e=>{const b=e.target.closest('button');window.trace.push({type,button:b&&b.className,top:document.elementFromPoint(e.clientX,e.clientY)?.closest('button')?.className});},true));
document.addEventListener('click',e=>{const b=e.target.closest('.ovse-actor-who,.ovse-agents-fold');if(!b)return;const click=performance.now(),start=inputEnds.get(b)??click;inputEnds.delete(b);requestAnimationFrame(()=>responses.push({control:b.matches('.ovse-agents-fold')?'chooser':b.closest('.ovse-ai-row')?'your':'actor',ms:performance.now()-start,clickMs:click-start,visibility:document.visibilityState,selected:b.getAttribute('aria-pressed'),expanded:b.getAttribute('aria-expanded'),panel:!document.querySelector('.ovse-agent-list').hidden}));},true);
</script>`);
    res.setHeader('Content-Type', 'application/json');
    if (u.pathname.includes('/approvals/')) {
        let body = ''; req.on('data', chunk => { body += chunk; });
        req.on('end', () => { approvals.push({ path: u.pathname, ...JSON.parse(body) }); res.end('{}'); }); return;
    }
    if (u.pathname === '/frame/actor') return res.end(JSON.stringify({ id: 'mine', name: 'Actor', status: 'resting' }));
    if (u.pathname === '/frame/run-options') {
        if (fixture.failOptions) { res.statusCode = 503; return res.end('{"error":"Offline"}'); }
        return res.end(JSON.stringify({ agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }, { id: 'actor', name: 'Actor', kind: 'actor' }, { id: 'codes', name: 'Codes', kind: 'codes' }, { id: 'codex', name: 'Codex', kind: 'harness', available: fixture.unknown ? undefined : !fixture.empty }], places: [] }));
    }
    if (u.pathname === '/frame/runs') {
        if (fixture.failRuns) { res.statusCode = 503; return res.end('{"error":"Offline"}'); }
        return res.end(JSON.stringify({ runs: runs.filter(r => !u.searchParams.get('q') || r.title.includes(u.searchParams.get('q'))), partial: [] }));
    }
    if (/\/runs\/.+\/steps$/.test(u.pathname)) return res.end('{"steps":[]}');
    if (/\/runs\//.test(u.pathname)) return res.end(JSON.stringify(runs.find(r => u.pathname.endsWith(encodeURIComponent(r.ref))) || runs[0]));
    return res.end('{}');
});
(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        const failures = [];
        for (const engine of process.env.OV_SESSION_ENGINE ? [process.env.OV_SESSION_ENGINE] : process.env.OV_SESSION_FIREFOX === '1' ? ['chromium', 'firefox'] : ['chromium']) {
            Object.assign(fixture, { empty: false, unknown: false, failOptions: false, failRuns: false });
            runs[0].title = 'Actor session';
            runs.splice(3); approvals.length = 0;
            const browser = await pw[engine].launch(engine === 'chromium' ? { executablePath: findChrome(), args: ['--no-sandbox'] } : {});
            try {
                const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, hasTouch: true });
                page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(90000);
                await page.route('https://**/*', route => route.fulfill({ contentType: 'text/html', body: '<p>Connect your agent</p>' }));
                await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' });
                const actor = page.locator('.ovse-actor:not(.ovse-ai-row):not(.ovse-codes):not(.ovse-all) > .ovse-actor-who');
                await actor.waitFor();
                await page.waitForFunction(() => document.querySelectorAll('.ovse-row:not(.is-ghost)').length === 3);
                const refresh = async () => {
                    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/frame/actor');
                    await page.evaluate(() => surface.refresh()); await (await response).finished();
                    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
                };
                await page.evaluate(() => { window.before = document.querySelector('.ovse-actor-who'); });
                const b = await actor.boundingBox();
                await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
                await page.mouse.down();
                await refresh();
                await page.mouse.up();
                const trace = await page.evaluate(() => ({ same: before === document.querySelector('.ovse-actor-who'), events: trace, selected: document.querySelector('.ovse-actor-who').getAttribute('aria-pressed') }));
                console.log(engine + ' pointer trace: ' + JSON.stringify(trace));
                try {
                    assert.equal(trace.same, true, 'Actor keeps its button between pointerdown and pointerup');
                    assert.equal(trace.selected, 'true', 'Actor receives the click after a refresh');
                    assert.deepEqual(trace.events.filter(e => /ovse-actor-who/.test(e.button)).map(e => e.type), ['pointerdown', 'pointerup', 'click']);
                } catch (err) { failures.push(engine + ': ' + err.message); }
                if (failures.length) continue;
                await page.waitForFunction(() => document.querySelectorAll('.ovse-row').length === 2);
                assert.deepEqual(await page.locator('.ovse-row b').allTextContents(), ['Actor session', 'Personal agent session'], 'Actor includes runtime and personal-agent IDs from its API');
                const ai = page.locator('.ovse-ai-row button'), arrow = page.locator('.ovse-agents-fold');
                await ai.click(); await page.locator('.ovse-agent-list [data-agent="codex"]').waitFor();
                assert.equal(await ai.getAttribute('aria-pressed'), 'true', 'Your AI shows connected agents inline');
                await page.waitForFunction(() => document.querySelectorAll('.ovse-row').length === 1);
                assert.deepEqual(await page.locator('.ovse-row b').allTextContents(), ['Personal agent session'], 'Your AI finds the personal harness in Actor runs');
                await actor.focus(); await page.keyboard.down('Space'); await refresh(); await page.keyboard.up('Space');
                assert.equal(await actor.getAttribute('aria-pressed'), 'true', 'Space still selects Actor through a refresh');
                assert.equal(await actor.evaluate(b => b === document.activeElement), true, 'refresh keeps keyboard focus');
                await arrow.focus(); await page.keyboard.press('Enter');
                assert.equal(await page.locator('.ovse-agent-list [data-agent]').count(), 4, 'Enter on the arrow opens every agent');
                await page.locator('[data-agent="auto"]').click();
                const row = page.locator('.ovse-row').first(), box = await row.boundingBox();
                await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
                runs[0].title = 'Actor session updated'; await refresh(); await page.mouse.up();
                await page.waitForFunction(() => surface.state.ref === 'actor:one');
                console.log(engine + ': a session row receives its click while its title refreshes');
                // Chrome runs a new pointerdown before the last press's queued release (the mouse is always pointer 1): that
                // late release must not end the new press, or the refresh replaces the pressed row and its click is lost.
                await page.evaluate(() => { window.firstRow = () => [...document.querySelectorAll('.ovse-row')].find(r => r.__run && r.__run.ref === 'actor:one'); });
                await page.waitForFunction(() => firstRow().querySelector('b').textContent === 'Actor session updated');
                await page.evaluate(async () => {
                    const row = firstRow();
                    const press = type => row.dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, composed: true }));
                    press('pointerdown'); press('pointerup'); press('pointerdown');
                    await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
                    window.pressedRow = row; window.pressedTitle = row.querySelector('b');
                });
                runs[0].title = 'Actor session again';
                const listed = page.waitForResponse(r => new URL(r.url()).pathname === '/frame/runs');
                await refresh(); await (await listed).finished();
                await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
                assert.deepEqual(await page.evaluate(() => [pressedTitle.isConnected, pressedTitle.textContent]), [true, 'Actor session updated'], 'a second press keeps its row through a refresh after the first press\'s late release');
                await page.evaluate(() => pressedRow.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true, composed: true })));
                await page.waitForFunction(() => pressedRow.querySelector('b').textContent === 'Actor session again');
                await page.locator('.ovse-new').click();
                assert.equal(await page.evaluate(() => surface.state.ref), null, 'New clears the open session');
                const waiting = { ref: 'actor:waiting', title: 'Approval session', agent: { id: 'openvibe-runtime', product: 'actor' }, kind: 'task', status: 'waiting', waiting: { for: 'approval', approval: 'first' } };
                runs.push(waiting); await refresh();
                const approve = page.getByRole('button', { name: 'Approve: Approval session', exact: true });
                const approvalBox = await approve.boundingBox();
                await page.mouse.move(approvalBox.x + approvalBox.width / 2, approvalBox.y + approvalBox.height / 2); await page.mouse.down();
                waiting.cost = { usd: .01 }; await refresh(); await page.mouse.up();
                await page.getByText('Approved', { exact: true }).waitFor();
                assert.deepEqual(approvals[0], { path: '/frame/runs/actor%3Awaiting/approvals/first', answer: 'approve' }, 'Approve keeps its click through a session update');
                waiting.waiting.approval = 'second'; await refresh();
                waiting.waiting.approval = 'third'; await refresh();
                await page.getByRole('button', { name: 'Not now: Approval session', exact: true }).click();
                await page.getByText('Declined', { exact: true }).waitFor();
                assert.deepEqual(approvals[1], { path: '/frame/runs/actor%3Awaiting/approvals/third', answer: 'decline' }, 'Not now answers the new approval, even when its label is unchanged');
                runs.pop(); await refresh();
                const search = page.getByPlaceholder('Search your sessions');
                await search.fill('missing'); await page.getByText('Nothing matches.', { exact: true }).waitFor();
                await search.fill(''); await row.waitFor();
                assert.equal(await search.evaluate(b => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(b).font; return c.measureText(b.placeholder).width <= b.clientWidth - 24; }), true, 'Search your sessions fits without truncation');
                fixture.failRuns = true; await refresh(); await page.getByRole('button', { name: 'Retry loading sessions', exact: true }).waitFor();
                fixture.failRuns = false; await page.getByRole('button', { name: 'Retry loading sessions', exact: true }).click();
                await page.getByRole('button', { name: 'Retry loading sessions', exact: true }).waitFor({ state: 'detached' });
                console.log(engine + ': search filters, New clears, and failed session loading retries');
                fixture.empty = true; await page.reload({ waitUntil: 'domcontentloaded' }); await ai.click();
                await page.getByText('No agents connected yet. Connect a coding agent on your computer to use it here.').waitFor();
                const popup = page.waitForEvent('popup'); await page.getByRole('link', { name: 'Connect an agent', exact: true }).click();
                const connected = await popup; await connected.waitForLoadState('domcontentloaded');
                assert.equal(new URL(connected.url()).origin + new URL(connected.url()).pathname, 'https://openvibe.codes/setup', 'Connect an agent opens setup'); await connected.close();
                await page.bringToFront();
                fixture.empty = false; fixture.failOptions = true; await page.reload({ waitUntil: 'domcontentloaded' }); await arrow.click();
                await page.getByRole('button', { name: 'Retry loading agents', exact: true }).waitFor();
                fixture.failOptions = false; await page.getByRole('button', { name: 'Retry loading agents', exact: true }).click();
                await page.locator('[data-agent="codex"]').waitFor();
                assert.equal(await arrow.getAttribute('aria-expanded'), 'true', 'retry keeps the full agent list open');
                fixture.unknown = true; await page.reload({ waitUntil: 'domcontentloaded' }); await ai.click();
                await page.getByText('Some agent connections could not be checked. Try again.').waitFor();
                assert.equal(await page.getByText('No agents connected yet.', { exact: false }).count(), 0, 'unknown readiness is not reported as absent');
                fixture.unknown = false; await page.getByRole('button', { name: 'Retry loading agents', exact: true }).click();
                await page.locator('[data-agent="codex"]').waitFor();
                await page.locator('[data-agent="codex"]').click(); await page.reload({ waitUntil: 'domcontentloaded' }); await arrow.click();
                const painted = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
                await painted();
                assert.equal(await page.locator('[data-agent="codex"]').getAttribute('aria-pressed'), 'true', 'chosen agent stays lit after reload');
                await page.waitForFunction(() => document.querySelector('.ovse-row b')?.textContent === 'Personal agent session');
                assert.deepEqual(await page.locator('.ovse-row b').allTextContents(), ['Personal agent session'], 'selected harness filters real Actor run shapes after reload');
                console.log(engine + ': missing agents offer a working connection link and failed agent loading retries');
                // The surface narrowed in the same turn the sessions are asked for (before its ResizeObserver runs): they
                // open as the phone's drawer, not as the wide column it had a moment ago.
                const narrowed = await page.evaluate(() => { const host = document.querySelector('#host'), w = document.querySelector('.ovse'); host.style.width = '390px'; surface.drawer(true); const open = w.classList.contains('is-drawer') && !w.classList.contains('is-wide'); surface.drawer(false); host.style.width = ''; return open; });
                assert.equal(narrowed, true, 'the sessions open as the phone drawer right after the surface narrows');
                await page.setViewportSize({ width: 390, height: 900 });
                await page.evaluate(() => surface.drawer(true));
                // Finish opening the phone drawer before timing its controls, independently of resizing the window.
                await page.locator('.ovse-drawer').evaluate(async drawer => {
                    await Promise.all(drawer.getAnimations({ subtree: true }).filter(a => a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {})));
                });
                await painted(); await painted();
                // Observe each answer before the next input changes which control is selected.
                await actor.tap(); await painted(); await ai.tap(); await painted(); await arrow.tap(); await painted();
                assert.equal(await arrow.getAttribute('aria-expanded'), 'true', 'touch opens the full chooser');
                await page.locator('.ovse-agent-list').press('Escape');
                assert.equal(await arrow.getAttribute('aria-expanded'), 'false', 'Escape closes the chooser');
                await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
                const timings = await page.evaluate(() => responses);
                assert.ok(timings.length >= 4, 'the arrow click and all three taps produce timing samples: ' + JSON.stringify({ timings, trace: await page.evaluate(() => trace) }));
                assert.ok(timings.every(t => t.ms < 100), 'every pill and arrow responds by the next frame within 100 ms: ' + JSON.stringify(timings));
                assert.deepEqual([...new Set(timings.map(t => t.control))].sort(), ['actor', 'chooser', 'your'], 'all three controls are timed');
                assert.ok(timings.every(t => t.control === 'chooser' ? t.expanded === 'true' && t.panel : t.selected === 'true'), 'each control has visibly answered by its timed frame: ' + JSON.stringify(timings));
                console.log(engine + ': touch and keyboard choose agents; next-frame responses ' + JSON.stringify(timings));
            } finally { await browser.close(); }
        }
        assert.deepEqual(failures, []);
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
