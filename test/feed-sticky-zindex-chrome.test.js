'use strict';
// F2 (the owner's polish round, 12-20): in the dock Feed, a scrolling card's LIVE badge drew over the
// sticky filter chips. Both were z-index 2, so the later card won the tie. The sticky bars (the chips
// row and the bottom action bar, the same tie) now sit at z-index 3, above the in-card overlays (2).
// In a real headless Chrome with ov-home.css alone, scrolled so a badge sits under each bar:
// - the badge under the chips row hits the chips, not the badge;
// - the badge under the bottom bar hits the bar, not the badge.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('feed-sticky-zindex-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const CARD = (id) => `<a class="ovfd-card" id="${id}"><span class="ovfd-media" style="display:block;height:170px;background:#23456a"><span class="ovfd-livechip is-over">LIVE</span></span></a>`;
const PAGE = `<!doctype html><html lang="en" data-ov-motion="off"><head><meta charset="utf-8"><title>Feed stacking</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/ov-home.css">
<style>.ovs-list{height:280px;overflow-y:auto;background:#141a24}.spacer{background:#345}</style></head>
<body>
<div class="ovs-list ovfd" id="topscroller">
  <div class="ovfd-chips" id="chips"><button class="ovfd-chip" id="chip1">For you</button><button class="ovfd-chip">Following</button></div>
  <div class="ovfd-list">${CARD('card1')}<div class="spacer" style="height:700px"></div></div>
</div>
<div class="ovs-list ovfd" id="botscroller" style="margin-top:24px">
  <div class="ovfd-list"><div class="spacer" style="height:700px"></div>${CARD('card2')}<div class="spacer" style="height:400px"></div></div>
  <div class="ovh-hbar" id="hbar"><span id="hbar-txt">Join</span></div>
</div>
</body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
    if (u.pathname === '/ov-home.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-home.css'))); }
    res.writeHead(404); return res.end();
});

// Scroll `scroller` so the badge's centre lands on the bar's centre, then report what is hit there.
const HIT = (scrollerId, cardId, barId) => `(() => {
  const sc = document.getElementById('${scrollerId}');
  const badge = document.querySelector('#${cardId} .ovfd-livechip');
  const bar = document.getElementById('${barId}');
  const b = badge.getBoundingClientRect(); const barR = bar.getBoundingClientRect();
  sc.scrollTop += ((b.top + b.height / 2) - (barR.top + barR.height / 2));
  const b2 = badge.getBoundingClientRect(); const bar2 = bar.getBoundingClientRect();
  const x = Math.min(Math.max(b2.left + b2.width / 2, bar2.left + 4), bar2.right - 4);
  const y = b2.top + b2.height / 2;
  const hit = document.elementFromPoint(x, y);
  return { inBar: !!(hit && bar.contains(hit)), isBadge: hit === badge, hitTag: hit ? hit.tagName + '.' + (hit.className || '') : 'none' };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-f2-')) });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 800 });
        await p.goto(`${base}/`);
        const top = await p.evaluate(HIT('topscroller', 'card1', 'chips'));
        assert.ok(!top.isBadge, `scrolling badge stays under the chips (hit=${JSON.stringify(top)})`);
        assert.ok(top.inBar, `hit lands in the chips bar (hit=${JSON.stringify(top)})`);
        const bot = await p.evaluate(HIT('botscroller', 'card2', 'hbar'));
        assert.ok(!bot.isBadge, `scrolling badge stays under the bottom bar (hit=${JSON.stringify(bot)})`);
        assert.ok(bot.inBar, `hit lands in the bottom bar (hit=${JSON.stringify(bot)})`);
        console.log('feed-sticky-zindex-chrome: ok');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
