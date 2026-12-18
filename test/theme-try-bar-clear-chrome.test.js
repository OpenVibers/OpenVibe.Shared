'use strict';
const serveCss = require('./helpers/serve-css');
// The "Trying <theme>" bar keeps clear of the thing you type into (4.428.0; Codex's UI notes #736 #743, 12-13: at 390 px
// the bar sat at the bottom over Chat's message field, a tap at the field's centre landed on Use it, and on /r/food it
// covered the sticky Sign in). In real Chrome at 390 px, with a page that has a navbar at the top and a composer fixed at
// the bottom, ?ov-try=abyss shows the bar under the navbar, the composer's field and button answer a tap at their centres,
// and the bar's own buttons are 44 px targets. 4.439.0 (Codex's UI notes: the bar lay over each page's first row): the bar
// takes its own room, so the page's first line answers a tap at its centre, with a fixed navbar and with an in-flow one.
// 4.442.0 (the owner, 12-15: "why so much empty/wasted space at the top of a lot of websites"): it takes no room. Where
// the navbar's middle is wide enough it sits there; otherwise it floats 12 px above whatever is fixed at the bottom (the
// composer here), so the first line is neither covered nor pushed down and the composer still answers its taps.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('theme-try-bar-clear-chrome: skipped'); process.exit(0); }

