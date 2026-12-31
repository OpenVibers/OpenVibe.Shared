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
// The line's look and width beside the box's (review of fa23f0f3). /look: the box's font and colour follow the Display
// settings on <html>, a body class and the device's light or dark; ?k=ls: letter-spaced, on a canvas without letterSpacing
// (Safari's); ?k=ws: the page spaces its words (the Readable font does), the box does not. /late: a heading on the page,
// and the list held until the test lets it go.
const look = (k) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Look</title><link rel="icon" href="data:,">
<style>*{box-sizing:border-box}body{margin:0;font:16px/1.4 sans-serif;background:#fff;color:#111}form{position:relative;display:flex;gap:8px;padding:20px 16px}
input{height:44px;width:340px;padding:0 14px;font:inherit;border:1px solid #888;border-radius:10px;color:rgb(17,17,17)}button{min-width:44px;height:44px}
html[data-ov-font=readable] input{font-family:monospace}@media (prefers-color-scheme:dark){input{color:rgb(0,150,0)}}
body.dusk input{color:rgb(0,0,200)}html[data-ov-contrast=more] body input{color:rgb(200,0,0)}${k === 'ls' ? 'input{letter-spacing:3px}' : ''}${k === 'ws' ? 'body{word-spacing:6px}' : ''}</style>
<script>window.OV_TRENDING_API = location.origin + '/api/frame';${k === 'ls' ? 'delete CanvasRenderingContext2D.prototype.letterSpacing;' : ''}</script></head>
<body><form role="search" action="/search" onsubmit="event.preventDefault()"><input id="q" type="search" name="q" placeholder="Find a shop"><button>Go</button></form>
${k ? `<script>{ const pen = document.createElement('canvas').getContext('2d'); pen.font = '16px sans-serif'; const t = ${JSON.stringify(LIST[0])};   // fits but for its spacing
    document.getElementById('q').style.width = Math.round(pen.measureText(t).width + ${k === 'ls' ? '3 * t.length' : '6 * (t.split(" ").length - 1)'} * 0.6 + 30) + 'px'; }</script>` : ''}
<main>${k === 'late' ? '<h2>Cozy art streams</h2>' : ''}<p>Codes that end soon.</p></main>${k === 'late' ? '<img src="/slow.png?ms=6000" alt="" width="1" height="1">' : ''}
<script src="/ov-trending.js"></script></body></html>`;
let held = null;   // /look?k=late: the list's answer, waiting for the test
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('motion') || '', Number(u.searchParams.get('hold') || HOLD))); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    if (u.pathname === '/slow.png') { setTimeout(() => { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); }, Number(u.searchParams.get('ms')) || 0); return undefined; }
    if (u.pathname === '/look') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(look(u.searchParams.get('k') || '')); }
    if (u.pathname === '/api/frame/trending') {
        asked.push(Date.now());
        if (held) { held.push(res); return undefined; }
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

async function lookPage(browser, base, k) {
    const ctx = await browser.newContext();
    const p = await h.openPage(browser, ctx, { width: 1280, height: 800 });
    await p.send('Page.navigate', { url: `${base}/look?k=${k}` });
    await h.eventually(async () => { if (!(await p.evaluate('!!window.OVTrending'))) throw new Error('not started'); }, { timeout: 8000 });
    return { p, ctx };
}
const drawn = async (p) => { let s; await h.eventually(async () => { s = await p.evaluate(STATE); if (!s.shown) throw new Error(`not drawn ${JSON.stringify(s)}`); }, { timeout: 9000 }); return s; };
const INK = "(() => { const g = document.getElementById('q').nextElementSibling; return { color: g.style.color, font: g.style.font }; })()";

// The box's look changed after its line was drawn: by the next turn the line has the box's font and colour again, as on
// main (which placed every turn). Before this, only data-theme, class and style on <html> counted.
async function looks(browser, base) {
    const { p, ctx } = await lookPage(browser, base, '');
    try {
        await drawn(p);
        const was = await p.evaluate(INK);
        assert.deepStrictEqual([was.color, /sans-serif/.test(was.font)], ['rgb(17, 17, 17)', true], `the line starts in the box's look (${JSON.stringify(was)})`);
        const steps = [
            ['the Readable font (data-ov-font)', "document.documentElement.setAttribute('data-ov-font', 'readable')", (x) => /monospace/.test(x.font)],
            ['the device going dark (prefers-color-scheme)', null, (x) => x.color === 'rgb(0, 150, 0)'],
            ['a class on the body', "document.body.classList.add('dusk')", (x) => x.color === 'rgb(0, 0, 200)'],
            ['More contrast (data-ov-contrast)', "document.documentElement.setAttribute('data-ov-contrast', 'more')", (x) => x.color === 'rgb(200, 0, 0)'],
        ];
        for (const [what, js, ok] of steps) {
            if (js) await p.evaluate(`(${js}, true)`);
            else await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
            let x;
            await h.eventually(async () => { x = await p.evaluate(INK); if (!ok(x)) throw new Error('old look'); }, { timeout: 7000 }).catch(() => {});
            assert.ok(ok(x), `after ${what}, the line takes the box's look at its next turn (${JSON.stringify(x)})`);
        }
        return 'the line follows the Readable font, the device going dark, a body class and More contrast';
    } finally { await p.close(); await ctx.dispose(); }
}

