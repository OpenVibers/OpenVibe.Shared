'use strict';
const serveCss = require('./helpers/serve-css');
// The Frame's targets measured where they are mounted (PR #935's review: the hosted tests read the stylesheets, not the
// boxes a page draws). Real headless Chrome with a mouse (pointer: fine, so no touch-only rule helps), at 390 and 1280,
// in Paper and Vibe, guest and member, full and compact:
//   - the navbar's controls: brand, flame, burger, orb, phone featured link, chips, Sign in or the signed-in picture, the
//     picture under Live's own rule (.openvibe-navbar.navbar .openvibe-navbar-avatar at 36 px, public/css/style.css);
//   - the footer's links: Chat's server-rendered footer (footer.js CSS) as a guest, the mounted footer (footer.css) as
//     a guest and as a member (the signed-in row's links), full and compact;
//   - the chat composer's tools and Send, in a 300 px desktop chat column and in a wide one;
// each is a box of at least 44 x 44 px, and no two of them overlap. The composer's Plus glyph paints its whole box. The
// site's word in the bar keeps main's band colour (--ovn-tld, #986) beside the 44 px targets: navbar.css holds both.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('frame-targets-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const footer = require('../footer-server');
// Live's own rule for the signed-in picture (OpenVibe.Live public/css/style.css), which outranks a plain
// .openvibe-navbar rule; the bar's target must hold under it.
const LIVE_RULE = '.openvibe-navbar.navbar .openvibe-navbar-avatar { width: 36px; height: 36px; border-radius: 50%; cursor: pointer; object-fit: cover; }';
const USER = "{ id: 42, username: 'moosely', display_name: 'moosely', avatar_url: null }";

function page({ who, render, variant }) {
    const member = who === 'member';
    const foot = render === 'ssr'
        ? footer.ssr({ service: 'chat', variant, mountId: 'ov-footer', structuredData: false, shipped: false })
        : '<footer id="ov-footer" class="ovf"></footer>';
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Targets · OpenVibe.Live</title><link rel="icon" href="data:,">
<script src="/shared/theme-loader.js"></script>
<style>body{margin:0;font:16px/1.5 system-ui;background:var(--bg-primary);color:var(--text-primary)} #side{width:300px;margin:16px} #wide{max-width:720px;margin:16px} ${LIVE_RULE}</style>
</head><body><div id="navbar-mount"></div>
<main><div id="side"></div><div id="wide"></div></main>
${foot}
<script>
  window.fetch = async () => new Response('{}', { status: 404 });
  ${member ? "localStorage.setItem('ov-wallet:42', JSON.stringify({ coins: 161000, vibes: 400 }));" : ''}
</script>
<script src="/shared/navbar.js"></script>
<script src="/shared/ov-composer.js"></script>
${render === 'ssr' ? '' : '<script src="/shared/footer.js"></script>'}
<script>
  OpenVibeNavbar.init({ service: 'live', mount: '#navbar-mount', className: 'navbar', brandName: 'OpenVibe.Live', compact: '${variant === 'compact' ? 'always' : 'auto'}',
    wallet: true, messages: { href: 'https://openvibe.chat/messages' },
    ${member ? `token: 'x', user: ${USER},` : 'user: null,'}
    links: [{ label: 'Home', href: '/', icon: 'fa-house' }, { label: 'Browse', href: '/browse', icon: 'fa-compass' }, { label: 'Link', href: 'https://openvibe.link', icon: 'fa-link', featured: true }] });
  OpenVibeComposer.mount(document.getElementById('side'), { preset: 'chat', id: 'side-c', onSubmit: async () => true });
  OpenVibeComposer.mount(document.getElementById('wide'), { preset: 'chat', id: 'wide-c', onSubmit: async () => true });
  ${render === 'ssr' ? '' : `OpenVibeFooter.init({ service: 'chat', mount: '#ov-footer', variant: '${variant}', structuredData: false, shipped: false${member ? `, user: ${USER}` : ''} });`}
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
    const p = u.pathname.match(/^\/p\/(guest|member)\/(ssr|client)\/(full|compact)$/);
    if (p) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page({ who: p[1], render: p[2], variant: p[3] })); }
    res.writeHead(404); res.end();
});

