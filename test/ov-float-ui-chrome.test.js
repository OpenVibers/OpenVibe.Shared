'use strict';
// The one look of every floating player (ov-float-ui.js; the owner, 12-21: "Why so different", and a card that said LIVE
// over "Alex is offline"). In real headless Chrome: the header (title, the state chip, close) and the row (sound, chat,
// open) are there with their names, every button is a 44 px target, the chip follows the state it is given (LIVE,
// OFFLINE, a VOD's time, nothing), and on touch a press while the controls are hidden only shows them: Close does
// nothing until they are shown, then it closes. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-float-ui-chrome: skipped (no Chrome)'); process.exit(0); }

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#0b0f19"><div id="box" style="position:fixed;right:12px;bottom:12px;width:320px;height:180px;background:#000;border-radius:14px;overflow:hidden"></div>
<script src="/shared/ov-float-ui.js"></script>
<script>
window.calls = [];
window.ui = OVFloat.ui(document.getElementById('box'), {
  title: 'alex', state: 'live',
  sound: { muted: true, onToggle: () => calls.push('sound') },
  chat: { pressed: false, onToggle: () => calls.push('chat') },
  open: { href: '/back' },
  close: { onClose: () => calls.push('close') },
});
</script></body></html>`;
const server = http.createServer((req, res) => {
    const m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(req.url.split('?')[0]);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-float-ui-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(base + '/');
        await h.eventually(async () => assert.ok(await p.evaluate("getComputedStyle(document.querySelector('.ovfu')).position === 'absolute'"), 'its stylesheet loaded'));

        // what is on it
        const look = await p.evaluate(`(() => {
            const q = (s) => document.querySelector(s);
            const btns = [...document.querySelectorAll('.ovfu-btn')].map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label'), Math.round(r.width), Math.round(r.height)]; });
            return { title: q('.ovfu-title').textContent, chip: q('.ovfu-chip').textContent, state: q('.ovfu-chip').dataset.state, btns, label: q('#box').getAttribute('aria-label') };
        })()`);
        assert.deepStrictEqual(look, {
            title: 'alex', chip: 'LIVE', state: 'live', label: 'alex, live, floating',
            btns: [['Close', 44, 44], ['Turn the sound on', 44, 44], ['Chat', 44, 44], ['Open the full page', 44, 44]],
        }, 'one header and one row, each button a named 44 px target');

        // the chip follows the state it is given
        const chip = () => p.evaluate("(() => { const c = document.querySelector('.ovfu-chip'); return [c.textContent, getComputedStyle(c).display === 'none'] })()");
        await p.evaluate("ui.update({ state: 'offline' })");
        assert.deepStrictEqual(await chip(), ['OFFLINE', false], 'offline says so (never LIVE over an offline picture)');
        await p.evaluate("ui.update({ state: 'vod', time: '1:02' })");
        assert.deepStrictEqual(await chip(), ['1:02', false], 'a VOD shows its time');
        await p.evaluate("ui.update({ state: '' })");
        assert.deepStrictEqual(await chip(), ['', true], 'no state, no chip');

        // touch: hidden controls only show on the first press
        const center = async (sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        const tap = async (pt) => {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        assert.strictEqual(await p.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity"), '0', 'hidden at rest');
        const x = await center('.ovfu-close');
        await tap(x);
        const opacity = () => p.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        await h.eventually(async () => assert.strictEqual(await opacity(), '1', 'the tap shows the controls'));
        const afterFirst = await p.evaluate('calls');
        assert.deepStrictEqual(afterFirst, [], 'a tap on the hidden Close does not close');
        await wait(350);   // past the moment a fresh press only shows them
        await tap(await center('[data-ovfu="sound"]'));
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound'], 'shown: the sound button works'));
        await p.evaluate('ui.update({ muted: false })');
        const label = await p.evaluate("document.querySelector('[data-ovfu=\"sound\"]').getAttribute('aria-label')");
        assert.strictEqual(label, 'Mute', 'its name follows the sound');
        await tap(x);
        await h.eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound', 'close'], 'shown: Close closes'));
        console.log('ov-float-ui-chrome: one look; the chip follows the state; hidden controls take no press');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.message ? e.message : e); process.exit(1); });
