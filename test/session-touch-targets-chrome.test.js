'use strict';
const serveCss = require('./helpers/serve-css');
// A finger's target in the session's mode row (4.428.0; Codex's 390 px walk of Actor /chat with touch, UI note #727):
// Chat, Agent and Code (glyph-only on a phone) were 33 x 36 px, the "how it runs" chip 45 x 34 and the free AI ring
// 36 x 34. On a touch screen each shown control of the row is at least 44 x 44 px, answers a touch across it, and the
// page still has no sideways scroll at 390 px. With a mouse the row keeps its compact size.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('session-touch-targets-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#0b0f17;color:#e8ecf3;font:15px system-ui}#host{position:fixed;inset:0}</style>
<script src="/ov-session.js"></script></head><body><div id="host"></div>
<script>window.__s = OpenVibeSession.mount(document.getElementById('host'), { base: location.origin + '/api/frame', token: 'signed-in-test', sibling: (f) => '/' + f, actor: true, codes: true, title: 'Vibe' });</script></body></html>`;
const json = (res, s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p === '/api/frame/run-options') return json(res, 200, { agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }, { id: 'actor', name: 'Actor', kind: 'actor' }, { id: 'codes', name: 'Codes', kind: 'codes' }], places: [{ kind: 'auto', name: 'Auto' }] });
    if (p === '/api/frame/choices') return json(res, 200, { groups: [] });
    if (p === '/api/frame/actor') return json(res, 200, { id: 'agt_1', name: 'Juniper', status: 'idle', now: { cost_today: 0 }, caps: { usd: 1 } });
    if (p === '/api/frame/runs') return json(res, 200, { runs: [], partial: [] });
    res.writeHead(404); res.end();
});

const measure = `(() => [...document.querySelectorAll('.ovse-ctxrow .ovse-mode, .ovse-ctxrow .ovse-ctx, .ovse-ctxrow .ovse-road, .ovse-ctxrow .ovse-level')]
    .filter((b) => !b.hidden && b.offsetParent !== null).map((b) => {
        const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === b || b.contains(e)); };
        return { name: b.getAttribute('aria-label') || b.title || b.className, w: Math.round(r.width), h: Math.round(r.height),
            reach: hits(cx, cy - 20) && hits(cx, cy + 20) && hits(cx - 20, cy) && hits(cx + 20, cy) };
    }))()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'session-touch-')) });
    try {
        // A touch screen at 390 px.
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.ok(await p.evaluate("matchMedia('(pointer: coarse)').matches"), 'a touch screen'));
        let m;
        await h.eventually(async () => {
            m = await p.evaluate(measure);
            assert.ok(m.filter((b) => /ovse-mode|Auto|Chat|Agent|Code/.test(b.name)).length >= 4, `the four modes are drawn: ${JSON.stringify(m)}`);
            assert.ok(m.some((b) => /How it runs/.test(b.name)), 'the how-it-runs chip is drawn');
            const small = m.filter((b) => b.w < 44 || b.h < 44);
            assert.deepStrictEqual(small, [], `each is at least 44 x 44: ${JSON.stringify(m.map((b) => [b.name, b.w, b.h]))}`);
            const short = m.filter((b) => !b.reach);
            assert.deepStrictEqual(short, [], `each answers a touch across 40 px: ${JSON.stringify(short)}`);
        }, { timeout: 8000 });
        assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth'), 390, 'no sideways scroll');

        // A mouse: the row keeps its compact size.
        const d = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await d.goto(base, { maxMs: 8000 });
        await h.eventually(async () => {
            const sizes = await d.evaluate(measure);
            assert.ok(sizes.length >= 5, `drawn on a computer (${sizes.length})`);
            assert.ok(sizes.filter((b) => /Chat|Agent|Code/.test(b.name)).every((b) => b.h < 44), `compact with a mouse: ${JSON.stringify(sizes.map((b) => [b.name, b.h]))}`);
        }, { timeout: 8000 });
        console.log(`session-touch-targets-chrome: ${m.length} controls of the mode row are 44 px targets on a touch screen; compact with a mouse: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
