'use strict';
const serveCss = require('./helpers/serve-css');
// Shared#913 FIX: the Emoji panel's "My emotes" (ov-composer panel + ov-emotes mine read), in real Chrome at 390 px:
//   - opening shows My emotes signed in; every (re)open refetches (a changed set replaces the old rows);
//   - signed-out / failed reads clear the section (nothing stale survives an account switch);
//   - a stalled mine read never hides the public sets (base and mine render independently);
//   - a pending read from an earlier open never paints over the current one (generation guard), and a read that
//     lands while the panel is closed paints nothing (the menu's account switch closes it first);
//   - on a touch screen (the harness's 390 px is one) every emote and emoji button answers a hit test across a whole
//     44 px, measured with elementFromPoint from its centre outwards (the contiguous extent, not the cell's width);
//   - auth-change-invalidates-open-panel: a confirmed identity change (the navbar's session answer) clears an open
//     panel's My emotes at once and asks again for the new person; a confirmed absence drops a held read; an account
//     switch or auth change clears the rows too; the public sets stay through all of it.
// No sleeps: each step waits for what it checks (the held read is delivered, then a task passes in the page).
// The emote APIs are stubbed in the page (window.fetch). Skipped without Chrome.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
// A finger's target (WCAG 2.5.5, the coarse cell of scripts/icon-button-css.js).
const TOUCH = 44;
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
        assert.ok(await page.evaluate(`matchMedia('(pointer: coarse)').matches`), 'the 390 px page is a touch screen');
        // The hit area each button really answers: from its centre outwards, a quarter pixel at a time, while
        // elementFromPoint is the button or what is in it (a neighbour drawn over it, or a gap, ends the run).
        const hits = (pick) => page.evaluate(`(() => {
            const b = (${pick})();
            b.scrollIntoView({ block: 'center', inline: 'nearest' });
            const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
            const on = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === b || b.contains(e)); };
            const run = (dx, dy) => { let d = 0; while (d < 60 && on(cx + (d + 0.25) * dx, cy + (d + 0.25) * dy)) d += 0.25; return d; };
            return { name: b.getAttribute('aria-label'), w: run(-1, 0) + run(1, 0), h: run(0, -1) + run(0, 1), centre: on(cx, cy) };
        })()`);
        const targets = [
            await hits(`() => [...document.querySelectorAll('.ovc-emoji button')].find((x) => x.getAttribute('aria-label') === 'myPog')`),
            await hits(`() => [...document.querySelectorAll('.ovc-emoji button')].find((x) => x.getAttribute('aria-label') === 'OpenVibe')`),
            await hits(`() => document.querySelectorAll('.ovc-emoji > .ovc-emoji-btn')[1]`),
            await hits(`() => document.querySelectorAll('.ovc-emoji > .ovc-emoji-btn')[4]`),
        ];
        const short = targets.filter((t) => !t.centre || t.w < TOUCH || t.h < TOUCH);
        assert.deepEqual(short, [], `every emote and emoji button answers across ${TOUCH} px on a touch screen (${JSON.stringify(targets)})`);
        const perRow = await page.evaluate(`(() => { const r = [...document.querySelectorAll('.ovc-emoji > .ovc-emoji-btn')].map((b) => b.getBoundingClientRect()); return r.filter((x) => Math.abs(x.top - r[0].top) < 1).length; })()`);
        assert.ok(perRow >= 8, `eight emoji to a row at 390 px (${perRow})`);
        await page.evaluate(`document.querySelector('.ovc-emoji').scrollTop = 0; 1`);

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

        // 7. auth-change-invalidates-open-panel. The panel stays open throughout (nothing taps outside it): the
        //    navbar confirms another person, and their rows replace the last person's without a reopen.
        const auth = (user) => page.evaluate(`document.dispatchEvent(new CustomEvent('openvibe-navbar-auth', { detail: { user: ${JSON.stringify(user)}, token: null } })); 1`);
        const has = async (code) => (await btns()).includes(code);
        await page.evaluate(`window.__mine.list = [{ code: 'personB', url: 'https://x.test/b.png', title: 'personB' }]; 1`);
        assert.ok(!(await page.evaluate(`document.querySelector('.ovc-emoji').hidden`)) && await has('newAccount'), 'open, showing the first person\'s emotes');
        await auth({ id: 'usr_B', username: 'b' });
        assert.ok(!(await has('newAccount')), 'a confirmed identity change clears the open panel\'s My emotes at once');
        await untilBtn('personB');
        assert.ok(await has('OpenVibe'), 'the public sets stay through an identity change');
        // The same person confirmed again changes nothing (no flicker, no second read).
        await auth({ id: 'usr_B', username: 'b' });
        assert.ok(await has('personB'), 'the same person again keeps their rows');
        // A held private read, then the navbar confirms nobody is signed in: the read is dropped, nothing paints.
        await toggle();   // close
        await page.evaluate(`window.__mine.mode = 'hold'; window.__mine.held = null; window.__mine.delivered = false; window.__mine.list = [{ code: 'heldOld', url: 'https://x.test/h.png', title: 'heldOld' }]; 1`);
        await toggle();   // open: the read is held
        await until(`typeof window.__mine.held === 'function'`, 'the held read is asked for');
        await auth(null);
        await releaseHeld();
        assert.ok(!(await page.evaluate(`document.querySelector('.ovc-emoji').hidden`)), 'the panel is still open');
        assert.ok(!(await has('heldOld')), 'a read held across a confirmed absence never paints');
        await untilBtn('OpenVibe');
        // An account switch, or an auth change, said on the window: the open panel's rows go too.
        await toggle(); await page.evaluate(`window.__mine.mode = 'list'; window.__mine.list = [{ code: 'personD', url: 'https://x.test/d.png', title: 'personD' }]; 1`); await toggle();
        await untilBtn('personD');
        await page.evaluate(`window.dispatchEvent(new Event('openvibe-auth-changed')); 1`);
        assert.ok(!(await has('personD')), 'an auth change clears My emotes in the open panel');
        assert.ok(await has('OpenVibe'), 'and leaves the public sets');
        await toggle(); await toggle();
        await untilBtn('personD');
        await page.evaluate(`document.dispatchEvent(new CustomEvent('openvibe-switch-account', { detail: { accountId: 'x' } })); 1`);
        assert.ok(!(await has('personD')), 'an account switch clears My emotes in the open panel');
        console.log('composer-emotes-mine-chrome: ok');
    } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
