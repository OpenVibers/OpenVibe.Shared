'use strict';
// The owner, 2027-01-02, with a picture of two thumbs on one switch: "a lot of input styles across the websites are offset
// incorrectly or slightly misaligned or imperfect in other ways"; and one of the browser's own arrows in a number field: "we
// didnt make a completely custom system and design for inputs like this". In a real Chrome, under the rules real sites give
// their controls (their own thumb, a border, a padding, a least height): a switch has one thumb, in the middle of its track
// and as far from either end; a box and a ring keep their shape, with one mark in the middle and level with their words; a
// number field has our − and +, answers a press, a hold, a tap and the keys with input and change, never grows, dims the one
// at its end, and shows a narrow shape when it is narrow. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-forms-aligned-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const TRACKS = ['plain', 'own-after', 'own-before', 'bordered', 'tall', 'small', 'field'];
const BOXES = ['plain', 'pad', 'least', 'own-tick', 'field'];
const page = () => `<!doctype html><html lang="en" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-forms.css"><style>
body { font: 16px/24px sans-serif; margin: 10px; } label { display: flex; align-items: center; gap: 8px; }
.own-after input { appearance: none; position: relative; width: 42px; height: 24px; margin: 0; border: 1px solid #333; border-radius: 99px; }
.own-after input::after { content: ""; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #888; }
.own-after input:checked::after { transform: translateX(18px); }
.own-before input { appearance: none; position: relative; width: 44px; height: 26px; } .own-before input::before { content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; background: #fff; }
.own-before input:checked::before { transform: translateX(18px); }
.bordered input { border: 3px solid #333; width: 56px; height: 32px; max-height: none; } .tall input { min-height: 44px; max-height: none; width: 70px; } .small input { width: 34px; min-width: 0; height: 20px; min-height: 0; }
/* Chat's settings: a switch by its look, never said to be one. */
.unnamed input { appearance: none; position: relative; width: 48px; height: 28px; border: 0; border-radius: 999px; background: #444; } .unnamed input::after { content: ''; position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; background: #fff; } .unnamed input:checked::after { transform: translateX(18px); }
.pad input { padding: 6px 10px; } .least input { min-height: 44px; } .own-tick input:checked::after { content: "x"; }
/* What 346 rules on 52 sites do: every input is a text field. */
.field input { width: 100%; min-height: 44px; height: 44px; margin: 3px; padding: 10px 12px; border: 1px solid #333; border-radius: 10px; background: #111; color: #fff; }
.site { box-sizing: border-box; width: 180px; min-height: 44px; padding: 10px 12px; border: 1px solid #333; border-radius: 10px; background: #111; color: #fff; }
.content-box { width: 150px; padding: 0 14px; border: 1px solid #333; height: 38px; }
/* A field that fills its box (a settings form's): content-box, so the box is 100% of the room once its padding is in. */
#room { width: 200px; } .fluid { width: calc(100% - 30px); padding: 0 14px; border: 1px solid #333; height: 38px; }
</style></head><body>
${TRACKS.map((c) => `<div class="${c}">${[1, 0].map((on) => `<label><input type="checkbox" role="switch" data-sw="${c}" ${on ? 'checked' : ''}>x</label>`).join('')}</div>`).join('')}
<div class="unnamed">${[1, 0].map((on) => `<label><input type="checkbox" data-sw="unnamed" ${on ? 'checked' : ''}>x</label>`).join('')}</div>
${BOXES.map((c) => `<div class="${c}"><label><input type="checkbox" data-box="${c}" checked><span>Words</span></label><label><input type="radio" data-box="${c}" checked><span>Words</span></label></div>`).join('')}
<label>A<input type="number" class="site" id="a" value="12" min="1" max="50"></label><label>B<input type="number" class="site" id="end" value="50" min="1" max="50"></label>
<label>C<input type="number" class="content-box" id="cb" value="4.5" step="0.5" min="0"></label><label>D<input type="number" class="site" id="narrow" style="width:92px" value="8" step="any"></label>
<label>E<input type="number" class="site" id="tiny" style="width:50px" value="8"></label><label>F<input type="number" class="site" id="off" value="3" disabled></label>
<span data-ov-native><input type="number" class="site" id="native" value="3"></span>
<div id="room"><input type="number" class="fluid" id="fluid" value="12"></div>
<script>window.said = []; for (const t of ['input', 'change', 'focusin']) document.addEventListener(t, (e) => said.push(t + ':' + e.target.id + ':' + e.target.value));</script>
<script>window.before = Object.fromEntries([...document.querySelectorAll('input[type=number]')].map((n) => [n.id, n.getBoundingClientRect().width]));</script>
<script src="/ov-forms.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const f = { '/ov-forms.css': 'text/css', '/ov-forms.js': 'text/javascript' }[req.url.split('?')[0]];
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
        await p.evaluate("new Promise((r) => setTimeout(r, 60))");

        // Switches: the room around the thumb, from the track's own inside edges.
        const sw = JSON.parse(await p.evaluate(`JSON.stringify([...document.querySelectorAll('[data-sw]')].map((e) => { const b = getComputedStyle(e, '::before'), m = new DOMMatrix(b.transform), w = parseFloat(b.width), t = parseFloat(b.height);
            const left = parseFloat(b.left) + m.e, top = parseFloat(b.top) + m.f; return { at: e.dataset.sw + (e.checked ? ' on' : ' off'), on: e.checked, after: getComputedStyle(e, '::after').content, size: e.offsetWidth + 'x' + e.offsetHeight, look: getComputedStyle(e).borderTopLeftRadius + ' ' + getComputedStyle(e).borderTopWidth, ground: getComputedStyle(e).backgroundImage, w, t, left, right: e.clientWidth - left - w, top, bottom: e.clientHeight - top - t }; }))`));
        assert.equal(sw.length, TRACKS.length * 2 + 2);
        assert.notEqual(sw[0].ground, sw[1].ground, 'on is told from off by its colour');
        for (const s of sw) {
            assert.equal(s.after, 'none', `${s.at}: one thumb`);
            assert.deepEqual([s.size, s.look, s.ground], ['46x26', '999px 0px', sw[s.on ? 0 : 1].ground], `${s.at}: the same switch whatever the page says to its inputs`);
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
        assert.deepEqual(Object.fromEntries(Object.entries(nums).map(([k, n]) => [k, n.shape])), { a: 'pair', end: 'pair', cb: 'pair', narrow: 'stack', tiny: null, off: null, native: null, fluid: 'pair' });
        for (const [k, n] of Object.entries(nums)) assert.equal(n.grew, 0, `${k}: − and + take no room from the page`);
        assert.deepEqual([nums.end.end, nums.a.end, nums.a.look], ['up', null, 'textfield']);
        assert.notEqual(nums.native.look, 'textfield', 'data-ov-native keeps the browser\'s');

        const at = async (id, fromRight, down = 0.5) => JSON.parse(await p.evaluate(`JSON.stringify((() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.right - ${fromRight}, y: r.top + r.height * ${down} }; })())`));
        const mouse = async (type, pt) => p.send('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        const state = async (id) => JSON.parse(await p.evaluate(`JSON.stringify({ v: document.getElementById(${JSON.stringify(id)}).value, said: said.splice(0), focus: document.activeElement.id })`));
        const press = async (id, fromRight, down) => { const pt = await at(id, fromRight, down); await mouse('mouseMoved', pt); await mouse('mousePressed', pt); await mouse('mouseReleased', pt); return state(id); };
        await state('a');
        assert.deepEqual(await press('a', 20), { v: '13', said: ['input:a:13', 'change:a:13'], focus: '' }, 'a press on + is one more, said once, and puts no cursor in the field');
        assert.deepEqual(await press('a', 58), { v: '12', said: ['input:a:12', 'change:a:12'], focus: '' }, 'and on − one less');

        // pen-release: a pen fires no touch events. Lifted, it is one more and no more (it ran on, 12 → 24, when its
        // lift was waited for as a touchend); lifted off the + it pressed, nothing.
        const pen = async (type, pt2) => p.send('Input.dispatchMouseEvent', { type, x: pt2.x, y: pt2.y, button: 'left', clickCount: 1, pointerType: 'pen' });
        const plus = await at('a', 20);
        await pen('mouseMoved', plus); await pen('mousePressed', plus);
        assert.equal(await p.evaluate("document.getElementById('a').value"), '12', 'a pen steps when it is lifted, so a scroll never does');
        await pen('mouseReleased', plus);
        assert.deepEqual(await state('a'), { v: '13', said: ['input:a:13', 'change:a:13'], focus: '' }, 'a pen tap on + is one more, said once');
        assert.equal(await p.evaluate("document.getElementById('a').getAttribute('data-ov-num-on')"), null, 'and the lift ends the press: nothing runs on');
        await pen('mousePressed', plus); await pen('mouseMoved', await at('a', 120)); await pen('mouseReleased', await at('a', 120));
        assert.deepEqual(await state('a'), { v: '13', said: [], focus: '' }, 'lifted off the +, nothing');
        assert.equal(await p.evaluate("document.getElementById('a').getAttribute('data-ov-num-on')"), null);
        assert.deepEqual(await press('a', 58), { v: '12', said: ['input:a:12', 'change:a:12'], focus: '' }, 'and the mouse after it is one less, once');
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
        // A field made readonly later takes no step from the keys and shows no − and +; writable again, it has them back.
        await p.evaluate("document.getElementById('a').readOnly = true; 1");
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('a').getAttribute('data-ov-num')"), null));
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 });
        assert.deepEqual(await state('a'), { v: '40', said: [], focus: 'a' }, 'Page Up changes no readonly field');
        await p.evaluate("document.getElementById('a').readOnly = false; 1");
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('a').getAttribute('data-ov-num')"), 'pair'));
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'PageUp', code: 'PageUp', windowsVirtualKeyCode: 33 });
        assert.equal((await state('a')).v, '50', 'writable again, Page Up goes by ten');

        // A field that fills its box follows the box, wider and narrower; it was held at the width it first had.
        const fluid = "JSON.stringify((() => { const n = document.getElementById('fluid'); return [Math.round(n.getBoundingClientRect().width), n.getAttribute('data-ov-num')]; })())";
        assert.deepEqual(JSON.parse(await p.evaluate(fluid)), [200, 'pair']);
        await p.evaluate("document.getElementById('room').style.width = '350px'; 1");
        await h.eventually(async () => assert.deepEqual(JSON.parse(await p.evaluate(fluid)), [350, 'pair']));
        await p.evaluate("document.getElementById('room').style.width = '120px'; 1");
        await h.eventually(async () => assert.deepEqual(JSON.parse(await p.evaluate(fluid)), [120, 'stack']));
        await p.evaluate("document.getElementById('room').style.width = ''; 1");
        await h.eventually(async () => assert.deepEqual(JSON.parse(await p.evaluate(fluid)), [200, 'pair']));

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
        console.log(`ov-forms-aligned-chrome: ${sw.length} switches with one thumb in the middle, ${boxes.length} boxes and rings level with their words, numbers with our − and + by press, hold, tap, pen and keys, following their box`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
