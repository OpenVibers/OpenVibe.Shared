'use strict';
// The footer is drawn when somebody comes near it (docs/fold.md, 12-29): pages built by shell.page, in real Chrome at
// 390 px (touch) and 1280 px:
//   - a long page folds its footer on a fresh visit: its insides are not styled and footer.js has not rewritten it, it
//     keeps the place guessed for this width, every link is still in the HTML, and print shows it;
//   - near the screen it opens and footer.js takes it over then (its groups are tap targets on a phone); the next visit
//     keeps the height last seen, so opening it moves nothing;
//   - Tab, and a link to an #anchor in it, open it;
//   - a short page's footer is on the first screen and is never folded in any frame;
//   - a Boost swap to a short page opens it;
//   - the "What shipped" strip in a page's fold root is mounted by shipped.js only as it opens;
//   - with fold: false (no fold in the head) the footer is started at once, as before.
//   node test/footer-fold-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const h = require('../browser-harness');
const serve = require('../serve');
const shell = require('../shell');
const frame = require('../frame');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('footer-fold-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const NAVBAR = { service: 'wiki', countViews: false, notifications: false, wallet: false, messages: false, presence: false, dock: false,
    releaseWatch: false, networkLinks: false, speculate: false, appBar: false };
const FOOTER = { service: 'wiki', variant: 'full', updates: '/updates', pulse: false, structuredData: false };
// Every frame from the first: is the footer there, open, and is anything inside it shown.
const WATCH = `<script>window.frames_ = []; (function tick() { var f = document.getElementById('ov-footer');
    if (f) frames_.push({ open: f.hasAttribute('data-ov-open'), shown: [].some.call(f.children, function (c) { return getComputedStyle(c).display !== 'none'; }) });
    if (frames_.length < 600) requestAnimationFrame(tick); })();</script>`;
// The printed footer's first box, kept to tell whether footer.js has rewritten it.
const KEEP = `<script>window.printed = document.querySelector('#ov-footer > .ovf-inner');</script>`;
const entry = (n) => ({ service: 'wiki', repo: 'OpenVibers/OpenVibe.Wiki', sha: String(n).repeat(40).slice(0, 40), short: String(n).repeat(7).slice(0, 7),
    subject: `Change ${n}`, plain: `Change ${n}`, kind: 'new', areas: [], author: null, deployed_at: '2026-12-28T06:34:32.000Z',
    url: `https://git.openvibe.codes/OpenVibers/OpenVibe.Wiki/commit/${String(n).repeat(40).slice(0, 40)}` });
const ITEMS = { entries: [1, 2, 3].map(entry), latest_post: null };

function page({ tall = true, fold, strip = false } = {}) {
    const body = `<main id="main"${strip ? ' data-ov-fold-root' : ''}><h1>A page</h1><p><a id="to-footer" href="#ov-footer">To the end</a></p>`
        + (tall ? '<div id="tall" style="height: 7000px"></div>' : '<p>Short.</p>')
        + (strip ? frame.shipped({ service: 'wiki', items: ITEMS, now: Date.parse('2026-12-28T07:00:00Z') }) + frame.shippedScript({ base: '' }) : '')
        + '</main>';
    return shell.page({ name: 'wiki', title: 'Footer fold', description: 'The footer is drawn near.', head: WATCH, navbar: NAVBAR, footer: FOOTER, body,
        ...(fold === false ? { fold: false } : {}) }).replace('</body>', `${KEEP}</body>`);
}

