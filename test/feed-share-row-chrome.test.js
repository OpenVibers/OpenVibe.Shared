'use strict';
const serveCss = require('./helpers/serve-css');
// The Feed's top on a site with no Network token (4.427.0, UI note #680, 12-13): Watch keeps its own session by design
// and Run too, so a signed-in person saw no post box at all. In a real headless Chrome, OpenVibeHome.wallTop(el, o):
//   - known but no token: a "Share what's new, <first name>" row that opens OpenVibe.Community's Feed (o.shareUrl wins);
//   - with a token: the composer, never the row;
//   - a guest: neither; and a person the network says cannot post: neither.
//   node test/feed-share-row-chrome.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('feed-share-row-chrome: skipped'); process.exit(0); }

const page = (opts, canPost = true) => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="top"></div><script>
    window.fetch = () => Promise.resolve({ ok: false, json: async () => ({}) });
    window.OpenVibeComposer = { mount: (box) => { const d = document.createElement('div'); d.id = 'ovh-feed-composer'; box.append(d); return {}; } };
    </script><script src="/ov-home.js"></script><script>
    OpenVibeHome.wallTop(document.getElementById('top'), Object.assign({ pulseReady: Promise.resolve({ viewer: { can_post: ${canPost} } }) }, ${JSON.stringify(opts)}));
    </script>`;
const cases = {
    '/known': [{ user: { username: 'maticus', display_name: 'Maticus Prime' } }],
    '/known-own-url': [{ user: { username: 'ann' }, shareUrl: 'https://openvibe.my/#feed' }],
    '/token': [{ user: { username: 'ann', display_name: 'Ann' }, token: 'tok' }],
    '/guest': [{ user: { is_anon: true } }],
    '/cannot': [{ user: { username: 'ann' } }, false],
};
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-home.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(__dirname, '..', 'ov-home.js'))); }
    const c = cases[req.url];
    res.writeHead(c ? 200 : 404, { 'Content-Type': 'text/html' });
    res.end(c ? page(...c) : '');
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-share-row-')) });
    const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
    const base = `http://127.0.0.1:${server.address().port}`;
    const wait = async (expr, tries = 60) => { for (let n = 0; n < tries; n++) { if (await p.evaluate(expr)) return true; await new Promise((ok) => setTimeout(ok, 50)); } return false; };
    const state = () => p.evaluate(`(() => { const a = document.querySelector('.ovh-share'); return {
        row: a ? { href: a.href, title: a.querySelector('b').textContent, line: a.querySelector('small').textContent, height: Math.round(a.getBoundingClientRect().height) } : null,
        composer: !!document.getElementById('ovh-feed-composer'), wide: document.documentElement.scrollWidth }; })()`);
    try {
        await p.goto(base + '/known', { maxMs: 6000 });
        assert.ok(await wait("!!document.querySelector('.ovh-share')"), 'the row comes');
        let s = await state();
        assert.deepStrictEqual(s.row, { href: 'https://openvibe.community/feed', title: "Share what's new, Maticus", line: 'Opens OpenVibe.Community, where your post goes to the feed', height: s.row.height });
        assert.ok(s.row.height >= 44, `a place to tap (${s.row.height} px)`);
        assert.strictEqual(s.composer, false);
        assert.strictEqual(s.wide, 390, 'no sideways scroll');

        await p.goto(base + '/known-own-url', { maxMs: 6000 });
        assert.ok(await wait("!!document.querySelector('.ovh-share')"));
        s = await state();
        assert.strictEqual(s.row.href, 'https://openvibe.my/#feed', 'a site may name its own place to post');

        await p.goto(base + '/token', { maxMs: 6000 });
        assert.ok(await wait("!!document.getElementById('ovh-feed-composer')"), 'with a token: the composer');
        assert.strictEqual((await state()).row, null, 'never the row beside it');

        for (const who of ['/guest', '/cannot']) {
            await p.goto(base + who, { maxMs: 6000 });
            assert.ok(!(await wait("!!document.querySelector('.ovh-share, #ovh-feed-composer')", 10)), `${who}: neither`);
        }
        console.log('feed-share-row-chrome: no token gets the share row, a token the composer, a guest or a refused person neither');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
