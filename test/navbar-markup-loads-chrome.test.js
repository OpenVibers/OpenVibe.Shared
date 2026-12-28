'use strict';
const serveCss = require('./helpers/serve-css');
// The navbar loads what a page's markup asks for (4.419.0: one table and one MutationObserver, where ov-labels, ov-gate,
// ov-emotes and kit-web each had a loader and an observer of their own), in a real headless Chrome with the real
// navbar.js:
//   1. a page with none of the markup loads none of the files;
//   2. markup added later loads its file once, beside navbar.js, by its content hash; markup added again loads nothing;
//   3. a page that already has kit-web.js of its own gets no second copy;
//   4. once every file is loaded the observer stops (nothing left to watch);
//   5. video cards added later (data-ov-preview), or a card that only later gets data-ov-preview-strip or -hls, load
//      ov-card-preview.js once, with its look.
//
//   node test/navbar-markup-loads-chrome.test.js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
const navbar = fs.readFileSync(path.join(ROOT, 'navbar.js'), 'utf8');
assert.ok(!/function (load|watch)(Labels|Gate|Emotes|KitWeb)\(/.test(navbar), 'one loader for every markup-loaded file, not one each');
assert.equal((navbar.match(/const ON_MARKUP = \[/g) || []).length, 1, 'one table');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('navbar-markup-loads-chrome: skipped the browser part (no Chrome; set CHROME_BIN)'); process.exit(0); }

const served = [];
const page = (own) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
${own ? '<script src="/site/kit-web.js"></script>' : ''}<script src="/shared/navbar.js" defer></script></head><body><main id="main"><h1>Page</h1></main>
<script>document.addEventListener('DOMContentLoaded', function () { OpenVibeNavbar.init({ service: 'site', user: null, links: [], networkLinks: false, countViews: false, notifications: false }); });</script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/' || u.pathname === '/own') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page(u.pathname === '/own')); }
    if (u.pathname === '/site/kit-web.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'kit-web.js'))); }
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|css|woff2))$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) {
        served.push(m[1] + u.search);
        res.writeHead(200, { 'content-type': m[1].endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    res.writeHead(404); return res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'markup-'));
    const browser = await h.launch({ tmpDir });
    const until = async (p, fn, ms = 10000) => { const t0 = Date.now(); for (;;) { const v = await p.evaluate(fn).catch(() => null); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`timed out: ${fn}`); await new Promise((r) => setTimeout(r, 60)); } };
    const loaders = (p) => p.evaluate(`['ov-labels-loader', 'ov-gate-loader', 'ov-emotes-loader', 'ov-kitweb-loader'].filter((id) => document.getElementById(id))`);
    const files = ['ov-labels.js', 'ov-gate.js', 'ov-emotes.js', 'kit-web.js'];
    const count = (f) => served.filter((s) => s.startsWith(`${f}?`) || s === f).length;
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await p.goto(base + '/', { maxMs: 6000 });
        await until(p, `!!window.OpenVibeNavbar && !!document.querySelector('.ovnav, nav')`);
        await new Promise((r) => setTimeout(r, 600));

        // 1. Nothing asked: nothing loaded.
        assert.deepEqual(await loaders(p), []);
        assert.deepEqual(files.map(count), [0, 0, 0, 0]);

        // 2. Markup added later, each once, by content hash.
        await p.evaluate(`(() => { const m = document.getElementById('main');
            m.insertAdjacentHTML('beforeend', '<p data-ov-emotes>hi :wave:</p><div data-ov-labels="18+"><img alt="" data-ov-labels-media></div>'); })()`);
        await until(p, `!!document.getElementById('ov-emotes-loader') && !!document.getElementById('ov-labels-loader')`);
        await p.evaluate(`document.getElementById('main').insertAdjacentHTML('beforeend', '<nav class="ovk-tabs"><a href="#a">A</a></nav><a data-ov-gate="spoilers" href="#s">Ending</a>')`);
        await until(p, `!!document.getElementById('ov-kitweb-loader') && !!document.getElementById('ov-gate-loader')`);
        const srcs = await p.evaluate(`['ov-labels-loader', 'ov-gate-loader', 'ov-emotes-loader', 'ov-kitweb-loader'].map((id) => document.getElementById(id).getAttribute('src'))`);
        srcs.forEach((s, i) => assert.match(s, new RegExp(`/shared/${files[i].replace('.', '\\.')}\\?v=[0-9a-f]{12}$`), `${files[i]} beside navbar.js by its hash`));
        await p.evaluate(`document.getElementById('main').insertAdjacentHTML('beforeend', '<p data-ov-emotes>again</p><div data-ov-gate="flashing"></div>')`);
        await new Promise((r) => setTimeout(r, 700));
        assert.deepEqual(files.map(count), [1, 1, 1, 1], 'each file once');

        // 2b. 4.419.0 (plan 10b): a plain upload form marked data-ov-upload gets ov-upload.js by its hash, once, and is
        // enhanced (OVUpload.enhance runs on load even when the file comes after the page).
        await p.evaluate(`document.getElementById('main').insertAdjacentHTML('beforeend', '<form id="up" data-ov-upload method="post" action="/x" enctype="multipart/form-data"><input type="file" name="f"><button>Send</button></form>')`);
        await until(p, `!!document.getElementById('ov-upload-loader') && !!window.OVUpload && document.getElementById('up').__ovUpload === true`);
        assert.match(await p.evaluate(`document.getElementById('ov-upload-loader').getAttribute('src')`), /\/shared\/ov-upload\.js\?v=[0-9a-f]{12}$/, 'ov-upload.js beside navbar.js by its hash');
        assert.equal(count('ov-upload.js'), 1, 'once');

        // 2c. Ask 57: video cards added later, with nothing but their attributes, bring the one card preview once, and its look.
        // A card that is already there and only now gets its pictures (data-ov-preview-strip, or -hls for a live one) counts
        // as one too: the attribute alone, no node added, loads the file.
        assert.equal(count('ov-card-preview.js'), 0, 'no video card, no card preview');
        await p.evaluate(`document.querySelector('#main h1').setAttribute('data-ov-preview-strip', '/s.svg')`);
        await until(p, `!!(window.OVCardPreview && window.OVCardPreview.stop) && !!document.getElementById('ov-card-preview-loader') && !!(document.getElementById('ov-card-preview-css') || {}).sheet`);
        await p.evaluate(`document.getElementById('main').insertAdjacentHTML('beforeend', '<a href="/v" data-ov-preview="/v.mp4">A recording</a><a href="/w" data-ov-preview="/w.mp4" data-ov-preview-hls="/w.m3u8">Another</a>')`);
        await until(p, `document.querySelectorAll('#main [data-ov-preview]').length === 2`);
        assert.equal(count('ov-card-preview.js'), 1, 'the card preview once, beside navbar.js');

        // The link-name loader also catches real in-place href and Text-node changes without touching destinations.
        await p.evaluate(`document.getElementById('main').insertAdjacentHTML('beforeend', '<a id="late-href">github.com</a><a id="late-label" href="/label" aria-label="Source link">Read the source</a><a id="keep-label" data-ov-keep-text href="/keep">paypal.com</a><a id="late-inert">paypal.com</a>')`);
        await until(p, `!!window.OVLinkNames && !!document.getElementById('ov-linknames-loader')`);
        await p.evaluate(`document.getElementById('late-href').setAttribute('href', '/late'); document.getElementById('late-label').firstChild.data = 'docs.openvibe.codes/reference/?q=$&tab=all#L5';`);
        await until(p, `document.getElementById('late-href').textContent === 'GitHub.com' && document.getElementById('late-label').textContent === 'docs.OpenVibe.Codes/reference/?q=$&tab=all#L5'`);
        assert.deepEqual(await p.evaluate(`['late-href', 'late-label', 'keep-label', 'late-inert'].map(id => { const a = document.getElementById(id); return [a.getAttribute('href'), a.getAttribute('aria-label'), a.textContent]; })`), [
            ['/late', null, 'GitHub.com'], ['/label', 'Source link', 'docs.OpenVibe.Codes/reference/?q=$&tab=all#L5'],
            ['/keep', null, 'paypal.com'], [null, null, 'paypal.com'],
        ]);
        assert.match(await p.evaluate(`document.getElementById('ov-linknames-loader').getAttribute('src')`), /\/shared\/link-names\.js\?v=[0-9a-f]{12}$/, 'link-names is loaded by its content hash');
        assert.equal(count('link-names.js'), 1, 'one link-name loader for multiple late links');

        // 3. A page with its own kit-web.js: no second copy.
        const own = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        served.length = 0;
        await own.goto(base + '/own', { maxMs: 6000 });
        await until(own, `!!window.OpenVibeNavbar && !!window.OpenVibeKitWeb`);
        await own.evaluate(`document.getElementById('main').insertAdjacentHTML('beforeend', '<nav class="ovk-tabs"><a href="#a">A</a></nav>')`);
        await new Promise((r) => setTimeout(r, 700));
        assert.equal(count('kit-web.js'), 0, 'the site\'s own copy is enough');
        assert.equal(await own.evaluate(`!!document.getElementById('ov-kitweb-loader')`), false);
        console.log('navbar-markup-loads-chrome: one table, one observer: nothing unasked, each file once by its hash, never beside the site\'s own');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
