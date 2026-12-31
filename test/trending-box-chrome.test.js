'use strict';
const serveCss = require('./helpers/serve-css');
// ov-trending.js in real headless Chrome (4.277.0; plan §AD.13 (1); the owner, 11-15: "it scrolls thru what's trending
// with a cool animation/effects in the search input itself … across all sites"): an empty search box shows "Try <term>"
// in the box itself, its placeholder kept as its name; the line moves on every few seconds (never with motion Off); Tab
// takes the line shown; typing hides it and clearing brings it back; a search sent from the box goes out as a beacon
// with the query and the site; focus opens the list as chips under the box (4.278.0: arrows, Escape, a chip searches);
// a box marked off, and a page whose list is empty, keep their own placeholder.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('trending-box-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const beacons = [];
let empty = false;
let held = null;   // while a list: the trending answers wait in it until the test lets them go (escape-before-list)
const page = (motion) => `<!doctype html><html lang="en"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Box</title><link rel="icon" href="data:,">
<style>body{margin:0;font:16px/1.4 sans-serif}form{position:relative;display:flex;gap:8px;padding:20px}input{flex:1;height:44px;padding:0 14px;font:inherit;border:1px solid #888;border-radius:10px}</style>
<script>window.OV_TRENDING_API = location.origin + '/api/frame';</script></head>
<body><form id="f" action="/search" onsubmit="event.preventDefault()"><input id="q" type="search" name="q" placeholder="What are you looking for?"><button>Go</button></form>
<p><input id="off" type="search" data-ov-trending="off" placeholder="Not a trending box"></p>
<form id="m" style="position:relative;display:flex;padding:20px" onsubmit="event.preventDefault()"><input id="muted" type="search" name="q" data-ov-trending placeholder="Search companies" style="color:rgb(98,105,129);background:#edf2fa"></form>
<script src="/ov-trending.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/' || u.pathname === '/off') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.pathname === '/off' ? 'off' : '')); }
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-trending.js'))); }
    if (u.pathname === '/api/frame/trending') {
        const answer = () => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ trending: empty ? [] : [{ query: 'synthesizers' }, { query: 'go live from a browser' }, { query: 'drum machines' }] }));
        };
        if (held) { held.push(answer); return undefined; }
        return answer();
    }
    if (u.pathname === '/api/frame/searched' && req.method === 'POST') {
        let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { beacons.push({ type: req.headers['content-type'], body: JSON.parse(b) }); res.writeHead(204); res.end(); });
        return undefined;
    }
    res.writeHead(404); return res.end();
});

const GHOST = `(() => { const g = document.querySelector('#q + .ovt-ghost'); const q = document.getElementById('q');
    return { shown: !!g && !g.hidden, text: g ? (g.querySelector('.ovt-line:last-child') || {}).textContent || '' : '', placeholder: q.getAttribute('placeholder'),
        label: q.getAttribute('aria-label'), offGhost: !!document.querySelector('#off + .ovt-ghost'), value: q.value }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390 });
        await p.goto(`${base}/`, { maxMs: 5000 });
        await new Promise((ok) => setTimeout(ok, 600));
        let s = await p.evaluate(GHOST);
        assert.deepStrictEqual([s.shown, s.text, s.placeholder, s.label, s.offGhost], [true, 'synthesizers', '', 'What are you looking for?', false], `the first trending search in the box (${JSON.stringify(s)})`);
        // UI note #506 (12-11): a box whose words are already muted (Trade's) drew its line at 2.4:1. Its line now reaches
        // 4.5:1 on its own background; a box with dark words keeps .62.
        const legible = await p.evaluate(`(() => {
            const rgb = (c) => (/rgba?\\(([^)]+)\\)/.exec(c) || [0, '0,0,0'])[1].split(/[\\s,/]+/).map(Number);
            const L = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
            const g = document.querySelector('#muted + .ovt-ghost'); const fg = rgb(getComputedStyle(g).color), bg = rgb(getComputedStyle(document.getElementById('muted')).backgroundColor);
            const o = Number(getComputedStyle(g).opacity); const seen = [0, 1, 2].map((i) => fg[i] * o + bg[i] * (1 - o));
            const ratio = (Math.max(L(seen), L(bg)) + 0.05) / (Math.min(L(seen), L(bg)) + 0.05);
            return { ratio, mutedOpacity: o, darkOpacity: Number(getComputedStyle(document.querySelector('#q + .ovt-ghost')).opacity) };
        })()`);
        assert.ok(legible.ratio >= 4.5, `a muted box's line reads (${JSON.stringify(legible)})`);
        assert.strictEqual(legible.darkOpacity, 0.62, 'a dark box keeps .62');
        await new Promise((ok) => setTimeout(ok, 3600));
        s = await p.evaluate(GHOST);
        assert.strictEqual(s.text, 'go live from a browser', 'it moves on to the next');

        // Arrived by keyboard (4.386.0, UI note #202): Tab is not taken, it moves on; the right arrow takes the line.
        // (This page has a touch pointer, where the key hint is never drawn.)
        const kb = await p.evaluate(`(() => { const q = document.getElementById('q'); q.focus();
            const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }); q.dispatchEvent(tab);
            const r = { tabTaken: tab.defaultPrevented, afterTab: q.value };
            const right = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }); q.dispatchEvent(right);
            r.rightTaken = right.defaultPrevented; r.afterRight = q.value;
            q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); q.blur(); return r; })()`);
        assert.deepStrictEqual([kb.tabTaken, kb.afterTab, kb.rightTaken, kb.afterRight], [false, '', true, 'go live from a browser'], `Tab into the box goes on, the arrow takes the line (${JSON.stringify(kb)})`);
        // Clicked into: Tab takes the line shown.
        await p.evaluate("(() => { const q = document.getElementById('q'); q.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); q.focus(); q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return true; })()");
        s = await p.evaluate(GHOST);
        assert.deepStrictEqual([s.value, s.shown, s.placeholder], ['go live from a browser', false, 'What are you looking for?'], 'Tab took it, the line went, the placeholder came back');
        // Sent: one beacon with the query and the site.
        await p.evaluate("(document.getElementById('f').requestSubmit(), true)");
        for (let i = 0; i < 40 && !beacons.length; i++) await new Promise((ok) => setTimeout(ok, 50));
        assert.strictEqual(beacons.length, 1, 'one beacon');
        assert.deepStrictEqual([beacons[0].body.q, beacons[0].body.site, /^text\/plain/.test(beacons[0].type)], ['go live from a browser', '127.0.0.1', true], 'text/plain, the query and the site');
        await p.evaluate("(document.getElementById('f').requestSubmit(), true)");
        await new Promise((ok) => setTimeout(ok, 300));
        assert.strictEqual(beacons.length, 1, 'the same query again within ten seconds is not counted twice');
        // Focus on the empty box: the chips under it; a chip fills the box and searches (a beacon).
        await p.evaluate("(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); q.blur(); q.focus(); return true; })()");
        await new Promise((ok) => setTimeout(ok, 100));
        let chips = await p.evaluate("(() => { const el = document.querySelector('.ovt-chips'); if (!el) return null; const r = el.getBoundingClientRect(); const q = document.getElementById('q').getBoundingClientRect(); return { head: el.querySelector('.ovt-chips-head').textContent, label: el.getAttribute('aria-label'), chips: [...el.querySelectorAll('.ovt-chip')].map((c) => c.textContent), below: r.top >= q.bottom, inside: r.left >= 0 && r.right <= innerWidth, h: Math.round(el.querySelector('.ovt-chip').getBoundingClientRect().height) }; })()");
        assert.ok(chips, 'focus opens the chips');
        // 4.287.0: the search just made here is remembered (on this device) and leads under Yours; Trending follows without it.
        assert.deepStrictEqual([chips.head, chips.label, chips.chips, chips.below, chips.inside], ['Yours', 'Suggestions', ['go live from a browser', 'synthesizers', 'drum machines'], true, true], JSON.stringify(chips));
        assert.ok(chips.h >= 40, `a chip is a target (${chips.h}px)`);
        // Arrow Down into them, Arrow Up back to the box, Escape closes.
        await p.evaluate("(() => { document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); return true; })()");
        assert.strictEqual(await p.evaluate('document.activeElement.textContent'), 'go live from a browser', 'Arrow Down: the first chip');
        await p.evaluate("(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); return true; })()");
        assert.strictEqual(await p.evaluate('document.activeElement.textContent'), 'synthesizers', 'Arrow Right: the next');
        await p.evaluate("(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()");
        assert.deepStrictEqual(await p.evaluate("[!!document.querySelector('.ovt-chips'), document.activeElement.id]"), [false, 'q'], 'Escape: closed, back in the box');
        // Typing closes them; clearing opens them again.
        await p.evaluate("(() => { const q = document.getElementById('q'); q.value = 'x'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
        assert.strictEqual(await p.evaluate("!!document.querySelector('.ovt-chips')"), false, 'typing closes the chips');
        await p.evaluate("(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
        assert.strictEqual(await p.evaluate("!!document.querySelector('.ovt-chips')"), true, 'cleared: the chips again');
        // A chip searches.
        const before = beacons.length;
        await p.evaluate("(document.querySelectorAll('.ovt-chip')[2].click(), true)");
        for (let i = 0; i < 40 && beacons.length === before; i++) await new Promise((ok) => setTimeout(ok, 50));
        assert.deepStrictEqual([await p.evaluate("document.getElementById('q').value"), beacons.length - before, beacons[beacons.length - 1].body.q, await p.evaluate("!!document.querySelector('.ovt-chips')")],
            ['drum machines', 1, 'drum machines', false], 'a chip fills the box, searches and closes');
        // Typing a question: Deep dive this, to Exchange's general deep dive of it (4.279.0); Arrow Down reaches it.
        await p.evaluate("(() => { const q = document.getElementById('q'); q.focus(); q.value = 'are heat pumps worth it'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
        const dive = await p.evaluate("(() => { const a = document.querySelector('.ovt-chips .ovt-dive'); return a ? { href: a.getAttribute('href'), text: a.querySelector('span').textContent } : null; })()");
        assert.deepStrictEqual(dive, { href: 'https://openvibe.exchange/deep-dive?q=are%20heat%20pumps%20worth%20it', text: 'Deep dive \u201care heat pumps worth it\u201d' }, JSON.stringify(dive));
        await p.evaluate("(() => { document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); return true; })()");
        assert.match(await p.evaluate('document.activeElement.className'), /ovt-dive/, 'Arrow Down: the deep dive link');
        await p.evaluate("(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()");
        assert.deepStrictEqual(await p.evaluate("[!!document.querySelector('.ovt-dive'), document.activeElement.id]"), [false, 'q'], 'Escape: closed, back in the box');
        await p.evaluate("(() => { const q = document.getElementById('q'); q.value = 'ab'; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
        assert.strictEqual(await p.evaluate("!!document.querySelector('.ovt-dive')"), false, 'two letters are not a question yet');
        // Cleared: the line comes back.
        await p.evaluate("(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return true; })()");
        s = await p.evaluate(GHOST);
        assert.strictEqual(s.shown, true, 'cleared: the trending line again');
        const over = await p.evaluate('document.documentElement.scrollWidth - innerWidth');
        assert.strictEqual(over, 0, 'nothing sticks out at 390');
        await p.close();

        // Motion Off: the first one, still.
        const still = await h.openPage(browser, context, { width: 390 });
        await still.goto(`${base}/off`, { maxMs: 5000 });
        await new Promise((ok) => setTimeout(ok, 4000));
        s = await still.evaluate(GHOST);
        assert.deepStrictEqual([s.shown, s.text], [true, 'drum machines'], 'motion Off: the first suggestion (your last search here: the chip above), never moving');
        await still.close();

        // escape-before-list (review of 3455f7e9): a question typed while the list is still on its way opens its deep dive;
        // Escape closes it, and the list's arrival never opens it again. The control: a fresh edit opens it.
        held = [];
        const slow = await h.openPage(browser, await browser.newContext(), { width: 390 });
        await slow.goto(`${base}/`, { maxMs: 5000 });
        await h.eventually(async () => { if (!(await slow.evaluate("!!document.querySelector('#q + .ovt-ghost')"))) throw new Error('not attached'); });
        await slow.evaluate("(document.getElementById('q').focus(), true)");
        await h.eventually(() => { if (!held.length) throw new Error('the list not asked for yet'); });
        await slow.send('Input.insertText', { text: 'abc' });
        assert.strictEqual(await slow.evaluate("(document.querySelector('.ovt-dive span') || {}).textContent || ''"), 'Deep dive \u201cabc\u201d', 'typed before the list: the deep dive');
        await slow.evaluate("(() => { document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); return true; })()");
        assert.match(await slow.evaluate('document.activeElement.className'), /ovt-dive/, 'Arrow Down: the deep dive link');
        await slow.evaluate("(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true; })()");
        assert.deepStrictEqual(await slow.evaluate("[!!document.querySelector('.ovt-dive'), document.activeElement.id]"), [false, 'q'], 'Escape: closed, back in the box');
        const answers = held; held = null; answers.forEach((go) => go());
        await h.eventually(async () => { if (!(await slow.evaluate('window.OVTrending.trending().length'))) throw new Error('the list not here yet'); });
        assert.deepStrictEqual(await slow.evaluate("[!!document.querySelector('.ovt-chips'), document.activeElement.id, document.getElementById('q').value]"), [false, 'q', 'abc'], 'the list arrived: the dismissed deep dive stays closed');
        await slow.send('Input.insertText', { text: 'd' });
        assert.strictEqual(await slow.evaluate("(document.querySelector('.ovt-dive span') || {}).textContent || ''"), 'Deep dive \u201cabcd\u201d', 'a fresh edit: the deep dive again');
        await slow.close();

        // Nothing trending: the box keeps its own placeholder.
        empty = true;
        const ctx2 = await browser.newContext();
        const bare = await h.openPage(browser, ctx2, { width: 390 });
        await bare.goto(`${base}/`, { maxMs: 5000 });
        await new Promise((ok) => setTimeout(ok, 600));
        s = await bare.evaluate(GHOST);
        assert.deepStrictEqual([s.shown, s.placeholder], [false, 'What are you looking for?'], 'an empty list draws nothing');
        await bare.close();
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    console.log('trending-box-chrome: the trending line in the box, moving on, Tab takes it, typing hides it, one beacon a search; chips on focus (arrows, Escape, a chip searches); Off is still; empty draws nothing');
})().catch((err) => { console.error(err); process.exit(1); });
