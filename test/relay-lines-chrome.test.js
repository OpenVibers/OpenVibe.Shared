'use strict';
// A line from Twitch, Kick, YouTube and the others, in a real page (ov-relay-lines.js + .css): at 390 and 1280 px, dark
// and light, a paid line has its chip in the theme's accent before the words, an edge in the platform's colour, words a
// step larger by tier; a long amount wraps, nothing scrolls sideways; a linked writer's row shows their name with the
// platform's mark beside it, a thumb-sized target on a phone that leaves the line's height as it was, and person null
// gives the platform's name back. OV_RELAY_LINES_SHOTS=<dir> saves the four pictures.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('required Chrome missing');
    console.log('relay-lines-chrome: skipped (no Chrome)');
    process.exit(0);
}
const root = path.resolve(__dirname, '..');
const SUBJ = 'usr_0123456789ABCDEFGHJKMNPQRS';
const THEMES = {
    light: 'background:#f7f8fa;color:#1d2330;--bg-tertiary:#e3e7ee;--text-muted:#566173;--accent:#3b82f6;--on-accent:#ffffff;--accent-strong:#2563eb;--on-accent-strong:#ffffff',
    dark: 'background:#0f131b;color:#e8ecf3;--bg-tertiary:#232b3a;--text-muted:#9aa6b8;--accent:#3b82f6;--on-accent:#ffffff;--accent-strong:#60a5fa;--on-accent-strong:#0b1220',
};
const row = (id, plat, name, words) => `<li class="msg" data-id="${id}"><button type="button" class="nm" data-relay-platform="${plat}"><span>${name}</span></button> <span class="tx">${words}</span></li>`;
const app = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://fixture');
    if (u.pathname.startsWith('/shared/')) {
        const f = path.basename(u.pathname);
        if (/^[a-z0-9-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(root, f))) { res.setHeader('Content-Type', f.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(path.join(root, f))); }
    }
    if (u.pathname !== '/') { res.statusCode = 404; return res.end(); }
    res.setHeader('Content-Type', 'text/html');
    res.end(`<!doctype html><html lang="en" data-ov-motion="off"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/shared/ov-relay-lines.css">
<style>body{margin:0;${THEMES[u.searchParams.get('theme')]};font:15px/1.45 system-ui,sans-serif}ul{list-style:none;margin:0 auto;padding:8px;max-width:900px}.msg{padding:4px 8px;overflow-wrap:anywhere}.nm{font:inherit;font-weight:700;color:inherit;background:none;border:0;padding:0}</style></head>
<body><ul id="feed">${[
        row(1, 'youtube', 'rex', 'plain words'),
        row(2, 'youtube', 'rex', 'a first tier super chat'),
        row(3, 'twitch', 'tam', 'a third tier cheer'),
        row(4, 'kick', 'kay', 'the top tier, and a long line of words that has to wrap on a phone without going sideways at all'),
        row(5, 'youtube', 'rex', 'the largest amount there is'),
        row(6, 'twitch', 'sam', 'gifted and a member'),
        row(7, 'twitch', 'sam', 'sam again'),
    ].join('')}</ul>
<script src="/shared/brands.js"></script><script src="/shared/ov-relay-lines.js"></script></body></html>`);
});
const DRAW = `(() => {
  const R = window.OVRelayLines, li = (id) => document.querySelector('li[data-id="' + id + '"]'), tx = (id) => li(id).querySelector('.tx');
  const B = (s) => OVBrands.get(s).hex;
  R.decorate(li(2), tx(2), { paid: { kind: 'super_chat', amount_minor: 500, currency: 'USD', tier: 1 } }, B('youtube'));
  R.decorate(li(3), tx(3), JSON.stringify({ paid: { kind: 'bits', bits: 2500, tier: 3 } }), B('twitch'));
  R.decorate(li(4), tx(4), { paid: { kind: 'tip', amount_minor: 125000, currency: 'EUR', tier: 5 } }, B('kick'));
  R.decorate(li(5), tx(5), { paid: { kind: 'super_chat', amount_minor: 9007199254740991, currency: 'JPY', tier: 4 } }, '');
  R.decorate(li(6), tx(6), { gift: { count: 5 }, member_months: 14 }, B('twitch'));
  window.people = R.people({ root: document.getElementById('feed'), rows: 'li.msg', name: '.nm' });
  return people.frame({ type: 'line-person', ids: [6, 7], account: 'ab'.repeat(12), person: { subject: '${SUBJ}', username: 'ada', display_name: 'Ada' }, as: { name: 'sam' } });
})()`;
function measure() {
    const q = (s) => document.querySelector(s), box = (el) => el.getBoundingClientRect(), cs = (el) => getComputedStyle(el);
    const chip = q('li[data-id="2"] .ovln-chip'), name = q('li[data-id="6"] .ovln-person');
    const r = box(name);
    const at = (dy) => document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2 + dy)?.closest('.ovln-person') === name;
    return {
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        chips: [...document.querySelectorAll('.ovln-chip')].map((c) => c.textContent),
        note: q('li[data-id="6"] .ovln-note')?.textContent,
        paidRows: document.querySelectorAll('.ovln-paid').length,
        chipBg: cs(chip).backgroundColor, chipInk: cs(chip).color,
        ...Object.fromEntries([['accent', '--accent'], ['strong', '--accent-strong'], ['onStrong', '--on-accent-strong']].map(([k, v]) => { const p = document.createElement('i'); p.style.color = `var(${v})`; document.body.append(p); const c = cs(p).color; p.remove(); return [k, c]; })),
        contrast: (() => { const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((n) => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
            const [x, y] = [lum(cs(chip).color), lum(cs(chip).backgroundColor)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); })(),
        edge: [2, 3, 4, 5].map((id) => cs(q('li[data-id="' + id + '"]')).boxShadow),
        sizes: [1, 2, 3, 4].map((id) => parseFloat(cs(q('li[data-id="' + id + '"] .tx')).fontSize)),
        plainGround: cs(q('li[data-id="1"]')).backgroundColor,
        wide: [...document.querySelectorAll('li')].filter((l) => l.scrollWidth > l.clientWidth + 1).map((l) => l.dataset.id),
        chip4Right: box(q('li[data-id="5"] .ovln-chip')).right <= box(q('li[data-id="5"]')).right + 0.5,
        person: name && [name.getAttribute('href'), name.querySelector('.ovln-name').textContent, !!name.querySelector('.ovln-mark svg'), name.getAttribute('data-writes-as')],
        rowH: [box(q('li[data-id="6"]')).height, box(q('li[data-id="7"]')).height],
        hit: [at(0), at(-20), at(20)],
    };
}

