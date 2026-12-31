'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('run-delta-scroll-chrome: skipped (no Chrome)'); process.exit(0); }

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-run.js') { res.setHeader('content-type', 'application/javascript'); return res.end(fs.readFileSync(path.join(__dirname, '../ov-run.js'))); }
    if (req.url === '/') return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-run.css"><body style="margin:0"><div id="host" style="height:100vh"></div><script src="/ov-run.js"></script>');
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-run-delta-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const width of [390, 1280]) {
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 820 });
            await page.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
            await page.evaluate(`(async () => {
                window.fetch = async (url) => {
                    if (url.endsWith('/events')) return { ok: true, body: new ReadableStream({ start(c) { window.stream = c; } }) };
                    return { ok: true, json: async () => url.includes('/steps?') ? { steps: [{ seq: 1, kind: 'message', text: Array(80).fill('Earlier paragraph.').join('\\n\\n') }] } : { ref: 'codes:a', kind: 'code', status: 'running' } };
                };
                window.view = OpenVibeRun.mount(document.getElementById('host'), { blank: true });
                await view.open('codes:a');
                window.thread = document.querySelector('.ovr-thread');
                window.frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                window.burst = () => stream.enqueue(new TextEncoder().encode(Array.from({ length: 1000 }, () => 'event: delta\\ndata: {"seq":1,"text":"more streamed words "}\\n\\n').join('')));
                await frames();
            })()`);
            const first = await page.evaluate(`({ top: thread.scrollTop, height: thread.scrollHeight, client: thread.clientHeight })`);
            assert.ok(first.height > first.client, `${width}: fixture scrolls`);
            await page.evaluate('burst(); frames()');
            const followed = await page.evaluate('({ gap: thread.scrollHeight - thread.clientHeight - thread.scrollTop, nodes: document.querySelector(".ovr-words").childNodes.length })');
            assert.ok(followed.gap <= 2, `${width}: streaming follows the bottom (gap ${followed.gap})`);
            assert.equal(followed.nodes, 81, `${width}: burst adds one tail to 80 paragraphs`);
            await page.evaluate('thread.scrollTop = 40; frames()');
            const before = await page.evaluate('thread.scrollTop');
            await page.evaluate('burst(); frames()');
            assert.equal(await page.evaluate('thread.scrollTop'), before, `${width}: streaming preserves the reader position`);
            assert.equal(await page.evaluate('document.documentElement.scrollWidth'), width, `${width}: no horizontal overflow`);
            await page.evaluate('view.destroy()');
        }
        console.log('run-delta-scroll-chrome: phone 390 and desktop 1280 follow streaming, preserve reading position and avoid overflow');
    } finally {
        await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
