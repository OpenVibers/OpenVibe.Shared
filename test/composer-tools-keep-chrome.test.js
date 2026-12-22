'use strict';
const serveCss = require('./helpers/serve-css');
// Plan 217 (config-agent-1205: the timestamp converter and the UUID validator lost the chosen mode after a run): in the
// composer's Tools, the mode you chose, the switches and the fields you filled come back on "Change the input" and
// when you go Back and pick the same tool again; a second run sends the same mode. In a real headless Chrome at 390 and
// 1280 px, in Paper and in Vibe.
// Review of 88593923: answers that come after the person moved on change nothing. A tool's details coming back in
// either order make one form (the newest tool's), and none after Back; a run's late success, error or "still working"
// never lands on the tool picked since; a search that answers late leaves the form's note alone; edits made while a
// run is out come back on "Change the input"; closing and reopening keeps the form and a run's answer.
// The server holds the requests the test names and lets each go when the test says; the page waits on its own DOM
// (a MutationObserver with a ceiling), never a fixed time.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-tools-keep-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const runs = [];
const tool = (id, name) => ({ id, name, summary: name, status: 'stable', api: true, files: null, auth: { anonymous: true, capability: 'tools.tool.run' }, hosts: [`${id}.openvibe.tools`] });
const TOOLS = { timestamp: tool('timestamp', 'Timestamp converter'), uuid: tool('uuid', 'UUID generator and validator') };
const SCHEMA = {
    timestamp: { type: 'object', required: [], properties: { mode: { enum: ['now', 'to-date', 'to-unix'], default: 'now' }, text: { type: 'string', maxLength: 100 } } },
    uuid: { type: 'object', required: [], properties: { mode: { enum: ['generate', 'validate'], default: 'generate' }, count: { type: 'integer', minimum: 1, maximum: 100, default: 1 }, text: { type: 'string', maxLength: 100 } } },
};
const json = (res, body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
// hold('detail:uuid' | 'run:timestamp' | 'search'): the next such request waits until release([body, status]).
const holds = new Map();
const hold = (key) => {
    let hit, go;
    const arrived = new Promise((r) => { hit = r; });
    const released = new Promise((r) => { go = r; });
    holds.set(key, { hit, released });
    return { arrived, release: (answer) => go(answer) };
};
const held = (key, res, fallback) => {
    const w = holds.get(key);
    if (!w) return json(res, ...fallback);
    holds.delete(key); w.hit();
    w.released.then((answer) => json(res, ...(answer || fallback)));
};
const VARS = (id) => BUILTIN_THEMES.find((t) => t.id === id).variables;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/v1/tools/popular') return json(res, { tools: [TOOLS.timestamp, TOOLS.uuid] });
    if (u.pathname === '/api/v1/tools') return held('search', res, [{ tools: [] }]);
    const m = /^\/api\/v1\/tools\/(timestamp|uuid)(\/schema|\/run)?$/.exec(u.pathname);
    if (m && !m[2]) return held(`detail:${m[1]}`, res, [TOOLS[m[1]]]);
    if (m && m[2] === '/schema') return json(res, { $defs: { input: SCHEMA[m[1]] } });
    if (m && m[2] === '/run' && req.method === 'POST') {
        let b = '';
        req.on('data', (c) => { b += c; });
        req.on('end', () => { runs.push({ tool: m[1], input: JSON.parse(b).input }); held(`run:${m[1]}`, res, [{ state: 'succeeded', tool: m[1], result: { text: `ran ${m[1]}` } }]); });
        return;
    }
    // The composer and the scripts it loads from beside itself (ov-window.js, ov-picker.js, …), from the package root.
    if (/^\/[a-z0-9-]+\.js$/.test(u.pathname) && fs.existsSync(path.join(root, u.pathname.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1)))); }
    const theme = u.searchParams.get('theme') === 'vibe' ? 'vibe' : 'paper';
    const vars = Object.entries(VARS(theme)).map(([k, v]) => `${k}:${v}`).join(';');
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><html data-theme="${theme}" style="${vars}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary)"><div id="a" style="margin-top:420px"></div>
<script>
window.OV_TOOLS_URL = location.origin;
// Counts every answer the page has read, so the test knows when a late one has been handled.
window.__read = 0;
const realFetch = window.fetch;
window.fetch = (...a) => realFetch(...a).then((r) => { const j = r.json.bind(r); r.json = () => j().finally(() => { window.__read++; dispatchEvent(new Event('ov-read')); }); return r; });
</script>
<script src="/ov-composer.js"></script>
<script>window.box = OpenVibeComposer.mount(document.getElementById('a'), { preset: 'chat', id: 'c1' });</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-tools-keep-'));
    const browser = await h.launch({ tmpDir });
    const failures = [];
    try {
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const label = `${width}px ${theme}`;
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 860, block: ['*openvibe.network*'] });
            try {
                await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme === 'paper' ? 'light' : 'dark' }] });
                await page.goto(`${base}/?theme=${theme}`, { maxMs: 5000 });
                // Resolves with the expression's value as soon as it is truthy (checked on every DOM change), else null after 5 s.
                const until = (expr) => page.evaluate(`new Promise((ok) => {
                    const test = () => { try { return (${expr}); } catch { return null; } };
                    const v = test(); if (v) return ok(v);
                    const mo = new MutationObserver(() => { const w = test(); if (w) { mo.disconnect(); clearTimeout(t); ok(w); } });
                    mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
                    const t = setTimeout(() => { mo.disconnect(); ok(test() || null); }, 5000);
                })`);
                // After n answers have been read, one task more: whatever the page does with them is done.
                const settled = async (n) => assert.ok(await page.evaluate(`new Promise((ok) => {
                    const done = (v) => { removeEventListener('ov-read', check); clearTimeout(t); setTimeout(() => ok(v), 0); };
                    const check = () => { if (window.__read >= ${n}) done(true); };
                    addEventListener('ov-read', check);
                    const t = setTimeout(() => done(false), 5000);
                    check();
                })`), `${n} answers read`);
                const reads = () => page.evaluate('window.__read');
                const P = `document.querySelector('#c1 .ovc-tools')`;
                const state = `(() => { const p = ${P}; const fs = p && p.querySelectorAll('.ovc-tools-form'); const f = fs && fs[0]; if (!f) return null; return { title: p.querySelector('.ovc-tools-title').textContent, forms: fs.length, on: [...f.querySelectorAll('.ovc-tools-chip[aria-pressed=true]')].map((c) => c.textContent), chips: [...f.querySelectorAll('.ovc-tools-chip')].map((c) => c.textContent), text: [...f.querySelectorAll('.ovc-tools-in')].map((c) => c.value) }; })()`;
                const now = () => page.evaluate(`(() => { const p = ${P}; return { state: ${state}, forms: p.querySelectorAll('.ovc-tools-form').length, out: !!p.querySelector('.ovc-tools-out'), list: !!p.querySelector('.ovc-repo-list'), title: p.querySelector('.ovc-tools-title').textContent, note: p.querySelector('.ovc-repo-note').textContent }; })()`);
                const note = () => page.evaluate(`${P}.querySelector('.ovc-repo-note').textContent`);
                const click = (name) => page.evaluate(`[...${P}.querySelectorAll('.ovc-repo-row')].find((r) => r.querySelector('b').textContent === ${JSON.stringify(name)}).click()`);
                const listed = (name) => until(`[...${P}.querySelectorAll('.ovc-repo-row')].some((r) => r.querySelector('b').textContent === ${JSON.stringify(name)})`);
                const pick = async (name) => {
                    assert.ok(await listed(name), `${name} is listed`);
                    await click(name);
                    return until(`(() => { const s = ${state}; return s && s.title === ${JSON.stringify(name)} ? s : null; })()`);
                };
                const back = () => page.evaluate(`${P}.querySelector('.ovc-tools-back').click()`);
                // Presses a mode chip unless it is pressed already (pressing it again would clear the mode).
                const chip = (word) => page.evaluate(`(() => { const c = [...${P}.querySelectorAll('.ovc-tools-chip')].find((b) => b.textContent === ${JSON.stringify(word)}); if (c.getAttribute('aria-pressed') !== 'true') c.click(); return true; })()`);
                const type = (i, v) => page.evaluate(`(() => { const c = ${P}.querySelectorAll('.ovc-tools-in')[${i}]; c.value = ${JSON.stringify(v)}; c.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
                const go = () => page.evaluate(`${P}.querySelector('.ovc-tools-go').click()`);
                const run = async () => { const n = runs.length; await go(); assert.ok(await until(`!!${P}.querySelector('.ovc-tools-out')`), 'the answer shows'); assert.equal(runs.length, n + 1); return runs[n]; };
                const openTools = async () => {
                    await page.evaluate(`document.querySelector('#c1 .ovc-more').click()`);
                    // A sheet on a phone, a tray beside the box on a wide screen: the Tools row that shows.
                    const row = `[...document.querySelectorAll('.ovc-add-row[data-tool=tools]')].find((r) => r.getClientRects().length)`;
                    assert.ok(await until(`!!${row}`), 'a Tools row in the +');
                    await page.evaluate(`${row}.click()`);
                };

                assert.ok(await until('!!document.querySelector("#c1 textarea")'), 'the composer mounts');
                assert.equal(await page.evaluate('getComputedStyle(document.documentElement).getPropertyValue("--bg-primary").trim()'), VARS(theme)['--bg-primary'], `${theme} is painted`);
                await openTools();

                // The timestamp converter: to-date and a Unix time, run.
                assert.deepEqual((await pick('Timestamp converter')).on, ['now'], 'it opens on its default mode');
                await chip('to-date');
                await type(0, '1700000000');
                assert.deepEqual(await run(), { tool: 'timestamp', input: { mode: 'to-date', text: '1700000000' } });

                // Change the input: the mode and the time are still there, and a second run sends the same.
                await page.evaluate(`${P}.querySelector('.ovc-tools-again').click()`);
                const again = await until(`(() => { const s = ${state}; return s && s.title === 'Timestamp converter' ? s : null; })()`);
                assert.deepEqual([again.on, again.text, again.forms], [['to-date'], ['1700000000'], 1], 'Change the input keeps the chosen mode');
                assert.match(await note(), /last input/);
                assert.deepEqual(await run(), { tool: 'timestamp', input: { mode: 'to-date', text: '1700000000' } }, 'the second run keeps the mode');

                // The UUID validator: validate, then Back before running; picking it again keeps validate and the text.
                await back();
                assert.deepEqual((await pick('UUID generator and validator')).on, ['generate']);
                await chip('validate');
                await type(1, 'not-a-uuid');
                await back();
                const uuid = await pick('UUID generator and validator');
                assert.deepEqual(uuid.on, ['validate'], 'Back and the same tool again keeps validate');
                assert.equal(uuid.text[1], 'not-a-uuid');
                assert.deepEqual(await run(), { tool: 'uuid', input: { mode: 'validate', text: 'not-a-uuid' } });

                // Each tool keeps its own: the timestamp converter is still on to-date.
                await back();
                assert.deepEqual((await pick('Timestamp converter')).on, ['to-date'], 'each tool keeps its own mode');

                // Details in order: the older tool's come back first. While the newer one loads there is no form; then one, its own.
                await back();
                let ts = hold('detail:timestamp'), id = hold('detail:uuid');
                let n = await reads();
                assert.ok(await listed('Timestamp converter')); await click('Timestamp converter'); await ts.arrived;
                await back();
                assert.ok(await listed('UUID generator and validator')); await click('UUID generator and validator'); await id.arrived;
                ts.release(); await settled(n + 3);
                let s = await now();
                assert.deepEqual([s.title, s.forms, s.note], ['UUID generator and validator', 0, 'Loading…'], 'the older tool\'s late details make no form');
                id.release(); await settled(n + 4);
                s = await now();
                assert.deepEqual([s.title, s.forms, s.state.chips], ['UUID generator and validator', 1, ['generate', 'validate']], 'one form, the newer tool\'s');

                // Details in the other order: the newer tool's come back first, the older one's later change nothing.
                await back();
                ts = hold('detail:timestamp'); id = hold('detail:uuid');
                n = await reads();
                assert.ok(await listed('Timestamp converter')); await click('Timestamp converter'); await ts.arrived;
                await back();
                assert.ok(await listed('UUID generator and validator')); await click('UUID generator and validator'); await id.arrived;
                id.release(); await settled(n + 3);
                const before = await now();
                assert.deepEqual([before.forms, before.state.chips], [1, ['generate', 'validate']]);
                ts.release(); await settled(n + 4);
                assert.deepEqual(await now(), before, 'the older tool\'s late details change nothing');

                // Back while a tool loads: its details make no form in the finder.
                ts = hold('detail:timestamp'); n = await reads();
                await back();
                assert.ok(await listed('Timestamp converter')); await click('Timestamp converter'); await ts.arrived;
                await back();
                ts.release(); await settled(n + 2);
                s = await now();
                assert.deepEqual([s.title, s.forms, s.list], ['Tools', 0, true], 'Back while loading: the finder stays');

                // A run that answers after the person picked another tool: success, error and "still working" all stay off it.
                for (const [kind, answer] of [['success', [{ state: 'succeeded', result: { text: 'late timestamp' } }]], ['error', [{ error: { detail: 'Late timestamp error' } }, 400]], ['queued', [{ state: 'queued' }, 202]]]) {
                    const r = hold('run:timestamp');
                    assert.ok(await pick('Timestamp converter'), `${kind}: the converter`);
                    await go(); await r.arrived;
                    await back();
                    await pick('UUID generator and validator');
                    const was = await now();
                    n = await reads();
                    r.release(answer); await settled(n + 1);
                    assert.deepEqual(await now(), was, `a late ${kind} leaves the UUID tool as it was`);
                    await back();
                }

                // A search that answers after a tool was picked leaves the form's note alone.
                const q = hold('search');
                await page.evaluate(`(() => { const f = ${P}.querySelector('.ovc-repo-q'); f.value = 'zz'; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
                await q.arrived;
                await click('UUID generator and validator');
                assert.ok(await until(`/last input/.test(${P}.querySelector('.ovc-repo-note').textContent)`), 'the UUID form is back');
                const form = await now();
                n = await reads();
                q.release(); await settled(n + 1);
                assert.deepEqual(await now(), form, 'a late search changes nothing on the form');

                // Edits made while a run is out come back on Change the input.
                await chip('validate'); await type(1, 'first');
                const r = hold('run:uuid');
                await go(); await r.arrived;
                await chip('generate'); await type(1, 'edited while running');
                r.release(); assert.ok(await until(`!!${P}.querySelector('.ovc-tools-out')`), 'the answer shows');
                assert.deepEqual(runs[runs.length - 1].input, { mode: 'validate', text: 'first' }, 'the run sent what was there when Run was pressed');
                await page.evaluate(`${P}.querySelector('.ovc-tools-again').click()`);
                s = await until(`(() => { const s = ${state}; return s && s.title === 'UUID generator and validator' ? s : null; })()`);
                assert.deepEqual([s.on, s.text[1], s.forms], [['generate'], 'edited while running', 1], 'the pending edit is kept');

                // Close and reopen: the form as it was; a run's answer that comes while closed is there on reopening.
                await type(1, 'kept on close');
                await page.evaluate(`${P}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
                assert.equal(await page.evaluate(`${P}.hidden`), true, 'Escape closes');
                await openTools();
                s = await until(state);
                assert.deepEqual([s.on, s.text[1], s.forms], [['generate'], 'kept on close', 1], 'reopening keeps the form');
                const closed = hold('run:uuid');
                await go(); await closed.arrived;
                await page.evaluate(`${P}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
                closed.release();
                assert.ok(await until(`!!${P}.querySelector('.ovc-tools-out')`), 'the answer lands while closed');
                await openTools();
                assert.equal(await page.evaluate(`${P}.hidden`), false);
                assert.match(await page.evaluate(`${P}.querySelector('.ovc-tools-out').textContent`), /ran uuid/, 'and shows on reopening');

                assert.equal(await page.evaluate('document.documentElement.scrollWidth'), width, 'nothing wider than the screen');
                assert.deepEqual(page.state.errors.filter((e) => e.source === 'exception'), [], 'no exception');
                console.log(`composer-tools-keep-chrome: ${label} ok`);
            } catch (e) { failures.push(`${label}: ${e.message}`); }
            finally { await page.close(); await browser.send('Target.disposeBrowserContext', { browserContextId: context.id }); }
        }
        assert.deepEqual(failures, []);
        console.log('composer-tools-keep-chrome: the chosen mode and fields survive Change the input, Back, a second run and a close; late answers change nothing, at 390/1280 in Paper and Vibe');
    } finally {
        await browser.close().catch(() => {});
        server.closeAllConnections();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
