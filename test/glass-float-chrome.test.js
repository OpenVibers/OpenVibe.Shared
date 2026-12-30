'use strict';
// Ask 45 (the owner, 12-19): menus, sheets, pickers and the lists that float over content have the glass blur on every
// site, from the one token set in theme-loader.css, solid where backdrop-filter is missing or transparency or motion is
// reduced, and their words stay readable over a bright picture. Here the real stylesheets paint a menu (OVDrop), a
// picker (OpenVibePicker), a window sheet (OVWindow), a suggestion list (OVCombo), a kit menu and a kit sheet, the forms
// list, the colour picker and the icon picker over a white, a
// colourful and a black picture in every built-in theme; the words are hidden, Chrome takes the picture, and each word's
// colour is held against every pixel painted behind it: 4.5:1 or more, not an average.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('glass-float-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CSS = ['theme-loader.css', 'kit.css', 'ov-drop.css', 'ov-picker.css', 'ov-window.css', 'ov-combo.css', 'ov-forms.css', 'ov-color-picker.css', 'ov-icon-picker.css'];
// White and black are the two ends any picture lies between; the colourful one is checked at a computer's width.
const PICTURES = { bright: '#ffffff', ordinary: 'linear-gradient(90deg,#3b6ea5,#c97b4a 30%,#5c8d53 60%,#b04a6b 85%,#d9b45b)', dark: '#000000' };
const PIECES = ['.ovdrop', '.ovp', '.ovw', '.ovcombo', '.ovk-pop', '.ovk-sheet', '.ov-sel-pop', '.ovcp-panel', '.ovip'];
// What a person reads in each piece: names, quiet labels and second lines.
const WORDS = ['.ovdrop-label', '.ovdrop-t b', '.ovdrop-t small', '.ovp-title', '.ovp-intro', '.ovp-t b', '.ovp-t small', '.ovw-t',
    '.ovw-b p', '.ovcombo-sec', '.ovcombo-t b', '.ovcombo-t small', '.ovcombo-none', '.ovk-pop-item', '.ovk-sheet-head h2', '.ovk-sheet-body p',
    '.ov-sel-group', '.ov-sel-label', '.ov-sel-desc', '.ov-sel-none', '.ovcp-label', '.ovcp-hash', '.ovip-empty'];
