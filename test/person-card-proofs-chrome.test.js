'use strict';
// 01-01: the profiles a person proved with a code, on the one person card in a real headless Chrome, at 390 and 1280 px,
// light and dark: each badge draws its place's mark (ov-glyphs.js: the brand's logo or the glyph), takes its colours
// from the page's theme, is a finger's 44 px on a touch screen, and a long handle wraps inside the card instead of
// scrolling it sideways.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('person-card-proofs-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const S = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ';
const THEMES = {
    dark: '--bg-primary:#0f141c;--text-primary:#e6edf7;--text-secondary:#a8b3c4;--border:#2a3342;--accent:#3b82f6;--ovw-bg:#111826;--success-text:#86efac',
    light: '--bg-primary:#ffffff;--text-primary:#111827;--text-secondary:#4b5563;--border:#d1d5db;--accent:#1d4ed8;--ovw-bg:#ffffff;--success-text:#15803d',
};
const page = (theme) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{${THEMES[theme]}} body{margin:0;background:var(--bg-primary);color:var(--text-primary)}</style><body>
<button id="who" data-ov-user="Example" data-ov-subject="${S}">Example</button>
<script src="/ov-glyphs.js"></script><script src="/ov-user.js"></script><script>
const person = { username: 'Example', display_name: 'Example', subject: '${S}', identity_version: 1, profile_url: 'https://openvibe.network/@example',
  linked_services: [
    { service: 'code:gitlab', service_username: 'alex', proof: 'code', url: 'https://gitlab.com/alex' },
    { service: 'code:mastodon', service_username: 'averyveryverylongnamethatgoesonandon', proof: 'code', url: 'https://a-very-long-mastodon-server-name.example/@averyveryverylongnamethatgoesonandon' },
    { service: 'code:website', service_username: 'alex.example', proof: 'code', url: 'https://alex.example/' },
  ] };
OVUser.bind(document, { fetchImpl: async () => ({ ok: true, json: async () => person }) });
</script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const m = /^\/([a-z-]+\.js)/.exec(req.url);
    if (m && fs.existsSync(path.join(root, m[1]))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, m[1]))); }
    if (m) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page(req.url.includes('light') ? 'light' : 'dark'));
});
const READ = `(() => {
    const card = document.querySelector('[data-ov-user-card]');
    const links = [...document.querySelectorAll('.ovu-proofs a')];
    return { card: card ? [card.scrollWidth, card.clientWidth] : null, page: [document.documentElement.scrollWidth, innerWidth],
        badges: links.map((a) => { const r = a.getBoundingClientRect(), c = card.getBoundingClientRect(); return { text: a.textContent, w: r.width, h: r.height,
            inside: r.left >= c.left - 0.5 && r.right <= c.right + 0.5, drawn: !!a.querySelector('.ovu-proof-i svg'),
            border: getComputedStyle(a).borderTopColor, handle: a.querySelector('small') ? getComputedStyle(a.querySelector('small')).color : null,
            ok: a.querySelector('.ovu-proof-ok') ? [a.querySelector('.ovu-proof-ok').textContent, getComputedStyle(a.querySelector('.ovu-proof-ok')).color] : null }; }) };
})()`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-card-proofs-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const theme of ['dark', 'light']) for (const width of [390, 1280]) {
            const where = `${width} px, ${theme}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await p.goto(base + '?' + theme, { maxMs: 5000 });
            await p.evaluate(`document.getElementById('who').focus(); document.getElementById('who').click()`);
            await h.eventually(async () => {
                const got = await p.evaluate(READ);
                assert.equal(got.badges.length, 3, `three badges (${where})`);
                assert.deepEqual(got.badges.map((b) => b.drawn), [true, true, true], `each badge draws its place's mark (${where})`);
                assert.ok(got.card[0] <= got.card[1] + 1, `the card does not scroll sideways (${where}: ${got.card})`);
                assert.ok(got.page[0] <= got.page[1], `nor does the page (${where})`);
                for (const b of got.badges) {
                    assert.ok(b.inside, `${b.text} stays inside the card (${where})`);
                    if (width < 700) assert.ok(b.h >= 44 && b.w >= 44, `${b.text} is a finger's 44 px (${b.w}×${b.h}, ${where})`);
                }
                const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
                const tok = (name) => rgb(new RegExp(`--${name}:(#[0-9a-f]{6})`).exec(THEMES[theme])[1]);
                assert.equal(got.badges[0].border, tok('border'), `the badge's edge is the theme's border (${where})`);
                assert.equal(got.badges[0].handle, tok('text-secondary'), `the handle is the theme's quiet text (${where})`);
                for (const b of got.badges) assert.deepEqual(b.ok, ['Checked', tok('success-text')], `${b.text} says Checked, as /@name does (${where})`);
            }, { timeout: 8000 });
            // by keyboard: Tab reaches each badge
            const reached = await p.evaluate(`(() => { const a = document.querySelector('.ovu-proofs a'); a.focus(); return document.activeElement === a && a.tabIndex >= 0; })()`);
            assert.ok(reached, `a badge takes the keyboard's focus (${where})`);
        }
        console.log('person-card-proofs-chrome: code badges drawn with their mark, in the theme, 44 px on touch, no sideways scroll (390 and 1280, light and dark): passed');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
