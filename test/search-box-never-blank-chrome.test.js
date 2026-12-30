'use strict';
// A search box is never blank without a word (the owner, 12-23: open.shoes' and openvibe.deals' homes at 390 px showed an
// empty field, no placeholder and no label anyone could see). In a real headless Chrome at 390 px, every frame is read:
// the box shows words when its placeholder has some or ov-trending.js's line is drawn in it (absolutely placed, at least
// half opaque). Measured on the live homes before this change: ~250 ms blank at every swap of the line (the old line
// faded out before the new one came in) and a blank moment before ov-trending.css applied.
//   - sc.room's box (open.shoes' shape): the first hint is its placeholder in the HTML (no script, first paint);
//     with motion.js and ov-trending.js its words turn and it is never blank; with motion Off it keeps the first hint.
//   - a site's own box (openvibe.deals' shape) whose ov-trending.css arrives late: it keeps its placeholder until the
//     line can be drawn in it, and is never blank.
//   - motion.js alone: its hints take turns whole, never an empty or half-typed box (they never ran before: data-ov-typed
//     is dataset.ovTyped, the very mark motion.js set to run them once).
//   - ov-searchbox.js: its examples walk without fading the field to nothing.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('search-box-never-blank-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const ROOT = path.join(__dirname, '..');
const sc = require('../showcase');
const HINTS = ['Nike Pegasus, size 10', 'Samba in white', 'Air Max 90 under $120'];
const room = sc.room({ room: 'shoes', hero: { title: 'Every shoe, the right price', search: { action: '/shoes', name: 'q', placeholder: 'Search a shoe, a brand or a model', label: 'Search shoes', hints: HINTS } } });
const STYLE = '<style>body{margin:0;font:16px/1.4 sans-serif;padding:24px 16px;background:#0b1520;color:#e8eef4}form{position:relative;display:flex;gap:8px}input{box-sizing:border-box;font:inherit;color:inherit;background:#10202e;height:48px;border:1px solid #5a6b7a;border-radius:14px;padding:0 14px;width:300px}.sc-sr,.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}</style>';
const head = (motion) => `<!doctype html><html lang="en"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Box</title><link rel="icon" href="data:,">${STYLE}<script>window.OV_TRENDING_API = location.origin + '/api/frame';</script></head><body>`;
const PAGES = {
    '/room': (m) => `${head(m)}<main>${room}</main><script src="/shared/motion.js"></script><script src="/shared/ov-trending.js"></script></body></html>`,
    '/own': () => `${head()}<form class="hm-search" action="/search" method="get" role="search"><label class="sr" for="hm-q">Search deals</label><input id="hm-q" name="q" type="search" placeholder="air fryer under $80"><button type="submit">Search</button></form><script src="/shared/ov-trending.js"></script></body></html>`,
    '/searchbox': () => `${head()}<form action="/search"><input id="sb" name="q" placeholder="Search" data-ov-searchbox="true" data-ov-examples="${HINTS.join('|')}"></form><script src="/shared/ov-searchbox.js"></script></body></html>`,
    '/typed': () => `${head()}<form role="search" action="/shoes"><input id="sc-room-q" type="search" name="q" aria-label="Search shoes" placeholder="${HINTS[0]}" data-ov-typed="${HINTS.join('|')}"></form><script src="/shared/motion.js"></script></body></html>`,
};
let slowCss = 0;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const css = /^\/shared\/([a-z0-9-]+\.css)$/.exec(u.pathname);
    if (css && fs.existsSync(path.join(ROOT, css[1]))) {
        return setTimeout(() => { res.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' }); res.end(fs.readFileSync(path.join(ROOT, css[1]))); }, css[1] === 'ov-trending.css' ? slowCss : 0);
    }
    const js = /^\/shared\/(motion|ov-trending|ov-searchbox|ov-combo)\.js$/.exec(u.pathname);
    if (js) { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(path.join(ROOT, `${js[1]}.js`))); }
    if (u.pathname === '/api/frame/trending') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ trending: [{ query: 'crew socks' }, { query: 'air fryer' }] })); }
    if (PAGES[u.pathname]) { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); return res.end(PAGES[u.pathname](u.searchParams.get('m'))); }
    res.writeHead(404); return res.end();
});

