'use strict';
// Plan 330: the term click count from the normal browser entry point. A page loads /shared/ov-terms.js with
// data-ov-term-clicks, links its content as a site does, and a real mouse click on one allowed term link sends
// exactly one count: a POST with no body, no cookies and no referrer, to the configured base. Without the attribute
// the same click sends nothing. The base is an .invalid host and is blocked, so nothing leaves this machine.
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const h = require('openvibe-shared/browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-terms-clicks-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const COUNTS = 'https://terms.invalid/api/v1/terms';

// Records every count the page asks for (sessionStorage outlives the navigation the click starts), then lets the
// real fetch go out, where Chrome blocks it and this test sees it on the network.
const RECORD = `(() => {
    const log = (entry) => {
        const all = JSON.parse(sessionStorage.getItem('counts') || '[]');
        all.push(entry);
        sessionStorage.setItem('counts', JSON.stringify(all));
    };
    const realFetch = window.fetch.bind(window);
    window.fetch = (url, init) => { log({ via: 'fetch', url: String(url), init: init || null }); return realFetch(url, init); };
    navigator.sendBeacon = (url, data) => { log({ via: 'beacon', url: String(url), data: data == null ? null : String(data) }); return true; };
})();`;

const BOOT = `(() => {
    const matcher = OVTerms.compile([
        { id: 'concept:cloudflare-tunnel', label: 'Cloudflare Tunnel', url: '/wiki/cloudflare' },
        { id: 'live', label: 'OpenVibe.Live', url: '/live' },
    ]);
    OVTerms.linkDom(document.querySelector('main'), { matcher, density: 0 });
})();`;

const page = (attr) => '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body><main>' +
    '<p style="font-size:24px">Reach your computer with Cloudflare Tunnel.</p>' +
    '<p><a id="plain" href="/after">A plain link</a></p></main>' +
    '<script src="/record.js"></script>' +
    `<script src="/shared/ov-terms.js"${attr}></script>` +
    '<script src="/boot.js"></script></body></html>';

(async () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'ov-terms.js'));
    const server = http.createServer((req, res) => {
        const js = { '/shared/ov-terms.js': source, '/record.js': RECORD, '/boot.js': BOOT }[req.url];
        if (js) {
            res.setHeader('Content-Type', 'text/javascript');
            return res.end(js);
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', "script-src 'self'; require-trusted-types-for 'script'; trusted-types 'none'");
        if (req.url === '/on') return res.end(page(` data-ov-term-clicks="${COUNTS}"`));
        if (req.url === '/off') return res.end(page(''));
        res.end('<!doctype html><title>after</title><p>after</p>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-terms-clicks-chrome-'));
    let browser;
    try {
        browser = await h.launch({ tmpDir: tmp });
        for (const width of [390, 1280]) {
            for (const mode of ['on', 'off']) {
                const context = await browser.newContext();
                try {
                    const p = await h.openPage(browser, context, { width, height: 800, block: ['*terms.invalid*'] });
                    const out = [];
                    p.on('Network.requestWillBeSent', (e) => {
                        if (e.request.url.startsWith('https://terms.invalid/')) out.push(e.request);
                    });
                    await p.goto(base + '/' + mode, { maxMs: 15000 });
                    await p.evaluate('document.cookie = "ov_session=someone; path=/"; true');
                    const at = JSON.parse(await p.evaluate(`(() => {
                        const a = document.querySelector('main a.ov-term');
                        const r = a.getClientRects()[0]; // a wrapped link: aim at its first line
                        return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2, id: a.getAttribute('data-ov-term'), href: a.getAttribute('href') });
                    })()`));
                    assert.deepStrictEqual([at.id, at.href], ['concept:cloudflare-tunnel', '/wiki/cloudflare'], 'the site linked its content');
                    await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
                    await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', clickCount: 1 });
                    await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', clickCount: 1 });
                    await p.settle({ maxMs: 15000 });
                    const after = JSON.parse(await p.evaluate("JSON.stringify({ path: location.pathname, counts: JSON.parse(sessionStorage.getItem('counts') || '[]') })"));
                    assert.strictEqual(after.path, '/wiki/cloudflare', `${mode} @${width}: the click still follows the link`);
                    if (mode === 'off') {
                        assert.deepStrictEqual(after.counts, [], `@${width}: without data-ov-term-clicks a click counts nothing`);
                        assert.deepStrictEqual(out, [], `@${width}: and nothing goes out`);
                        continue;
                    }
                    assert.deepStrictEqual(after.counts, [{
                        via: 'fetch',
                        url: COUNTS + '/concept%3Acloudflare-tunnel/click',
                        init: { method: 'POST', keepalive: true, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' },
                    }], `@${width}: one count, by keepalive fetch, never a Beacon (which sends cookies)`);
                    assert.strictEqual(out.length, 1, `@${width}: exactly one request goes out`);
                    const sent = out[0];
                    const headers = Object.entries(sent.headers || {}).filter(([, v]) => v !== '').map(([k]) => k.toLowerCase()); // CDP shows a dropped Referer as ''
                    assert.strictEqual(sent.method, 'POST');
                    assert.ok(!sent.hasPostData && !sent.postData, `@${width}: the count has no body`);
                    assert.ok(!headers.includes('cookie') && !headers.includes('referer'), `@${width}: no cookie, no referrer: ${headers.join(', ')}`);
                    assert.ok(!sent.referrerPolicy || sent.referrerPolicy === 'no-referrer', `@${width}: referrer policy ${sent.referrerPolicy}`);
                } finally { await context.dispose(); }
            }
        }
    } finally {
        if (browser) await browser.close();
        await new Promise((resolve) => server.close(resolve));
        fs.rmSync(tmp, { recursive: true, force: true });
    }
    console.log('ov-terms-clicks-chrome: one real click on a term link sends one anonymous count with the attribute, none without');
})().catch((error) => { console.error(error); process.exit(1); });
