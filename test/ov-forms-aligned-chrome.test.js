'use strict';
// The owner, 2027-01-02, with a picture of two thumbs on one switch: "a lot of input styles across the websites are offset
// incorrectly or slightly misaligned or imperfect in other ways"; and one of the browser's own arrows in a number field: "we
// didnt make a completely custom system and design for inputs like this". In a real Chrome, under the rules real sites give
// their controls (their own thumb, a border, a padding, a least height): a switch has one thumb, in the middle of its track
// and as far from either end; a box and a ring keep their shape, with one mark in the middle and level with their words; a
// number field has our − and +, answers a press, a hold, a tap and the keys with input and change, never grows, dims the one
// at its end, and shows a narrow shape when it is narrow. Money and a length (data-ov) show their words in the
// person's language while what a script reads and the form sends stays a plain number. Dates and times (INPUTS_DATE) keep their size and their
// neighbours' height, with our glyph in the middle of their height and readable in a light and a dark theme.
// A password has an eye in the middle of its end that shows it without changing the element a password manager filled, hides it again when the form is sent or the field is left, and says caps lock;
// a one-time code stands in cells that take a paste; a long text grows once written in, and a
// height of the page's, an app's or a hand's wins. Skipped without Chrome.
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
</style></head><body>
${TRACKS.map((c) => `<div class="${c}">${[1, 0].map((on) => `<label><input type="checkbox" role="switch" data-sw="${c}" ${on ? 'checked' : ''}>x</label>`).join('')}</div>`).join('')}
<div class="unnamed">${[1, 0].map((on) => `<label><input type="checkbox" data-sw="unnamed" ${on ? 'checked' : ''}>x</label>`).join('')}</div>
${BOXES.map((c) => `<div class="${c}"><label><input type="checkbox" data-box="${c}" checked><span>Words</span></label><label><input type="radio" data-box="${c}" checked><span>Words</span></label></div>`).join('')}
<label>A<input type="number" class="site" id="a" value="12" min="1" max="50"></label><label>B<input type="number" class="site" id="end" value="50" min="1" max="50"></label>
<label>C<input type="number" class="content-box" id="cb" value="4.5" step="0.5" min="0"></label><label>D<input type="number" class="site" id="narrow" style="width:92px" value="8" step="any"></label>
<label>E<input type="number" class="site" id="tiny" style="width:50px" value="8"></label><label>F<input type="number" class="site" id="off" value="3" disabled></label>
<span data-ov-native><input type="number" class="site" id="native" value="3"></span>
<div style="display:flex;gap:6px;align-items:start"><input class="site" id="words" value="Words" style="width:70px"><input type="date" class="site" id="dd" value="2027-01-08" style="width:auto"><input type="time" class="site" id="tt" value="09:30" style="width:auto"></div>
<div style="display:flex;gap:6px;align-items:start"><input type="datetime-local" class="site" id="ddt" style="width:auto"><input type="month" class="content-box" id="mm" value="2027-03"></div>
<div style="display:flex;gap:6px;align-items:start"><input id="wplain" value="Words" style="width:60px"><input type="date" id="dplain" value="2027-01-08"><input type="time" id="tplain" value="09:30"></div><span data-ov-native><input type="date" class="site" id="dnative"></span>
<form id="kf"><label>G<input class="site" id="price" name="price" data-ov="money" data-ov-currency="USD" value="1234.5"></label>
<label>H<input type="number" class="content-box" id="cents" name="cents" data-ov="money" data-ov-currency="EUR" min="1" step="0.01" value="5"></label>
<label>I<input class="site" id="len" name="len" data-ov="duration" value="90"></label><label>J<input class="site" id="yen" data-ov="money" data-ov-currency="JPY" value="1500"></label><span data-ov-native><input class="site" id="plain" name="plain" data-ov="money" value="3.5"></span></form>
<script>window.said = []; for (const t of ['input', 'change', 'focusin']) document.addEventListener(t, (e) => said.push(t + ':' + e.target.id + ':' + e.target.value));</script>
<script>window.before = Object.fromEntries([...document.querySelectorAll('input[type=number], input[type*=date], input[type=time], input[type=month]')].map((n) => [n.id, n.getBoundingClientRect().width]));
window.boxes = () => Object.fromEntries([...document.querySelectorAll('input[data-ov]')].map((n) => { const r = n.getBoundingClientRect(), f = kf.getBoundingClientRect(); return [n.id, [r.x - f.x, r.y - f.y, r.width, r.height].map(Math.round).join(' ')]; })); window.kindsBefore = boxes();</script>
<script src="/ov-forms.js"></script></body></html>`;
// Passwords, codes and long texts (ov-fields.js, loaded by ov-forms.js): the same page rules, and a page that counts every
// request and shortens only the 30 s wait before a shown password hides itself again.
const SECRET = 's3cret-Words-42';
const textPage = () => `<!doctype html><html lang="en" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-forms.css"><style>
body { font: 16px/24px sans-serif; margin: 10px; } label { display: grid; gap: 4px; margin: 0 0 10px; }
.site { box-sizing: border-box; width: 100%; min-height: 44px; padding: 10px 12px; border: 1px solid #333; border-radius: 10px; background: #111; color: #fff; }
.thin { width: 240px; padding: 4px 8px; border: 2px solid #333; height: 34px; } textarea { display: block; width: 100%; box-sizing: border-box; margin: 0 0 10px; }
</style></head><body><form id="f" action="/sent" method="post">
<label>Email<input id="user" class="site" type="email" name="email" autocomplete="username" value="ada@example.com"></label>
<label>Password<input id="pw" class="site" type="password" name="password" autocomplete="current-password"></label>
<label>New<input id="np" class="site" type="password" name="new" autocomplete="new-password"></label>
<label>Key<input id="key" class="site" type="password" name="api_key" autocomplete="new-password"></label>
<label>Thin<input id="thin" class="thin" type="password"></label>
<label>Code<input id="otp" class="site" name="otp" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]*" maxlength="6"></label>
<textarea id="ta" rows="2"></textarea><textarea id="long" rows="2">${'A line of its own\n'.repeat(6)}</textarea>
<textarea id="app" style="height: 60px"></textarea><div class="ov-composer"><textarea id="comp" rows="1"></textarea></div><div class="ovt-composer" data-ovt-composer><textarea id="ovt" rows="1" maxlength="40"></textarea></div>
<span data-ov-native><input id="natpw" class="site" type="password"></span><span class="own"><input id="ownpw" class="site" type="password"><button type="button" aria-label="Show password">o</button></span><button id="send">Send</button></form>
<form class="c4-signin-code" data-c4-signin-code><label>The code the page shows<input id="claude" name="code" autocomplete="one-time-code" spellcheck="false" required></label><button class="c4-button" type="submit">Send</button></form>
<script>const wait = setTimeout; window.setTimeout = (f, ms, ...a) => wait(f, ms === 30000 ? 60 : ms, ...a);
window.sent = []; document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); sent.push(document.getElementById('pw').type); });
window.said = []; for (const t of ['input', 'change']) document.addEventListener(t, (e) => said.push(t + ':' + e.target.id + ':' + (e.target.type === 'password' || e.target.id === 'pw' ? '' : e.target.value)));
window.pwEl = document.getElementById('pw');
window.before = Object.fromEntries([...document.querySelectorAll('input, textarea')].map((n) => [n.id, [n.offsetWidth, n.offsetHeight]]));</script>
<script src="/ov-forms.js"></script></body></html>`;
const heard = [];
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
        heard.push(req.url + ' ' + body);
        const f = { '/ov-forms.css': 'text/css', '/ov-forms.js': 'text/javascript', '/ov-fields.css': 'text/css', '/ov-fields.js': 'text/javascript', '/ov-kinds.css': 'text/css', '/ov-kinds.js': 'text/javascript', '/ov-date.css': 'text/css', '/ov-date.js': 'text/javascript' }[u];
        res.writeHead(200, { 'content-type': f || 'text/html' }); res.end(f ? fs.readFileSync(path.join(root, u.slice(1))) : u === '/text' ? textPage() : page());
    });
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

        // Money and a length: the words are the person's, the value a plain number, and nothing moved.
        const kinds = `JSON.stringify(Object.fromEntries(['price', 'cents', 'len', 'plain'].map((id) => { const n = document.getElementById(id); return [id, [HTMLInputElement.prototype.__lookupGetter__('value').call(n), n.value]]; })))`;
        await h.eventually(async () => assert.equal(await p.evaluate("document.getElementById('len').value"), '90'));
        assert.deepEqual(JSON.parse(await p.evaluate(kinds)), { price: ['$1,234.50', '1234.5'], cents: ['€5.00', '5'], len: ['1h 30m', '90'], plain: ['3.5', '3.5'] });
        assert.deepEqual(JSON.parse(await p.evaluate('JSON.stringify([...new FormData(kf)])')), [['price', '1234.5'], ['cents', '5'], ['len', '90'], ['plain', '3.5']], 'the form sends plain numbers');
        assert.deepEqual(JSON.parse(await p.evaluate('JSON.stringify(boxes())')), JSON.parse(await p.evaluate('JSON.stringify(kindsBefore)')), 'no money or length field grew or moved');
        assert.deepEqual(JSON.parse(await p.evaluate("JSON.stringify([cents.getAttribute('data-ov-num'), cents.inputMode, price.valueAsNumber])")), [null, 'decimal', 1234.5], 'money has no − and +, and the keyboard for numbers');
        const typed = async (id, text) => { for (const ch of text) await p.send('Input.insertText', { text: ch }); return JSON.parse(await p.evaluate(`JSON.stringify((() => { const n = document.getElementById(${JSON.stringify(id)}); return { shown: HTMLInputElement.prototype.__lookupGetter__('value').call(n), value: n.value, at: n.selectionStart, why: n.validationMessage }; })())`)); };
        await p.evaluate("price.focus(); price.select(); said.length = 0; 1");
        assert.deepEqual(await typed('price', '12345'), { shown: '$12,345', value: '12345', at: 7, why: '' }, 'grouped while it is typed');
        await p.evaluate('price.setSelectionRange(3, 3); 1');
        assert.deepEqual(await typed('price', '0'), { shown: '$120,345', value: '120345', at: 4, why: '' }, 'the caret stays after the digit typed in the middle');
        await p.evaluate('price.setSelectionRange(5, 5); 1');
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        assert.deepEqual(await typed('price', ''), { shown: '$12,345', value: '12345', at: 3, why: '' }, 'Backspace after a group mark takes the digit before it');
        await p.evaluate('price.setSelectionRange(7, 7); 1');
        assert.deepEqual((await typed('price', '.5')).shown, '$12,345.5');
        assert.deepEqual((await typed('price', '55')).value, '12345.55', 'no more cents than the currency has');
        assert.deepEqual((await typed('price', '.5')).value, '12345.55', 'a second decimal mark typed at the end does nothing');
        await p.evaluate('price.blur(); 1');
        assert.deepEqual(JSON.parse(await p.evaluate(kinds)).price, ['$12,345.55', '12345.55']);
        assert.deepEqual(JSON.parse(await p.evaluate('JSON.stringify(said.splice(0))')).filter((x) => x.startsWith('change')), ['change:price:12345.55'], 'change says the plain number');
        await p.evaluate('yen.focus(); yen.setSelectionRange(6, 6); 1');
        assert.deepEqual(await typed('yen', '.'), { shown: '¥1,500', value: '1500', at: 6, why: '' }, 'a currency without cents takes no decimal mark, so a 5 after it is never ¥15,005');
        await p.evaluate("yen.select(); 1");
        assert.deepEqual((await typed('yen', '12345678901234567')).value, '12345678901234567', 'a big amount keeps every digit');
        await p.evaluate("price.value = '7'; cents.value = '0.5'; 1");
        assert.deepEqual(JSON.parse(await p.evaluate(kinds)).price, ['$7.00', '7'], 'a script that sets the value is drawn');
        await p.evaluate("len.value = '1h 5'; 1");
        assert.deepEqual(JSON.parse(await p.evaluate(kinds)).len, ['1h 5m', '65'], 'and words a script sets are read');
        assert.equal(await p.evaluate('cents.validationMessage'), 'At least €1.00', 'min is said in money');
        await p.evaluate("len.focus(); len.select(); 1");
        assert.deepEqual(await typed('len', '2h 15'), { shown: '2h 15', value: '135', at: 5, why: '' }, 'a length is read as typed and left as typed');
        await p.evaluate('len.blur(); 1');
        assert.deepEqual(JSON.parse(await p.evaluate(kinds)).len, ['2h 15m', '135']);
        await p.evaluate("len.focus(); len.select(); 1");
        assert.deepEqual((await typed('len', 'soon')).why, 'Write it like 1h 30');
        await p.evaluate("len.select(); 1");
        assert.deepEqual((await typed('len', '1:05')).value, '65');
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 });
        assert.deepEqual(JSON.parse(await p.evaluate(kinds)).len, ['1h 6m', '66'], '↑ adds a step');
        await p.evaluate('document.activeElement.blur(); 1');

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
        for (const width of [390, 1280]) await texts(browser, width);

        // In German: "1.234,50 $", and a comma typed is the decimal.
        const de = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await de.send('Emulation.setLocaleOverride', { locale: 'de-DE' });
        await de.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await de.evaluate("HTMLInputElement.prototype.__lookupGetter__('value').call(price)"), '1.234,50\u00a0$'));
        await de.evaluate('price.focus(); price.select(); 1');
        for (const ch of '9876,5') await de.send('Input.insertText', { text: ch });
        assert.deepEqual(JSON.parse(await de.evaluate("JSON.stringify([HTMLInputElement.prototype.__lookupGetter__('value').call(price), price.value, len.value, HTMLInputElement.prototype.__lookupGetter__('value').call(len)])")), ['9.876,5\u00a0$', '9876.5', '90', '1h, 30 Min.']);
        await de.close();
        console.log(`ov-forms-aligned-chrome: ${sw.length} switches with one thumb in the middle, ${boxes.length} boxes and rings level with their words, numbers with our − and + by press, hold, tap and keys, dates and times with their glyph in the middle`
            + ', money and lengths in the person\'s language with the plain number kept, passwords with an eye that hides itself, codes in cells that take a paste, long texts that grow, at 390 and 1280');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });

async function texts(browser, width) {
    const p = await h.openPage(browser, await browser.newContext(), { width, height: 1600 });
    await p.goto(`http://127.0.0.1:${server.address().port}/text`, { maxMs: 8000 });
    // Drawn, and measured once (the room for the eye, a long text's height kept): what a person sees when the page settles.
    await h.eventually(async () => assert.equal(await p.evaluate("!!document.querySelector('#otp + .ovfi-cells') && document.getElementById('long').hasAttribute('data-ovfi-grow') && ['pw', 'np', 'key', 'thin'].every((id) => document.getElementById(id).style.paddingInlineEnd)"), true));
    const js = async (x) => JSON.parse(await p.evaluate(`JSON.stringify((() => { ${x} })())`));
    const at = `${width} px`;

    // Nothing the page drew moved or grew; each frame lies on its field; the eye is in the middle of the field's height.
    const look = await js(`const r = (e) => e.getBoundingClientRect(); return { grew: Object.entries(before).filter(([id, [w, h]]) => { const n = document.getElementById(id); return Math.abs(n.offsetWidth - w) > 0.5 || Math.abs(n.offsetHeight - h) > 0.5; }).map(([id]) => id),
        frames: ['pw', 'np', 'key', 'thin', 'otp'].map((id) => { const n = document.getElementById(id), f = n.nextElementSibling, a = r(n), b = r(f), eye = f.querySelector('.ovfi-eye'), e = eye && r(eye), c = getComputedStyle(n), end = f.querySelector('.ovfi-end');
            return { id, off: Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height)), eye: e && { mid: e.top + e.height / 2 - (a.top + a.height / 2), w: e.width, inside: e.right <= a.right - parseFloat(c.borderRightWidth) + 0.01 && e.left >= a.left, clear: r(end).left >= a.right - parseFloat(c.paddingRight) - 0.5 } }; }),
        none: ['user', 'natpw', 'ownpw', 'claude', 'comp', 'ovt'].filter((id) => { const n = document.getElementById(id); return (n.nextElementSibling && n.nextElementSibling.classList.contains('ovfi-over')) || n.hasAttribute('data-ovfi-code') || n.hasAttribute('data-ovfi-grow'); }),
        coarse: matchMedia('(pointer: coarse)').matches, wide: document.documentElement.scrollWidth <= innerWidth };`);
    assert.deepEqual(look.grew, [], `${at}: no field grew or moved when its kind arrived`);
    assert.deepEqual(look.none, [], `${at}: an email, data-ov-native, the Claude and OpenAI code box and the composer stay as they are`);
    assert.equal(look.wide, true, `${at}: nothing sticks out`);
    for (const f of look.frames) {
        near(f.off, 0, 0.5, `${at} ${f.id}: what is drawn lies exactly on the field`);
        if (!f.eye) continue;
        near(f.eye.mid, 0, 0.6, `${at} ${f.id}: the eye is in the middle of the field's height`);
        assert.equal(f.eye.w, look.coarse ? 44 : 36, `${at} ${f.id}: the eye is a finger wide on touch`);
        assert.ok(f.eye.inside && f.eye.clear, `${at} ${f.id}: the eye is inside the field's border and the words stop before it`);
    }

    // Show and hide: the same element, its name and autocomplete kept, the caret kept, no spell checker while shown.
    await p.evaluate("document.getElementById('pw').focus(); 1");
    await p.send('Input.insertText', { text: SECRET });
    const eye = await js("const r = document.querySelector('#pw + .ovfi-pw .ovfi-eye').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };");
    const click = async (pt) => { for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: pt.x, y: pt.y, button: 'left', clickCount: 1 }); };
    await click(eye);
    const pw = `const n = document.getElementById('pw'), b = n.nextElementSibling.querySelector('.ovfi-eye'); return { type: n.type, same: n === pwEl, name: n.name, auto: n.getAttribute('autocomplete'), spell: n.getAttribute('spellcheck'), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'), focus: document.activeElement.id, caret: n.selectionStart };`;
    assert.deepEqual(await js(pw), { type: 'text', same: true, name: 'password', auto: 'current-password', spell: 'false', pressed: 'true', label: 'Hide password', focus: 'pw', caret: SECRET.length }, `${at}: the eye shows it, and the field stays the one a password manager filled`);
    await p.evaluate("document.getElementById('f').requestSubmit(); 1");
    assert.deepEqual([await p.evaluate('sent[0]'), (await js(pw)).type, (await js(pw)).spell], ['password', 'password', null], `${at}: sent hidden, and the spell check is the page's again`);
    await click(eye);
    await p.evaluate("document.getElementById('user').focus(); 1");
    await h.eventually(async () => assert.equal((await js(pw)).type, 'password', `${at}: left for a while, it hides itself`));

    // Caps lock is said, and the words make room for it.
    const caps = async (on) => js(`const n = document.getElementById('pw'); n.focus(); n.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', modifierCapsLock: ${on}, bubbles: true })); const f = n.nextElementSibling;
        return { seen: !f.querySelector('.ovfi-caps').hidden, say: f.querySelector('.ovfi-say').textContent, clear: f.querySelector('.ovfi-end').getBoundingClientRect().left >= n.getBoundingClientRect().right - parseFloat(getComputedStyle(n).paddingRight) - 0.5 };`);
    assert.deepEqual(await caps(true), { seen: true, say: 'Caps lock is on', clear: true }, `${at}: caps lock`);
    assert.deepEqual(await caps(false), { seen: false, say: '', clear: true });

    const kept = await js(`return { page: document.documentElement.outerHTML.includes('${SECRET}'), stored: localStorage.length + sessionStorage.length };`);
    assert.deepEqual([kept, heard.filter((l) => l.includes(SECRET))], [{ page: false, stored: 0 }, []], `${at}: no copy of a password is kept, written or sent`);

    // A code: six cells, as tall as the field, in its box; a paste keeps only the code.
    await js("const n = document.getElementById('otp'); n.focus(); said.length = 0; const d = new DataTransfer(); d.setData('text/plain', 'G-123 456'); n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); return 1;");
    const cells = await js(`const n = document.getElementById('otp'), a = n.getBoundingClientRect(); const cs = [...n.nextElementSibling.querySelectorAll('.ovfi-cell')].map((c) => c.getBoundingClientRect());
        return { value: n.value, said: said.splice(0), text: [...n.nextElementSibling.children].map((c) => c.textContent).join(''), n: cs.length, tall: cs.every((c) => Math.abs(c.height - a.height) < 0.6 && Math.abs(c.top - a.top) < 0.6), inside: cs.every((c) => c.left >= a.left - 0.01 && c.right <= a.right + 0.01), even: Math.max(...cs.map((c) => c.width)) - Math.min(...cs.map((c) => c.width)), ink: getComputedStyle(n).color };`);
    assert.deepEqual({ ...cells, even: cells.even < 0.6 }, { value: '123456', said: ['input:otp:123456'], text: '123456', n: 6, tall: true, inside: true, even: true, ink: 'rgba(0, 0, 0, 0)' }, `${at}: a pasted code fills the cells`);
    assert.equal(await js("const n = document.getElementById('otp'); n.value = '42'; return [...n.nextElementSibling.children].map((c) => c.textContent).join('');"), '42', `${at}: a script that sets the value is drawn`);

    // A long text grows once someone writes, up to its limit; one that was long already did not jump when this arrived.
    const sizeOf = async (id) => p.evaluate(`document.getElementById('${id}').offsetHeight`);
    const type = async (id, text) => { await p.evaluate(`document.getElementById('${id}').focus(); 1`); await p.send('Input.insertText', { text }); };
    const ta0 = await sizeOf('ta'), long0 = await sizeOf('long'), app0 = await sizeOf('app');
    await type('ta', 'one\ntwo\nthree\nfour\nfive');
    assert.ok(await sizeOf('ta') > ta0, `${at}: it grows with its words`);
    await type('long', '!');
    assert.ok(await sizeOf('long') > long0, `${at}: a long one grows once written in`);
    await type('app', 'a\nb\nc\nd\ne\nf');
    assert.equal(await sizeOf('app'), app0, `${at}: an app's own height wins`);
    await p.evaluate("document.getElementById('ta').style.height = '70px'; 1");
    await h.eventually(async () => assert.deepEqual([await sizeOf('ta'), await p.evaluate("document.getElementById('ta').hasAttribute('data-ovfi-grow')")], [70, false], `${at}: a height set by hand wins from then on`));
    await p.close();
}