// Installed in the page: every animation frame, what the box shows ('' when nothing), kept in window.__seen.
// Installed before the page's first byte, so the first frames (before any script or stylesheet arrives) count too.
const WATCH = (sel) => `(() => {
    let box = null;
    window.__seen = { frames: 0, blank: 0, words: new Set(), firstBlankAt: null, drawnAt: null };
    const t0 = performance.now();
    const shows = () => {
        const ph = box.getAttribute('placeholder') || '';
        if (ph && Number(getComputedStyle(box, '::placeholder').opacity) >= 0.45) return 'ph:' + ph;
        const b = box.getBoundingClientRect();
        for (const g of document.querySelectorAll('.ovt-ghost')) {
            if (g.hidden || getComputedStyle(g).position !== 'absolute') continue;
            const r = g.getBoundingClientRect();
            if (r.bottom < b.top || r.top > b.bottom || r.right < b.left || r.left > b.right) continue;
            if (window.__seen.drawnAt == null) window.__seen.drawnAt = Math.round(performance.now() - t0);
            for (const l of g.querySelectorAll('.ovt-line')) if (l.textContent.trim() && Number(getComputedStyle(l).opacity) >= 0.45) return 'line:' + l.textContent.trim();
        }
        return '';
    };
    const frame = () => {
        requestAnimationFrame(frame);
        box = box || document.querySelector(${JSON.stringify(sel)});
        if (!box) return;
        const s = shows();
        window.__seen.frames++;
        if (s) window.__seen.words.add(s); else { window.__seen.blank++; if (window.__seen.firstBlankAt == null) window.__seen.firstBlankAt = Math.round(performance.now() - t0); }
    };
    requestAnimationFrame(frame);
})()`;
const seen = (p) => p.evaluate(`({ frames: window.__seen.frames, blank: window.__seen.blank, at: window.__seen.firstBlankAt, drawnAt: window.__seen.drawnAt, words: [...window.__seen.words] })`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-never-blank-')) });
    const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const open = async (route, o = {}, sel = null) => {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700, ...o });
        if (sel) await p.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH(sel) });
        await p.goto(`${base}${route}`);
        return p;
    };
    try {
        // First paint and no script: the HTML itself carries the first hint.
        assert.ok(room.includes(`placeholder="${HINTS[0]}"`), 'sc.room writes the first hint as the placeholder');
        const nojs = await open('/room', { js: false });
        assert.equal(await nojs.evaluate(`document.getElementById('sc-room-q').placeholder`), HINTS[0], 'without script the box shows the first hint');

        // sc.room's box with motion.js and ov-trending.js: never blank across at least two turns of its words.
        const p = await open('/room', {}, '#sc-room-q');
        await pause(8500);
        const r = await seen(p);
        assert.ok(r.frames > 100, `frames were read: ${r.frames}`);
        assert.equal(r.blank, 0, `the room's box was blank in ${r.blank} of ${r.frames} frames (first at ${r.at} ms): ${JSON.stringify(r.words)}`);
        const turned = new Set(r.words.map((w) => w.replace(/^(ph|line):/, '')));
        assert.ok(HINTS.filter((x) => turned.has(x)).length >= 2, `its hints take turns: ${JSON.stringify(r.words)}`);
        assert.ok([...turned].every((w) => HINTS.includes(w)), `only whole hints: ${JSON.stringify(r.words)}`);

        // Calm: slower, and still never blank.
        const calm = await open('/room?m=reduced', {}, '#sc-room-q');
        await pause(7000);
        const c = await seen(calm);
        assert.equal(c.blank, 0, `Calm: blank in ${c.blank} of ${c.frames} frames (first at ${c.at} ms)`);
        assert.ok(c.words.filter((w) => w.startsWith('line:')).length >= 2, `Calm turns too: ${JSON.stringify(c.words)}`);

        // Motion Off: the first hint, still, and never blank.
        const off = await open('/room?m=off', {}, '#sc-room-q');
        await pause(4000);
        const o = await seen(off);
        assert.equal(o.blank, 0, `motion Off: blank in ${o.blank} frames`);
        assert.deepEqual([...new Set(o.words.map((w) => w.replace(/^(ph|line):/, '')))], [HINTS[0]], `motion Off keeps the first hint: ${JSON.stringify(o.words)}`);

        // A site's own box, its ov-trending.css arriving 1.5 s late: its placeholder stays until the line can be drawn.
        slowCss = 1500;
        const own = await open('/own', {}, '#hm-q');
        await pause(6000);
        slowCss = 0;
        const d = await seen(own);
        assert.equal(d.blank, 0, `the site's own box was blank in ${d.blank} of ${d.frames} frames (first at ${d.at} ms): ${JSON.stringify(d.words)}`);
        assert.ok(d.drawnAt >= 1400, `the line was drawn only once its look arrived (at ${d.drawnAt} ms)`);
        assert.ok(d.words.includes('ph:air fryer under $80') && d.words.some((w) => w.startsWith('line:')), `the placeholder, then the line: ${JSON.stringify(d.words)}`);

        // motion.js on its own: whole hints in turn, never an empty or half-typed box.
        const t = await open('/typed', {}, '#sc-room-q');
        await pause(6000);
        const y = await seen(t);
        assert.equal(y.blank, 0, `motion.js left the box blank in ${y.blank} frames`);
        assert.ok(y.words.every((w) => HINTS.includes(w.replace(/^ph:/, ''))), `only whole hints: ${JSON.stringify(y.words)}`);
        assert.ok(y.words.length >= 2, `they take turns: ${JSON.stringify(y.words)}`);

        // The one search field (ov-searchbox.js): its examples walk, each replacing the last, never a field faded to nothing.
        const sb = await open('/searchbox', {}, '#sb');
        await pause(6500);
        const z = await seen(sb);
        assert.equal(z.blank, 0, `ov-searchbox left the field blank in ${z.blank} of ${z.frames} frames (first at ${z.at} ms)`);
        assert.ok(z.words.length >= 2, `its examples walk: ${JSON.stringify(z.words)}`);

        console.log(`search-box-never-blank-chrome: ok (room ${r.frames} frames, ${JSON.stringify(r.words)}; own box ${d.frames} frames)`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
