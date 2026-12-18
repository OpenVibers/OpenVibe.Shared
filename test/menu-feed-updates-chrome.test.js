'use strict';
const serveCss = require('./helpers/serve-css');
// A run of a site's updates is one card (12-12, the owner circling eight "Every site, 4.4xx.0: …" cards in the Feed:
// "improve to be less spam somehow, consolidate"), in a real headless Chrome with the real navbar and menu:
//   1. six updates in a row from one site, without pictures: one card, "6 updates", a row each with its version, the
//      first four shown and "Show 2 more";
//   2. Show more shows the rest; every row opens its own update;
//   3. two in a row stay two cards; an update from another site or one with a picture breaks the run.
//
//   node test/menu-feed-updates-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('menu-feed-updates-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// The run is one day's: a run that straddles midnight is rightly two (CI at 00:05 UTC saw "4 updates"), so in the first half
// hour of a day the six are dated in the hour before it.
const sinceMidnight = (() => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); })();
const base = Date.now() - (sinceMidnight < 30 ? (sinceMidnight + 45) * 60000 : 0);
const at = (m) => new Date(base - m * 60000).toISOString();
const up = (i, site = 'design', media = {}) => ({ id: `f:${site}:release:${i}`, kind: 'update', url: `https://openvibe.${site}/changes/4.4${i}.0`, title: `Every site, 4.4${i}.0: Change number ${i}`,
    text: 'What changed.', at: at(i), site, site_name: site.charAt(0).toUpperCase() + site.slice(1), actor: null, media, counts: { views: 10 + i } });
const ITEMS = [
    { ...up(1), counts: { views: 0 } },
    ...[2, 3, 4, 5, 6].map((i) => up(i)),
    { id: 'f:community:post:7', kind: 'post', url: 'https://openvibe.community/p/7', title: 'A post', text: 'words', at: at(7), site: 'community', site_name: 'Community', actor: { name: 'ada' }, media: {}, counts: { views: 3 } },
    up(8), up(9),
    up(10, 'tools'), up(11, 'tools'), up(12), up(13, 'design', { thumb: 'https://openvibe.media/t/x.webp', ratio: 1.7778 }), up(14),
];
const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Home</title><link rel="icon" href="data:,">
<script>
  const J = (b, ok = true, status = 200) => Promise.resolve({ ok, status, json: async () => b });
  const realFetch = window.fetch;
  window.fetch = (u, o) => {
    const s = String(u);
    if (s.startsWith('https://openvibe.network/api/frame/feed?')) return J({ items: ${JSON.stringify(ITEMS)}, next_cursor: null });
    if (s.startsWith('https://')) return J({}, false, 404);
    return realFetch(u, o);
  };
</script>
<script src="/shared/navbar.js" defer></script></head><body><div id="navbar-mount"></div>
<script>document.addEventListener('DOMContentLoaded', function () { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} OpenVibeNavbar.init({ service: 'site', user: null, token: null, links: [{ label: 'Rooms', href: '/rooms' }], countViews: false, notifications: false }); });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page);
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-feed-up-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844, block: ['*openvibe.media*', '*jsdelivr*'] });
        await p.goto(`${base}/`, { maxMs: 6000 });
        assert.ok(await until(p, `!!document.getElementById('openvibe-burger')`), 'the navbar is up');
        await p.evaluate(`document.getElementById('openvibe-burger').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovs.is-open [data-tab="feed"]')`), 'the menu opened');
        await p.evaluate(`document.querySelector('.ovs [data-tab="feed"]').click(), true`);
        assert.ok(await until(p, `!!document.querySelector('.ovfd-list .ovfd-updates')`), 'the run is one card');
        // 1. One card for the six, its rows.
        const card = await p.evaluate(`(() => { const c = document.querySelector('.ovfd-list .ovfd-updates');
            const rows = [...c.querySelectorAll('.ovfd-up')];
            return { title: c.querySelector('.ovfd-who b').textContent, rows: rows.length, shown: rows.filter((r) => r.offsetParent).length,
                v: rows.map((r) => r.querySelector('.ovfd-up-v').textContent), t: rows[0].querySelector('.ovfd-up-t').textContent,
                more: (c.querySelector('.ovfd-ups-more') || {}).textContent, hrefs: rows.map((r) => r.getAttribute('href')) }; })()`);
        assert.strictEqual(card.title, '6 updates');
        assert.deepStrictEqual([card.rows, card.shown], [6, 4], 'six rows, four shown');
        assert.deepStrictEqual(card.v, ['4.41.0', '4.42.0', '4.43.0', '4.44.0', '4.45.0', '4.46.0'], 'each with its version');
        assert.strictEqual(card.t, 'Change number 1', 'its words without the version');
        assert.strictEqual(card.more, 'Show 2 more');
        // 4.423.0 (the owner's shot of this card: "one missing"): every row has its count in one column and its time; one
        // with no views yet, under a day old, says New.
        const cols = JSON.parse(await p.evaluate(`JSON.stringify([...document.querySelectorAll('.ovfd-list .ovfd-updates .ovfd-up')].map((r) => ({ n: (r.querySelector('.ovfd-up-n') || {}).textContent || null, at: !!r.querySelector('.ovfd-up-at') })))`));
        assert.ok(cols.every((c) => c.n && c.at), `each row has its count and its time: ${JSON.stringify(cols)}`);
        assert.strictEqual(cols[0].n, 'New', 'a fresh one with no views yet says New');
        assert.ok(/12/.test(cols[1].n), 'the others their views');
        assert.ok(card.hrefs.every((u, i) => u === `https://openvibe.design/changes/4.4${i + 1}.0`), 'each row opens its own update');
        // 2. Show more.
        await p.evaluate(`document.querySelector('.ovfd-updates .ovfd-ups-more').click(), true`);
        assert.ok(await until(p, `[...document.querySelectorAll('.ovfd-updates .ovfd-up')].every((r) => r.offsetParent) && !document.querySelector('.ovfd-updates .ovfd-ups-more')`), 'all six shown');
        // 3. Short runs and broken runs stay cards of their own.
        const rest = await p.evaluate(`[...document.querySelectorAll('.ovfd-list > *')].filter((x) => !x.classList.contains('ovfd-day')).map((x) => x.querySelector(':scope > .ovfd-updates') ? 'U' + x.querySelectorAll('.ovfd-up').length : 'c')`);
        assert.deepStrictEqual(rest, ['U6', 'c', 'c', 'c', 'c', 'c', 'c', 'c', 'c'], `a post breaks the run; two in a row stay two; another site or a picture breaks it (${rest})`);
        console.log('menu-feed-updates-chrome: a run of a site\'s updates is one card of rows, four shown, the rest a tap away; short and broken runs stay cards ok');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
