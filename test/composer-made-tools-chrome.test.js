'use strict';
const serveCss = require('./helpers/serve-css');
// Plan 355: the composer's Tools with the tools people make (/api/v1/made-tools), in a real headless Chrome against a
// stub Tools. Off unless the page turns it on; on, a signed-in person sees their own tools first and public made tools in
// a search, runs one with their own token (never a cookie), cannot pay twice by pressing again while a run is out, gets
// an answer that came after they left, is stopped when the account changed before a run or a save, is told when their
// list did not load (never "none"), and makes a tool from their words, saved private.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-made-tools-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');

const A = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZA', B = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZB';
const tok = (sub) => `x.${Buffer.from(JSON.stringify({ subject_id: sub, sub: 7 })).toString('base64url')}.y`;
const MINE = { id: 'mtl_01HZZZZZZZZZZZZZZZZZZZZZZM', owner: { subject: A }, slug: 'tldr', name: 'My TLDR', summary: 'Summarise in a line.', kind: 'prompt', visibility: 'private', version: 1,
    input: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } } };
const THEIRS = { ...MINE, id: 'mtl_01HZZZZZZZZZZZZZZZZZZZZZZT', owner: { subject: B }, slug: 'haiku', name: 'Haiku it', summary: 'Summary as a haiku.', visibility: 'public' };
const MADE = { ...MINE, id: 'mtl_01HZZZZZZZZZZZZZZZZZZZZZZN', slug: 'shout', name: 'Shout', summary: 'Capital letters.' };

const log = [];
const held = [];   // run answers the test lets go of
let mineFails = false;
const json = (res, body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
        const auth = String(req.headers.authorization || '');
        const who = auth.startsWith('Bearer ') ? JSON.parse(Buffer.from(auth.slice(7).split('.')[1], 'base64url').toString()).subject_id : null;
        if (u.pathname.startsWith('/api/v1/')) log.push({ method: req.method, path: u.pathname + u.search, who, cookie: req.headers.cookie || null, body: raw ? JSON.parse(raw) : null });
        if (u.pathname === '/api/v1/tools/popular') return json(res, { tools: [{ id: 'count', name: 'Word Counter', description: 'Words.' }] });
        if (u.pathname === '/api/v1/tools') return json(res, { tools: [{ id: 'count', name: 'Word Counter', summary: 'Words.', api: true, files: null, auth: { anonymous: true } }] });
        if (u.pathname === '/api/v1/made-tools' && req.method === 'GET') {
            if (u.searchParams.get('mine')) return mineFails ? json(res, { detail: 'Database is resting' }, 500) : json(res, { tools: who === A ? [MINE, ...(log.some((l) => l.method === 'POST' && l.path === '/api/v1/made-tools') ? [MADE] : [])] : [] });
            return json(res, { tools: [THEIRS, MINE] });
        }
        if (u.pathname === `/api/v1/made-tools/${MINE.id}`) return who === A ? json(res, MINE) : json(res, { detail: 'No tool has that id' }, 404);
        if (u.pathname === `/api/v1/made-tools/${MADE.id}`) return json(res, MADE);
        if (u.pathname === `/api/v1/made-tools/${MINE.id}/run`) return held.push(() => json(res, { state: 'succeeded', tool: MINE.id, result: { text: 'Short.' } }));
        if (u.pathname === '/api/v1/made-tools/draft') return held.push(() => json(res, { draft: { name: 'Shout' }, body: { slug: 'shout', name: 'Shout', summary: 'Capital letters.', kind: 'prompt', visibility: 'public' } }));
        if (u.pathname === '/api/v1/made-tools' && req.method === 'POST') return json(res, MADE, 201);
        if (u.pathname === '/ov-composer.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-composer.js'))); }
        if (u.pathname.startsWith('/api/')) return json(res, {}, 404);
        res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'ov_token=secret; Path=/' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="a" style="margin-top:420px"></div>
