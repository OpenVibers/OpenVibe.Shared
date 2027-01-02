'use strict';
// ov-code-edit's tools in a real Chrome (ask 170, CODE_EDIT, the second part). Find and replace with regular expressions and whole
// words, Replace all as one undo step; Ctrl+D selects the next same word and says that a text area has one caret; words complete
// from the text and the language; Ctrl+Z goes on back past a reload (sessionStorage, per person: another one drops it), never for
// data-private, a key's field or a text holding a key; text size; full size and back to the same place; the map from 1100 px; and on a phone a row of keys that
// sits where visualViewport ends (also zoomed in) and types what it says. Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-code-edit-tools-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const CODE = 'function total(items) {\n    let sum = 0;\n    for (const item of items) sum += item.price;\n    return sum;\n}\n\nconst items = [];\n' + 'console.log(total(items));\n'.repeat(40);
const page = () => `<!doctype html><html lang="en" data-theme-mode="dark" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-forms.css">
<style>body { margin: 0; padding: 12px; background: #0b1020; color: #eee; font: 16px/1.5 sans-serif; } textarea { width: 100%; box-sizing: border-box; }</style></head><body>
<form id="f"><p id="above">Above</p><textarea id="a" name="code" rows="14" data-ov="code" data-lang="js">${CODE}</textarea><p id="below">Below</p>
<div data-private><textarea id="p" name="notes" data-ov="code" data-lang="js">x</textarea></div><textarea id="k" name="ssh_key" data-ov="code" data-lang="text">x</textarea></form>
<script src="/ov-forms.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    const name = req.url.split('?')[0].slice(1), f = /^[\w-]+\.(js|css)$/.test(name) && fs.existsSync(path.join(root, name)) ? name : null;
    res.writeHead(200, { 'content-type': f ? (f.endsWith('.css') ? 'text/css' : 'text/javascript') : 'text/html; charset=utf-8' });
    res.end(f ? fs.readFileSync(path.join(root, f)) : page());
});
const key = (p, k, { code, text, mod = 0, vk } = {}) => p.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key: k, code: code || k, text, unmodifiedText: text, modifiers: mod, windowsVirtualKeyCode: vk || 0 })
    .then(() => p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code || k, modifiers: mod, windowsVirtualKeyCode: vk || 0 }));
const type = async (p, s) => { for (const ch of s) await key(p, ch, { text: ch, code: '' }); };
const chord = (p, letter, mod) => key(p, letter, { code: `Key${letter.toUpperCase()}`, mod, vk: letter.toUpperCase().charCodeAt(0) });
const press = (p, k, mod = 0) => key(p, k, { mod, vk: { Enter: 13, Escape: 27, Tab: 9, ArrowDown: 40 }[k], text: k === 'Enter' ? '\r' : undefined });
const CTRL = 2, SHIFT = 8;
const js = (p, body) => p.evaluate(`(async () => { const a = document.getElementById('a'), box = a.closest('.ovce'), $ = (s) => box.querySelector(s); ${body} })()`);
const val = (p) => js(p, 'return JSON.stringify([a.value, a.selectionStart, a.selectionEnd]);').then(JSON.parse);
const frames = 'await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));';

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-code-edit-tools-')), browser = await h.launch({ tmpDir });
    const said = [];
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        await p.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate(`document.querySelectorAll('.ovce').length`), 3));

        // Find: the word at the caret, every match lit, Enter selects the one it stands on, then the next.
        await js(p, 'a.focus(); a.setSelectionRange(a.value.indexOf("items"), a.value.indexOf("items")); return 1;');
        await chord(p, 'f', CTRL);
        let bar = JSON.parse(await js(p, `${frames} return JSON.stringify({ open: !$('.ovce-find').hidden, q: $('[data-ovce-q]').value, focus: document.activeElement === $('[data-ovce-q]'), count: $('.ovce-count').textContent, lit: box.querySelectorAll('.ovce-hit').length });`));
        assert.deepEqual(bar, { open: true, q: 'items', focus: true, count: '1 of 43', lit: 43 }, 'Ctrl+F opens the bar with the word at the caret, every match lit');
        await press(p, 'Enter'); await press(p, 'Enter');
        let v = await val(p); assert.equal(v[0].slice(v[1], v[2]), 'items'); assert.equal(v[1], CODE.indexOf('items', CODE.indexOf('items') + 1), 'Enter goes to the next match');
        assert.equal(await js(p, `return $('.ovce-count').textContent + '|' + box.querySelectorAll('.ovce-hit.is-now').length;`), '2 of 43|1');
        // Whole words: "item" stands alone once; a regular expression finds what it says; one that does not parse is said.
        await js(p, `const q = $('[data-ovce-q]'); q.value = 'item'; q.dispatchEvent(new Event('input')); return 1;`);
        assert.equal(await js(p, `return $('.ovce-count').textContent;`), '3 of 45');
        await js(p, `$('[data-ovce-word]').click(); return 1;`);
        assert.equal(await js(p, `return $('.ovce-count').textContent + '|' + $('[data-ovce-word]').getAttribute('aria-pressed');`), '2 of 2|true', 'whole words: item, item.price');
        await js(p, `$('[data-ovce-word]').click(); $('[data-ovce-re]').click(); const q = $('[data-ovce-q]'); q.value = 's(um|el)'; q.dispatchEvent(new Event('input')); return 1;`);
        assert.equal(await js(p, `return $('.ovce-count').textContent;`), '2 of 3');
        await js(p, `const q = $('[data-ovce-q]'); q.value = 'a('; q.dispatchEvent(new Event('input')); return 1;`);
        assert.equal(await js(p, `return $('.ovce-count').textContent + '|' + $('[data-ovce-q]').classList.contains('is-bad');`), 'Not a pattern|true');
        // Replace with $1, then All as one step that one undo takes back. Enter in the bar never sends the form.
        const sent = await js(p, `window.sent = 0; a.form.addEventListener('submit', (e) => { e.preventDefault(); sent++; }); const q = $('[data-ovce-q]'), r = $('[data-ovce-r]'); q.value = 'console\\\\.(log)\\\\('; q.dispatchEvent(new Event('input')); r.value = 'console.$1Twice('; r.focus(); return 1;`);
        assert.equal(sent, 1);
        await press(p, 'Enter'); await press(p, 'Enter');
        v = await val(p); assert.equal(v[0].split('logTwice').length - 1, 1, 'Replace takes the one selected, with $1');
        assert.equal(await js(p, `return $('.ovce-count').textContent;`), '1 of 39');
        await js(p, `$('[data-ovce-all]').click(); return 1;`);
        v = await val(p); assert.equal(v[0].split('logTwice').length - 1, 40, 'All replaces every match');
        assert.equal(await js(p, `return $('.ovce-count').textContent + '|' + window.sent;`), 'Replaced 39|0', 'All says how many; Enter in the bar sent nothing');
        await js(p, `a.focus(); document.execCommand('undo'); return 1;`);
        assert.equal((await val(p))[0].split('logTwice').length - 1, 1, 'one undo takes All back');
        await js(p, `$('[data-ovce-q]').focus(); return 1;`); await press(p, 'Escape');
        assert.equal(await js(p, `return [$('.ovce-find').hidden, box.querySelectorAll('.ovce-hit').length, document.activeElement === a].join();`), 'true,0,true', 'Escape closes the bar, back in the code');

        // Ctrl+D: the word at the caret, then the next like it, and plain words that a text area has one caret.
        await js(p, 'a.setSelectionRange(a.value.indexOf("sum") + 1, a.value.indexOf("sum") + 1); return 1;');
        await chord(p, 'd', CTRL); v = await val(p); assert.deepEqual([v[1], v[2]], [CODE.indexOf('sum'), CODE.indexOf('sum') + 3]);
        await chord(p, 'd', CTRL); v = await val(p); assert.equal(v[1], CODE.indexOf('sum', CODE.indexOf('sum') + 1));
        const note = await js(p, `${frames} const t = $('.ovce-tip'); return t.hidden ? '' : t.textContent;`);
        assert.match(note, /^2 of 3\. A text area has one caret, so it moved to the next "sum"\. To change them all: Find \(Ctrl\+F\), then All\.$/);

        // Words: from the text and the language; ↓ and Enter take one.
        await js(p, 'a.setSelectionRange(a.value.indexOf("\\n\\n") + 1, a.value.indexOf("\\n\\n") + 1); return 1;');
        await type(p, 'to');
        assert.equal(await js(p, `${frames} return [...$('.ovce-hint').children].map((o) => o.textContent).join() + '|' + a.getAttribute('aria-activedescendant');`), `total|${await js(p, 'return $(".ovce-hint").firstChild.id;')}`);
        await press(p, 'Enter'); v = await val(p);
        assert.equal(v[0].slice(v[1] - 5, v[1] + 1), "total\n", `Enter takes the word, no new line: ${JSON.stringify([v[0].slice(v[1] - 30, v[1] + 30), v[1], v[2]])}`);
        await type(p, ' ret'); await press(p, 'Enter');
        v = await val(p); assert.equal(v[0].slice(v[1] - 12, v[1]), 'total return', 'a word of the language');

        // Undo past a reload: each pause is kept; after the page loads again Ctrl+Z goes back through them.
        await js(p, `a.focus(); a.select(); document.execCommand('insertText', false, 'one'); await new Promise((r) => setTimeout(r, 750)); document.execCommand('insertText', false, ' two'); await new Promise((r) => setTimeout(r, 750));
            for (const id of ['p', 'k']) { const t = document.getElementById(id); t.focus(); document.execCommand('insertText', false, 'secret words'); } await new Promise((r) => setTimeout(r, 750)); return 1;`);
        const kept = JSON.parse(await p.evaluate(`JSON.stringify(Object.keys(sessionStorage).sort())`));
        assert.deepEqual(kept, ['ov-code-undo::/:a'], 'kept for the code, never for data-private or a key');
        await p.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate(`document.querySelectorAll('.ovce').length`), 3));
        const after = [];
        await js(p, 'a.focus(); a.setSelectionRange(0, 0); return 1;');
        for (let i = 0; i < 3; i++) { await chord(p, 'z', CTRL); await new Promise((r) => setTimeout(r, 60)); after.push((await val(p))[0]); }
        assert.ok(after.includes('one two') && after.indexOf('one') > after.indexOf('one two'), `Ctrl+Z after the reload goes back through what was kept: ${JSON.stringify(after.map((x) => x.slice(0, 12)))}`);
        await chord(p, 'z', CTRL | SHIFT); await new Promise((r) => setTimeout(r, 60));
        assert.equal((await val(p))[0], after[after.length - 2], 'and Shift+Ctrl+Z forward again');
        // Kept per person: another person signed in drops what was kept, and theirs starts from the text as it stands.
        const other = JSON.parse(await js(p, `a.focus(); a.select(); document.execCommand('insertText', false, 'mine'); await new Promise((r) => setTimeout(r, 750)); const had = Object.keys(sessionStorage);
            window.OpenVibeNavbar = { viewer: () => ({ signedIn: true, id: 'u2' }) }; dispatchEvent(new Event('openvibe-viewer')); const now = Object.keys(sessionStorage);
            document.execCommand('insertText', false, 'theirs'); await new Promise((r) => setTimeout(r, 750)); return JSON.stringify([had, now, Object.keys(sessionStorage), JSON.parse(sessionStorage.getItem('ov-code-undo:u2:/:a')).list]);`));
        assert.deepEqual(other, [['ov-code-undo::/:a'], [], ['ov-code-undo:u2:/:a'], ['mine', 'minetheirs']], 'another person never reaches what the one before typed');

        // A private key typed in is never kept, and what was kept goes.
        await js(p, `a.focus(); document.execCommand('insertText', false, '-----BEGIN OPENSSH PRIVATE KEY-----'); await new Promise((r) => setTimeout(r, 750)); a.select(); document.execCommand('insertText', false, 'gone'); await new Promise((r) => setTimeout(r, 750)); return 1;`);
        assert.deepEqual(JSON.parse(await p.evaluate(`JSON.stringify(Object.keys(sessionStorage))`)), [], 'a key in the text: nothing kept, not even after it is taken out');
        // Text size: both layers take it. Full size: the window, Escape back, and the page under it never moved.
        const size = JSON.parse(await js(p, `const b = $('[data-ovce-size]'), was = getComputedStyle($('.ovce-lines')).fontSize; b.click(); ${frames} return JSON.stringify([was, getComputedStyle($('.ovce-lines')).fontSize, getComputedStyle(a).fontSize, b.getAttribute('aria-label')]);`));
        assert.deepEqual(size, ['14px', '16px', '16px', 'Text size, 16 px']);
        await js(p, `$('[data-ovce-size]').click(); $('[data-ovce-size]').click(); $('[data-ovce-size]').click(); return 1;`);
        const before = await js(p, `return document.getElementById('below').getBoundingClientRect().top;`);
        const big = JSON.parse(await js(p, `$('[data-ovce-full]').click(); ${frames} const r = box.getBoundingClientRect(); return JSON.stringify([r.left, r.top, r.width, r.height, document.activeElement === a, document.getElementById('below').getBoundingClientRect().top]);`));
        assert.deepEqual(big, [0, 0, 1280, 900, true, before], 'full size fills the window; the page under it keeps its place');
        await press(p, 'Escape');
        assert.equal(await js(p, `${frames} return [box.classList.contains('is-full'), document.getElementById('below').getBoundingClientRect().top, !!box.previousElementSibling && box.previousElementSibling.id].join();`), `false,${before},above`);

        // The map: every line in its colours at 1280; a press there scrolls the code.
        const map = JSON.parse(await js(p, `a.value = ${JSON.stringify(CODE)}; await new Promise((r) => setTimeout(r, 120)); const m = $('.ovce-map'), c = m.querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) ink++;
            const r = m.getBoundingClientRect(), b = $('.ovce-body'); m.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + 20, clientY: r.top + r.height * 0.6, pointerId: 1, bubbles: true })); return JSON.stringify({ hidden: m.hidden, ink, top: b.scrollTop, view: parseFloat($('.ovce-view').style.height) });`));
        assert.ok(!map.hidden && map.ink > 500 && map.top > 0 && map.view > 10, `the map draws and a press moves the code: ${JSON.stringify(map)}`);
        // Format for CSS, SQL and HTML, by our own printers: only when lint finds nothing, texts as written, the same twice.
        const FMT = [['css', "a:hover,b{color:red;background:url('x;y')}\n/* c */\n@media (max-width: 600px){.x{margin:0 auto}}", "a:hover, b {\n    color: red;\n    background: url('x;y');\n}\n\n/* c */\n@media (max-width: 600px) {\n    .x {\n        margin: 0 auto;\n    }\n}"],
            ['sql', "select a, count(*) from t left join u on u.id = t.u where x = 'a;b' and y in (select id from v) group by a; delete from t", "select a, count(*)\nfrom t\nleft join u on u.id = t.u\nwhere x = 'a;b'\n    and y in (\n        select id\n        from v)\ngroup by a;\n\ndelete\nfrom t"],
            ['html', '<ul><li>One</li><li>Two <b>bold</b>   words</li></ul><pre>  as\n written</pre>', '<ul>\n  <li>One</li>\n  <li>Two <b>bold</b> words</li>\n</ul>\n<pre>  as\n written</pre>'],
            ['css', 'a { color: red;', null]];
        const fmt = JSON.parse(await p.evaluate(`(async () => { const out = []; for (const [lang, v] of ${JSON.stringify(FMT.map((x) => x.slice(0, 2)))}) { const t = document.createElement('textarea'); t.dataset.ov = 'code'; t.dataset.lang = lang; t.value = v; document.body.appendChild(t); await OVCodeEdit.enhance(t);
            const ed = OVCodeEdit.of(t), button = !!t.closest('.ovce').querySelector('[data-ovce-format]'), did = ed.format(), once = t.value; ed.format(); out.push([button, did, once, t.value === once]); t.closest('.ovce').remove(); } return JSON.stringify(out); })()`));
        FMT.forEach(([lang, v, want], i) => assert.deepEqual(fmt[i], [true, !!want, want || v, true], `${lang} formats as said`));
        await p.close();

        // A phone: no map, no size button; a row of keys over the keyboard, at the bottom of the visual viewport, 44 px keys.
        const m = await h.openPage(browser, ctx, { width: 390, height: 700 });
        await m.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await m.evaluate(`document.querySelectorAll('.ovce').length`), 3));
        const phone = JSON.parse(await js(m, `a.value = 'ab\\n'; a.focus(); a.setSelectionRange(3, 3); ${frames} const k = document.querySelector('.ovce-keys'), r = k.getBoundingClientRect(), vv = visualViewport;
            return JSON.stringify({ map: $('.ovce-map').hidden, size: $('[data-ovce-size]').hidden, shown: !k.hidden, bottom: +Math.abs(r.bottom - (vv.offsetTop + vv.height)).toFixed(1), width: Math.round(r.width), small: [...k.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height < 44 || b.getBoundingClientRect().width < 44).length, wide: document.documentElement.scrollWidth });`));
        assert.deepEqual(phone, { map: true, size: true, shown: true, bottom: 0, width: 390, small: 0, wide: 390 });
        const tap = async (label) => { const at = JSON.parse(await m.evaluate(`JSON.stringify((() => { const b = [...document.querySelectorAll('.ovce-keys button')].find((x) => (x.getAttribute('aria-label') || x.textContent) === ${JSON.stringify(label)}); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })())`));
            for (const t of ['touchStart', 'touchEnd']) await m.send('Input.dispatchTouchEvent', { type: t, touchPoints: t === 'touchEnd' ? [] : [{ x: at[0], y: at[1] }] }); };
        await tap('Tab'); await tap('('); await tap('"');
        assert.deepEqual(await val(m), ['ab\n    ("")', 9, 9], 'the keys type with the same pairs and indent as a keyboard');
        await tap('Left'); await tap('Left'); await tap('Up'); await tap('Right');
        assert.deepEqual(JSON.parse(await m.evaluate(`JSON.stringify([document.activeElement.id, document.getElementById('a').selectionStart])`)), ['a', 3], 'the arrows move the caret, the focus stays');
        await tap('Undo');
        assert.equal((await val(m))[0], 'ab\n    ()', 'Undo takes the quotes back');
        // Zoomed in, the row still sits where the visible part ends, as wide as it, its keys as large on the screen.
        await m.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
        await m.evaluate(`window.scrollTo(0, 80), 1`);
        const zoom = JSON.parse(await m.evaluate(`new Promise((r) => setTimeout(() => requestAnimationFrame(() => { const k = document.querySelector('.ovce-keys').getBoundingClientRect(), vv = visualViewport; r(JSON.stringify({ s: vv.scale, bottom: +(k.bottom - (vv.offsetTop + vv.height)).toFixed(1), left: +(k.left - vv.offsetLeft).toFixed(1), width: +(k.width - vv.width).toFixed(1), key: +(document.querySelector('.ovce-keys button').getBoundingClientRect().height * vv.scale).toFixed(1) })); }), 300))`));
        assert.deepEqual(zoom, { s: 2, bottom: 0, left: 0, width: 0, key: 44 }, `zoomed in: ${JSON.stringify(zoom)}`);
        await m.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
        await m.evaluate(`document.getElementById('below').click(), document.activeElement.blur(), 1`);
        assert.equal(await m.evaluate(`new Promise((r) => setTimeout(() => r(document.querySelector('.ovce-keys').hidden), 50))`), true, 'the row goes with the focus');
        said.push(`find ${bar.count}, replace all in one step, Ctrl+D said, words, undo past a reload (not for private or key fields), size, full, map; phone keys at the visual viewport's bottom (zoom ${zoom.s}: ${zoom.bottom} px)`);
        await m.close();
        console.log(`ov-code-edit-tools-chrome: ${said.join('; ')}`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