const here = 'position:relative;inset:auto;left:auto;top:auto;transform:none;opacity:1;margin:0;width:340px;max-width:calc(100vw - 32px)';
// Far enough apart that one piece's shadow (the sheet's reaches 98 px) never lies under the next: each sees only the picture.
const pieces = [
    `<div class="ovdrop is-open" style="${here}"><p class="ovdrop-label">Tools</p><button class="ovdrop-item"><span class="ovdrop-t"><b>Browse tools</b><small>Find an app</small></span></button></div>`,
    `<div class="ovp is-pop is-in" style="${here}"><div class="ovp-head" style="display:flex;padding:14px 18px 8px"><h2 class="ovp-title">Choose a tool</h2></div><p class="ovp-intro">Pick one for this room.</p>`
        + `<button class="ovp-row"><span class="ovp-ic"></span><span class="ovp-t" style="display:grid"><b>Timer</b><small>Counts down in chat</small></span><span></span></button></div>`,
    `<div class="ovw is-sheet" style="${here};max-height:none"><div class="ovw-h"><h2 class="ovw-t">Share this room</h2></div><div class="ovw-b"><p style="margin:0">Anyone with the link can watch.</p></div></div>`,
    `<div class="ovcombo" style="${here};max-height:none"><p class="ovcombo-sec">People</p><div class="ovcombo-i"><span class="ovcombo-ic"></span><span class="ovcombo-t"><b>Alex</b><small>Seen today</small></span></div><p class="ovcombo-none">No more matches</p></div>`,
    `<div style="position:relative;width:340px;max-width:calc(100vw - 32px)"><div class="ovk-pop" style="position:relative;right:auto;top:auto"><button class="ovk-pop-item">Rename</button></div></div>`,
    // The markup ov-forms.js, ov-color-picker.js, ov-icon-picker.js and kit.js build (a group, a row with a description, no matches; a label and a hex).
    `<dialog open class="ovk-sheet" style="${here};max-height:none;display:flex;flex-direction:column"><div class="ovk-sheet-head"><h2>Rename the room</h2></div><div class="ovk-sheet-body"><p style="margin:0">Everyone in it sees the new name.</p></div></dialog>`,
    `<div class="ov-sel-pop is-open" style="${here}"><ul class="ov-sel-list"><li class="ov-sel-group" role="presentation">Rooms</li><li class="ov-sel-opt"><span class="ov-sel-words"><span class="ov-sel-label">Lobby</span><span class="ov-sel-desc">Everyone starts here</span></span></li><li class="ov-sel-none" role="presentation">Nothing to choose</li></ul></div>`,
    `<div class="ovcp-panel" style="${here}"><span class="ovcp-label">Recent</span><span><span class="ovcp-hash">#</span>3b82f6</span></div>`,
    `<div class="ovip" style="${here};max-height:none"><div class="ovip-grid"><p class="ovip-empty">No icon matches</p></div></div>`,
].join('');
const page = (theme, q) => {
    const vars = Object.entries(theme.variables).map(([k, v]) => k + ':' + v).join(';').replace(/"/g, '&quot;');
    const attrs = (q.get('attr') || '').split(',').filter(Boolean).map((a) => ' ' + a.replace('=', '="') + '"').join('');
    return `<!doctype html><html lang="en" data-theme="${theme.id}" data-theme-mode="${theme.mode}"${attrs} style="${vars};color-scheme:${theme.mode}"><head><meta charset="utf-8">`
        + '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
        + CSS.map((f) => `<link rel="stylesheet" href="/${f}${q.has('fallback') ? '?fallback=1' : ''}">`).join('')
        + '<style>*,*::before,*::after{animation:none!important;transition:none!important}body{margin:0;background:var(--bg-primary);font:16px system-ui}'
        + 'section{display:flex;flex-wrap:wrap;gap:112px 24px;padding:24px 16px 112px;box-sizing:border-box;max-width:100vw;overflow:hidden}</style></head><body>'
        + Object.entries(PICTURES).filter(([name]) => q.has('every') || name !== 'ordinary').map(([name, art]) => `<section data-picture="${name}" style="background:${art}">${pieces}</section>`).join('')
        + '</body></html>';
};
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const name = u.pathname.slice(1);
    if (CSS.includes(name)) {
        let src = fs.readFileSync(path.join(ROOT, name), 'utf8');
        // A browser without backdrop-filter: only that feature query turns false, the rest of the cascade stays.
        if (name === 'theme-loader.css' && u.searchParams.has('fallback')) src = src.replace('((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))', '(ov-unsupported-fixture: true)');
        res.writeHead(200, { 'content-type': 'text/css' });
        return res.end(src);
    }
    const theme = u.pathname.startsWith('/at/') && BUILTIN_THEMES.find((t) => t.id === u.pathname.slice(4));
    if (!theme) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(page(theme, u.searchParams));
});

const RGB = `const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgb = (color) => { c.clearRect(0, 0, 1, 1); c.fillStyle = color; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };`;
const SURFACES = `(() => { ${RGB}
    return ${JSON.stringify(PIECES)}.map((s) => { const st = getComputedStyle(document.querySelector('section ' + s));
        return { piece: s, filter: st.backdropFilter, alpha: rgb(st.backgroundColor)[3] }; });
})()`;
const INKS = `(() => { ${RGB}
    const out = [];
    for (const sel of ${JSON.stringify(WORDS)}) for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width < 3 || r.height < 3) continue;
        out.push({ what: sel, picture: el.closest('section').dataset.picture, ink: rgb(getComputedStyle(el).color),
            box: [r.left + 1, r.top + 1, r.width - 2, r.height - 2].map(Math.round) });
    }
    const s = document.createElement('style'); s.id = 'no-ink';
    s.textContent = '* { color: transparent !important; text-shadow: none !important }';
    document.head.append(s);
    return out;
})()`;
const worst = (data, inks) => `(async () => {
    const lum = (v) => v.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
    const pic = new Image(); pic.src = 'data:image/png;base64,${data}'; await pic.decode();
    const cv = document.createElement('canvas'); cv.width = pic.width; cv.height = pic.height;
    const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(pic, 0, 0);
    return ${JSON.stringify(inks)}.map(({ what, picture, ink, box }) => {
        const px = x.getImageData(...box).data, a = lum(ink.slice(0, 3));
        let low = 99, over = null;
        for (let i = 0; i < px.length; i += 4) { const b = lum([px[i], px[i + 1], px[i + 2]]); const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); if (r < low) { low = r; over = [px[i], px[i + 1], px[i + 2]]; } }
        return { what, picture, ink: ink.slice(0, 3), over, contrast: Math.round(low * 100) / 100 };
    });
})()`;

