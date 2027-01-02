'use strict';
// ov-write in a real Chrome (WRITE_EDIT): a <textarea data-ov="write"> becomes a writing surface that the form kit loads, and the
// textarea keeps exactly what was typed. Headings are large, bold is bold, marks stand only on the caret's line, a fence wears
// ov-code's colours, [[icon:…]] is drawn, a :::block is framed; Enter goes on with a list, / opens the blocks (the basic ones and the
// registry's), the bar over a selection makes bold and asks Vibe only when the host gives it, paste puts a link over words and a
// spreadsheet as a table, undo is one history, textarea.value = x draws x. Every colour reads (4.5:1) in every built-in theme,
// nothing sticks out at 390 and 1280, and on a touch screen every target is 44 px. OV_SHOTS=<dir> keeps the pictures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-write-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const { BUILTIN_THEMES } = require('../builtin-themes');
const root = path.join(__dirname, '..');
const SOURCE = '# A post about **writing**\n\nSome *words* with a [link](https://openvibe.network/a/very/long/address) and ==these words== and `x = 1`{js}.\n\n'
    + '- one\n- two [[icon:star]]\n- [x] done\n\n> Said once.\n\n```js title="a.js"\nconst a = 1; // note\n```\n\n:::callout{tone="tip"}\nInside a block.\n:::\n\n| a | b |\n| --- | --- |\n| 1 | 2 |';
