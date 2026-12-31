'use strict';
const serveCss = require('./helpers/serve-css');
// A site's search box waits its turn (12-30). On a phone at 4x, ov-trending.js cost a home with the shared search box
// about 100 style passes and 360 ms in its first 8 s: it asked for the list and drew its line as the page loaded, and
// then measured the box again and again (every turn, every end of its own animations). In real headless Chrome, a box
// with the placeholder its server wrote, while a picture holds the page's load:
// - until the page has loaded and been idle, the box keeps its server's placeholder and nothing is asked for;
// - then the list is asked for once and the line is drawn over the box, as before;
// - a turn reads no layout (no computed style, no size, no position), and the lines still move on;
// - nobody scrolling: the line holds still while someone scrolls, and moves on once they stop;
// - touched (390 px) or clicked (1280 px) before that: the list is asked for at once and its chips open under the box;
// - a line too wide for the box is drawn smaller to fit, measured from its text, and fits;
// - Calm turns too, without a layout read; Off draws the first line and never moves it;
// - nothing scrolls sideways.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-waits-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const HOLD = 1500;   // the picture that holds the page's load event
const LIST = ['Lenovo coupon codes for laptops', 'Fanatics', 'Kohl\'s'];
let asked = [];
// Every layout read a script can make, counted while window.__count is on.
const COUNTER = `(() => { window.__reads = []; window.__count = false;
    const note = (k) => { if (window.__count) __reads.push(k); };
    const gcs = window.getComputedStyle; window.getComputedStyle = function (...a) { note('getComputedStyle'); return gcs.apply(this, a); };
    for (const k of ['getBoundingClientRect', 'getClientRects']) { const f = Element.prototype[k]; Element.prototype[k] = function (...a) { note(k); return f.apply(this, a); }; }
    const getters = [[HTMLElement.prototype, ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop', 'offsetParent']], [Element.prototype, ['clientWidth', 'clientHeight', 'clientLeft', 'clientTop', 'scrollLeft', 'scrollTop']]];
    for (const [proto, names] of getters) for (const k of names) { const d = Object.getOwnPropertyDescriptor(proto, k); Object.defineProperty(proto, k, { ...d, get() { note(k); return d.get.call(this); } }); }
})();`;
const page = (motion, hold) => `<!doctype html><html lang="en"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Waits</title><link rel="icon" href="data:,">
<style>*{box-sizing:border-box}body{margin:0;font:16px/1.4 sans-serif;background:#fff;color:#111}form{position:relative;display:flex;gap:8px;padding:20px 16px}
input{height:44px;padding:0 14px;font:inherit;border:1px solid #888;border-radius:10px}button{min-width:44px;height:44px}
main{padding:0 16px}main p{height:1400px}</style>
<script>window.OV_TRENDING_API = location.origin + '/api/frame';${COUNTER}</script></head>
<body><form role="search" action="/search" onsubmit="event.preventDefault()"><input id="q" type="search" name="q" placeholder="Find a shop, like amazon.com"><button>Go</button></form>
<script>{ const pen = document.createElement('canvas').getContext('2d'); pen.font = '16px sans-serif';   // the first line is 7 % too wide for the box
    document.getElementById('q').style.width = Math.round(pen.measureText(${JSON.stringify(LIST[0])}).width * 0.93 + 30) + 'px'; }</script>
<main><p>Codes that end soon.</p></main><img src="/slow.png?ms=${hold}" alt="" width="1" height="1">
<script src="/ov-trending.js"></script></body></html>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('motion') || '', Number(u.searchParams.get('hold') || HOLD))); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    if (u.pathname === '/slow.png') { setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); }, Number(u.searchParams.get('ms')) || 0); return undefined; }
    if (u.pathname === '/api/frame/trending') {
        asked.push(Date.now());
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ trending: LIST.map((query) => ({ query })) }));
    }
    res.writeHead(404); return res.end();
});

// The test's own look is never counted as the page's.
const STATE = `(() => { const counting = window.__count; window.__count = false; try { const q = document.getElementById('q'), g = q.nextElementSibling;
    const ghost = g && g.classList.contains('ovt-ghost') ? g : null, line = ghost && ghost.querySelector('.ovt-line:last-child'), run = line && line.firstElementChild;
    return { loaded: document.readyState === 'complete', ready: !!window.OVTrending, shown: !!ghost && !ghost.hidden, text: line ? line.textContent : '',
        placeholder: q.getAttribute('placeholder'), size: run ? parseFloat(getComputedStyle(run).fontSize) : 0,
        fits: run ? run.getBoundingClientRect().width <= line.clientWidth + 1 : null, long: !!line && line.classList.contains('is-long'),
        chips: [...document.querySelectorAll('.ovt-chips .ovt-chip')].map((c) => c.textContent), sideways: document.documentElement.scrollWidth - innerWidth };
    } finally { window.__count = counting; } })()`;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function open(browser, ctx, base, width, motion, hold) {
    const p = await h.openPage(browser, ctx, { width, height: 800 });
    asked = [];
    await p.send('Page.navigate', { url: `${base}/?motion=${motion}&hold=${hold || HOLD}` });
    await h.eventually(async () => { if (!(await p.evaluate('!!window.OVTrending'))) throw new Error('not started'); }, { timeout: 8000 });
    return p;
}

async function waits(browser, base, width, motion) {
    const label = `${width}px${motion ? ` ${motion}` : ''}`;
    const ctx = await browser.newContext();
    const p = await open(browser, ctx, base, width, motion);
    try {
        // The picture still holds the page's load: the server's words stand, nothing is asked for.
        let s = await p.evaluate(STATE);
        assert.deepStrictEqual([s.loaded, s.shown, s.placeholder, asked.length], [false, false, 'Find a shop, like amazon.com', 0], `${label}: until the page has loaded, the server's placeholder and no request (${JSON.stringify(s)})`);
        await h.eventually(async () => { s = await p.evaluate(STATE); if (!s.shown) throw new Error(`not drawn yet ${JSON.stringify(s)}`); }, { timeout: HOLD + 5000 });
        assert.deepStrictEqual([s.loaded, s.text, s.placeholder, asked.length], [true, LIST[0], '', 1], `${label}: loaded and idle, the list is asked for once and drawn (${JSON.stringify(s)})`);
        // Measured from its text: too wide at the box's size, it is drawn smaller (with the next frame) and fits.
        await h.eventually(async () => { s = await p.evaluate(STATE); if (s.size === 16 && !s.long) throw new Error('not fitted yet'); }, { timeout: 2000 }).catch(() => {});
        assert.ok(s.size < 16 && s.fits && !s.long, `${label}: a wide line is drawn smaller and fits (${JSON.stringify(s)})`);
        assert.ok(s.sideways <= 0, `${label}: nothing scrolls sideways (${s.sideways})`);
        const fitted = `its wide line at ${s.size} px`;
        if (motion === 'off') {
            await sleep(4000);
            s = await p.evaluate(STATE);
            assert.strictEqual(s.text, LIST[0], `${label}: Off keeps the first line, still`);
            return `${label}: waited for the load, then one request, ${fitted}; Off kept the first line still`;
        }
        // A turn reads no layout. The box's own watch (a short while after it was drawn) is over by then.
        await sleep(2600);
        await p.evaluate('(window.__count = true)');
        await h.eventually(async () => { s = await p.evaluate(STATE); if (s.text !== LIST[1]) throw new Error(`no turn yet ${JSON.stringify(s)}`); }, { timeout: motion === 'reduced' ? 5000 : 3000 });
        await sleep(900);   // the old line has gone up and out, and is taken away
        const reads = await p.evaluate('(window.__count = false, window.__reads)');
        assert.deepStrictEqual(reads, [], `${label}: a turn reads no layout`);
        if (motion || width !== 390) return `${label}: waited for the load, one request, ${fitted}, a turn without a layout read`;
        // Somebody scrolling: the line waits; once they stop it moves on.
        const t0 = Date.now();
        while (Date.now() - t0 < 4200) { await p.evaluate('(window.scrollBy(0, window.scrollY > 20 ? -10 : 10), true)'); await sleep(120); }
        s = await p.evaluate(STATE);
        assert.strictEqual(s.text, LIST[1], `${label}: no turn while the page scrolls`);
        await h.eventually(async () => { s = await p.evaluate(STATE); if (s.text !== LIST[2]) throw new Error(`no turn after the scroll ${JSON.stringify(s)}`); }, { timeout: 5500 });
        return `${label}: waited for the load, one request, ${fitted}, a turn without a layout read, held while the page scrolled`;
    } finally { await p.close(); await ctx.dispose(); }
}

