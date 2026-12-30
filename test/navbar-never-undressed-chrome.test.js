'use strict';
// The owner's openvibe.my, 2026-12-26: "when the style looks like this all messed up, so ugly, fix": the bar as a heap of
// links and grey buttons, because navbar.css had not come and nobody asked again. In a real Chrome: while the file is on its
// way the bar keeps one line and is not seen; when the first request fails the next one dresses it; when none is answered
// the name and the links stand in one plain line; and a bar the server printed stays in view until the real one is dressed.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-never-undressed-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const ROOT = path.join(__dirname, '..');
const NAV = `[{ label: 'Videos', href: '/videos' }, { label: 'Search', href: '/search' }, { label: 'Upload', href: '/upload' }]`;
const page = (how) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bar</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#0b0f17;color:#e6edf7;font:15px system-ui}</style><script src="/${how}/navbar.js" defer></script></head><body><div id="navbar-mount">${how === 'printed' ? '<nav class="openvibe-navbar" data-ov-server-nav style="display:flex;height:52px;gap:12px"><a href="/">Site</a><a href="/videos">Videos</a></nav>' : ''}</div><main id="main"><h1>A page</h1></main>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, token: null, links: ${NAV}, sw: false }); });</script></body></html>`;
const asked = {};
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), [, how, file] = /^\/(\w+)(?:\/([\w.-]+))?$/.exec(u.pathname) || [];
    if (file && file !== 'navbar.css' && fs.existsSync(path.join(ROOT, file))) { res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, file))); }
    if (file === 'navbar.css') {
        const n = asked[how] = (asked[how] || 0) + 1;
        const send = () => { res.writeHead(200, { 'content-type': 'text/css' }); res.end(fs.readFileSync(path.join(ROOT, file))); };
        if (how === 'fails' ? n === 1 : how === 'never') { res.writeHead(503); return res.end(); }
        return how === 'fails' ? send() : void setTimeout(send, 1500);
    }
    if (how && !file && ['late', 'fails', 'never', 'printed'].includes(how)) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(how)); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-undressed-')), args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const bar = `(() => { const b = document.querySelector('.openvibe-navbar'); if (!b) return null; const r = b.getBoundingClientRect(), s = getComputedStyle(b); return { h: Math.round(r.height), seen: Number(s.opacity) > .5, printed: b.hasAttribute('data-ov-server-nav'), dressed: !!document.getElementById('openvibe-navbar-styles')?.sheet, h1: Math.round(document.querySelector('h1').getBoundingClientRect().top) }; })()`;
    try {
        const open = async (how) => { const p = await h.openPage(browser, await browser.newContext(), { width: 1000, height: 700 }); await p.goto(`${base}/${how}`, { maxMs: 900, minMs: 50, quietMs: 50 }).catch(() => {}); await h.eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('.openvibe-navbar')`))); return p; };

        const late = await open('late'), before = await late.evaluate(bar);
        assert.deepStrictEqual([before.seen, before.h <= 60], [false, true], `on its way: one line, not seen (${JSON.stringify(before)})`);
        await h.eventually(async () => { const b = await late.evaluate(bar); assert.ok(b.seen && b.dressed && b.h <= 60, JSON.stringify(b)); }, { timeout: 8000 });
        const after = await late.evaluate(bar);
        assert.ok(Math.abs(after.h1 - before.h1) <= 4, `the page under it does not move (${before.h1}, ${after.h1})`);

        const fails = await open('fails');
        await h.eventually(async () => { const b = await fails.evaluate(bar); assert.ok(b.seen && b.dressed && b.h <= 60, JSON.stringify(b)); }, { timeout: 8000 });
        assert.strictEqual(asked.fails, 2, 'asked for once more');
        assert.strictEqual(await fails.evaluate(`document.querySelectorAll('#openvibe-navbar-styles').length`), 1, 'one stylesheet of that name');

        const never = await open('never');
        await h.eventually(async () => { const b = await never.evaluate(bar); assert.ok(b.seen && b.h <= 60, JSON.stringify(b)); }, { timeout: 12000 });
        const plain = await never.evaluate(`({ links: [...document.querySelectorAll('.openvibe-navbar a')].filter((a) => a.getClientRects().length && a.getBoundingClientRect().bottom <= 60).map((a) => a.textContent.trim()), pictures: [...document.querySelectorAll('.openvibe-navbar svg')].filter((s) => s.getClientRects().length).length })`);
        assert.ok(['Videos', 'Search', 'Upload'].every((x) => plain.links.includes(x)) && plain.pictures === 0, `a plain line of links (${JSON.stringify(plain)})`);

        const printed = await open('printed'), stays = await printed.evaluate(bar);
        assert.deepStrictEqual([stays.printed, stays.seen], [true, true], 'the bar the server printed is in view all the while');
        await h.eventually(async () => { const b = await printed.evaluate(bar); assert.ok(!b.printed && b.seen && b.dressed, JSON.stringify(b)); }, { timeout: 8000 });
        console.log('navbar-never-undressed-chrome: unseen until dressed, asked for again, a plain line at worst, a printed bar stays');
    } finally { await browser.close(); server.close(); }
})().catch((err) => { console.error(err); process.exit(1); });
