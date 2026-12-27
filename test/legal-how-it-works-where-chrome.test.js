'use strict';
// Ask 41 in real Chrome: the "Where things run, and who it is for" part of How OpenVibe works at 390 and 1280 px, in a
// dark and a light theme. It is about a phone screen and a half tall at 390, nothing scrolls sideways, the picture's
// rings nest (just you inside friends inside everybody), its glyphs mount, and its words stand out from the background.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('../browser-harness');
const legal = require('../legal');
const { BUILTIN_THEMES } = require('../builtin-themes');

const theme = (id) => BUILTIN_THEMES.find((t) => t.id === id || t.slug === id);
const lum = (rgb) => {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(rgb) || [];
    const c = [m[1], m[2], m[3]].map((x) => Number(x) / 255).map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

(async () => {
    const html = legal.page('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' });
    // Only the page's own scripts, read once into memory: the request path is a key, never part of a file path, so
    // nothing else on this machine can be read through the port while the test runs.
    const ASSETS = new Map([...html.matchAll(/<script src="\/shared\/([\w.-]+\.js)"/g)].map(([, name]) => ['/shared/' + name, fs.readFileSync(path.join(__dirname, '..', name))]));
    assert.deepStrictEqual([...ASSETS.keys()].sort(), ['/shared/footer.js', '/shared/navbar.js', '/shared/ov-glyphs.js', '/shared/theme-loader.js']);
    const server = http.createServer((req, res) => {
        const at = String(req.url).split('?')[0];
        if (at === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(html); }
        const body = ASSETS.get(at);
        if (body) { res.setHeader('Content-Type', 'text/javascript; charset=utf-8'); return res.end(body); }
        res.statusCode = 404; res.end('not found');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const fetchRaw = (p) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: server.address().port, path: p }, (res) => { const b = []; res.on('data', (c) => b.push(c)); res.on('end', () => resolve([res.statusCode, Buffer.concat(b).toString()])); }).on('error', reject);
    });
    // Nothing outside those scripts: no climbing out of the checkout, no other file in it.
    for (const p of ['/shared/..%2F..%2F..%2F..%2F..%2F..%2Fetc%2Fhosts', '/shared/../package.json', '/shared/%2e%2e/package.json',
        '/shared/' + encodeURIComponent(path.join(__dirname, '..', 'package.json')), '/shared/package.json', '/shared/legal.js', '/shared/test/run.js', '/package.json']) {
        const [status] = await fetchRaw(p);
        assert.strictEqual(status, 404, `the fixture serves only the page's scripts: ${p} gave ${status}`);
    }
    assert.strictEqual((await fetchRaw('/shared/ov-glyphs.js?v=1'))[0], 200, 'the page\'s own scripts still load');
    if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
        await new Promise((resolve) => server.close(resolve));
        console.log('legal-how-it-works-where-chrome: fixture confined; Chrome part skipped (no Chrome; set CHROME_BIN)');
        return;
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-how-where-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        // The page asks for Inter, then the system's sans. A machine without Inter (Ubuntu, so CI, and many Linux readers)
        // falls back to DejaVu Sans, which sets wider and taller than Noto or Roboto: the phone check also runs in it, so a
        // section that only fits in a narrow font is caught here and not only on the CI runner.
        const cases = [];
        for (const id of ['abyss', 'daylight']) for (const width of [390, 1280]) cases.push({ id, width, font: '' });
        cases.push({ id: 'abyss', width: 390, font: 'DejaVu Sans' });
        for (const { id, width, font } of cases) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 844 });
            await page.goto(base + '/', { maxMs: 30000 });
            await page.evaluate(`(() => { const v = ${JSON.stringify(theme(id).variables)}; for (const k in v) document.documentElement.style.setProperty(k, v[k]); document.documentElement.dataset.ovMotion = 'off'; return 1; })()`);
            if (font) {
                // Installed? The same words in the font with a monospace fallback set wider than in monospace alone.
                const has = await page.evaluate(`(() => { const w = (f) => { const s = document.createElement('span'); s.style.cssText = 'position:absolute;white-space:nowrap;font-size:40px;font-family:' + f; s.textContent = 'With everybody, mmmwwwiii'; document.body.append(s); const x = s.getBoundingClientRect().width; s.remove(); return x; }; return w(${JSON.stringify(`"${font}", monospace`)}) !== w('monospace'); })()`);
                if (!has) { console.log(`legal-how-it-works-where-chrome: ${font} not installed; its pass skipped`); await context.dispose(); continue; }
                await page.evaluate(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(`.ov-legal, .ov-legal * { font-family: "${font}" !important }`)}; document.head.append(s); return 1; })()`);
            }
            await h.eventually(async () => assert.ok(await page.evaluate(`document.querySelectorAll('.ov-how-where i[data-ov-icon] svg, .ov-how-ways i[data-ov-icon] svg').length >= 8`), 'glyphs mounted'));
            const got = JSON.parse(await page.evaluate(`JSON.stringify((() => {
                const sec = document.getElementById('where').closest('section');
                const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
                const ring = (k) => box(document.querySelector('.ov-how-ring--' + k));
                const ways = [...sec.querySelectorAll('.ov-how-ways > li')];
                return {
                    heading: document.getElementById('where').textContent.trim(),
                    section: box(sec),
                    rings: { all: ring('all'), friends: ring('friends'), you: ring('you') },
                    ways: ways.map(box), wayText: ways.map((e) => e.querySelector('b').textContent),
                    clipped: [...sec.querySelectorAll('*')].filter((e) => e.scrollWidth - e.clientWidth > 1 && getComputedStyle(e).overflowX !== 'visible').length,
                    outside: [...sec.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -1 || r.right > innerWidth + 1); }).map((e) => e.className || e.tagName),
                    ink: getComputedStyle(document.querySelector('.ov-how-ring--you .ov-how-ring-h b')).color,
                    paper: getComputedStyle(document.querySelector('.ov-how-ring--you')).backgroundColor,
                    shares: getComputedStyle(document.querySelector('.ov-how-shares')).color,
                    card: getComputedStyle(document.querySelector('.ov-how-ways > li')).backgroundColor,
                    overflow: document.documentElement.scrollWidth - innerWidth,
                };
            })())`));
            const tag = `${id} ${width}px${font ? ', ' + font : ''}`;
            assert.strictEqual(got.heading, 'Where things run, and who it is for');
            assert.ok(got.overflow <= 1, `no sideways scroll (${tag}): ${got.overflow}`);
            assert.strictEqual(got.clipped, 0, `nothing cut off (${tag})`);
            assert.deepStrictEqual(got.outside, [], `everything on screen (${tag})`);
            const inside = (a, b) => a.l >= b.l && a.r <= b.r && a.t >= b.t && a.b <= b.b;
            assert.ok(inside(got.rings.you, got.rings.friends) && inside(got.rings.friends, got.rings.all), `the rings nest (${tag}): ${JSON.stringify(got.rings)}`);
            assert.ok(got.rings.you.w < got.rings.friends.w && got.rings.friends.w < got.rings.all.w, 'each ring is smaller than the one around it');
            assert.deepStrictEqual(got.wayText, ['Just you.', 'With friends.', 'With everybody.']);
            if (width === 390) {
                assert.ok(got.section.h <= 844 * 1.5, `a phone screen and a half at most (${tag}): ${Math.round(got.section.h)} px`);
                assert.ok(got.ways.every((r, i) => !i || r.t >= got.ways[i - 1].b), 'one column on a phone');
            } else {
                assert.ok(got.ways.every((r) => Math.abs(r.t - got.ways[0].t) <= 1), 'three side by side on a desktop');
                assert.ok(got.section.h <= 844, `under one screen at 1280 (${tag}): ${Math.round(got.section.h)} px`);
            }
            assert.ok(contrast(got.ink, got.paper) >= 4.5, `ring words readable (${tag}): ${got.ink} on ${got.paper}`);
            assert.ok(contrast(got.shares, got.card) >= 4.5, `"Shares" readable (${tag}): ${got.shares} on ${got.card}`);
            console.log(`legal-how-it-works-where-chrome: ${tag}, section ${Math.round(got.section.h)} px tall, rings nest, three ways, no sideways scroll`);
            await context.dispose();
        }
    } finally {
        await browser.close();
        await new Promise((resolve) => server.close(resolve));
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a Chrome temp file */ }
    }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
