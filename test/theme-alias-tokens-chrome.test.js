'use strict';
const serveCss = require('./helpers/serve-css');
// Names some sites read but no theme sets follow the theme (12-13, Codex's Bright sweep, UI notes #924 #925 #930: Experts,
// Markets and Finance drew `var(--text, #e8ecf3)`, a dark theme's grey, on Bright's white at 1.18:1; --text, --muted and
// --surface were read 290 times on 19 sites). In real Chrome with the real theme-loader.js:
//   - in Bright (?ov-try=bright), color: var(--text, #e8ecf3) is Bright's --text-primary, --muted its --text-secondary,
//     --surface its --bg-card;
//   - a site that defines --text itself keeps its own (the alias has no specificity);
//   - with no theme painted the fallbacks stand, as before.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('theme-alias-tokens-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const pageOf = (own) => `<!doctype html><html><head><meta charset="utf-8"><script src="/theme-loader.js"></script>
<style>${own ? ':root{--text:#123456}' : ''}
body{margin:0;font:15px system-ui}#t{color:var(--text,#e8ecf3)}#m{color:var(--muted,#9aa4b2)}#s{background:var(--surface,#151a22)}</style></head>
<body><p id="t">Look at my month</p><p id="m">a muted line</p><div id="s">a card</div></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' || p === '/own') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(pageOf(p === '/own')); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(404); res.end();
});
const hex = (c) => { const [r, g, b] = c.match(/\d+/g).map(Number); return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''); };
const read = `(() => ({ t: getComputedStyle(document.getElementById('t')).color, m: getComputedStyle(document.getElementById('m')).color,
    s: getComputedStyle(document.getElementById('s')).backgroundColor, painted: !!document.documentElement.style.getPropertyValue('--text-primary') }))()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'alias-')) });
    const bright = BUILTIN_THEMES.find((t) => t.slug === 'bright').variables;
    try {
        const open = async (url) => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 800, height: 600 });
            await p.goto(base + url, { maxMs: 6000 });
            return p;
        };
        let p = await open('/?ov-try=bright');
        await h.eventually(async () => assert.ok((await p.evaluate(read)).painted, 'Bright is painted'));
        let r = await p.evaluate(read);
        assert.strictEqual(hex(r.t), bright['--text-primary'].toLowerCase(), `--text is Bright's text: ${r.t}`);
        assert.strictEqual(hex(r.m), bright['--text-secondary'].toLowerCase(), `--muted is Bright's secondary text: ${r.m}`);
        assert.strictEqual(hex(r.s), bright['--bg-card'].toLowerCase(), `--surface is Bright's card: ${r.s}`);
        await p.close();

        p = await open('/own?ov-try=bright');
        await h.eventually(async () => assert.ok((await p.evaluate(read)).painted, 'Bright is painted'));
        r = await p.evaluate(read);
        assert.strictEqual(hex(r.t), '#123456', `a site's own --text is kept: ${r.t}`);
        await p.close();

        // No theme painted (the loader not asked to try one and no saved theme): the page's fallbacks stand.
        p = await open('/');
        await new Promise((x) => setTimeout(x, 400));
        r = await p.evaluate(read);
        if (!r.painted) assert.strictEqual(hex(r.t), '#e8ecf3', `no theme: the fallback stands: ${r.t}`);
        await p.close();
        console.log('theme-alias-tokens-chrome: --text, --muted and --surface follow the theme; a site\'s own kept; fallbacks without a theme');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