<script>window.OV_TOOLS_URL = location.origin; ${u.searchParams.get('made') ? 'window.OV_MADE_TOOLS = true;' : ''}
window.__tok = ${JSON.stringify(tok(A))}; window.OpenVibeNavbar = { token: () => window.__tok };</script>
<script src="/ov-composer.js"></script>
<script>window.box = OpenVibeComposer.mount(document.getElementById('a'), { preset: 'chat', id: 'c1' });</script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-made-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const ctx = await browser.newContext();
    try {
        const open = async (query, width = 390) => {
            const page = await h.openPage(browser, ctx, { width, height: 860 });
            await page.goto(`${base}/${query}`, { maxMs: 5000 });
            const until = async (expr, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
            assert.ok(await until('!!document.querySelector("#c1 textarea")'), 'the composer mounts');
            await page.evaluate(`(() => { const t = document.querySelector('#c1 textarea'); t.value = 'a long story about a cat'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
            await page.evaluate(`document.querySelector('#c1 .ovc-more').click()`);
            assert.ok(await until(`!!document.querySelector('dialog.ovc-add[open] .ovc-add-row[data-tool=tools]')`), 'a Tools row in the +');
            await page.evaluate(`document.querySelector('dialog.ovc-add .ovc-add-row[data-tool=tools]').click()`);
            return { page, until };
        };
        const rows = `[...document.querySelectorAll('#c1 .ovc-tools .ovc-repo-list .ovc-repo-row')].map((r) => r.textContent)`;
        const note = `document.querySelector('#c1 .ovc-tools .ovc-repo-note').textContent`;
        const pick = (name) => `[...document.querySelectorAll('#c1 .ovc-tools .ovc-repo-row')].find((r) => r.querySelector('b').textContent === ${JSON.stringify(name)}).click()`;

        // Off by default: the catalogue only, nothing asked of made tools, no Make row.
        {
            const { page, until } = await open('');
            assert.ok(await until(`${rows}.length === 1`), 'the catalogue');
            // The Make row is drawn with the finder, before the catalogue: it is there now or never.
            assert.equal(await page.evaluate(`!!document.querySelector('#c1 .ovc-tools-make')`), false, 'no Make row while it is off');
            await wait(300);
            assert.equal(log.filter((l) => l.path.includes('made-tools')).length, 0, 'nothing asked of made tools while it is off');
            await page.close();
        }

        // Your list does not answer: said, never "you have none"; the catalogue still shows.
        {
            mineFails = true;
            const { page, until } = await open('?made=1');
            assert.ok(await until(`/Your tools did not load: Database is resting/.test(${note})`), 'a list that failed is said');
            assert.deepEqual(await page.evaluate(rows), ['Word CounterWords.']);
            mineFails = false;
            await page.close();
            log.length = 0;
        }

        // On: your own tools first, asked with your token and never a cookie.
        const { page, until } = await open('?made=1');
        assert.ok(await until(`${rows}.length === 2`), 'yours and the catalogue');
        assert.deepEqual(await page.evaluate(rows), ['My TLDRYours, only you see it. Summarise in a line.', 'Word CounterWords.']);
        const mineAsk = log.find((l) => l.path === '/api/v1/made-tools?mine=1');
        assert.deepEqual([mineAsk.who, mineAsk.cookie], [A, null], 'your list, with your token, no cookie');
        const size = (width) => page.send('Emulation.setDeviceMetricsOverride', { width, height: 860, deviceScaleFactor: 1, mobile: width < 600 });
        for (const w of [390, 1280]) { await size(w); await h.eventually(async () => assert.equal(await page.evaluate('document.documentElement.scrollWidth'), w, `nothing wider than ${w} px`)); }
        await size(390);

        // A search: yours that fit, public made tools from others, the catalogue.
        await page.evaluate(`(() => { const f = document.querySelector('#c1 .ovc-tools .ovc-repo-q'); f.value = 'summar'; f.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        assert.ok(await until(`${rows}.length === 3`), 'three rows');
        assert.deepEqual(await page.evaluate(rows), ['My TLDRYours, only you see it. Summarise in a line.', 'Haiku itMade by someone. Summary as a haiku.', 'Word CounterWords.']);

        // Your tool: its own input with what you wrote, and what it costs.
        await page.evaluate(pick('My TLDR'));
        assert.ok(await until(`(() => { const t = document.querySelector('#c1 .ovc-tools-form textarea'); return t && t.value === 'a long story about a cat'; })()`), 'what you wrote is in');
        assert.match(await page.evaluate(note), /paid from your allowance/);
        assert.match(await page.evaluate(`document.querySelector('#c1 .ovc-tools-page').href`), new RegExp(`/make#${MINE.id}$`));

        // Run; while it is out, Back, the same tool again and Run: no second run, so no second charge.
        await page.evaluate(`(() => { window.__go1 = document.querySelector('#c1 .ovc-tools-go'); window.__go1.click(); })()`);
        for (let i = 0; i < 100 && !held.length; i++) await wait(30);
        const run = log.find((l) => l.path.endsWith('/run'));
        assert.deepEqual([run.who, run.cookie, run.body], [A, null, { input: { text: 'a long story about a cat' } }], 'run as you, with your token and input, no cookie');
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-back').click()`);
        assert.ok(await until(`${rows}.length >= 1`));
        await page.evaluate(pick('My TLDR'));
        assert.ok(await until(`!!document.querySelector('#c1 .ovc-tools-form textarea')`));
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-go').click()`);
        assert.ok(await until(`${note} === 'It is still running: its answer comes here.'`), 'a second press is refused while the run is out');
        await wait(200);
        assert.equal(log.filter((l) => l.path.endsWith('/run')).length, 1, 'one run only');

        // The answer comes after you moved on: kept, and shown when you open the tool again.
        held.shift()();
        // The first run's own button says Run again only once that run is over, so its answer has been handled.
        assert.ok(await until(`window.__go1.textContent === 'Run'`), 'the first run is over');
        assert.equal(await page.evaluate(`!!document.querySelector('#c1 .ovc-tools-out')`), false, 'a late answer does not jump into the view you are in');
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-back').click()`);
        assert.ok(await until(`${rows}.length >= 1`));
        await page.evaluate(pick('My TLDR'));
        assert.equal(await until(`(() => { const o = document.querySelector('#c1 .ovc-tools-out'); return o && o.textContent; })()`), 'Short.');
        assert.match(await page.evaluate(note), /came after you left/);

        // Another account between opening the tool and Run: refused before anything is sent.
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-again').click()`);
        assert.ok(await until(`!!document.querySelector('#c1 .ovc-tools-form textarea')`));
        await page.evaluate(`window.__tok = ${JSON.stringify(tok(B))}`);
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-go').click()`);
        assert.ok(await until(`${note} === 'You switched accounts: open the tool again.'`), 'the account change is said');
        await wait(200);
        assert.equal(log.filter((l) => l.path.endsWith('/run')).length, 1, 'no run as the other account');
        await page.evaluate(`window.__tok = ${JSON.stringify(tok(A))}`);

        // Make a tool: your words; a second press makes nothing more; an account change before the save saves nothing.
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-back').click()`);
        assert.ok(await until(`!!document.querySelector('#c1 .ovc-tools-make')`), 'a Make row');
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-make').click()`);
        assert.equal(await until(`(() => { const t = document.querySelector('#c1 .ovc-tools-form textarea'); return t && t.value; })()`), 'a long story about a cat');
        await page.evaluate(`(() => { const t = document.querySelector('#c1 .ovc-tools-form textarea'); t.value = 'Say it again in capital letters'; })()`);
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-go').click()`);
        for (let i = 0; i < 100 && !held.length; i++) await wait(30);
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-form').requestSubmit()`);
        await wait(150);
        assert.equal(log.filter((l) => l.path === '/api/v1/made-tools/draft').length, 1, 'one draft for two presses');
        await page.evaluate(`window.__tok = ${JSON.stringify(tok(B))}`);
        held.shift()();
        assert.ok(await until(`${note} === 'You switched accounts: open the tool again.'`), 'the account change is said');
        assert.equal(log.filter((l) => l.method === 'POST' && l.path === '/api/v1/made-tools').length, 0, 'nothing saved on the other account');
        await page.evaluate(`window.__tok = ${JSON.stringify(tok(A))}`);
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-go').click()`);
        for (let i = 0; i < 100 && !held.length; i++) await wait(30);
        held.shift()();
        assert.ok(await until(`document.querySelector('#c1 .ovc-tools-title').textContent === 'Shout'`), 'the new tool opens');
        const made = log.filter((l) => l.method === 'POST' && l.path === '/api/v1/made-tools');
        assert.equal(made.length, 1);
        assert.deepEqual([made[0].who, made[0].cookie, made[0].body.visibility], [A, null, 'private'], 'saved private, as you');
        assert.deepEqual(log.find((l) => l.path === '/api/v1/made-tools/draft').body, { description: 'Say it again in capital letters' });
        await page.evaluate(`document.querySelector('#c1 .ovc-tools-back').click()`);
        assert.ok(await until(`${rows}.some((r) => r.startsWith('Shout'))`), 'your new tool is in your list');
        console.log('composer-made-tools-chrome: off by default; yours first and public made tools in a search, run with your token, one run per press, a late answer kept, a switched account refused, a failed list said, a tool made private');
    } finally {
        while (held.length) held.shift()();
        await browser.close();
        server.closeAllConnections();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
