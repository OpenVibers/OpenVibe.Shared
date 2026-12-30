'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
// Cross-repository acceptance: ACTOR_TEST_HOST_ROOT points to an installed Actor worktree.
// The hermetic session and navbar regressions run without this optional host.
// ACTOR_TEST_HOST_ROOT=/path/to/OpenVibe.Actor OV_SESSION_FIREFOX=1 ov test test/actor-sidebar-buttons-open-their-panels.test.js
const actorRoot = process.env.ACTOR_TEST_HOST_ROOT && path.resolve(process.env.ACTOR_TEST_HOST_ROOT);
if (!actorRoot) { console.log('Actor host acceptance: skipped (set ACTOR_TEST_HOST_ROOT to an installed Actor worktree)'); process.exit(0); }
const { boot, done } = require(path.join(actorRoot, 'test/helpers/boot'));
const pw = require(require.resolve('playwright-core', { paths: [actorRoot] }));
const { findChrome } = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1') { process.stdout.write('session controls: skipped (browser disabled)\n'); process.exit(0); }
// Serve this Shared checkout inside the actual signed-in /chat page.
const shared = path.resolve(__dirname, '..');
const output = process.env.ACTOR_SCREENSHOT_DIR;
const agents = [{ id: 'auto', name: 'Auto', kind: 'auto' }, { id: 'actor', name: 'Actor', kind: 'actor' }, { id: 'codes', name: 'Codes', kind: 'codes' }, { id: 'codex', name: 'Codex', kind: 'harness', available: true }, { id: 'claude-code', name: 'Claude Code', kind: 'harness', available: false }];
const runs = [{ ref: 'actor:one', title: 'Actor session', agent: { id: 'openvibe-runtime', product: 'actor', harness: 'openvibe' }, kind: 'task', status: 'done' }, { ref: 'actor:two', title: 'Personal agent session', agent: { id: 'agt_personal', product: 'actor', harness: 'codex' }, kind: 'task', status: 'done' }, { ref: 'chat:three', title: 'Chat session', agent: { id: 'chat', product: 'chat' }, kind: 'chat', status: 'done' }];
(async () => {
    const t = await boot(); t.config.baseUrl = t.base;
    const user = t.network.addUser('sessions-tester');
    if (output) fs.mkdirSync(output, { recursive: true });
    try {
        for (const engine of process.env.OV_SESSION_ENGINE ? [process.env.OV_SESSION_ENGINE] : process.env.OV_SESSION_FIREFOX === '1' ? ['chromium', 'firefox'] : ['chromium']) {
            const browser = await pw[engine].launch(engine === 'chromium' ? { executablePath: findChrome(), args: ['--no-sandbox', '--disable-dev-shm-usage'] } : {});
            try {
                for (const [width, scheme] of (engine === 'chromium' ? [[390, 'dark'], [390, 'light'], [1280, 'dark'], [1280, 'light']] : [[1280, 'dark']]).filter(([w, s]) => (!process.env.OV_SESSION_WIDTH || w === Number(process.env.OV_SESSION_WIDTH)) && (!process.env.OV_SESSION_SCHEME || s === process.env.OV_SESSION_SCHEME))) {
                    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, hasTouch: width === 390 });
                    const [name, ...rest] = t.signIn(user).split('=');
                    await context.addCookies([{ name, value: rest.join('='), url: t.base }]);
                    await context.addInitScript(() => {
                        let api;
                        Object.defineProperty(window, 'OpenVibeSession', { configurable: true, get: () => api, set(value) { api = value; const mount = value.mount; value.mount = function (...args) { window.sessionSurface = mount.apply(this, args); return window.sessionSurface; }; } });
                        window.pointerTrace = [];
                        for (const type of ['pointerdown', 'pointerup', 'click']) document.addEventListener(type, e => {
                            const b = e.target.closest('button, a');
                            window.pointerTrace.push({ type, label: b && (b.getAttribute('aria-label') || b.textContent), top: document.elementFromPoint(e.clientX, e.clientY)?.closest('button, a')?.getAttribute('aria-label') });
                        }, true);
                    });
                    await context.route('**/*', async route => {
                        const u = new URL(route.request().url());
                        if (shared && /^\/shared\/[\w.-]+\.(js|css)$/.test(u.pathname)) {
                            const file = path.join(shared, path.basename(u.pathname));
                            if (fs.existsSync(file)) return route.fulfill({ path: file, contentType: file.endsWith('.css') ? 'text/css' : 'text/javascript' });
                        }
                        if (u.hostname === 'openvibe.network' && u.pathname.startsWith('/api/frame/')) {
                            const p = u.pathname.slice('/api/frame'.length);
                            let json = {};
                            if (p === '/actor') json = { id: 'actor_test', name: 'Actor', status: 'resting' };
                            if (p === '/run-options') json = { agents, places: [] };
                            if (p === '/runs') json = { runs: runs.filter(r => !u.searchParams.get('q') || r.title.toLowerCase().includes(u.searchParams.get('q').toLowerCase())), partial: [] };
                            if (/^\/runs\/[^/]+$/.test(p)) json = runs.find(r => p.endsWith(encodeURIComponent(r.ref))) || runs[0];
                            if (p.endsWith('/steps')) json = { steps: [] };
                            if (p.endsWith('/wallet/api/v1/me/wallet')) json = { balances: { coins: { amount: '100', scale: 0, currency: 'opencoins' }, vibes: { amount: '400', scale: 0, currency: 'vibes-bits' }, balance: { amount: '0', scale: 9, currency: 'USD' } } };
                            return route.fulfill({ json });
                        }
                        if (u.origin !== t.base) return route.fulfill({ status: 404, json: {} });
                        return route.continue();
                    });
                    const page = await context.newPage(), errors = [];
                    page.on('pageerror', e => { errors.push(e.message); process.stderr.write(`${engine} page error: ${e.message}\n`); });
                    page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(90000);
                    await page.goto(t.base + '/chat', { waitUntil: 'domcontentloaded', timeout: 60000 });
                    await page.waitForFunction(() => !!window.sessionSurface, null, { timeout: 90000 });
                    await page.waitForFunction(() => !!window.OpenVibeThemeLoader);
                    await page.evaluate(s => OpenVibeThemeLoader.apply(s === 'light' ? 'daylight' : 'vibe'), scheme);
                    if (width === 1280) await page.addStyleTag({ content: '.ovse.is-wide.is-drawer{grid-template-columns:460px minmax(0,1fr)}' });
                    const toggle = page.locator('#ovnav-lead');
                    await toggle.waitFor();
                    const blocked = await page.locator('.openvibe-navbar button, .openvibe-navbar a').evaluateAll(bs => bs.filter(b => { const r = b.getBoundingClientRect(); return r.width && r.height && !b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }).map(b => b.id));
                    assert.deepEqual(blocked, [], 'every navbar control receives its own tap');
                    const activate = async selector => page.locator(selector)[width === 390 ? 'tap' : 'click']();
                    await activate('#openvibe-brand-btn'); await page.locator('.ovdrop[role="menu"]').waitFor();
                    assert.ok(await page.locator('.ovdrop a[href="/tasks"]').count(), 'site name opens its page links');
                    await page.keyboard.press('Escape'); await page.locator('.ovdrop').waitFor({ state: 'detached' });
                    await activate('#openvibe-burger'); await page.locator('.ovs.is-open').waitFor();
                    await page.getByRole('button', { name: 'Close the menu', exact: true }).last().click();
                    await page.locator('.ovs.is-open').waitFor({ state: 'detached' });
                    await activate('#openvibe-avatar-btn'); await page.locator('.ovs.is-open [data-tab="you"][aria-selected="true"]').waitFor();
                    await page.keyboard.press('Escape'); await page.locator('.ovs.is-open').waitFor({ state: 'detached' });
                    await activate('#openvibe-chips-all'); await page.locator('.ov-wallet').waitFor();
                    await page.keyboard.press('Escape'); await page.locator('.ov-wallet').waitFor({ state: 'detached' });
                    process.stdout.write(`${engine} ${width} ${scheme}: site pages, menu, account and balances open and close\n`);
                    if (width === 390) await toggle.tap();
                    const actor = page.locator('.ovse-actor:not(.ovse-ai-row):not(.ovse-codes):not(.ovse-all) > .ovse-actor-who');
                    await actor[width === 390 ? 'tap' : 'click']();
                    await page.waitForFunction(() => document.querySelectorAll('.ovse-row').length === 2);
                    assert.equal(await page.locator('.ovse-row').count(), 2, 'Actor shows its runtime and personal-agent sessions');
                    assert.equal(await page.locator('.ovse-row b').first().textContent(), 'Actor session');
                    const ai = page.locator('.ovse-ai-row button');
                    await ai[width === 390 ? 'tap' : 'click']();
                    await page.locator('.ovse-agent-list [data-agent="codex"]').waitFor();
                    assert.equal(await ai.getAttribute('aria-pressed'), 'true', 'Your AI is selected');
                    assert.equal(await page.locator('.ovse-agent-list [data-agent="claude-code"]').count(), 0, 'Your AI lists connected agents');
                    const arrow = page.locator('.ovse-agents-fold');
                    await arrow[width === 390 ? 'tap' : 'click']();
                    assert.equal(await page.locator('.ovse-agent-list [data-agent]').count(), agents.length, 'Arrow opens every agent');
                    const codex = page.locator('.ovse-agent-list [data-agent="codex"]');
                    await codex.focus(); await page.keyboard.press('Enter');
                    assert.equal(await codex.getAttribute('aria-pressed'), 'true', 'Keyboard chooses and lights Codex');
                    await page.reload({ waitUntil: 'domcontentloaded' });
                    await page.waitForFunction(() => !!window.sessionSurface);
                    await page.evaluate(s => OpenVibeThemeLoader.apply(s === 'light' ? 'daylight' : 'vibe'), scheme);
                    if (width === 1280) await page.addStyleTag({ content: '.ovse.is-wide.is-drawer{grid-template-columns:460px minmax(0,1fr)}' });
                    if (width === 390) await page.locator('#ovnav-lead').tap();
                    await arrow.click();
                    assert.equal(await codex.getAttribute('aria-pressed'), 'true', 'Agent choice survives reload');
                    await page.locator('.ovse-agent-list').press('Escape');
                    assert.equal(await arrow.getAttribute('aria-expanded'), 'false', 'Escape closes the chooser');
                    const search = page.getByPlaceholder('Search your sessions');
                    await search.fill('not found');
                    await page.getByText('Nothing matches.', { exact: true }).waitFor();
                    await search.fill('');
                    await page.locator('.ovse-row').first().waitFor();
                    await page.locator('.ovse-row').first().click();
                    await page.waitForFunction(() => !!sessionSurface.state.ref);
                    await page.locator('.ovse-more').click(); await page.locator('.ovp').waitFor();
                    if (output) fs.writeFileSync(path.join(output, `picker-${engine}-${width}-${scheme}.json`), JSON.stringify(await page.locator('.ovp').evaluate(p => ({ rect: p.getBoundingClientRect().toJSON(), style: p.getAttribute('style'), rows: [...p.querySelectorAll('.ovp-row')].map(r => ({ text: r.textContent, rect: r.getBoundingClientRect().toJSON() })) })), null, 2));
                    await page.locator('.ovp:not([inert])').getByText('Rename', { exact: true }).click();
                    await page.getByRole('textbox', { name: 'Name this session', exact: true }).waitFor();
                    await page.keyboard.press('Escape');
                    await page.locator('.ovse-more').click();
                    await page.locator('.ovp:not([inert])').getByText('Read aloud', { exact: true }).click();
                    await page.getByRole('dialog', { name: 'Read aloud', exact: true }).waitFor();
                    await page.getByRole('dialog', { name: 'Read aloud', exact: true }).getByRole('button', { name: 'Close', exact: true }).click();
                    await page.locator('.ovse-more').click(); await page.locator('.ovp:not([inert])').getByText('Usage', { exact: true }).click();
                    await page.getByRole('dialog', { name: 'Usage', exact: true }).waitFor(); await page.keyboard.press('Escape');
                    await page.locator('.ovse-more').click(); await page.locator('.ovp:not([inert])').getByText('All your sessions', { exact: true }).click();
                    await page.waitForFunction(() => sessionSurface.state.drawer);
                    await page.locator(width === 390 ? '.ovse-dclose' : '#ovnav-lead').click(); await page.waitForFunction(() => !sessionSurface.state.drawer);
                    await page.locator('#ovnav-lead').click(); await page.waitForFunction(() => sessionSurface.state.drawer);
                    await page.locator('.ovse-new').click();
                    assert.equal(await page.evaluate(() => sessionSurface.state.ref), null, 'New starts a blank session');
                    if (width === 390) await page.locator('#ovnav-lead').tap();
                    assert.equal(await search.getAttribute('placeholder'), 'Search your sessions');
                    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, 'page fits its viewport');
                    if (output) {
                        await page.screenshot({ path: path.join(output, `sessions-${engine}-${width}-${scheme}.png`), fullPage: true });
                        fs.writeFileSync(path.join(output, `trace-${engine}-${width}-${scheme}.json`), JSON.stringify(await page.evaluate(() => pointerTrace), null, 2));
                    }
                    assert.deepEqual(errors, [], 'no page errors');
                    process.stdout.write(`${engine} ${width} ${scheme}: sessions, selection, search, New and sidebar passed\n`);
                    await context.close();
                }
            } finally { await browser.close(); }
        }
    } finally { await t.close(); }
})().then(done).catch(e => { process.stderr.write((e.stack || String(e)) + '\n'); process.exit(1); });
