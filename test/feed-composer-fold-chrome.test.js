'use strict';
const serveCss = require('./helpers/serve-css');
// Polish F1 (12-20, the owner's phone: the feed composer "Ask your followers a question" + mic + plus + Post as one
// compact row that expands when tapped): a mounted post box starts folded to a single row (words, mic, +, Post; the
// name line and the other tools away); tapping in expands it (name line, two rows of words, every tool); words or a
// file keep it open; blurred and empty it folds again. A chat box never folds.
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
    if (u === '/ov-composer.js' || u === '/ov-window.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:16px;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="a"></div><div id="b"></div>
<script src="/ov-composer.js"></script>
<script>
OpenVibeComposer.tool('poll', { label: 'Poll', path: 'M5 20V10M12 20V4M19 20v-7', run: (ctx) => { ctx.insert('[poll] '); } });
window.post = OpenVibeComposer.mount(document.getElementById('a'), { preset: 'post', id: 'f1', user: { display_name: 'Alex Example' },
    placeholder: 'Ask your followers a question', tools: ['photo', 'file', 'emoji', 'voice', 'poll'], onSubmit: async () => true });
window.chat = OpenVibeComposer.mount(document.getElementById('b'), { preset: 'chat', id: 'f2', onSubmit: async () => true });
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
        const until = async (expr) => { const end = Date.now() + 5000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } return false; };
        assert.ok(await until(`!!(window.post && window.chat)`), 'both composers mount');
        await wait(300);

        // At rest: one compact row. The name line and the row tools (a site's own Poll here) are away; Post sits on the words' line.
        // (At 390 the composer's own container rule already folds row tools into the +; width 1280 is where this fold shows.)
        let s = await page.evaluate(STATE);
        assert.equal(s.folded, true, `a post box starts folded (${JSON.stringify(s)})`);
        assert.equal(s.head, false, 'the name line is folded away');
        assert.equal(s.rows, 1, 'the words are one line while folded');
        assert.ok(s.sameRow, 'the words and Post share the one row');
        assert.ok(s.send, 'Post is on the row');
        assert.ok(!s.tools.includes('Poll'), `the row tools fold away (${JSON.stringify(s.tools)})`);
        assert.ok(s.tools.every((t) => t === 'Speak' || String(t).startsWith('Add:')), `only the mic and the + stay (${JSON.stringify(s.tools)})`);
        assert.equal(s.overflow, 1280, 'nothing is wider than the page');
        assert.equal(await page.evaluate(`document.querySelector('#f1 textarea').placeholder`), 'Ask your followers a question', 'the folded row keeps its long placeholder (the CSS ellipsises it; no generic short form)');

        // Tapped: it expands (focus opens the name line, the second row of words and every tool).
        await page.evaluate(`document.querySelector('#f1 textarea').focus()`);
        assert.ok(await until(`!document.getElementById('f1').classList.contains('ovc-folded')`), 'tapping in expands the box');
        s = await page.evaluate(STATE);
        assert.equal(s.head, true, 'the name line is back');
        assert.equal(s.rows, 2, 'the words get their rows back');
        assert.ok(s.tools.includes('Poll'), `every tool is back (${JSON.stringify(s.tools)})`);

        // Words keep it open when the tap leaves; empty and blurred it folds again.
        await page.send('Input.insertText', { text: 'hello feed' });
        await page.evaluate(`document.activeElement.blur()`);
        await wait(200);
        s = await page.evaluate(STATE);
        assert.equal(s.folded, false, 'words in the box keep it expanded after blur');
        await page.evaluate(`(() => { const t = document.querySelector('#f1 textarea'); t.focus(); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); t.blur(); })()`);
        assert.ok(await until(`document.getElementById('f1').classList.contains('ovc-folded')`), 'empty and blurred it folds');

        // A file picked while folded opens the box and keeps it open; cleared and blurred it folds.
        await page.evaluate(`window.post.add([new File(['hi'], 'note.txt', { type: 'text/plain' })])`);
        assert.ok(await until(`!document.getElementById('f1').classList.contains('ovc-folded')`), 'a file opens the box');
        await page.evaluate(`(() => { window.post.clearFiles(); document.activeElement && document.activeElement.blur(); })()`);
        assert.ok(await until(`document.getElementById('f1').classList.contains('ovc-folded')`), 'cleared and blurred it folds');

        // A chat box never folds.
        await page.evaluate(`document.querySelector('#f2 textarea').focus()`);
        await page.evaluate(`document.activeElement.blur()`);
        await wait(200);
        assert.equal(await page.evaluate(`document.getElementById('f2').classList.contains('ovc-folded')`), false, 'a chat box stays as it is');

        await page.close();
        console.log('feed-composer-fold-chrome: folded to one row at rest, expands on tap/focus, words and files keep it open, empty blur folds, chat untouched, 1280 px (the 390 px container rule already folds row tools into the +, so tool visibility is judged here)');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e); process.exit(1); });
