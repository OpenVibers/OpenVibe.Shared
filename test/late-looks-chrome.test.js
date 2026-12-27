'use strict';
// The owner's phone, 12-25: "You can see it flash anytime you click anything": the menu's Vibe drew itself before ov-session.css
// was there, raw buttons and glyphs as wide as the screen. In a real Chrome with every stylesheet 1.2 s late: the panel is not
// seen until its look has arrived, then it is; what the server drew never goes away; a stylesheet that fails or never answers
// does not hide a piece for good; and a script the bar fetches brings its look along.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('late-looks-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..'), LATE = 1200, SHOTS = process.env.OV_SHOTS || '';
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const json = (res, body) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const runs = Array.from({ length: 8 }, (_, i) => ({ ref: `chat:c_${i}`, kind: 'chat', title: `Session number ${i + 1}`, status: 'done', created_at: '2026-12-25T20:00:00Z', updated_at: '2026-12-25T20:00:00Z', agent: { id: 'vibe', name: 'Vibe' } }));
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Late looks</title>
<style>html,body{margin:0;height:100%;background:#0b0f17;color:#e6edf7;font:15px system-ui} #host{height:570px;position:relative}</style>
<script src="/shared/navbar.js" defer></script></head><body><div class="ovrl-server" id="server">Drawn by the server</div><div id="host"></div></body></html>`;
const asked = [];
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), m = /^\/shared\/([a-z0-9-]+\.(js|css))$/.exec(u.pathname);
    asked.push(u.pathname);
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    // navbar.js as a release writes it: these looks have an address of their own (scripts/sibling-revs.js), so they are fetched along with their script.
    if (u.pathname === '/shared/navbar.js') { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8').replace('const SIBLING_REV = {', "const SIBLING_REV = { 'ov-picker.css': 'aaaa', 'ov-share.css': 'bbbb', 'ov-forms.css': 'cccc',")); }
    if (u.pathname === '/shared/ov-look.css') return void setTimeout(() => { res.writeHead(500); res.end(); }, 300);   // a look that fails
    if (u.pathname === '/shared/ov-stage.css') return undefined;                                                    // one that never answers
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        const send = () => { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }); res.end(fs.readFileSync(path.join(ROOT, m[1]))); };
        return m[2] === 'css' ? void setTimeout(send, LATE) : send();
    }
    if (u.pathname === '/api/frame/runs') return json(res, { runs, partial: [] });
    if (u.pathname === '/api/frame/actor') return json(res, { id: 'agt_1', name: 'Actor', status: 'ready', now: { cost_today: 0 }, caps: { usd_per_day: 1 } });
    if (u.pathname === '/api/v1/me/actions') return json(res, { buckets: { waiting: [] } });
    if (u.pathname === '/api/frame/run-options') return json(res, { agents: [{ id: 'auto', name: 'Auto', kind: 'auto' }] });
    if (u.pathname === '/api/frame/choices') return json(res, { groups: [] });
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-late-looks-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 }).catch(() => {});
        await h.eventually(async () => assert.ok(await p.evaluate('!!window.OpenVibeNavbar && document.readyState !== "loading"')), { timeout: 8000 });
        const shot = async (name) => fs.writeFileSync(path.join(SHOTS, name), Buffer.from((await p.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
        // How much of an element is seen: its own opacity times that of everything around it.
        await p.evaluate(`window.seen = (q) => { let el = typeof q === 'string' ? document.querySelector(q) : q, a = 1; if (!el) return null; for (; el && el.nodeType === 1; el = el.parentElement) a *= Number(getComputedStyle(el).opacity); return a; }, 1`);

        // The menu's Vibe, its script already here and its look on the way.
        await p.evaluate(`new Promise((ok) => { const s = document.createElement('script'); s.src = '/shared/ov-session.js'; s.onload = ok; document.head.appendChild(s); })`);
        const first = await p.evaluate(`new Promise((ok) => {
            window.__s = OpenVibeSession.mount(document.getElementById('host'), { base: location.origin + '/api/frame', token: 'signed-in-test', sibling: (f) => '/shared/' + f, actor: true, codes: true, actions: { base: location.origin }, starters: [['code', 'Build me a landing page']] });
            window.__s.drawer(true);
            requestAnimationFrame(() => requestAnimationFrame(() => ok({ seen: seen('.ovse'), styled: [...document.styleSheets].some((x) => /ov-session/.test(x.href || '')) })));
        })`);
        assert.deepStrictEqual(first, { seen: 0, styled: false }, 'drawn, and not seen while ov-session.css is on its way');
        if (SHOTS) { await pause(250); await shot('late-looks-waiting.png'); }
        // Every frame until the look is here, and the first ones after: never seen without it.
        const frames = await p.evaluate(`new Promise((ok) => { const out = []; const t0 = performance.now(); const step = () => {
            const styled = [...document.styleSheets].some((x) => /ov-session/.test(x.href || '')); out.push([seen('.ovse') > 0, styled]);
            if ((styled && out.length > 5 && seen('.ovse') === 1) || performance.now() - t0 > 6000) ok(out); else requestAnimationFrame(step); }; step(); })`);
        assert.ok(!frames.some(([shown, styled]) => shown && !styled), 'no frame shows it without its look');
        assert.strictEqual(await p.evaluate(`seen('.ovse')`), 1, 'and it is seen once the look is here');
        assert.ok(await p.evaluate(`document.querySelector('.ovse-actor') === null || document.querySelector('.ovse-actor').getBoundingClientRect().height < 160`), 'as it is meant to look');
        if (SHOTS) { await pause(900); await shot('late-looks-ready.png'); }

        // A script brings its look along (asked for with the script, before it runs), and the piece still links and wears it: a
        // look that is only on its way is not one that is worn (ov-share.js and ov-forms.js took one for the other).
        for (const [js, css, along] of [['ov-share.js', 'ov-share.css', 0], ['ov-forms.js', 'ov-forms.css', 0], ['ov-picker.js', 'ov-picker.css', 1]]) {
            const early = await p.evaluate(`new Promise((ok) => { document.querySelectorAll('link[href*="${css}"]').forEach((l) => l.remove()); const s = document.createElement('script'); s.src = '/shared/${js}?again'; document.head.appendChild(s);
                Promise.resolve().then(() => ok([...document.querySelectorAll('link[rel="preload"][as="style"][href*="${css}"]')].length)); })`);
            assert.strictEqual(early, along, along ? `${css} is asked for together with ${js}` : `${css} comes once, by the script's own address`);
            if (css === 'ov-picker.css') continue;   // linked when a picker opens
            await h.eventually(async () => assert.ok(await p.evaluate(`[...document.styleSheets].some((x) => (x.href || '').includes('${css}'))`), `${css} is worn, not only fetched`), { timeout: 6000 });
        }

        // What the server drew stays on screen while the same piece's look loads; a new one of its kind waits.
        const kept = await p.evaluate(`new Promise((ok) => { const a = document.createElement('div'); a.className = 'ovrl-new'; a.textContent = 'New'; document.body.appendChild(a);
            const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/shared/ov-related.css'; document.head.appendChild(l);
            requestAnimationFrame(() => requestAnimationFrame(() => ok([seen('#server'), seen('.ovrl-new')]))); })`);
        assert.deepStrictEqual(kept, [1, 0], 'the server\'s own stays, the new one waits');

        // A window locks the page (ovw-locked on <html>) while its look is on its way: the page stays and the window waits.
        const locked = await p.evaluate(`new Promise((ok) => { document.documentElement.classList.add('ovw-locked'); document.body.classList.add('ovw-under'); const a = document.createElement('div'); a.className = 'ovw'; a.textContent = 'Window'; document.body.appendChild(a);
            const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/shared/ov-window.css'; document.head.appendChild(l);
            requestAnimationFrame(() => requestAnimationFrame(() => ok([seen(document.documentElement), seen(document.body), seen('#server'), seen('.ovw'), document.documentElement.hasAttribute('data-ov-born')]))); })`);
        assert.deepStrictEqual(locked, [1, 1, 1, 0, false], 'the page itself is never held, and never counts as drawn by the server');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`seen('.ovw')`), 1), { timeout: 5000 });
        // What is not seen is not pressed: the focus stands on a menu's first item while the menu waits, and a real Enter does nothing; once it is seen, it works.
        await p.evaluate(`(() => { window.__hits = 0; const m = document.createElement('div'); m.className = 'ovtl-menu'; const b = document.createElement('button'); b.textContent = 'Stop it'; b.onclick = () => { window.__hits++; }; m.appendChild(b); document.body.appendChild(m);
            const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/shared/ov-timeline.css'; document.head.appendChild(l); b.focus(); })()`);
        const enter = async () => { await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: String.fromCharCode(13) }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); };
        await enter();
        assert.deepStrictEqual(await p.evaluate(`[window.__hits, seen('.ovtl-menu')]`), [0, 0], 'Enter on an item nobody can see presses nothing');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`seen('.ovtl-menu')`), 1), { timeout: 5000 });
        await enter();
        assert.strictEqual(await p.evaluate('window.__hits'), 1, 'and it works once the menu is seen');
        // Another host's stylesheet of the same name is none of ours, nor is one on an address somebody runs under ours.
        const other = await p.evaluate(`new Promise((ok) => { const a = document.createElement('div'); a.className = 'ovtb-other'; document.body.appendChild(a); const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://other.test/shared/ov-tabs.css'; document.head.appendChild(l); const l2 = document.createElement('link'); l2.rel = 'stylesheet'; l2.href = 'https://somebody.openvibe.link/shared/ov-tabs.css'; document.head.appendChild(l2);
            Promise.resolve().then(() => { const t = seen('.ovtb-other'); l.remove(); l2.remove(); ok(t); }); })`);
        assert.strictEqual(other, 1, 'another host\'s stylesheet holds nothing');

        // A look that fails, and one that never answers: the piece is seen all the same.
        const add = (cls, css) => p.evaluate(`new Promise((ok) => { const a = document.createElement('div'); a.className = '${cls}'; a.textContent = 'x'; document.body.appendChild(a);
            const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/shared/${css}'; document.head.appendChild(l); requestAnimationFrame(() => requestAnimationFrame(() => ok(seen('.${cls}')))); })`);
        assert.strictEqual(await add('ovlk-x', 'ov-look.css'), 0);
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`seen('.ovlk-x')`), 1, 'a look that failed hides nothing'), { timeout: 2500 });
        assert.strictEqual(await add('ovst-x', 'ov-stage.css'), 0);
        await pause(2500);
        assert.strictEqual(await p.evaluate(`seen('.ovst-x')`), 0, 'still waiting after 2.5 s');
        await h.eventually(async () => assert.strictEqual(await p.evaluate(`seen('.ovst-x')`), 1, 'four seconds at most'), { timeout: 4000 });
        console.log('late-looks-chrome: the menu\'s Vibe is never seen without its look; the server\'s markup stays; a lost stylesheet hides nothing');
    } finally {
        await browser.close().catch(() => {});
        server.closeAllConnections && server.closeAllConnections(); server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