// Touched or clicked before the page is idle: the list is asked for at once and its chips open.
async function touched(browser, base, width) {
    const ctx = await browser.newContext();
    const p = await open(browser, ctx, base, width, '', 6000);
    try {
        const at = await p.evaluate("(() => { const r = document.getElementById('q').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()");
        if (width < 700) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else {
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        }
        let s;
        await h.eventually(async () => { s = await p.evaluate(STATE); if (!s.chips.length) throw new Error(`no chips ${JSON.stringify(s)}`); }, { timeout: 3000 });
        assert.deepStrictEqual([s.loaded, asked.length, s.chips], [false, 1, LIST], `${width}px: ${width < 700 ? 'touched' : 'clicked'} before the load, the list at once (${JSON.stringify(s)})`);
        return `${width}px: ${width < 700 ? 'touched' : 'clicked'} before the load: one request, its chips`;
    } finally { await p.close(); await ctx.dispose(); }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-waits-'));
    const browser = await h.launch({ tmpDir });
    const report = [];
    try {
        report.push(await waits(browser, base, 390, ''));
        report.push(await waits(browser, base, 1280, ''));
        report.push(await waits(browser, base, 390, 'reduced'));
        report.push(await waits(browser, base, 1280, 'off'));
        report.push(await touched(browser, base, 390));
        report.push(await touched(browser, base, 1280));
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    console.log(`trending-waits-chrome:\n  ${report.join('\n  ')}`);
})().catch((err) => { console.error(err); process.exit(1); });
