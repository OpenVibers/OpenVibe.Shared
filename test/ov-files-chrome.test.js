'use strict';
// OVFiles in real Chrome (ask 166): the demo page (docs/files-demo.html, every kind drawn on the server) at 390 and 1280,
// dark and light. The table sorts, filters by a bar and by a top value, searches, copies CSV with formula cells made
// harmless, lights a row by its link, has a sticky head on a computer and rows as cards on a phone; the tree searches
// open the way to a hit and a path copies; the full size view closes with Esc, a press outside and Back. Nothing sticks
// out sideways, every target is 44 px, text is 12 px or more with 4.5:1 contrast, motion Off has no animation, and the
// page reads without script. OV_FILES_SHOTS=<dir> keeps a screenshot of each width and mode.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-files-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const file = path.join(ROOT, path.normalize(decodeURIComponent(u.pathname)));
    const ok = file.startsWith(ROOT + path.sep) && !file.includes(`${path.sep}node_modules${path.sep}`) && fs.existsSync(file) && fs.statSync(file).isFile();
    if (!ok) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    return res.end(fs.readFileSync(file));
});

// In the page: contrast of an element's text against what is behind it, layers of colour blended.
const READ = `(() => {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1); };
  const behind = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } } let out = [255, 255, 255, 1]; for (let i = layers.length - 1; i >= 0; i--) out = over(layers[i], out); return out; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  window.__contrast = (el) => { const bg = behind(el); const fg = over(rgba(getComputedStyle(el).color), bg); const a = lum(fg), b = lum(bg); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  window.__visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && !el.closest('[hidden], .ovfv-sr, [data-far], .ovfv-card .ovfv-body [aria-hidden]'); };
  window.__copied = null;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
  return 1;
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-files-'));
    const browser = await h.launch({ tmpDir });
    const shots = process.env.OV_FILES_SHOTS || '';
    const seen = [];
    try {
        for (const [width, mode] of [[390, 'dark'], [1280, 'light'], [390, 'light'], [1280, 'dark']]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            await p.goto(`${base}/docs/files-demo.html?mode=${mode}`, { maxMs: 10000 });
            await h.eventually(async () => assert.ok(await p.evaluate("!!window.OVFiles && !document.querySelector('.ovfv-full[hidden]')")), { timeout: 6000 });
            await p.evaluate(READ);
            const short = await p.evaluate(`[...document.querySelectorAll('.ovfv-tree .ovfv-tools')].filter(__visible).filter((t) => { const f = t.querySelector('.ovfv-find'); return f && !t.querySelector('.ovfv-hits').textContent && Math.abs(f.getBoundingClientRect().right - t.getBoundingClientRect().right) > 1; }).length`);
            assert.strictEqual(short, 0, `${width} ${mode}: a tree's search reaches the card's edge while nothing was counted`);
            // A site's own rules for every button and for a heading in a post (OpenVibe.Blog's): a card's head stays in line.
            const head = () => p.evaluate(`[...document.querySelectorAll('.ovfv-card .ovfv-head, .ovfv-line')].filter(__visible).map((x) => [...x.children].filter(__visible).map((c) => Math.round(c.getBoundingClientRect().top - x.getBoundingClientRect().top)).join(',')).join('|')`);
            const own = await head();
            const cells = () => p.evaluate(`[...document.querySelectorAll('.ovfv-md td, .ovfv-md th')].map((c) => getComputedStyle(c).paddingLeft).join()`);
            const ownCells = await cells();
            await p.evaluate(`document.head.insertAdjacentHTML('beforeend', '<style id="site">button, .button { margin-top: 10px; } body.site.site:not(#x) :is(h2, h3, h4) { margin: 28px 0 9px; } .site.site td:first-child, .site.site th:first-child { padding-left: 0; }</style>'); document.body.classList.add('site')`);
            assert.strictEqual(await head(), own, `${width} ${mode}: a site's margins never move a card's icon, name or buttons`);
            assert.strictEqual(await cells(), ownCells, `${width} ${mode}: a report's table keeps its room beside its lines`);
            await p.evaluate("document.getElementById('site').remove()");
            const at = `${width} ${mode}`;

            // The whole page: nothing sideways, targets, text size, contrast.
            const page = await p.evaluate(`(() => {
              const de = document.documentElement;
              const cards = [...document.querySelectorAll('.ovfv, .ovfv-chip, .ovfv-line')];
              const small = [], weak = [], tiny = [];
              for (const c of cards) for (const el of [c, ...c.querySelectorAll('*')]) {
                // The video and sound players inside a card are player.js's and ov-audio.js's, checked by their own tests.
                if (!__visible(el) || el.closest('.ov-player, .ov-audio, [class^="ov-player"]')) continue;
                const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
                if (own && parseFloat(getComputedStyle(el).fontSize) < 12) small.push(el.className || el.tagName);
                if (own && !el.closest('svg, .ovfv-dlines li[data-t], .ovfv-hunk') && __contrast(el) < 4.5) weak.push((el.className || el.tagName) + ' ' + __contrast(el).toFixed(2));
                const target = el.matches('button, input, summary, .ovfv-btn, .ovfv-rn a, .ovfv-ln, .ovfv-toc a');
                if (target && !el.closest('.ovfv-card .ovfv-body')) { const r = el.getBoundingClientRect(); if (r.height < 43.5 || r.width < 43.5) tiny.push((el.className || el.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
              }
              return { sw: de.scrollWidth, vw: de.clientWidth, small: [...new Set(small)], weak: [...new Set(weak)].slice(0, 8), tiny: [...new Set(tiny)].slice(0, 8) };
            })()`);
            assert.ok(page.sw <= page.vw, `${at}: nothing sticks out sideways (${page.sw} > ${page.vw})`);
            assert.deepStrictEqual(page.small, [], `${at}: text is 12 px or more`);
            assert.deepStrictEqual(page.weak, [], `${at}: text has 4.5:1 contrast`);
            if (width === 390) assert.deepStrictEqual(page.tiny, [], `${at}: every target is 44 px on a phone`);

            // The table, open: rows as cards on a phone, a sticky head on a computer.
            const shape = await p.evaluate(`(() => { const c = document.getElementById('open-table'); const tr = c.querySelector('tbody tr:not([hidden])'); const th = c.querySelector('thead th[data-col]');
              return { tr: getComputedStyle(tr).display, th: getComputedStyle(th).position, label: getComputedStyle(tr.querySelector('td'), '::before').content }; })()`);
            if (width === 390) assert.deepStrictEqual([shape.tr, shape.label], ['block', '"account"'], `${at}: rows become cards, each value named`);
            else assert.deepStrictEqual([shape.tr, shape.th], ['table-row', 'sticky'], `${at}: a table with a sticky head`);

            // Sort up by amount from the column's menu.
            const rowsOf = `[...document.querySelectorAll('#open-table tbody tr:not([hidden])')].map((tr) => tr.querySelector('td:nth-of-type(3)').textContent)`;
            const num = (xs) => xs.map((x) => Number(x.replace(/,/g, '')));
            await p.evaluate("document.querySelectorAll('#open-table .ovfv-colhead')[2].click(), 1");
            const menu = await p.evaluate(`(() => { const m = document.querySelector('#open-table .ovfv-colmenu'); return { open: !m.hidden, bins: m.querySelectorAll('[data-bin]').length, r: m.getBoundingClientRect().right, anim: getComputedStyle(m).animationName }; })()`);
            assert.ok(menu.open && menu.bins >= 3 && menu.bins <= 7, `${at}: the column menu shows its shape (${JSON.stringify(menu)})`);
            assert.ok(menu.r <= width, `${at}: the menu stays on the screen`);
            await p.evaluate("document.querySelector('#open-table [data-sort=\"1\"]').click(), 1");
            const up = num(await p.evaluate(rowsOf));
            assert.deepStrictEqual(up, up.slice().sort((a, b) => a - b), `${at}: sorted up`);
            const before = up.length;
            // A bar filters to its range; removing the filter brings the rows back.
            await p.evaluate("document.querySelectorAll('#open-table .ovfv-colhead')[2].click(), document.querySelector('#open-table [data-bin]').click(), 1");
            const bin = await p.evaluate(`({ rows: ${rowsOf}, pills: [...document.querySelectorAll('#open-table [data-unfilter]')].map((b) => b.textContent), count: document.querySelector('#open-table .ovfv-count').textContent })`);
            assert.ok(bin.rows.length > 0 && bin.rows.length < before, `${at}: a bar filters (${bin.rows.length} of ${before})`);
            assert.deepStrictEqual(bin.pills.length, 2, `${at}: the filter shows as a pill beside the author's`);
            assert.ok(/ of 40 rows$|of \d+ rows$/.test(bin.count), bin.count);
            await p.evaluate("document.querySelectorAll('#open-table [data-unfilter]')[1].click(), 1");
            assert.strictEqual((await p.evaluate(rowsOf)).length, before, `${at}: the bar's filter comes off`);
            // A top value filters; search narrows; copy CSV is of what shows, formula cells quoted.
            await p.evaluate("document.querySelectorAll('#open-table [data-unfilter]')[0].click(), document.querySelectorAll('#open-table .ovfv-colhead')[1].click(), document.querySelector('#open-table [data-top=\"safe\"]').click(), 1");
            const safe = await p.evaluate("[...document.querySelectorAll('#open-table tbody tr:not([hidden])')].map((tr) => tr.querySelector('td:nth-of-type(2)').textContent)");
            assert.ok(safe.length > 0 && safe.every((s) => s === 'safe'), `${at}: a top value filters`);
            await p.evaluate("(() => { const s = document.querySelector('#open-table .ovfv-search'); s.value = 'user007'; s.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#open-table [data-copy=\"csv\"]').click(); return 1; })()");
            const csv = await h.eventually(async () => { const c = await p.evaluate('window.__copied'); assert.ok(c); return c; });
            assert.strictEqual(csv, 'account,status,amount,seen,note\r\nuser007,safe,' + csv.split('\r\n')[1].split(',').slice(2, 4).join(',') + ',"\'=HYPERLINK(""https://evil.example"",""press"")"\r\n', `${at}: the copy is harmless (${JSON.stringify(csv)})`);
            await h.eventually(async () => assert.strictEqual(await p.evaluate("document.querySelector('#open-table .ovfv-status').textContent"), '1 row copied as CSV.'));
            // The row's link lights it and is copied.
            await p.evaluate("document.querySelector('#open-table tr[data-row=\"7\"] .ovfv-rn a').click(), 1");
            const lit = await p.evaluate("({ hash: location.hash, lit: [...document.querySelectorAll('#open-table tr[data-lit]')].map((t) => t.dataset.row), copied: window.__copied })");
            assert.deepStrictEqual([lit.hash, lit.lit], ['#open-table:R7', ['7']], `${at}: a row's link lights it`);
            assert.ok(lit.copied.startsWith(base + '/docs/files-demo.html') && lit.copied.endsWith('#open-table:R7'), lit.copied);

            // The tree: search opens the way to a hit; a key's path copies.
            const tree = await p.evaluate(`(() => { const c = document.getElementById('med_config02'); const s = c.querySelector('.ovfv-search');
              s.value = 'perMinute'; s.dispatchEvent(new Event('input', { bubbles: true }));
              const hit = c.querySelector('[data-hit]'); const closed = []; for (let d = hit && hit.closest('details'); d; d = d.parentElement.closest('details')) if (!d.open) closed.push(d.dataset.path);
              const out = { hits: c.querySelector('.ovfv-hits').textContent, path: hit && hit.dataset.path, closed };
              c.querySelector('[data-path="/people/2/name"]').click(); c.querySelector('[data-copy="path"]').click();
              out.bar = c.querySelector('.ovfv-path').textContent; return out; })()`);
            assert.deepStrictEqual([tree.hits, tree.path, tree.closed], ['1 match', '/limits/rate/perMinute', []], `${at}: search opens the way (${JSON.stringify(tree)})`);
            assert.strictEqual(tree.bar, '/people/2/name');
            await h.eventually(async () => assert.strictEqual(await p.evaluate('window.__copied'), '/people/2/name'));

            // Full size: Esc, a press outside (where there is an outside) and Back close it.
            const openFull = async () => {
                await p.evaluate("document.querySelector('#med_affected01 .ovfv-full').click(), 1");
                await h.eventually(async () => assert.ok(await p.evaluate("!!document.querySelector('dialog.ovfv-dialog[open]')"), `${at}: full size opens`));
            };
            const closed = async (how) => h.eventually(async () => assert.ok(await p.evaluate("!document.querySelector('dialog.ovfv-dialog')"), `${at}: ${how} closes full size`));
            await openFull();
            const full = await p.evaluate(`(() => { const d = document.querySelector('dialog.ovfv-dialog'); const r = d.getBoundingClientRect();
              return { rows: d.querySelectorAll('tbody tr').length, far: d.querySelectorAll('[data-far]').length, tools: !d.querySelector('.ovfv-tools').hidden && getComputedStyle(d.querySelector('.ovfv-tools')).display !== 'none', w: r.width, right: r.right, state: history.state }; })()`);
            assert.ok(full.rows === 60 && full.far === 0 && full.tools, `${at}: full size has every row and the tools (${JSON.stringify(full)})`);
            assert.ok(full.right <= width && full.state && full.state.ovfvFull, `${at}: it fits, and Back is taken`);
            if (shots) await new Promise((r) => setTimeout(r, 400));
            if (shots) fs.writeFileSync(path.join(shots, `full-${width}-${mode}.png`), Buffer.from((await p.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
            await closed('Esc');
            await h.eventually(async () => assert.ok(!(await p.evaluate('history.state && history.state.ovfvFull')), `${at}: Esc gives Back its page again`));
            // A card that shows the first rows says of how many, and "Show all" opens the large view with every one.
            const some = await p.evaluate(`(() => { const rows = Array.from({ length: 30 }, (x, i) => ['v' + i, i % 2 ? 'affected' : 'fine']);
              const box = document.createElement('div'); box.innerHTML = OVFiles.draw({ v: 1, kind: 'table', name: 'few.csv', table: { sheets: [{ total: 30, columns: [{ name: 'name' }, { name: 'status' }], rows }] } }, { where: 'status=affected', rows: 4, anchor: 'few' });
              document.querySelector('main, body').appendChild(box); OVFiles.enhance(box); const out = { count: box.querySelector('p.ovfv-count').textContent, all: box.querySelector('[data-all]').textContent };
              box.querySelector('[data-all]').click(); const d = document.querySelector('dialog.ovfv-dialog'); out.full = d.querySelectorAll('tbody tr:not([hidden])').length; out.button = d.querySelector('[data-all]').hidden; d.querySelector('[data-close]').click(); return out; })()`);
            assert.deepStrictEqual(some, { count: '4 of 15 rows', all: 'Show all 15', full: 15, button: true }, at);
            await closed('its button');
            if (width > 560) {
                await openFull();
                for (const type of ['mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: 4, y: 4, button: 'left', clickCount: 1 });
                await closed('a press outside');
            }
            await openFull();
            await p.evaluate('history.back(), 1');
            await closed('Back');
            assert.ok(await p.evaluate("document.activeElement === document.querySelector('#med_affected01 .ovfv-full')"), `${at}: focus returns to the button`);

            // Motion Off: the menu has no animation.
            await p.evaluate("document.documentElement.setAttribute('data-ov-motion', 'off'), document.querySelectorAll('#open-table .ovfv-colhead')[0].click(), 1");
            assert.strictEqual(await p.evaluate("getComputedStyle(document.querySelector('#open-table .ovfv-colmenu')).animationName"), 'none', `${at}: motion Off`);
            await p.evaluate("document.documentElement.removeAttribute('data-ov-motion'), document.querySelector('#open-table .ovfv-colmenu [data-close]').click(), window.scrollTo(0, 0), 1");

            if (shots) {
                const H = await p.evaluate('document.documentElement.scrollHeight');
                const shot = await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: Math.min(H, 9000), scale: 1 } });
                fs.writeFileSync(path.join(shots, `demo-${width}-${mode}.png`), Buffer.from(shot.data, 'base64'));
            }
            seen.push(at);
            await p.close();
        }

        // Without script: every kind reads, the controls that need script stay hidden, the cited row is lit.
        const n = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900, js: false });
        await n.goto(`${base}/docs/files-demo.html`, { maxMs: 10000 });
        const plain = await n.evaluate(`(() => ({ sw: document.documentElement.scrollWidth, text: document.body.innerText,
            tools: [...document.querySelectorAll('[data-ovfv-js]')].filter((e) => getComputedStyle(e).display !== 'none').length,
            lit: getComputedStyle(document.querySelector('#med_affected01 tr[data-lit] td')).backgroundColor }))()`);
        assert.ok(plain.sw <= 390, 'no script: nothing sticks out');
        for (const words of ['user007', '"OpenVibe.Blog"', 'What happened', 'async function rotate', 'could not reach the database', 'server/keys/rotate.js', 'README.txt', '14 pages', 'Files review', 'Every row has its own link.', 'This sheet is locked with a password.']) {
            assert.ok(plain.text.includes(words), `no script: "${words}" reads`);
        }
        assert.strictEqual(plain.tools, 0, 'no script: no control that would do nothing');
        assert.notStrictEqual(plain.lit, 'rgba(0, 0, 0, 0)', 'no script: the cited row is lit');
        await n.close();
        console.log(`ov-files-chrome: ${seen.join(', ')}: sort, bar and value filters, search, harmless CSV, row links, tree search and paths, full size closes by Esc, outside and Back; 44 px, 12 px, 4.5:1, motion Off; reads without script`);
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
