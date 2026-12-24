'use strict';
// The one model picker, 4.419.0 (the owner 12-12: "model selector sucks and needs complete overhaul and needs to
// function properly"; "always use shared systems"): search keeps the cursor and filters every list; data-sources shows
// only what the page can run; Compare picks up to three actual models, not routing modes. The event and value carry
// the same answer lanes as the count, and switching it off returns to one choice and the save button.
//   node test/ai-choice-compare-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ai-choice-compare-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const { render } = require('../ai-choice');
const opt = (model, name, price, speed, extra = {}) => ({ model, name, source: 'openvibe', price_estimate_usd: price, speed_ms: speed, ...extra });
const CHOICES = { choice: { model: 'openvibe/auto', source: 'openvibe' }, recommended: { model: 'deepseek/deepseek-v4-flash', source: 'openvibe' }, adult: false,
    options: { openvibe: [opt('openvibe/auto', 'Auto', 0, 1200), opt('deepseek/deepseek-v4-flash', 'DeepSeek V4.1 Flash', 0.0003, 1700), opt('deepseek/deepseek-chat', 'DeepSeek Chat', 0.0002, null),
        opt('qwen/qwen3-max', 'Qwen3 Max', 0.002, 2400), opt('anthropic/claude-sonnet-5-5', 'Claude Sonnet 5.5', 0.01, 2100)],
    keys: [{ model: 'openai/gpt-5', name: 'GPT-5 (your key)', source: 'keys', price_estimate_usd: 0 }], machines: [{ model: 'local/llama', name: 'Llama on your PC', source: 'machines', machine: 'm1', price_estimate_usd: 0 }] } };
// AI's compatibility response: the concrete model is only a price example, and the catalogue
// need not list the routing modes as rows. A prefilled per-run choice still takes precedence.
const MODES = {
    choice: { model: 'deepseek/deepseek-chat', source: 'openvibe' }, picked: CHOICES.choice,
    recommended: { model: 'deepseek/deepseek-chat', source: 'openvibe' },
    recommended_pick: { model: 'openvibe/cheapest', source: 'openvibe' },
    options: { openvibe: CHOICES.options.openvibe.slice(1) },
};
const PIN = { model: 'qwen/qwen3-max', source: 'openvibe' };
const LEGACY_AUTO = { model: 'openvibe', source: 'openvibe' };
const ECONOMY = { model: 'openvibe/economy', source: 'openvibe' };
// What the chip calls each routing mode (legacy Auto is still Auto).
const routeNames = { openvibe: 'Auto', 'openvibe/economy': 'Economy', 'openvibe/cheapest': 'Cheapest', 'openvibe/auto': 'Auto' };
const ALIASES = { ...CHOICES, options: { ...CHOICES.options, openvibe: [...CHOICES.options.openvibe,
    opt(LEGACY_AUTO.model, 'Legacy Auto', 0, null), opt(ECONOMY.model, 'Economy', 0, null),
    opt(MODES.recommended_pick.model, 'Cheapest', 0, null)] } };
