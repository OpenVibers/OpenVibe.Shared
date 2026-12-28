'use strict';
const serveCss = require('./helpers/serve-css');
// The box's suggestion is offered under it whatever order the focus and input listeners run in (12-28). In real Chrome, the menu
// (search.js) with ov-trending's line in its box:
//   - focused while the line shows, "Suggested" with that line drops under the box;
//   - the menu closed and opened again from the keyboard, the box focused at once: the line was hidden
//     while the menu was closed and ov-trending's own focus listener, which runs after the menu's, puts it back. The
//     same "Suggested" row shows, so the menu is the same size each time it opens (chat-embed-site-menu-chrome went red
//     on main at 62eb1ac9 on it: the burger's menu and the one beside Global chat differed by this row);
//   - typed and emptied, the line comes back from ov-trending's input listener, after the menu's, and is offered again;
//   - a box that lost focus offers nothing, also from the frame after its focus.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('search-suggested-focus-chrome: skipped (no Chrome)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const OPTS = `{ service: 'site', token: null, user: null, apiBase: 'https://openvibe.network', sibling: (n) => '/shared/' + n }`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(req.url.split('?')[0]);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Menu</title><link rel="icon" href="data:,"></head><body><script>
    try { localStorage.removeItem('ov_search_recent'); sessionStorage.clear(); } catch (e) {}
    window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
    </script><script src="/shared/search.js"></script><script>OpenVibeSearch.open(${OPTS});</script></body></html>`);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (p, expr, ms = 6000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
const LINE_UP = `(() => { const i = document.querySelector('.ovs.is-open .ovs-input'); return !!(i && window.OVTrending && OVTrending.current(i)); })()`;
// What shows under the box: the Suggested row's words, or null.
const SUGGESTED = `(() => { const r = document.querySelector('.ovs.is-open .ovs-recent'); const b = r && !r.hidden && r.querySelector('.ovs-recent-sug'); return b ? b.textContent.trim() : null; })()`;
const FRAMES = `new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-search-sug-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 1280, height: 900 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        assert.ok(await until(p, LINE_UP), 'the box shows its trending line');

        // Focused with the line up: its words are offered under the box.
        await p.evaluate(`document.querySelector('.ovs.is-open .ovs-input').focus(), true`);
        await p.evaluate(FRAMES);
        const first = await p.evaluate(SUGGESTED);
        assert.ok(first, 'focused, the box offers its line as Suggested');
        await p.evaluate(`document.querySelector('.ovs.is-open .ovs-input').blur(), true`);

        // Closed and opened again, the box focused in the same turn: the line is not back yet when the menu's own focus
        // listener looks, only once ov-trending's has run.
        await p.evaluate(`OpenVibeSearch.close(), true`);
        assert.ok(await until(p, `!document.querySelector('.ovs.is-open')`), 'closed');
        assert.ok(await until(p, `!!document.querySelector('.ovs .ovt-ghost[hidden]')`), 'the line is hidden while the menu is closed');
        await wait(400);
        // The last thing the person did was a key, so the menu keeps the box focused once it has opened (as Ctrl+K does).
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
        const atFocus = await p.evaluate(`(() => {
            OpenVibeSearch.open(${OPTS});
            const i = document.querySelector('.ovs.is-open .ovs-input');
            let hidden = null;
            i.addEventListener('focus', () => { hidden = document.querySelector('.ovs .ovt-ghost').hidden; }, { once: true, capture: true });
            i.focus();
            return { hidden, focused: document.activeElement === i };
        })()`);
        assert.deepStrictEqual(atFocus, { hidden: true, focused: true }, 'the box took focus while the line was still hidden (the case this file is about)');
        await p.evaluate(FRAMES);
        assert.ok(await p.evaluate(`document.activeElement === document.querySelector('.ovs.is-open .ovs-input')`), 'the box keeps the focus');
        assert.ok(await p.evaluate(LINE_UP), 'ov-trending put its line back');
        assert.strictEqual(await p.evaluate(SUGGESTED), first, 'the same Suggested row shows under the box');
        assert.strictEqual(await p.evaluate(`document.documentElement.scrollWidth > innerWidth`), false, 'no sideways scroll');

        // Typed and emptied again: the line comes back from ov-trending's input listener, after the menu's, and is offered.
        await p.send('Input.insertText', { text: 'x' });
        assert.strictEqual(await p.evaluate(SUGGESTED), null, 'words in the box: no Suggested');
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
        await p.evaluate(FRAMES);
        assert.strictEqual(await p.evaluate(`document.querySelector('.ovs.is-open .ovs-input').value`), '', 'emptied');
        assert.ok(await p.evaluate(LINE_UP), 'the line is back in the empty box');
        assert.strictEqual(await p.evaluate(SUGGESTED), await p.evaluate(`OVTrending.current(document.querySelector('.ovs.is-open .ovs-input')).query`), 'emptied, the box offers its line again');

        // Blurred, it goes, also from the frame after a focus.
        await p.evaluate(`(() => { const i = document.querySelector('.ovs.is-open .ovs-input'); i.blur(); i.focus(); i.blur(); return true; })()`);
        await p.evaluate(FRAMES);
        assert.strictEqual(await p.evaluate(SUGGESTED), null, 'a box that lost focus offers nothing');
        await p.close();
        console.log('search-suggested-focus-chrome: the box offers its line as Suggested whichever focus or input listener runs first');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
