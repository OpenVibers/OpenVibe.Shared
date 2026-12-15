'use strict';
// The "Trying <theme>" bar keeps clear of the thing you type into (4.428.0; Codex's UI notes #736 #743, 12-13: at 390 px
// the bar sat at the bottom over Chat's message field, a tap at the field's centre landed on Use it, and on /r/food it
// covered the sticky Sign in). In real Chrome at 390 px, with a page that has a navbar at the top and a composer fixed at
// the bottom, ?ov-try=abyss shows the bar under the navbar, the composer's field and button answer a tap at their centres,
// and the bar's own buttons are 44 px targets. 4.439.0 (Codex's UI notes: the bar lay over each page's first row): the bar
// takes its own room, so the page's first line answers a tap at its centre, with a fixed navbar and with an in-flow one.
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
const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' || p === '/flow') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(p === '/flow' ? pageFlow : pageFixed); }
    if (/^\/[a-z0-9-]+\.js$/.test(p) && fs.existsSync(path.join(root, p.slice(1)))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    res.writeHead(404); res.end();
});

const look = `(() => {
    const bar = document.getElementById('ov-try-bar');
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    const hit = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return at === e || e.contains(at); };
    const buttons = [...bar.querySelectorAll('button')].map((b) => { const x = b.getBoundingClientRect(); return [b.textContent, Math.round(x.width), Math.round(x.height)]; });
    const first = document.querySelector('#feed p'); const f = first.getBoundingClientRect(); const fat = document.elementFromPoint(f.left + f.width / 2, f.top + f.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), text: bar.textContent, field: hit('msg'), send: hit('send'), buttons, width: document.documentElement.scrollWidth,
        firstTop: Math.round(f.top), firstShown: fat === first, nextToNav: bar.previousElementSibling ? bar.previousElementSibling.id : '' };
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
        assert.ok(m.top >= 56, `the bar sits under the navbar (top ${m.top})`);
        assert.ok(m.bottom < 844 - 120, `and well above the composer (bottom ${m.bottom})`);
        assert.strictEqual(m.field, true, 'a tap at the message field\'s centre reaches the field');
        assert.strictEqual(m.send, true, 'and at Send\'s centre reaches Send');
        assert.ok(m.buttons.every(([, , hgt]) => hgt >= 44), `the bar's buttons are 44 px tall: ${JSON.stringify(m.buttons)}`);
        assert.strictEqual(m.width, 390, 'no sideways scroll');
        assert.ok(m.firstShown && m.firstTop >= m.bottom, `the page's first line starts under the bar, not beneath it (line at ${m.firstTop}, bar ends ${m.bottom})`);
        // The same with a navbar in the page's flow: the bar comes right after it.
        await p.goto(`http://127.0.0.1:${server.address().port}/flow?ov-try=abyss`, { maxMs: 8000 });
        let n;
        await h.eventually(async () => { n = await p.evaluate(look); assert.ok(n, 'the bar is shown'); }, { timeout: 6000 });
        assert.strictEqual(n.nextToNav, 'navbar-mount', 'right after the navbar');
        assert.ok(n.top >= 56, `under it (top ${n.top})`);
        assert.ok(n.firstShown && n.firstTop >= n.bottom, `the first line starts under the bar (line at ${n.firstTop}, bar ends ${n.bottom})`);
        assert.strictEqual(n.width, 390, 'no sideways scroll');
        console.log(`theme-try-bar-clear-chrome: the bar sits at ${m.top}–${m.bottom} px, clear of the composer and of the page's first line: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
