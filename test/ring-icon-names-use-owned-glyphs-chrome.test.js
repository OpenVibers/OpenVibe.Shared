'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const icons = require('../ov-icons');
const glyphs = require('../glyphs');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ring-icon-names-use-owned-glyphs-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0];
    if (name === '/shared/ov-icons.js' || name === '/shared/ov-icons.css') {
        res.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : 'text/css');
        return res.end(fs.readFileSync(path.join(root, path.basename(name))));
    }
    if (!['/', '/?light'].includes(req.url)) { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html data-theme-mode="${req.url.includes('light') ? 'light' : 'dark'}" data-ov-motion="off">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{--text-primary:#e6edf7;--accent:#3b82f6;background:#0b1220;color:var(--text-primary)}
:root[data-theme-mode="light"]{--text-primary:#0f172a;--accent:#2563eb;background:#f8fafc}
body{margin:8px;font:16px system-ui} button{display:flex;align-items:center;gap:8px;min-width:44px;min-height:44px;background:none;color:inherit;border:0}
</style>
<button id="settings"><span id="live" class="ov-icon" data-icon="gear" data-size="44"></span>Settings</button>
<button id="printed"><span class="ov-icon" data-icon="gear" data-ovi="gear" data-size="44" aria-hidden="true" style="--ovi-size:44px">${icons.svg('gear')}</span>Printed</button>
<script src="/shared/ov-icons.js"></script><script>document.getElementById('settings').addEventListener('click',()=>{window.pressed=(window.pressed||0)+1})</script>`);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ring-owned-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir });
        const base = `http://127.0.0.1:${server.address().port}`;
        const owned = glyphs.path('gear').match(/d="([^"]+)"/)[1];
        for (const width of [390, 1280]) for (const mode of ['dark', 'light']) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 700, block: ['*://openvibe.network/*'] });
            try {
                await p.goto(base + (mode === 'light' ? '/?light' : '/'), { maxMs: 5000 });
                await h.eventually(async () => assert.equal(await p.evaluate(`document.querySelectorAll('.ov-icon .ovi-glyph').length`), 2));
                const r = await p.evaluate(`(() => { const els=[...document.querySelectorAll('.ov-icon')]; return els.map(e=>{const g=e.querySelector('.ovi-glyph'), path=g.querySelector('path'), box=g.getBBox(), b=e.closest('button').getBoundingClientRect(); return {name:e.dataset.ovi,d:path.getAttribute('d'),ink:getComputedStyle(g).stroke, w:box.width,h:box.height,width:b.width,height:b.height, hidden:e.getAttribute('aria-hidden'),ring:e.querySelectorAll('.ovi-ring').length};});})()`);
                for (const row of r) {
                    assert.equal(row.name, 'gear');
                    assert.equal(row.d, owned, 'actual mounted and printed glyphs have the same owned path');
                    assert.equal(row.ink, mode === 'light' ? 'rgb(15, 23, 42)' : 'rgb(230, 237, 247)');
                    assert.ok(row.w > 10 && row.h > 10, 'glyph has visible geometry');
                    assert.ok(row.width >= 44 && row.height >= 44);
                    assert.equal(row.hidden, 'true');
                    assert.equal(row.ring, 1);
                }
                assert.equal(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), true);
                await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                assert.equal(await p.evaluate('document.activeElement.id'), 'settings');
                await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
                await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
                assert.equal(await p.evaluate('window.pressed'), 1);
                if (width === 390) {
                    const pt = await p.evaluate("(() => { const r=document.querySelector('#live').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()");
                    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
                    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    await h.eventually(async () => assert.equal(await p.evaluate('window.pressed'), 2));
                }
                await p.evaluate("OpenVibeIcons.set(document.querySelector('#live'), {icon: 'arrow-left'}), true");
                assert.equal(await p.evaluate("document.querySelector('#live').dataset.ovi"), 'arrow-left');
                assert.equal(await p.evaluate("document.querySelector('#live .ovi-glyph path').getAttribute('d')"), glyphs.path('arrow-left').match(/d="([^"]+)"/)[1]);
                console.log(width, mode, 'owned glyph, printed and mounted, keyboard/touch, theme and redraw');
            } finally { await p.close(); }
        }
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
