'use strict';
const serveCss = require('./helpers/serve-css');
// A feed card that holds several items says its views and counts them (12-26, the owner on "OpenVibe right now", whose eye
// always said 0). In a real headless Chrome:
//   - the day's numbers and a site's updates show the most views any of their items has, never 0 and never the sum;
//   - seen for a second, every item of the card is reported once, and the number on the card says one more.
//   node test/feed-bundle-views-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-bundle-views-chrome: skipped'); process.exit(0); }
const at = (m) => new Date(Date.now() - m * 60e3).toISOString();
const number = (id, title, views) => ({ id: `f:report:${id}:${id}:2026-12-26`, kind: 'report', url: `https://openvibe.report/${id}`, title, at: at(40), site: 'report', site_name: 'Report', actor: null, counts: { people: 50, views } });
const update = (v, views) => ({ id: `f:design:release:shared-${v}`, kind: 'update', url: `https://openvibe.design/r/${v}`, title: `Every site, ${v}: better`, at: at(300), site: 'design', site_name: 'Design', actor: null, counts: { views } });
const items = [
    number('views', 'Page views, 30 days: 312,722', 3), number('peak', 'Most at once today: 50 people online together', 7), number('where', 'Online now: 19 people on 4 sites', 0),
    update('4.530.0', 11), update('4.531.0', 2), update('4.532.0', 0),
];
const page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="feed" style="width:380px"></div><script>
    window.__beacons = []; navigator.sendBeacon = (url, body) => { body.text().then((t) => window.__beacons.push(...JSON.parse(t).ids)); return true; };
    window.fetch = (url) => Promise.resolve(String(url).startsWith('https://openvibe.network/api/frame/feed?')
        ? { ok: true, json: async () => ({ items: ${JSON.stringify(items)} }) } : { ok: false, json: async () => ({}) });
    </script><script src="/shared/ov-mark.js"></script><script src="/shared/ov-home.js"></script><script>
    OpenVibeHome.feed(document.getElementById('feed'), { glimpse: 8, siteLines: false });
    </script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (/^\/shared\/ov-(home|mark)\.js$/.test(req.url)) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', req.url.slice(8)))); }
    if (req.url.startsWith('/shared/')) { res.writeHead(200, { 'Content-Type': req.url.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(''); }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(page);
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-bundle-')) });
    const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 1600 });
    const until = async (expr) => { for (let n = 0; n < 200; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
    const eyes = `[...document.querySelectorAll('#feed .ovfd-views')].map((e) => e.textContent.trim())`;
    try {
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        assert.ok(await until(`document.querySelectorAll('#feed .ovfd-views').length === 2`), `two cards, each with its eye: ${JSON.stringify(await p.evaluate(eyes))}`);
        const first = await p.evaluate(eyes);
        assert.ok([7, 8].includes(Number(first[0])) && [11, 12].includes(Number(first[1])), `the most views of each card's items: ${first}`);
        assert.ok(await until(`JSON.stringify(${eyes}) === '["8","12"]'`), `seen, each says one more: ${await p.evaluate(eyes)}`);
        assert.ok(await until(`window.__beacons.length >= ${items.length}`), 'the seen items are reported');
        assert.deepStrictEqual((await p.evaluate('window.__beacons')).sort(), items.map((x) => x.id).sort(), 'every item of both cards, once');
        console.log('feed-bundle-views-chrome: a card of several items shows its views and counts them all');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
