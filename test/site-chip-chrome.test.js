'use strict';
const serveCss = require('./helpers/serve-css');
// A link to another OpenVibe site, drawn as that site (4.453.0; the owner, 12-16, on Live's plain "openre.stream" link:
// "improve all openre.stream branding and labeling across all sites, and capitalize/format it like this: OpenRe.Stream
// and make it stand out better and have a clear/clean visual"). In real Chrome, with navbar.js:
//   - an <a data-ov-site href="https://openre.stream"> in the page becomes a chip when the navbar starts: the site's mark
//     (its own variant), then OpenRe . Stream, the TLD in the accent, on a pill, one line, no taller than its text;
//   - a link to a page off the network, or over http, stays as it was;
//   - siteChip(url) gives one for markup drawn later, with the sub-site's name (Ingest.OpenRe.Stream);
//   - upgradeSiteLinks(root) does markup drawn later, once.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('site-chip-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chip</title><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--accent:#2dd4bf;--accent-light:#5eead4}body{margin:0;background:#0b1220;color:#c3c8d4;font:15px/1.5 system-ui}p{margin:20px}</style>
<script>window.fetch = () => Promise.resolve({ ok: false, status: 404, json: async () => ({}) });</script>
<script src="/shared/navbar.js"></script></head><body><div id="navbar-mount"></div>
<p id="line">Powered by <a id="a1" data-ov-site href="https://openre.stream">openre.stream</a> and your account.</p>
<p><a id="a2" data-ov-site href="https://example.com/x">example</a> <a id="a3" data-ov-site href="http://openre.stream/">plain</a></p>
<div id="later"></div>
<script>OpenVibeNavbar.init({ service: 'live', user: null, links: [{ label: 'Home', href: '/' }], countViews: false, notifications: false, wallet: false, messages: false });</script>
</body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const m = /^\/shared\/([a-z0-9-]+\.(js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': m[2] === 'css' ? 'text/css' : (m[2] === 'woff2' ? 'font/woff2' : 'application/javascript') }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-site-chip-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 600 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await new Promise((ok) => setTimeout(ok, 300));
        const chip = await p.evaluate(`(() => {
            const a = document.getElementById('a1'), r = a.getBoundingClientRect(), line = parseFloat(getComputedStyle(document.getElementById('line')).lineHeight);
            const tld = a.querySelector('.b-tld'), cs = getComputedStyle(a);
            return { cls: a.classList.contains('ov-site-chip'), text: a.querySelector('.ovsc-name').textContent, href: a.href, title: a.title,
                variant: a.querySelector('.ov-mark') && a.querySelector('.ov-mark').getAttribute('data-variant'),
                tld: getComputedStyle(tld).color, core: getComputedStyle(a.querySelector('.b-core')).color, bg: cs.backgroundColor,
                oneLine: r.height <= line * 1.25, h: Math.round(r.height), line };
        })()`);
        assert.ok(chip.cls, 'the link is a chip');
        assert.strictEqual(chip.text, 'OpenRe.Stream', 'written OpenRe.Stream');
        assert.strictEqual(chip.href, 'https://openre.stream/');
        assert.strictEqual(chip.title, 'OpenRe.Stream');
        assert.strictEqual(chip.variant, 'stream', "the site's own mark");
        assert.notStrictEqual(chip.tld, chip.core, 'two-toned: the TLD in the accent');
        assert.notStrictEqual(chip.bg, 'rgba(0, 0, 0, 0)', 'on a pill');
        assert.ok(chip.oneLine, `one line, no taller than its text (${chip.h} px, line ${chip.line})`);
        const others = await p.evaluate(`[document.getElementById('a2'), document.getElementById('a3')].map((a) => a.classList.contains('ov-site-chip') + ':' + a.textContent)`);
        assert.deepStrictEqual(others, ['false:example', 'false:plain'], 'off the network, or over http: as it was');
        const later = await p.evaluate(`(() => {
            const c = OpenVibeNavbar.siteChip('https://ingest.openre.stream/whip');
            const box = document.getElementById('later');
            box.innerHTML = '<a data-ov-site href="https://pastes.openvibe.tools/">pastes</a>';
            const n1 = OpenVibeNavbar.upgradeSiteLinks(box), n2 = OpenVibeNavbar.upgradeSiteLinks(box);
            return { name: c.querySelector('.ovsc-name').textContent, cls: c.className, n1, n2, pastes: box.querySelector('.ovsc-name').textContent,
                none: OpenVibeNavbar.siteChip('https://example.com/'), name2: OpenVibeNavbar.siteName('openre.stream') };
        })()`);
        assert.deepStrictEqual(later, { name: 'Ingest.OpenRe.Stream', cls: 'ov-site-chip', n1: 1, n2: 0, pastes: 'Pastes.OpenVibe.Tools', none: null, name2: 'OpenRe.Stream' });
        assert.deepStrictEqual(errors, []);
        console.log('site-chip-chrome: openre.stream links read OpenRe.Stream with its mark on a pill; off-network links stay links');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
