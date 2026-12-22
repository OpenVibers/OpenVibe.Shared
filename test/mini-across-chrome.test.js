'use strict';
const serveCss = require('./helpers/serve-css');
// A public video going on to another OpenVibe site (mini.js, plan 216) in a real headless Chrome, two sites mapped to
// one local server: off unless both sites name each other (data-across); a plain click on a link to the other site takes
// the open small player along at its second, playing or paused as it was, says where it came from, removes the fragment
// and forgets the copy left behind; the way back hands the second to the video's own page; a private or signed video,
// a link nobody clicked here (no referrer) and a site that is not named take nothing; a browser that will not start
// the video says "Press play to go on".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('mini-across-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const file = (res, name, type) => { res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }); res.end(fs.readFileSync(path.join(root, name))); };
const page0 = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test</title><body style="margin:0;min-height:900px;background:#0b1120;color:#fff">${body}`;
let port = 0;
const ACROSS = 'openvibe.video openvibe.live';
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = String(req.headers.host || '').split(':')[0];
    if (u.pathname === '/mini.js' || u.pathname === '/player.js' || u.pathname === '/link-names.js') return file(res, u.pathname.slice(1), 'application/javascript');
    if (u.pathname === '/player.css') return file(res, 'player.css', 'text/css');
    if (u.pathname === '/clip.webm') return file(res, 'test/fixtures/ov-sync-clock.webm', 'video/webm');
    res.writeHead(200, { 'content-type': 'text/html' });
    // ?across=off: this page's mini.js names no other site (the default).
    const mini = `<script src="/link-names.js"></script><script src="/mini.js"${u.searchParams.get('across') === 'off' ? '' : ` data-across="${ACROSS}"`}></script>`;
    const other = host === 'openvibe.video' ? 'openvibe.live' : 'openvibe.video';
    const links = `<p><a id="go" href="http://${other}:${port}/">To the other site</a> <a id="far" href="http://elsewhere.test:${port}/">Elsewhere</a></p>`;
    if (u.pathname === '/watch') {
        const kind = u.searchParams.get('kind');
        const src = kind === 'signed' ? '/clip.webm?sig=abc' : '/clip.webm';
        return res.end(page0(`<div style="width:640px"><video id="v" data-ov-player data-ov-mini ${kind === 'private' ? '' : 'data-ov-mini-public'} ${u.searchParams.get('across') === 'off' ? 'data-ov-mini-to="/?across=off"' : ''} data-ov-mini-title="The harbour at night" data-ov-mini-by="Kim" muted playsinline preload="auto" src="${src}"></video></div>${links}${mini}`));
    }
    return res.end(page0(`<h1>${host} front page</h1>${links}${mini}`));
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    port = server.address().port;
    const V = `http://openvibe.video:${port}`, L = `http://openvibe.live:${port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-mini-across-'));
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP openvibe.video 127.0.0.1, MAP openvibe.live 127.0.0.1, MAP elsewhere.test 127.0.0.1'] });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { let v = false; try { v = await page.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
        const settled = async (expr) => { await wait(500); return page.evaluate(expr); };
        // A video on OpenVibe.Video, playing at about a second, taken along to that site's front page.
        const take = async (q = '') => {
            await page.goto(`${V}/watch${q}`, { maxMs: 6000 });
            assert.ok(await until(`document.getElementById('v').readyState >= 1`), 'the watch page has its video');
            const at = Math.min(1.2, (await page.evaluate(`document.getElementById('v').duration`)) / 2);
            await page.evaluate(`(() => { const v = document.getElementById('v'); v.currentTime = ${at}; return v.play().catch(() => {}); })()`);
            assert.ok(await until(`document.getElementById('v').currentTime >= ${at}`), 'it plays');
            assert.ok(await page.evaluate(`OpenVibeMini.carry(document.getElementById('v'))`), 'taken along');
            assert.ok(await until(`location.pathname === '/' && !!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 2`), 'the small player on the front page');
            return at;
        };
        const nothingHere = `location.host === 'openvibe.live:${port}' && !document.querySelector('.ovmini') && OpenVibeMini.record() === null && location.hash === ''`;

        // Off by default: a site that names no other site sends nothing, and the link opens as it is.
        await take('?across=off');
        await page.evaluate(`document.getElementById('go').click()`);
        assert.ok(await until(`location.host === 'openvibe.live:${port}'`), 'the link opens');
        assert.equal(await settled(`(${nothingHere}) && location.href === '${L}/'`), true, 'nothing is sent when the switch is off');

        // On: a plain click on a link to the other site takes the playing video along.
        const at = await take();
        await page.evaluate(`document.getElementById('go').click()`);
        assert.ok(await until(`location.host === 'openvibe.live:${port}' && !!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 2`), 'the small player on OpenVibe.Live');
        assert.ok(await until(`document.querySelector('.ovmini video').currentTime >= ${at - 0.3} && !document.querySelector('.ovmini video').paused`), 'from the same second, playing as it was');
        const m = await page.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = OpenVibeMini.record();
            return { label: e.getAttribute('aria-label'), by: e.querySelector('.ovmini-by').textContent, back: e.querySelector('.ovmini-text').getAttribute('href'), href: location.href, from: r && r.from, pub: r && r.pub }; })()`);
        assert.equal(m.label, 'From OpenVibe.Video: The harbour at night', 'it says where it came from, never "still playing"');
        assert.match(m.by, /^Kim · from OpenVibe\.Video · \d+:\d\d/);
        assert.deepEqual([m.back, m.href, m.from, m.pub], [`${V}/watch`, `${L}/`, 'openvibe.video', true], 'the way back is the video\'s own page; the fragment is gone');

        // Paused there, and on to the first site's front page: paused, at its second.
        await page.evaluate(`document.querySelector('.ovmini [data-m="play"]').click()`);
        assert.ok(await until(`document.querySelector('.ovmini video').paused && OpenVibeMini.record().playing === false`), 'paused, and written down');
        const second = await page.evaluate(`OpenVibeMini.record().t`);
        await page.evaluate(`document.getElementById('go').click()`);
        assert.ok(await until(`location.host === 'openvibe.video:${port}' && !!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 1`), 'back on OpenVibe.Video, with the small player');
        assert.ok(await until(`Math.abs(document.querySelector('.ovmini video').currentTime - ${second}) < 0.3 && document.querySelector('.ovmini video').paused`), 'at its second, still paused');
        assert.match(await page.evaluate(`document.querySelector('.ovmini').getAttribute('aria-label')`), /^From OpenVibe\.Live: /);

        // One copy: the site it left has forgotten it.
        await page.evaluate(`document.getElementById('go').click()`);
        assert.ok(await until(`location.host === 'openvibe.live:${port}' && !!document.querySelector('.ovmini')`));
        await page.goto(`${V}/`, { maxMs: 6000 });
        assert.equal(await settled(`!document.querySelector('.ovmini') && OpenVibeMini.record() === null`), true, 'nothing left behind on the site it left');

        // The way back: the video's own page on the other site takes the second and draws no small player.
        await page.goto(`${L}/`, { maxMs: 6000 });
        assert.ok(await until(`!!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 1`), 'still on OpenVibe.Live in this tab');
        const back = await page.evaluate(`OpenVibeMini.record().t`);
        await page.evaluate(`document.querySelector('.ovmini-text').click()`);
        assert.ok(await until(`location.href === '${V}/watch' && document.getElementById('v').readyState >= 1 && Math.abs(document.getElementById('v').currentTime - ${back}) < 0.3`), 'its own page takes the second back');
        assert.equal(await settled(`!document.querySelector('.ovmini') && OpenVibeMini.record() === null`), true, 'and draws no small player');

        // A private video and a signed file stay on their site: the link just opens.
        for (const q of ['?kind=private', '?kind=signed']) {
            await take(q);
            await page.evaluate(`document.getElementById('go').click()`);
            assert.ok(await until(`location.host === 'openvibe.live:${port}'`), `${q}: the link opens`);
            assert.equal(await settled(nothingHere), true, `${q}: nothing is sent`);
        }

        // A site that is not named gets nothing, and the page keeps its small player.
        await take();
        await page.evaluate(`document.getElementById('far').click()`);
        assert.ok(await until(`location.host === 'elsewhere.test:${port}'`));
        assert.equal(await settled(`location.hash === '' && !document.querySelector('.ovmini')`), true, 'no fragment to a site that is not named');

        // A made-up link (no referrer from a named site) or an old one is not taken, and its fragment is removed.
        const rec = (o) => encodeURIComponent(JSON.stringify({ v: 1, page: `${V}/watch`, src: `${V}/clip.webm`, title: 'Not from here', t: 1, playing: true, at: Date.now(), ...o }));
        await page.goto(`${L}/#ov-mini=${rec({})}`, { maxMs: 6000 });
        assert.equal(await settled(nothingHere), true, 'typed or pasted: nothing drawn, fragment gone');
        await page.goto(`${V}/`, { maxMs: 6000 });
        await page.evaluate(`(() => { const a = document.getElementById('go'); a.href = a.href + '#ov-mini=${rec({ at: Date.now() - 5 * 60 * 1000 })}'; a.click(); })()`);
        assert.ok(await until(`location.host === 'openvibe.live:${port}'`));
        assert.equal(await settled(nothingHere), true, 'too old: nothing drawn');

        // A browser that will not start it says so, on a phone, with nothing scrolling sideways.
        const phone = await h.openPage(browser, await browser.newContext(), { width: 390, height: 780 });
        await phone.goto(`${L}/`, { maxMs: 6000 });
        await phone.evaluate(`(() => { HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException('not allowed', 'NotAllowedError')); };
            OpenVibeMini.open({ page: '${V}/watch', src: '${V}/clip.webm', title: 'The harbour at night', by: 'Kim', t: 1, playing: true, from: 'openvibe.video', pub: true }); })()`);
        const untilP = async (expr) => { const end = Date.now() + 6000; while (Date.now() < end) { let v = false; try { v = await phone.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
        assert.ok(await untilP(`document.querySelector('.ovmini-by') && document.querySelector('.ovmini-by').textContent === 'Press play to go on'`), 'the browser would not start it: it says so');
        await wait(450);      // its entrance is over: it is measured where it rests
        const p = await phone.evaluate(`({ play: document.querySelector('.ovmini [data-m="play"]').getAttribute('aria-label'), btn: document.querySelector('.ovmini [data-m="play"]').getBoundingClientRect().height, over: document.documentElement.scrollWidth - innerWidth })`);
        assert.deepEqual(p, { play: 'Play', btn: 44, over: 0 }, 'its button says Play, a thumb can press it, nothing scrolls sideways');
        console.log('mini-across-chrome: off by default; a public video goes on to a named site at its second, playing or paused, says where it came from, leaves no copy, hands the second back; private, signed, unnamed, made-up and old links take nothing; a refused start says so');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
