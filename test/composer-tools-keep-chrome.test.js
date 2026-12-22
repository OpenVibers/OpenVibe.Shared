'use strict';
const serveCss = require('./helpers/serve-css');
// Plan 217 (config-agent-1205: the timestamp converter and the UUID validator lost the chosen mode after a run): in the
// composer's Tools, the mode you chose, the switches and the fields you filled come back on "Change the input" and
// when you go Back and pick the same tool again; a second run sends the same mode. In a real headless Chrome at 390 px.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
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
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/api/v1/tools/popular') return json(res, { tools: [TOOLS.timestamp, TOOLS.uuid] });
    const m = /^\/api\/v1\/tools\/(timestamp|uuid)(\/schema|\/run)?$/.exec(u.pathname);
    if (m && !m[2]) return json(res, TOOLS[m[1]]);
    if (m && m[2] === '/schema') return json(res, { $defs: { input: SCHEMA[m[1]] } });
    if (m && m[2] === '/run' && req.method === 'POST') {
        let b = '';
        req.on('data', (c) => { b += c; });
        req.on('end', () => { runs.push({ tool: m[1], input: JSON.parse(b).input }); json(res, { state: 'succeeded', tool: m[1], result: { text: `ran ${m[1]}` } }); });
        return;
    }
    if (u.pathname === '/ov-composer.js' || u.pathname === '/ov-window.js' || u.pathname === '/ov-capture.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.pathname.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px"><div id="a" style="margin-top:420px"></div>
<script>window.OV_TOOLS_URL = location.origin;</script>
<script src="/ov-composer.js"></script>
<script>window.box = OpenVibeComposer.mount(document.getElementById('a'), { preset: 'chat', id: 'c1' });</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-tools-keep-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 860 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        const P = `document.querySelector('#c1 .ovc-tools')`;
        const state = `(() => { const p = ${P}; const f = p && p.querySelector('.ovc-tools-form'); if (!f) return null; return { title: p.querySelector('.ovc-tools-title').textContent, on: [...f.querySelectorAll('.ovc-tools-chip[aria-pressed=true]')].map((c) => c.textContent), text: [...f.querySelectorAll('.ovc-tools-in')].map((c) => c.value) }; })()`;
        const pick = async (name) => {
            assert.ok(await until(`[...${P}.querySelectorAll('.ovc-repo-row')].some((r) => r.querySelector('b').textContent === ${JSON.stringify(name)})`), `${name} is listed`);
            await page.evaluate(`[...${P}.querySelectorAll('.ovc-repo-row')].find((r) => r.querySelector('b').textContent === ${JSON.stringify(name)}).click()`);
            return until(`(() => { const s = ${state}; return s && s.title === ${JSON.stringify(name)} ? s : null; })()`);
        };
        const chip = (word) => page.evaluate(`[...${P}.querySelectorAll('.ovc-tools-chip')].find((c) => c.textContent === ${JSON.stringify(word)}).click()`);
        const type = (i, v) => page.evaluate(`(() => { const c = ${P}.querySelectorAll('.ovc-tools-in')[${i}]; c.value = ${JSON.stringify(v)}; c.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        const run = async () => { const n = runs.length; await page.evaluate(`${P}.querySelector('.ovc-tools-go').click()`); assert.ok(await until(`!!${P}.querySelector('.ovc-tools-out')`), 'the answer shows'); assert.equal(runs.length, n + 1); return runs[n]; };

        assert.ok(await until('!!document.querySelector("#c1 textarea")'), 'the composer mounts');
        await page.evaluate(`document.querySelector('#c1 .ovc-more').click()`);
        assert.ok(await until(`!!document.querySelector('dialog.ovc-add[open] .ovc-add-row[data-tool=tools]')`), 'a Tools row in the +');
        await page.evaluate(`document.querySelector('dialog.ovc-add .ovc-add-row[data-tool=tools]').click()`);

        // The timestamp converter: to-date and a Unix time, run.
        assert.deepEqual((await pick('Timestamp converter')).on, ['now'], 'it opens on its default mode');
        await chip('to-date');
        await type(0, '1700000000');
        assert.deepEqual(await run(), { tool: 'timestamp', input: { mode: 'to-date', text: '1700000000' } });

        // Change the input: the mode and the time are still there, and a second run sends the same.
        await page.evaluate(`${P}.querySelector('.ovc-tools-again').click()`);
        const again = await until(`(() => { const s = ${state}; return s && s.title === 'Timestamp converter' ? s : null; })()`);
        assert.deepEqual(again, { title: 'Timestamp converter', on: ['to-date'], text: ['1700000000'] }, 'Change the input keeps the chosen mode');
        assert.match(await page.evaluate(`${P}.querySelector('.ovc-repo-note').textContent`), /last input/);
        assert.deepEqual(await run(), { tool: 'timestamp', input: { mode: 'to-date', text: '1700000000' } }, 'the second run keeps the mode');

        // The UUID validator: validate, then Back before running; picking it again keeps validate and the text.
        await page.evaluate(`${P}.querySelector('.ovc-tools-back').click()`);
        assert.deepEqual((await pick('UUID generator and validator')).on, ['generate']);
        await chip('validate');
        await type(1, 'not-a-uuid');
        await page.evaluate(`${P}.querySelector('.ovc-tools-back').click()`);
        const uuid = await pick('UUID generator and validator');
        assert.deepEqual(uuid.on, ['validate'], 'Back and the same tool again keeps validate');
        assert.equal(uuid.text[1], 'not-a-uuid');
        assert.deepEqual(await run(), { tool: 'uuid', input: { mode: 'validate', text: 'not-a-uuid' } });

        // Each tool keeps its own: the timestamp converter is still on to-date.
        await page.evaluate(`${P}.querySelector('.ovc-tools-back').click()`);
        assert.deepEqual((await pick('Timestamp converter')).on, ['to-date'], 'each tool keeps its own mode');
        assert.equal(await page.evaluate('document.documentElement.scrollWidth'), 390, 'nothing wider than the phone');
        console.log('composer-tools-keep-chrome: the chosen mode and fields survive Change the input, Back and a second run, per tool');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
