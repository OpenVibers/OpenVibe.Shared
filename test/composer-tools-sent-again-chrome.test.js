'use strict';
const serveCss = require('./helpers/serve-css');
// Pressing Run again after a lost answer (the owner, audit 12-24): the composer's Tools send one key per run, as
// ov-run.js and ov-session.js do for a start. In a real headless Chrome against a stub Tools: a catalogue run carries
// idempotency_key in its body (the Frame lets only Content-Type and Accept through), a made tool's run the
// Idempotency-Key header. A dropped connection or a 502 keeps the key, so Run again is the same run; an answer that came
// back, a plain refusal, or another input makes a new one; a second press while that run is out sends nothing.
// Review of 6adc285d: a catalogue run is anonymous, so its key and "one at a time" belong to the person signed in when Run
// is pressed (catalogue-account-change); a form opened again while that run is out shows its answer when it comes, if the
// person, the tool and the input still match, and is left as it is when not (held-return).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-tools-sent-again-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');

const A = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZA';
const B = 'usr_01HZZZZZZZZZZZZZZZZZZZZZZB';
const tok = (sub) => `x.${Buffer.from(JSON.stringify({ subject_id: sub })).toString('base64url')}.y`;
const COUNT = { id: 'count', name: 'Word Counter', summary: 'Words.', status: 'stable', api: true, files: null, auth: { anonymous: true }, hosts: ['count.openvibe.tools'] };
const MINE = { id: 'mtl_01HZZZZZZZZZZZZZZZZZZZZZZM', owner: { subject: A }, slug: 'tldr', name: 'My TLDR', summary: 'Summarise in a line.', kind: 'prompt', visibility: 'private', version: 1,
    input: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } } };

