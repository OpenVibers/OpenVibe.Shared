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
    console.log('session page bar: skipped (browser unavailable)'); process.exit(0);
}
const root = path.join(__dirname, '..'), actions = [];
const run = { ref: 'codes:one', title: 'Update the settings page', kind: 'code', status: 'running', cost: { usd: 0.04 }, agent: { id: 'codex', name: 'Codex' }, url: 'https://openvibe.codes/t/one' };
const steps = [
    { seq: 1, kind: 'tool', status: 'done', from: 'agent', tool_call: { name: 'Edit', input: { file_path: 'settings.html', old_string: '<h1>Settings</h1>', new_string: '<h1>Your settings</h1>' } } },
    { seq: 2, kind: 'child', status: 'done', from: 'agent', title: 'Check the settings page', child_run: 'codes:child' },
];
const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://test'), file = path.join(root, u.pathname);
    if (/^\/[\w-]+\.(js|css)$/.test(u.pathname) && fs.existsSync(file)) {
        res.setHeader('Content-Type', file.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(file));
    }
    if (u.pathname === '/') return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>body{margin:0}#host{height:100vh}</style><div id="host"></div><script src="/ov-session.js"></script><script>
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}});
window.surface=OpenVibeSession.mount(document.querySelector('#host'),{base:location.origin+'/frame',token:'signed-in-fixture',actor:true,open:'codes:one',sibling:f=>'/'+f});
</script>`);
    res.setHeader('Content-Type', 'application/json');
    if (req.method !== 'GET') {
        let body = ''; for await (const chunk of req) body += chunk;
        actions.push({ path: u.pathname, method: req.method });
        if (req.method === 'PATCH') { run.title = JSON.parse(body).title; return res.end(JSON.stringify({ title: run.title })); }
        return res.end(JSON.stringify({ url: 'https://openvibe.codes/r/test-replay', ok: true }));
    }
    if (u.pathname === '/frame/runs') return res.end(JSON.stringify({ runs: [run], partial: [] }));
    if (u.pathname === '/frame/actor') return res.end('{"id":"actor_test","name":"Actor","status":"resting"}');
    if (u.pathname.endsWith('/steps')) return res.end(JSON.stringify({ steps: u.pathname.includes('codes%3Achild') ? [] : steps }));
    if (u.pathname.startsWith('/frame/runs/')) return res.end(JSON.stringify(u.pathname.includes('codes%3Achild') ? { ...run, ref: 'codes:child', title: 'Check the settings page', status: 'done' } : run));
    return res.end('{}');
});
(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        for (const engine of process.env.OV_SESSION_ENGINE ? [process.env.OV_SESSION_ENGINE] : process.env.OV_SESSION_FIREFOX === '1' ? ['chromium', 'firefox'] : ['chromium']) {
            actions.length = 0;
            const browser = await pw[engine].launch(engine === 'chromium' ? { executablePath: findChrome(), args: ['--no-sandbox'] } : {});
            try {
                const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
                page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(90000);
                await page.route('https://**/*', route => route.fulfill({ contentType: 'text/html', body: '<p>The session page</p>' }));
                await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' });
                const changes = page.locator('.ovse-chg'); await changes.waitFor();
                await page.evaluate(() => { window.presses = []; for (const type of ['pointerdown', 'pointerup', 'click']) document.querySelector('.ovse-chg').addEventListener(type, () => presses.push(type)); });
                const box = await changes.boundingBox();
                await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
                // A running session redraws this bar every second. Keep the press through that tick.
                await page.waitForTimeout(1200); await page.mouse.up();
                assert.deepEqual(await page.evaluate(() => presses), ['pointerdown', 'pointerup', 'click'], 'Changes keeps its click through the running-session tick');
                await page.getByRole('dialog', { name: 'What it changed · 1 file', exact: true }).waitFor();
                await page.getByRole('dialog').getByText('settings.html', { exact: true }).click();
                await page.getByRole('table', { name: 'Changes to settings.html' }).waitFor();
                await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
                await page.locator('.ovse-child').click();
                await page.waitForFunction(() => surface.state.ref === 'codes:child');
                await page.getByRole('button', { name: 'Back to the session it helps', exact: true }).click();
                await page.waitForFunction(() => surface.state.ref === 'codes:one');
                await page.locator('.ovse-stat-use').click(); await page.getByRole('dialog', { name: 'Usage', exact: true }).waitFor(); await page.keyboard.press('Escape');
                // A picker just closed stays in the page, inert, for its 260 ms exit: the row is the open picker's.
                const menu = async name => { await page.locator('.ovse-more').click(); await page.locator('.ovp:not([inert])').getByText(name, { exact: true }).click(); };
                await menu('Copy the link'); assert.equal(await page.evaluate(() => copied), run.url, 'Copy writes the session URL');
                const [ownPage] = await Promise.all([page.waitForEvent('popup'), menu('Open its own page')]); await ownPage.waitForLoadState('domcontentloaded'); assert.equal(ownPage.url(), run.url); await ownPage.close();
                await menu('What it changed'); await page.getByRole('dialog', { name: 'What it changed · 1 file', exact: true }).waitFor(); await page.keyboard.press('Escape');
                await menu('Rename'); await page.getByRole('textbox', { name: 'Name this session', exact: true }).fill('Settings updated'); await page.keyboard.press('Enter');
                await page.waitForFunction(() => surface.state.run.title === 'Settings updated');
                await menu('Share a replay'); await page.waitForFunction(() => copied === 'https://openvibe.codes/r/test-replay');
                await menu('Stop sharing the replay');
                await page.waitForFunction(() => document.body.textContent.includes('Not shared any more'));
                await menu('Stop it'); await page.waitForFunction(() => document.body.textContent.includes('Stopping'));
                assert.ok(actions.some(a => a.path.endsWith('/stop') && a.method === 'POST'), 'Stop reaches the run stop API');
                assert.ok(actions.some(a => a.path.endsWith('/replay') && a.method === 'DELETE'), 'Stop sharing revokes the replay');
                await menu('New session'); assert.equal(await page.evaluate(() => surface.state.ref), null, 'New session clears the page');
                await page.locator('.ovse-ai-row button').click(); await page.locator('.ovse-ai-settings').click();
                await page.getByRole('dialog', { name: 'Your AI', exact: true }).locator('.ovse-yai-r b').getByText('Actor', { exact: true }).click();
                await page.getByRole('dialog', { name: 'Actor, your agent', exact: true }).getByRole('button', { name: 'Pause Actor', exact: true }).click();
                await page.getByRole('dialog', { name: 'Actor, your agent', exact: true }).waitFor({ state: 'detached' });
                assert.ok(actions.some(a => a.path.endsWith('/actor/pause')), 'AI settings keeps Actor settings and Pause reachable');
                console.log(engine + ': native clicks open changes, file diffs, child/back and usage; copy/open, rename, share/unshare, Stop and New work');
            } finally { await browser.close(); }
        }
    } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(e => { console.error(e.stack || String(e)); process.exitCode = 1; });