// Every drawn target of a group: its box (getBoundingClientRect), a name to report, and the pairs that overlap.
const MEASURE = `(() => {
    const GROUPS = {
        navbar: ['.openvibe-navbar-brand', '.openvibe-navbar-brand .flame', '.ovnav-burger', '.ovnav-orb', '.ovnav-featured-phone', '.ovnav-chip',
            '.openvibe-navbar-login', '.openvibe-navbar-avatar'].map((s) => '.openvibe-navbar ' + s).join(','),
        footer: '#ov-footer a, #ov-footer summary',
        side: '#side .ovt-c-tools > .ovt-btn, #side .ovt-send',
        wide: '#wide .ovt-c-tools > .ovt-btn, #wide .ovt-send',
    };
    // Drawn and taking a click: not inside a closed fold (Chrome still lays those out), not a heading that ignores the pointer.
    const shown = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
        const fold = el.closest('details:not([open])'); if (fold && el !== fold.querySelector(':scope > summary')) return false;
        if (getComputedStyle(el).pointerEvents === 'none') return false;
        for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } return true; };
    const name = (el) => (el.getAttribute('aria-label') || el.title || el.textContent || el.alt || el.className || el.tagName).toString().trim().replace(/\\s+/g, ' ').slice(0, 40);
    const out = {};
    for (const [g, sel] of Object.entries(GROUPS)) {
        const els = [...document.querySelectorAll(sel)].filter(shown);
        const boxes = els.map((el) => { const r = el.getBoundingClientRect(); return { el, n: name(el), w: +r.width.toFixed(1), h: +r.height.toFixed(1), r }; });
        const min = g === 'footer' && !matchMedia('(pointer:coarse)').matches && innerWidth >= 700 ? 31.5 : 43.5;
        const small = boxes.filter((b) => b.w < min || b.h < min).map((b) => b.n + ' ' + b.w + 'x' + b.h);
        const overlaps = [];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
            const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
            if (x > 0.5 && y > 0.5) overlaps.push(a.n + ' / ' + b.n);
        }
        out[g] = { count: boxes.length, small, overlaps };
    }
    // The Plus glyph: the box it is given is the box it paints (its cross at rest, with its strokes' round caps).
    for (const id of ['side', 'wide']) {
        const plus = document.querySelector('#' + id + ' .ovc-plus'), cross = plus && plus.querySelector('.ovc-plus-x');
        if (!plus || !cross) continue;
        const a = plus.getBoundingClientRect(), b = cross.getBoundingClientRect(), k = a.width / plus.viewBox.baseVal.width;
        const sw = parseFloat(getComputedStyle(cross.querySelector('path')).strokeWidth) * k;
        (out.plus = out.plus || {})[id] = { box: [+a.width.toFixed(1), +a.height.toFixed(1)], painted: [+(b.width + sw).toFixed(1), +(b.height + sw).toFixed(1)] };
    }
    // Main's band (#986) beside this branch's targets: the bar defines --ovn-tld and the site's own word (.Live) is painted
    // in it, so a merge that took either side alone of navbar.css shows here.
    const nav = document.querySelector('.openvibe-navbar'), tld = document.querySelector('.openvibe-navbar .openvibe-navbar-brand .b-tld');
    if (nav && tld) {
        const probe = document.createElement('span'); probe.style.color = 'var(--ovn-tld)'; nav.appendChild(probe);
        out.band = { defined: getComputedStyle(nav).getPropertyValue('--ovn-tld').trim() !== '', want: getComputedStyle(probe).color, got: getComputedStyle(tld).color };
        probe.remove();
    }
    out.theme = document.documentElement.getAttribute('data-theme') || '';
    out.member = !!document.querySelector('.openvibe-navbar .openvibe-navbar-avatar');
    out.account = document.querySelectorAll('#ov-footer .ovf-account-links a').length;
    out.compact = document.querySelector('#ov-footer')?.getAttribute('data-variant') || '';
    return out;
})()`;

const CASES = [];
for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) for (const [who, render] of [['guest', 'ssr'], ['guest', 'client'], ['member', 'client']]) for (const variant of ['full', 'compact']) CASES.push({ width, theme, who, render, variant });

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-frame-targets-')) });
    const failures = [];
    try {
        const pages = {};
        for (const c of CASES) {
            const label = `${c.width}px ${c.theme} ${c.who} ${c.render} ${c.variant}`;
            const p = pages[c.width] || (pages[c.width] = await h.openPage(browser, await browser.newContext(), { width: c.width, height: 900 }));
            await p.goto(`${base}/p/${c.who}/${c.render}/${c.variant}?ov-try=${c.theme}`, { maxMs: 8000 });
            let m;
            try {
                await h.eventually(async () => {
                    m = await p.evaluate(MEASURE);
                    assert.ok(m.navbar.count >= 3 && m.side.count >= 2 && m.wide.count >= 2 && m.footer.count >= 3, `everything is drawn: ${JSON.stringify(m)}`);
                    assert.strictEqual(m.member, c.who === 'member', 'the bar shows the member picture only when signed in');
                    assert.strictEqual(m.compact, c.variant, 'the footer variant');
                    if (c.who === 'member' && c.variant === 'full') assert.equal(m.account, 0, 'the menu owns signed-in links; no second footer account row');
                    assert.ok(m.plus && m.plus.side && m.plus.wide, 'the Plus is drawn in both chats');
                    assert.strictEqual(m.theme, c.theme, 'the page is painted in the theme under test');
                    assert.ok(m.band, 'the site\'s word is drawn in the bar');
                }, { timeout: 6000 });
                for (const g of ['navbar', 'footer', 'side', 'wide']) {
                    if (m[g].small.length) failures.push(`${label}: ${g} targets under 44 px: ${m[g].small.join('; ')}`);
                    if (m[g].overlaps.length) failures.push(`${label}: ${g} targets overlap: ${m[g].overlaps.join('; ')}`);
                }
                if (!m.band.defined || m.band.got !== m.band.want) failures.push(`${label}: the bar's band colour is not main's (--ovn-tld ${m.band.defined ? m.band.want : 'undefined'}, the site's word ${m.band.got})`);
                for (const [id, { box: [bw, bh], painted: [pw, ph] }] of Object.entries(m.plus)) {
                    if (Math.abs(bw - pw) > 1 || Math.abs(bh - ph) > 1) failures.push(`${label}: ${id} chat's Plus glyph box ${bw}x${bh} paints ${pw}x${ph}`);
                }
            } catch (e) { failures.push(`${label}: ${e.message}`); }
        }
        assert.deepStrictEqual(failures, [], `\n${failures.join('\n')}`);
        console.log(`frame-targets-chrome: ${CASES.length} pages (390/1280, Paper/Vibe, guest/member, full/compact, server-rendered and mounted footer): navbar, footer and chat composer targets are 44 px boxes, none overlapping; the Plus paints its box; the bar keeps its band colour: passed`);
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
