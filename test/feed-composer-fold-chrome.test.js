'use strict';
const serveCss = require('./helpers/serve-css');
// Polish F1 (12-20, the owner's phone: the feed composer "Ask your followers a question" + mic + plus + Post as one
// compact row that expands when tapped) and its review round: a mounted post box starts folded to a single row
// (words, mic, +, Post; the name line and the other tools away); tapping in expands it (name line, two rows of
// words, every tool); words, a file, a running send or an open picker keep it open; empty and left alone — by
// blur to nowhere or to another control — it folds again. A pointer pressing a folded tool must not move it
// before the click lands (the first Mic/Add tap counts). A chat box never folds. No fixed sleeps: every state
// is polled until it holds, so the hosted Windows run settles the same way.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
assert.doesNotThrow(() => require('../ov-composer'), 'ov-composer.js loads (browser-only: Node takes the early return)');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-composer-fold-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-window.js' || u === '/ov-picker.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="a"></div><div id="b"></div><button id="outside" type="button">outside the box</button>
<script src="/ov-composer.js"></script>
<script>
OpenVibeComposer.tool('poll', { label: 'Poll', path: 'M5 20V10M12 20V4M19 20v-7', run: (ctx) => { ctx.insert('[poll] '); } });
window.post = OpenVibeComposer.mount(document.getElementById('a'), { preset: 'post', id: 'f1', user: { display_name: 'Alex Example' },
    placeholder: 'Ask your followers a question', tools: ['photo', 'file', 'emoji', 'voice', 'poll'],
    audience: { name: 'audience', label: 'Who can see it', options: [['public', 'Everyone'], ['followers', 'Followers']], value: 'public' },
    onSubmit: async () => true });
