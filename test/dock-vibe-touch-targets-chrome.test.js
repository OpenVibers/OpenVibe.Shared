'use strict';
const serveCss = require('./helpers/serve-css');
// Plan 131: on a touch screen, Vibe's own buttons are a finger's target. Real Chrome at 390x780 with touch emulation
// (pointer: coarse), the Dock's look and Vibe's own (dock.css, dock-vibe.css), a conversation whose answer started a
// timer and set a reminder with a link: the mic, the picture and Code buttons, the round send and the Undo / Open chips
// and the Vibe header’s Back, New and Open in Chat each measure 44 px and answer a hit test across a 44 px box
// around their centre, and nothing scrolls sideways.
// At 1280 px with a mouse the composer keeps its 40 px tools and the chips stay small.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');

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
const PAGE = (theme) => {
    const vars = Object.entries(BUILTIN_THEMES.find(t => t.id === theme).variables).map(([k,v]) => k + ':' + v).join(';');
    return `<!doctype html><html lang="en" data-theme="${theme}" data-theme-mode="${theme==='paper'?'light':'dark'}" data-ov-motion="off" style="${vars}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vibe</title><link rel="icon" href="data:,">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; form-action 'none'">
<link rel="stylesheet" href="/dock.css">
<style>body{margin:0;font:15px system-ui}#panel{max-width:420px;height:720px;display:flex;flex-direction:column}</style>
<script>${PRELUDE}</script><script src="/dock-vibe.js"></script></head><body><div id="panel" class="ovdk"></div>
<script>const G = OpenVibeDockVibe.GLYPHS; OpenVibeDockVibe.mount(document.getElementById('panel'), { ...window.ctx, icons: { vibe: G.spark, send: G.send, clock: G.clock, bell: G.bell } });</script></body></html>`;
};

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const json = (s, b) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE(u.searchParams.get('theme') === 'paper' ? 'paper' : 'vibe')); }
    const file = /^\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (file && fs.existsSync(path.join(ROOT, file[1]))) { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, file[1]))); }
    if (u.pathname === '/api/vibe/conversations') return json(200, { conversations: [], count: 0 });
    if (u.pathname === '/api/vibe/chat') return json(200, { chat: { slug: 'v1', name: 'Vibe', url: 'https://openvibe.chat/vibe/v1' }, messages: MSGS.filter((m) => m.id > (Number(u.searchParams.get('after')) || 0)) });
    return json(404, {});
});

const TOOLS = ['.ovdk-send-tools .ovdk-mic', '.ovdk-send-tools .ovdk-attach', '.ovdk-send-tools .ovdk-go'];
const CHIPS = ['.ovdk-res-a button', '.ovdk-res-a a'];
const HEADER = ['.ovdk-vibe-h .ovdk-vibe-back', '.ovdk-vibe-h .ovdk-vibe-fresh', '.ovdk-vibe-h .ovdk-away'];
const TARGETS = [...TOOLS, ...CHIPS, ...HEADER];
const measure = `(() => ${JSON.stringify(TARGETS)}.flatMap((sel) => [...document.querySelectorAll(sel)].filter((b) => b.getClientRects().length).map((b) => {
    const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === b || b.contains(e)); };
    return { sel, name: b.getAttribute('aria-label') || b.textContent.trim() || '?', w: Math.round(r.width), h: Math.round(r.height),
        reach: hits(cx, cy - 21) && hits(cx, cy + 21) && hits(cx - 21, cy) && hits(cx + 21, cy) };
})))()`;
const sideways = `(() => ({ page: document.scrollingElement.scrollWidth - innerWidth,
    cards: [...document.querySelectorAll('.ovdk-res-c, .ovdk-send')].map((c) => c.scrollWidth - c.clientWidth).filter((d) => d > 0) }))()`;

async function open(browser, size, touch, theme) {
    const context = await browser.newContext();
    const p = await h.openPage(browser, context, {...size, block:['https://*']});
    await p.send('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 1 } : { enabled: false });
    await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}`, { maxMs: 6000 });
    await h.eventually(async () => assert.strictEqual(await p.evaluate("matchMedia('(pointer: coarse)').matches"), touch, touch ? 'a touch screen' : 'a mouse'));
    let m;
    await h.eventually(async () => {
        m = await p.evaluate(measure);
        for (const sel of TARGETS) assert.ok(m.some((b) => b.sel === sel), `${sel} is drawn: ${JSON.stringify(m)}`);
    }, { timeout: 8000 });
    return { p, m, context };
}

async function keyboardHeader(p, where) {
    await p.evaluate("document.body.tabIndex=-1;document.body.focus()");
    const labels = [];
    for (const _ of HEADER) {
        await p.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        await p.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        labels.push(await p.evaluate("document.activeElement.getAttribute('aria-label')"));
    }
    assert.deepStrictEqual(labels, ['Back to your chats','New chat','Open in Chat'], where + ': all three header controls in keyboard order');
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-vibe-touch-'));
    const browser = await h.launch({ tmpDir, args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] });
    try {
        for (const theme of ['paper','vibe']) for (const [width,height] of [[390,780],[1280,860]]) for (const touch of [true,false]) {
            const where = `${width}/${theme}/${touch?'coarse':'fine'}`;
            const {p,m,context} = await open(browser,{width,height},touch,theme);
            try {
                if (touch) {
                    const small = m.filter(b=>b.w<44||b.h<44||!b.reach);
                    assert.deepStrictEqual(small, [], where + ': every Vibe button is 44px across its hit box: ' + JSON.stringify(m.map(b=>[b.name,b.w,b.h,b.reach])));
                } else {
                    const sizes = selectors=>m.filter(b=>selectors.includes(b.sel)).map(b=>b.h);
                    assert.deepStrictEqual([...new Set(sizes([...TOOLS,...HEADER]))],[40],where + ': desktop tools and header keep 40px');
                    assert.ok(sizes(CHIPS).every(x=>x<44),where + ': fine-pointer chips stay small');
                }
                assert.deepStrictEqual(await p.evaluate(sideways),{page:0,cards:[]},where + ': no horizontal overflow');
                await keyboardHeader(p,where);
                console.log(where + ': header ' + m.filter(b=>HEADER.includes(b.sel)).map(b=>`${b.name} ${b.w}x${b.h}`).join(', ') + '; keyboard order, no overflow');
            } finally { await p.close(); await context.dispose(); }
        }
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir,{recursive:true,force:true});
    }
})().catch((e) => { console.error(e); process.exit(1); });