const runs = [];   // { tool, key (body field), header, auth, cookie, input }
const plan = [];   // what the next run answers: 'drop', 'hold', or [body, status]
const held = [];
const json = (res, body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
// Every connection is closed after its answer: Chrome sends a POST again by itself when a reused connection drops, and
// a dropped run here must be one request, as a lost answer is.
const server = http.createServer((req, res) => {
    res.setHeader('connection', 'close');
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
        if (u.pathname === '/api/v1/tools/popular') return json(res, { tools: [COUNT] });
        if (u.pathname === '/api/v1/tools') return json(res, { tools: [COUNT] });
        if (u.pathname === '/api/v1/tools/count') return json(res, COUNT);
        if (u.pathname === '/api/v1/tools/count/schema') return json(res, { $defs: { input: { type: 'object', required: ['text'], properties: { text: { type: 'string' } } } } });
        if (u.pathname === '/api/v1/made-tools' && req.method === 'GET') return json(res, { tools: u.searchParams.get('mine') ? [MINE] : [] });
        if (u.pathname === `/api/v1/made-tools/${MINE.id}`) return json(res, MINE);
        const run = /^\/api\/v1\/(?:tools\/count|made-tools\/(mtl_[0-9A-Z]+))\/run$/.exec(u.pathname);
        if (run && req.method === 'POST') {
            const b = JSON.parse(raw);
            runs.push({ tool: run[1] ? 'made' : 'count', key: b.idempotency_key || null, header: req.headers['idempotency-key'] || null, auth: req.headers.authorization || null, cookie: req.headers.cookie || null, input: b.input });
            const next = plan.shift() || [{ state: 'succeeded', tool: 'count', result: { text: 'Done.' } }];
            if (next === 'drop') return req.socket.destroy();
            if (next === 'hold') return held.push((answer) => json(res, ...answer));
            return json(res, ...next);
        }
        if (u.pathname === '/ov-composer.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-composer.js'))); }
        if (u.pathname.startsWith('/api/')) return json(res, {}, 404);
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px"><div id="a" style="margin-top:420px"></div>
<script>window.OV_TOOLS_URL = location.origin; window.OV_MADE_TOOLS = true;
window.__tok = ${JSON.stringify(tok(A))}; window.OpenVibeNavbar = { token: () => window.__tok };
// Every answer the page has read: what the composer does with it runs before the next evaluate, so nothing waits on time.
window.__read = 0; const f0 = window.fetch;
window.fetch = (...a) => f0(...a).then((r) => { const j = r.json.bind(r); r.json = () => j().finally(() => { window.__read++; }); return r; }, (e) => { window.__read++; throw e; });</script>
<script src="/ov-composer.js"></script>
<script>window.box = OpenVibeComposer.mount(document.getElementById('a'), { preset: 'chat', id: 'c1' });</script>`);
    });
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'composer-sent-again-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 860 });
        await page.goto(`${base}/`, { maxMs: 5000 });
        const until = async (expr, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        assert.ok(await until('!!document.querySelector("#c1 textarea")'), 'the composer mounts');
        await page.evaluate(`(() => { const t = document.querySelector('#c1 textarea'); t.value = 'a long story about a cat'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
        await page.evaluate(`document.querySelector('#c1 .ovc-more').click()`);
        assert.ok(await until(`!!document.querySelector('dialog.ovc-add[open] .ovc-add-row[data-tool=tools]')`), 'a Tools row in the +');
        await page.evaluate(`document.querySelector('dialog.ovc-add .ovc-add-row[data-tool=tools]').click()`);

        const rows = `[...document.querySelectorAll('#c1 .ovc-tools .ovc-repo-list .ovc-repo-row')]`;
        const pick = async (name) => {
            assert.ok(await until(`${rows}.some((r) => r.querySelector('b').textContent === ${JSON.stringify(name)})`), `${name} is listed`);
            await page.evaluate(`${rows}.find((r) => r.querySelector('b').textContent === ${JSON.stringify(name)}).click()`);
            assert.ok(await until(`!!document.querySelector('#c1 .ovc-tools-form textarea')`), `${name}'s form`);
        };
        const back = () => page.evaluate(`document.querySelector('#c1 .ovc-tools-back').click()`);
        const note = `document.querySelector('#c1 .ovc-tools .ovc-repo-note').textContent`;
        const type = (v) => page.evaluate(`(() => { const t = document.querySelector('#c1 .ovc-tools-form textarea'); t.value = ${JSON.stringify(v)}; })()`);
        /** Run, and wait until its request was answered (or dropped) and the button is back. */
        const run = async (answer) => {
            plan.push(answer);
            const n = runs.length;
            await page.evaluate(`document.querySelector('#c1 .ovc-tools-go').click()`);
            assert.ok(await until(`(() => { const g = document.querySelector('#c1 .ovc-tools-go'); return !g || g.textContent !== 'Running…'; })()`), 'the run is over');
            assert.equal(runs.length, n + 1, 'one request');
            return runs[n];
        };
        const again = async () => { await page.evaluate(`document.querySelector('#c1 .ovc-tools-again').click()`); assert.ok(await until(`!!document.querySelector('#c1 .ovc-tools-form textarea')`)); };

        // A catalogue tool. Its answer is lost twice (the connection drops, then a 502 on the way back): the same key.
        await pick('Word Counter');
        const first = await run('drop');
        assert.match(String(first.key), /^ovt-[0-9a-z-]{8,}$/, 'the key rides in the body');
        assert.equal(first.header, null, 'no header the Frame would refuse');
        assert.match(await page.evaluate(note), /did not answer/);
        const second = await run([{ error: 'tools.unreachable', detail: 'OpenVibe.Tools did not answer. Try again in a moment.' }, 502]);
        assert.equal(second.key, first.key, 'Run again after a lost answer is the same run');
        const third = await run([{ state: 'succeeded', tool: 'count', result: { text: 'Done.' } }, 200]);
        assert.equal(third.key, first.key, 'and once more');
        assert.equal(await until(`(() => { const o = document.querySelector('#c1 .ovc-tools-out'); return o && o.textContent; })()`), 'Done.');

        // The answer came back: the next run of the same input is a new one. A plain refusal makes a new key too.
        await again();
        const fourth = await run([{ error: { detail: 'The text is too long' } }, 422]);
        assert.notEqual(fourth.key, first.key, 'an answered run is not replayed');
        assert.deepEqual(fourth.input, first.input, 'the same input');
        assert.equal(await page.evaluate(note), 'The text is too long');
        const fifth = await run('drop');
        assert.notEqual(fifth.key, fourth.key, 'a refusal is not replayed');
        // Another input after a lost answer: a new key (Tools would refuse the old key for it).
        await type('another story');
        const sixth = await run([{ state: 'succeeded', tool: 'count', result: { text: 'Done.' } }, 200]);
        assert.notEqual(sixth.key, fifth.key, 'another input is another run');

        const as = (sub) => page.evaluate(`window.__tok = ${JSON.stringify(tok(sub))}`);
        const out = `(() => { const o = document.querySelector('#c1 .ovc-tools-out'); return o && o.textContent; })()`;
        const field = `document.querySelector('#c1 .ovc-tools-form textarea').value`;
        const press = () => page.evaluate(`document.querySelector('#c1 .ovc-tools-go').click()`);
        const read = () => page.evaluate('window.__read');
        /** Run and hold its answer: the release function, once the request is out. */
        const holdRun = async () => {
            plan.push('hold');
            const n = held.length;
            await press();
            for (let i = 0; i < 150 && held.length === n; i++) await wait(30);
            assert.equal(held.length, n + 1, 'the run is out');
            return held.pop();
        };
        /** Release a held run and wait until the page has read its answer. */
        const release = async (fn, answer) => { const n = await read(); fn(answer); assert.ok(await until(`window.__read > ${n}`), 'its answer is read'); };

        // catalogue-account-change. A loses an answer; B, in the same box, runs the same text: B's own key, never A's
        // (Tools sees no person, so A's key would replay A's run to B). A again: A's key, kept. Each request anonymous.
        await again();
        const a1 = await run('drop');
        await as(B);
        const b1 = await run([{ state: 'succeeded', tool: 'count', result: { text: 'For B.' } }, 200]);
        assert.deepEqual(b1.input, a1.input, 'the same text');
        assert.notEqual(b1.key, a1.key, 'another person is another run');
        assert.equal(await until(out), 'For B.');
        await again();
        await as(A);
        const a2 = await run([{ state: 'succeeded', tool: 'count', result: { text: 'For A.' } }, 200]);
        assert.equal(a2.key, a1.key, 'the same person after a lost answer: the same run');
        assert.equal(await until(out), 'For A.');
        for (const x of [a1, b1, a2]) assert.deepEqual([x.auth, x.cookie], [null, null], 'a catalogue run stays anonymous');
        // A switch while A's run is out: B's press on the tool opened again is B's own run, beside A's.
        await again();
        const aHeld = await holdRun();
        const aKey = runs[runs.length - 1].key;
        await back();
        await as(B);
        await pick('Word Counter');
        const b2 = await run([{ state: 'succeeded', tool: 'count', result: { text: 'For B.' } }, 200]);
        assert.notEqual(b2.key, aKey, 'independent slots: B is not told A\'s run is still running');
        assert.equal(await until(out), 'For B.');
        await release(aHeld, [{ state: 'succeeded', tool: 'count', result: { text: 'For A.' } }]);
        assert.equal(await page.evaluate(out), 'For B.', 'A\'s answer never lands in front of B');
        // A switch while the run is out on the form that ran it: its answer is not shown to the other account.
        await again();
        const bHeld = await holdRun();
        await as(A);
        await release(bHeld, [{ state: 'succeeded', tool: 'count', result: { text: 'For B.' } }]);
        assert.equal(await page.evaluate(out), null, 'B\'s answer is not shown to A');
        assert.equal(await page.evaluate(note), 'You switched accounts: open the tool again.');

        // held-return. While a run is out: Back, the same tool again and Run send nothing; that form shows the run's answer
        // when it comes, with no second request.
        const ran = runs.length;
        const h1 = await holdRun();
        await back();
        await pick('Word Counter');
        await press();
        assert.equal(await page.evaluate(note), 'It is still running: its answer comes here.', 'a second press while it runs is said');
        await release(h1, [{ state: 'succeeded', tool: 'count', result: { text: 'Held.' } }]);
        assert.equal(await until(out), 'Held.', 'the finished run shows on the form that waits for it');
        assert.equal(runs.length, ran + 1, 'no second run beside it, and none after');
        // Edited before the answer came: the form stays, with what you typed.
        await again();
        const h2 = await holdRun();
        await back();
        await pick('Word Counter');
        await press();
        await type('edited while it ran');
        await release(h2, [{ state: 'succeeded', tool: 'count', result: { text: 'Held.' } }]);
        assert.equal(await page.evaluate(out), null, 'another input: not its answer');
        assert.equal(await page.evaluate(field), 'edited while it ran', 'what you typed stays');
        assert.equal(await page.evaluate(note), '', 'and it is no longer said to be running');
        // Another tool opened before the answer came: that tool's form stays.
        const h3 = await holdRun();
        await back();
        await pick('My TLDR');
        await type('my own words');
        await release(h3, [{ state: 'succeeded', tool: 'count', result: { text: 'Held.' } }]);
        assert.equal(await page.evaluate(out), null, 'another tool: not its answer');
        assert.equal(await page.evaluate(`document.querySelector('#c1 .ovc-tools-title').textContent`), 'My TLDR');
        assert.equal(await page.evaluate(field), 'my own words');
        await back();

        // A made tool, paid from your allowance: the Idempotency-Key header, the same after a lost answer.
        await pick('My TLDR');
        const m1 = await run('drop');
        assert.equal(m1.tool, 'made');
        assert.match(String(m1.header), /^ovt-[0-9a-z-]{8,}$/, 'a made run carries the header');
        assert.equal(m1.key, null, 'and nothing new in its body');
        const m2 = await run([{ type: 'about:blank', title: 'Bad gateway', status: 502 }, 502]);
        assert.equal(m2.header, m1.header, 'the same key after a 502 on the way back');
        const m3 = await run([{ state: 'succeeded', tool: MINE.id, result: { text: 'Short.' } }, 200]);
        assert.equal(m3.header, m1.header, 'the same key once more');
        assert.equal(await until(`(() => { const o = document.querySelector('#c1 .ovc-tools-out'); return o && o.textContent; })()`), 'Short.');
        await again();
        const m4 = await run([{ state: 'succeeded', tool: MINE.id, result: { text: 'Short.' } }, 200]);
        assert.notEqual(m4.header, m1.header, 'an answered made run is not replayed');
        assert.notEqual(m4.header, first.key, 'and its keys are its own');
        console.log('composer-tools-sent-again-chrome: Run again after a lost answer sends the same key (body for the catalogue, header for a made tool); an answer, a refusal or another input makes a new one; another account its own; no second run while one is out, and its answer shown on the form that waits for it');
    } finally {
        while (held.length) held.shift()([{ state: 'succeeded' }]);
        await browser.close();
        server.closeAllConnections();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
