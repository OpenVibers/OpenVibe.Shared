'use strict';
const serveCss = require('./helpers/serve-css');
// A site's search suggests from where it is (4.287.0; the owner, 11-16: "more curated based on the content on the page …
// intelligent … smart based on where it is and what it's being used for"). In a real headless Chrome at 390 px:
//   • the empty box's chips mix your recent searches here, the page's own titles (its main content, never its nav),
//     and the site's trending, each group labelled in the list (Yours, On this page, Trending), never in the box;
//   • a search made here is remembered on this device and comes first next time;
//   • a box for people (data-ov-trending="people") suggests the people on the page, not its headings.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('trending-content-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');

// ?fold: the page is folding and the section of headings is a folded block (a stand-in for ov-fold-first.js's OVFold: a
// block is open once it has data-ov-open, or once the page stops folding).
const FOLD = `<script>window.OVFold = { isOpen: (el) => { const b = el.closest('[data-ov-fold]'); return !b || b.hasAttribute('data-ov-open') || !document.documentElement.hasAttribute('data-ov-folding'); }, later: (el, key, fn) => fn };</script>`;
const page = (people, fold) => `<!doctype html><html${fold ? ' data-ov-folding' : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script>window.OV_TRENDING_API = location.origin + '/api/frame';</script>${fold ? FOLD : ''}</head>
<body style="margin:0;font:16px system-ui;background:#0b1220;color:#e6edf7">
<nav><h3>Menu</h3><h2>Settings</h2></nav>
<form id="f" action="/search" method="get" onsubmit="event.preventDefault()"><input id="q" name="q" type="search" placeholder="Search the streams" aria-label="Search"${people ? ' data-ov-trending="people"' : ''} style="width:300px;padding:8px 12px"></form>
<main><h1>Live now</h1><h2>Night speedruns<span class="ovk-count">35</span></h2><section${fold ? ' data-ov-fold="more"' : ''}><h3>Cozy art streams</h3><h3>Retro racing cup</h3></section>
<a href="/@ada">@ada</a> <a href="/@bo">@bo</a> <div hidden><h2>Hidden heading</h2></div></main>
<script src="/ov-trending.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/ov-trending.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, 'ov-trending.js'))); }
    if (u.pathname === '/api/frame/trending') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ trending: [{ query: 'speedrun world record' }, { query: 'lofi beats' }, { query: 'chess blitz' }] })); }
    res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.has('people'), u.searchParams.has('fold')));
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-trending-content-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, what, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await wait(60); } };
    // The chips in order: a label ("# Yours") or a suggestion.
    const chips = (p) => p.evaluate(`[...document.querySelectorAll('.ovt-chips > *')].map((c) => (c.classList.contains('ovt-chips-head') ? '# ' : '') + c.textContent.trim())`);
    // A real key first: chips open only once the visitor has touched the page (4.446.0).
    const focus = async (p) => { await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 }); return p.evaluate(`(() => { const i = document.getElementById('q'); i.blur(); i.focus(); return 1; })()`); };
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 6000 });
        await focus(p);
        await until(p, "document.querySelectorAll('.ovt-chips .ovt-chip').length > 0", 'chips under the empty box');
        assert.deepEqual(await chips(p), ['# On this page', 'Night speedruns', 'Cozy art streams', '# Trending', 'speedrun world record', 'lofi beats', 'chess blitz'],
            'the page\'s own titles (never its nav, never a hidden one, never a count badge glued on), then the site\'s trending');
        assert.equal(await p.evaluate("document.querySelector('.ovt-chips').getAttribute('aria-label')"), 'Suggestions');
        const line = await p.evaluate("(document.querySelector('.ovt-ghost .ovt-line') || {}).textContent || ''");
        assert.ok(!/On this page|Yours|Trending/.test(line), `the box's line never names where it came from ("${line}")`);
        // A search made here is remembered and comes first next time.
        await p.evaluate("(() => { const i = document.getElementById('q'); i.value = 'pixel art'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()");
        const q = await h.openPage(browser, ctx, { width: 390, height: 844 });
        await q.goto(`${base}/`, { maxMs: 6000 });
        await focus(q);
        await until(q, "document.querySelectorAll('.ovt-chips .ovt-chip').length > 0", 'chips on the next visit');
        const again = await chips(q);
        assert.deepEqual(again.slice(0, 2), ['# Yours', 'pixel art'], `your search first (${again.join(' | ')})`);
        assert.equal(again[2], '# On this page');
        // A box for people suggests the people on the page.
        const r = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await r.goto(`${base}/?people`, { maxMs: 6000 });
        await focus(r);
        await until(r, "document.querySelectorAll('.ovt-chips .ovt-chip').length > 0", 'chips in a people box');
        const people = await chips(r);
        assert.deepEqual(people.slice(0, 3), ['# On this page', 'ada', 'bo'], `the people on the page (${people.join(' | ')})`);
        assert.equal(await r.evaluate('document.documentElement.scrollWidth'), 390, 'nothing wider than the phone');
        // changed-heading-before-turn (review of 3455f7e9): a heading hidden after the first line is drawn but before the
        // first turn is not shown by the turn, and the arrow puts in the box what the line shows. The control, nothing
        // hidden, shows and puts in the second heading. A fresh context each: none of your searches here.
        const LINE = "((document.querySelector('#q + .ovt-ghost .ovt-line:last-child') || {}).textContent || '')";
        const turned = async (at, first, change) => {
            const t = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
            try {
                await t.goto(`${base}${at}`, { maxMs: 6000 });
                await until(t, `${LINE} === '${first}'`, 'the first line');
                if (change) await t.evaluate(`(${change}, 1)`);
                await until(t, `document.querySelectorAll('#q + .ovt-ghost .ovt-line').length === 1 && ${LINE} !== '${first}'`, 'the first turn, settled', 8000);
                const shown = await t.evaluate(LINE);
                await focus(t);
                await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
                await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
                return { shown, put: await t.evaluate("document.getElementById('q').value") };
            } finally { await t.close(); }
        };
        const HIDE = "document.querySelector('main section h3').hidden = true";
        assert.deepEqual(await turned('/', 'Night speedruns', HIDE), { shown: 'Retro racing cup', put: 'Retro racing cup' }, 'a heading hidden before the turn: the next one shown, and taken');
        assert.deepEqual(await turned('/', 'Night speedruns', null), { shown: 'Cozy art streams', put: 'Cozy art streams' }, 'nothing hidden: the second heading shown, and taken');
        // profile-link-before-turn (review of a7d4a20e): a people box's second profile link that loses its href after the
        // first line is drawn but before the first turn no longer qualifies: the turn shows, and the arrow takes, the
        // site's trending next, as when the list was read at each turn. The control keeps /@bo, shown and taken.
        const UNLINK = "document.querySelector('a[href=\"/@bo\"]').removeAttribute('href')";
        assert.deepEqual(await turned('/?people', 'ada', UNLINK), { shown: 'speedrun world record', put: 'speedrun world record' }, 'a profile link unlinked before the turn: not shown, not taken');
        assert.deepEqual(await turned('/?people', 'ada', null), { shown: 'bo', put: 'bo' }, 'the profile link kept: shown, and taken');
        // folded-block-opens-before-turn: a folded block's headings are not items until it opens; one that opens (or a page
        // that stops folding) after the first line is drawn but before the first turn gives its first heading to that turn.
        // The control, still folded, goes on to the site's trending.
        assert.deepEqual(await turned('/?fold', 'Night speedruns', "document.querySelector('[data-ov-fold]').setAttribute('data-ov-open', '')"), { shown: 'Cozy art streams', put: 'Cozy art streams' }, 'a folded block opened before the turn: its heading shown, and taken');
        assert.deepEqual(await turned('/?fold', 'Night speedruns', "document.documentElement.removeAttribute('data-ov-folding')"), { shown: 'Cozy art streams', put: 'Cozy art streams' }, 'the page unfolded before the turn: the heading shown, and taken');
        assert.deepEqual(await turned('/?fold', 'Night speedruns', null), { shown: 'speedrun world record', put: 'speedrun world record' }, 'still folded: the site\'s trending shown, and taken');
        console.log('trending-content-chrome: the page\'s titles, your searches here and the site\'s trending, each labelled; a people box suggests people');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
