'use strict';
// Plan 53 (UX-04): the "Trying <theme>" bar on a phone, opened again from its edge tab, has a keyboard and a touch way
// back. Before, Escape did nothing, and once the tuck time had passed with focus on Use it, the bar stayed open over the
// page for good after Tab or a tap took focus away. In real Chrome at 390 px: the tuck leaves the page's own focus
// alone; Escape tucks the open bar and puts focus on the tab; Shift+Tab out of it, or a tap on the page, tucks it again
// with focus where the person put it.
// Review of #994: the loader still asked for the bar's previous file (TRY_REV named its old hash), so a browser that had
// it cached reopened a preview on the old bar, where Escape did nothing. Here every file beside the loader is served only
// at its current content hash (immutable, as a site serves a ?v= URL), so a stale TRY_REV shows no bar; each case runs
// cold (a new browser context) and warm (the same tab again, the bar's file from the cache), at 390 and 1280 px, trying
// Paper and Vibe.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { hashAsset } = require('../assets');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('theme-try-bar-escape-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script>window.__ovTryTuckMs = 400;</script><script src="/theme-loader.js"></script>
<style>html,body{margin:0;background:#0b0f17;color:#e8ecf3;font:15px system-ui}#feed{padding:16px 16px 120px}
#composer{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 12px;background:#101622}
#composer input{flex:1;min-width:0;height:44px}#composer button{width:44px;height:44px}</style></head>
<body><main id="feed"><p id="first">A line of the conversation.</p>${'<p>Another line.</p>'.repeat(20)}</main>
<form id="composer"><input id="msg" placeholder="Message"><button id="send" type="button">Send</button></form></body></html>`;
const TYPES = { js: 'application/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const gets = [];
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(page); }
    const m = /^\/([a-z0-9-]+)\.(js|css)$/.exec(p);
    const file = m && path.join(root, p.slice(1));
    if (m && fs.existsSync(file)) {
        const body = fs.readFileSync(file);
        const v = u.searchParams.get('v');
        gets.push(p.slice(1) + (v ? '?v=' + v : ''));
        // The loader itself is the page's own tag (no hash); what it loads from beside itself must name the current one.
        if (p === '/theme-loader.js') { res.writeHead(200, { 'content-type': TYPES.js, 'cache-control': 'no-cache' }); return res.end(body); }
        if (v !== hashAsset(body)) { res.writeHead(404, { 'cache-control': 'no-store' }); return res.end(); }
        res.writeHead(200, { 'content-type': TYPES[m[2]], 'cache-control': 'public, max-age=31536000, immutable' });
        return res.end(body);
    }
    res.writeHead(404); res.end();
});
const KEY = { Tab: 9, Enter: 13, Escape: 27 };
const state = `(() => { const b = document.getElementById('ov-try-bar'); const a = document.activeElement;
    return b && { tucked: b.hasAttribute('data-tucked'), focus: a && (a === document.body ? 'BODY' : a.id || a.getAttribute('aria-label') || a.textContent), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`;

async function run(p, { url, width, name, warm }) {
    const tag = `${width} ${name} ${warm ? 'warm' : 'cold'}`;
    const press = async (key, shift = false) => {
        const k = { key, code: key, windowsVirtualKeyCode: KEY[key], modifiers: shift ? 8 : 0 };
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k, ...(key === 'Enter' ? { text: '\r' } : {}) });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
    };
    // A finger on a phone, the mouse at a desktop width.
    const tap = async (sel) => {
        const [x, y] = await p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
        if (width < 700) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        }
    };
    const tucks = async (focus, why) => h.eventually(async () => {
        const s = await p.evaluate(state);
        assert.ok(s && s.tucked, `${tag}, ${why}: the bar tucks (${JSON.stringify(s)})`);
        assert.strictEqual(s.focus, focus, `${tag}, ${why}: focus is on ${focus}`);
    }, { timeout: 3000 });
    // Past the tuck time (400 ms) by the page's own clock, with no fixed sleep: the bar must still be open then.
    const pastTuck = async () => {
        const t0 = await p.evaluate('performance.now()');
        await h.eventually(async () => assert.ok(await p.evaluate('performance.now()') - t0 > 600), { timeout: 3000 });
    };
    const chip = '#ov-try-bar button[aria-label^="Trying"]';
    const from = gets.length;
    await p.goto(url, { maxMs: 8000 });
    await h.eventually(async () => assert.ok(await p.evaluate(state), `${tag}: the bar is shown (requests: ${gets.slice(from).join(', ')})`), { timeout: 6000 });
    const asked = gets.slice(from).filter((g) => g.startsWith('theme-try.js'));
    const rev = hashAsset(fs.readFileSync(path.join(root, 'theme-try.js')));
    if (warm) assert.ok(asked.every((g) => g === `theme-try.js?v=${rev}`), `${tag}: the bar's file comes from the cache or at its current hash (${asked})`);
    else assert.deepStrictEqual(asked, [`theme-try.js?v=${rev}`], `${tag}: the loader asks for the bar's current file`);
    await p.evaluate("document.getElementById('msg').focus(); 1");
    await tucks('msg', 'typing in the page');
    // Keyboard: Enter on the tab opens it on Use it; it stays open past the tuck time while focus is in it.
    await p.evaluate(`document.querySelector(${JSON.stringify(chip)}).focus(); 1`);
    await press('Enter');
    await pastTuck();
    const s = await p.evaluate(state);
    assert.ok(!s.tucked && s.focus === 'Use it', `${tag}: open with focus on Use it (${JSON.stringify(s)})`);
    await press('Escape');
    await tucks(`Trying ${name}: open to use it or stop`, 'Escape');
    // Shift+Tab out of the open bar, after the tuck time, back to the page's Send.
    await press('Enter');
    await pastTuck();
    await press('Tab', true);
    await tucks('send', 'Shift+Tab out');
    // A tap (or click) on the tab opens it, one on the page after the tuck time tucks it again.
    await tap(chip);
    await h.eventually(async () => assert.strictEqual((await p.evaluate(state)).tucked, false, `${tag}: a tap opens it`), { timeout: 2000 });
    await pastTuck();
    await tap('#first');
    await tucks('BODY', 'a tap on the page');
    assert.strictEqual((await p.evaluate(state)).overflow, 0, `${tag}: no sideways scroll`);
    console.log('theme-try-bar-escape-chrome:', tag);
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'try-esc-'));
    const browser = await h.launch({ tmpDir: dir });
    try {
        for (const width of [390, 1280]) for (const [id, name] of [['paper', 'Paper'], ['vibe', 'Vibe']]) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 844 });
            try {
                const url = `http://127.0.0.1:${server.address().port}/?ov-try=${id}`;
                await run(p, { url, width, name, warm: false });
                await run(p, { url, width, name, warm: true });
            } finally { await p.close(); await browser.send('Target.disposeBrowserContext', { browserContextId: context.id }); }
        }
        console.log('theme-try-bar-escape-chrome: the bar loads by its current hash, cold and warm; Escape, Shift+Tab and a tap on the page tuck the open bar at 390 and 1280 px in Paper and Vibe, focus left where the person put it: passed');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
