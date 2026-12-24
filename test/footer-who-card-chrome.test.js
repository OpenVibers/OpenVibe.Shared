'use strict';
const serveCss = require('./helpers/serve-css');
// Review of #925 on 7b0334fc: the open who's-here card clipped at 390 px in both themes, even with ordinary names. In a real
// headless Chrome, a browser-drawn footer (init(), which links footer.css) with Network's /api/frame/online shape:
// The PR's chips never wrap their text (it ends in an ellipsis), and that full width became the card's min-content width:
// the compact footer's open fold (a flex item) and the strip's grid both grew to it, so the card ran to 487 px.
//   - 390 px, compact and full footer, dark and light: every chip (members, the live member's "Streaming" badge and "on Live", each guest) sits
//     inside the open card, the card inside the window, the page never scrolls sideways, and ordinary names and
//     "on <site>" show whole; a very long name ends in an ellipsis inside its chip instead of running past the card.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('footer-who-card-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const ONLINE = {
    members: 4, guests: 3, total: 7,
    people: [
        { name: 'ailala', username: 'ailala', site: 'Community', live: true, live_url: 'https://openvibe.live/@ailala', viewers: 4, viewers_complete: true },
        { name: 'Alex Morgan', username: 'alexm', site: 'Network' },
        { name: 'videocompress', username: 'videocompress', site: 'Video' },
        { name: 'Maximilian Alexander Featherstonehaugh-Worthington', username: 'maxfw', site: 'Community' },
    ],
    guest_sites: [
        { name: 'Video', n: 2, doing: 'watching videos', url: 'https://openvibe.video/' },
        { name: 'Community', n: 1, doing: 'reading the forum', url: 'https://openvibe.community/' },
    ],
    guests_list: [
        { label: 'Guest 4821', site: 'Video', doing: 'watching videos', url: 'https://openvibe.video/' },
        { label: 'Guest 17', site: 'Video', doing: 'watching videos', url: 'https://openvibe.video/' },
        { label: 'Guest 903311', site: 'Community', doing: 'reading the forum', url: 'https://openvibe.community/' },
    ],
};
const page = (mode, variant) => `<!doctype html><html lang="en" data-theme-mode="${mode}" style="color-scheme:${mode}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Who</title></head>
<body style="margin:0;background:${mode === 'light' ? '#fff' : '#000'};color:${mode === 'light' ? '#111' : '#fff'};font-family:sans-serif"><main id="main"><h1>A page</h1></main><footer id="ov-footer" class="ovf"></footer>
<script>const ONLINE = ${JSON.stringify(ONLINE)};
window.fetch = (url) => String(url).includes('/api/frame/online')
    ? Promise.resolve({ ok: true, status: 200, json: async () => ONLINE })
    : Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });</script>
<script src="/shared/footer.js"></script>
<script>OpenVibeFooter.init({ service: 'community', variant: '${variant}', mount: '#ov-footer', structuredData: false });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u.startsWith('/shared/')) { const f = path.join(root, u.slice(8)); if (fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); res.end(fs.readFileSync(f)); return; } res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page(u.includes('light') ? 'light' : 'dark', u.includes('full') ? 'full' : 'compact'));
});
// Open the footer's fold (compact), the card and each guest fold, let their open transitions end, then measure every chip and its parts against the card.
const read = `(async () => {
    const card = document.querySelector('details.ovf-who'); if (!card) return null;
    for (const x of document.querySelectorAll('details.ovf-expand')) x.open = true;
    card.open = true; for (const d of card.querySelectorAll('details.ovf-who-each')) d.open = true;
    // Measure the card as it rests: while ::details-content's open transition runs, its content is still
    // content-visibility:hidden and counts for no width, so a card measured in the tick it opens always fits.
    const finite = (a) => a.effect && a.effect.getComputedTiming().endTime !== Infinity;
    await Promise.all(document.getAnimations().filter(finite).map((a) => a.finished.catch(() => {})));
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const c = card.getBoundingClientRect();
    const out = [];
    for (const el of card.querySelectorAll('.ovf-who-list li, .ovf-who-list a, .ovf-who-list a>*, .ovf-who-guests li, .ovf-who-guests a, .ovf-who-guests a>*')) {
        const r = el.getBoundingClientRect(); if (!r.width) continue;
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5) out.push(el.tagName + '.' + el.className + ' "' + el.textContent.slice(0, 40) + '" ' + Math.round(r.left) + '..' + Math.round(r.right) + ' outside the card ' + Math.round(c.left) + '..' + Math.round(c.right));
    }
    const whole = (el) => el && el.scrollWidth <= el.clientWidth + 1;
    const chip = (name) => [...card.querySelectorAll('.ovf-who-list a')].find((a) => a.textContent.includes(name));
    const long = chip('Featherstonehaugh');
    return {
        vw: innerWidth, cardL: Math.round(c.left), cardR: Math.round(c.right), sideways: document.documentElement.scrollWidth > innerWidth,
        border: getComputedStyle(card).borderTopStyle, chips: card.querySelectorAll('.ovf-who-list a').length, guests: card.querySelectorAll('.ovf-who-guests a').length,
        outside: out,
        ordinaryWhole: ['ailala', 'Alex Morgan', 'videocompress'].map((n) => { const a = chip(n); return n + ':' + (a ? [...a.querySelectorAll('span, small')].every(whole) : 'missing'); }),
        live: (chip('ailala') || {}).textContent || '',
        longCut: !!long && !whole(long.querySelector('span')) && getComputedStyle(long.querySelector('span')).textOverflow === 'ellipsis',
    };
})()`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-footwho-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const [variant, mode] of [['compact', 'dark'], ['compact', 'light'], ['full', 'dark'], ['full', 'light']]) {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
            await p.goto(`http://127.0.0.1:${server.address().port}/${variant}-${mode}`, { maxMs: 8000 });
            await h.eventually(async () => {
                const r = await p.evaluate(read);
                assert.ok(r && r.chips === 4 && r.guests === 3, `${variant} ${mode}: the open card draws four members and three guests (${JSON.stringify(r)})`);
                assert.equal(r.border, 'solid', `${variant} ${mode}: footer.css gives the open card its surface`);
                assert.equal(r.vw, 390, `${variant} ${mode}: nothing widens the phone's 390 px layout`);
                assert.ok(r.cardL >= 0 && r.cardR <= r.vw, `${variant} ${mode}: the card is inside the 390 px window (${r.cardL}..${r.cardR} of ${r.vw})`);
                assert.ok(!r.sideways, `${variant} ${mode}: the page does not scroll sideways`);
                assert.deepEqual(r.outside, [], `${variant} ${mode}: no chip runs past the card:\n${r.outside.join('\n')}`);
                assert.deepEqual(r.ordinaryWhole, ['ailala:true', 'Alex Morgan:true', 'videocompress:true'], `${variant} ${mode}: ordinary names and "on <site>" show whole`);
                assert.match(r.live, /Streaming/, `${variant} ${mode}: the live member wears the Streaming badge`);
                assert.match(r.live, /on Live/, `${variant} ${mode}: the provider comes from the stream link, not the last site`);
                assert.doesNotMatch(r.live, /Community/, `${variant} ${mode}: the last visited site is not named as the stream's provider`);
                assert.ok(r.longCut, `${variant} ${mode}: a very long name ends in an ellipsis inside its chip`);
            });
        }
        console.log('footer-who-card-chrome: the open who\'s-here card at 390 px, compact and full, dark and light: every member and guest chip inside the card, ordinary names whole, a long one cut with an ellipsis: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
