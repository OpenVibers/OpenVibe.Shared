'use strict';
const serveCss = require('./helpers/serve-css');
// The Code start screen's setup tiles on a small phone (4.386.0; UI notes #172 #174, Codex 12-09 at 320 px: "Set it…"
// and "Cod…" cut, the tiles running under the composer). Over a local Frame at 320x650 in Code mode:
//   - no tile's value is cut;
//   - Your AI, alone on its row, takes the row;
//   - scrolled to the end, the last tile ends above the mode strip and the composer.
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
        await h.eventually(async () => assert.ok(await p.evaluate("document.querySelectorAll('.ovse-how.is-tiles .ovse-how-c.is-own').length === 1"), 'the Code tiles'), { timeout: 8000 });
        let m;
        await h.eventually(async () => {
            m = await p.evaluate(`(() => {
                const tiles = [...document.querySelectorAll('.ovse-how.is-tiles .ovse-how-c')];
                const cut = tiles.map((t) => t.querySelector('.ovse-how-t b')).filter((v) => v.scrollWidth > v.clientWidth + 1 || v.scrollHeight > v.clientHeight + 1).map((v) => v.textContent);
                const own = tiles[tiles.length - 1], grid = own.parentElement;
                const sc = [...document.querySelectorAll('*')].find((e) => e.contains(own) && e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY));
                if (sc) sc.scrollTo({ top: sc.scrollHeight, behavior: 'instant' });
                const strip = document.querySelector('.ovse-modes'), comp = document.querySelector('.ovse-compose');
                const floor = Math.min(...[strip, comp].filter(Boolean).map((e) => e.getBoundingClientRect().top));
                return { cut, ownW: Math.round(own.getBoundingClientRect().width), gridW: Math.round(grid.getBoundingClientRect().width), lastBottom: Math.round(own.getBoundingClientRect().bottom), floor: Math.round(floor) };
            })()`);
            assert.deepStrictEqual(m.cut, [], `no value cut (${JSON.stringify(m)})`);
        });
        assert.ok(Math.abs(m.ownW - m.gridW) <= 1, `Your AI alone on its row takes the row (${m.ownW} of ${m.gridW})`);
        assert.ok(m.lastBottom <= m.floor, `scrolled to the end, the last tile ends above the mode strip and the composer (${m.lastBottom} vs ${m.floor})`);
        console.log('session-tiles-narrow-chrome: at 320 px no value is cut, Your AI takes its row, the tiles end above the composer: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