window.chat = OpenVibeComposer.mount(document.getElementById('b'), { preset: 'chat', id: 'f2', onSubmit: async () => true });
window.__clicks = [];
const f1 = document.getElementById('f1');
f1.querySelector('.ovc-mic').addEventListener('click', () => window.__clicks.push('mic'));
f1.querySelector('.ovc-more').addEventListener('click', () => window.__clicks.push('add'));
</script>`);
});
const STATE = `(() => { const f = document.getElementById('f1'); const ta = f.querySelector('textarea'), head = f.querySelector('.ovc-head');
    const send = f.querySelector('[data-ovt-send]'); const tr = ta.getBoundingClientRect(), sr = send.getBoundingClientRect();
    const visible = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).display !== 'none';
    return { folded: f.classList.contains('ovc-folded'), head: visible(head), rows: ta.rows,
        sameRow: Math.abs((tr.top + tr.height / 2) - (sr.top + sr.height / 2)) <= 16 && tr.right <= sr.left + 1,
        tools: [...f.querySelectorAll('.ovt-c-tools .ovt-btn')].filter(visible).map((b) => b.getAttribute('aria-label')),
        send: visible(send), overflow: document.documentElement.scrollWidth }; })()`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-fold-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr, label) => { const end = Date.now() + 8000; while (Date.now() < end) { const v = await page.evaluate(expr).catch(() => false); if (v) return v; await wait(40); } assert.fail(label || ('timed out waiting for: ' + expr)); };
        const folded = () => page.evaluate(STATE);
        const refold = async (label) => { await page.evaluate(`(() => { const t = document.querySelector('#f1 textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); window.post.clearFiles(); document.activeElement && document.activeElement.blur(); })()`);
            await until(`document.getElementById('f1').classList.contains('ovc-folded')`, label || 'empty box folds again'); };
        const relRect = async (sel) => page.evaluate(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(), f = document.getElementById('f1').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left - f.left, top: r.top - f.top }; })()`);
        const mouseAt = async (sel) => { const c = await relRect(sel); const abs = await page.evaluate(`(() => { const r = document.getElementById('f1').getBoundingClientRect(); return { left: r.left, top: r.top }; })()`);
            await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 }); return { ...c, abs }; };
        const mouseUp = async (c) => { await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 }); };
        assert.ok(await until(`!!(window.post && window.chat)`, 'both composers mount'));
        await until(`document.getElementById('f1').classList.contains('ovc-folded')`, 'the post box settles folded');

        // At rest: one compact row. The name line and the row tools (a site's own Poll here) are away; Post sits on the words' line.
        // (At 390 the composer's own container rule already folds row tools into the +; width 1280 is where this fold shows.)
        let s = await folded();
        assert.equal(s.folded, true, `a post box starts folded (${JSON.stringify(s)})`);
        assert.equal(s.head, false, 'the name line is folded away');
        assert.equal(s.rows, 1, 'the words are one line while folded');
        assert.ok(s.sameRow, 'the words and Post share the one row');
        assert.ok(s.send, 'Post is on the row');
        assert.ok(!s.tools.includes('Poll'), `the row tools fold away (${JSON.stringify(s.tools)})`);
        assert.ok(s.tools.every((t) => t === 'Speak' || String(t).startsWith('Add:')), `only the mic and the + stay (${JSON.stringify(s.tools)})`);
        assert.equal(s.overflow, 1280, 'nothing is wider than the page');
        assert.equal(await page.evaluate(`document.querySelector('#f1 textarea').placeholder`), 'Ask your followers a question', 'the folded row keeps its long placeholder (the CSS ellipsises it; no generic short form)');

        // Pointer row (review round 2, bug 1): pressing the folded Mic must not move it before the click lands.
        let c = await mouseAt('#f1 .ovc-mic');
        s = await folded();
        assert.equal(s.folded, true, 'still folded while the pointer is down on the mic');
        const heldRect = await relRect('#f1 .ovc-mic');
        assert.ok(Math.abs(heldRect.left - c.left) <= 6 && Math.abs(heldRect.top - c.top) <= 6, `the mic has not moved under the pointer (form-relative ${heldRect.left.toFixed(1)},${heldRect.top.toFixed(1)} vs ${c.left.toFixed(1)},${c.top.toFixed(1)})`);
        await mouseUp(c);
        assert.ok(await until(`window.__clicks.includes('mic')`, 'the first Mic tap lands its click'), 'the first Mic tap lands its click');
        await refold('after the mic tap, empty and blurred it folds');

        // Pointer row, Add: the same press must keep the + put until its click opens the tray tools.
        c = await mouseAt('#f1 .ovc-more');
        s = await folded();
        assert.equal(s.folded, true, 'still folded while the pointer is down on the +');
        await mouseUp(c);
        assert.ok(await until(`window.__clicks.includes('add')`, 'the first Add tap lands its click'), 'the first Add tap lands its click');
        await refold('after the + tap, empty and blurred it folds');

        // Tapped: it expands (focus opens the name line, the second row of words and every tool).
        await page.evaluate(`document.querySelector('#f1 textarea').focus()`);
        await until(`!document.getElementById('f1').classList.contains('ovc-folded')`, 'tapping in expands the box');
        s = await folded();
        assert.equal(s.head, true, 'the name line is back');
        assert.equal(s.rows, 2, 'the words get their rows back');
        assert.ok(s.tools.includes('Poll'), `every tool is back (${JSON.stringify(s.tools)})`);

        // Words keep it open when the tap leaves; empty and blurred it folds again.
        await page.send('Input.insertText', { text: 'hello feed' });
        await page.evaluate(`document.activeElement.blur()`);
        await until(`document.activeElement === document.body`, 'the tap leaves the box');
        assert.equal((await folded()).folded, false, 'words in the box keep it expanded after blur');
        await refold();

        // Leaving by another control folds an empty box too (review round 2, bug 2a), not only blur to nowhere.
        await page.evaluate(`document.querySelector('#f1 textarea').focus()`);
        await until(`!document.getElementById('f1').classList.contains('ovc-folded')`, 'focused again, expanded');
        await page.evaluate(`document.getElementById('outside').focus()`);
        await until(`document.getElementById('f1').classList.contains('ovc-folded')`, 'focus on another control folds the empty box');

        // A picker holding focus keeps the empty box open behind it (bug 2's other side); closed, blur folds it.
        await page.evaluate(`document.querySelector('#f1 textarea').focus()`);
        await until(`!document.getElementById('f1').classList.contains('ovc-folded')`, 'expanded for the picker row');
        await page.evaluate(`document.querySelector('#f1 .ovc-chip').click()`);
        await until(`!!document.querySelector('.ovp')`, 'the audience picker opens');
        await page.evaluate(`document.getElementById('outside').focus()`);
        for (let i = 0; i < 12; i++) { assert.equal((await folded()).folded, false, 'an open picker holds the box open'); await wait(60); }
        await page.evaluate(`(() => { const i = document.querySelector('.ovp input, .ovp'); i && i.focus(); })()`);
        await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
        await until(`!document.querySelector('.ovp')`, 'the picker closes on Escape');
        await page.evaluate(`document.getElementById('outside').focus()`);
        await until(`document.getElementById('f1').classList.contains('ovc-folded')`, 'picker closed and focus gone, the empty box folds');

        // A file picked while folded opens the box and keeps it open; cleared and blurred it folds.
        await page.evaluate(`window.post.add([new File(['hi'], 'note.txt', { type: 'text/plain' })])`);
        await until(`!document.getElementById('f1').classList.contains('ovc-folded')`, 'a file opens the box');
        await refold('cleared and blurred it folds');

        // A running send holds the folded box open from empty (bug 2b: work starting unfolds it); stopped, it folds.
        assert.equal((await folded()).folded, true, 'folded before the run row');
        await page.evaluate(`window.post.setRunning(true)`);
        await until(`!document.getElementById('f1').classList.contains('ovc-folded')`, 'work starting unfolds the empty box');
        await page.evaluate(`window.post.setRunning(false)`);
        await until(`document.getElementById('f1').classList.contains('ovc-folded')`, 'work stopped and idle, the empty box folds');

        // A chat box never folds.
        await page.evaluate(`document.querySelector('#f2 textarea').focus()`);
        await page.evaluate(`document.activeElement.blur()`);
        await until(`document.activeElement === document.body`, 'the chat tap leaves');
        assert.equal(await page.evaluate(`document.getElementById('f2').classList.contains('ovc-folded')`), false, 'a chat box stays as it is');

        await page.close();
        console.log('feed-composer-fold-chrome: folded row at rest, pointer taps land (mic/Add unmoved under the pointer), expand on focus, words/files/run/picker hold it open, empty folds on any leaving, chat untouched, 1280 px (390 px container rule judged by the overlay suite)');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
