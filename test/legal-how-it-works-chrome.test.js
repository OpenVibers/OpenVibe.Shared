'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('openvibe-shared/browser-harness');
const legal = require('../legal');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('legal-how-it-works-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
(async () => {
    const html = legal.page('how-it-works', { host: 'openvibe.live', name: 'OpenVibe.Live', profile: 'streaming' });
    const root = path.join(__dirname, '..');
    const server = http.createServer((req, res) => {
        if (req.url === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(html); }
        if (req.url.startsWith('/shared/')) {
            const rel = decodeURIComponent(String(req.url).split('?')[0].slice('/shared/'.length)).replace(/^[/\\]+/, '');
            const file = path.join(root, rel);
            if (fs.existsSync(file) && fs.statSync(file).isFile()) { res.end(fs.readFileSync(file)); return; }
        }
        res.statusCode = 404; res.end('not found');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-how-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await page.goto(base + '/', { maxMs: 30000 });
        await page.evaluate(`new Promise((resolve) => { const start = Date.now(); const tick = () => { const cards = document.querySelectorAll('.ov-how-card'); const icons = document.querySelectorAll('i[data-ov-icon] svg'); const heads = document.querySelectorAll('.ov-legal h2 i[data-ov-icon] svg'); if (cards.length === 4 && icons.length >= 4 && heads.length === 9 && document.readyState === 'complete') return resolve(true); if (Date.now() - start > 8000) return resolve(false); setTimeout(tick, 40); }; tick(); })`);
        const got = JSON.parse(await page.evaluate(`JSON.stringify({
            cards: [...document.querySelectorAll('.ov-how-card')].map(e => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, text: e.textContent.trim().slice(0, 30) }; }),
            icons: document.querySelectorAll('i[data-ov-icon] svg').length,
            sections: document.querySelectorAll('.ov-legal > section').length,
            headingGlyphs: [...document.querySelectorAll('.ov-legal h2 i[data-ov-icon]')].map(e => !!e.querySelector('svg')),
            cardGlyphs: [...document.querySelectorAll('.ov-how-card')].map(e => !!e.querySelector('i[data-ov-icon] svg')),
            checklistGlyphs: [...document.querySelectorAll('.ov-how-check-item')].map(e => !!e.querySelector('i[data-ov-icon] svg')),
            checklist: document.querySelectorAll('.ov-how-check-item').length,
            map: [...document.querySelectorAll('.ov-how-map .ov-how-node')].map(e => e.textContent.trim()),
            overflow: document.documentElement.scrollWidth - innerWidth,
            vw: innerWidth, vh: innerHeight
        })`));
        assert.strictEqual(got.cards.length, 4);
        for (const card of got.cards) { assert.ok(card.w > 0 && card.h > 0, 'card has a box'); assert.ok(card.text.length > 0, 'card has text'); }
        assert.ok(got.icons >= 4, 'glyphs mounted');
        assert.strictEqual(got.sections, 9, 'nine sections');
        assert.ok(got.headingGlyphs.length === 9 && got.headingGlyphs.every(Boolean), 'all nine heading glyphs rendered: ' + JSON.stringify(got.headingGlyphs));
        assert.ok(got.cardGlyphs.length === 4 && got.cardGlyphs.every(Boolean), 'every card glyph rendered: ' + JSON.stringify(got.cardGlyphs));
        assert.ok(got.checklistGlyphs.length === 7 && got.checklistGlyphs.every(Boolean), 'every checklist glyph rendered: ' + JSON.stringify(got.checklistGlyphs));
        assert.strictEqual(got.checklist, 7, 'seven checklist items');
        assert.strictEqual(got.map[0], 'Your device', 'diagram starts at your device');
        assert.ok(got.map[1] === '→' || got.map[1].startsWith('OpenVibe servers'), 'diagram order');
        assert.ok(got.map.join(' ').includes('Community computers') && got.map.join(' ').includes('only if you choose'), 'diagram ends with optional community computers');
        assert.ok(got.overflow <= 1, 'no horizontal overflow at 390px');
        assert.strictEqual(got.vw, 390, 'viewport width');
        assert.strictEqual(got.vh, 844, 'viewport height');
        console.log('legal how-it-works chrome: 390x844, 4 cards, mounted glyphs, diagram');
    } finally {
        await browser.close();
        await new Promise((resolve) => server.close(resolve));
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a Chrome temp file */ }
    }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
