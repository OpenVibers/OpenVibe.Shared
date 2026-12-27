'use strict';
const serveCss = require('./helpers/serve-css');
// The chat box on a phone (4.420.0; the owner's phone, 2026-12-13, Chat in the menu's door: "misalign", "reduce space
// between"). In a real headless Chrome at 390 px, a chat preset composer:
//   - Emoji opens a panel on the box's left edge, as wide as the box, its emoji and OpenVibe's emotes in the same even
//     columns (it sat 9 px in, 70 px short of the right edge, 7 columns of 38 px);
//   - the tools beside the words (+ and Emoji on Chat's pages) sit close, each button still its whole target: 4.420.0
//     leant their glyphs 5 px towards each other (34 px apart); since PR #1253 each glyph is in the middle of its own
//     44 px target (the icon cell's rule: no drawing moves inside its control), so the two targets touch, no gap between;
//   - a failed file takes the row and its whole reason wraps (it was cut at "The file did not upload. The").
// Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-emoji-fits-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:12px;padding-top:520px;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="d"></div>
<script src="/ov-composer.js"></script>
<script>
window.box = OpenVibeComposer.mount(document.getElementById('d'), { preset: 'chat', id: 'c1', placeholder: 'Say hi', onSubmit: async () => true });
</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'composer-emoji-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        assert.ok(await until(`!!document.querySelector('#d .ovt-c-tools > .ovc-t-emoji') && document.querySelectorAll('#d .ovt-c-tools > .ovt-btn').length >= 2`), 'the chat box has its tools and Emoji');
        const tools = await page.evaluate(`(() => {
            const [plus, emo] = [...document.querySelectorAll('#d .ovt-c-tools > .ovt-btn')].filter((b) => b.getBoundingClientRect().width > 0);
            // The glyph's centre (what the eye measures), the button's size (the target).
            const c = (e) => { const r = e.getBoundingClientRect(), g = (e.querySelector('svg, .ovt-ic') || e).getBoundingClientRect(); return { x: g.left + g.width / 2, bx: r.left + r.width / 2, w: r.width, h: r.height }; };
            return { plus: c(plus), emo: c(emo) };
        })()`);
        assert.ok(Math.abs(tools.plus.x - tools.plus.bx) <= 0.5 && Math.abs(tools.emo.x - tools.emo.bx) <= 0.5, `each glyph in the middle of its own target (${JSON.stringify(tools)})`);
        assert.ok(tools.emo.x - tools.plus.x <= Math.max(tools.plus.w, tools.emo.w) + 0.5, `+ and Emoji touch, no gap between their targets (${JSON.stringify(tools)})`);
        assert.ok(tools.plus.w >= 40 && tools.emo.w >= 40 && tools.emo.h >= 40, `each keeps its whole target (${JSON.stringify(tools)})`);
        await page.evaluate(`document.querySelector('#d .ovt-c-tools > .ovc-t-emoji').click(); 1`);
        assert.ok(await until(`!!document.querySelector('.ovc-emoji:not([hidden])')`), 'the emoji panel opens');
        // Measured once it has settled: it opens with a small scale.
        assert.ok(await until(`(() => { const p = document.querySelector('.ovc-emoji'); return p.getAnimations().every((x) => x.playState !== 'running'); })()`), 'the panel settles');
        const fit = await page.evaluate(`(() => {
            const p = document.querySelector('.ovc-emoji').getBoundingClientRect(), f = document.querySelector('#d form').getBoundingClientRect();
            const cols = getComputedStyle(document.querySelector('.ovc-emoji')).gridTemplateColumns.split(' ').length;
            const emotes = document.querySelector('.ovc-emotes');
            return { pl: p.left, pr: p.right, fl: f.left, fr: f.right, cols, emotesW: emotes ? emotes.getBoundingClientRect().width : null, inner: p.width - 18 };
        })()`);
        assert.ok(Math.abs(fit.pl - fit.fl) <= 2 && Math.abs(fit.pr - fit.fr) <= 2, `the panel is the box's width, on its edges (${JSON.stringify(fit)})`);
        assert.ok(fit.cols >= 8, `its columns fill it (${fit.cols})`);
        if (fit.emotesW != null) assert.ok(fit.emotesW >= fit.inner - 4, `the emotes use the same width (${JSON.stringify(fit)})`);
        // A failed upload's chip: the whole row, the reason wrapped, no Caption it.
        const chip = await page.evaluate(`(() => {
            const strip = document.createElement('div'); strip.className = 'ovc-files'; document.querySelector('#d form').prepend(strip);
            const chip = document.createElement('div'); chip.className = 'ovc-file is-bad';
            chip.innerHTML = '<span class="ovc-file-th"></span><span class="ovc-file-t"><span class="ovc-file-n">10397.jpg</span><span class="ovc-file-s">The file did not upload. Check the connection and try again.</span></span><button type="button" class="ovc-file-x">x</button>';
            strip.appendChild(chip);
            const s = chip.querySelector('.ovc-file-s');
            return { cut: s.scrollWidth > s.clientWidth + 1, lines: Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)) };
        })()`);
        assert.ok(!chip.cut && chip.lines >= 2, `the reason wraps, nothing cut (${JSON.stringify(chip)})`);
        const src = fs.readFileSync(path.join(root, 'ov-composer.js'), 'utf8');
        assert.match(src, /kind === 'image' && !f\.pasted && !f\.error && captionOn\(\)/, 'no Caption it on a file that did not upload');
        console.log('composer-emoji-fits-chrome: ok');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
