'use strict';
// Open overlays, sheets and menus live in the browser's top layer (the owner, 12-20: "I can click only at a certain
// edge of the button. Fix for any and all buttons"; Live #1674's dialog fix applied to Shared): OpenVibePicker,
// OVIconPicker, OVDrop, OVGate and OVSurfaces' sheet each open above a full-screen layer at the top z-index, every
// button in them is its whole box at centre and edges (390 and 1366), and closing restores the page.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('overlay-top-layer-chrome: skipped (no Chrome)');
    process.exit(0);
}
const root = path.join(__dirname, '..');
const scripts = new Set(['ov-picker.js', 'ov-icon-picker.js', 'ov-drop.js', 'ov-gate.js', 'surfaces.js']);
const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;padding:16px;font:15px system-ui;background:#0b0f19;color:#e6edf7}
button{min-height:40px;padding:0 12px}
#cover{position:fixed;inset:0;z-index:2147483647;cursor:text}
#custom-sheet{position:fixed;left:50%;top:30%;width:min(340px,calc(100vw - 32px));transform:translateX(-50%);padding:20px;border-radius:14px;background:#162033;color:#e6edf7;box-shadow:0 20px 60px rgba(0,0,0,.6)}
</style>
<script>
window.OVGlyphs = { names: () => ['horn', 'bell'], icon: (n) => document.createTextNode(n) };
</script>
<script src="/surfaces.js"></script>
<script src="/ov-picker.js"></script>
<script src="/ov-icon-picker.js"></script>
<script src="/ov-drop.js"></script>
<script src="/ov-gate.js"></script>
</head><body>
<button id="picker-anchor" type="button">Picker</button>
<button id="icon-anchor" type="button">Icon</button>
<button id="drop-anchor" type="button">Drop</button>
<button id="gate-anchor" type="button">Gate</button>
<button id="sheet-open" type="button">Sheet</button>
<div id="custom-sheet" hidden><p>Sheet</p><button id="sheet-btn" type="button">Apply</button></div>
<div id="cover">a page layer, an embed or an extension on top of everything</div>
<script>
window.__sheetSurface = null;
document.getElementById('sheet-open').addEventListener('click', () => {
    const el = document.getElementById('custom-sheet'); el.hidden = false;
    window.__sheetSurface = OVSurfaces.sheet({ el, opener: document.getElementById('sheet-open'), close: () => {} });
    window.__sheetSurface.open();
});
window.__sweep = (selector) => {
    const root = document.querySelector(selector);
    if (!root) return [{ error: 'missing ' + selector }];
    const out = [];
    for (const b of root.querySelectorAll('button, a[role="menuitem"], [role="option"]')) {
        const r = b.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        const dx = Math.min(4, r.width / 4), dy = Math.min(4, r.height / 4);
        const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + dx, r.top + r.height / 2], [r.right - dx, r.top + r.height / 2], [r.left + r.width / 2, r.top + dy], [r.left + r.width / 2, r.bottom - dy]];
        for (const [x, y] of pts) {
            if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { out.push({ text: b.textContent.trim().slice(0, 24), off: [x, y] }); continue; }
            const at = document.elementFromPoint(x, y);
            if (!at || !(at === b || b.contains(at))) out.push({ text: b.textContent.trim().slice(0, 24), at: at && (at.id || at.className || at.tagName) });
        }
    }
    return out;
};
window.__hits = (selector) => {
    const b = document.querySelector(selector);
    if (!b) return null;
    const r = b.getBoundingClientRect(), dx = Math.min(4, r.width / 4);
    return [r.left + r.width / 2, r.left + dx, r.right - dx].map((x) => {
        const at = document.elementFromPoint(x, r.top + r.height / 2);
        return !!(at && (at === b || b.contains(at)));
    });
};
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    const name = u.slice(1);
    if (scripts.has(name)) {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(root, name)));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page);
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-top-layer-')) });
    try {
        for (const [width, height] of [[390, 844], [1366, 768]]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height });
            await p.goto(base, { maxMs: 7000 });
            const until = async (expr, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`${width}: timed out: ${expr}`); await pause(30); } };
            const restored = async (what) => {
                const at = await p.evaluate('(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e && e.id; })()');
                assert.equal(at, 'cover', `${width} ${what}: closing restores the page under the top layer`);
            };
            const settle = async () => {
                await p.evaluate(`new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))`);
                await pause(550);
            };
            const assertTop = async (sel, what) => {
                assert.equal(await p.evaluate(`!!(document.querySelector(${JSON.stringify(sel)}) || {}).matches && document.querySelector(${JSON.stringify(sel)}).matches(':popover-open')`), true, `${width} ${what}: open in the browser's top layer`);
                assert.equal(await p.evaluate(`document.querySelector(${JSON.stringify(sel)}).matches(':popover-open')`), true);
            };
            const sweep = async (sel, what) => {
                const misses = await p.evaluate(`window.__sweep(${JSON.stringify(sel)})`);
                assert.deepEqual(misses, [], `${width} ${what}: every button's whole box is its target: ${JSON.stringify(misses)}`);
            };

            // OpenVibePicker: sheet on a phone, popover on a computer, with done, close and row buttons.
            await p.evaluate(`OpenVibePicker.open({ anchor: document.getElementById('picker-anchor'), title: 'Pick', multi: true, value: ['a'], rows: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }] })`);
            await until(`!!document.querySelector('.ovp')`);
            await settle();
            await assertTop('.ovp', 'picker');
            await assertTop('.ovp-veil', 'picker veil');
            assert.deepEqual(await p.evaluate(`window.__hits('.ovp-row[data-id=b]')`), [true, true, true], `${width} picker: row button hit at centre and edges`);
            await sweep('.ovp', 'picker');
            await p.evaluate(`document.querySelector('.ovp-x').click()`);
            await until(`!document.querySelector('.ovp')`, 1500);
            await restored('picker');

            // OVIconPicker: the panel and its sheet scrim are in the top layer.
            await p.evaluate(`OVIconPicker.open({ value: '', anchor: document.getElementById('icon-anchor') })`);
            await until(`!!document.querySelector('.ovip')`);
            await settle();
            await assertTop('.ovip', 'icon picker');
            if (width <= 640) await assertTop('.ovip-scrim', 'icon picker scrim');
            await assertTop('.ovip', 'icon picker');
            assert.deepEqual(await p.evaluate(`window.__hits('.ovip-none')`), [true, true, true], `${width} icon picker: first button hit at centre and edges`);
            await sweep('.ovip', 'icon picker');
            await p.evaluate('OVIconPicker.close()');
            await until(`!document.querySelector('.ovip')`, 1000);
            await restored('icon picker');

            // OVDrop: the menu opens in the top layer; its rows are the target everywhere.
            await p.evaluate(`OVDrop.open(document.getElementById('drop-anchor'), [{ label: 'One', onClick: () => {} }, { label: 'Two', onClick: () => {} }], { label: 'Menu' })`);
            await until(`!!document.querySelector('.ovdrop.is-open')`);
            await settle();
            await assertTop('.ovdrop', 'ov-drop');
            assert.deepEqual(await p.evaluate(`window.__hits('.ovdrop-item')`), [true, true, true], `${width} ov-drop: menu row hit at centre and edges`);
            await sweep('.ovdrop', 'ov-drop');
            await p.evaluate('OVDrop.close()');
            await until(`!document.querySelector('.ovdrop')`, 1200);
            await restored('ov-drop');

            // OVGate: the confirmation layer with Yes/No buttons is above any page layer too.
            await p.evaluate(`(() => { window.__gatePromise = OVGate.ask('flashing', { anchor: document.getElementById('gate-anchor') }); return true; })()`);
            await until(`!!document.querySelector('.ov-gate-layer.is-open')`);
            await settle();
            await assertTop('.ov-gate-layer', 'ov-gate');
            assert.deepEqual(await p.evaluate(`window.__hits('.ov-gate-yes')`), [true, true, true], `${width} ov-gate: Yes button hit at centre and edges`);
            await sweep('.ov-gate-layer', 'ov-gate');
            await p.evaluate(`document.querySelector('.ov-gate-no').click()`);
            await until(`!document.querySelector('.ov-gate-layer')`, 1500);
            await restored('ov-gate');

            // OVSurfaces.sheet on a non-dialog element: the sheet itself is promoted to the top layer and comes back out.
            await p.evaluate(`document.getElementById('sheet-open').click()`);
            await until(`!!window.__sheetSurface && document.getElementById('custom-sheet').matches(':popover-open')`);
            await settle();
            assert.deepEqual(await p.evaluate(`window.__hits('#sheet-btn')`), [true, true, true], `${width} sheet: sheet button hit at centre and edges`);
            await sweep('#custom-sheet', 'sheet');
            await p.evaluate(`window.__sheetSurface.dismiss(); document.getElementById('custom-sheet').hidden = true;`);
            await until(`!document.getElementById('custom-sheet').matches(':popover-open')`);
            await restored('sheet');
            await p.close();
        }
        console.log('overlay-top-layer-chrome: picker, icon picker, ov-drop, ov-gate and sheets open above a top-z layer, every button hit at centre and edges, closing restores the page (390 and 1366)');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
