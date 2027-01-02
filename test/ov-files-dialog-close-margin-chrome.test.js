'use strict';
// The full-size dialog is outside the card. A host's ordinary button margin must not move Close down.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { draw } = require('../ov-files');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-files-dialog-close-margin-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const card = draw({ v: 1, kind: 'table', name: 'flowers.csv', table: { sheets: [
    { columns: [{ name: 'Flower' }, { name: 'Count' }], rows: [['Daisy', 2], ['Rose', 3]], total: 2 },
] } });
const page = (theme, motion) => `<!doctype html><html data-theme-mode="${theme}" data-ov-motion="${motion}"><head>
<meta name="viewport" content="width=device-width,initial-scale=1"><title>File reader</title>
<style>button, .button { margin-top: 10px; } body { margin: 16px; }</style>
<link rel="stylesheet" href="/ov-files.css"></head><body><button id="host">Host button</button>${card}
<script src="/ov-files.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const mime = { '/ov-files.css': 'text/css', '/ov-files.js': 'text/javascript' }[url.pathname];
    if (mime) { res.writeHead(200, { 'content-type': mime }); return res.end(fs.readFileSync(path.join(root, url.pathname))); }
    if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page(url.searchParams.get('theme'), url.searchParams.get('motion')));
});
const box = (selector) => `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-file-close-'));
    const browser = await h.launch({ tmpDir: temp });
    const results = [];
    try {
        for (const width of [390, 1280]) for (const theme of ['light', 'dark']) for (const motion of ['full', 'calm', 'off']) {
            const ctx = await browser.newContext();
            const p = await h.openPage(browser, ctx, { width, height: 900 });
            const label = `${width}/${theme}/${motion}`;
            await p.goto(`http://127.0.0.1:${server.address().port}/?theme=${theme}&motion=${motion}`);
            await h.eventually(async () => assert.ok(await p.evaluate("!document.querySelector('.ovfv-full').hidden")));
            const open = async () => h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('dialog.ovfv-dialog[open]')")));
            const shut = async () => h.eventually(async () => assert.ok(await p.evaluate("!document.querySelector('dialog.ovfv-dialog') && document.activeElement === document.querySelector('.ovfv-full')")));
            const key = async () => {
                await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
                await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            };
            const tap = async (selector) => {
                const pt = await p.evaluate(box(selector));
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            };
            const measure = async () => p.evaluate(`(async () => { const d = document.querySelector('dialog.ovfv-dialog');
                await Promise.all(d.getAnimations().map((a) => a.finished.catch(() => {})));
                const b = d.querySelector('.ovfv-dialogbar b').getBoundingClientRect(), c = d.querySelector('.ovfv-dialogbar [data-close]'), r = c.getBoundingClientRect(), s = getComputedStyle(c);
                return { margin: s.marginTop, offset: Math.round((r.top + r.height / 2 - b.top - b.height / 2) * 100) / 100,
                    width: r.width, height: r.height, inside: r.left >= 0 && r.right <= innerWidth, focus: document.activeElement === c,
                    hostMargin: getComputedStyle(document.getElementById('host')).marginTop }; })()`);
            await p.evaluate("document.querySelector('.ovfv-full').focus(), 1");
            await key(); await open();
            const keyboard = await measure();
            await key(); await shut();
            await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
            await tap('.ovfv-full'); await open();
            const touch = await measure();
            await tap('.ovfv-dialogbar [data-close]'); await shut();
            results.push({ label, keyboard, touch });
            await p.close(); await ctx.dispose();
        }
        console.log(JSON.stringify(results));
        const expected = { margin: '0px', offset: 0, width: 44, height: 44, inside: true, focus: true, hostMargin: '10px' };
        for (const r of results) for (const how of ['keyboard', 'touch']) assert.deepStrictEqual(r[how], expected, r.label + ' ' + how);
        console.log('ov-files-dialog-close-margin-chrome: 24 keyboard/touch opens and closes, centered Close, host margin unchanged');
    } finally {
        await browser.close(); server.close(); fs.rmSync(temp, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
