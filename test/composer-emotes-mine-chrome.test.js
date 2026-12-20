'use strict';
const serveCss = require('./helpers/serve-css');
// Shared#913 FIX: the Emoji panel's "My emotes" (ov-composer panel + ov-emotes mine read), in real Chrome at 390 px:
//   - opening shows My emotes signed in; every (re)open refetches (a changed set replaces the old rows);
//   - signed-out / failed reads clear the section (nothing stale survives an account switch);
//   - a stalled mine read never hides the public sets (base and mine render independently);
//   - a pending read from an earlier open never paints over the current one (generation guard);
//   - emote buttons are >=44px targets.
// The emote APIs are stubbed in the page (window.fetch). Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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
        if (m.mode === 'hold') return new Promise((resolve) => { m.held = () => resolve({ ok: true, json: async () => ({ emotes: m.list }) }); });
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
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await page.goto(base + '/', { maxMs: 5000 });
        const until = async (expr, what) => { const end = Date.now() + 6000; while (Date.now() < end) { const v = await page.evaluate(expr); if (v) return v; await wait(40); } assert.fail(what); };
        const btns = () => page.evaluate(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].map((b) => b.getAttribute('aria-label'))`);
        const untilBtn = (label) => until(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === '${label}')`, `button ${label} appears`);
        const toggle = () => page.evaluate(`document.querySelector('#d .ovt-c-tools > .ovc-t-emoji').click(); 1`);
        await until(`!!document.querySelector('#d .ovt-c-tools > .ovc-t-emoji')`, 'composer mounts with its Emoji button');

        // 1. First open: My emotes + OpenVibe's own, 44px targets.
        await toggle();
        await until(`document.querySelectorAll('.ovc-emote-set').length >= 1 && [...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'myPog')`, 'first open shows My emotes');
        assert.ok((await btns()).includes('myPog'), 'signed-in mine codes offered');
        await untilBtn('OpenVibe');
        assert.ok((await btns()).includes('OpenVibe'), 'public set offered too');
        const size = await page.evaluate(`(() => { const b = [...document.querySelectorAll('.ovc-emoji button')].find((x) => x.getAttribute('aria-label') === 'myPog'); const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; })()`);
        assert.ok(size.w >= 44 && size.h >= 44, `emote buttons are 44px targets (${JSON.stringify(size)})`);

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
        await wait(300);
        await toggle();   // close
        await page.evaluate(`window.__mine.mode = 'list'; window.__mine.list = [{ code: 'gen2Code', url: 'https://x.test/g.png', title: 'gen2Code' }]; 1`);
        await toggle();   // open #N+1: fresh read
        await until(`[...document.querySelectorAll('.ovc-emoji [aria-label]')].some((b) => b.getAttribute('aria-label') === 'gen2Code')`, 'current open paints its own set');
        await page.evaluate(`window.__mine.held && window.__mine.held(); 1`);
        await wait(600);
        assert.ok(!(await btns()).includes('staleCode'), 'the earlier open\'s late read never paints');
        assert.ok((await btns()).includes('gen2Code'), 'current set intact after the stale release');
        console.log('composer-emotes-mine-chrome: ok');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