const BLOCKS = { blocks: [{ name: 'callout', title: 'Callout', icon: 'info', about: 'Words that stand out. More.', example: ':::callout{tone="tip"}\nWords that stand out.\n:::' }] };
const TYPES = { '.css': 'text/css', '.js': 'text/javascript' };
const FILES = new Set(['ov-write.js', 'ov-write.css', 'ov-forms.js', 'ov-forms.css', 'ov-code.js', 'ov-code.css', 'ov-glyphs.js', 'ov-glyphs.css', 'ov-fields.js', 'ov-fields.css']);
const vars = (t) => { const v = BUILTIN_THEMES.find((x) => x.id === t); return [v.mode, Object.entries(v.variables).map(([k, x]) => `${k}:${x}`).join(';').replace(/"/g, "'")]; };
const page = (t) => { const [mode, style] = vars(t); return `<!doctype html><html lang="en" data-theme-mode="${mode}" style="${style}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + '<link rel="stylesheet" href="/ov-glyphs.css"><style>body{margin:0;padding:24px 16px;background:var(--bg-primary);color:var(--text-primary);font:16px/1.5 system-ui,sans-serif}main{max-width:760px;margin:0 auto}label{display:block;margin:0 0 8px;font-weight:600}</style></head>'
    + `<body><main><form id="f"><label for="body">Post</label><textarea id="body" name="body" data-ov="write" data-blocks="/blocks" rows="14" placeholder="Write here">${SOURCE.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</textarea><label for="note" style="margin-top:16px">A note</label><textarea id="note" name="note" rows="2"></textarea></form></main>`
    + '<script src="/ov-glyphs.js" defer></script><script src="/ov-forms.js"></script></body></html>'; };
const server = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), f = u.pathname.slice(1);
    if (f === 'blocks') { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(BLOCKS)); return; }
    if (FILES.has(f)) { r.writeHead(200, { 'content-type': TYPES[path.extname(f)] }); r.end(fs.readFileSync(path.join(root, f))); return; }
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page(u.searchParams.get('t') || 'vibe'));
});
const ready = `document.querySelector('.ovwr .tk-k') && document.querySelector('.ovwr i[data-ov-icon="star"] svg') ? 1 : 0`;
// Each colour that the surface, the bar and the menu draw, on the ground it stands on.
const READ = `JSON.stringify((() => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const px = (c, over) => { cv.clearRect(0, 0, 1, 1); if (over) { cv.fillStyle = over; cv.fillRect(0, 0, 1, 1); } cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const css = (c) => 'rgb(' + c.join(',') + ')'; const out = [];
    for (const e of document.querySelectorAll('.ovwr-p, .ovwr-h1, .ovwr-at, .ovwr-q, .ovwr-bname, .ovwr-blk .ovwr-info, .ovwr-fence .ovwr-info, .ovwr-count, .ovwr-hint, .ovwr-l.is-here .ovwr-mk, .ovwr-hl, .ovwr-fence [class^="tk-"], .ovwr-words b, .ovwr-words small, .ovwr-tr:not(.is-sep) .ovwr-pipe')) {
        if (!e.getClientRects().length) continue;
        const chain = []; for (let p = e; p; p = p.parentElement) chain.unshift(p); let g = null; for (const p of chain) { const b = getComputedStyle(p).backgroundColor; if (b !== 'rgba(0, 0, 0, 0)') g = css(px(b, g)); }
        out.push([e.className.slice(0, 24) || e.tagName, Math.round(ratio(px(getComputedStyle(e).color, g), px(g)) * 100) / 100]);
    }
    return out; })())`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-write-')), browser = await h.launch({ tmpDir });
    const shots = process.env.OV_SHOTS;
    const shot = async (p, name) => { if (!shots) return; await new Promise((ok) => setTimeout(ok, 300)); fs.mkdirSync(shots, { recursive: true }); const { data } = await p.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(data, 'base64')); };
    const key = async (p, k, code, vk, mods = 0, text) => { for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type: type === 'keyDown' && text ? 'keyDown' : type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(type === 'keyDown' && text ? { text } : {}) }); };
    const type = (p, text) => p.send('Input.insertText', { text });
    const val = (p) => p.evaluate(`document.getElementById('body').value`);
    const caretEnd = (p) => p.evaluate(`(() => { const s = document.querySelector('.ovwr-surf'); s.focus(); const r = document.createRange(); r.selectNodeContents(s.lastElementChild); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return 1; })()`);
    try {
        const ctx = await browser.newContext();
        // Without script it is a text area that holds the words.
        const plain = await h.openPage(browser, ctx, { width: 390, height: 800, js: false }); await plain.goto(base, { maxMs: 8000 });
        assert.equal(await plain.evaluate(`document.querySelectorAll('textarea[name=body]').length + ':' + document.querySelectorAll('.ovwr').length`), '1:0');
        await plain.close();

        const p = await h.openPage(browser, ctx, { width: 1280, height: 900 }); await p.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate(ready), 1, 'drawn, with ov-code and the glyphs'), { timeout: 8000 });
        const look = JSON.parse(await p.evaluate(`JSON.stringify((() => { const q = (s) => document.querySelector(s), fs = (s) => parseFloat(getComputedStyle(q(s)).fontSize);
            const ta = q('#body'); return { same: ta.value === ${JSON.stringify(SOURCE)}, surf: q('.ovwr-surf').innerText.length > 0, hidden: ta.getBoundingClientRect().width <= 1, h1: fs('.ovwr-h1') / fs('.ovwr-p'),
                bold: +getComputedStyle(q('.ovwr-h1 strong')).fontWeight, marks: [...document.querySelectorAll('.ovwr-mk')].filter((m) => m.getClientRects().length).length,
                block: getComputedStyle(q('.ovwr-blk.is-start')).borderTopStyle, fence: q('.ovwr-fence .tk-k').textContent, lines: q('.ovwr-surf').children.length, count: q('.ovwr-count').textContent,
                label: document.getElementById(q('.ovwr-surf').getAttribute('aria-labelledby')).textContent }; })())`));
        assert.deepEqual(look, { ...look, same: true, surf: true, hidden: true, bold: 750, marks: 0, block: 'solid', fence: 'const', lines: SOURCE.split('\n').length, label: 'Post' }, JSON.stringify(look));
        assert.ok(look.h1 > 1.7, `a heading is large (${look.h1})`);
        assert.match(look.count, /^\d+ words · 1 min to read$/);
        // A plain text area beside it is ov-fields.js's (it grows); the writing one is not.
        await h.eventually(async () => assert.equal(await p.evaluate(`!!window.OVFields && !!document.getElementById('note').style.minHeight`), true), { timeout: 8000 });
        assert.equal(await p.evaluate(`document.getElementById('body').style.minHeight + '|' + document.querySelectorAll('.ovwr').length`), '|1');
        await shot(p, 'write-1280-dark');

        // Typing: the textarea has it, the caret's line shows its marks, Enter goes on with the list, an empty item ends it.
        await caretEnd(p);
        await key(p, 'Enter', 'Enter', 13, 0, '\r'); await key(p, 'Enter', 'Enter', 13, 0, '\r');
        await type(p, '- first **bold**');
        assert.ok((await val(p)).endsWith('| 1 | 2 |\n\n- first **bold**'), JSON.stringify((await val(p)).slice(-30)));
        assert.equal(await p.evaluate(`[...document.querySelectorAll('.ovwr-l.is-here .ovwr-mk')].filter((m) => m.getClientRects().length).map((m) => m.textContent).join('')`), '****', 'the caret line shows its marks');
        await key(p, 'Enter', 'Enter', 13, 0, '\r'); await type(p, 'second');
        assert.ok((await val(p)).endsWith('- first **bold**\n- second'));
        await key(p, 'Enter', 'Enter', 13, 0, '\r'); await key(p, 'Enter', 'Enter', 13, 0, '\r');
        assert.ok((await val(p)).endsWith('- second\n'), 'an empty item ends the list');
        // Undo is one history: back over the Enter, the words, and forward again.
        const before = await val(p);
        await key(p, 'z', 'KeyZ', 90, 2); await key(p, 'z', 'KeyZ', 90, 2);
        assert.ok((await val(p)).endsWith('- first **bold**\n- second'), 'undo');
        await key(p, 'z', 'KeyZ', 90, 2 | 8); await key(p, 'z', 'KeyZ', 90, 2 | 8);
        assert.equal(await val(p), before, 'redo');

        // / opens the blocks, with their pictures; the registry's come too; typing searches; Enter writes it.
        await type(p, '/');
        await h.eventually(async () => assert.ok(await p.evaluate(`document.querySelectorAll('.ovwr-menu .ovwr-opt').length`) >= 10));
        assert.equal(await p.evaluate(`document.querySelectorAll('.ovwr-menu .ovwr-pic i svg').length === document.querySelectorAll('.ovwr-menu .ovwr-opt').length`), true, 'each with its picture');
        await shot(p, 'write-slash-1280-dark');
        await type(p, 'call');
        assert.equal(await p.evaluate(`[...document.querySelectorAll('.ovwr-menu .ovwr-opt b')].map((b) => b.textContent).join()`), 'Callout');
        await key(p, 'Enter', 'Enter', 13, 0, '\r');
        assert.ok((await val(p)).endsWith('- second\n:::callout{tone="tip"}\nWords that stand out.\n:::'), JSON.stringify((await val(p)).slice(-60)));
        assert.equal(await p.evaluate(`String(getSelection())`), 'Words that stand out.', 'its words are chosen, to be written over');
        assert.equal(await p.evaluate(`!!document.querySelector('.ovwr-menu')`), false);
        await type(p, 'Mine');

        // The bar over a selection: no Vibe without the host's function; with it, Shorter and Correct.
        const pick = (words) => p.evaluate(`(() => { const s = document.querySelector('.ovwr-surf'); const w = document.createTreeWalker(s, 4); for (let t = w.nextNode(); t; t = w.nextNode()) { const i = t.data.indexOf(${JSON.stringify(words)}); if (i >= 0) { getSelection().setBaseAndExtent(t, i, t, i + ${words.length}); return 1; } } return 0; })()`);
        assert.equal(await pick('Said once'), 1);
        await h.eventually(async () => assert.equal(await p.evaluate(`(() => { const b = document.querySelector('.ovwr-bar'); return b && !b.hidden ? b.querySelectorAll('button').length : 0; })()`), 8));
        await shot(p, 'write-bar-1280-dark');
        await p.evaluate(`document.querySelector('.ovwr-bar [data-do="bold"]').click(); 1`);
        assert.ok((await val(p)).includes('> **Said once**.'), 'bold');
        await p.evaluate(`OVWrite.use(document.getElementById('body'), { ask: ({ text, how }) => Promise.resolve(how + ':' + text) }); 1`);
        await pick('Inside a block'); await h.eventually(async () => assert.equal(await p.evaluate(`document.querySelectorAll('.ovwr-bar:not([hidden]) button').length`), 10));
        await p.evaluate(`document.querySelector('.ovwr-bar [data-do="shorter"]').click(); 1`);
        await h.eventually(async () => assert.ok((await val(p)).includes('shorter:Inside a block.')));
        // Paste: a link over the chosen words; a spreadsheet's cells as a table.
        const paste = (text) => p.evaluate(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(text)}); document.querySelector('.ovwr-surf').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); return 1; })()`);
        await pick('Some'); await paste('https://openvibe.blog');
        assert.ok((await val(p)).includes('[Some](https://openvibe.blog) *words*'));
        await caretEnd(p); await paste('name\tcount\nbread\t2\n');
        assert.ok((await val(p)).endsWith('Mine\n:::\n\n| name | count |\n| --- | --- |\n| bread | 2 |\n'), JSON.stringify((await val(p)).slice(-60)));
        // The host sets the words: they are drawn, and the form sends them.
        // A block that opens and closes on its own line is a whole frame; what follows stands outside it.
        assert.equal(await p.evaluate(`(() => { const t = document.getElementById('body'), was = t.value; t.value = ':::divider{look="dots"}:::\\nAfter it.'; const got = [...document.querySelectorAll('.ovwr-surf > .ovwr-l')].map((l) => l.className.replace('ovwr-l ', '').replace(' is-here', '')).join('|'); t.value = was; return got; })()`), 'ovwr-blk is-start is-one|ovwr-p');
        assert.equal(await p.evaluate(`(() => { const t = document.getElementById('body'); t.value = '## New'; return document.querySelector('.ovwr-surf').firstElementChild.className.includes('ovwr-h2') && new FormData(document.getElementById('f')).get('body'); })()`), '## New');
        await key(p, 'z', 'KeyZ', 90, 2);
        assert.ok((await val(p)).endsWith('| bread | 2 |\n'), 'a host\'s change is a step of the same history');
        await p.close();

        // Every colour reads in every built-in theme.
        let low = 99; const dim = [];
        const q = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        for (const t of BUILTIN_THEMES) {
            await q.goto(`${base}?t=${t.id}`, { maxMs: 8000 });
            await h.eventually(async () => assert.equal(await q.evaluate(ready), 1), { timeout: 8000 });
            await caretEnd(q); await type(q, '\n**x**');
            const seen = JSON.parse(await q.evaluate(READ));
            await key(q, 'Enter', 'Enter', 13, 0, '\r'); await type(q, '/');
            await h.eventually(async () => assert.ok(await q.evaluate(`document.querySelectorAll('.ovwr-menu .ovwr-opt').length`) > 0));
            for (const [k, r] of seen.concat(JSON.parse(await q.evaluate(READ)))) { low = Math.min(low, r); if (r < 4.5) dim.push(`${t.id}: ${k} reads ${r}:1`); }
        }
        await q.close();
        assert.deepEqual(dim, [], dim.join('\n'));

        // 390 and 1280, dark and light: nothing sticks out, the bar and the menu stay in the window, 44 px on touch.
        for (const [width, theme] of [[390, 'vibe'], [390, 'daylight'], [1280, 'daylight']]) {
            const r = await h.openPage(browser, ctx, { width, height: 844 }); await r.goto(`${base}?t=${theme}`, { maxMs: 8000 });
            await h.eventually(async () => assert.equal(await r.evaluate(ready), 1), { timeout: 8000 });
            await shot(r, `write-${width}-${theme}`);
            await caretEnd(r); await type(r, '\n/');
            await h.eventually(async () => assert.ok(await r.evaluate(`document.querySelectorAll('.ovwr-menu .ovwr-opt').length`) > 0));
            await shot(r, `write-slash-${width}-${theme}`);
            const menu = JSON.parse(await r.evaluate(`JSON.stringify((() => { const m = document.querySelector('.ovwr-menu').getBoundingClientRect(), o = [...document.querySelectorAll('.ovwr-opt')].map((x) => x.getBoundingClientRect().height); return [m.left >= 0, m.right <= innerWidth, Math.min(...o)]; })())`));
            assert.deepEqual(menu.slice(0, 2), [true, true], `${width}: the menu is in the window`);
            assert.ok(menu[2] >= 44, `${width}: an option is ${menu[2]} px`);
            await key(r, 'Escape', 'Escape', 27);
            await r.evaluate(`(() => { const s = document.querySelector('.ovwr-surf'); const w = document.createTreeWalker(s.querySelector('.ovwr-q'), 4); let t = w.nextNode(); while (t && !t.data.includes('Said')) t = w.nextNode(); getSelection().setBaseAndExtent(t, 0, t, t.data.length); return 1; })()`);
            await h.eventually(async () => assert.ok(await r.evaluate(`!!document.querySelector('.ovwr-bar:not([hidden])')`)));
            await shot(r, `write-bar-${width}-${theme}`);
            const got = JSON.parse(await r.evaluate(`JSON.stringify((() => { const b = document.querySelector('.ovwr-bar').getBoundingClientRect(), btn = [...document.querySelectorAll('.ovwr-btn')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect());
                return { wide: document.documentElement.scrollWidth, bar: [b.left >= 0, b.right <= innerWidth, b.top >= 0], btn: Math.min(...btn.map((x) => Math.min(x.width, x.height))), coarse: matchMedia('(pointer: coarse)').matches }; })())`));
            assert.ok(got.wide <= width, `${width} ${theme}: ${got.wide} wide`);
            assert.deepEqual(got.bar, [true, true, true], `${width}: the bar is in the window`);
            assert.ok(got.btn >= (got.coarse ? 44 : 36), `${width}: a button is ${got.btn} px (${got.coarse ? 'touch' : 'mouse'})`);
            await r.close();
        }
        console.log(`ov-write-chrome: the textarea keeps what was typed, Markdown looks as it will, Enter, /, the bar, paste and undo work; every colour reads in ${BUILTIN_THEMES.length} themes (lowest ${low}:1); nothing sticks out at 390 and 1280`);
    } finally { await browser.close().catch((e) => console.error(`ov-write-chrome: closing Chrome: ${e.message}`)); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
