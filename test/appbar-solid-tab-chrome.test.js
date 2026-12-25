'use strict';
// The app bar's tab you are on wears its solid twin, on every tab of a real bar (plan 148): openvibe.design's four
// places are See (eye), Make (wand), Rules (scale) and Use (terminal), and Rules stayed a line drawing while the other
// three filled, because the scales had no solid twin. In a real headless Chrome at a phone's width:
//   - a first visit to each place fills that tab's icon (lines off, the solid drawing shown) and leaves the others line;
//   - a person whose device kept the bar's glyphs from before (a cache with no ov-glyphs.js hash, or another one) gets
//     the filled Rules tab too: the cached drawing without its solid is dropped and taken again from ov-glyphs.js;
//   - a tab whose icon ov-glyphs.js draws (<i data-ov-icon> in .ovnav-ab-ic, before the bar has the glyph cached) is filled
//     too when it is the open one: ov-glyphs.css fills only an icon whose own parent is .is-here, and that wore the line
//     drawing until the bar happened to draw itself again, so the open tab was filled on some loads and not others.
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('appbar-solid-tab-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const glyphs = require('../glyphs');
const KEY = `ov_nav_icons_${crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'nav-icons.js'))).digest('hex').slice(0, 12)}`;
const BAR = [
    { label: 'See', href: '/see', icon: 'eye' },
    { label: 'Make', href: '/make', icon: 'wand' },
    { label: 'Rules', href: '/rules', icon: 'scale' },
    { label: 'Use', href: '/use', icon: 'terminal' },
];
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,"></head><body style="margin:0">
<div id="navbar-mount"></div>
<script>window.fetch = async () => new Response('{}', { status: 404 });</script>
<script src="/shared/navbar.js"></script>
<script>OpenVibeNavbar.init({ service: 'design', auth: 'external', apiBase: 'https://openvibe.network', user: null, links: ${JSON.stringify(BAR)}, appBar: ${JSON.stringify(BAR)}, countViews: false, notifications: false, presence: false, dock: false, wallet: false, messages: false, releaseWatch: false, search: false });</script>
</body></html>`;
// The bar's tabs exactly as navbar.js writes them while the bar has no drawing of its own for a glyph: ov-glyphs.js draws
// them, and nothing draws the bar again afterwards.
const DRAWN = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Drawn</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/shared/ov-glyphs.css"><link rel="stylesheet" href="/shared/appbar.css"></head><body style="margin:0">
<nav class="ovnav-appbar" aria-label="App">${BAR.map((t) => `<a href="${t.href}" class="ovnav-ab${t.label === 'Rules' ? ' is-here' : ''}"><span class="ovnav-ab-ic"><i class="ovnav-ic" data-ov-icon="${t.icon}" aria-hidden="true"></i></span><span class="ovnav-ab-l">${t.label}</span></a>`).join('')}</nav>
<script src="/shared/ov-glyphs.js"></script>
</body></html>`;
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) {
        const f = path.join(ROOT, u.slice(8));
        if (fs.existsSync(f) && fs.statSync(f).isFile()) {
            res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : 'application/octet-stream' });
            return res.end(fs.readFileSync(f));
        }
        res.writeHead(404); return res.end();
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(u === '/blank' ? '<!doctype html><title>blank</title><link rel="icon" href="data:,">' : u === '/drawn' ? DRAWN : PAGE);
});