// A line too wide only for its spacing: drawn smaller or sliding, as on main, never cut short at the box's edge.
async function spaced(browser, base, k) {
    const what = k === 'ls' ? 'letter-spaced, a canvas without letterSpacing' : 'the page spacing its words';
    const { p, ctx } = await lookPage(browser, base, k);
    try {
        let s = await drawn(p);
        await h.eventually(async () => { s = await p.evaluate(STATE); if (s.size === 16 && !s.long) throw new Error('not fitted yet'); }, { timeout: 2000 }).catch(() => {});
        assert.ok(s.fits || s.long, `${what}: the line fits or slides, never cut at the box's edge (${JSON.stringify(s)})`);
        return `${what}: ${s.long ? 'slides' : `drawn at ${s.size} px and fits`}`;
    } finally { await p.close(); await ctx.dispose(); }
}

// Chips opened while the list was on its way (clicked before the load, typed in and cleared) are drawn again once it is
// here: the page's heading, then the site's trending. Before, "On this page" stood alone until the box was focused again.
// late-list-focused-chip (review of 3912a34f): someone already on a chip (ArrowDown) when the list arrives keeps it, and
// Enter takes it ('enter'); back in the box (ArrowUp) the chips are drawn again with the list ('back'). Without the keys,
// the chips are drawn again at once.
const KEY = { ArrowDown: 40, ArrowUp: 38, Enter: 13, Backspace: 8 };
const press = async (p, key) => {
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: KEY[key], ...(key === 'Enter' ? { text: '\r' } : {}) });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: KEY[key] });
};
const FOCUS = "(() => { const a = document.activeElement; return { on: a && a.classList.contains('ovt-chip') ? a.textContent : a && a.id, value: document.getElementById('q').value }; })()";
async function lateChips(browser, base, then) {
    held = [];
    const { p, ctx } = await lookPage(browser, base, 'late');
    try {
        const at = await p.evaluate("(() => { const r = document.getElementById('q').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; })()");
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
        await h.eventually(async () => { if (!held || !held.length) throw new Error('not asked yet'); }, { timeout: 3000 });
        await p.send('Input.insertText', { text: 'a' });
        await press(p, 'Backspace');
        let s;
        await h.eventually(async () => { s = await p.evaluate(STATE); if (!s.chips.length) throw new Error(`no chips ${JSON.stringify(s)}`); }, { timeout: 3000 });
        assert.deepStrictEqual(s.chips, ['Cozy art streams'], `while the list is on its way, the page's heading alone (${JSON.stringify(s)})`);
        if (then) {
            await press(p, 'ArrowDown');
            assert.strictEqual((await p.evaluate(FOCUS)).on, 'Cozy art streams', 'ArrowDown moves onto the heading\'s chip');
        }
        const waiting = held; held = null;
        for (const res of waiting) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ trending: LIST.map((query) => ({ query })) })); }
        if (then) {
            // The list's arrival is seen by the box (its line is drawn), and the chip someone is on is still there, focused.
            await h.eventually(async () => { s = await p.evaluate(STATE); if (!s.shown) throw new Error('list not here yet'); }, { timeout: 3000 });
            await p.evaluate('new Promise((ok) => setTimeout(ok, 0))');
            s = await p.evaluate(STATE);
            const f = await p.evaluate(FOCUS);
            assert.deepStrictEqual([s.chips, f.on], [['Cozy art streams'], 'Cozy art streams'], `late-list-focused-chip: the list arrived, the focused chip stays (${JSON.stringify({ s, f })})`);
            if (then === 'enter') {
                await press(p, 'Enter');
                const t = await p.evaluate(FOCUS), open = await p.evaluate("document.querySelectorAll('.ovt-chips').length");
                // Taken as a click takes it: the box searches, and opens nothing under it (no deep dive, no chips).
                assert.deepStrictEqual([t.on, t.value, open], ['q', 'Cozy art streams', 0], `late-list-focused-chip: Enter takes the chip (${JSON.stringify({ t, open })})`);
                return 'a chip moved onto before the list arrived stays focused, and Enter takes it';
            }
            await press(p, 'ArrowUp');
            s = await p.evaluate(STATE);
            const b = await p.evaluate(FOCUS);
            assert.deepStrictEqual([b.on, s.chips], ['q', ['Cozy art streams', ...LIST]], `late-list-focused-chip: back in the box, the chips are drawn with the list (${JSON.stringify({ s, b })})`);
            // Detached while someone is on a chip: the chips go and the box gets its own words back, without an error.
            await press(p, 'ArrowDown');
            const d = await p.evaluate("(() => { const q = document.getElementById('q'), on = document.activeElement.textContent; let err = ''; try { OVTrending.detach(q); } catch (e) { err = e.name; } return { on, err, chips: document.querySelectorAll('.ovt-chips').length, placeholder: q.getAttribute('placeholder') }; })()");
            assert.deepStrictEqual(d, { on: 'Cozy art streams', err: '', chips: 0, placeholder: 'Find a shop' }, `detached with a chip focused (${JSON.stringify(d)})`);
            return 'a chip moved onto before the list arrived stays focused; back in the box, the chips are drawn with the list; detached from a chip, its words back';
        }
        await h.eventually(async () => { s = await p.evaluate(STATE); if (s.chips.length < 2) throw new Error('old chips'); }, { timeout: 3000 }).catch(() => {});
        assert.deepStrictEqual(s.chips, ['Cozy art streams', ...LIST], `the list arrived: the chips are drawn again with it (${JSON.stringify(s)})`);
        return 'chips opened before the list are drawn again with it';
    } finally { held = null; await p.close(); await ctx.dispose(); }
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
        report.push(await looks(browser, base));
        report.push(await spaced(browser, base, 'ls'));
        report.push(await spaced(browser, base, 'ws'));
        report.push(await lateChips(browser, base));
        report.push(await lateChips(browser, base, 'enter'));
        report.push(await lateChips(browser, base, 'back'));
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    console.log(`trending-waits-chrome:\n  ${report.join('\n  ')}`);
})().catch((err) => { console.error(err); process.exit(1); });
