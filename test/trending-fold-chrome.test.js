'use strict';
// A search box in a folded block (ov-fold-first.js, docs/fold.md) is attached as the block opens (review of #1413), and
// what its page asked while it waited is done then, in order, as with nothing folded. In real Chrome at 390 px:
//   - attach then detach while folded: the box stays detached once the block opens (it was attached anyway);
//   - a page's own list, then this file's scan (attach with no list) while folded: the box shows the page's list once
//     the block opens (the scan's call replaced it, and the box showed nothing of its own);
//   - a box taken off the page while folded is not attached as the block opens, and is attached, with its line, once
//     it is put back on an open part of the page.
//   node test/trending-fold-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const h = require('../browser-harness');
const serve = require('../serve');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('trending-fold-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const BOX = (id) => `<form action="/search" role="search"><input id="${id}" type="search" name="q" placeholder="Search ${id}" style="width: 300px; font-size: 16px"></form>`;
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Trending in a fold</title>
<link rel="icon" href="data:,"><script src="/shared/ov-fold-first.js"></script><script src="/shared/ov-trending.js" defer></script></head><body>
<main data-ov-fold-root><h1>Trending in a fold</h1><div id="open-part"></div><div style="height: 5000px"></div>
<section data-ov-fold="far" id="far">${BOX('gone')}${BOX('own')}${BOX('moved')}</section></main></body></html>`;
const ghost = (id) => `(() => { const n = document.getElementById(${JSON.stringify(id)}).nextElementSibling; return !!n && n.classList.contains('ovt-ghost'); })()`;

(async () => {
    const app = express();
    app.use('/shared', serve.handler());
    app.get('/p', (req, res) => res.type('html').set('Cache-Control', 'no-store').send(PAGE));
    app.get('/other', (req, res) => res.type('html').send('<!doctype html><title>Other</title><p>Another page.</p>'));
    const srv = http.createServer(app);
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${srv.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'trending-fold-')) });
    try {
        const ctx = await browser.newContext();
        const page = await h.openPage(browser, ctx, { width: 390, height: 844, block: ['*://openvibe.network/*', '*://*.openvibe.network/*'] });
        await page.send('Page.navigate', { url: base + '/other' });
        await h.eventually(async () => assert.ok(await page.evaluate('location.pathname === "/other" && document.readyState === "complete"')), { timeout: 15000 });
        // A fresh visit: the far block is folded.
        await page.send('Page.navigate', { url: base + '/p' });
        await h.eventually(async () => assert.ok(await page.evaluate('location.pathname === "/p" && document.readyState === "complete" && !!window.OVTrending && OVFold.watching')), { timeout: 15000 });
        assert.ok(await page.evaluate('!document.getElementById("far").hasAttribute("data-ov-open")'), 'the far block is folded');

        await page.evaluate(`(() => {
            const gone = document.getElementById('gone'), own = document.getElementById('own'), moved = document.getElementById('moved');
            OVTrending.attach(gone, { items: ['never shown'] });
            OVTrending.detach(gone);
            OVTrending.attach(own, { items: ['the page list'] });
            OVTrending.attach(own);   // as this file's scan does, after any change to the page
            OVTrending.attach(moved, { items: ['moved list'] });
            moved.remove();
            window.__moved = moved;
        })()`);
        assert.deepEqual(await page.evaluate(`[${ghost('gone')}, ${ghost('own')}]`), [false, false], 'nothing attached while folded');

        await page.evaluate('OVFold.open(document.getElementById("far"))');
        await h.eventually(async () => {
            const at = await page.evaluate('OVTrending.current(document.getElementById("own"))');
            assert.deepEqual(at && at.query, 'the page list', `the box shows its page's list once the block opens (${JSON.stringify(at)})`);
        }, { timeout: 8000 });
        assert.equal(await page.evaluate(ghost('gone')), false, 'a box detached while it waited stays detached once the block opens');
        assert.equal(await page.evaluate('document.getElementById("gone").hasAttribute("data-ovt-on")'), false, 'and is not marked as showing a line');

        // The box taken off the page while it waited is not attached as the block opens; put back on an open part of the
        // page, it is attached there, with its line.
        assert.equal(await page.evaluate('window.__moved.hasAttribute("data-ovt-on") || !!window.__moved.nextElementSibling'), false, 'a box off the page is not attached');
        await page.evaluate(`(() => { const f = document.createElement('form'); f.action = '/search'; f.setAttribute('role', 'search'); f.append(window.__moved);
            document.getElementById('open-part').append(f); OVTrending.attach(window.__moved, { items: ['moved list'] }); })()`);
        await h.eventually(async () => {
            const at = await page.evaluate('OVTrending.current(window.__moved)');
            assert.deepEqual(at && at.query, 'moved list', `a box put back on the page is attached with its line (${JSON.stringify(at)})`);
        }, { timeout: 8000 });
        assert.equal(await page.evaluate(ghost('moved')), true, 'its line sits next to it');
        console.log('  detached while folded: stays detached; a page list then a scan while folded: the page list shows; a box off the page: attached once back');
    } finally {
        await browser.close();
        srv.close();
    }
    console.log('trending-fold-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
