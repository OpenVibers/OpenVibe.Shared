'use strict';
const serveCss = require('./helpers/serve-css');
// The menu's Vibe shows what is running as one slim live line (4.405.0; the owner, 12-11: "these sessions, like little UI
// with running, which is by the way broken because it's been running 17 hours … ugly, it's stuck. Improve it"). The
// quiet Dock timeline (dock-timeline.js, as the menu lends it) at 390 px:
//   - one row, not a card: under 90 px tall (the card was 225 px), the title, "Code · running for 25 min";
//   - a step with no news for over two hours says so in amber ("no news for 17 h") and stops breathing;
//   - a tap opens the session (onOpen gets the step); Stop stops it and opens nothing.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('vibe-live-line-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
let now = null;
const stops = [];
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;background:#0b0f17;color:#e8ecf3;font:15px system-ui}</style>
<script src="/dock-timeline.js"></script></head><body><div id="top"></div>
<script>window.opened = []; window.m = OpenVibeDockTimeline.mount(document.getElementById('top'), { quiet: true, token: 't', base: location.origin, onOpen: (n) => window.opened.push(n.ref) });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const file = /^\/([a-z0-9-]+\.js)$/.exec(p);
    if (file && fs.existsSync(path.join(ROOT, file[1]))) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, file[1]))); }
    if (p === '/api/v1/agent/timeline') return json(200, { now, needs_you: [], entries: now ? [now] : [], counts: {} });
    if (p === '/api/v1/agent/kill-switch' && req.method === 'POST') { stops.push(1); now = null; return json(200, { stopped: [] }); }
    return json(404, {});
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function eventually(fn, ms = 6000, what = 'condition') {
    const end = Date.now() + ms;
    while (Date.now() < end) { const v = await fn(); if (v) return v; await pause(50); }
    throw new Error(`Timed out: ${what}`);
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-live-line-')) });
    const read = (p) => p.evaluate("(() => { const l = document.querySelector('.ovdt-live'); if (!l) return null; const r = l.getBoundingClientRect(); return { h: Math.round(r.height), text: l.innerText.replace(/\\s+/g, ' ').trim(), stale: l.classList.contains('is-stale'), card: [...document.querySelectorAll('.ovdt-card')].some((c) => c.getClientRects().length > 0) }; })()");
    try {
        // Running for 25 minutes: one slim line.
        now = { id: 'tl_1', ref: 'tsk_1', product: 'codes', mode: 'code', status: 'running', title: 'Run hello world in a fresh project', started_at: ago(25) };
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(base, { maxMs: 6000 });
        const fresh = await eventually(() => read(p), 6000, 'the live line');
        assert.ok(fresh.h < 90, `one slim row, not a card: ${fresh.h} px`);
        assert.strictEqual(fresh.card, false, 'no card in the menu');
        assert.strictEqual(fresh.text, 'Run hello world in a fresh project Code · running for 25 min');
        assert.strictEqual(fresh.stale, false);
        console.log('vibe-live-line-chrome: a running step is one slim line that says how long');

        // A tap opens the session.
        await p.evaluate("document.querySelector('.ovdt-live').click()");
        assert.strictEqual(await p.evaluate('JSON.stringify(window.opened)'), '["tsk_1"]', 'onOpen gets the step');
        console.log('vibe-live-line-chrome: a tap opens its session');

        // No news for 17 hours: amber, honest.
        now = { ...now, started_at: ago(17 * 60) };
        const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await q.goto(base, { maxMs: 6000 });
        const stale = await eventually(() => read(q), 6000, 'the stale line');
        assert.strictEqual(stale.stale, true);
        assert.strictEqual(stale.text, 'Run hello world in a fresh project Code · no news for 17 h');
        console.log('vibe-live-line-chrome: no news for two hours says so, in amber');

        // Stop: stops it, opens nothing, and the line goes.
        await q.evaluate("document.querySelector('.ovdt-live-btn.is-stop').click()");
        await eventually(() => stops.length === 1, 4000, 'the stop');
        assert.strictEqual(await q.evaluate('window.opened.length'), 0, 'Stop opens nothing');
        await eventually(() => q.evaluate("!document.querySelector('.ovdt-live')"), 4000, 'the line goes');
        console.log('vibe-live-line-chrome: Stop stops it and the line goes');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
