'use strict';
// The one model picker, 4.419.0 (the owner 12-12: "model selector sucks and needs complete overhaul and needs to
// function properly"; "always use shared systems"): search keeps the cursor and filters every list; data-sources shows
// only what the page can run; Compare (data-compare="3") picks up to three, refuses a fourth, names "3 models" on the
// chip and carries the list in the value and the event; switching it off leaves one and the save button.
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
const saved = [];
const page = (sources, endpoint = '/choices', choice = null) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/ov-ai-choice.css"><style>body{background:#0b1220;color:#e6edf7;font:15px system-ui;padding:24px}</style>
<form>${render({ task: 'chat.reply', label: 'Vibe', endpoint, saveEndpoint: endpoint, choice, compare: 3, sources })}</form><script src="/ov-ai-choice.js"></script>
<script>window.events = []; document.addEventListener('ai-choice', (e) => window.events.push(e.detail));</script>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ov-ai-choice.js' || u.pathname === '/ov-ai-choice.css') { res.writeHead(200, { 'content-type': u.pathname.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1)))); }
    if (u.pathname === '/modes/chat.reply' && req.method === 'PUT') {
        let raw = '';
        req.on('data', (chunk) => { raw += chunk; });
        return req.on('end', () => { saved.push(JSON.parse(raw)); res.end('{}'); });
    }
    if (u.pathname === '/choices' || u.pathname === '/modes') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify(u.pathname === '/modes' ? MODES : CHOICES));
    }
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u.pathname === '/auto' || u.pathname === '/pin') return res.end(page(['openvibe'], '/modes', u.pathname === '/pin' ? PIN : null));
    res.end(page(u.pathname === '/all' ? null : ['openvibe']));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aichoice-'));
    const browser = await h.launch({ tmpDir });
    const until = async (p, fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timed out: ' + fn); await new Promise((r) => setTimeout(r, 60)); } };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await p.goto(base + '/', { maxMs: 5000 });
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
        // Compare: three, never four.
        await p.evaluate(`document.querySelector('.ov-ai-switch').click()`);
        assert.equal(await p.evaluate(`document.querySelector('.ov-ai-switch').getAttribute('aria-checked')`), 'true');
        const pick = (name) => p.evaluate(`[...document.querySelectorAll('.ov-ai-option')].find((b) => b.querySelector('strong').firstChild.textContent.trim() === ${JSON.stringify(name)}).click()`);
        await pick('DeepSeek V4.1 Flash'); await pick('Qwen3 Max');
        const full = await p.evaluate(`({ chip: document.querySelector('[data-ai-label]').textContent, value: JSON.parse(document.querySelector('[data-ai-value]').value).map((c) => c.model), disabled: [...document.querySelectorAll('.ov-ai-option[aria-disabled=true] strong')].map((s) => s.firstChild.textContent.trim()), count: document.querySelector('.ov-ai-count').textContent, last: window.events[window.events.length - 1] })`);
        assert.equal(full.chip, '3 models');
        assert.deepEqual(full.value, ['openvibe/auto', 'deepseek/deepseek-v4-flash', 'qwen/qwen3-max']);
        assert.deepEqual(full.disabled.sort(), ['Claude Sonnet 5.5', 'DeepSeek Chat'], 'a fourth is refused');
        assert.match(full.count, /^3 of 3 chosen/);
        assert.equal(full.last.choices.length, 3, 'the event carries the list');
        await pick('Claude Sonnet 5.5');
        assert.equal(await p.evaluate(`JSON.parse(document.querySelector('[data-ai-value]').value).length`), 3, 'still three');
        await pick('Qwen3 Max');
        assert.equal(await p.evaluate(`document.querySelector('[data-ai-label]').textContent`), '2 models', 'a tap removes one');
        // Off: one model, the save button back.
        await p.evaluate(`document.querySelector('.ov-ai-switch').click()`);
        const one = await p.evaluate(`({ chip: document.querySelector('[data-ai-label]').textContent, value: JSON.parse(document.querySelector('[data-ai-value]').value), save: !!document.querySelector('.ov-ai-sheet footer .ovk-btn--primary') && document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').textContent })`);
        assert.equal(one.chip, 'Auto');
        assert.equal(Array.isArray(one.value), false);
        assert.equal(one.save, 'Use this for every Vibe');
        // A page that runs every source shows every list.
        const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await q.goto(base + '/all', { maxMs: 5000 });
        await q.evaluate(`document.querySelector('[data-ai-open]').click()`);
        await until(q, `document.querySelectorAll('.ov-ai-options h3').length >= 3`);
        assert.equal(await q.evaluate(`[...document.querySelectorAll('.ov-ai-options h3')].map((h) => h.textContent).join('|')`), 'Models|Your keys|Your machines');
        // Saving without a click on a model must not pin the catalogue example. A server-rendered
        // per-run choice also survives both hydration and reopening the sheet.
        for (const [path, label, expected] of [['/auto', 'Auto', MODES.picked], ['/pin', 'Qwen3 Max', PIN]]) {
            await q.goto(base + path, { maxMs: 5000 });
            await q.evaluate(`document.querySelector('[data-ai-open]').click()`);
            await until(q, `!!document.querySelector('.ov-ai-sheet footer .ovk-btn--primary')`);
            await q.evaluate(`document.querySelector('.ov-ai-sheet footer .ovk-btn--primary').click()`);
            await until(q, `document.querySelector('.ov-ai-status').textContent === 'Saved for this task.'`);
            assert.deepEqual(saved.shift(), expected, 'the actual PUT body');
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
        console.log('ai-choice-compare-chrome: saved mode and explicit pin survive a different catalogue estimate');
        console.log('ai-choice-compare-chrome: sources limited, search keeps the cursor, compare picks up to 3 and refuses a fourth, the chip says 3 models, off returns to one with the save button');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
