'use strict';
// The "Why it’s open" and "Found something? Say so" cards of How OpenVibe works in real Chrome, at 390 and 1280 px, in a
// dark and a light theme: nothing scrolls sideways or is cut off, every link is a 44 px target (the chips by their
// height, the closing link on one line, which a tap at its edge still reaches), the
// four rows stack on a phone and pair up on a desktop, the glyphs mount, and the words stand out from their card.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const legal = require('../legal');
const { BUILTIN_THEMES } = require('../builtin-themes');

const theme = (id) => BUILTIN_THEMES.find((t) => t.id === id || t.slug === id);
const lum = ([r, g, b]) => [r, g, b].map((x) => x / 255).map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)).reduce((a, s, i) => a + s * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

(async () => {
    const html = legal.page('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' });
    // Only the page's own scripts, read once into memory: a request path is a key, never part of a file path.
    const ASSETS = new Map([...html.matchAll(/<script src="\/shared\/([\w.-]+\.js)"/g)].map(([, name]) => ['/shared/' + name, fs.readFileSync(path.join(__dirname, '..', name))]));
    const server = http.createServer((req, res) => {
        const at = String(req.url).split('?')[0];
        if (at === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(html); }
        const body = ASSETS.get(at);
        if (body) { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); return res.end(body); }
        res.statusCode = 404; res.end('not found');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
        await new Promise((resolve) => server.close(resolve));
        console.log('legal-how-it-works-open-chrome: skipped (no Chrome; set CHROME_BIN)');
        return;
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-how-open-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        for (const id of ['abyss', 'daylight']) for (const width of [390, 1280]) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 844 });
            await page.goto(base + '/', { maxMs: 30000 });
            await page.evaluate(`(() => { const v = ${JSON.stringify(theme(id).variables)}; for (const k in v) document.documentElement.style.setProperty(k, v[k]); document.documentElement.dataset.ovMotion = 'off'; return 1; })()`);
            await h.eventually(async () => assert.ok(await page.evaluate(`document.querySelectorAll('#why-open i[data-ov-icon] svg, #found i[data-ov-icon] svg, .ov-how-open i[data-ov-icon] svg').length >= 6`), 'glyphs mounted'));
            const got = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                // Any CSS colour (color-mix included) as sRGB bytes, through a canvas.
                const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
                const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
                const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
                const secs = ['why-open', 'found'].map((i) => document.getElementById(i).closest('section'));
                const all = secs.flatMap((s) => [...s.querySelectorAll('*')]);
                const rows = [...document.querySelectorAll('.ov-how-open > li')];
                const chips = [...document.querySelectorAll('.ov-how-open-links a')].map((a) => ({ text: a.textContent, h: a.getBoundingClientRect().height, w: a.getBoundingClientRect().width }));
                // A link inside a sentence: each line of it, and whether a tap 2 px inside its padding still lands on it.
                const inline = [...document.querySelectorAll('.ov-how-say-end a')].map((a) => {
                    a.scrollIntoView({ block: 'center' });
                    return { text: a.textContent, lines: [...a.getClientRects()].map((r) => {
                        const x = r.left + Math.min(r.width / 2, 6), hit = (y) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('a') === a); };
                        return { h: r.height, top: hit(r.top + 2), bottom: hit(r.bottom - 2) };
                    }) };
                });
                const ink = (sel, bg) => { const e = document.querySelector(sel); return [rgb(getComputedStyle(e).color), rgb(getComputedStyle(document.querySelector(bg)).backgroundColor)]; };
                return {
                    headings: secs.map((s) => s.querySelector('h2').textContent.trim()),
                    rows: rows.map(box), chips, inline,
                    clipped: all.filter((e) => e.scrollWidth - e.clientWidth > 1 && getComputedStyle(e).overflowX !== 'visible').length,
                    outside: all.filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.className || e.tagName),
                    pairs: {
                        title: ink('.ov-how-open-txt > b', '.ov-how-open > li'), text: ink('.ov-how-open-txt > span', '.ov-how-open > li'),
                        chip: ink('.ov-how-open-links a', '.ov-how-open > li'), say: ink('.ov-how-say p', '.ov-how-say'),
                        end: ink('.ov-how-say-end', '.ov-how-say'), link: ink('.ov-how-say-end a', '.ov-how-say'), to: ink('.ov-how-say-to a', '.ov-how-say'),
                    },
                    overflow: document.documentElement.scrollWidth - innerWidth,
                };
            })())`));
            const tag = `${id} ${width}px`;
            assert.deepStrictEqual(got.headings, ['Why it’s open', 'Found something? Say so']);
            assert.ok(got.overflow <= 1, `no sideways scroll (${tag}): ${got.overflow}`);
            assert.strictEqual(got.clipped, 0, `nothing cut off (${tag})`);
            assert.deepStrictEqual(got.outside, [], `everything on screen (${tag})`);
            assert.strictEqual(got.chips.length, 13);
            for (const c of got.chips) assert.ok(c.h >= 44 && c.w >= 44, `${c.text} is a 44 px target (${tag}): ${Math.round(c.w)}×${Math.round(c.h)}`);
            // On the record's two closing links (its story and its Say so), then the Found card's, each checked on its own.
            assert.deepStrictEqual(got.inline.map((a) => a.text), ['Read the whole story, with receipts', 'Say so', 'Here’s what that looks like'], 'every closing link');
            for (const a of got.inline) {
                assert.strictEqual(a.lines.length, 1, `the closing link ${a.text} stays on one line (${tag})`);
                for (const r of a.lines) {
                    assert.ok(r.h >= 44, `${a.text} in its sentence is 44 px tall to a tap (${tag}): ${r.h}`);
                    assert.ok(r.top && r.bottom, `a tap at the edge of ${a.text} still reaches it (${tag})`);
                }
            }
            if (width === 390) assert.ok(got.rows.every((r, i) => !i || r.t >= got.rows[i - 1].b), `one column on a phone (${tag})`);
            else assert.ok(Math.abs(got.rows[0].t - got.rows[1].t) <= 1 && Math.abs(got.rows[2].t - got.rows[3].t) <= 1 && got.rows[2].t >= got.rows[0].b, `two by two on a desktop (${tag})`);
            for (const [k, [fg, bg]] of Object.entries(got.pairs)) assert.ok(contrast(fg, bg) >= 4.5, `${k} readable (${tag}): ${fg} on ${bg}, ${contrast(fg, bg).toFixed(2)}`);
            console.log(`legal-how-it-works-open-chrome: ${tag}, four rows, ${got.chips.length + got.inline.length} 44 px targets, readable, no sideways scroll`);
            await context.dispose();
        }
    } finally {
        await browser.close();
        await new Promise((resolve) => server.close(resolve));
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a Chrome temp file */ }
    }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
