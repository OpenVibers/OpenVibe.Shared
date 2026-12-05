'use strict';
// The composer's message line is seen, never covered (the owner, 2026-12-05, Exchange's home on a phone: the
// microphone's "blocked" message hung under the box and the "Get a key" buttons covered it; "it's not very apparent
// there is an error message"). In a real headless Chrome at 390 px, a composer form (thread.css) with its note and the
// buttons that follow it on the page:
//   - empty, the note takes no space (the buttons sit right under the box);
//   - with a message, the buttons move down and nothing overlaps the note;
//   - an error (data-tone=error) is a tinted pill in the danger colour with its mark; a quiet note is not.
// The kit's .ovk-msg does the same for any form. Skipped without Chrome or Playwright.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('playwright')); } catch { chromium = null; }
const CHROME = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
if (process.env.OV_SKIP_BROWSER === '1' || !chromium || !CHROME) { console.log('composer-note-chrome: skipped (no Chrome or Playwright)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const MSG = 'The microphone is blocked for this site: allow it from the lock or tune icon beside the address, then try again.';
const html = `<!doctype html><html data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/kit.css"><link rel="stylesheet" href="/thread.css"></head><body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7">
<form class="ovt-composer ovc" id="f" style="display:grid"><div class="ovt-box" style="height:56px;border:1px solid #334">box</div>
<p class="ovt-c-note" data-ovt-note role="status" id="n"></p></form>
<p id="cta" style="display:flex;gap:10px;margin:0"><a class="ovk-btn" href="#">Get a key</a><a class="ovk-btn" href="#">Read the docs</a></p>
<form id="k"><input><p class="ovk-msg" id="m"></p></form><p id="after">after</p>
</body></html>`;
const server = http.createServer((req, res) => {
    const f = { '/kit.css': 'kit.css', '/thread.css': 'thread.css' }[req.url];
    if (f) { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, f))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(html);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await chromium.launch({ executablePath: CHROME });
    try {
        const pg = await browser.newPage({ viewport: { width: 390, height: 900 } });
        await pg.goto(`http://127.0.0.1:${server.address().port}/`);
        const box = (sel) => pg.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height }; }, sel);
        const emptyCta = await box('#cta'), form = await box('#f');
        assert.ok(emptyCta.top - form.bottom < 2, `empty, the note takes no space (${Math.round(emptyCta.top - form.bottom)} px)`);
        for (const [note, next, set] of [['#n', '#cta', (t) => { const n = document.getElementById('n'); n.textContent = t; n.dataset.tone = 'error'; }],
            ['#m', '#after', (t) => { const n = document.getElementById('m'); n.textContent = t; n.dataset.tone = 'error'; }]]) {
            await pg.evaluate(set, MSG);
            const n = await box(note), after = await box(next);
            assert.ok(n.h > 20, `${note}: the message shows (${Math.round(n.h)} px)`);
            assert.ok(after.top >= n.bottom - 0.5, `${note}: what follows starts below the message, never over it (${Math.round(after.top)} < ${Math.round(n.bottom)})`);
            const look = await pg.evaluate((s) => { const c = getComputedStyle(document.querySelector(s)); const b = getComputedStyle(document.querySelector(s), '::before'); return { bg: c.backgroundColor, radius: parseFloat(c.borderTopLeftRadius), mark: b.content !== 'none' && parseFloat(b.width) >= 14 }; }, note);
            assert.ok(look.bg !== 'rgba(0, 0, 0, 0)' && look.radius >= 8 && look.mark, `${note}: an error is a tinted pill with its mark (${JSON.stringify(look)})`);
        }
        await pg.evaluate(() => { const n = document.getElementById('n'); n.textContent = 'Sending…'; delete n.dataset.tone; });
        const quiet = await pg.evaluate(() => getComputedStyle(document.getElementById('n')).backgroundColor);
        assert.strictEqual(quiet, 'rgba(0, 0, 0, 0)', 'a quiet note is plain text');
        console.log('composer-note-chrome: the note takes no space empty, pushes what follows down when it speaks, and an error is a tinted pill with its mark (composer and .ovk-msg): passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