const CHAT_SAVED = '/api/vibe/choices';
const BLOG_SAVED = '/api/ai/choices';
const remote = new Map();
const saved = [];
let heldSave = null, heldRead = null;
const reads = new Map();
const page = (sources, endpoint = '/choices', choice = null, { task = 'chat.reply', compare = 3, theme = 'abyss' } = {}) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<script>localStorage.setItem('ov_theme', JSON.stringify({id:${JSON.stringify(theme)}}));</script><script src="/theme-loader.js"></script>
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/ov-ai-choice.css"><style>body{background:var(--bg-primary);color:var(--text-primary);font:15px system-ui;padding:8px}</style>
<form>${render({ task, label: 'Vibe', endpoint, saveEndpoint: endpoint, choice, compare, sources })}</form><script src="/ov-ai-choice.js"></script>
<script>window.events = []; document.addEventListener('ai-choice', (e) => window.events.push(e.detail));</script>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (['/ov-ai-choice.js', '/ov-ai-choice.css', '/kit.css', '/theme-loader.js'].includes(u.pathname)) { res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1)))); }
    const task = u.searchParams.get('task');
    if (req.method === 'PUT' && ['/modes', CHAT_SAVED, BLOG_SAVED].includes(u.pathname.slice(0, u.pathname.lastIndexOf('/')))) {
        let raw = '';
        req.on('data', (chunk) => { raw += chunk; });
        return req.on('end', () => {
            const item = { path: u.pathname, body: JSON.parse(raw) };
            saved.push(item);
            if (heldSave && heldSave.path === item.path && !heldSave.finish) {
                heldSave.finish = () => {
                    remote.set(task || u.pathname.slice(u.pathname.lastIndexOf('/') + 1), item.body);
                    res.end('{}');
                };
                return;
            }
            if (u.pathname.startsWith(CHAT_SAVED + '/') || u.pathname.startsWith(BLOG_SAVED + '/')) {
                remote.set(u.pathname.slice(u.pathname.lastIndexOf('/') + 1), item.body);
            }
            res.end('{}');
        });
    }
    if (u.pathname === CHAT_SAVED || u.pathname === BLOG_SAVED) {
        reads.set(task, (reads.get(task) || 0) + 1);
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, no-store' });
        const current = remote.get(task) || CHOICES.choice;
        // Chat's proxy masks a saved source to OpenVibe and uses Auto for a pick missing from the catalogue.
        const chatChoice = CHOICES.options.openvibe.some((row) => row.model === current.model)
            ? { model: current.model, source: 'openvibe' } : CHOICES.choice;
        const send = () => res.end(JSON.stringify(u.pathname === CHAT_SAVED ? { ...CHOICES, choice: chatChoice } : { ...MODES, picked: current }));
        if (heldRead?.task === task && !heldRead.finish) { heldRead.finish = send; return; }
        return send();
    }
    if (['/choices', '/modes', '/aliases'].includes(u.pathname)) {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(u.pathname === '/modes' ? MODES : u.pathname === '/aliases' ? ALIASES : CHOICES));
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u.pathname === '/auto' || u.pathname === '/pin') return res.end(page(['openvibe'], '/modes', u.pathname === '/pin' ? PIN : null));
    if (u.pathname === '/saved') return res.end(page(['openvibe'], task === 'chat.reply' ? CHAT_SAVED : BLOG_SAVED,
        u.searchParams.get('preset') === 'auto' ? CHOICES.choice : u.searchParams.has('preset') ? PIN : null,
        { task, compare: task === 'chat.reply' ? 3 : 1, theme: u.searchParams.get('theme') }));
    if (u.pathname === '/prefill-aliases') return res.end(page(['openvibe'], '/aliases', [LEGACY_AUTO, ECONOMY, PIN, MODES.choice], { theme: u.searchParams.get('theme') }));
    if (u.pathname === '/prefill-compare') return res.end(page(['openvibe'], '/modes', [CHOICES.choice, PIN, MODES.recommended_pick, MODES.choice]));
    if (u.pathname === '/prefill-cheapest') return res.end(page(['openvibe'], '/modes', [MODES.recommended_pick]));
    res.end(page(u.pathname === '/all' ? null : ['openvibe']));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aichoice-'));
    const browser = await h.launch({ tmpDir });
    // Each navigation still waits until nothing is loading or in flight (the mount GET included); only the idle
    // margin after that is short, as in the other Chrome files: the default 0.3 s + 0.6 s on each of ~45 loads
    // was most of this file's run and pushed it past the runner's 90 s.
    const NAV = { minMs: 20, quietMs: 80, maxMs: 5000 };
    const until = async (p, fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out: ' + fn); await new Promise((r) => setTimeout(r, 60)); } };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await p.goto(base + '/', NAV);
        await p.evaluate(`document.querySelector('[data-ai-open]').click()`);
        await until(p, `!!document.querySelector('.ov-ai-find')`);
        // Only what the page can run.
        const heads = await p.evaluate(`[...document.querySelectorAll('.ov-ai-options h3')].map((h) => h.textContent).join('|')`);
        assert.equal(heads, 'Models', 'data-sources="openvibe": no keys or machines lists');
        assert.equal(await p.evaluate(`document.querySelector('.ov-ai-option[aria-pressed=true] .ov-ai-pill').textContent`), 'Price varies', 'a legacy zero placeholder does not mean Auto is free');
        await p.evaluate(`document.querySelectorAll('.ov-ai-order button')[2].click()`);
        assert.equal(await p.evaluate(`document.querySelector('.ov-ai-option strong').firstChild.textContent.trim()`), 'DeepSeek Chat', 'sort actual prices ahead of Auto');
        await p.evaluate(`document.querySelector('.ov-ai-order button').click()`);
        // Search: the cursor stays, the list narrows.
        await p.evaluate(`(() => { const f = document.querySelector('.ov-ai-find'); f.focus(); f.value = 'deep'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        // 4.452.0: the list redraws 60 ms after the last key, so wait for it to narrow.
        await until(p, `document.querySelectorAll('.ov-ai-option').length === 2`);
        const found = await p.evaluate(`({ names: [...document.querySelectorAll('.ov-ai-option strong')].map((s) => s.firstChild.textContent.trim()), focus: document.activeElement === document.querySelector('.ov-ai-find') })`);
        assert.deepEqual(found.names, ['DeepSeek V4.1 Flash', 'DeepSeek Chat']);
        assert.equal(found.focus, true, 'the cursor stays in the search');
        await p.evaluate(`(() => { const f = document.querySelector('.ov-ai-find'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await until(p, `document.querySelectorAll('.ov-ai-option').length > 2`);
        // Auto answers on its own. Entering Compare from Auto leaves all three real model slots available.
        await p.evaluate(`document.querySelector('.ov-ai-switch').click()`);
        assert.equal(await p.evaluate(`document.querySelector('.ov-ai-switch').getAttribute('aria-checked')`), 'true');
        assert.equal(await p.evaluate(`document.querySelector('.ov-ai-count').textContent`), '0 of 3 chosen · answers side by side');
        assert.equal(await p.evaluate(`document.querySelector('[data-ai-label]').textContent`), 'Auto');
        assert.equal(await p.evaluate(`[...document.querySelectorAll('.ov-ai-option strong')].some((s) => s.firstChild.textContent.trim() === 'Auto')`), false);
        await p.evaluate(`document.querySelector('.ov-ai-switch').click()`);
        assert.deepEqual(await p.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value)`), CHOICES.choice, 'empty Compare returns to Auto');
        await p.evaluate(`document.querySelector('.ov-ai-switch').click()`);
        const pick = (name) => p.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find((b) => b.querySelector('strong').firstChild.textContent.trim() === ${JSON.stringify(name)}).click()`);
        await pick('DeepSeek V4.1 Flash'); await pick('Qwen3 Max');
        assert.equal(await p.evaluate(`document.querySelector('[data-ai-label]').textContent`), '2 models');
        await pick('DeepSeek Chat');
        const full = await p.evaluate(`({ chip: document.querySelector('[data-ai-label]').textContent, value: JSON.parse(document.querySelector('[data-ai-value]').value).map((c) => c.model), disabled: [...document.querySelectorAll('.ov-ai-option[aria-disabled=true] strong')].map((s) => s.firstChild.textContent.trim()), count: document.querySelector('.ov-ai-count').textContent, last: window.events[window.events.length - 1] })`);
        assert.equal(full.chip, '3 models');
        assert.deepEqual(full.value, ['deepseek/deepseek-v4-flash', 'qwen/qwen3-max', 'deepseek/deepseek-chat']);
        assert.deepEqual(full.disabled, ['Claude Sonnet 5.5'], 'a fourth is refused');
        assert.match(full.count, /^3 of 3 chosen/);
        assert.equal(full.last.choices.length, 3, 'the event carries the list');
        assert.deepEqual(full.last.choices.map((c) => c.model), full.value, 'all visible lanes are requestable models');
        await pick('Claude Sonnet 5.5');
        assert.equal(await p.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value).length`), 3, 'still three');
        await pick('Qwen3 Max');
        assert.equal(await p.evaluate(`document.querySelector('[data-ai-label]').textContent`), '2 models', 'a tap removes one');
        // Off: one model, the save button back.
        await p.evaluate(`document.querySelector('.ov-ai-switch').click()`);
        const one = await p.evaluate(`({ chip: document.querySelector('[data-ai-label]').textContent, value: JSON.parse(document.querySelector('[data-ai-value]').value), save: !!document.querySelector('.ov-ai-sheet footer .ovk-btn--primary') && document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').textContent })`);
        assert.equal(one.chip, 'DeepSeek V4.1 Flash');
        assert.equal(Array.isArray(one.value), false);
        assert.equal(one.save, 'Use this for every Vibe');
        await p.close();
        // A page that runs every source shows every list.
        const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await q.goto(base + '/all', NAV);
        await q.evaluate(`document.querySelector('[data-ai-open]').click()`);
        await until(q, `document.querySelectorAll('.ov-ai-options h3').length >= 3`);
        assert.equal(await q.evaluate(`[...document.querySelectorAll('.ov-ai-options h3')].map((h) => h.textContent).join('|')`), 'Models|Your keys|Your machines');
        // Saving without a click on a model must not pin the catalogue example. A server-rendered
        // per-run choice also survives both hydration and reopening the sheet.
        for (const [path, label, expected] of [['/auto', 'Auto', MODES.picked], ['/pin', 'Qwen3 Max', PIN]]) {
            await q.goto(base + path, NAV);
            await q.evaluate(`document.querySelector('[data-ai-open]').click()`);
            await until(q, `!!document.querySelector('.ov-ai-sheet footer .ovk-btn--primary')`);
            await q.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').click()`);
            assert.equal(await q.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').disabled`), true, `${path}: the default as read is not a pick`);
            assert.equal(saved.length, 0, `${path}: no PUT before a row is picked`);
            await q.evaluate(`document.querySelector('.ov-ai-option[aria-pressed=true]').click()`);
            await q.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').click()`);
            await until(q, `document.querySelector('.ov-ai-status').textContent === 'Saved for this task.'`);
            assert.deepEqual(saved.shift(), { path: '/modes/chat.reply', body: expected }, 'the actual PUT body');
            assert.equal(await q.evaluate(`document.querySelector('.ov-ai-total').textContent`), '6 choices', 'four models plus two routing modes');
            assert.equal(await q.evaluate(`document.querySelector('[data-ai-label]').textContent`), label);
            assert.equal(await q.evaluate(`document.querySelector('.ov-ai-option[aria-pressed=true] strong').firstChild.textContent.trim()`), label);
            assert.equal(await q.evaluate(`document.querySelector('strong:has(.ov-ai-rec)').firstChild.textContent.trim()`), 'Cheapest');
        }
        // A local change made after the initial render wins over the next fetch as well.
        await q.evaluate(`document.querySelector('.ov-ai-rec').closest('button').click(); document.querySelector('.ov-ai-x').click(); document.querySelector('[data-ai-open]').click()`);
        await until(q, `!!document.querySelector('.ov-ai-sheet footer .ovk-btn--primary')`);
        assert.equal(await q.evaluate(`document.querySelector('[data-ai-label]').textContent`), 'Cheapest');
        assert.deepEqual(await q.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value)`), MODES.recommended_pick);
        await q.close();
        // Both Blog tasks and Chat use the persisted default unless a person has made a local pick. Verify a fresh
        // read on every reopen and inspect the PUT body; the UI must not silently promote the catalogue's sample.
        for (const width of [390, 1280]) {
            const tab = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            for (const [theme, themeMode] of [['paper', 'light'], ['abyss', 'dark']]) {
                for (const task of ['blog.draft_post', 'image.picture', 'chat.reply']) {
                    const endpoint = task === 'chat.reply' ? CHAT_SAVED : BLOG_SAVED;
                    const label = `document.querySelector('[data-ai-label]').textContent`;
                    const open = async () => { await tab.evaluate(`document.querySelector('[data-ai-open]').click()`); await until(tab, `!!document.querySelector('.ov-ai-find')`); };
                    const close = () => tab.evaluate(`document.querySelector('.ov-ai-x').click()`);
                    const row = (name) => tab.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find((b) => b.querySelector('strong').firstChild.textContent.trim() === ${JSON.stringify(name)}).click()`);
                    const untouched = async () => {
                        await tab.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').click()`);
                        assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').disabled`), true, `${task}: Save waits for a picked row`);
                        assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-status').textContent`), 'Choose a model to change the saved default.');
                        assert.equal(saved.length, 0);
                    };
                    const save = async (expected) => {
                        await tab.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').click()`);
                        await until(tab, `document.querySelector('.ov-ai-status').textContent === 'Saved for this task.'`);
                        assert.deepEqual(saved.shift(), { path: `${endpoint}/${task}`, body: expected }, `${task} at ${width}px ${themeMode}`);
                    };
                    remote.delete(task);
                    await tab.goto(`${base}/saved?task=${task}&theme=${theme}`, NAV);
                    await open();
                    assert.deepEqual(await tab.evaluate(`[innerWidth, document.documentElement.scrollWidth, document.documentElement.dataset.themeMode]`), [width, width, themeMode]);
                    assert.equal(await tab.evaluate(label), 'Auto');
                    await untouched(); await close();
                    remote.set(task, PIN);
                    await open();
                    assert.equal(await tab.evaluate(label), 'Qwen3 Max', 'an untouched reopen must see the newer saved choice');
                    await untouched(); await row('Qwen3 Max');
                    await save(PIN);
                    await tab.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find((b) => b.querySelector('strong').firstChild.textContent.trim() === 'DeepSeek Chat').click()`);
                    await close();
                    remote.delete(task);
                    await open();
                    assert.equal(await tab.evaluate(label), 'DeepSeek Chat', 'an actual local edit survives a saved-default refresh');
                    const edited = { model: 'deepseek/deepseek-chat', source: 'openvibe' };
                    await save(edited); await close();
                    remote.set(task, PIN);
                    await open();
                    assert.equal(await tab.evaluate(label), 'DeepSeek Chat', 'keep the explicit choice for this run');
                    assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').disabled`), true, 'an already-saved local pick cannot replace a newer default without another edit');
                    assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-status').textContent`), 'Choose a model to change the saved default.');
                    assert.equal(saved.length, 0);
                    await tab.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find((b) => b.querySelector('strong').firstChild.textContent.trim() === 'DeepSeek Chat').click()`);
                    await save(edited);
                }
                // An untouched per-run pin cannot replace a different default, whether the open GET superseded the
                // mount GET or both completed reads already saw the newer default.
                for (const held of [true, false]) {
                    const task = 'chat.reply', button = '.ov-ai-sheet footer .ovk-btn--primary';
                    const pick = (name) => tab.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find(b => b.querySelector('strong').firstChild.textContent.trim() === ${JSON.stringify(name)}).click()`);
                    remote.set(task, held ? PIN : MODES.choice);
                    if (held) heldRead = { task };
                    await tab.goto(`${base}/saved?task=${task}&theme=${theme}&preset=1`, NAV);
                    if (held) {
                        for (let i = 0; i < 100 && !heldRead.finish; i++) await new Promise(r => setTimeout(r, 50));
                        assert.equal(typeof heldRead.finish, 'function', 'the mount GET is held before opening');
                        remote.set(task, MODES.choice);
                    } else {
                        // Only a successful mount response supplies the friendly name from the catalogue.
                        await until(tab, 'document.querySelector("[data-ai-label]").textContent === "Qwen3 Max"');
                    }
                    await tab.evaluate(`document.querySelector('[data-ai-open]').click()`);
                    await until(tab, `!!document.querySelector('.ov-ai-find')`);
                    if (held) { heldRead.finish(); heldRead = null; }
                    const at = `${width}px ${themeMode}, mount GET ${held ? 'superseded' : 'completed'}`;
                    assert.deepEqual(await tab.evaluate(`[innerWidth, document.documentElement.scrollWidth, document.documentElement.dataset.themeMode]`), [width, width, themeMode], at);
                    assert.deepEqual(await tab.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value)`), PIN, 'keep the room pin');
                    assert.equal(await tab.evaluate('window.events.length'), 0, 'do not migrate saved rooms');
                    // Try the ordinary button and ensure no default PUT reached the fixture.
                    await tab.evaluate(`document.querySelector('${button}').click()`);
                    assert.equal(await tab.evaluate(`document.querySelector('${button}').disabled`), true, at);
                    assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-status').textContent`), 'Choose a model to change the saved default.', at);
                    assert.equal(saved.length, 0);
                    for (const [name, choice] of [['Qwen3 Max', PIN], ['DeepSeek Chat', MODES.choice], ['Auto', CHOICES.choice]]) {
                        await pick(name);
                        assert.equal(await tab.evaluate(`document.querySelector('${button}').disabled`), false, `${name} was explicitly chosen`);
                        await tab.evaluate(`document.querySelector('${button}').click()`);
                        await until(tab, `document.querySelector('.ov-ai-status').textContent === 'Saved for this task.'`);
                        assert.deepEqual(saved.shift(), { path: `${CHAT_SAVED}/${task}`, body: choice }, at);
                    }
                }
                const task = 'chat.reply', primary = '.ov-ai-sheet footer .ovk-btn--primary';
                const modelPick = (name) => tab.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find(b => b.querySelector('strong').firstChild.textContent.trim() === ${JSON.stringify(name)}).click()`);
                const saveDefault = () => tab.evaluate(`document.querySelector('${primary}').click()`);
                const disabled = () => tab.evaluate(`document.querySelector('${primary}').disabled`);
                const status = () => tab.evaluate(`document.querySelector('.ov-ai-status').textContent`);
                const compareSwitch = () => tab.evaluate(`document.querySelector('.ov-ai-switch').click()`);
                for (const [which, preset, initial, next] of [
                    ['masked own-key source, no room pin', null, { model: PIN.model, source: 'keys' }, null],
                    ['masked own-key source', '1', { model: PIN.model, source: 'keys' }, null],
                    ['masked key-only fallback to Auto', 'auto', { model: 'key/uncatalogued', source: 'keys' }, null],
                    ['account changes after modal opens', '1', PIN, MODES.choice],
                ]) {
                    remote.set(task, initial);
                    await tab.goto(`${base}/saved?task=${task}&theme=${theme}${preset ? `&preset=${preset}` : ''}`, NAV);
                    await tab.evaluate(`document.querySelector('[data-ai-open]').click()`);
                    await until(tab, `!!document.querySelector('.ov-ai-find')`);
                    if (next) remote.set(task, next);
                    const at = `${width}px ${themeMode} ${which}`;
                    // Unpinned, the sheet shows the account default as Chat's proxy reports it: its own-key source
                    // reads as OpenVibe's, so writing it back untouched would replace the key with OpenVibe.
                    if (!preset) assert.equal(await tab.evaluate(`document.querySelector('[data-ai-label]').textContent`), 'Qwen3 Max', at);
                    assert.deepEqual(await tab.evaluate(`document.querySelector('[data-ai-value]').value || null`),
                        preset ? JSON.stringify(preset === 'auto' ? CHOICES.choice : PIN) : null, at);
                    assert.equal(await tab.evaluate('window.events.length'), 0, 'opening does not edit room settings');
                    await saveDefault();
                    assert.equal(await disabled(), true, at);
                    assert.equal(await status(), 'Choose a model to change the saved default.');
                    assert.equal(saved.length, 0, at);
                    assert.deepEqual(remote.get(task), next || initial, at);
                    await compareSwitch(); await compareSwitch(); await saveDefault();
                    assert.equal(await disabled(), true, 'toggling Compare is not an explicit account choice');
                    assert.equal(saved.length, 0, at);
                    const explicit = preset === 'auto' ? CHOICES.choice : PIN;
                    await modelPick(preset === 'auto' ? 'Auto' : 'Qwen3 Max');
                    assert.equal(await disabled(), false, 'deliberately reselecting the room pick unlocks it');
                    await saveDefault();
                    await until(tab, `document.querySelector('.ov-ai-status').textContent === 'Saved for this task.'`);
                    assert.deepEqual(saved.shift(), { path: `${CHAT_SAVED}/${task}`, body: explicit }, at);
                    assert.equal(await disabled(), true, 'a room default promotion consumes the explicit pick');
                }

                // No room pin, Qwen as the account default: Compare on and off hands the room Qwen (Chat saves it).
                // The account default then changes elsewhere; the reopened chip still names what the room sends,
                // and the toggle is still not approval to change the account default.
                {
                    const at = `${width}px ${themeMode} Compare toggle, then the account default changes`;
                    remote.set(task, PIN);
                    await tab.goto(`${base}/saved?task=${task}&theme=${theme}`, NAV);
                    await tab.evaluate(`document.querySelector('[data-ai-open]').click()`);
                    await until(tab, `!!document.querySelector('.ov-ai-find')`);
                    await compareSwitch(); await compareSwitch();
                    assert.deepEqual(await tab.evaluate('window.events.at(-1)'), PIN, `the room receives Qwen: ${at}`);
                    await tab.evaluate(`document.querySelector('.ov-ai-x').click()`);
                    remote.set(task, MODES.choice);
                    const before = reads.get(task);
                    await tab.evaluate(`document.querySelector('[data-ai-open]').click()`);
                    await until(tab, `!!document.querySelector('.ov-ai-find')`);
                    assert.equal(reads.get(task), before + 1, `reopen reads the account again: ${at}`);
                    assert.equal(await tab.evaluate(`document.querySelector('[data-ai-label]').textContent`), 'Qwen3 Max', `the chip names the room's model: ${at}`);
                    assert.deepEqual(await tab.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value)`), PIN, at);
                    assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-option[aria-pressed=true] strong').firstChild.textContent.trim()`), 'Qwen3 Max', at);
                    await saveDefault();
                    assert.equal(await disabled(), true, `the toggle is not an account choice: ${at}`);
                    assert.equal(await status(), 'Choose a model to change the saved default.', at);
                    assert.equal(saved.length, 0, at);
                    assert.deepEqual(remote.get(task), MODES.choice, at);
                }

                await tab.goto(`${base}/prefill-aliases?theme=${theme}`, NAV);
                await tab.evaluate(`document.querySelector('[data-ai-open]').click()`);
                await until(tab, `!!document.querySelector('.ov-ai-find')`);
                const choices = () => tab.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value)`);
                assert.deepEqual(await choices(), [PIN, MODES.choice], 'old Auto and Economy do not count as Compare lanes');
                assert.equal(await tab.evaluate('window.events.length'), 0, 'passive normalization must not rewrite the saved room');
                assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-count').textContent`), '2 of 3 chosen · answers side by side');
                assert.equal(await tab.evaluate(`document.querySelectorAll('.ov-ai-option').length`), 4, 'all routing modes are hidden in Compare');
                await modelPick('DeepSeek V4.1 Flash');
                assert.deepEqual(await tab.evaluate(`window.events.at(-1).choices.map(c => c.model)`),
                    [PIN.model, MODES.choice.model, 'deepseek/deepseek-v4-flash'], 'three actual lanes in selection order');
                await compareSwitch();
                for (const [alias, visible] of [[LEGACY_AUTO, 'Legacy Auto'], [ECONOMY, 'Economy'], [MODES.recommended_pick, 'Cheapest']]) {
                    await modelPick(visible);
                    assert.deepEqual(await choices(), alias, 'single routing mode remains deliberate and unchanged');
                    assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-option[aria-pressed=true] .ov-ai-pill').textContent`),
                        'Price varies', 'routing has no concrete catalogue price');
                    // Compare → Done before any model: the chip, the value and the room's model list (read the way
                    // Chat's vibe.js reads the event) all keep the chosen route, and it is not counted as a lane.
                    await compareSwitch();
                    const chipName = routeNames[alias.model];
                    const room = () => tab.evaluate(`(() => { const d = window.events.at(-1) || {}; return (Array.isArray(d.choices) ? d.choices : [d]).map(c => c && c.model).filter(m => m && m !== 'openvibe/auto'); })()`);
                    const at = `${visible} → Compare → Done at ${width}px ${themeMode}`;
                    assert.equal(await tab.evaluate(`document.querySelector('.ov-ai-count').textContent`), '0 of 3 chosen · answers side by side', at);
                    assert.deepEqual(await choices(), alias, at);
                    assert.deepEqual(await tab.evaluate('window.events.at(-1)'), alias, at);
                    await tab.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').click()`);
                    assert.equal(await tab.evaluate(`!!document.querySelector('.ov-ai-sheet')`), false, 'Done closes the sheet');
                    assert.equal(await tab.evaluate(`document.querySelector('[data-ai-label]').textContent`), chipName, at);
                    assert.deepEqual(await choices(), alias, at);
                    assert.deepEqual(await room(), alias.model === 'openvibe/auto' ? [] : [alias.model], `the next answer uses ${chipName}: ${at}`);
                    await tab.evaluate(`document.querySelector('[data-ai-open]').click()`);
                    await until(tab, `!!document.querySelector('.ov-ai-find')`);
                    assert.equal(await tab.evaluate(`document.querySelector('[data-ai-label]').textContent`), chipName, `reopen: ${at}`);
                    assert.deepEqual(await choices(), alias, `reopen: ${at}`);
                    await compareSwitch();
                    assert.deepEqual(await choices(), alias, 'canceling an empty Compare restores the chosen mode');
                }
            }
            await tab.close();
        }
        const race = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        const ready = () => until(race, '!!document.querySelector(".ov-ai-find")');
        const open = () => race.evaluate('document.querySelector("[data-ai-open]").click()');
        const save = () => race.evaluate('document.querySelector(".ov-ai-sheet footer .ovk-btn--primary").click()');
        const disabled = () => race.evaluate('document.querySelector(".ov-ai-sheet footer .ovk-btn--primary").disabled');
        const choose = (name) => race.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find(b => b.querySelector('strong').firstChild.textContent.trim() === ${JSON.stringify(name)}).click()`);
        const status = () => race.evaluate('document.querySelector(".ov-ai-status").textContent');
        const waitNode = async fn => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('fixture did not receive the controlled save'); };
        remote.delete('image.picture');
        await race.goto(base + '/saved?task=image.picture&theme=paper', NAV);
        await open(); await ready(); await choose('DeepSeek Chat');
        heldSave = { path: `${BLOG_SAVED}/image.picture` };
        await save(); await waitNode(() => heldSave.finish);
        await choose('Qwen3 Max');
        assert.equal(await disabled(), true, 'redrawing after a choice cannot create a second write');
        assert.equal(await status(), 'Saving…');
        await save();
        assert.equal(saved.length, 1);
        heldSave.finish(); heldSave = null;
        await until(race, 'document.querySelector(".ov-ai-status").textContent.includes("previous choice")');
        assert.equal(await disabled(), false);
        assert.deepEqual(saved.shift().body, MODES.choice);
        heldSave = { path: `${BLOG_SAVED}/image.picture` };
        await save(); await waitNode(() => heldSave.finish);
        await race.evaluate('document.querySelector(".ov-ai-x").click()');
        const beforeRead = reads.get('image.picture');
        await open();
        assert.equal(await race.evaluate('!!document.querySelector(".ov-ai-skeleton")'), true);
        assert.equal(reads.get('image.picture'), beforeRead, 'reopen waits for its pending write before GET');
        heldSave.finish(); heldSave = null;
        await ready();
        assert.equal(reads.get('image.picture'), beforeRead + 1);
        assert.deepEqual(saved.shift().body, PIN);
        assert.deepEqual(remote.get('image.picture'), PIN);

        remote.delete('chat.reply');
        await race.goto(base + '/saved?task=chat.reply&theme=paper&preset=1', NAV);
        await until(race, 'document.querySelector("[data-ai-label]").textContent === "Qwen3 Max"');
        remote.set('chat.reply', MODES.choice);
        await open(); await ready();
        assert.equal(await disabled(), true, 'first open honors a default change after the mount read');
        assert.equal(await status(), 'Choose a model to change the saved default.');
        await save();
        assert.equal(saved.length, 0, 'untouched room pin did not overwrite the newly saved default');
        await choose('Qwen3 Max'); await save();
        await until(race, 'document.querySelector(".ov-ai-status").textContent === "Saved for this task."');
        assert.deepEqual(saved.shift().body, PIN, 'an explicit selection can replace the default');

        for (const [url, expected] of [['/prefill-compare', [PIN, MODES.choice]], ['/prefill-cheapest', MODES.recommended_pick]]) {
            await race.goto(base + url, NAV);
            await open(); await ready();
            assert.deepEqual(await race.evaluate('JSON.parse(document.querySelector("[data-ai-value]").value)'), expected);
            assert.equal(await race.evaluate('window.events.length'), 0, 'mount/open is not a user choice');
        }
        console.log('ai-choice-compare-chrome: both Blog tasks and Chat reread saved defaults without overwriting them; 390/1280 light and dark');
        console.log('ai-choice-compare-chrome: source-masked (pinned or not), fallback and post-open account defaults are never promoted without a picked row; explicit picks still save');
        console.log('ai-choice-compare-chrome: a Compare toggle\'s room choice survives a reopen after the account default changes, and does not unlock Save');
        console.log('ai-choice-compare-chrome: legacy Auto and Economy stay single routes without adding Compare lanes; Compare → Done before a model keeps the chip, value and room route in sync');
        console.log('ai-choice-compare-chrome: sources limited, search keeps the cursor, compare picks up to 3 and refuses a fourth, the chip says 3 models, off returns to one with the save button');
    } finally {
        heldRead?.finish?.();
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