const root = path.join(__dirname, '..');
const pageFixed = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/theme-loader.js"></script>
<style>html,body{margin:0;background:#0b0f17;color:#e8ecf3;font:15px system-ui}
#nav{position:fixed;top:0;left:0;right:0;height:56px;background:#141a26}
#feed{padding:72px 16px 120px}#feed p{margin:0 0 12px}
#composer{position:fixed;left:0;right:0;bottom:0;display:flex;gap:8px;padding:10px 12px;background:#101622}
#composer input{flex:1;min-width:0;height:44px}#composer button{width:44px;height:44px}</style></head>
<body><div id="nav"></div><main id="feed">${'<p>A line of the conversation.</p>'.repeat(30)}</main>
<form id="composer"><input id="msg" placeholder="Message"><button id="send" type="button">Send</button></form></body></html>`;
// A site whose navbar is in the page's flow (Shared's #navbar-mount, sticky), its first row right under it.
const pageFlow = pageFixed.replace('#nav{position:fixed;top:0;left:0;right:0;height:56px;background:#141a26}', '#navbar-mount{position:sticky;top:0;height:56px;background:#141a26;z-index:5}')
    .replace('#feed{padding:72px 16px 120px}', '#feed{padding:8px 16px 120px}').replace('<div id="nav"></div>', '<div id="navbar-mount"></div>');
// Shared's navbar markup with a wide empty middle (a desktop width): the bar sits in it.
const pageNav = pageFlow.replace('<div id="navbar-mount"></div>', '<div id="navbar-mount"><nav class="openvibe-navbar" style="display:flex;align-items:center;height:56px;padding:0 16px"><div style="width:140px">Brand</div><div class="openvibe-navbar-spacer" style="flex:1"></div><div style="width:90px">Me</div></nav></div>');
// 4.458.0: the same phone page with a short tuck delay, to see the bar tuck into its edge tab and open again.
const pageTuck = pageFixed.replace('<script src="/theme-loader.js"></script>', '<script>window.__ovTryTuckMs = 500;</script><script src="/theme-loader.js"></script>');
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' || p === '/flow' || p === '/nav' || p === '/tuck') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(p === '/nav' ? pageNav : p === '/flow' ? pageFlow : p === '/tuck' ? pageTuck : pageFixed); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(404); res.end();
});

const look = `(() => {
    const bar = document.getElementById('ov-try-bar');
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    const hit = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return at === e || e.contains(at); };
    const buttons = [...bar.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => { const x = b.getBoundingClientRect(); return [b.textContent, Math.round(x.width), Math.round(x.height)]; });
    const first = document.querySelector('#feed p'); const f = first.getBoundingClientRect(); const fat = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), text: bar.textContent, field: hit('msg'), send: hit('send'), buttons, width: document.documentElement.scrollWidth,
        firstTop: Math.round(f.top), firstShown: fat === first, place: bar.getAttribute('data-place'),
        composerTop: document.getElementById('composer') ? Math.round(document.getElementById('composer').getBoundingClientRect().top) : null,
        inSpacer: !!bar.closest('.openvibe-navbar-spacer') };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'try-bar-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`http://127.0.0.1:${server.address().port}/?ov-try=abyss`, { maxMs: 8000 });
        let m;
        await h.eventually(async () => {
            m = await p.evaluate(look);
            assert.ok(m, 'the bar is shown');
            assert.match(m.text, /Trying Abyss/);
        }, { timeout: 6000 });
        assert.strictEqual(m.place, 'float', 'no navbar middle at 390 px: it floats');
        assert.ok(m.top > 56 && m.bottom <= m.composerTop - 8, `above the composer, under the navbar (bar ${m.top}-${m.bottom}, composer at ${m.composerTop})`);
        assert.strictEqual(m.field, true, 'a tap at the message field\'s centre reaches the field');
        assert.strictEqual(m.send, true, 'and at Send\'s centre reaches Send');
        assert.ok(m.buttons.every(([, , hgt]) => hgt >= 44), `the bar's buttons are 44 px tall: ${JSON.stringify(m.buttons)}`);
        assert.strictEqual(m.width, 390, 'no sideways scroll');
        assert.ok(m.firstShown, `the page's first line answers a tap at its centre (line at ${m.firstTop})`);
        // A navbar in the page's flow: the first line is where it would be without the bar (no row of its own).
        await p.goto(`http://127.0.0.1:${server.address().port}/flow?ov-try=abyss`, { maxMs: 8000 });
        let n;
        await h.eventually(async () => { n = await p.evaluate(look); assert.ok(n && n.place, 'the bar is shown'); }, { timeout: 6000 });
        assert.strictEqual(n.firstTop, 64, `the first line is not pushed down (at ${n.firstTop}: 56 px navbar + 8 px)`);
        assert.ok(n.firstShown && n.bottom <= n.composerTop - 8, `clear of the first line and of the composer (bar ${n.top}-${n.bottom})`);
        assert.strictEqual(n.width, 390, 'no sideways scroll');
        // 4.458.0 (UI notes #1874, #1876, #1877): floating on a phone, the bar tucks into a 44 px tab at the right edge a
        // few seconds in, so a page's own controls that are not fixed (a submit button, a chat frame's composer) answer a
        // tap at their centre; a tap on the tab opens the bar again with its two buttons.
        await p.goto(`http://127.0.0.1:${server.address().port}/tuck?ov-try=abyss`, { maxMs: 8000 });
        let t;
        await h.eventually(async () => { t = await p.evaluate(`(() => { const b = document.getElementById('ov-try-bar'); if (!b) return null; const r = b.getBoundingClientRect(); return { tucked: b.hasAttribute('data-tucked'), left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }; })()`); assert.ok(t && t.tucked, 'the bar tucks'); }, { timeout: 6000 });
        assert.ok(t.w <= 48 && t.right === 390 && t.h >= 44, `a 44 px tab at the right edge (${JSON.stringify(t)})`);
        const tm = await p.evaluate(look);
        assert.ok(tm.field && tm.send && tm.firstShown, 'the field, Send and the first line all answer a tap at their centre');
        assert.strictEqual(tm.width, 390, 'no sideways scroll');
        await p.evaluate(`document.querySelector('#ov-try-bar button[aria-label^="Trying"]').click()`);
        const o = await p.evaluate(look);
        assert.match(o.text, /Trying Abyss/);
        assert.deepStrictEqual(o.buttons.map(([label]) => label), ['Use it', 'Stop'], 'a tap opens it with its two buttons');
        assert.ok(o.buttons.every(([, , hgt]) => hgt >= 44) && o.bottom <= o.composerTop - 8, `open again above the composer (${o.top}-${o.bottom})`);
        // A desktop width with the shared navbar's wide middle: the bar sits in it, the page does not move.
        const d = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await d.goto(`http://127.0.0.1:${server.address().port}/nav?ov-try=abyss`, { maxMs: 8000 });
        let q;
        await h.eventually(async () => { q = await d.evaluate(look); assert.ok(q && q.place === 'nav', `in the navbar (${q && q.place})`); }, { timeout: 6000 });
        assert.ok(q.inSpacer && q.top >= 0 && q.bottom <= 56, `inside the navbar's row (${q.top}-${q.bottom})`);
        assert.strictEqual(q.firstTop, 64, 'the first line has not moved');
        assert.ok(q.buttons.every(([, , hgt]) => hgt >= 36), `buttons fit the navbar and stay easy targets: ${JSON.stringify(q.buttons)}`);
        console.log(`theme-try-bar-clear-chrome: floats at ${m.top}–${m.bottom} px over a phone's composer, tucks into an edge tab, sits in a wide navbar, takes no room: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
