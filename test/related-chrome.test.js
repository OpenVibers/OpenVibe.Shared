'use strict';
// ov-related.js (12-12, plan 10r c; the owner: "need to interconnect the websites and services between chat, community,
// deals, pics, video, etc everything better"). A page marks <section data-ov-related data-q=… data-site=…>; the navbar
// loads the file by itself, which asks Network's /api/frame/query once and draws "Elsewhere on OpenVibe": other OpenVibe
// sites only (this site's results, the web and this very page are left out), once each, at most data-limit, a picture
// only from openvibe.media, text as text. Nothing found: the place takes no room. In a real Chrome at 390 px.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('related-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const root = path.join(__dirname, '..');
const RESULTS = [
    { title: 'Trail boots, 40% off', url: 'https://openvibe.deals/d/boots', site: 'openvibe.deals', image: 'https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RN' },
    { title: 'My own video again', url: 'https://openvibe.video/watch?v=self', site: 'openvibe.video', image: null },
    { title: 'A <b>trail</b> run log', url: 'https://openvibe.community/p/run-log', site: 'openvibe.community', image: 'https://evil.example/x.jpg' },
    { title: 'Trail boots, 40% off', url: 'https://openvibe.deals/d/boots', site: 'openvibe.deals' },
    { title: 'The web', url: 'https://example.com/trail', site: 'example.com' },
    { title: 'Not https', url: 'http://openvibe.pics/i/x', site: 'openvibe.pics' },
    { title: 'Trail map picture', url: 'https://openvibe.pics/i/map', site: 'openvibe.pics', image: 'https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RP' },
    { title: 'Fourth', url: 'https://openvibe.blog/p/4', site: 'openvibe.blog' },
];
const PAGE = (q) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Watch</title><link rel="icon" href="data:,">
<script>
  window.asked = [];
  window.fetch = async (u) => { const s = String(u); window.asked.push(s);
    if (s.startsWith('https://openvibe.network/api/frame/query?')) return new Response(JSON.stringify({ results: s.includes('nothing') ? [] : ${JSON.stringify(RESULTS)} }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response('{}', { status: 404 }); };
</script>
<style>body{margin:0;background:#0b1120;color:#e6edf7;font:15px system-ui;padding:16px}</style></head><body>
<div id="navbar-mount"></div><h1>A trail run</h1>
<section id="rel" data-ov-related data-q="${q}" data-site="openvibe.video" data-limit="3"></section>
<script src="/navbar.js"></script><script>OpenVibeNavbar.init({ service: 'video', user: null, links: [], countViews: false, notifications: false });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE(u.searchParams.get('q') || 'trail run')); }
    const m = /^\/(?:shared\/)?([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(root, m[1]))) { res.writeHead(200, { 'content-type': m[1].endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, m[1]))); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-related-')) });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(60); } };
    let failed = 0;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.goto(`${base}/`, { maxMs: 6000 });
        assert.ok(await until(p, "!!window.OVRelated && document.querySelectorAll('#rel .ovrl-card').length > 0"), 'the navbar loaded it and it drew');
        const got = await p.evaluate(`({
            heading: document.querySelector('#rel .ovrl-h').textContent,
            cards: [...document.querySelectorAll('#rel .ovrl-card')].map((a) => ({ href: a.getAttribute('href'), title: a.querySelector('.ovrl-t').textContent, site: a.querySelector('.ovrl-s').textContent, img: (a.querySelector('.ovrl-pic img') || {}).src || '' })),
            bold: !!document.querySelector('#rel b'),
            asked: window.asked.filter((u) => u.includes('/api/frame/query')),
            wide: document.documentElement.scrollWidth <= innerWidth,
        })`);
        assert.strictEqual(got.heading, 'Elsewhere on OpenVibe');
        assert.deepStrictEqual(got.cards.map((c) => c.href), ['https://openvibe.deals/d/boots', 'https://openvibe.community/p/run-log', 'https://openvibe.pics/i/map'],
            'other OpenVibe sites only, once each, three at most (never this site, the web or http)');
        assert.deepStrictEqual(got.cards.map((c) => c.site), ['OpenVibe.Deals', 'OpenVibe.Community', 'OpenVibe.Pics']);
        const picked = await p.evaluate(`window.OVRelated.pick(${JSON.stringify(RESULTS)}, { site: 'openvibe.video', limit: 3 }).map((x) => x.image)`);
        assert.deepStrictEqual(picked, ['https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RN', '', 'https://openvibe.media/o/med_01KZK5GRQ088Y3CW1TMEF4Z4RP'], 'pictures only from openvibe.media');
        assert.ok(got.cards[1].img === '', 'another host\'s picture is never loaded');
        assert.strictEqual(got.cards[1].title, 'A <b>trail</b> run log'); assert.strictEqual(got.bold, false, 'a title is text');
        assert.strictEqual(got.asked.length, 1, 'asked once');
        assert.match(got.asked[0], /^https:\/\/openvibe\.network\/api\/frame\/query\?q=trail%20run&scopes=network&limit=9$/);
        assert.ok(got.wide, 'the row scrolls inside itself: no sideways page');
        // Nothing found: the place takes no room.
        await p.goto(`${base}/?q=nothing`, { maxMs: 6000 });
        assert.ok(await until(p, "!!window.OVRelated && window.asked.some((u) => u.includes('q=nothing'))"), 'asked');
        assert.ok(await until(p, "document.getElementById('rel').hidden === true && document.getElementById('rel').getBoundingClientRect().height === 0"), 'an empty answer takes no room');
        console.log('  ok  elsewhere on OpenVibe: loaded by the navbar, other sites once each, Media pictures, text only, no room when empty');
    } catch (e) { failed++; console.log(`  FAIL ${e && e.stack}`); }
    await browser.close();
    server.close();
    if (failed) process.exit(1);
    console.log('related-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