async function measure(p) {
    const inks = await p.evaluate(INKS);
    const { width, height } = await p.evaluate('({ width: innerWidth, height: document.documentElement.scrollHeight })');
    const data = (await p.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })).data;
    await p.evaluate("document.getElementById('no-ink').remove(), 1");
    return p.evaluate(worst(data, inks));
}
const readable = (got, at, pictures = 2) => {
    assert.ok(got.length >= WORDS.length * pictures, at + ': every word was measured over every picture (' + got.length + ')');
    const bad = got.filter((g) => g.contrast < 4.5).map((g) => `${g.what} over the ${g.picture} picture reads ${g.contrast}:1 (${g.ink} on ${g.over})`);
    assert.deepStrictEqual(bad, [], at);
    return Math.min(...got.map((g) => g.contrast));
};
// Static local pages: a short quiet window is enough.
const LOAD = { quietMs: 100, minMs: 50, maxMs: 8000 };
const glassFor = (mode) => 'blur(14px) saturate(1.4) ' + (mode === 'light' ? 'contrast(0.18) brightness(1.7)' : 'brightness(0.3)');

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = 'http://127.0.0.1:' + server.address().port;
    const pdir = fs.mkdtempSync(path.join(os.tmpdir(), 'glass-float-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir: pdir });
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 390, height: 900 });
        let low = 99, lowAt = '';
        for (const theme of BUILTIN_THEMES) {
            await p.goto(base + '/at/' + theme.id, LOAD);
            for (const s of await p.evaluate(SURFACES)) {
                assert.strictEqual(s.filter, glassFor(theme.mode), theme.id + ' ' + s.piece + ' is glass from the shared tokens');
                assert.strictEqual(s.alpha, 217, theme.id + ' ' + s.piece + ' has the floating 85% tint');
            }
            const m = readable(await measure(p), theme.id + ' at 390');
            if (m < low) { low = m; lowAt = theme.id; }
        }
        console.log('glass-float-chrome: lowest contrast over any picture ' + low.toFixed(2) + ':1 (' + lowAt + ') across ' + BUILTIN_THEMES.length + ' themes');
        await p.close();

        const wide = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        for (const id of ['vibe', 'paper']) {
            await wide.goto(base + '/at/' + id + '?every=1', LOAD);
            readable(await measure(wide), id + ' at 1280', 3);
            assert.equal(await wide.evaluate('document.documentElement.scrollWidth <= innerWidth'), true, id + ' has no sideways scroll');
        }
        // Solid where people or the browser ask for it, and still readable.
        const solid = [['motion Calm', '?attr=data-ov-motion=reduced'], ['motion Off', '?attr=data-ov-motion=off'], ['solid windows', '?attr=data-ov-window=solid'],
            ['more contrast', '?attr=data-ov-contrast=more'], ['no backdrop-filter', '?fallback=1'], ['less transparency', '', true]];
        for (const id of ['vibe', 'paper']) {
            for (const [what, query, reduce] of solid) {
                await wide.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: reduce ? 'reduce' : 'no-preference' }] });
                await wide.goto(base + '/at/' + id + query, LOAD);
                for (const s of await wide.evaluate(SURFACES)) {
                    assert.strictEqual(s.filter, 'none', `${id} ${what}: ${s.piece} has no blur`);
                    assert.strictEqual(s.alpha, 255, `${id} ${what}: ${s.piece} is solid`);
                }
                // A solid panel is the theme's own colours; one measure per theme proves the words still read.
                if (reduce) readable(await measure(wide), `${id} ${what}`);
            }
        }
        // A person who chose Full motion keeps the glass, and so does an ordinary page.
        await wide.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }] });
        await wide.goto(base + '/at/vibe?attr=data-ov-motion=full', LOAD);
        assert.ok((await wide.evaluate(SURFACES)).every((s) => s.filter === glassFor('dark') && s.alpha === 217), 'Full motion keeps the glass');
        await wide.close();
        await ctx.dispose();
    } finally {
        if (browser) await browser.close();
        server.close();
        fs.rmSync(pdir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exitCode = 1; });
