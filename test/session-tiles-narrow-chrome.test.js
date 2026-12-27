'use strict';
const serveCss = require('./helpers/serve-css');
// The new Code start at 320px: its question then the composer, a complete settings summary and four starters.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('session-tiles-narrow-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#0b0f17;color:#e8ecf3;font:15px system-ui}#host{position:fixed;inset:0}</style>
<script src="/ov-session.js"></script></head><body><div id="host"></div>
<script>window.__s = OpenVibeSession.mount(document.getElementById('host'), { base: location.origin + '/api/frame', token: 'signed-in-test', sibling: (f) => '/' + f, actor: true, codes: true, title: 'Codes' });</script></body></html>`;
const json = (res, s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p === '/api/frame/run-options') return json(res, 200, { agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }, { id: 'actor', name: 'Actor', kind: 'actor' }, { id: 'codes', name: 'Codes', kind: 'codes' }], places: [{ kind: 'auto', name: 'Auto' }], models: [] });
    if (p === '/api/frame/choices') return json(res, 200, { groups: [] });
    if (p === '/api/frame/actor') return json(res, 200, { id: 'agt_1', name: 'Juniper', status: 'idle', now: { cost_today: 0 }, caps: { usd: 1 } });
    if (p === '/api/frame/runs') return json(res, 200, { runs: [], partial: [] });
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-tiles-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 320, height: 650 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovse-mode').length"), 4, 'the modes'), { timeout: 8000 });
        await p.evaluate("document.querySelector('.ovse-mode[data-mode=code]').click(); 1");
        await h.eventually(async () => assert.ok(await p.evaluate("document.querySelector('.ovse-ctx span').textContent.includes('Codes')"), 'the Code summary'), { timeout: 8000 });
        const m = await p.evaluate(`(() => {
            const chip = document.querySelector('.ovse-ctx'), word = chip.querySelector('span'), composer = document.querySelector('.ovse-compose');
            return { cut: word.scrollWidth > word.clientWidth + 1 || word.scrollHeight > word.clientHeight + 1,
                tileCount: document.querySelectorAll('.ovse-how.is-tiles').length, starterCount: document.querySelectorAll('.ovse-starter').length,
                welcome: document.querySelector('.ovse-hello').getBoundingClientRect().bottom, inputTop: composer.getBoundingClientRect().top,
                inputBottom: composer.getBoundingClientRect().bottom, summaryTop: chip.getBoundingClientRect().top };
        })()`);
        assert.equal(m.cut, false, JSON.stringify(m));
        assert.equal(m.tileCount, 0);
        assert.equal(m.starterCount, 4);
        assert.ok(m.welcome <= m.inputTop && m.inputBottom <= m.summaryTop, JSON.stringify(m));
        console.log('session-tiles-narrow-chrome: the 320px Code start has the input first and one uncut summary, four starters');

    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
