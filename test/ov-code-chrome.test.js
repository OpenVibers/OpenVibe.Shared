'use strict';
// ov-code in a real Chrome (ask 170): every colour reads on its ground (4.5:1, 3:1 for line numbers) in every built-in theme, nothing
// sticks out at 390 and 1280, notes stay in the window while long code scrolls, Copy gives the clean code (no notes, no removed
// lines, no prompts), wrap and show all work, a line has an address, and a plain pre > code.language-… that comes later is coloured.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-code-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const C = require('../ov-code');
const { BUILTIN_THEMES } = require('../builtin-themes');
const root = path.join(__dirname, '..');
const js = 'const a = `x ${b}`; // c\nold(); // [!-]\nnew_(/r/g, 1, this.a, null); // [!+]\nawait f("s\\n").then(() => new Map()); // [!error "f" One reason in quite a few words so that it has to wrap on a phone]\n' + 'const long = "' + 'word '.repeat(40) + '";\n' + 'x();\n'.repeat(20);
const body = C.block(js, 'js title="a/b.js" max=12 "Cap"') + C.block('$ npm test\nok\n$ git push', 'console') + C.block('<a href="x">&amp;</a>', 'html') + C.block('.a { color: #ff8800; --v: 1px }', 'css')
    + C.block('@d\ndef f(): return f"x"', 'python') + C.block('HTTP/1.1 200 OK\nA: b', 'http') + C.block('HTTP/1.1 500 No', 'http') + C.block('-a\n+b', 'diff') + `<p>In words ${C.inline('const x = 1', 'js')}.</p><div id="later"></div>`;
