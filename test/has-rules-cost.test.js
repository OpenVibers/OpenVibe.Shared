'use strict';
// One changed word on a page restyles that word, not the page. On 2026-12-22 replacing one text node on Live's home cost
// 21 ms on a fast laptop (0.2 ms without the rules below), and its first load on a phone froze for 2.9 s: the bar's
// `body:has(.ovs.is-open)` made every change anywhere a change of <body>, and Chrome keeps ONE list of what any :has() rule
// may restyle, to which the footer's `.ovf-now:has(…) … > :is(span), > :is(b)` had added every span and b of the page. Both
// styles are on every site. The same mistake was found and undone in 4.347.0 and came back in 4.436.0, so:
//   1. the styles every page loads have no :has() on html or body, and none that ends in a bare tag;
//   2. in Chrome, with all of them on a page of 6,000 elements, changing a word restyles a handful of elements.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const root = path.join(__dirname, '..');
const EVERYWHERE = ['navbar.css', 'footer.css', 'appbar.css', 'bottom.css', 'ov-mark.css', 'ov-glyphs.css', 'items.css', 'theme-loader.css', 'shipped.css', 'ov-forms.css'].filter((f) => fs.existsSync(path.join(root, f)));
assert.ok(EVERYWHERE.length >= 8, EVERYWHERE.join(' '));
// A selector list split at its top-level commas.
const split = (list) => { const out = []; let depth = 0, at = 0; for (let i = 0; i < list.length; i++) { if (list[i] === '(') depth++; else if (list[i] === ')') depth--; else if (list[i] === ',' && !depth) { out.push(list.slice(at, i)); at = i + 1; } } return [...out, list.slice(at)].map((s) => s.trim()); };
for (const f of EVERYWHERE) {
    const css = fs.readFileSync(path.join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, list] of css.matchAll(/([^{};]*:has\([^{};]*)\{/g)) for (const sel of split(list)) {
        if (!sel.includes(':has(')) continue;
        assert.ok(!/(^|[\s>+~(])(html|body|:root)[^\s>+~]*:has\(/.test(sel), `${f}: "${sel}" puts :has() on the page itself; say the state with a class on html (as search.js's .ovs-on does)`);
        const last = sel.replace(/::[\w-]+(\([^)]*\))?$/, '').split(/[\s>+~]+(?![^(]*\))/).pop();
        assert.ok(/[.#[]/.test(last.replace(/:has\(.*$/, '')), `${f}: "${sel}" ends in a bare tag: every such tag on the page is restyled after any change :has() may care about`);
    }
}
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('has-rules-cost: skipped (the rules read well; the measuring needs Chrome)'); process.exit(0); }

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><link rel="icon" href="data:,">${EVERYWHERE.map((f) => `<link rel="stylesheet" href="/${f}">`).join('')}</head>
<body><div id="navbar-mount"><nav class="openvibe-navbar ovnav-top"><button aria-expanded="false">Menu</button></nav></div>
<main><h1 id="word">one</h1>${'<article><span>a</span><b>b</b><small>c</small><a href="#"><span>d</span></a></article>'.repeat(1000)}</main>
<div class="ovs"><div class="ovs-panel"></div></div>
<footer class="ovf"><div class="ovf-now"><details class="ovf-who"><summary>3 online</summary></details><div class="ovf-tiles"><a class="ovf-tile"><b>1</b><span>x</span></a></div></div></footer></body></html>`;
const server = http.createServer((req, res) => {
    const f = EVERYWHERE.find((x) => req.url === `/${x}`);
    if (!f && req.url !== '/') { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': f ? 'text/css' : 'text/html; charset=utf-8' });
    return res.end(f ? fs.readFileSync(path.join(root, f)) : page);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-has-cost-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 8000 });
        // Against the same page's own change with no :has() in play (a style on the word): a slow runner is slow at both.
        const took = JSON.parse(await p.evaluate(`(() => {
            const w = document.getElementById('word'), run = (f) => { let best = 1e9; for (let r = 0; r < 5; r++) { document.body.offsetHeight; const a = performance.now(); for (let i = 0; i < 20; i++) { f(i); getComputedStyle(w).color; w.offsetWidth; } best = Math.min(best, (performance.now() - a) / 20); } return best; };
            return JSON.stringify({ word: run((i) => { w.textContent = 'n' + i; }), plain: run((i) => { w.firstChild.data = 'm' + i; }), all: document.querySelectorAll('*').length });
        })()`));
        assert.ok(took.word < took.plain * 6 + 1.5, `one new word costs ${took.word.toFixed(2)} ms on a page of ${took.all} elements (changing its letters in place: ${took.plain.toFixed(2)} ms)`);
        console.log(`has-rules-cost: one new word costs ${took.word.toFixed(2)} ms on a page of ${took.all} elements, its letters in place ${took.plain.toFixed(2)} ms`);
        await p.close();
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
