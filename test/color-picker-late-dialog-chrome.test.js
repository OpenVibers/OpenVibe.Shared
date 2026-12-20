'use strict';
// A site already running the form kit gets the real picker when a colour-only dialog arrives later.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('color-picker-late-dialog-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const files = new Set(['navbar.js', 'ov-forms.js', 'ov-forms.css', 'ov-color-picker.js', 'ov-color-picker.css']);
const page = `<!doctype html><html data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Late colour dialog</title>
<link rel="stylesheet" href="/ov-forms.css"></head><body>
<label>Native first <input id="native-first" type="color" value="#112233" data-ov-native></label>
<label>Existing form control <select id="already-here"><option>Choice</option></select></label>
<button id="open-late" type="button">Open colour settings</button>
<script src="/navbar.js"></script><script src="/ov-forms.js"></script>
<script>document.getElementById('open-late').addEventListener('click', () => {
    const dialog = document.createElement('dialog');
    dialog.innerHTML = '<form><div data-ov-native><label>Native in dialog <input id="native-late" type="color" value="#223344"></label></div><div><label for="eligible">Theme colour</label><div><input id="eligible" name="theme" type="color" value="#aabbcc"></div></div></form>';
    document.body.appendChild(dialog);
    dialog.showModal();
});</script></body></html>`;
const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://localhost').pathname.slice(1);
    if (!file) {
        res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'" });
        return res.end(page);
    }
    if (!files.has(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'application/javascript' : 'text/css' });
    return res.end(fs.readFileSync(path.join(__dirname, '..', file)));
});

(async () => {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    let browser;
    try {
        browser = await h.launch();
        const base = `http://127.0.0.1:${server.address().port}/`;
        for (const width of [1280, 390]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            await p.goto(base);
            await h.eventually(async () => {
                assert.equal(await p.evaluate("document.querySelector('#already-here').classList.contains('ov-sel-native')"), true, 'form kit is already active');
                return true;
            }, { timeout: 4000 });
            assert.equal(await p.evaluate("!!window.OpenVibeColorPicker || !!document.querySelector('link[href*=ov-color-picker]')"), false, 'an opted-out colour does not load the picker or its stylesheet');
            const xy = JSON.parse(await p.evaluate("(() => { const r = document.querySelector('#open-late').getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()"));
            if (width === 390) {
                await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [xy] });
                await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            } else {
                for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, ...xy, button: 'left', clickCount: 1 });
            }
            await h.eventually(async () => {
                assert.equal(await p.evaluate("!!document.querySelector('dialog[open] #eligible')"), true, `${width}: the fixture opened the late dialog`);
                assert.equal(await p.evaluate("!!document.querySelector('dialog[open] #eligible[data-ovcp-attached] + .ovcp-field') && !!document.querySelector('link[href*=ov-color-picker]')?.sheet"), true, `${width}: the late colour-only dialog gets the custom field and its stylesheet`);
                return true;
            }, { timeout: 4000 });
            const mounted = JSON.parse(await p.evaluate(`(() => {
                const eligible = document.querySelector('#eligible'), field = eligible.nextElementSibling;
                const native = [...document.querySelectorAll('#native-first,#native-late')];
                const sheet = document.querySelector('link[href*=ov-color-picker]');
                return JSON.stringify({ native: native.every(i => i.type === 'color' && !i.hasAttribute('data-ovcp-attached')),
                    ready: Boolean(sheet && sheet.sheet), loaderCount: document.querySelectorAll('script[src*=ov-color-picker]').length,
                    fields: document.querySelectorAll('dialog .ovcp-field').length, width: field.getBoundingClientRect().width,
                    value: new FormData(eligible.form).get('theme') });
            })()`));
            assert.ok(mounted.width > 0, `${width}: the field is visible`);
            assert.deepEqual(mounted, { native: true, ready: true, loaderCount: 1, fields: 1, width: mounted.width, value: '#aabbcc' });
            await p.close();
        }
        console.log('color-picker-late-dialog-chrome: already active forms kit upgrades a nested late colour; opt-outs remain native (1280 and 390)');
    } finally {
        if (browser) await browser.close();
        await new Promise((resolve) => server.close(resolve));
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
