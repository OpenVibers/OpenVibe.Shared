'use strict';
// INPUTS_DATE (2027-01-02; the owner: "a completely custom system and design for inputs … across mobile and desktop in a
// seamless and smooth way"). In a real Chrome: ov-forms.js loads ov-date.js the first time a date field is drawn; the field
// stays the page's own input (value ISO, valueAsDate, min, max, step), our glyph opens our panel under it on a computer and
// the select's sheet on a phone; a day, a time and a month are chosen by mouse, keys, a tap and a swipe, with input and
// change said once each; what min, max and step rule out is dimmed and cannot be chosen; words typed or pasted are read;
// data-ov-native keeps the browser's own. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-date-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const FILES = ['ov-forms.js', 'ov-forms.css', 'ov-date.js', 'ov-date.css'];
const page = () => `<!doctype html><html lang="en-GB" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-forms.css"><style>
body { font: 16px/24px sans-serif; margin: 10px; } label { display: block; margin: 0 0 12px; }
.site { box-sizing: border-box; width: 240px; height: 44px; padding: 0 12px; border: 1px solid #333; border-radius: 10px; }
</style></head><body>
<form id="form">
<label>Check-in <input class="site" type="date" name="d" id="d" value="2027-01-08" min="2027-01-04" max="2027-02-20"></label>
<label>Starts <input class="site" type="datetime-local" name="dt" id="dt" value="2027-01-08T20:00" min="2027-01-05T09:00"></label>
<label>Time <input class="site" type="time" name="tm" id="tm" value="09:30" step="900" min="08:00" max="18:00"></label>
<label>Month <input class="site" type="month" name="mo" id="mo" value="2027-03" required></label>
<span data-ov-native><input class="site" type="date" id="nat" value="2027-01-08"></span>
</form>
<script>window.said = []; for (const t of ['input', 'change']) document.addEventListener(t, (e) => said.push(t + ':' + e.target.id + ':' + e.target.value));</script>
<script src="/ov-forms.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0].slice(1);
    if (FILES.includes(name)) { res.writeHead(200, { 'content-type': name.endsWith('.css') ? 'text/css' : 'text/javascript' }); return res.end(fs.readFileSync(path.join(root, name))); }
    if (name) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page());
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-date-'));
    const browser = await h.launch({ tmpDir });
    const url = `http://127.0.0.1:${server.address().port}/`;
    try {
        // ── A computer ──
        let p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await p.goto(url, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate('!!window.OVDate && document.querySelectorAll("[data-ov-date]").length'), 4), { timeout: 8000 });
        const js = async (s) => JSON.parse(await p.evaluate(`JSON.stringify((() => { ${s} })())`));
        assert.deepEqual(await js("return [...document.querySelectorAll('script[src]')].map((s) => new URL(s.src).pathname).sort()"), ['/ov-date.js', '/ov-forms.js'], 'the form kit loaded ov-date.js for the date fields');
        assert.equal(await js("return document.getElementById('nat').hasAttribute('data-ov-date')"), false, 'data-ov-native keeps the browser\'s own');
        const rect = (sel) => js(`const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };`);
        const mouse = async (x, y) => { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
        const click = async (sel) => { const r = await rect(sel); await mouse(r.x + r.w / 2, r.y + r.h / 2); };
        const glyph = async (id) => { const r = await rect(`#${id}`); await mouse(r.right - 21, r.y + r.h / 2); };
        const KEYS = { ArrowRight: 39, ArrowDown: 40, ArrowUp: 38, PageDown: 34, Enter: 13, Escape: 27 };
        const key = async (k, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: KEYS[k], modifiers }); };
        const letter = async (ch) => { await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code: `Key${ch.toUpperCase()}`, text: ch, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code: `Key${ch.toUpperCase()}`, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) }); };
        const state = (id) => js(`const n = document.getElementById(${JSON.stringify(id)}); return { v: n.value, said: said.splice(0), open: !!document.querySelector('.ovd'), focus: document.activeElement.id || document.activeElement.className };`);
        const panel = () => js(`const w = document.querySelector('.ovd'); return w && { sheet: w.classList.contains('ov-sel-sheet'), title: (w.querySelector('.ovd-title') || {}).textContent, say: w.querySelector('.ovd-say').textContent, focus: document.activeElement.dataset.v || document.activeElement.className,
            off: [...w.querySelectorAll('[aria-disabled="true"]')].map((b) => b.dataset.v), chosen: (w.querySelector('.ovd-cell[aria-selected="true"], .ovd-time[aria-selected="true"]') || {}).dataset?.v || null, top: w.getBoundingClientRect().top, left: w.getBoundingClientRect().left };`);
        const open = async () => { await h.eventually(async () => assert.ok(await panel())); return panel(); };

        // The glyph opens the month of the value, under the field; what min rules out is dim.
        const before = await rect('#d');
        await glyph('d');
        let pn = await open();
        assert.equal(pn.sheet, false, 'a menu under the field on a computer');
        assert.equal(await js("const w = document.querySelector('.ovd'); return w.scrollHeight - w.clientHeight"), 0, 'the whole month and its foot show: nothing is cut');
        await h.eventually(async () => { const q = await panel(); assert.ok(Math.abs(q.top - (before.bottom + 6)) <= 0.6 && Math.abs(q.left - before.x) <= 0.6, `6 px under the field, at its start: ${q.top}, ${q.left}`); });
        assert.equal(pn.title, 'January 2027');
        assert.equal(pn.chosen, '2027-01-08');
        assert.equal(pn.focus, '2027-01-08', 'the keyboard starts on the chosen day');
        assert.ok(pn.off.includes('2027-01-03') && !pn.off.includes('2027-01-04'), 'before min is dim, min itself is not');
        assert.deepEqual(await js("return [...document.querySelectorAll('.ovd-wd')].map((n) => n.textContent)"), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], 'the week starts as en-GB has it');
        await click('.ovd-cell[data-v="2027-01-03"]');
        assert.deepEqual((await state('d')).said, [], 'a dim day cannot be chosen');

        // Keys: a day, a week, a month; Enter chooses, says input and change once, closes and gives the field its focus back.
        await key('ArrowRight'); await key('ArrowDown'); await key('PageDown');
        pn = await panel();
        assert.deepEqual([pn.focus, pn.title], ['2027-02-16', 'February 2027']);
        await key('Enter');
        assert.deepEqual(await state('d'), { v: '2027-02-16', said: ['input:d:2027-02-16', 'change:d:2027-02-16'], open: false, focus: 'd' });
        assert.equal(await js("return document.getElementById('d').valueAsDate.toISOString().slice(0, 10)"), '2027-02-16', 'valueAsDate works');

        // A letter typed in the field opens the box with it; the words are read back, and Enter takes them.
        await letter('f');
        pn = await open();
        assert.equal(await js("return document.activeElement.className + '|' + document.activeElement.value"), 'ovd-type|f');
        await p.send('Input.insertText', { text: 'eb 9 2027' });
        assert.match((await panel()).say, /Tue, 9 Feb 2027/);
        await key('Enter');
        assert.deepEqual((await state('d')).v, '2027-02-09');
        // Words for a day that cannot be chosen say so, and Enter does nothing.
        await letter('d');
        await open();
        await p.send('Input.insertText', { text: 'ec 31 2027' });
        assert.match((await panel()).say, /can't be chosen/);
        await key('Enter');
        assert.deepEqual(await state('d'), { v: '2027-02-09', said: [], open: true, focus: 'ovd-type' });
        await key('Escape');
        assert.deepEqual(await state('d'), { v: '2027-02-09', said: [], open: false, focus: 'd' }, 'Escape closes and changes nothing');

        // Pasted words, and a script's value: the field's words are quiet only while it is empty.
        await p.evaluate("(() => { const dt = new DataTransfer(); dt.setData('text', '20.1.2027'); document.getElementById('d').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()");
        assert.equal((await state('d')).v, '2027-01-20');
        assert.deepEqual(await js("const d = document.getElementById('d'); d.value = ''; const a = d.hasAttribute('data-ov-empty'); d.valueAsDate = new Date(Date.UTC(2027, 0, 10)); return [a, d.hasAttribute('data-ov-empty'), d.value]"), [true, false, '2027-01-10']);

        // A date and time: a day keeps its time and the times come next; a time chosen closes it. Min's day dims its early times.
        await glyph('dt');
        pn = await open();
        assert.ok(pn.off.includes('2027-01-04') && !pn.off.includes('2027-01-05'), 'a datetime\'s days by the day of min');
        await click('.ovd-cell[data-v="2027-01-12"]');
        assert.deepEqual(await state('dt'), { v: '2027-01-12T20:00', said: ['input:dt:2027-01-12T20:00', 'change:dt:2027-01-12T20:00'], open: true, focus: 'ovd-time' });
        await click('.ovd-time[data-v="21:30"]');
        assert.deepEqual((await state('dt')).v, '2027-01-12T21:30');
        await glyph('dt');
        await open();
        await click('.ovd-cell[data-v="2027-01-05"]');
        pn = await panel();
        assert.ok(pn.off.includes('08:30') && !pn.off.includes('09:00'), 'on min\'s day, the times before it are dim');
        await key('Escape');

        // A time: Alt+↓ opens its list by its own step, inside min and max; the keys move and choose.
        await p.evaluate("document.getElementById('tm').focus()");
        await state('tm');
        await key('ArrowDown', 1);
        pn = await open();
        assert.equal(pn.chosen, '09:30');
        assert.deepEqual(await js("return [...document.querySelectorAll('.ovd-time')].slice(31, 35).map((b) => b.dataset.v)"), ['07:45', '08:00', '08:15', '08:30'], 'every 15 minutes, as its step says');
        assert.ok(pn.off.includes('07:45') && pn.off.includes('18:15') && !pn.off.includes('18:00'));
        await key('ArrowDown'); await key('Enter');
        assert.deepEqual(await state('tm'), { v: '09:45', said: ['input:tm:09:45', 'change:tm:09:45'], open: false, focus: 'tm' });

        // A month: twelve, the chosen one marked; a required one has no Clear.
        await glyph('mo');
        pn = await open();
        assert.deepEqual([pn.title, pn.chosen, await js("return [document.querySelectorAll('.ovd-cell').length, !!document.querySelector('.ovd-clear')]")], ['2027', '2027-03', [12, false]]);
        await click('.ovd-cell[data-v="2027-01"]');
        assert.deepEqual((await state('mo')).v, '2027-01');

        // A press elsewhere closes it; the form posts the plain inputs' values.
        await glyph('d'); await open();
        await mouse(900, 800);
        assert.equal((await state('d')).open, false);
        assert.deepEqual(await js("return [...new FormData(document.getElementById('form'))].map(([k, v]) => k + '=' + v)"), ['d=2027-01-10', 'dt=2027-01-05T21:30', 'tm=09:45', 'mo=2027-01']);
        await p.close();

        // ── A phone ──
        p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(url, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate('document.querySelectorAll("[data-ov-date]").length'), 4), { timeout: 8000 });
        const tap = async (x, y) => { await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
        const d = await rect('#d');
        await tap(d.x + 40, d.y + d.h / 2);
        pn = await open();
        assert.equal(pn.sheet, true, 'a sheet from the bottom on a phone');
        await h.eventually(async () => assert.equal(await js("return getComputedStyle(document.querySelector('.ovd')).transform"), 'none'), { timeout: 3000 });   // risen all the way
        assert.notEqual(await js('return document.activeElement.id'), 'd', 'no keyboard and no browser wheel: the field is not focused');
        assert.notEqual(await js('return document.activeElement.className'), 'ovd-type', 'nor the box to type in');
        const sizes = await js("return [...document.querySelectorAll('.ovd-cell, .ovd-step, .ov-sel-done, .ovd-now, .ovd-clear, .ovd-type')].map((b) => { const r = b.getBoundingClientRect(); return [b.className, Math.round(r.width), Math.round(r.height), Math.round(r.left), Math.round(r.right)]; })");
        for (const [c, w, ht, l, r] of sizes) { assert.ok(w >= 44 && ht >= 44, `${c}: 44 px to a finger (${w} × ${ht})`); assert.ok(l >= 0 && r <= 390, `${c}: on the screen (${l}–${r})`); }
        assert.equal(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing sticks out on a phone');
        // A tap chooses and closes, and the field still has no focus.
        const c = await rect('.ovd-cell[data-v="2027-01-12"]');
        await tap(c.x + c.w / 2, c.y + c.h / 2);
        await h.eventually(async () => assert.equal(await panel(), null));
        const picked = await state('d');
        assert.deepEqual([picked.v, picked.said], ['2027-01-12', ['input:d:2027-01-12', 'change:d:2027-01-12']]);
        assert.notEqual(await js('return document.activeElement.id'), 'd', 'closing a sheet does not focus the field either');
        // A swipe across the month turns it.
        await tap(d.x + 40, d.y + d.h / 2);
        await open();
        await h.eventually(async () => assert.equal(await js("return getComputedStyle(document.querySelector('.ovd')).transform"), 'none'), { timeout: 3000 });
        const g = await rect('.ovd-grid');
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: g.y + g.h / 2 }] });
        for (const x of [260, 200, 160]) await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: g.y + g.h / 2 }] });
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await h.eventually(async () => assert.equal((await panel()).title, 'February 2027'));
        await p.close();
        console.log('ov-date-chrome: a day, a time and a month chosen by mouse, keys, typed and pasted words, a tap and a swipe, with min, max and step, on a computer and a phone');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
