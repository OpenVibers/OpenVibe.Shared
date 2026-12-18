'use strict';
// The colour field (4.466.0, S6): real pointer, keys and both sizes. A computer gets a pop-over under the field, a phone a
// sheet; the native input stays in the form and holds the value. OVCP_SHOTS=dir keeps screenshots of each state.
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('color-picker-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const SHOTS = process.env.OVCP_SHOTS || '';
const PAGE = `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Colour</title>
<style>:root{--bg-primary:#0b0f16;--bg-card:#141a24;--bg-input:#0f141d;--bg-hover:#1c2330;--text-primary:#e6edf7;--text-muted:#8b96a8;--border:#263042;--accent:#7c5cff;--success:#22c55e;--warning:#f59e0b;--danger:#ef4444}
body{margin:0;padding:24px 16px;background:var(--bg-primary);color:var(--text-primary);font:15px system-ui}label{display:block;margin:0 0 6px}form>div{margin:0 0 18px}</style>
<link rel="stylesheet" href="/ov-color-picker.css"></head><body>
<form id="f"><div><label for="c">Profile colour</label><input type="color" id="c" name="color" value="#8b5cf6" data-ov-contrast></div>
<div><label for="locked">Locked colour</label><input type="color" id="locked" name="locked" value="#22c55e" disabled></div>
<fieldset id="outer" disabled><legend>Grouped</legend><input type="color" id="grouped" name="grouped" value="#ef4444" aria-label="Grouped colour"></fieldset>
<div><label for="mine">Native on purpose</label><input type="color" id="mine" value="#000000" data-ov-native></div></form>
<script src="/surfaces.js"></script><script src="/ov-color-picker.js"></script></body></html>`;
const FILES = { '/ov-color-picker.js': 'ov-color-picker.js', '/ov-color-picker.css': 'ov-color-picker.css', '/surfaces.js': 'surfaces.js', '/surfaces.css': 'surfaces.css' };
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    const file = FILES[u.pathname];
    if (file) { res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, file))); }
    res.writeHead(404); res.end();
});
const J = (v) => JSON.parse(v);