// Each tab: its label, whether it is the open one, and how its icon paints (the lines' width, the solid group shown).
const TABS = `[...document.querySelectorAll('a.ovnav-ab')].map((a) => {
    const svg = a.querySelector('.ovnav-ab-ic svg'), s = svg && svg.querySelector('.ovg-s');
    return { label: a.textContent.trim(), here: a.classList.contains('is-here'), drawn: !!(svg && svg.childElementCount),
        lines: svg ? getComputedStyle(svg).strokeWidth : null,
        solid: !!(s && getComputedStyle(s).display !== 'none' && getComputedStyle(s).visibility !== 'hidden' && getComputedStyle(s).clipPath === 'none' && s.getBBox().width >= 12) };
})`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-appbar-solid-'));
    const browser = await h.launch({ tmpDir });
    const settle = async (p, label) => {
        let tabs = [];
        for (let n = 0; n < 100; n++) {
            tabs = await p.evaluate(TABS);
            const here = tabs.find((t) => t.here);
            if (tabs.length === 4 && tabs.every((t) => t.drawn) && here && here.label === label && here.solid) return tabs;
            await new Promise((ok) => setTimeout(ok, 60));
        }
        return tabs;
    };
    try {
        assert.ok(glyphs.solid('scale'), 'the scales have a solid twin');
        for (const tab of BAR) assert.ok(glyphs.solid(tab.icon), `${tab.label}'s glyph (${tab.icon}) has a solid twin`);

        // A first visit to each place, at 390 px.
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        for (const { label, href } of BAR) {
            await page.goto(`${base}${href}`, { maxMs: 8000 });
            const tabs = await settle(page, label);
            assert.strictEqual(tabs.length, 4, `four tabs on ${href} (${JSON.stringify(tabs)})`);
            for (const t of tabs) {
                if (t.here) {
                    assert.strictEqual(t.label, label, `${label} is the open tab on ${href}`);
                    assert.strictEqual(t.solid, true, `${label}, the open tab, wears its solid drawing (${JSON.stringify(t)})`);
                    assert.strictEqual(t.lines, '0px', `${label}'s lines are off while it is open`);
                } else {
                    assert.strictEqual(t.solid, false, `${t.label} is not open on ${href} and stays a line drawing`);
                    assert.notStrictEqual(t.lines, '0px', `${t.label} keeps its lines`);
                }
            }
        }

        // A device that kept the bar's glyphs from before: the scales without a solid twin, saved with no ov-glyphs.js
        // hash (every cache written before this change), then with another hash (a later release redraws a glyph).
        for (const old of [{ v: 1, icons: null, glyphs: { scale: [glyphs.path('scale'), ''] } }, { v: 1, icons: null, glyphs: { scale: [glyphs.path('scale'), ''] }, g: '000000000000' }]) {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
            await p.goto(`${base}/blank`, { maxMs: 8000 });
            await p.evaluate(`localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(JSON.stringify(old))}), true`);
            await p.goto(`${base}/rules`, { maxMs: 8000 });
            const rules = (await settle(p, 'Rules')).find((t) => t.label === 'Rules');
            assert.ok(rules && rules.here && rules.solid && rules.lines === '0px', `a cache from ${old.g ? 'another ov-glyphs.js' : 'before the hash was kept'} still fills Rules (${JSON.stringify(rules)})`);
            const kept = await p.evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(KEY)}) || '{}')`);
            assert.ok(kept.g && kept.g !== old.g, 'the cache is written again under this ov-glyphs.js');
            assert.strictEqual(kept.glyphs && kept.glyphs.scale && kept.glyphs.scale[1], glyphs.solid('scale'), 'with the scales\' solid twin');
            await p.close();
        }
        // The tabs ov-glyphs.js draws: the open one is filled (lines off, the solid shown, not clipped away), the rest stay line.
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
            await p.goto(`${base}/drawn`, { maxMs: 8000 });
            let tabs = [];
            for (let n = 0; n < 100 && !(tabs.length === 4 && tabs.every((t) => t.drawn)); n++) { if (n) await new Promise((ok) => setTimeout(ok, 60)); tabs = await p.evaluate(TABS); }
            assert.strictEqual(tabs.length, 4, `four drawn tabs (${JSON.stringify(tabs)})`);
            for (const t of tabs) {
                assert.ok(t.drawn, `${t.label} is drawn by ov-glyphs.js`);
                if (t.here) assert.ok(t.solid && t.lines === '0px', `the open tab drawn by ov-glyphs.js wears its solid drawing (${JSON.stringify(t)})`);
                else assert.ok(!t.solid && t.lines !== '0px', `${t.label}, drawn by ov-glyphs.js, stays a line drawing (${JSON.stringify(t)})`);
            }
            await p.close();
        }
        console.log('appbar-solid-tab-chrome: the open tab wears its solid twin on See, Make, Rules and Use, drawn by the bar or by ov-glyphs.js; an old cache of the bar\'s glyphs is taken again');
    } finally {
        await browser.close();
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
})().catch((e) => { console.error(e); server.close(); process.exitCode = 1; });
