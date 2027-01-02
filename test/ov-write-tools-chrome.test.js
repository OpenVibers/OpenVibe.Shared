'use strict';
// ov-write's tools in a real Chrome (WRITE_EDIT, the second part): the real preview (data-preview answers { html }) beside the
// words from 1000 px and one at a time on a phone, with nothing of the host's HTML that could run; full size with nothing else
// on the screen; find and replace lit in place, one step of the history; the outline of the headings; pasted HTML as Markdown;
// a pasted picture through the host's upload with its progress in place (the form waits for it); the / menu's own glyphs; and on
// a touch screen the key row where the keyboard begins (visualViewport), whose keys keep the caret. Every new colour reads
// (4.5:1) in all built-in themes; nothing sticks out at 390 and 1280, dark and light; 44 px on touch. OV_SHOTS=<dir> keeps pictures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-write-tools-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const { BUILTIN_THEMES } = require('../builtin-themes');
const root = path.join(__dirname, '..');
const SOURCE = '# A post\n\nOne thing, then one more.\n\n## The middle\n\nSome words, and one.\n\n### A small part\n\n- one\n- two';
const TYPES = { '.css': 'text/css', '.js': 'text/javascript' };
const FILES = new Set(['ov-write.js', 'ov-write.css', 'ov-forms.js', 'ov-forms.css', 'ov-code.js', 'ov-code.css', 'ov-glyphs.js', 'ov-glyphs.css', 'ov-fields.js', 'ov-fields.css']);
const vars = (t) => { const v = BUILTIN_THEMES.find((x) => x.id === t); return [v.mode, Object.entries(v.variables).map(([k, x]) => `${k}:${x}`).join(';').replace(/"/g, "'")]; };
const page = (t) => { const [mode, style] = vars(t); return `<!doctype html><html lang="en" data-theme-mode="${mode}" style="${style}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + '<link rel="stylesheet" href="/ov-glyphs.css"><style>body{margin:0;padding:24px 16px;background:var(--bg-primary);color:var(--text-primary);font:16px/1.5 system-ui,sans-serif}main{max-width:1160px;margin:0 auto}label{display:block;margin:0 0 8px;font-weight:600}header{height:40px;margin-bottom:16px;background:var(--bg-secondary)}</style></head>'
    + `<body><header>A site</header><main><form id="f"><label for="body">Post</label><textarea id="body" name="body" data-ov="write" data-preview="/preview" rows="12">${SOURCE}</textarea></form><p style="height:1200px">Below.</p></main>`
    + '<script src="/ov-glyphs.js" defer></script><script src="/ov-forms.js"></script></body></html>'; };
// A small renderer standing for the host's: headings, lists, bold, and, asked for it, what a page must never run.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const render = (md) => md.split(/\n{2,}/).map((b) => {
    const x = esc(b).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'), m = /^(#{1,3}) (.*)/.exec(x);
    if (m) return `<h${m[1].length}>${m[2]}</h${m[1].length}>`;
    if (/^- /.test(x)) return `<ul>${x.split('\n').map((l) => `<li>${l.slice(2)}</li>`).join('')}</ul>`;
    return `<p>${x}</p>`;
}).join('') + (md.includes('HOSTILE') ? '<img src="/nothing" onerror="window.bad=1"><a href="javascript:window.bad=2" id="jl">x</a><a href="java&#9;script:window.bad=5" id="jt">y</a><script>window.bad=3</script><iframe srcdoc="<script>parent.bad=4</script>"></iframe>' : '');
let asked = 0;
const server = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x'), f = u.pathname.slice(1);
    if (f === 'preview' && q.method === 'POST') {
        let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => { asked += 1; r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ html: render(JSON.parse(body).markdown) })); });
        return;
    }
    if (FILES.has(f)) { r.writeHead(200, { 'content-type': TYPES[path.extname(f)] }); r.end(fs.readFileSync(path.join(root, f))); return; }
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(page(u.searchParams.get('t') || 'vibe'));
});
const ready = `document.querySelector('.ovwr-head i[data-ov-icon="search"] svg') ? 1 : 0`;
const j = async (p, expr) => JSON.parse(await p.evaluate(`JSON.stringify((() => { ${expr} })())`));
// The colours the tools draw, each on the ground it stands on (as ov-write-chrome.test.js reads them).
const READ = `const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const px = (c, over) => { cv.clearRect(0, 0, 1, 1); if (over) { cv.fillStyle = over; cv.fillRect(0, 0, 1, 1); } cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const css = (c) => 'rgb(' + c.join(',') + ')'; const out = [];
    for (const e of document.querySelectorAll('.ovwr-mode, .ovwr-fn, .ovwr-txt, .ovwr-in, .ovwr-vbody p, .ovwr-vbody h1, .ovwr-hint, .ovwr-oh')) {
        if (!e.getClientRects().length || !e.textContent.trim() && !e.value) continue;
        const chain = []; for (let p = e; p; p = p.parentElement) chain.unshift(p); let g = null; for (const p of chain) { const b = getComputedStyle(p).backgroundColor; if (b !== 'rgba(0, 0, 0, 0)') g = css(px(b, g)); }
        out.push([e.className.slice(0, 24) + (e.getAttribute('aria-pressed') === 'true' ? ' on' : ''), Math.round(ratio(px(getComputedStyle(e).color, g), px(g)) * 100) / 100]);
    }
    return out;`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-write-tools-')), browser = await h.launch({ tmpDir });
    const shots = process.env.OV_SHOTS;
    const shot = async (p, name) => { if (!shots) return; await new Promise((ok) => setTimeout(ok, 300)); fs.mkdirSync(shots, { recursive: true }); const { data } = await p.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(data, 'base64')); };
    const key = async (p, k, code, vk, mods = 0, text) => { for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(type === 'keyDown' && text ? { text } : {}) }); };
    const type = (p, text) => p.send('Input.insertText', { text });
    const val = (p) => p.evaluate(`document.getElementById('body').value`);
    const press = (p, sel) => p.evaluate(`(() => { document.querySelector(${JSON.stringify(sel)}).click(); return 1; })()`);
    const caretEnd = (p) => p.evaluate(`(() => { const s = document.querySelector('.ovwr-surf'); s.focus(); const r = document.createRange(); r.selectNodeContents(s.lastElementChild); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); return 1; })()`);
    const paste = (p, items) => p.evaluate(`(() => { const d = new DataTransfer(); for (const [k, v] of ${JSON.stringify(items)}) { if (k === 'file') d.items.add(new File([new Uint8Array(v[1])], v[0], { type: v[2] })); else d.setData(k, v); }
        document.querySelector('.ovwr-surf').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); return 1; })()`);
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 1280, height: 900 }); await p.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await p.evaluate(ready), 1, 'drawn, with its tools'), { timeout: 8000 });
        // The / menu: a small heading and a numbered list wear glyphs of their own.
        await caretEnd(p); await type(p, '\n/');
        await h.eventually(async () => assert.ok(await p.evaluate(`document.querySelectorAll('.ovwr-menu .ovwr-opt').length`) >= 9));
        assert.deepEqual(await j(p, `return ['Small heading', 'Numbered list'].map((w) => [...document.querySelectorAll('.ovwr-opt')].find((o) => o.querySelector('b').textContent === w).querySelector('i').dataset.ovIcon);`), ['heading-small', 'list-ordered']);
        assert.equal(await p.evaluate(`document.querySelector('.ovwr-opt i[data-ov-icon="heading-small"] svg path') ? 1 : 0`), 1, 'the small heading is drawn');
        await shot(p, 'tools-slash-1280-vibe');
        await key(p, 'Escape', 'Escape', 27); await key(p, 'Backspace', 'Backspace', 8); await key(p, 'Backspace', 'Backspace', 8);
        assert.equal(await val(p), SOURCE);

        // Side by side from 1000 px: the real preview beside the words, drawn again as they change; nothing of it runs.
        assert.deepEqual(await j(p, `return [...document.querySelectorAll('.ovwr-mode')].filter((b) => b.getClientRects().length).map((b) => b.textContent);`), ['Write', 'Side by side', 'Preview']);
        await press(p, '[data-mode="both"]');
        await h.eventually(async () => assert.equal(await p.evaluate(`(document.querySelector('.ovwr-vbody h2') || {}).textContent`), 'The middle'));
        const both = await j(p, `const s = document.querySelector('.ovwr-surf').getBoundingClientRect(), v = document.querySelector('.ovwr-view').getBoundingClientRect(); return { beside: v.left >= s.right - 1 && Math.abs(v.top - s.top) < 1, half: Math.abs(v.width - s.width) <= 2, wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth };`);
        assert.deepEqual(both, { beside: true, half: true, wide: true }, JSON.stringify(both));
        await shot(p, 'tools-both-1280-vibe');
        const was = asked;
        await caretEnd(p); await type(p, ' **three** HOSTILE');
        await h.eventually(async () => assert.equal(await p.evaluate(`(document.querySelector('.ovwr-vbody li:last-child strong') || {}).textContent`), 'three'));
        assert.ok(asked - was <= 2, `typing asks once it rests (${asked - was} asks)`);
        await new Promise((ok) => setTimeout(ok, 300));
        assert.deepEqual(await j(p, `const v = document.querySelector('.ovwr-vbody'); return [window.bad || 0, !!v.querySelector('script, [onerror], [srcdoc], a[href^="javascript"], #jt[href]'), v.querySelector('#jl').target];`), [0, false, '_blank']);

        // Full size: nothing else on the screen; Escape gives the page back where it was.
        await p.evaluate(`scrollTo(0, 60); 1`);
        await press(p, '[data-tool="full"]');
        const fl = await j(p, `const b = document.querySelector('.ovwr').getBoundingClientRect(), inside = [[5, 5], [640, 450], [1275, 895], [5, 895]].every(([x, y]) => document.elementFromPoint(x, y).closest('.ovwr'));
            return { box: [b.left, b.top, b.width, b.height], inside, lock: getComputedStyle(document.documentElement).overflow, beside: document.querySelector('.ovwr-view').getBoundingClientRect().left > 600, label: document.querySelector('[data-tool="full"]').getAttribute('aria-label') };`);
        assert.deepEqual(fl, { box: [0, 0, 1280, 900], inside: true, lock: 'hidden', beside: true, label: 'Leave full size' }, JSON.stringify(fl));
        await shot(p, 'tools-full-1280-vibe');
        await p.evaluate(`document.querySelector('.ovwr-surf').focus(); 1`); await key(p, 'Escape', 'Escape', 27);
        assert.deepEqual(await j(p, `return [document.querySelector('.ovwr.is-full') ? 1 : 0, scrollY, getComputedStyle(document.documentElement).overflow];`), [0, 60, 'visible']);
        await press(p, '[data-mode="write"]');
        assert.equal(await p.evaluate(`document.querySelector('.ovwr-view').hidden`), true);

        // Find and replace: Ctrl+F takes the chosen words; the places are lit where they stand; Replace all is one step of the history.
        const before = await val(p);
        await p.evaluate(`(() => { const w = document.createTreeWalker(document.querySelector('.ovwr-surf'), 4); for (let t = w.nextNode(); t; t = w.nextNode()) { const i = t.data.indexOf('one'); if (i >= 0) { getSelection().setBaseAndExtent(t, i, t, i + 3); return 1; } } })()`);
        await key(p, 'f', 'KeyF', 70, 2);
        const fd = await j(p, `return { open: !document.querySelector('.ovwr-findbar').hidden, q: document.activeElement.value, n: document.querySelector('.ovwr-fn').textContent, lit: CSS.highlights.get('ovwr-find').size, now: CSS.highlights.get('ovwr-find-now').size, word: String([...CSS.highlights.get('ovwr-find-now')][0]) };`);
        assert.deepEqual(fd, { open: true, q: 'one', n: '2 of 4', lit: 3, now: 1, word: 'one' }, JSON.stringify(fd));
        await key(p, 'Enter', 'Enter', 13, 0, '\r');
        assert.equal(await p.evaluate(`document.querySelector('.ovwr-fn').textContent`), '3 of 4');
        await shot(p, 'tools-find-1280-vibe');
        await p.evaluate(`(() => { const r = document.querySelectorAll('.ovwr-in')[1]; r.focus(); r.value = '1'; return 1; })()`);
        await press(p, '[data-tool="one"]');
        assert.equal(await val(p), before.replace('and one', 'and 1'));
        assert.equal(await p.evaluate(`document.querySelector('.ovwr-fn').textContent`), '3 of 3', 'on to the next');
        await press(p, '[data-tool="every"]');
        assert.equal(await val(p), before.replace(/one/gi, '1'));
        assert.equal(await p.evaluate(`document.querySelector('.ovwr-fn').textContent + '|' + document.activeElement.className`), 'None|ovwr-in ovwr-r', 'the caret stays in the find field');
        await key(p, 'Escape', 'Escape', 27);
        await key(p, 'z', 'KeyZ', 90, 2);
        assert.equal(await val(p), before.replace('and one', 'and 1'), 'Replace all goes back in one step');
        await key(p, 'z', 'KeyZ', 90, 2);
        assert.equal(await val(p), before);

        // The outline: every heading, at its depth; a press puts the caret on it.
        await press(p, '[data-tool="outline"]');
        assert.deepEqual(await j(p, `return [...document.querySelectorAll('.ovwr-outline .ovwr-oh')].map((b) => b.className.split(' ').pop() + ':' + b.textContent);`), ['is-l1:A post', 'is-l2:The middle', 'is-l3:A small part']);
        await shot(p, 'tools-outline-1280-vibe');
        await press(p, '.ovwr-oh.is-l2');
        assert.deepEqual(await j(p, `return [!!document.querySelector('.ovwr-outline'), document.querySelector('.ovwr-l.is-here').textContent];`), [false, '## The middle']);

        // Pasted HTML is the Markdown that writes it; a document's bold-by-style too.
        await caretEnd(p); await key(p, 'Enter', 'Enter', 13, 0, '\r'); await key(p, 'Enter', 'Enter', 13, 0, '\r');
        const at = (await val(p)).length;
        await paste(p, [['text/plain', 'Title Some bold'], ['text/html', '<meta charset="utf-8"><h2>Title</h2><p>Some <b>bold</b>, <em>slanted</em> and <a href="https://openvibe.blog/a">a link</a>, 2*3</p>'
            + '<ul><li>one</li><li>two<ul><li>deep</li></ul></li></ul><ol start="3"><li>third</li></ol><blockquote><p>Said.</p></blockquote><pre><code class="language-js">const a = 1;</code></pre>'
            + '<table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table><b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:700">Docs</span> words</p></b><img src="javascript:alert(1)" alt="no">']]);
        assert.equal((await val(p)).slice(at), '## Title\n\nSome **bold**, *slanted* and [a link](https://openvibe.blog/a), 2\\*3\n\n- one\n- two\n  - deep\n\n3. third\n\n> Said.\n\n```js\nconst a = 1;\n```\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n**Docs** words');

        // A picture pasted without the host's upload goes nowhere; with it, it stands at once, fills as it goes, and the form waits.
        await caretEnd(p); await key(p, 'Enter', 'Enter', 13, 0, '\r'); await key(p, 'Enter', 'Enter', 13, 0, '\r');
        const at2 = (await val(p)).length;
        await paste(p, [['file', ['shot.png', [137, 80, 78, 71], 'image/png']]]);
        assert.equal((await val(p)).length, at2, 'no upload, no picture');
        await p.evaluate(`OVWrite.use(document.getElementById('body'), { upload: (file, { onProgress }) => new Promise((ok) => { window.sent = ok; onProgress({ uploadedBytes: file.size / 2 }); }) }); 1`);
        await paste(p, [['file', ['shot.png', [137, 80, 78, 71], 'image/png']], ['text/plain', 'x']]);
        assert.equal((await val(p)).slice(at2), '![shot.png](uploading:1)');
        const up = await j(p, `const e = document.querySelector('.ovwr-a.is-up'); return [!!e, e && getComputedStyle(e).getPropertyValue('--p'), document.getElementById('body').validity.valid, document.querySelector('.ovwr-hint').textContent, !!(e && e.querySelector('i[data-ov-icon="upload"]'))];`);
        assert.deepEqual(up, [true, '0.5', false, 'Sending shot.png: 50 %', true], JSON.stringify(up));
        await type(p, ' after');
        await p.evaluate(`window.sent({ url: '/files/a shot.png' }); 1`);
        await h.eventually(async () => assert.equal((await val(p)).slice(at2), '![shot.png](/files/a%20shot.png) after'));
        assert.deepEqual(await j(p, `return [document.getElementById('body').validity.valid, !!document.querySelector('.ovwr-a.is-up'), document.querySelector('.ovwr-hint').textContent];`), [true, false, 'Type / for blocks']);
        await type(p, '!');
        assert.ok((await val(p)).endsWith(' after!'), 'the caret stayed where it was written');
        await p.close();

        // Every new colour reads in every built-in theme (the tools, find, the preview, the outline).
        const q = await h.openPage(browser, ctx, { width: 1280, height: 900 }); await q.goto(base, { maxMs: 8000 });
        await h.eventually(async () => assert.equal(await q.evaluate(ready), 1), { timeout: 8000 });
        await press(q, '[data-mode="both"]'); await h.eventually(async () => assert.ok(await q.evaluate(`!!document.querySelector('.ovwr-vbody h1')`)));
        await caretEnd(q); await key(q, 'f', 'KeyF', 70, 2); await type(q, 'one'); await press(q, '[data-tool="outline"]');
        // Themes change in place here: nothing may be caught half way through a transition.
        await q.evaluate(`document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '*, *::before, *::after { transition: none !important; animation: none !important; }' })) && 1`);
        let low = 99; const dim = [];
        for (const t of BUILTIN_THEMES) {
            const [mode, style] = vars(t.id);
            await q.evaluate(`(() => { const d = document.documentElement; d.setAttribute('style', ${JSON.stringify(style.replace(/'/g, '"'))}); d.dataset.themeMode = ${JSON.stringify(mode)}; return 1; })()`);
            for (const [k, r] of await j(q, READ)) { low = Math.min(low, r); if (r < 4.5) dim.push(`${t.id}: ${k} reads ${r}:1`); }
        }
        await q.close();
        assert.deepEqual(dim, [], dim.join('\n'));

        // 390 and 1280, dark and light: one view at a time on a phone; the key row where the keyboard begins; 44 px on touch.
        for (const [width, theme] of [[390, 'vibe'], [390, 'daylight'], [1280, 'daylight']]) {
            const r = await h.openPage(browser, ctx, { width, height: 844 }); await r.goto(`${base}?t=${theme}`, { maxMs: 8000 });
            await h.eventually(async () => assert.equal(await r.evaluate(ready), 1), { timeout: 8000 });
            const modes = await j(r, `return [...document.querySelectorAll('.ovwr-mode')].filter((b) => b.getClientRects().length).map((b) => b.textContent);`);
            assert.deepEqual(modes, width < 1000 ? ['Write', 'Preview'] : ['Write', 'Side by side', 'Preview'], `${width}: ${modes}`);
            await shot(r, `tools-${width}-${theme}`);
            await press(r, '[data-mode="view"]');
            await h.eventually(async () => assert.ok(await r.evaluate(`!!document.querySelector('.ovwr-vbody h1')`)));
            assert.deepEqual(await j(r, `return [document.querySelector('.ovwr-surf').getClientRects().length, document.querySelector('.ovwr-view').getClientRects().length];`), [0, 1], 'one view at a time');
            await shot(r, `tools-preview-${width}-${theme}`);
            await press(r, '[data-mode="write"]');
            if (width < 1000) {
                // The keyboard takes the lower 344 px: the row stands on it, and a tap on a key keeps the caret in the words.
                await caretEnd(r);
                await r.evaluate(`(() => { Object.defineProperty(visualViewport, 'height', { configurable: true, get: () => 500 }); visualViewport.dispatchEvent(new Event('resize')); return 1; })()`);
                const row = await j(r, `const k = document.querySelector('.ovwr-keys'), b = k.getBoundingClientRect(), s = getSelection().getRangeAt(0).getBoundingClientRect(); return { shown: !k.hidden, bottom: Math.round(b.bottom), left: b.left, right: Math.round(b.right), btn: Math.min(...[...k.querySelectorAll('button')].map((x) => Math.min(x.offsetWidth, x.offsetHeight))), caret: s.bottom <= b.top };`);
                assert.deepEqual(row, { shown: true, bottom: 500, left: 0, right: width, btn: 44, caret: true }, JSON.stringify(row));
                await shot(r, `tools-keys-${width}-${theme}`);
                const bold = await j(r, `const b = document.querySelector('.ovwr-keys [data-key="bold"]').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2];`);
                for (const t of ['touchStart', 'touchEnd']) await r.send('Input.dispatchTouchEvent', { type: t, touchPoints: t === 'touchEnd' ? [] : [{ x: bold[0], y: bold[1] }] });
                await h.eventually(async () => assert.ok((await val(r)).endsWith('- two****')));
                assert.equal(await r.evaluate(`document.activeElement.className`), 'ovwr-surf', 'the key kept the caret');
                await type(r, 'x');
                assert.ok((await val(r)).endsWith('- two**x**'), 'written between the marks');
                await r.evaluate(`document.querySelector('.ovwr-keys [data-key="done"]').click(); 1`);
                assert.equal(await r.evaluate(`document.querySelector('.ovwr-keys').hidden`), true, 'no row without the keyboard');
            }
            await press(r, '[data-tool="find"]');
            await shot(r, `tools-find-${width}-${theme}`);
            const got = await j(r, `const touch = matchMedia('(pointer: coarse)').matches, t = [...document.querySelectorAll('.ovwr-head button, .ovwr-findbar button, .ovwr-findbar input')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect());
                return { wide: document.documentElement.scrollWidth, inside: t.every((b) => b.left >= 0 && b.right <= innerWidth), small: Math.min(...t.map((b) => b.height)), touch };`);
            assert.ok(got.wide <= width, `${width} ${theme}: ${got.wide} wide`);
            assert.equal(got.inside, true, `${width}: the tools are in the window`);
            assert.ok(got.small >= (got.touch ? 44 : 32), `${width}: a target is ${got.small} px`);
            await r.close();
        }
        console.log(`ov-write-tools-chrome: the preview beside the words and one at a time on a phone, full size, find and replace, the outline, HTML and pictures pasted, the key row; every new colour reads in ${BUILTIN_THEMES.length} themes (lowest ${low}:1); nothing sticks out at 390 and 1280`);
    } finally { await browser.close().catch((e) => console.error(`ov-write-tools-chrome: closing Chrome: ${e.message}`)); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