async function server() {
    const pages = new Map();
    const app = express();
    app.use('/shared', serve.handler());
    app.get('/p/:name', (req, res) => res.type('html').set('Cache-Control', 'no-store').send(pages.get(req.params.name)));
    app.get('/other', (req, res) => res.type('html').send('<!doctype html><title>Other</title><p>Another page.</p>'));
    const srv = http.createServer(app);
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    return { base: `http://127.0.0.1:${srv.address().port}`, pages, close: () => srv.close() };
}
async function go(page, url) {
    await page.send('Page.navigate', { url });
    await h.eventually(async () => assert.ok(await page.evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`), `${url} loaded`), { timeout: 30000 });
    await page.evaluate('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))');
}
const STATE = `(() => { const f = document.getElementById('ov-footer'), r = f.getBoundingClientRect();
    return { folding: document.documentElement.hasAttribute('data-ov-folding'), open: f.hasAttribute('data-ov-open'), h: Math.round(r.height),
        top: Math.round(r.top), page: document.documentElement.scrollHeight, links: f.querySelectorAll('a[href]').length,
        shown: [...f.children].some((c) => getComputedStyle(c).display !== 'none'), rewritten: !!window.printed && !window.printed.isConnected,
        live: f.hasAttribute('data-ovf-live'), taps: [...f.querySelectorAll('details.ovf-fold > summary')].map((s) => s.tabIndex),
        sideways: document.documentElement.scrollWidth > innerWidth }; })()`;
const near = `(() => { const f = document.getElementById('ov-footer'); scrollTo(0, f.getBoundingClientRect().top + scrollY - innerHeight * 1.5); })()`;

(async () => {
    const srv = await server();
    srv.pages.set('long', page());
    srv.pages.set('short', page({ tall: false }));
    srv.pages.set('plain', page({ fold: false }));
    srv.pages.set('strip', page({ strip: true }));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'footer-fold-')) });
    const report = [];
    try {
        for (const [width, guess] of [[390, 1060], [1280, 485]]) {
            const ctx = await browser.newContext();
            const page = await h.openPage(browser, ctx, { width, height: 844, block: ['*://openvibe.network/*', '*://*.openvibe.network/*', '*://openvibe.report/*'] });
            const long = srv.base + '/p/long', other = srv.base + '/other';
            try {
                // A fresh visit to a long page: folded, untouched, in its guessed place, every link in the HTML.
                await go(page, other);
                await go(page, long);
                let s = await page.evaluate(STATE);
                assert.ok(s.folding && !s.open, `${width}: the footer is folded far below the screen`);
                assert.ok(!s.shown, `${width}: nothing inside the folded footer is styled`);
                assert.ok(s.live && !s.rewritten, `${width}: footer.js has started it and waits: the printed footer is not rewritten`);
                assert.equal(s.h, guess, `${width}: the folded footer keeps the place guessed for this width`);
                assert.ok(s.links > 50, `${width}: every link of the footer is in the HTML (${s.links})`);
                assert.ok(!s.sideways, `${width}: no sideways scroll`);
                await page.send('Emulation.setEmulatedMedia', { media: 'print' });
                assert.ok((await page.evaluate(STATE)).shown, `${width}: printed, the footer shows`);
                await page.send('Emulation.setEmulatedMedia', { media: '' });
                // Near the screen it opens and footer.js takes it over.
                await page.evaluate(near);
                await h.eventually(async () => { s = await page.evaluate(STATE); assert.ok(s.open && s.shown && s.rewritten, `${width}: opened near the screen and drawn by footer.js`); }, { timeout: 30000 });
                if (width === 390) assert.ok(s.taps.length > 3 && s.taps.every((t) => t === 0), '390: each group is a tap target once it opens');
                const seen = s.h;
                // The next visit keeps the height last seen: opening it moves nothing below or above.
                await go(page, other);
                await go(page, long);
                s = await page.evaluate(STATE);
                assert.ok(!s.open && !s.rewritten, `${width}: folded again on the next visit`);
                assert.equal(s.h, seen, `${width}: in the place it took open last time (${seen})`);
                const before = s.page;
                await page.evaluate(near);
                await h.eventually(async () => { s = await page.evaluate(STATE); assert.ok(s.open && s.rewritten); }, { timeout: 30000 });
                assert.ok(Math.abs(s.page - before) <= 1, `${width}: the page's length does not jump as it opens (${before} → ${s.page})`);
                report.push(`${width}: folded at ${guess} px (guess), opened near and drawn by footer.js at ${seen} px, kept: ${before} → ${s.page}`);
                // Tab opens it.
                await go(page, other);
                await go(page, long);
                assert.ok(!(await page.evaluate(STATE)).open, `${width}: folded before Tab`);
                await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                await h.eventually(async () => { s = await page.evaluate(STATE); assert.ok(s.open && s.rewritten, `${width}: Tab opens it`); }, { timeout: 30000 });
                // A link to an #anchor in it opens it and goes there.
                await go(page, other);
                await go(page, long);
                await page.evaluate(`document.getElementById('to-footer').click()`);
                await h.eventually(async () => { s = await page.evaluate(STATE); assert.ok(s.open && s.rewritten && s.top >= -2 && (s.top <= 2 || s.top + s.h <= 846), `${width}: a link to #ov-footer opens it and goes there (its top at ${s.top}, ${s.h} tall)`); }, { timeout: 30000 });
                // A Boost swap to a short page brings it onto the screen: it opens.
                await go(page, other);
                await go(page, long);
                await page.evaluate(`document.getElementById('main').innerHTML = '<h1>Short</h1>'; document.dispatchEvent(new CustomEvent('ov:boost:load'))`);
                await h.eventually(async () => { s = await page.evaluate(STATE); assert.ok(s.open && s.rewritten, `${width}: a swap to a short page opens it`); }, { timeout: 30000 });
                // A short page: on the first screen, never folded in any frame.
                await go(page, other);
                await go(page, srv.base + '/p/short');
                s = await page.evaluate(STATE);
                const frames = await page.evaluate('frames_');
                assert.ok(s.open && s.rewritten, `${width}: a short page's footer is open and started at once`);
                assert.ok(frames.length && frames.every((f) => f.shown), `${width}: shown in every frame (${frames.filter((f) => !f.shown).length} of ${frames.length} not)`);
                // No fold in the head: as before.
                await go(page, other);
                await go(page, srv.base + '/p/plain');
                s = await page.evaluate(STATE);
                assert.ok(!s.folding && s.shown && s.rewritten, `${width}: without the fold the footer is started at once`);
                // The strip in a page's fold root: shipped.js mounts it only as it opens.
                await go(page, other);
                await go(page, srv.base + '/p/strip');
                const strip = `(() => { const b = document.querySelector('.ov-shipped-home'), l = b.querySelector('[data-ov-shipped=list]');
                    return { open: b.hasAttribute('data-ov-open'), mounted: l.hasAttribute('data-ov-shipped-mounted'), loaded: !!window.OpenVibeShipped,
                        h: Math.round(b.getBoundingClientRect().height) }; })()`;
                let t = await page.evaluate(strip);
                assert.ok(t.loaded && !t.open && !t.mounted, `${width}: shipped.js is loaded and leaves the folded strip alone`);
                await page.evaluate(`(() => { const b = document.querySelector('.ov-shipped-home'); scrollTo(0, b.getBoundingClientRect().top + scrollY - innerHeight); })()`);
                await h.eventually(async () => { t = await page.evaluate(strip); assert.ok(t.open && t.mounted, `${width}: mounted as it opens`); }, { timeout: 30000 });
                report.push(`${width}: Tab, #anchor and a swap open it; a short page shows it in all ${frames.length} frames; fold: false starts it at once; the strip is mounted as it opens`);
            } finally { await page.close(); await ctx.dispose(); }
        }
    } finally { await browser.close(); srv.close(); }
    for (const line of report) console.log('  ' + line);
    console.log('footer-fold-chrome: ok');
})().catch((e) => { console.error(e); process.exit(1); });
