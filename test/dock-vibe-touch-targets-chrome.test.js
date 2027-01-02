'use strict';
const serveCss = require('./helpers/serve-css');
// Plan 131: on a touch screen, Vibe's own buttons are a finger's target. Real Chrome at 390x780 with touch emulation
// (pointer: coarse), the Dock's look and Vibe's own (dock.css, dock-vibe.css), a conversation whose answer started a
// timer and set a reminder with a link: the mic, the picture and Code buttons, the round send and the Undo / Open chips
// each measure 44 px and answer a hit test across a 44 px box around their centre, and nothing scrolls sideways.
// At 1280 px with a mouse the composer keeps its 40 px tools and the chips stay small.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('dock-vibe-touch-targets-chrome: skipped (no Chrome)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const at = new Date(Date.now() - 60e3).toISOString();
const MSGS = [
    { id: 701, from: 'you', text: 'Start a 25-minute focus timer and remind me to stretch', at },
    { id: 702, from: 'vibe', text: 'Done.', at, results: [
        { kind: 'timer', action: 'set', id: 'tmr_1', title: 'Focus', when: '25 min' },
        { kind: 'reminder', action: 'set', id: 'rem_1', title: 'Stretch', when: 'at 3 pm', url: 'https://openvibe.chat/reminders' },
    ] },
];
const PRELUDE = `
const call = async (p, o = {}) => {
    const headers = {}; if (o.body != null) headers['content-type'] = o.type || 'application/json';
    const r = await fetch(p, { method: o.method || 'GET', body: o.body, headers });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || String(r.status)); e.status = r.status; throw e; }
    return j;
};
window.ctx = { chatCall: call, active: () => true, save: () => {}, refresh: () => {}, state: () => ({ vibe: { slug: 'v1', at: new Date().toISOString() } }) };`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vibe</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/dock.css">
<style>body{margin:0;font:15px system-ui}#panel{max-width:420px;height:720px;display:flex;flex-direction:column}</style>
<script>${PRELUDE}</script><script src="/dock-vibe.js"></script></head><body><div id="panel" class="ovdk"></div>
<script>const G = OpenVibeDockVibe.GLYPHS; OpenVibeDockVibe.mount(document.getElementById('panel'), { ...window.ctx, icons: { vibe: G.spark, send: G.send, clock: G.clock, bell: G.bell } });</script></body></html>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE); }
    const file = /^\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (file && fs.existsSync(path.join(ROOT, file[1]))) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, file[1]))); }
    if (u.pathname === '/api/vibe/conversations') return json(200, { conversations: [], count: 0 });
    if (u.pathname === '/api/vibe/chat') return json(200, { chat: { slug: 'v1', name: 'Vibe', url: 'https://openvibe.chat/vibe/v1' }, messages: MSGS.filter((m) => m.id > (Number(u.searchParams.get('after')) || 0)) });
    return json(404, {});
});

const TARGETS = ['.ovdk-send-tools .ovdk-mic', '.ovdk-send-tools .ovdk-attach', '.ovdk-send-tools .ovdk-go', '.ovdk-res-a button', '.ovdk-res-a a'];
const measure = `(() => ${JSON.stringify(TARGETS)}.flatMap((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).map((b) => {
    const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === b || b.contains(e)); };
    return { sel, name: b.getAttribute('aria-label') || b.textContent.trim() || '?', w: Math.round(r.width), h: Math.round(r.height),
        reach: hits(cx, cy - 21) && hits(cx, cy + 21) && hits(cx - 21, cy) && hits(cx + 21, cy) };
})))()`;
const sideways = `(() => ({ page: document.scrollingElement.scrollWidth - innerWidth,
    cards: [...document.querySelectorAll('.ovdk-res-c, .ovdk-send')].map((c) => c.scrollWidth - c.clientWidth).filter((d) => d > 0) }))()`;

async function open(browser, size, touch) {
    const p = await h.openPage(browser, await browser.newContext(), size);
    if (touch) await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
    await h.eventually(async () => assert.strictEqual(await p.evaluate("matchMedia('(pointer: coarse)').matches"), touch, touch ? 'a touch screen' : 'a mouse'));
    let m;
    await h.eventually(async () => {
        m = await p.evaluate(measure);
        for (const sel of TARGETS) assert.ok(m.some((b) => b.sel === sel), `${sel} is drawn: ${JSON.stringify(m)}`);
    }, { timeout: 8000 });
    return { p, m };
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-vibe-touch-')) });
    try {
        // A phone: every one a 44 px target, the chips still inside their card, nothing sideways.
        const phone = await open(browser, { width: 390, height: 780 }, true);
        const small = phone.m.filter((b) => b.w < 44 || b.h < 44 || !b.reach);
        assert.deepStrictEqual(small, [], `every Vibe button is a 44 px target on touch: ${JSON.stringify(phone.m.map((b) => [b.name, b.w, b.h, b.reach]))}`);
        const s = await phone.p.evaluate(sideways);
        assert.deepStrictEqual(s, { page: 0, cards: [] }, `nothing scrolls sideways at 390 px: ${JSON.stringify(s)}`);

        // A desktop with a mouse: the composer's tools stay 40 px and the chips 30 px high, as before.
        const desk = await open(browser, { width: 1280, height: 860 }, false);
        const sizes = (sel) => desk.m.filter((b) => b.sel === sel).map((b) => b.h);
        assert.deepStrictEqual([...new Set([...sizes(TARGETS[0]), ...sizes(TARGETS[1]), ...sizes(TARGETS[2])])], [40], `the desktop tools stay 40 px: ${JSON.stringify(desk.m)}`);
        assert.ok([...sizes(TARGETS[3]), ...sizes(TARGETS[4])].every((x) => x < 44), `the desktop chips stay small: ${JSON.stringify(desk.m)}`);
        console.log(`dock-vibe-touch-targets-chrome: ${phone.m.length} Vibe buttons are 44 px targets on touch, the desktop unchanged: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
