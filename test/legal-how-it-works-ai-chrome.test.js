'use strict';
// The AI companies in "Why it’s open" (How OpenVibe works) in real Chrome, at 390 and 1280 px, in a dark and a light
// theme: nothing scrolls sideways or is cut off, a long company name or link wraps, every link is a 44 px target, the
// lines stack on a phone and pair up on a desktop, and the words stand out from their card. OV_SHOTS=<dir> saves a picture.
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

const ai = [
    { company: 'Anthropic', says: 'Keeps what you send for 30 days, and does not train on it.', uses: ['chat and writing', 'reading pictures'], policy: 'https://www.anthropic.com/legal/privacy', source: 'https://privacy.anthropic.com/en/articles/7996866', checked: '2026-12-01' },
    { company: 'Averyveryveryverylongcompanynamewithnospacesatallinc', says: 'We don\'t know if it keeps what you send or trains on it.', uses: [], policy: 'https://example.com/a/very/long/path/that/keeps/going/and/going/policy', source: null, checked: null },
    { company: 'Google', says: 'Keeps what you send for 55 days, and does not train on it.', uses: ['answering yes/no and multiple-choice questions'], policy: 'https://ai.google.dev/gemini-api/terms', source: null, checked: '2026-11-30' },
    { company: 'OpenVibe (its own machines)', says: 'OpenVibe runs it on its own machines: what you send does not leave them.', uses: ['speech to text'], policy: null, source: null, checked: null },
];

(async () => {
    const html = legal.page('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming', aiCompanies: ai });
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
        console.log('legal-how-it-works-ai-chrome: skipped (no Chrome; set CHROME_BIN)');
        return;
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-how-ai-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        for (const id of ['abyss', 'daylight']) for (const width of [390, 1280]) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 844 });
            await page.goto(base + '/', { maxMs: 30000 });
            await page.evaluate(`(() => { const v = ${JSON.stringify(theme(id).variables)}; for (const k in v) document.documentElement.style.setProperty(k, v[k]); document.documentElement.dataset.ovMotion = 'off'; return 1; })()`);
            const got = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
                const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
                const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
                const list = document.querySelector('#why-open').closest('section').querySelector('.ov-how-ai');
                const all = [list, ...list.querySelectorAll('*')];
                const ink = (sel) => { const e = list.querySelector(sel); return [rgb(getComputedStyle(e).color), rgb(getComputedStyle(e.closest('li')).backgroundColor)]; };
                list.scrollIntoView({ block: 'start' });
                return {
                    lines: [...list.children].map(box),
                    chips: [...list.querySelectorAll('a')].map((a) => ({ text: a.textContent, w: a.getBoundingClientRect().width, h: a.getBoundingClientRect().height })),
                    clipped: all.filter((e) => e.scrollWidth - e.clientWidth > 1 && getComputedStyle(e).overflowX !== 'visible').length,
                    outside: all.filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.className || e.tagName),
                    pairs: { company: ink('b'), says: ink('span'), more: ink('small'), chip: ink('a') },
                    overflow: document.documentElement.scrollWidth - innerWidth,
                };
            })())`));
            const tag = `${id} ${width}px`;
            assert.strictEqual(got.lines.length, 4);
            assert.ok(got.overflow <= 1, `no sideways scroll (${tag}): ${got.overflow}`);
            assert.strictEqual(got.clipped, 0, `nothing cut off (${tag})`);
            assert.deepStrictEqual(got.outside, [], `everything on screen (${tag})`);
            assert.strictEqual(got.chips.length, 4);
            for (const c of got.chips) assert.ok(c.h >= 44 && c.w >= 44, `${c.text} is a 44 px target (${tag}): ${Math.round(c.w)}×${Math.round(c.h)}`);
            if (width === 390) assert.ok(got.lines.every((r, i) => !i || r.t >= got.lines[i - 1].b), `one column on a phone (${tag})`);
            else assert.ok(Math.abs(got.lines[0].t - got.lines[1].t) <= 1 && got.lines[2].t >= got.lines[0].b, `two by two on a desktop (${tag})`);
            for (const [k, [fg, bg]] of Object.entries(got.pairs)) assert.ok(contrast(fg, bg) >= 4.5, `${k} readable (${tag}): ${fg} on ${bg}, ${contrast(fg, bg).toFixed(2)}`);
            if (process.env.OV_SHOTS) {
                const shot = await page.send('Page.captureScreenshot', { format: 'png' });
                fs.writeFileSync(path.join(process.env.OV_SHOTS, `ai-${id}-${width}.png`), Buffer.from(shot.data, 'base64'));
            }
            console.log(`legal-how-it-works-ai-chrome: ${tag}, four companies, ${got.chips.length} 44 px targets, readable, no sideways scroll`);
            await context.dispose();
        }
    } finally {
        await browser.close();
        await new Promise((resolve) => server.close(resolve));
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a Chrome temp file */ }
    }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
