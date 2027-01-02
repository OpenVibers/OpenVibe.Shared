'use strict';
// The owner, 2027-01-02, with a picture of two thumbs on one switch: "a lot of input styles across the websites are offset
// incorrectly or slightly misaligned or imperfect in other ways"; and one of the browser's own arrows in a number field: "we
// didnt make a completely custom system and design for inputs like this". In a real Chrome, under the rules real sites give
// their controls (their own thumb, a border, a padding, a least height): a switch has one thumb, in the middle of its track
// and as far from either end; a box and a ring keep their shape, with one mark in the middle and level with their words; a
// number field has our − and +, answers a press, a hold, a tap and the keys with input and change, never grows, dims the one
// at its end, and shows a narrow shape when it is narrow. Dates and times (INPUTS_DATE) keep their size and their
// neighbours' height, with our glyph in the middle of their height and readable in a light and a dark theme. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-forms-aligned-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const TRACKS = ['plain', 'own-after', 'own-before', 'bordered', 'tall', 'small'];
const BOXES = ['plain', 'pad', 'least', 'own-tick'];
const page = () => `<!doctype html><html lang="en" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-forms.css"><style>
body { font: 16px/24px sans-serif; margin: 10px; } label { display: flex; align-items: center; gap: 8px; }
.own-after input { appearance: none; position: relative; width: 42px; height: 24px; margin: 0; border: 1px solid #333; border-radius: 99px; }
.own-after input::after { content: ""; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #888; }
.own-after input:checked::after { transform: translateX(18px); }
.own-before input { appearance: none; position: relative; width: 44px; height: 26px; } .own-before input::before { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; background: #fff; }
.own-before input:checked::before { transform: translateX(18px); }
.bordered input { border: 3px solid #333; width: 56px; height: 32px; max-height: none; } .tall input { min-height: 44px; max-height: none; width: 70px; } .small input { width: 34px; min-width: 0; height: 20px; min-height: 0; }
.pad input { padding: 6px 10px; } .least input { min-height: 44px; } .own-tick input:checked::after { content: "x"; }
.site { box-sizing: border-box; width: 180px; min-height: 44px; padding: 10px 12px; border: 1px solid #333; border-radius: 10px; background: #111; color: #fff; }
.content-box { width: 150px; padding: 0 14px; border: 1px solid #333; height: 38px; }
</style></head><body>
${TRACKS.map((c) => `<div class="${c}">${[1, 0].map((on) => `<label><input type="checkbox" role="switch" data-sw="${c}" ${on ? 'checked' : ''}>x</label>`).join('')}</div>`).join('')}
${BOXES.map((c) => `<div class="${c}"><label><input type="checkbox" data-box="${c}" checked><span>Words</span></label><label><input type="radio" data-box="${c}" checked><span>Words</span></label></div>`).join('')}
<label>A<input type="number" class="site" id="a" value="12" min="1" max="50"></label><label>B<input type="number" class="site" id="end" value="50" min="1" max="50"></label>
<label>C<input type="number" class="content-box" id="cb" value="4.5" step="0.5" min="0"></label><label>D<input type="number" class="site" id="narrow" style="width:92px" value="8" step="any"></label>
<label>E<input type="number" class="site" id="tiny" style="width:50px" value="8"></label><label>F<input type="number" class="site" id="off" value="3" disabled></label>
<span data-ov-native><input type="number" class="site" id="native" value="3"></span>
<div style="display:flex;gap:6px;align-items:start"><input class="site" id="words" value="Words" style="width:70px"><input type="date" class="site" id="dd" value="2027-01-08" style="width:auto"><input type="time" class="site" id="tt" value="09:30" style="width:auto"></div>
<div style="display:flex;gap:6px;align-items:start"><input type="datetime-local" class="site" id="ddt" style="width:auto"><input type="month" class="content-box" id="mm" value="2027-03"></div>
<div style="display:flex;gap:6px;align-items:start"><input id="wplain" value="Words" style="width:60px"><input type="date" id="dplain" value="2027-01-08"><input type="time" id="tplain" value="09:30"></div><span data-ov-native><input type="date" class="site" id="dnative"></span>
<script>window.said = []; for (const t of ['input', 'change', 'focusin']) document.addEventListener(t, (e) => said.push(t + ':' + e.target.id + ':' + e.target.value));</script>
<script>window.before = Object.fromEntries([...document.querySelectorAll('input[type=number], input[type*=date], input[type=time], input[type=month]')].map((n) => [n.id, n.getBoundingClientRect().width]));</script>
<script src="/ov-forms.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const f = { '/ov-forms.css': 'text/css', '/ov-forms.js': 'text/javascript', '/ov-date.css': 'text/css', '/ov-date.js': 'text/javascript' }[req.url.split('?')[0]];
    res.writeHead(200, { 'content-type': f || 'text/html' }); res.end(f ? fs.readFileSync(path.join(root, req.url.split('?')[0].slice(1))) : page());
});
const near = (a, b, by, say) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a} and ${b}`);
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-aligned-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 1400 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('a').getAttribute('data-ov-num')"), 'pair'));

        // Switches: the room around the thumb, from the track's own inside edges.
        const sw = JSON.parse(await p.evaluate(`JSON.stringify([...document.querySelectorAll('[data-sw]')].map((e) => { const b = getComputedStyle(e, '::before'), m = new DOMMatrix(b.transform), w = parseFloat(b.width), t = parseFloat(b.height);
            const left = parseFloat(b.left) + m.e, top = parseFloat(b.top) + m.f; return { at: e.dataset.sw + (e.checked ? ' on' : ' off'), on: e.checked, after: getComputedStyle(e, '::after').content, w, t, left, right: e.clientWidth - left - w, top, bottom: e.clientHeight - top - t }; }))`));
        assert.equal(sw.length, TRACKS.length * 2);
        for (const s of sw) {
            assert.equal(s.after, 'none', `${s.at}: one thumb`);
            near(s.w, s.t, 0.6, `${s.at}: the thumb is round`);
            near(s.top, s.bottom, 0.6, `${s.at}: as much room above as below`);
            near(s.on ? s.right : s.left, s.top, 0.6, `${s.at}: as much room at its end as above`);
        }

        // Boxes and rings: square, one mark, in the middle, level with their words.
        const boxes = JSON.parse(await p.evaluate(`JSON.stringify([...document.querySelectorAll('[data-box]')].map((e) => { const r = e.getBoundingClientRect(), t = e.nextElementSibling.getBoundingClientRect(), c = getComputedStyle(e);
            return { at: e.dataset.box + ' ' + e.type, w: r.width, h: r.height, after: getComputedStyle(e, '::after').content, pad: c.padding, place: c.placeContent, mid: r.top + r.height / 2, words: t.top + t.height / 2 }; }))`));
        for (const b of boxes) {
            assert.deepEqual([b.w, b.h, b.after, b.pad, b.place], [18, 18, 'none', '0px', 'center'], `${b.at}: 18 px each way, one mark in the middle`);
            near(b.mid, b.words, 0.6, `${b.at}: level with its words`);
        }

        // Numbers: the shape that fits, no field grew, the browser's own arrows are gone.
        const nums = JSON.parse(await p.evaluate(`JSON.stringify(Object.fromEntries([...document.querySelectorAll('input[type=number]')].map((n) => [n.id, { shape: n.getAttribute('data-ov-num'), end: n.getAttribute('data-ov-num-end'), grew: Math.round(n.getBoundingClientRect().width - before[n.id]), look: getComputedStyle(n).appearance }])))`));
        assert.deepEqual(Object.fromEntries(Object.entries(nums).map(([k, n]) => [k, n.shape])), { a: 'pair', end: 'pair', cb: 'pair', narrow: 'stack', tiny: null, off: null, native: null });
        for (const [k, n] of Object.entries(nums)) assert.equal(n.grew, 0, `${k}: − and + take no room from the page`);
        assert.deepEqual([nums.end.end, nums.a.end, nums.a.look], ['up', null, 'textfield']);
        assert.notEqual(nums.native.look, 'textfield', 'data-ov-native keeps the browser\'s');

        // Dates and times: ov-date.js came with the form kit; no field grew, each is as tall as the words beside it, and
        // our glyph stands in the middle of its height, at the end of its words (measured in pixels, drawn at 4x).
        await h.eventually(async () => assert.equal(await p.evaluate("document.querySelectorAll('[data-ov-date]').length"), 6), { timeout: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate("getComputedStyle(document.getElementById('dd')).backgroundOrigin"), 'content-box'));
        const dates = JSON.parse(await p.evaluate(`JSON.stringify(Object.fromEntries(['dd', 'tt', 'ddt', 'mm', 'dplain', 'tplain', 'dnative'].map((id) => { const n = document.getElementById(id), r = n.getBoundingClientRect(); return [id, { kind: n.getAttribute('data-ov-date'), grew: Math.round((r.width - before[id]) * 10) / 10, h: r.height, top: r.top }]; })))`));
        assert.deepEqual(Object.fromEntries(Object.entries(dates).map(([k, d]) => [k, d.kind])), { dd: 'date', tt: 'time', ddt: 'datetime-local', mm: 'month', dplain: 'date', tplain: 'time', dnative: null });
        for (const [k, d] of Object.entries(dates)) assert.equal(d.grew, 0, `${k}: the glyph takes no room from the page`);
        const words = JSON.parse(await p.evaluate("JSON.stringify(document.getElementById('words').getBoundingClientRect())"));
        for (const k of ['dd', 'tt']) assert.deepEqual([dates[k].h, dates[k].top], [words.height, words.top], `${k}: as tall as the words beside it, and level with them`);
        assert.equal(dates.ddt.h, words.height, 'a date and time is as tall too');
        // A page that gave them no look: the browser's button no longer makes a date or a time taller than a text field.
        const plain = JSON.parse(await p.evaluate("JSON.stringify(document.getElementById('wplain').getBoundingClientRect())"));
        for (const k of ['dplain', 'tplain']) assert.deepEqual([dates[k].h, dates[k].top], [plain.height, plain.top], `${k}: as tall as a plain text field beside it`);
        const glyphAt = async (id) => {
            const r = JSON.parse(await p.evaluate(`JSON.stringify(document.getElementById(${JSON.stringify(id)}).getBoundingClientRect())`));
            const clip = { x: r.right - 44, y: r.top + 4, width: 38, height: r.height - 8, scale: 4 };
            const { data } = await p.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
            const box = JSON.parse(await p.evaluate(`new Promise((ok) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0);
                const d = g.getImageData(0, 0, c.width, c.height).data, bg = [d[0], d[1], d[2]]; let t = 1e9, b = -1, l = 1e9, rr = -1;
                for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const k = (y * c.width + x) * 4; if (Math.max(Math.abs(d[k] - bg[0]), Math.abs(d[k + 1] - bg[1]), Math.abs(d[k + 2] - bg[2])) > 60) { t = Math.min(t, y); b = Math.max(b, y); l = Math.min(l, x); rr = Math.max(rr, x); } }
                ok(JSON.stringify({ t, b, l, r: rr })); }; i.src = 'data:image/png;base64,${data}'; })`));
            assert.ok(box.b > box.t, `${id}: a glyph is drawn`);
            return { mid: clip.y + (box.t + box.b + 1) / 8, centre: r.top + r.height / 2, right: r.right - (clip.x + (box.r + 1) / 4), h: (box.b - box.t + 1) / 4 };
        };
        for (const id of ['dd', 'tt', 'ddt', 'mm']) {
            const g = await glyphAt(id);
            near(g.mid, g.centre, 0.6, `${id}: the glyph is in the middle of the field's height`);
            assert.ok(g.h >= 12 && g.h <= 16.5, `${id}: a 16 px glyph (${g.h})`);
            assert.ok(g.right >= 12 && g.right <= 16, `${id}: at the end of the words, inside the field's padding (${g.right} px from its edge)`);
        }
        // Readable on a light and a dark theme: the glyph's ink against the field, 3:1 or more (a control's part).
        const themes = require('../builtin-themes.js').BUILTIN_THEMES;
        for (const id of ['vibe', 'cloud']) {
            const vars = themes.find((t) => t.id === id).variables;
            const ratio = await p.evaluate(`(() => { const html = document.documentElement, set = ${JSON.stringify(vars)}; for (const k in set) html.style.setProperty(k, set[k]);
                const n = document.getElementById('dplain'), probe = document.createElement('span'); probe.style.color = getComputedStyle(n).getPropertyValue('--ovd-ink'); document.body.append(probe);
                const rgb = (c) => c.match(/[\\d.]+/g).slice(0, 3).map(Number), lum = (c) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
                const a = lum(getComputedStyle(probe).color), b = lum(getComputedStyle(n).backgroundColor); probe.remove(); for (const k in set) html.style.removeProperty(k); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); })()`);
            assert.ok(ratio >= 3, `${id}: the glyph reads against the field (${ratio.toFixed(2)}:1)`);
        }

        const at = async (id, fromRight, down = 0.5) => JSON.parse(await p.evaluate(`JSON.stringify((() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.right - ${fromRight}, y: r.top + r.height * ${down} }; })())`));
        const mouse = async (type, pt) => p.send('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        const state = async (id) => JSON.parse(await p.evaluate(`JSON.stringify({ v: document.getElementById(${JSON.stringify(id)}).value, said: said.splice(0), focus: document.activeElement.id })`));
        const press = async (id, fromRight, down) => { const pt = await at(id, fromRight, down); await mouse('mouseMoved', pt); await mouse('mousePressed', pt); await mouse('mouseReleased', pt); return state(id); };
        await state('a');
        assert.deepEqual(await press('a', 20), { v: '13', said: ['input:a:13', 'change:a:13'], focus: '' }, 'a press on + is one more, said once, and puts no cursor in the field');
        assert.deepEqual(await press('a', 58), { v: '12', said: ['input:a:12', 'change:a:12'], focus: '' }, 'and on − one less');
        assert.deepEqual((await press('cb', 20)).v, '5', 'by its own step');
        assert.deepEqual((await press('end', 20)).said, [], 'nothing above the most');
        assert.equal((await press('narrow', 12, 0.25)).v, '9', 'narrow: the upper half is more, without a step of its own too');
        assert.equal((await press('narrow', 12, 0.75)).v, '8');
        assert.equal((await press('a', 120)).focus, 'a', 'a press on the number itself goes into the field');

        // Held, it runs to the end and says change once.
        const pt = await at('a', 20); await mouse('mousePressed', pt);
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('a').value"), '50'), { maxMs: 9000 });
        await mouse('mouseReleased', pt);
        const ran = await state('a');
        assert.equal(ran.said.filter((s) => s.startsWith('change:')).length, 1, 'one change for the whole run');
        assert.equal(await p.evaluate("document.getElementById('a').getAttribute('data-ov-num-end')"), 'up', 'and + is dim at the end');

        // Keys: the arrows are the browser's, Page Down goes by ten.
        await p.evaluate("document.getElementById('a').focus()");
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'PageDown', code: 'PageDown', windowsVirtualKeyCode: 34 });
        assert.equal((await state('a')).v, '40');

        // A tap on a phone: one more when the finger leaves, no keyboard; a field drawn later gets them too.
        await p.evaluate("document.activeElement.blur(); said.length = 0; const l = document.createElement('input'); l.type = 'number'; l.id = 'later'; l.className = 'site'; l.value = '1'; const box = document.createElement('div'); box.append(l); document.body.prepend(box); 1");
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('later').getAttribute('data-ov-num')"), 'pair'));
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        const tap = await at('later', 18);
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tap] });
        assert.equal(await p.evaluate("document.getElementById('later').value"), '1', 'not before the finger leaves: it may be a scroll');
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('later').value"), '2'));
        assert.deepEqual((await state('later')).said, ['input:later:2', 'change:later:2']);
        assert.equal(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'nothing sticks out on a phone');
        await p.close();
        console.log(`ov-forms-aligned-chrome: ${sw.length} switches with one thumb in the middle, ${boxes.length} boxes and rings level with their words, numbers with our − and + by press, hold, tap and keys, dates and times with their glyph in the middle`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