async function shot(p, name) {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    const { data } = await p.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}
const box = async (p, sel) => J(await p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height, b: r.bottom, r: r.right }); })()`));
const mouse = (p, type, x, y, buttons = 1) => p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : buttons, clickCount: 1, pointerType: 'mouse' });
async function click(p, sel) { const b = await box(p, sel); await mouse(p, 'mouseMoved', b.x, b.y, 0); await mouse(p, 'mousePressed', b.x, b.y); await mouse(p, 'mouseReleased', b.x, b.y); return b; }
async function tap(p, sel) {
    const b = await box(p, sel);
    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x, y: b.y }] });
    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return b;
}
async function key(p, k, shift = false) {
    const code = { Escape: 'Escape', Enter: 'Enter', ArrowRight: 'ArrowRight', ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', Tab: 'Tab' }[k] || k;
    const vk = { Escape: 27, Enter: 13, ArrowRight: 39, ArrowLeft: 37, ArrowUp: 38, ArrowDown: 40, Tab: 9 }[k] || 0;
    const mods = shift ? 8 : 0;
    await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers: mods });
}
// Wait for a condition on the page, never a fixed time (test/fixed-waits.test.js).
const until = (p, expr, timeout = 4000) => h.eventually(async () => { if (!(await p.evaluate(expr))) throw new Error(`not yet: ${expr}`); return true; }, { timeout });
const frames = (p) => p.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
const val = (p) => p.evaluate("document.getElementById('c').value");

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovcp-'));
    const browser = await h.launch({ tmpDir });
    try {
        // ── a computer ──
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 860 });
        await p.goto(base + '/', { maxMs: 6000 });
        await p.evaluate("window.__ev = { input: 0, change: 0 }; const c = document.getElementById('c'); c.addEventListener('input', () => __ev.input++); c.addEventListener('change', () => __ev.change++);");
        const start = J(await p.evaluate(`JSON.stringify({ native: getComputedStyle(document.getElementById('c')).opacity, field: !!document.querySelector('#c ~ .ovcp-field'),
            text: document.querySelector('#c ~ .ovcp-field .ovcp-value').textContent, name: document.querySelector('#c ~ .ovcp-field').getAttribute('aria-label'),
            mine: document.getElementById('mine').dataset.ovcpAttached || null, panels: document.querySelectorAll('.ovcp-panel').length })`));
        assert.strictEqual(start.native, '0', 'the native input is hidden, not removed');
        assert.ok(start.field, 'a field stands where the input was');
        assert.strictEqual(start.text, '#8B5CF6', 'the field shows the hex');
        assert.match(start.name, /Profile colour: #8B5CF6/, 'the field is named by the label and the value');
        assert.strictEqual(start.mine, null, 'data-ov-native keeps the browser\'s own');
        assert.strictEqual(start.panels, 0, 'no panel on the page until it opens');
        await shot(p, 'desktop-1-field');

        // Disabled: its own and a fieldset's, without a reload.
        const dis = J(await p.evaluate(`JSON.stringify({ locked: document.querySelector('#locked ~ .ovcp-field').disabled, grouped: document.querySelector('#grouped ~ .ovcp-field').disabled })`));
        assert.deepStrictEqual(dis, { locked: true, grouped: true }, 'a disabled input (or fieldset) disables its field');
        await p.evaluate("document.getElementById('outer').disabled = false"); await until(p, "!document.querySelector('#grouped ~ .ovcp-field').disabled");
        assert.strictEqual(await p.evaluate("document.querySelector('#grouped ~ .ovcp-field').disabled"), false, 'enabling the fieldset enables the field');
        await p.evaluate("document.getElementById('outer').disabled = true"); await until(p, "document.querySelector('#grouped ~ .ovcp-field').disabled");

        // Open with a real click: a pop-over under the field, focus in the area.
        const field = await click(p, '#c ~ .ovcp-field');
        await until(p, "!!document.querySelector('.ovcp-panel.is-open') && document.activeElement.classList.contains('ovcp-area')");
        const opened = J(await p.evaluate(`(() => { const pn = document.querySelector('.ovcp-panel'); const r = pn.getBoundingClientRect(); return JSON.stringify({ on: !!pn && pn.isConnected,
            side: pn.getAttribute('data-ov-side'), sheet: pn.classList.contains('is-sheet'), top: r.top, left: r.left, right: r.right, focus: document.activeElement.className,
            exp: document.querySelector('#c ~ .ovcp-field').getAttribute('aria-expanded'), dots: pn.querySelectorAll('.ovcp-swatches .ovcp-dot').length,
            theme: [...pn.querySelectorAll('.ovcp-swatches .ovcp-dot')].slice(0, 3).map(d => d.dataset.c) }); })()`));
        assert.ok(opened.on, 'the panel opens');
        assert.strictEqual(opened.sheet, false, 'a computer gets a pop-over, not a sheet');
        assert.ok(/bottom|top/.test(opened.side || ''), 'anchored to the field by the shared surfaces: ' + opened.side);
        assert.ok(opened.top >= field.b - 1, 'under the field');
        assert.strictEqual(opened.exp, 'true');
        assert.match(opened.focus, /ovcp-area/, 'focus starts in the area');
        assert.ok(opened.dots >= 12, 'theme colours and a palette');
        assert.strictEqual(opened.theme[0], '#7c5cff', 'the theme\'s accent comes first');
        await shot(p, 'desktop-2-open');

        // A swatch: a real click chooses it, fires input + change, marks it and remembers it.
        const sw = await p.evaluate("document.querySelectorAll('.ovcp-swatches .ovcp-dot')[9].dataset.c");
        await click(p, '.ovcp-swatches .ovcp-dot:nth-child(10)');
        assert.strictEqual(await val(p), sw, 'the swatch is the value');
        const after = J(await p.evaluate("JSON.stringify({ ev: __ev, pressed: document.querySelector('.ovcp-swatches .ovcp-dot:nth-child(10)').getAttribute('aria-pressed'), recent: [...document.querySelectorAll('.ovcp-recent .ovcp-dot')].map(d => d.dataset.c), hex: document.querySelector('.ovcp-hex').value, field: document.querySelector('#c ~ .ovcp-field .ovcp-value').textContent })"));
        assert.strictEqual(after.ev.change, 1, 'one change');
        assert.strictEqual(after.pressed, 'true', 'the chosen swatch is marked');
        assert.strictEqual(after.recent[0], sw, 'and remembered');
        assert.strictEqual(after.hex, sw.slice(1).toUpperCase(), 'the hex follows');
        assert.strictEqual(after.field, sw.toUpperCase(), 'the field follows');

        // A drag across the area: input while moving, one change at the end.
        await p.evaluate('__ev.input = 0; __ev.change = 0');
        const a = await box(p, '.ovcp-area');
        await mouse(p, 'mouseMoved', a.l + 10, a.t + 10, 0);
        await mouse(p, 'mousePressed', a.l + 10, a.t + 10);
        for (let i = 1; i <= 5; i++) await mouse(p, 'mouseMoved', a.l + 10 + i * (a.w - 30) / 5, a.t + 10 + i * 12);
        await mouse(p, 'mouseReleased', a.l + a.w - 20, a.t + 70);
        const dragged = J(await p.evaluate('JSON.stringify(__ev)'));
        assert.ok(dragged.input >= 3, 'dragging previews live (input): ' + JSON.stringify(dragged));
        assert.strictEqual(dragged.change, 1, 'and changes once, at the end');
        const draggedTo = await val(p);
        assert.notStrictEqual(draggedTo, sw, 'the drag moved the colour');
        await shot(p, 'desktop-3-dragged');

        // The hue by keyboard, the hex by typing (with or without #, and rgb()).
        await click(p, '.ovcp-hue');
        const hueBefore = await val(p);
        await key(p, 'ArrowRight', true); await key(p, 'ArrowRight', true);
        assert.notStrictEqual(await val(p), hueBefore, 'the hue slider answers arrow keys');
        await click(p, '.ovcp-hex');
        await p.send('Input.insertText', { text: '0f0' });
        await key(p, 'Enter');
        assert.strictEqual(await val(p), '#00ff00', 'a short hex is read');
        await p.evaluate("document.querySelector('.ovcp-hex').select()");
        await p.send('Input.insertText', { text: 'rgb(255, 0, 0)' });
        await key(p, 'Enter');
        assert.strictEqual(await val(p), '#ff0000', 'rgb() is read');
        assert.strictEqual(await p.evaluate("new FormData(document.getElementById('f')).get('color')"), '#ff0000', 'the form posts the colour');

        // The colour you had: one press goes back to it.
        await click(p, '.ovcp-was');
        assert.strictEqual(await val(p), '#8b5cf6', 'the old half brings back the colour from when it opened');

        // Hard to read: a colour too close to the page shows a note.
        await click(p, '.ovcp-hex');
        await p.evaluate("document.querySelector('.ovcp-hex').select()");
        await p.send('Input.insertText', { text: '101418' }); await key(p, 'Enter');
        const note = J(await p.evaluate("JSON.stringify({ hidden: document.querySelector('.ovcp-note').hidden, text: document.querySelector('.ovcp-note').textContent })"));
        assert.strictEqual(note.hidden, false, 'a colour too dark for the theme says so');
        assert.match(note.text, /Hard to read/);
        await shot(p, 'desktop-4-contrast');

        // Grey and black keep the hue the person chose instead of jumping to red.
        const keepHue = async (hexText, hueSteps) => {
            await click(p, '.ovcp-hex'); await p.evaluate("document.querySelector('.ovcp-hex').select()");
            await p.send('Input.insertText', { text: hexText }); await key(p, 'Enter');
            await p.evaluate(`(() => { const hu = document.querySelector('.ovcp-hue'); hu.focus(); })()`);
            await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
            for (let i = 0; i < hueSteps; i++) await key(p, 'ArrowRight', true);
            await p.evaluate("document.querySelector('.ovcp-area').focus()");
            for (let i = 0; i < 12; i++) { await key(p, 'ArrowRight'); await key(p, 'ArrowUp'); }
            return val(p);
        };
        const rgbOf = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
        const grey = await keepHue('808080', 15);      // 225°: blue
        assert.ok(rgbOf(grey)[2] > rgbOf(grey)[0], 'grey keeps the chosen blue hue: ' + grey);

        // Escape closes and gives the field its focus back.
        await key(p, 'Escape'); await until(p, "!document.querySelector('.ovcp-panel')");
        const closed = J(await p.evaluate("JSON.stringify({ panel: document.querySelectorAll('.ovcp-panel').length, focus: document.activeElement.className, exp: document.querySelector('#c ~ .ovcp-field').getAttribute('aria-expanded') })"));
        assert.strictEqual(closed.panel, 0, 'Escape closes the panel');
        assert.match(closed.focus, /ovcp-field/, 'focus returns to the field');
        assert.strictEqual(closed.exp, 'false');

        // The label opens ours (never the browser's dialog); a press outside closes it.
        await click(p, 'label[for="c"]'); await until(p, "!!document.querySelector('.ovcp-panel')");
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovcp-panel').length"), 1, 'the label opens the panel');
        await mouse(p, 'mouseMoved', 1200, 820, 0); await mouse(p, 'mousePressed', 1200, 820); await mouse(p, 'mouseReleased', 1200, 820); await until(p, "!document.querySelector('.ovcp-panel')");
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovcp-panel').length"), 0, 'a press outside closes it');

        // A script that sets the value is drawn.
        await p.evaluate("document.getElementById('c').value = '#123456'");
        assert.strictEqual(await p.evaluate("document.querySelector('#c ~ .ovcp-field .ovcp-value').textContent"), '#123456', 'input.value = … is drawn');
        // A disabled field never opens.
        await click(p, '#locked ~ .ovcp-field'); await frames(p);
        assert.strictEqual(await p.evaluate("document.querySelectorAll('.ovcp-panel').length"), 0, 'a disabled field does not open');
        const errs = p.state.errors.filter((e) => !/favicon/.test(e.url || ''));
        assert.deepStrictEqual(errs, [], 'no errors on the page');

        // ── a phone ──
        const q = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await q.goto(base + '/', { maxMs: 6000 });
        await shot(q, 'phone-1-field');
        await tap(q, '#c ~ .ovcp-field'); await until(q, "(() => { const pn = document.querySelector('.ovcp-panel.is-open'); return !!pn && pn.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') && Math.abs(pn.getBoundingClientRect().bottom - innerHeight) < 2; })()");
        const ph = J(await q.evaluate(`(() => { const pn = document.querySelector('.ovcp-panel'); const r = pn.getBoundingClientRect(); return JSON.stringify({ sheet: pn.classList.contains('is-sheet'),
            side: pn.getAttribute('data-ov-side'), modal: pn.getAttribute('aria-modal'), scrim: !!document.querySelector('.ovcp-scrim'), left: r.left, right: r.right, bottom: r.bottom,
            over: document.documentElement.scrollWidth - innerWidth, dot: document.querySelector('.ovcp-swatches .ovcp-dot').getBoundingClientRect().width,
            title: pn.querySelector('.ovcp-title').textContent, small: [...pn.querySelectorAll('button')].filter(b => b.offsetParent && Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height) < 36).length }); })()`));
        assert.strictEqual(ph.sheet, true, 'a phone gets a sheet');
        assert.strictEqual(ph.side, 'sheet');
        assert.strictEqual(ph.modal, 'true');
        assert.ok(ph.scrim, 'with a scrim behind it');
        assert.ok(ph.left <= 0.5 && ph.right >= 389.5 && ph.bottom >= 843, 'edge to edge, on the bottom: ' + JSON.stringify(ph));
        assert.strictEqual(ph.over, 0, 'no sideways scroll at 390');
        assert.ok(ph.dot >= 36, 'swatches a finger can hit: ' + ph.dot);
        assert.strictEqual(ph.small, 0, 'every button is at least 36 px');
        assert.strictEqual(ph.title, 'Profile colour', 'the sheet is titled by the label');
        await shot(q, 'phone-2-sheet');
        await tap(q, '.ovcp-swatches .ovcp-dot:nth-child(3)');
        const chosen = await q.evaluate("document.getElementById('c').value");
        assert.strictEqual(chosen, await q.evaluate("document.querySelector('.ovcp-swatches .ovcp-dot:nth-child(3)').dataset.c"), 'a tap chooses');
        await tap(q, '.ovcp-done'); await until(q, "!document.querySelector('.ovcp-panel, .ovcp-scrim')");
        assert.strictEqual(await q.evaluate("document.querySelectorAll('.ovcp-panel, .ovcp-scrim').length"), 0, 'Done closes the sheet and its scrim');
        console.log('color-picker-chrome: field + pop-over at 1280 (click, drag, hue keys, hex/rgb, back, contrast, Escape, label, outside, value=, disabled) and a sheet at 390');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
