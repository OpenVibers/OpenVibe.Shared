'use strict';
const serveCss = require('./helpers/serve-css');
// Shared#913 FIX: the Emoji panel's "My emotes" (ov-composer panel + ov-emotes mine read), in real Chrome at 390 px:
//   - opening shows My emotes signed in; every (re)open refetches (a changed set replaces the old rows);
//   - signed-out / failed reads clear the section (nothing stale survives an account switch);
//   - a stalled mine read never hides the public sets (base and mine render independently);
//   - a pending read from an earlier open never paints over the current one (generation guard), and a read that
//     lands while the panel is closed paints nothing (the menu's account switch closes it first);
//   - emote and emoji buttons are the panel's icon cell (main's rule since #1253: scripts/icon-button-css.js, 38 px),
//     each in its own cell, so no two targets overlap.
// No sleeps: each step waits for what it checks (the held read is delivered, then a task passes in the page).
// The emote APIs are stubbed in the page (window.fetch). Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// The emoji panel's cell, from the one recipe that writes it into ov-composer.css.
const CELL = parseFloat(require('../scripts/icon-button-css').COMPONENTS['ov-composer.css'].find((c) => c.selector === '.ovc-emoji button').size);
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('composer-emotes-mine-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/ov-composer.js' || u === '/ov-emotes.js' || u === '/ov-window.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, u.slice(1)))); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;padding:12px;padding-top:520px;background:#0b1220;color:#e6edf7;font-family:sans-serif"><div id="d"></div>
<script src="/ov-composer.js"></script>
<script>
window.__mine = { mode: 'list', list: [{ code: 'myPog', url: 'https://x.test/myPog.png', title: 'myPog' }], held: null };
window.fetch = async (url) => {
    url = String(url);
    if (url.includes('/api/emotes/mine')) {
        const m = window.__mine;
        if (m.mode === 'hang') return new Promise(() => {});
        if (m.mode === 'hold') { const list = m.list; return new Promise((resolve) => { m.held = () => resolve({ ok: true, json: async () => { m.delivered = true; return { emotes: list }; } }); }); }
        if (m.mode === '401') return { ok: false, status: 401, json: async () => ({}) };
        return { ok: true, json: async () => ({ emotes: m.list }) };
    }
    if (url.includes('/api/emotes/global')) return { ok: true, json: async () => ({ emotes: [{ code: 'ovVibe', url: 'https://x.test/ovVibe.svg', title: 'OpenVibe' }] }) };
    if (/\\/api\\/emotes\\/(7tv|bttv|ffz)/.test(url)) return { ok: true, json: async () => ({ emotes: [{ code: 'KEKW', url: 'https://x.test/k.webp', title: 'KEKW' }] }) };
    return { ok: false, status: 404, json: async () => ({}) };
};
window.box = OpenVibeComposer.mount(document.getElementById('d'), { preset: 'chat', id: 'c1', placeholder: 'Say hi', onSubmit: async () => true });
</script>`);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'composer-emotes-')) });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        // Polls the page (each evaluate is a round trip), no timer: fails after 6 s.
        const until = async (expr, what) => { const end = Date.now() + 6000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; } assert.fail(what); };
        // Releases the held read, waits until the page has its answer, then for one task: every promise step after it
        // (the composer's paint or its drop) has run by then.
        const releaseHeld = async () => {
            await page.evaluate(`window.__mine.held(); 1`);
            await until(`window.__mine.delivered === true`, 'the held read is delivered');
            await page.evaluate(`new Promise((r) => setTimeout(() => r(1), 0))`);
        };
        const btns = () => page.evaluate(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].map((b) => b.getAttribute('aria-label'))`);
        const untilBtn = (label) => until(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === '${label}')`, `button ${label} appears`);
        const toggle = () => page.evaluate(`document.querySelector('#d .ovt-c-tools > .ovc-t-emoji').click(); 1`);
        await until(`!!document.querySelector('#d .ovt-c-tools > .ovc-t-emoji')`, 'composer mounts with its Emoji button');

        // 1. First open: My emotes + OpenVibe's own, each a whole icon cell.
        await toggle();
        await until(`document.querySelectorAll('.ovc-emote-set').length >= 1 && [...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'myPog')`, 'first open shows My emotes');
        assert.ok((await btns()).includes('myPog'), 'signed-in mine codes offered');
        await untilBtn('OpenVibe');
        assert.ok((await btns()).includes('OpenVibe'), 'public set offered too');
        // Measured once the panel has settled: it opens with a small scale (ovc-in).
        await until(`document.querySelector('.ovc-emoji').getAnimations().every((x) => x.playState !== 'running')`, 'the panel settles');
        const size = await page.evaluate(`(() => { const b = [...document.querySelectorAll('.ovc-emoji button')].find((x) => x.getAttribute('aria-label') === 'myPog'); const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; })()`);
        assert.ok(Math.abs(size.w - CELL) <= 0.5 && Math.abs(size.h - CELL) <= 0.5, `emote buttons are ${CELL} px icon cells (${JSON.stringify(size)})`);
        // The emoji row: each target in its own cell, no neighbour's target over it.
        const overlap = await page.evaluate(`(() => {
            const r = [...document.querySelectorAll('.ovc-emoji > .ovc-emoji-btn')].map((b) => b.getBoundingClientRect());
            let worst = 0;
            for (let i = 1; i < r.length; i++) if (Math.abs(r[i].top - r[i - 1].top) < 1) worst = Math.max(worst, r[i - 1].right - r[i].left);
            return { worst, w: r[0].width, perRow: r.filter((x) => Math.abs(x.top - r[0].top) < 1).length };
        })()`);
        assert.ok(Math.abs(overlap.w - CELL) <= 0.5 && overlap.worst <= 0.01, `emoji targets are ${CELL} px and never overlap (${JSON.stringify(overlap)})`);
        assert.ok(overlap.perRow >= 8, `eight emoji to a row at 390 px (${JSON.stringify(overlap)})`);

        // 2. Reopen refetches: a changed set replaces the old rows.
        await toggle();
        await page.evaluate(`window.__mine.list = [{ code: 'newCode', url: 'https://x.test/new.png', title: 'newCode' }]; 1`);
        await toggle();
        await until(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'newCode')`, 'reopen shows the fresh mine set');
        assert.ok(!(await btns()).includes('myPog'), 'stale mine rows cleared on reopen');

        // 3. Signed-out read clears the section, public sets stay.
        await toggle();
        await page.evaluate(`window.__mine.mode = '401'; 1`);
        await toggle();
        await until(`![...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'newCode')`, 'signed-out reopen clears My emotes');
        await untilBtn('OpenVibe');
        assert.ok((await btns()).includes('OpenVibe'), 'public sets survive a signed-out mine read');

        // 4. A stalled mine read never hides the public sets.
        await toggle();
        await page.evaluate(`window.__mine.mode = 'hang'; 1`);
        await toggle();
        await until(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => (b.getAttribute('aria-label') || '').includes('ovVibe') || (b.getAttribute('aria-label') || '').includes('OpenVibe'))`, 'public sets render while mine hangs');
        assert.ok((await page.evaluate(`document.querySelector('.ovc-emoji:not([hidden])') !== null`)), 'panel open under stalled mine');

        // 5. A pending read from an earlier open never paints over the current one.
        await toggle();
        await page.evaluate(`window.__mine.mode = 'hold'; window.__mine.list = [{ code: 'staleCode', url: 'https://x.test/s.png', title: 'staleCode' }]; 1`);
        await toggle();   // open #N: mine fetch held
        await until(`typeof window.__mine.held === 'function'`, 'the mine read is asked for');
        await toggle();   // close
        await page.evaluate(`window.__mine.mode = 'list'; window.__mine.list = [{ code: 'gen2Code', url: 'https://x.test/g.png', title: 'gen2Code' }]; 1`);
        await toggle();   // open #N+1: fresh read
        await until(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'gen2Code')`, 'current open paints its own set');
        await releaseHeld();
        assert.ok(!(await btns()).includes('staleCode'), 'the earlier open\'s late read never paints');
        assert.ok((await btns()).includes('gen2Code'), 'current set intact after the stale release');

        // 6. A read that lands while the panel is closed (an account switch in the menu closes it) paints nothing,
        //    not even into the hidden panel; the next open asks again.
        await toggle();   // close
        await page.evaluate(`window.__mine.mode = 'list'; window.__mine.list = []; 1`);
        await toggle();   // open: mine is empty now (signed out)
        await until(`!document.querySelector('.ovc-emoji [data-ov-set="mine"]')`, 'an empty mine read leaves no My emotes');
        await toggle();   // close
        await page.evaluate(`window.__mine.mode = 'hold'; window.__mine.held = null; window.__mine.delivered = false; window.__mine.list = [{ code: 'oldAccount', url: 'https://x.test/o.png', title: 'oldAccount' }]; 1`);
        await toggle();   // open: the read is held
        await until(`typeof window.__mine.held === 'function'`, 'the held read is asked for');
        await page.evaluate(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); 1`);   // a tap outside (the menu) closes it
        assert.ok(await page.evaluate(`document.querySelector('.ovc-emoji').hidden`), 'a tap outside closes the panel');
        await releaseHeld();
        assert.ok(!(await page.evaluate(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'oldAccount')`)), 'a read landing in a closed panel paints nothing');
        await page.evaluate(`window.__mine.mode = 'list'; window.__mine.list = [{ code: 'newAccount', url: 'https://x.test/n.png', title: 'newAccount' }]; 1`);
        await toggle();   // open again: the new account's read
        await untilBtn('newAccount');
        assert.ok(!(await btns()).includes('oldAccount'), 'the old account\'s emotes never show');
        console.log('composer-emotes-mine-chrome: ok');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
