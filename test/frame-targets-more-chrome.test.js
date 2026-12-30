'use strict';
const serveCss = require('./helpers/serve-css');
// The targets PR #935's second review still found under a finger, measured where they are drawn in real headless Chrome
// at 390 (a touch screen, as the harness gives a phone width) and 1280 (no touch screen, so no (pointer: coarse) rule
// helps: the case the review measured), in Paper and Vibe:
//   - the footer's "who is online" strip: the head that opens it, each person, "See each guest" and each guest, the
//     count tiles, under the mounted footer's stylesheet (footer.css) and under the server-rendered copy (footer.js CSS);
//   - the changelog's "Load more" (shipped.css);
//   - the notification bell (notification-ui.css).
// Each is a box of at least 44 x 44 px.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('frame-targets-more-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const footer = require('../footer-server');
const READ = {
    updated: '2026-11-10T10:00:00.000Z', members: 2, guests: 2, total: 4, more: 0,
    people: [{ name: 'Ann', username: 'ann', avatar: '', site: 'Live' }, { name: 'Bob', username: 'bob', avatar: '', site: 'Games' }],
    guests_list: [{ label: 'Guest 4821', site: 'Live', doing: 'watching', url: 'https://openvibe.live/' }, { label: 'Guest 0193', site: 'Chat', doing: 'reading', url: 'https://openvibe.chat/' }],
    live: { channels: 2, watching: 41, first: [{ name: 'Eve', url: 'https://openvibe.live/@eve' }] },
    counts: [{ id: 'joined', label: 'Joined this week', value: 23, icon: 'members', url: 'https://openvibe.network/stats' }],
    items: [{ label: 'Clips', icon: 'clapper', link: 'https://openvibe.live/clips', value: 1284 }],
};
const STRIP = footer.onlineHTML(footer.cleanOnline(READ), true);
const LOG = { entries: [{ service: 'wiki', sha: 'c'.repeat(40), subject: 'three', deployed_at: '2026-12-20T10:00:00.000Z', kind: 'better' }], next: 'CUR', posts: [], sites: [{ service: 'wiki' }] };

function page(css, folds) {
    const look = css === 'ssr' ? `<style>${footer.CSS}</style>` : '<link rel="stylesheet" href="/shared/footer.css">';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Targets · OpenVibe.Live</title><link rel="icon" href="data:,">
<script src="/shared/theme-loader.js"></script>${look}
<style>body{margin:0;font:16px/1.5 system-ui;background:var(--bg-primary);color:var(--text-primary)} #bells,#log{margin:16px}</style>
</head><body><div id="bells"></div><div id="log"></div>
<footer id="ov-footer" class="ovf"><div class="ovf-status"><div class="ovf-pulse">${STRIP}</div></div></footer>
<script>
  ${folds === 'open' ? "for (const d of document.querySelectorAll('#ov-footer details')) d.open = true;" : ''}
  window.fetch = async (url) => String(url).includes('changelog') ? new Response(${JSON.stringify(JSON.stringify(LOG))}, { status: 200, headers: { 'content-type': 'application/json' } }) : new Response('{}', { status: 404 });
</script>
<script src="/shared/shipped.js"></script>
<script src="/shared/notification-ui.js"></script>
<script>
  OpenVibeShipped.log(document.getElementById('log'), { service: 'wiki', api: 'https://example.test/api/v1/changelog' });
  OpenVibeNotifications.init({ token: () => null, apiBase: '/nowhere' });
  OpenVibeNotifications.createBell(document.getElementById('bells'));
</script></body></html>`;
}

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/shared\/([a-z0-9-]+\.(?:js|woff2))$/);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'font/woff2' });
        return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    const p = u.pathname.match(/^\/p\/(ssr|client)\/(closed|open)$/);
    if (p) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(p[1], p[2])); }
    res.writeHead(404); res.end();
});

const MEASURE = `(() => {
    const GROUPS = {
        who: '#ov-footer .ovf-who > summary, #ov-footer .ovf-who-list a, #ov-footer .ovf-who-each > summary, #ov-footer .ovf-who-guests a',
        tiles: '#ov-footer a.ovf-stat, #ov-footer a.ovf-live-note',
        more: '#log .ov-shipped-more',
        bell: '#bells .openvibe-bell',
    };
    const shown = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
        // Inside a closed fold only its own summary is drawn (Chrome still lays the rest out), at every level.
        for (let d = el.closest('details:not([open])'); d; d = d.parentElement && d.parentElement.closest('details:not([open])')) if (!d.querySelector(':scope > summary').contains(el)) return false;
        for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } return true; };
    const name = (el) => (el.getAttribute('aria-label') || el.textContent || el.className || el.tagName).toString().trim().replace(/\\s+/g, ' ').slice(0, 40);
    const out = {};
    for (const [g, sel] of Object.entries(GROUPS)) {
        const boxes = [...document.querySelectorAll(sel)].filter(shown).map((el) => { const r = el.getBoundingClientRect(); return { n: name(el), w: +r.width.toFixed(1), h: +r.height.toFixed(1) }; });
        out[g] = { count: boxes.length, small: boxes.filter((b) => b.w < 43.5 || b.h < 43.5).map((b) => b.n + ' ' + b.w + 'x' + b.h) };
    }
    out.theme = document.documentElement.getAttribute('data-theme') || '';
    out.coarse = matchMedia('(pointer: coarse)').matches;
    // Opened folds fade and rise in (ovf-rise): a box is measured at rest, once every finite animation has ended.
    out.settled = document.getAnimations().every((a) => a.playState === 'finished' || !Number.isFinite(a.effect.getComputedTiming().endTime));
    return out;
})()`;

const CASES = [];
for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) for (const css of ['client', 'ssr']) for (const folds of ['closed', 'open']) CASES.push({ width, theme, css, folds });

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-frame-targets-more-')) });
    const failures = [];
    try {
        const pages = {};
        for (const c of CASES) {
            const label = `${c.width}px ${c.theme} ${c.css === 'ssr' ? 'server-rendered footer' : 'footer.css'}, folds ${c.folds}`;
            const p = pages[c.width] || (pages[c.width] = await h.openPage(browser, await browser.newContext(), { width: c.width, height: 900 }));
            await p.goto(`${base}/p/${c.css}/${c.folds}?ov-try=${c.theme}`, { maxMs: 8000 });
            let m;
            try {
                await h.eventually(async () => {
                    m = await p.evaluate(MEASURE);
                    assert.ok(m.who.count >= (c.folds === 'open' ? 6 : 1) && m.tiles.count >= 1 && m.more.count === 1 && m.bell.count === 1, `everything is drawn: ${JSON.stringify(m)}`);
                    assert.ok(m.settled, 'every fade has ended');
                    assert.strictEqual(m.theme, c.theme, 'the page is painted in the theme under test');
                    assert.strictEqual(m.coarse, c.width < 700, 'a touch screen only at the phone width: at 1280 no touch-only rule applies');
                }, { timeout: 6000 });
                for (const g of ['who', 'tiles', 'more', 'bell']) if (m[g].small.length) failures.push(`${label}: ${g} targets under 44 px: ${m[g].small.join('; ')}`);
            } catch (e) { failures.push(`${label}: ${e.message}`); }
        }
        assert.deepStrictEqual(failures, [], `\n${failures.join('\n')}`);
        console.log(`frame-targets-more-chrome: ${CASES.length} pages (390/1280, Paper/Vibe, footer.css and the server-rendered copy, folds closed and open): the footer's online strip, Load more and the bell are 44 px boxes, with and without a touch screen: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
