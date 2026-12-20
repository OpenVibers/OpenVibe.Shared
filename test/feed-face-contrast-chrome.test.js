'use strict';
// 12-16: the feed's fallback avatar faces keep the person's colour as the background and choose near-white or near-black
// initials by its WCAG luminance, so white letters are never left on a light colour (Community's Pulse fallback avatars,
// measured white on Abyss' accent #a3a9b1 at 2.37:1) and a dark background keeps white. Real headless Chrome, three
// colours: light yellow, mid grey and dark blue.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-face-contrast-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const COLORS = [
    { accent: '#fef08a', bg: 'rgb(254, 240, 138)', name: 'light yellow' },
    { accent: '#808080', bg: 'rgb(128, 128, 128)', name: 'mid grey' },
    { accent: '#1e3a8a', bg: 'rgb(30, 58, 138)', name: 'dark blue' },
];
const items = [{
    id: 'f:community:post:1', kind: 'post', url: 'https://openvibe.community/t/1', title: 'A post from Ada', at: at(3),
    site: 'community', site_name: 'Community', actor: { name: 'Ada', avatar: null }, counts: { views: 2 },
}];
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Faces</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#0b1220;color:#e6edf7;font:15px system-ui}.case{padding:8px}</style>
<script>
    navigator.sendBeacon = () => true;
    const J = (data, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 404, json: async () => data });
    window.fetch = (url) => { const u = String(url);
        if (u.includes('/feed/examples')) return J({ examples: [] });
        if (u.startsWith('/api/v1/feed?')) return J({ items: ${JSON.stringify(items)}, next_cursor: null });
        if (u === 'https://openvibe.network/api/frame/feed/sites') return J({ sites: {} });
        return J({}, false);
    };
</script><script src="/ov-home.js"></script></head><body>
${COLORS.map((c, i) => `<div class="case" id="c${i}" style="--accent:${c.accent}"><div class="mount" id="m${i}"></div></div>`).join('\n')}
<script>
${COLORS.map((c, i) => `OpenVibeHome.feed(document.getElementById('m${i}'), { frameBase: '/api/v1', siteLines: false });`).join('\n')}
</script></body></html>`;
let cssDelayMs = 0;
const server = http.createServer((req, res) => {
    const pathname = req.url.split('?')[0];
    if (pathname === '/ov-home.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'))); }
    if (pathname === '/ov-home.css') {
        const sendCss = () => { res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-home.css'))); };
        if (cssDelayMs) return setTimeout(sendCss, cssDelayMs);
        return sendCss();
    }
    if (pathname.startsWith('/shared/')) { const f = path.basename(pathname); const file = path.join(__dirname, '..', f); if (fs.existsSync(file)) { res.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(file)); } }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page);
});
const channels = (rgb) => { const m = /rgba?\(([^)]+)\)/.exec(rgb); return m ? m[1].split(/[ ,/]+/).filter(Boolean).map(Number) : null; };
const luminance = (rgb) => { const c = channels(rgb); if (!c || c.length < 3) return NaN; return [c[0], c[1], c[2]].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0); };
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-face-ink-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 540, height: 900 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        const wait = async (expr, tries = 100) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
        assert.ok(await wait(`(() => { const f = [0, 1, 2].map((i) => document.querySelector('#m' + i + ' .ovfd-face')); return f.length === 3 && f.every((x) => x && x.textContent === 'A' && x.style.color); })()`), 'the three fallback faces are drawn and inked');
        const got = await p.evaluate(`[0, 1, 2].map((i) => { const f = document.querySelector('#m' + i + ' .ovfd-face'); const cs = getComputedStyle(f); return { text: f.textContent, bg: cs.backgroundColor, ink: cs.color, inline: f.style.color }; })`);
        for (let i = 0; i < COLORS.length; i++) {
            const c = COLORS[i], f = got[i];
            assert.strictEqual(f.text, 'A', `${c.name}: initials`);
            assert.strictEqual(f.bg, c.bg, `${c.name}: the person's colour stays the background`);
            assert.ok(/^rgb\((0, 0, 0|255, 255, 255)\)$/.test(f.ink), `${c.name}: near-white or near-black ink (${f.ink})`);
            assert.ok(contrast(f.ink, f.bg) >= 4.5, `${c.name}: contrast ${contrast(f.ink, f.bg).toFixed(2)} is at least 4.5:1`);
        }
        assert.strictEqual(got[0].ink, 'rgb(0, 0, 0)', 'light yellow gets near-black initials');
        assert.strictEqual(got[2].ink, 'rgb(255, 255, 255)', 'dark blue gets near-white initials');

        // A slow stylesheet: faces are drawn before ov-home.css arrives; when it loads, their ink is repainted so a
        // light background still gets near-black initials and a dark one near-white, never white-on-light.
        cssDelayMs = 450;
        const slow = await h.openPage(browser, await browser.newContext(), { width: 540, height: 900 });
        try {
            await slow.goto(`http://127.0.0.1:${server.address().port}/?slow`, { maxMs: 6000 });
            const waitSlow = async (expr, tries = 120) => { for (let n = 0; n < tries; n++) { if (await slow.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
            assert.ok(await waitSlow(`(() => { const f = [0, 1, 2].map((i) => document.querySelector('#m' + i + ' .ovfd-face')); return f.length === 3 && f.every((x) => x && x.textContent === 'A'); })()`), 'faces exist while the stylesheet is still loading');
            assert.ok(await waitSlow(`(() => [0, 1, 2].every((i) => { const f = document.querySelector('#m' + i + ' .ovfd-face'); return f && f.style.color && getComputedStyle(f).backgroundColor !== 'rgba(0, 0, 0, 0)'; }))()`), 'the delayed stylesheet resolves backgrounds and repaints ink');
            const slowGot = await slow.evaluate(`[0, 1, 2].map((i) => { const f = document.querySelector('#m' + i + ' .ovfd-face'); const cs = getComputedStyle(f); return { bg: cs.backgroundColor, ink: cs.color }; })`);
            for (let i = 0; i < COLORS.length; i++) {
                assert.strictEqual(slowGot[i].bg, COLORS[i].bg, `${COLORS[i].name}: delayed CSS keeps the background`);
                assert.ok(contrast(slowGot[i].ink, slowGot[i].bg) >= 4.5, `${COLORS[i].name}: delayed CSS contrast ${contrast(slowGot[i].ink, slowGot[i].bg).toFixed(2)} is at least 4.5:1`);
            }
            assert.strictEqual(slowGot[0].ink, 'rgb(0, 0, 0)', 'slow light-yellow face gets near-black initials');
        } finally {
            await slow.close();
        }
        console.log('feed-face-contrast-chrome: light yellow, mid grey and dark blue keep their background and get readable initials, also after a delayed CSS load');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
