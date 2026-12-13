'use strict';
// kit-web.js pages (4.419.0; the owner's shot of openvibe.video, 12-12: "not all VODs and clips visible"): a server-drawn
// list with a plain next link goes on as the person scrolls, in a real headless Chrome:
//   1. scrolled to its end, the next pages load in place, in order, until the last, and the link goes away;
//   2. a card the list already shows is not added twice (a new item moved the pages);
//   3. a page that fails leaves the link as the plain way on (a press goes to the page);
//   4. a page whose list is short still brings the next one (the link stayed in view).
//
//   node test/kit-pages-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('kit-pages-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const PAGES = { 1: [1, 2, 3, 4, 5, 6], 2: [6, 7, 8, 9, 10, 11], 3: [12, 13] };   // page 2 repeats card 6
const card = (n) => `<a class="card" href="/v/${n}" style="display:block;height:400px">Video ${n}</a>`;
function page(n, { broken = false, short = false } = {}) {
    const items = short ? [n * 100] : PAGES[n];
    const next = broken ? '/missing' : (PAGES[n + 1] ? `/?p=${n + 1}${short ? '&short=1' : ''}` : null);
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="margin:0;font:15px system-ui">
<h1>Videos</h1><div id="feed" data-ovk-pages>${items.map(card).join('')}</div>${next ? `<a data-ovk-next="#feed" href="${next}">Older videos</a>` : ''}
<script src="/kit-web.js"></script>`;
}
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/kit-web.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'kit-web.js'))); }
    if (u.pathname === '/') {
        const n = Number(u.searchParams.get('p') || 1);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(page(n, { broken: u.searchParams.has('broken'), short: u.searchParams.has('short') }));
    }
    res.writeHead(404); return res.end('gone');
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitpages-'));
    const browser = await h.launch({ tmpDir });
    const until = async (p, fn, ms = 10000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out: ${fn}`); await new Promise((r) => setTimeout(r, 60)); } };
    const cards = (p) => p.evaluate(`[...document.querySelectorAll('#feed a.card')].map((a) => Number(a.getAttribute('href').split('/').pop()))`);
    try {
        // 1 and 2: scrolled to the end, every page in order, card 6 once, then no link.
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await p.goto(base + '/', { maxMs: 5000 });
        assert.deepEqual(await cards(p), [1, 2, 3, 4, 5, 6]);
        await p.evaluate('window.scrollTo(0, document.body.scrollHeight)');
        await until(p, `document.querySelectorAll('#feed a.card').length === 11`);
        await p.evaluate('window.scrollTo(0, document.body.scrollHeight)');
        await until(p, `document.querySelectorAll('#feed a.card').length === 13 && !document.querySelector('a[data-ovk-next]')`);
        assert.deepEqual(await cards(p), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

        // 3: a page that fails: the link stays and is a plain link.
        const b = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await b.goto(base + '/?broken=1', { maxMs: 5000 });
        await b.evaluate('window.scrollTo(0, document.body.scrollHeight)');
        await new Promise((r) => setTimeout(r, 800));
        assert.equal(await b.evaluate(`document.querySelectorAll('#feed a.card').length`), 6, 'nothing added');
        assert.equal(await b.evaluate(`(() => { const a = document.querySelector('a[data-ovk-next]'); return a && a.getAttribute('href') + ' ' + a.hasAttribute('aria-busy'); })()`), '/missing false');

        // 4: short pages that leave the link in view still bring the next one, to the last.
        const s = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 1600 });
        await s.goto(base + '/?short=1', { maxMs: 5000 });
        await until(s, `!document.querySelector('a[data-ovk-next]')`);
        assert.deepEqual(await cards(s), [100, 200, 300]);
        console.log('kit-pages-chrome: pages load in place as the list ends, no card twice, a failed page keeps the plain link, short pages go on');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
