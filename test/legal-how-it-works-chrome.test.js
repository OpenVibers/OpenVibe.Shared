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
        for (const width of [390, 761, 1280]) {
            const context = await browser.newContext();
            const page = await h.openPage(browser, context, { width, height: 844 });
            await page.goto(base + '/', { maxMs: 30000 });
            await page.evaluate(`new Promise((resolve) => { const start = Date.now(); const tick = () => { const cards = document.querySelectorAll('.ov-how-card'); const icons = document.querySelectorAll('i[data-ov-icon] svg'); if (cards.length === 7 && icons.length >= 7 && document.readyState === 'complete') return resolve(true); if (Date.now() - start > 8000) return resolve(false); setTimeout(tick, 40); }; tick(); })`);
            await page.evaluate("document.documentElement.dataset.ovMotion = 'off'");
            const got = JSON.parse(await page.evaluate(`JSON.stringify({
                cards: [...document.querySelectorAll('.ov-how-card')].map(e => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, text: e.textContent.trim().slice(0, 30) }; }),
                icons: document.querySelectorAll('i[data-ov-icon] svg').length,
                cardGlyphs: [...document.querySelectorAll('.ov-how-card')].map(e => !!e.querySelector('i[data-ov-icon] svg')),
                checklistGlyphs: [...document.querySelectorAll('.ov-how-check-item')].map(e => !!e.querySelector('i[data-ov-icon] svg')),
                checklist: document.querySelectorAll('.ov-how-check-item').length,
                map: [...document.querySelectorAll('.ov-how-flow .ov-how-step')].map(e => [...e.children].map(c => c.textContent.trim()).filter(Boolean).join(' | ')),
                flowGlyphs: [...document.querySelectorAll('.ov-how-flow .ov-how-step')].map(e => !!e.querySelector('i[data-ov-icon] svg')),
                flowBoxes: [...document.querySelectorAll('.ov-how-flow > *')].map(e => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, overflow: e.scrollWidth - e.clientWidth }; }),
                pillars: document.querySelectorAll('.ov-how-pillars li').length,
                codeLinks: [...document.querySelectorAll('.ov-how-code-links a')].map(a => a.getAttribute('href')),
                voiceLinks: [...document.querySelectorAll('.ov-how-check-item a')].filter(a => /composer camera|dictate a message|speak a search|talk to Vibe/.test(a.textContent)).map(a => a.getAttribute('href')),
                overflow: document.documentElement.scrollWidth - innerWidth,
                vw: innerWidth, vh: innerHeight
            })`));
            assert.strictEqual(got.cards.length, 7, 'four for your own computers, three for lending');
            for (const card of got.cards) { assert.ok(card.w > 0 && card.h > 0, 'card has a box'); assert.ok(card.text.length > 0, 'card has text'); }
            assert.ok(got.icons >= 4, 'glyphs mounted');
            assert.ok(got.cardGlyphs.length === 7 && got.cardGlyphs.every(Boolean), 'every card glyph rendered: ' + JSON.stringify(got.cardGlyphs));
            assert.ok(got.checklistGlyphs.length === 7 && got.checklistGlyphs.every(Boolean), 'every checklist glyph rendered: ' + JSON.stringify(got.checklistGlyphs));
            assert.strictEqual(got.checklist, 7, 'seven checklist items');
            assert.ok(got.map[0].startsWith('Your browser'), 'the diagram starts at your browser: ' + got.map[0]);
            assert.ok(got.map[1].startsWith('OpenVibe servers'), 'then OpenVibe\'s servers');
            // 12-18 (the owner: "missing official node info"): the official nodes after the servers.
            assert.ok(got.map[2].startsWith('Official nodes'), 'then the official nodes: ' + got.map[2]);
            assert.ok(got.map[3].startsWith('Your computers') && /If you install it/.test(got.map[3]), 'then your computers, only if you install Link');
            assert.ok(got.map[4].startsWith('Friends and community') && /If you choose them/.test(got.map[4]), 'ending with friends and community, only if you choose them');
            assert.ok(got.flowGlyphs.length === 5 && got.flowGlyphs.every(Boolean), 'every diagram glyph rendered: ' + JSON.stringify(got.flowGlyphs));
            assert.strictEqual(got.flowBoxes.length, 9, 'five cards and four connectors');
            const steps = got.flowBoxes.filter((_, i) => i % 2 === 0);
            assert.ok(steps.every(r => r.w >= 100 && r.overflow <= 1), `each step fits its own card at ${width}px: ${JSON.stringify(steps)}`);
            for (let i = 1; i < got.flowBoxes.length; i += 2) {
                const [prev, joint, next] = got.flowBoxes.slice(i - 1, i + 2);
                if (width > 760) {
                    assert.ok(Math.abs(prev.top - next.top) <= 1, 'all five desktop cards share one row');
                    assert.ok(prev.right <= joint.left + 1 && joint.right <= next.left + 1, 'desktop connector sits between adjacent cards');
                } else {
                    assert.ok(Math.abs(prev.left - next.left) <= 1, 'mobile cards share one column');
                    assert.ok(prev.bottom <= joint.top + 1 && joint.bottom <= next.top + 1, 'mobile connector sits between adjacent cards');
                }
            }
            assert.strictEqual(got.pillars, 4, 'the four promises');
            assert.ok(got.codeLinks.length >= 12 && got.codeLinks.some(u => u.startsWith('https://git.openvibe.codes/')) && got.codeLinks.some(u => u.startsWith('https://github.com/OpenVibers/')), 'code cards link OpenVibe Git and GitHub');
            assert.ok(got.voiceLinks.length === 4 && got.voiceLinks.every(u => /\/blob\/[0-9a-f]{40}\/.*#L\d+/.test(u)), 'all four capture examples render with exact code links');
            assert.ok(got.overflow <= 1, `no horizontal overflow at ${width}px`);
            await page.evaluate(`document.querySelectorAll('.ov-how-faq summary')[2].click()`);
            assert.match(await page.evaluate(`document.querySelector('.ov-how-faq details[open] > div').innerText`), /configured mounts and sign-ins saved/);
            assert.strictEqual(got.vw, width, 'viewport width');
            assert.strictEqual(got.vh, 844, 'viewport height');
            console.log(`legal how-it-works chrome: ${width}x844, 4 promises, 7 cards, 5 flow steps, mounted glyphs, capture examples, sandbox FAQ, code links on both forges`);
            await context.dispose();
        }
    } finally {
        await browser.close();
        await new Promise((resolve) => server.close(resolve));
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows may still hold a Chrome temp file */ }
    }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
