'use strict';
// 01-01: the classic person card (user-card.js, painted when ov-user.js cannot load) shows the profiles a person proved
// with a code as the same "Checked" badges as the one card and /@name, in a real headless Chrome at 390 and 1280 px,
// light and dark: each badge draws its place's mark, takes its colours from the page's theme ("Checked" in the success
// text), is a finger's 44 px on a touch screen, and a long handle wraps inside the card instead of scrolling it sideways.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('user-card-proofs-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const THEMES = {
    dark: '--bg-primary:#0f141c;--bg-card:#161d29;--text-primary:#e6edf7;--text-secondary:#a8b3c4;--border:#2a3342;--accent:#3b82f6;--success-text:#86efac',
    light: '--bg-primary:#ffffff;--bg-card:#f8fafc;--text-primary:#111827;--text-secondary:#4b5563;--border:#d1d5db;--accent:#1d4ed8;--success-text:#15803d',
};
const data = { ok: true, user: { id: 42, username: 'Example', display_name: 'Example', role: 'user', linked_services: [
    { service: 'twitch', service_username: 'signin-only' },
    { service: 'code:gitlab', service_username: 'alex', proof: 'code', url: 'https://gitlab.com/alex' },
    { service: 'code:mastodon', service_username: 'averyveryverylongnamethatgoesonandon', proof: 'code', url: 'https://a-very-long-mastodon-server-name.example/@averyveryverylongnamethatgoesonandon' },
    { service: 'code:website', service_username: 'alex.example', proof: 'code', url: 'https://alex.example/' },
] } };
const page = (theme) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>:root{${THEMES[theme]}} body{margin:0;background:var(--bg-primary);color:var(--text-primary)}</style><body>
<button id="who">Example</button>
<script>window.fetch = async () => ({ ok: true, json: async () => (${JSON.stringify(data)}) });</script>
<script src="/ov-glyphs.js"></script><script src="/user-card.js"></script><script>
OpenVibeUserCard.init({ apiBase: 'https://openvibe.network' });
document.getElementById('who').addEventListener('click', (e) => OpenVibeUserCard.show('42', e.currentTarget));
</script>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const m = /^\/([a-z-]+\.js)/.exec(req.url);
    // The one card is not there, so the classic card paints.
    if (m && m[1] !== 'ov-user.js' && fs.existsSync(path.join(root, m[1]))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, m[1]))); }
    if (m) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page(req.url.includes('light') ? 'light' : 'dark'));
});
const READ = `(() => {
    const card = document.querySelector('.openvibe-usercard');
    if (!card) return null;
    const links = [...card.querySelectorAll('.ovu-proofs a')];
    return { card: [card.scrollWidth, card.clientWidth], page: [document.documentElement.scrollWidth, innerWidth], text: card.textContent,
        badges: links.map((a) => { const r = a.getBoundingClientRect(), c = card.getBoundingClientRect(), ok = a.querySelector('.ovu-proof-ok'); return { text: a.textContent, w: r.width, h: r.height,
            inside: r.left >= c.left - 0.5 && r.right <= c.right + 0.5, drawn: !!a.querySelector('.ovu-proof-i svg'), rel: a.rel,
            border: getComputedStyle(a).borderTopColor, handle: a.querySelector('small') ? getComputedStyle(a.querySelector('small')).color : null,
            ok: ok ? [ok.textContent, getComputedStyle(ok).color, ok.getBoundingClientRect().right <= r.right + 0.5] : null }; }) };
})()`;
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'user-card-proofs-'));
    const browser = await h.launch({ tmpDir });
    try {
        for (const theme of ['dark', 'light']) for (const width of [390, 1280]) {
            const where = `${width} px, ${theme}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await p.goto(base + '?' + theme, { maxMs: 5000 });
            await p.evaluate(`document.getElementById('who').click()`);
            const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
            const tok = (name) => rgb(new RegExp(`--${name}:(#[0-9a-f]{6})`).exec(THEMES[theme])[1]);
            await h.eventually(async () => {
                const got = await p.evaluate(READ);
                assert.ok(got, `the classic card opened (${where})`);
                assert.equal(got.badges.length, 3, `three badges (${where})`);
                assert.ok(!/signin-only/.test(got.text), `a sign-in link is not a badge (${where})`);
                assert.deepEqual(got.badges.map((b) => b.drawn), [true, true, true], `each badge draws its place's mark (${where})`);
                assert.ok(got.card[0] <= got.card[1] + 1, `the card does not scroll sideways (${where}: ${got.card})`);
                assert.ok(got.page[0] <= got.page[1], `nor does the page (${where})`);
                for (const b of got.badges) {
                    assert.ok(b.inside, `${b.text} stays inside the card (${where})`);
                    assert.equal(b.rel, 'ugc nofollow noopener noreferrer', `not rel="me" (${where})`);
                    assert.deepEqual(b.ok, ['Checked', tok('success-text'), true], `${b.text} says Checked in the theme's success text (${where})`);
                    if (width < 700) assert.ok(b.h >= 44 && b.w >= 44, `${b.text} is a finger's 44 px (${b.w}×${b.h}, ${where})`);
                }
                assert.equal(got.badges[0].border, tok('border'), `the badge's edge is the theme's border (${where})`);
                assert.equal(got.badges[0].handle, tok('text-secondary'), `the handle is the theme's quiet text (${where})`);
            }, { timeout: 8000 });
            const reached = await p.evaluate(`(() => { const a = document.querySelector('.openvibe-usercard .ovu-proofs a'); a.focus(); return document.activeElement === a && a.tabIndex >= 0; })()`);
            assert.ok(reached, `a badge takes the keyboard's focus (${where})`);
        }
        console.log('user-card-proofs-chrome: the classic card shows the "Checked" badges with their mark, in the theme, 44 px on touch, no sideways scroll (390 and 1280, light and dark): passed');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
