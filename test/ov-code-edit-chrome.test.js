'use strict';
// ov-code-edit in a real Chrome (ask 170, CODE_EDIT). The form kit loads it for a textarea[data-ov="code"]; the textarea stays in
// the form and holds the value. The coloured lines lie under the text area's own clear ink: from two pictures of the same code
// (one of the text area's ink alone, one of the lines' alone) the ink of every line has its middle within 0.5 px of the other,
// at 390 and 1280, scrolled or not, wrapped or not (and then each number stands on its line's first row). The keys do what docs/code.md says, undo takes each back, mistakes are marked, said and
// listed, JSON is formatted without touching its numbers, lines read again one at a time come out as a whole reading gives them,
// and a key at 2,000 lines takes under 16 ms. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-code-edit-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const SAMPLE = 'import { a } from "./b.js"; // café → ok\n\nfunction f(x, y) {\n\tif (x > 0) {\n\t\treturn `${x} and ${y}`;\n    }\n    /* a comment\n       over lines */\n    return [1, 2.5, 0x1f].map((n) => n * 2);\n}\n' + `const long = '${'word '.repeat(40)}';\n`;
const page = () => `<!doctype html><html lang="en" data-theme-mode="dark" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-forms.css">
<style>body { margin: 0; padding: 12px; background: #0b1020; color: #eee; font: 16px/1.5 sans-serif; } textarea { width: 100%; box-sizing: border-box; }</style></head><body>
<form id="f"><label for="a">Code</label><textarea id="a" name="code" rows="12" data-ov="code" data-lang="js" data-title="b.js">${esc(SAMPLE)}</textarea>
<textarea id="j" name="j" rows="8" data-ov="code" data-lang="json">{"a": [1, 2,], "n": 12345678901234567890}</textarea>
<span data-ov-native><textarea id="own" data-ov="code" data-lang="js">x</textarea></span><button id="after">After</button></form>
<script>window.said = []; for (const t of ['input', 'change', 'ov-code-lint']) document.addEventListener(t, (e) => said.push(t + ':' + e.target.id));</script>
<script src="/ov-forms.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0].slice(1), f = /^[\w-]+\.(js|css)$/.test(name) && fs.existsSync(path.join(root, name)) ? name : null;
    res.writeHead(200, { 'content-type': f ? (f.endsWith('.css') ? 'text/css' : 'text/javascript') : 'text/html; charset=utf-8' });
    res.end(f ? fs.readFileSync(path.join(root, f)) : page());
});
// A PNG from Chrome: 8 bits, RGB or RGBA, the five row filters.
function png(buf) {
    let o = 8, w = 0, hgt = 0, ct = 0; const idat = [];
    while (o < buf.length) { const len = buf.readUInt32BE(o), type = buf.toString('ascii', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); hgt = d.readUInt32BE(4); ct = d[9]; } else if (type === 'IDAT') idat.push(d); o += 12 + len; }
    const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(hgt * stride);
    for (let y = 0; y < hgt; y++) {
        const f = raw[y * (stride + 1)], at = y * (stride + 1) + 1;
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? px[y * stride + x - bpp] : 0, b = y ? px[(y - 1) * stride + x] : 0, c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
            let v = raw[at + x];
            if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
            px[y * stride + x] = v & 255;
        }
    }
    return { w, h: hgt, bpp, px };
}
// The middle of the ink of each line (brightness-weighted), in the picture's own pixels.
function inkRows(img, top, lh, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
        let sum = 0, sx = 0, sy = 0;
        for (let y = Math.max(0, Math.round(top + i * lh)); y < Math.min(img.h, Math.round(top + (i + 1) * lh)); y++) for (let x = 0; x < img.w; x++) {
            const k = (y * img.w + x) * img.bpp, v = (img.px[k] + img.px[k + 1] + img.px[k + 2]) / 3;
            if (v > 24) { sum += v; sx += v * x; sy += v * y; }
        }
        out.push(sum ? { ink: sum, x: sx / sum, y: sy / sum } : null);
    }
    return out;
}
const key = (p, k, { code, text, mod = 0, vk } = {}) => p.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, code: code || k, text, unmodifiedText: text, modifiers: mod, windowsVirtualKeyCode: vk || (/^[a-z0-9]$/i.test(k) ? k.toUpperCase().charCodeAt(0) : 0) })
    .then(() => p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code || k, modifiers: mod, windowsVirtualKeyCode: vk || 0 }));
const type = async (p, s) => { for (const ch of s) await key(p, ch, { text: ch, code: '' }); };
const VK = { Tab: 9, Enter: 13, Escape: 27, Backspace: 8, ArrowUp: 38, ArrowDown: 40 };
const press = (p, k, mod = 0, code) => key(p, k, { mod, vk: VK[k] || (/^[a-z]$/i.test(k) ? k.toUpperCase().charCodeAt(0) : k === '/' ? 191 : 0), code: code || k, text: k === 'Enter' ? '\r' : undefined });
const ALT = 1, CTRL = 2, SHIFT = 8;
const val = (p) => p.evaluate(`JSON.stringify([document.getElementById('a').value, document.getElementById('a').selectionStart, document.getElementById('a').selectionEnd])`).then(JSON.parse);
const set = (p, v, at) => p.evaluate(`(() => { const t = document.getElementById('a'); t.focus(); t.value = ${JSON.stringify(v)}; t.setSelectionRange(${at}, ${at}); return 1; })()`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-code-edit-')), browser = await h.launch({ tmpDir });
    const measured = [];
    try {
        const ctx = await browser.newContext();
        for (const width of [390, 1280]) {
            const p = await h.openPage(browser, ctx, { width, height: 900 });
            await p.goto(base, { maxMs: 8000 });
            await h.eventually(async () => assert.equal(await p.evaluate(`document.querySelectorAll('.ovce').length`), 2, 'the form kit drew both editors, not the one kept native'));
            const shape = JSON.parse(await p.evaluate(`JSON.stringify((() => { const a = document.getElementById('a'), box = a.closest('.ovce'); return { inForm: a.form && a.form.id, data: [...new FormData(a.form)].map((x) => x[0]).join(), own: !document.getElementById('own').closest('.ovce'),
                wide: document.documentElement.scrollWidth, lines: box.querySelectorAll('.ovce-l').length, nums: box.querySelector('.ovce-nums').textContent.trim().split('\\n').length, coarse: matchMedia('(pointer: coarse)').matches,
                small: [...document.querySelectorAll('.ovce .ovcd-btn:not([hidden]), .ovce-list button')].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 44).length }; })())`));
            assert.deepEqual([shape.inForm, shape.data, shape.own, shape.wide <= width, shape.lines, shape.nums], ['f', 'code,j', true, true, 12, 12], `${width}: ${JSON.stringify(shape)}`);
            if (shape.coarse) assert.equal(shape.small, 0, `${width}: every button is 44 px on touch`);

            // Pixel for pixel: the text area's ink and the coloured lines' ink, line by line, plain and scrolled.
            // Wrapped too: both layers break at the same places, and each number stands on the first row of its line.
            for (const [sx, sy, wrap] of [[0, 0, false], [53, 37, false], [0, 37, true]]) {
                const geo = JSON.parse(await p.evaluate(`JSON.stringify((() => { const a = document.getElementById('a'); a.blur(); a.setSelectionRange(0, 0); const box = a.closest('.ovce'), body = box.querySelector('.ovce-body'), w = box.querySelector('[data-ovce-wrap]');
                    if ((w.getAttribute('aria-pressed') === 'true') !== ${wrap}) w.click(); body.scrollLeft = ${sx}; body.scrollTop = ${sy};
                    const b = body.getBoundingClientRect(), g = box.querySelector('.ovce-gut').getBoundingClientRect(), l = box.querySelector('.ovce-lines'), cs = getComputedStyle(l);
                    return { x: Math.ceil(g.right), y: Math.ceil(b.top), w: Math.floor(b.left + body.clientWidth - Math.ceil(g.right)), h: Math.floor(body.clientHeight), top: l.getBoundingClientRect().top + parseFloat(cs.paddingTop) - Math.ceil(b.top), lh: parseFloat(cs.lineHeight) }; })())`));
                const shot = async (css) => {
                    await p.evaluate(`(() => { let s = document.getElementById('t'); if (!s) { s = document.createElement('style'); s.id = 't'; document.head.appendChild(s); } s.textContent = ${JSON.stringify('.ovcd.ovce{--ovcd-bg:#000!important}.ovce-l::before,.ovce-cur,.ovce-gcur{display:none!important}' + css)}; return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))); })()`);
                    return png(Buffer.from((await p.send('Page.captureScreenshot', { format: 'png', clip: { x: geo.x, y: geo.y, width: geo.w, height: geo.h, scale: 1 } })).data, 'base64'));
                };
                const under = inkRows(await shot('.ovce-lines,.ovce-lines *{color:#fff!important}'), geo.top, geo.lh, Math.floor(geo.h / geo.lh));
                const over = inkRows(await shot('.ovce-lines{visibility:hidden!important}.ovcd.ovce textarea.ovce-ta{-webkit-text-fill-color:#fff!important}'), geo.top, geo.lh, Math.floor(geo.h / geo.lh));
                await p.evaluate(`document.getElementById('t').remove(), 1`);
                let worst = 0, rows = 0;
                under.forEach((u, i) => {
                    const o = over[i]; assert.equal(!!u, !!o, `${width} line ${i}: ink on both or neither`); if (!u) return;
                    rows++; worst = Math.max(worst, Math.abs(u.x - o.x), Math.abs(u.y - o.y));
                    assert.ok(Math.abs(u.x - o.x) <= 0.5 && Math.abs(u.y - o.y) <= 0.5, `${width} line ${i} scrolled ${sx},${sy}: the lines' ink is ${(u.x - o.x).toFixed(2)} px across and ${(u.y - o.y).toFixed(2)} px down from the text area's`);
                    assert.ok(Math.abs(u.ink - o.ink) / o.ink < 0.04, `${width} line ${i}: the same ink (${Math.round(u.ink)} and ${Math.round(o.ink)})`);
                });
                assert.ok(rows >= 6, `${width}: ${rows} lines measured`);
                measured.push(`${width}${sx ? ' scrolled' : ''}${wrap ? ' wrapped' : ''}: ${rows} rows within ${worst.toFixed(2)} px`);
                if (!wrap) continue;
                const nums = JSON.parse(await p.evaluate(`JSON.stringify((() => { const box = document.getElementById('a').closest('.ovce'), els = box.querySelectorAll('.ovce-l'), out = { wrapped: 0, off: 0, n: 0 };
                    for (const block of box.querySelectorAll('.ovce-nums > div')) { const t = block.firstChild, rows = t.data.split('\\n'); let at = 0;
                        for (const row of rows) { if (/^\\d+$/.test(row)) { const r = document.createRange(); r.setStart(t, at); r.setEnd(t, at + row.length); const l = els[+row - 1]; out.off = Math.max(out.off, Math.abs(r.getBoundingClientRect().top - l.getBoundingClientRect().top) - (parseFloat(getComputedStyle(l).lineHeight) - r.getBoundingClientRect().height) / 2); out.n++; if (l.offsetHeight > parseFloat(getComputedStyle(l).lineHeight) * 1.5) out.wrapped++; } at += row.length + 1; } }
                    return out; })())`));
                assert.ok(nums.wrapped >= 1 && nums.n === 12 && nums.off <= 0.5, `${width} wrapped: every number on its line's first row (${JSON.stringify(nums)})`);
                await p.evaluate(`document.getElementById('a').closest('.ovce').querySelector('[data-ovce-wrap]').click(), 1`);
            }
            if (width === 390) { await p.close(); continue; }

            // Keys. Brackets and quotes close and are typed over; Enter opens a pair and keeps the indent.
            await set(p, '', 0); await type(p, 'f(');
            assert.deepEqual(await val(p), ['f()', 2, 2]);
            await type(p, ')'); assert.deepEqual(await val(p), ['f()', 3, 3], 'a closer steps over its partner');
            await type(p, ' {'); await press(p, 'Enter');
            assert.deepEqual(await val(p), ['f() {\n    \n}', 10, 10], 'Enter opens the pair');
            await type(p, '"'); assert.deepEqual(await val(p), ['f() {\n    ""\n}', 11, 11]);
            await type(p, 'a"'); assert.deepEqual(await val(p), ['f() {\n    "a"\n}', 13, 13]);
            await press(p, 'Backspace'); await press(p, 'Backspace'); await type(p, '('); await press(p, 'Backspace');
            assert.deepEqual(await val(p), ['f() {\n    "\n}', 11, 11], 'Backspace in an empty pair takes both');
            // Tab, Shift+Tab, a block of lines; comments; moving and copying lines; undo takes each back.
            await set(p, 'a\nb\nc', 0); await press(p, 'Tab'); assert.deepEqual(await val(p), ['    a\nb\nc', 4, 4]);
            await press(p, 'Tab', SHIFT); assert.deepEqual(await val(p), ['a\nb\nc', 0, 0]);
            await p.evaluate(`document.getElementById('a').setSelectionRange(0, 3), 1`); await press(p, 'Tab');
            assert.deepEqual(await val(p), ['    a\n    b\nc', 4, 11], 'Tab indents every line the selection touches');
            await press(p, '/', CTRL, 'Slash'); assert.equal((await val(p))[0], '    // a\n    // b\nc');
            await press(p, '/', CTRL, 'Slash'); assert.equal((await val(p))[0], '    a\n    b\nc', 'Ctrl+/ again takes the comment off');
            await p.evaluate(`document.getElementById('a').setSelectionRange(0, 0), 1`);
            await press(p, 'ArrowDown', ALT); assert.deepEqual((await val(p))[0], '    b\n    a\nc', 'Alt+Down moves the line');
            await press(p, 'ArrowDown', ALT | SHIFT); assert.deepEqual((await val(p))[0], '    b\n    a\n    a\nc', 'Shift+Alt+Down copies it');
            await p.evaluate(`document.execCommand('undo'), document.execCommand('undo'), 1`);
            assert.deepEqual((await val(p))[0], '    a\n    b\nc', 'undo takes back each change, one at a time');
            // Escape, then Tab, leaves the field, and a screen reader hears it first.
            await press(p, 'Escape');
            await h.eventually(async () => assert.equal(await p.evaluate(`document.getElementById('a').closest('.ovce').querySelector('[aria-live]').textContent`), 'Tab now leaves the editor'));
            await press(p, 'Tab'); assert.notEqual(await p.evaluate(`document.activeElement.id`), 'a', 'Tab after Escape leaves');
            const heard = JSON.parse(await p.evaluate(`JSON.stringify(said.filter((x) => /:a$/.test(x)))`));
            assert.ok(heard.includes('input:a') && heard.includes('change:a'), `the page hears input and change: ${heard.slice(-4)}`);
            // A value set by a script is drawn; lines read again one by one give what a whole reading gives.
            const same = await p.evaluate(`(async () => { const a = document.getElementById('a'); a.focus(); a.value = ${JSON.stringify(SAMPLE)}; a.setSelectionRange(0, 0);
                document.execCommand('insertText', false, '/* '); a.setSelectionRange(a.value.indexOf('café'), a.value.indexOf('café')); document.execCommand('insertText', false, '\`');
                document.execCommand('undo'); document.execCommand('undo'); a.setSelectionRange(60, 60); document.execCommand('insertText', false, '\\n{\\n'); a.blur();
                const t = document.createElement('textarea'); t.dataset.ov = 'code'; t.dataset.lang = 'js'; t.value = a.value; document.body.appendChild(t); await OVCodeEdit.enhance(t);
                OVCodeEdit.of(a).lint(); const html = (x) => [...x.closest('.ovce').querySelectorAll('.ovce-l')].map((l) => l.innerHTML);
                const one = html(a), whole = html(t), i = one.findIndex((l, k) => l !== whole[k]);
                return i < 0 && one.length === whole.length && a.closest('.ovce').querySelector('.ovce-lines').textContent === a.value.replace(/\\n/g, '') ? 'same' : \`line \${i}: \${one[i]} | \${whole[i]}\`; })()`);
            assert.equal(same, 'same', 'lines coloured one at a time match the whole text coloured at once');
            // Mistakes: marked, said, listed, an event; Format waits until nothing is broken, then keeps numbers as written.
            const j = JSON.parse(await p.evaluate(`JSON.stringify((() => { const b = document.getElementById('j').closest('.ovce'); return { sq: b.querySelectorAll('.ovcd-sq').length, list: [...b.querySelectorAll('.ovce-list li')].map((l) => l.textContent), off: b.querySelector('[data-ovce-format]').disabled, heard: said.includes('ov-code-lint:j'), api: OVCodeEdit.of(document.getElementById('j')).format() }; })())`));
            assert.deepEqual(j, { sq: 1, list: ['Line 1No comma after the last one'], off: true, heard: true, api: false });
            await p.evaluate(`(() => { const j = document.getElementById('j'); j.focus(); j.setSelectionRange(11, 12); document.execCommand('delete'); return 1; })()`);
            await h.eventually(async () => assert.equal(await p.evaluate(`document.getElementById('j').closest('.ovce').querySelector('[data-ovce-format]').disabled`), false));
            await press(p, 'F', ALT | SHIFT, 'KeyF');
            assert.equal(await p.evaluate(`document.getElementById('j').value`), '{\n  "a": [\n    1,\n    2\n  ],\n  "n": 12345678901234567890\n}');
            const tip = await p.evaluate(`(async () => { const j = document.getElementById('j'); j.setSelectionRange(0, 0); document.execCommand('insertText', false, 'x'); await new Promise((r) => setTimeout(r, 500)); j.setSelectionRange(0, 0); await new Promise((r) => setTimeout(r, 80)); const t = j.closest('.ovce').querySelector('.ovce-tip'); return t.hidden ? '' : t.textContent; })()`);
            assert.ok(/value JSON knows|after the end/.test(tip), `the caret on a mistake shows its words: ${tip}`);

            // 2,000 lines: each key is drawn in under 16 ms (the middle of 25). 5,000 lines: blocks off screen are not drawn at all.
            const speed = JSON.parse(await p.evaluate(`(async () => { const a = document.getElementById('a'), unit = ${JSON.stringify(SAMPLE)}; let v = ''; while (v.split('\\n').length < 2000) v += unit; a.value = v; a.focus();
                const l = a.closest('.ovce').querySelector('.ovce-lines'), keys = (n) => { const times = []; const m = a.value.length / 2; for (let i = 0; i < n; i++) { a.setSelectionRange(m + i * 7, m + i * 7); const t0 = performance.now(); document.execCommand('insertText', false, i % 5 ? 'x' : '\\n'); void l.offsetHeight; void a.scrollWidth; times.push(performance.now() - t0); } return times.sort((x, y) => x - y)[n >> 1]; };
                const two = keys(25), wb = a.closest('.ovce').querySelector('[data-ovce-wrap]'); wb.click(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const wrapped = keys(25); wb.click(); let w = ''; while (w.split('\\n').length < 5000) w += unit; a.value = w; a.setSelectionRange(0, 0); a.closest('.ovce').querySelector('.ovce-body').scrollTop = 0;
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); const blocks = l.children.length, far = l.querySelectorAll('.ovce-k.is-far').length;
                const five = keys(9), bare = document.createElement('textarea'); bare.style.cssText = 'width:600px;height:300px;font:14px/22px monospace;white-space:pre'; document.body.appendChild(bare); bare.value = w; bare.focus();
                const alone = []; for (let i = 0; i < 9; i++) { bare.setSelectionRange(w.length / 2 + i * 7, w.length / 2 + i * 7); const t0 = performance.now(); document.execCommand('insertText', false, i % 5 ? 'x' : '\\n'); void bare.offsetHeight; void bare.scrollWidth; alone.push(performance.now() - t0); } bare.remove();
                return JSON.stringify({ two, wrapped, five, bare: alone.sort((x, y) => x - y)[4], blocks, far, lines: l.querySelectorAll('.ovce-l').length }); })()`));
            assert.ok(speed.two < 16 && speed.wrapped < 16, `a key at 2,000 lines takes ${speed.two.toFixed(1)} ms, wrapped ${speed.wrapped.toFixed(1)} ms`);
            assert.ok(speed.lines >= 5000 && speed.blocks >= 78 && speed.far >= speed.blocks - 8, `5,000 lines: ${speed.far} of ${speed.blocks} blocks off screen are skipped`);
            measured.push(`a key at 2,000 lines: ${speed.two.toFixed(1)} ms (wrapped ${speed.wrapped.toFixed(1)} ms), at 5,000: ${speed.five.toFixed(1)} ms, a bare text area ${speed.bare.toFixed(1)} ms (${speed.far} of ${speed.blocks} blocks skipped off screen)`);
            await p.close();
        }
        console.log(`ov-code-edit-chrome: ${measured.join('; ')}; keys, undo, leaving, mistakes, format and the form kit's load all as said`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
