'use strict';
// UI note #508 (12-11): on a Codes task the transcript showed through the bar and the thread's head (84 % and 88 %). On a
// thread page both are solid now; a bar at the top of a page stays clear (its own rule), and so does a start screen's head.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (!h.findChrome()) { console.log('thread-solid-bars-chrome: skipped (Chrome unavailable)'); process.exit(0); }
const css = fs.readFileSync(path.join(__dirname, '..', 'thread.css'), 'utf8');
const page = `<!doctype html><html><head><meta charset="utf-8"><style>${css}
:root{--bg-primary:#0a0f1c;--bg-secondary:#141a21}.openvibe-navbar{position:sticky;top:0;height:56px;background-color:color-mix(in srgb,var(--bg-secondary) 84%,transparent)}
.openvibe-navbar.ovnav-top{background-color:transparent}.start .ovt-head{background:none}</style></head>
<body><nav class="openvibe-navbar"></nav><div class="ovt"><header class="ovt-head"><h1 class="ovt-title">A task</h1></header>
<div class="ovt-scroll">${'<p>A long transcript line.</p>'.repeat(200)}</div></div></body></html>`;
const alpha = (c) => { const m = /\/\s*([\d.]+)\)|rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(c); return m ? Number(m[1] || m[2]) : 1; };
(async () => {
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(page); });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-thread-solid-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 5000 });
        await p.evaluate('(scrollTo(0, 1500), true)');
        const got = JSON.parse(await p.evaluate(`JSON.stringify({ nav: getComputedStyle(document.querySelector('.openvibe-navbar')).backgroundColor, head: getComputedStyle(document.querySelector('.ovt-head')).backgroundColor })`));
        assert.strictEqual(alpha(got.nav), 1, `the bar is solid on a thread page (${got.nav})`);
        assert.strictEqual(alpha(got.head), 1, `the thread's head is solid (${got.head})`);
        await p.evaluate("(document.querySelector('.openvibe-navbar').classList.add('ovnav-top'), document.body.classList.add('start'), true)");
        const top = JSON.parse(await p.evaluate(`JSON.stringify({ nav: getComputedStyle(document.querySelector('.openvibe-navbar')).backgroundColor, head: getComputedStyle(document.querySelector('.ovt-head')).backgroundColor })`));
        assert.strictEqual(alpha(top.nav), 0, `the bar at the top of the page stays clear (${top.nav})`);
        assert.strictEqual(alpha(top.head), 0, `a start screen's head stays clear (${top.head})`);
        console.log('thread-solid-bars-chrome: the bar and the head are solid over a transcript; clear at the top and on a start screen');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