const page = (t) => { const v = BUILTIN_THEMES.find((x) => x.id === t); return `<!doctype html><html data-theme-mode="${v.mode}" style="${Object.entries(v.variables).map(([k, x]) => `${k}:${x}`).join(';').replace(/"/g, "'")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ov-code.css"><style>body{margin:0;padding:0 16px;background:var(--bg-primary);color:var(--text-primary)}</style></head><body>${body}<script src="/ov-code.js"></script></body></html>`; };
const server = http.createServer((q, r) => { const u = new URL(q.url, 'http://x'); const f = { '/ov-code.css': 'text/css', '/ov-code.js': 'text/javascript' }[u.pathname]; r.writeHead(200, { 'content-type': f || 'text/html; charset=utf-8' }); r.end(f ? fs.readFileSync(path.join(root, u.pathname.slice(1))) : page(u.searchParams.get('t') || 'vibe')); });
const READ = `JSON.stringify((() => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); const px = (c, over) => { cv.clearRect(0, 0, 1, 1); if (over) { cv.fillStyle = over; cv.fillRect(0, 0, 1, 1); } cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const css = (c) => 'rgb(' + c.join(',') + ')'; const out = [];
    for (const e of document.querySelectorAll('.ovcd [class^="tk-"], .ovcd-note, .ovcd-title b, .ovcd-title small, .ovcd-cap, .ovcd-btn, .ovcd-in [class^="tk-"]')) {
        const chain = []; for (let p = e; p; p = p.parentElement) chain.unshift(p); let g = null; for (const p of chain) { const b = getComputedStyle(p).backgroundColor; if (b !== 'rgba(0, 0, 0, 0)') g = css(px(b, g)); }
        out.push([e.className.slice(0, 20), Math.round(ratio(px(getComputedStyle(e).color, g), px(g)) * 100) / 100]);
    }
    return out; })())`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`, tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-code-')), browser = await h.launch({ tmpDir });
    try {
        const ctx = await browser.newContext(), p = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        let low = 99;
        for (const t of BUILTIN_THEMES) { await p.goto(`${base}?t=${t.id}`, { maxMs: 8000 }); for (const [k, r] of JSON.parse(await p.evaluate(READ))) { low = Math.min(low, r); assert.ok(r >= 4.5, `${t.id}: ${k} reads ${r}:1`); } }
        for (const width of [1280, 390]) {
            const q = await h.openPage(browser, ctx, { width, height: 900 }); await q.goto(base, { maxMs: 8000 });
            const got = JSON.parse(await q.evaluate(`JSON.stringify((() => { const f = document.querySelector('.ovcd'), pre = f.querySelector('.ovcd-pre'), n = f.querySelector('.ovcd-note'); pre.scrollLeft = 600; const r = n.getBoundingClientRect(); return { wide: document.documentElement.scrollWidth, scrolls: pre.scrollWidth > pre.clientWidth, note: [r.left >= 0, r.right <= innerWidth], tools: [...document.querySelectorAll('.ovcd-tools')].every((t) => !t.hidden), long: f.classList.contains('is-long'), h: pre.clientHeight, id: f.id }; })())`));
            assert.deepEqual([got.wide <= width, got.scrolls, got.note, got.tools, got.long, got.id], [true, true, [true, true], true, true, 'code-1'], `${width}: ${JSON.stringify(got)}`);
            assert.ok(got.h > 230 && got.h < 420, `${width}: about twelve lines show (${got.h})`);
            await q.evaluate(`window.copied = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { copied.push(t); return Promise.resolve(); } } }); document.querySelectorAll('[data-ovcd-copy]').forEach((b) => b.click()); 1`);
            const copied = JSON.parse(await q.evaluate('JSON.stringify(copied)'));
            assert.ok(copied[0].startsWith('const a = `x ${b}`; // c\nnew_(/r/g, 1, this.a, null);\nawait f("s\\n").then(() => new Map());\n') && !/old\(\)|\[!|One reason/.test(copied[0]), copied[0].slice(0, 200));
            assert.equal(copied[1], 'npm test\ngit push', 'a terminal gives its commands');
            await q.evaluate(`document.querySelector('[data-ovcd-wrap]').click(); document.querySelector('[data-ovcd-all]').click(); 1`);
            assert.deepEqual(JSON.parse(await q.evaluate(`JSON.stringify((() => { const p = document.querySelector('.ovcd-pre'); return [p.scrollWidth <= p.clientWidth, p.scrollHeight <= p.clientHeight + 1, !!document.querySelector('[data-ovcd-all]')]; })())`)), [true, true, false], `${width}: wrapped and whole`);
            await q.evaluate(`location.hash = '#code-1:L3-4'; 1`); await h.eventually(async () => assert.equal(await q.evaluate(`[...document.querySelectorAll('.is-here')].map((l) => l.dataset.n).join()`), '3,4'));
            await q.evaluate(`document.getElementById('later').innerHTML = '<pre><code class="language-js">let z = 1;</code></pre><pre><code class="language-nope">x</code></pre>'; 1`);
            await h.eventually(async () => assert.equal(await q.evaluate(`document.querySelectorAll('#later .ovcd .tk-k').length + ',' + document.querySelectorAll('#later > pre').length`), '1,1'));
            await q.close();
        }
        // A page with rules for every button, pre, code, figure and span keeps the frame as it is: the title, the buttons and their words on one
        // line (they stood 6 px lower on OpenVibe.Blog, whose buttons have a margin), the same height, the same words' size.
        const sizes = `JSON.stringify((() => { const mid = (e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; }; const f = document.querySelector('.ovcd'), hd = f.querySelector('.ovcd-head'); f.querySelector('.ovcd-more'); return { off: [...f.querySelectorAll('.ovcd-title b, .ovcd-btn, .ovcd-btn > *')].map((e) => Math.round((mid(e) - mid(hd)) * 10) / 10), head: hd.offsetHeight, btn: [...f.querySelectorAll('.ovcd-btn, .ovcd-more')].map((b) => [b.offsetHeight, getComputedStyle(b).fontSize].join()), line: f.querySelector('.ovcd-l').getBoundingClientRect().height, code: getComputedStyle(f.querySelector('.ovcd-pre > code')).fontSize, h: f.offsetHeight }; })())`;
        await p.goto(base, { maxMs: 8000 }); const own = JSON.parse(await p.evaluate(sizes));
        assert.ok(own.off.every((x) => Math.abs(x) <= 1), 'one line: ' + own.off);
        await p.evaluate(`document.head.insertAdjacentHTML('beforeend', '<style>button, .button { display: inline-block; margin-top: 10px; font: inherit; font-size: 18px; font-weight: 600; background: #1d4ed8; color: #fff; border: 2px solid red; border-radius: 8px; padding: 12px 20px; min-height: 52px; min-width: 90px; text-transform: uppercase; letter-spacing: 2px; box-shadow: 0 2px 9px #000; } pre { margin: 20px; padding: 20px; background: #333; border: 3px solid red; border-radius: 9px; font-size: 20px; } code { background: #444; padding: 4px 8px; border-radius: 4px; font-size: 20px; } pre code { font-size: 19px; line-height: 2; } figure { margin: 30px; } figcaption { text-align: center; }</style>'); 1`);
        const there = JSON.parse(await p.evaluate(sizes)); assert.deepEqual(there, own, 'a page\'s own rules change nothing in the frame');
        await p.close();
        console.log(`ov-code-chrome: every colour reads in ${BUILTIN_THEMES.length} themes (lowest ${low}:1), nothing sticks out at 390 and 1280, Copy is clean, lines have addresses, later code is coloured`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