(async () => {
    await new Promise((r) => app.listen(0, '127.0.0.1', r));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-relay-'));
    const shots = process.env.OV_RELAY_LINES_SHOTS || '';
    if (shots) fs.mkdirSync(shots, { recursive: true });
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        for (const width of [390, 1280]) for (const theme of ['dark', 'light']) {
            const label = `${width} ${theme}`, phone = width < 768;
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            if (phone) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            await page.goto(`http://127.0.0.1:${app.address().port}/?theme=${theme}`, { maxMs: 8000 });
            await h.eventually(async () => assert.ok(await page.evaluate('!!window.OVRelayLines && !!window.OVBrands && document.styleSheets.length >= 2')), { timeout: 8000, every: 50 });
            const before = await page.evaluate("document.querySelector('li[data-id=\"7\"]').getBoundingClientRect().height");
            assert.equal(await page.evaluate(DRAW), 2, `${label}: both rows of the linked writer`);
            const m = await page.evaluate(`(${measure})()`);
            assert.equal(m.overflow, false, `${label}: no sideways scroll`);
            assert.deepEqual(m.wide, [], `${label}: no line is wider than the list`);
            assert.deepEqual(m.chips, ['$5.00', '2,500 bits', '€1,250.00', '¥9,007,199,254,740,991'], `${label}: the exact amounts`);
            assert.equal(m.note, 'gifted 5 subs · member for 14 months', `${label}: the quiet note`);
            assert.equal(m.paidRows, 4, `${label}: a note alone is no paid line`);
            // The readable pair, never --accent itself: the amount stood at 3.67:1 on it (Chat #1354, 2027-01-01).
            assert.deepEqual([m.chipBg, m.chipInk], [m.strong, m.onStrong], `${label}: the chip is the theme's readable accent pair`);
            assert.ok(m.contrast >= 4.5, `${label}: the amount reads at ${m.contrast.toFixed(2)}:1`);
            assert.match(m.edge[0], /rgb\(255, 0, 0\).*inset|inset.*rgb\(255, 0, 0\)/, `${label}: YouTube's edge`);
            assert.match(m.edge[1], /rgb\(145, 70, 255\)/, `${label}: Twitch's edge`);
            assert.ok(m.edge[3].includes(m.accent), `${label}: no platform colour: the accent's edge (${m.edge[3]})`);
            assert.equal(m.plainGround, 'rgba(0, 0, 0, 0)', `${label}: a plain line has no ground`);
            assert.ok(m.sizes[0] === m.sizes[1] && m.sizes[2] > m.sizes[1] && m.sizes[3] > m.sizes[2], `${label}: a step larger by tier ${m.sizes}`);
            assert.ok(m.chip4Right, `${label}: the longest amount stays in its row`);
            assert.deepEqual(m.person, ['https://openvibe.network/@ada', 'Ada', true, 'Writes on Twitch as sam'], `${label}: the linked person, the platform's mark beside`);
            assert.ok(Math.abs(m.rowH[1] - before) < 1, `${label}: the linked name keeps the line's height (${before} → ${m.rowH[1]})`);
            if (phone) assert.deepEqual(m.hit, [true, true, true], `${label}: a thumb finds the name 20 px above and below its middle`);
            else assert.equal(m.hit[0], true, `${label}: the name takes a click`);
            if (shots) {
                const { data } = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: await page.evaluate('document.documentElement.scrollHeight'), scale: 1 } });
                fs.writeFileSync(path.join(shots, `relay-lines-${width}-${theme}.png`), Buffer.from(data, 'base64'));
            }
            assert.equal(await page.evaluate("people.frame({ type: 'line-person', ids: [6, 7], person: null })"), 2, `${label}: person null`);
            assert.deepEqual(await page.evaluate("[...document.querySelectorAll('li[data-id=\"6\"] .nm, li[data-id=\"7\"] .nm')].map((b) => b.tagName + ' ' + b.textContent)"), ['BUTTON sam', 'BUTTON sam'], `${label}: the platform's name again`);
            console.log(label, JSON.stringify({ sizes: m.sizes, rowH: m.rowH }));
            await page.close();
        }
        console.log('relay-lines-chrome: 390 and 1280, dark and light: paid lines and linked people look the same');
    } finally {
        await browser.close();
        app.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
