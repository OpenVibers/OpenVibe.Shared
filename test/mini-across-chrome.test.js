'use strict';
const serveCss = require('./helpers/serve-css');
// A public video going on to another OpenVibe site (mini.js, plan 216) in a real headless Chrome, two sites mapped to
// one local server: off unless both sites name each other (data-across); a plain click on a link to the other site takes
// the open small player along at its second, playing or paused as it was, says where it came from, removes the fragment
// and forgets the copy left behind; the way back hands the second to the video's own page; a private or signed video,
// a link nobody clicked here (no referrer) and a site that is not named take nothing; a browser that will not start
// the video says "Press play to go on".
// Then, at 390 and 1280 px in Paper and in Vibe (the review of b30ffb27): a site that names no other, or a page that is
// down, takes nothing, leaves no handoff in the address, and Back brings the small player back as it was (playing, or
// paused); a broken clip and a third party's file never go on; only the video's own site and the other one, each
// naming the other, pass it on (a third site does not, also when it names both); the way back to the video's own page
// keeps paused, the speed and the volume; and a replaced player's late start, pause or error, in either order, never
// changes the player that replaced it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('mini-across-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const file = (res, name, type) => { res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }); res.end(fs.readFileSync(path.join(root, name))); };
// Paper where the page is asked for light, Vibe where it is asked for dark (each matrix page emulates one).
const VARS = (id) => Object.entries(BUILTIN_THEMES.find((t) => t.id === id).variables).map(([k, v]) => `${k}:${v}`).join(';');
const THEMES = `<style>:root{${VARS('paper')}}@media (prefers-color-scheme: dark){:root{${VARS('vibe')}}}</style>`;
const page0 = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test</title>${THEMES}<body style="margin:0;min-height:900px;background:var(--bg-primary);color:var(--text-primary)">${body}`;
let port = 0;
const ACROSS = 'openvibe.video openvibe.live';
const media = [];       // every file asked for: [its host, its path, the host of the page that asked]
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const host = String(req.headers.host || '').split(':')[0];
    // The small player's card and its chrome (ov-float.js, ov-float-ui.js), as mini.js loads them beside itself.
    if (['/mini.js', '/player.js', '/link-names.js', '/ov-float.js', '/ov-float-ui.js'].includes(u.pathname)) return file(res, u.pathname.slice(1), 'application/javascript');
    if (u.pathname === '/player.css') return file(res, 'player.css', 'text/css');
    if (/\.webm$/.test(u.pathname)) media.push([host, u.pathname, (() => { try { return new URL(req.headers.referer).hostname; } catch { return ''; } })()]);
    if (u.pathname === '/clip.webm') return file(res, 'test/fixtures/ov-sync-clock.webm', 'video/webm');
    if (u.pathname === '/missing.webm') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('gone'); }
    // A site that is down: no page of ours, so nothing there can read the address.
    if (u.pathname === '/down') { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('down for a moment'); }
    res.writeHead(200, { 'content-type': 'text/html' });
    // ?across=off: this page's mini.js names no other site (the default); ?across=a b: it names these.
    const named = u.searchParams.get('across');
    const mini = `<script src="/link-names.js"></script><script src="/mini.js"${named === 'off' ? '' : ` data-across="${named || ACROSS}"`}></script>`;
    const other = host === 'openvibe.video' ? 'openvibe.live' : 'openvibe.video';
    const links = `<p><a id="go" href="http://${other}:${port}/">To the other site</a> <a id="far" href="http://elsewhere.test:${port}/">Elsewhere</a></p>`;
    if (u.pathname === '/watch') {
        const kind = u.searchParams.get('kind');
        const src = kind === 'signed' ? '/clip.webm?sig=abc' : '/clip.webm';
        // ?kind=auto: the page starts its video by itself (autoplay).
        return res.end(page0(`<div style="width:640px"><video id="v" data-ov-player data-ov-mini ${kind === 'private' ? '' : 'data-ov-mini-public'} ${kind === 'auto' ? 'autoplay' : ''} ${named === 'off' ? 'data-ov-mini-to="/?across=off"' : ''} data-ov-mini-title="The harbour at night" data-ov-mini-by="Kim" muted playsinline preload="auto" src="${src}"></video></div>${links}${mini}`));
    }
    return res.end(page0(`<h1>${host} front page</h1>${links}${mini}`));
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    port = server.address().port;
    const V = `http://openvibe.video:${port}`, L = `http://openvibe.live:${port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-mini-across-'));
    const TV = `http://openvibe.tv:${port}`;
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP openvibe.video 127.0.0.1, MAP openvibe.live 127.0.0.1, MAP openvibe.tv 127.0.0.1, MAP elsewhere.test 127.0.0.1'] });
    try {
        const page = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 800 });
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { let v = false; try { v = await page.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
        // A page has decided: it is loaded and mini.js has read its record (resume() draws synchronously), so what is not
        // there now is not coming.
        const settled = async (expr) => { assert.ok(await until(`document.readyState === 'complete' && !!window.OpenVibeMini`), 'the page has loaded'); return page.evaluate(expr); };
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
        assert.ok(await until(`!!document.querySelector('.ovmini .ovfu')`), 'the card has the shared chrome');
        const m = await page.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = OpenVibeMini.record();
            return { label: e.getAttribute('aria-label'), title: e.querySelector('.ovfu-title').textContent, tip: e.title, chip: e.querySelector('.ovfu-chip').textContent, href: location.href, from: r && r.from, pub: r && r.pub }; })()`);
        assert.equal(m.label, 'From OpenVibe.Video: The harbour at night by Kim. Press Space to pause.', 'it says where it came from, never "still playing"');
        assert.equal(m.title, 'The harbour at night · from OpenVibe.Video', 'and shows it on the card');
        assert.equal(m.tip, 'The harbour at night · Kim · from OpenVibe.Video');
        assert.match(m.chip, /^\d+:\d\d$/);
        assert.deepEqual([m.href, m.from, m.pub], [`${L}/`, 'openvibe.video', true], 'the fragment is gone');

        // Paused there, and on to the first site's front page: paused, at its second.
        await page.evaluate(`document.querySelector('.ovmini video').click()`);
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
        assert.ok(await until(`!!document.querySelector('.ovmini [data-ovfu="open"]')`), 'the card has its way back');
        await page.evaluate(`document.querySelector('.ovmini [data-ovfu="open"]').click()`);
        assert.ok(await until(`location.href === '${V}/watch' && document.getElementById('v').readyState >= 1 && Math.abs(document.getElementById('v').currentTime - ${back}) < 0.3`), 'its own page takes the second back');
        assert.equal(await settled(`!document.querySelector('.ovmini') && OpenVibeMini.record() === null`), true, 'and draws no small player');

        // A private video, a signed file and a page whose own address carries a token stay on their site: the link just
        // opens.
        for (const q of ['?kind=private', '?kind=signed', '?token=s3cret']) {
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
        assert.ok(await untilP(`!!document.querySelector('.ovmini .ovfu-title') && document.querySelector('.ovmini .ovfu-title').textContent === 'Press play to go on'`), 'the browser would not start it: it says so');
        assert.match(await phone.evaluate(`document.querySelector('.ovmini').getAttribute('aria-label')`), /^From OpenVibe\.Video: The harbour at night by Kim\. Press play to go on\.$/);
        assert.ok(await untilP(`document.querySelector('.ovmini').getAnimations().every((a) => a.playState === 'finished')`), 'its entrance is over: it is measured where it rests');
        const p = await phone.evaluate(`({ paused: document.querySelector('.ovmini video').paused, btn: ['close', 'sound', 'open'].map((k) => Math.round(document.querySelector('.ovmini [data-ovfu="' + k + '"]').getBoundingClientRect().height)), over: document.documentElement.scrollWidth - innerWidth })`);
        assert.deepEqual(p, { paused: true, btn: [44, 44, 44], over: 0 }, 'it waits for a press, a thumb can press its buttons, nothing scrolls sideways');
        // ── The review of b30ffb27, at 390 and 1280 px, in Paper and in Vibe ──
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const at0 = `${width}px ${theme}`;
            const pg = await h.openPage(browser, await browser.newContext(), { width, height: 800 });
            await pg.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme === 'paper' ? 'light' : 'dark' }] });
            const on = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { let v = false; try { v = await pg.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
            const MV = `document.querySelector('.ovmini video')`;
            const loaded = (host) => on(`location.host === '${host}:${port}' && document.readyState === 'complete' && !!window.OpenVibeMini`);
            // A plain click on a link to href (a link the page has, made here).
            const follow = (href) => pg.evaluate(`(() => { const a = document.createElement('a'); a.href = ${JSON.stringify(href)}; a.textContent = 'Go'; document.body.appendChild(a); a.click(); })()`);
            const nothing = `({ hash: location.hash, mini: !!document.querySelector('.ovmini'), rec: OpenVibeMini.record() })`;
            const none = { hash: '', mini: false, rec: null };
            const carried = async (q = '') => {
                await pg.goto(`${V}/watch${q}`, { maxMs: 6000 });
                assert.ok(await on(`document.getElementById('v').readyState >= 1`), `${at0}: the watch page has its video`);
                await pg.evaluate(`(() => { const v = document.getElementById('v'); v.currentTime = 1.2; return v.play().catch(() => {}); })()`);
                assert.ok(await on(`document.getElementById('v').currentTime >= 1.2`), `${at0}: it plays`);
                assert.ok(await pg.evaluate(`OpenVibeMini.carry(document.getElementById('v'))`));
                assert.ok(await on(`location.pathname === '/' && !!${MV} && ${MV}.readyState >= 2 && !${MV}.paused`), `${at0}: the small player plays on OpenVibe.Video`);
            };
            // Back to the site it left: the small player is there again, at its second, playing or paused as it was.
            const backAgain = async (label, playing, second) => {
                await pg.evaluate('history.back()');
                assert.ok(await on(`location.href === '${V}/' && !!${MV} && ${MV}.readyState >= 1 && ${MV}.currentTime >= ${second - 0.3} && ${MV}.paused === ${!playing}`), `${at0}: ${label}: Back brings the small player back, ${playing ? 'playing' : 'paused'}, at its second`);
                assert.equal(await pg.evaluate(`OpenVibeMini.record().sent`), undefined, `${at0}: ${label}: it is this page's again`);
            };

            // Mutual opt-in. A site that names no other takes nothing, and the handoff does not stay in its address.
            await carried();
            let second = await pg.evaluate(`${MV}.currentTime`);
            await follow(`${L}/?across=off`);
            assert.ok(await loaded('openvibe.live'), `${at0}: the site that names no other opens`);
            assert.deepEqual(await pg.evaluate(nothing), none, `${at0}: a site that names no other: nothing taken, nothing left in the address`);
            await backAgain('refused', true, second);
            // In its place on the page, nothing scrolling sideways, in this theme.
            assert.ok(await on(`document.querySelector('.ovmini').getAnimations().every((a) => a.playState === 'finished')`), `${at0}: its entrance is over`);
            const box = await pg.evaluate(`(() => { const r = document.querySelector('.ovmini').getBoundingClientRect(); return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width > 0, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, bg: getComputedStyle(document.documentElement).getPropertyValue('--bg-primary').trim() }; })()`);
            assert.deepEqual(box, { inside: true, over: 0, bg: BUILTIN_THEMES.find((t) => t.id === theme).variables['--bg-primary'] }, `${at0}: the small player back in its place`);

            // A site that names others but not this one takes nothing either.
            second = await pg.evaluate(`${MV}.currentTime`);
            await follow(`${L}/?across=openvibe.tv`);
            assert.ok(await loaded('openvibe.live'));
            assert.deepEqual(await pg.evaluate(nothing), none, `${at0}: a site that does not name the sender takes nothing`);
            await backAgain('not named there', true, second);

            // A site that is down: Back brings it back, paused as it was paused.
            await pg.evaluate(`document.querySelector('.ovmini video').click()`);
            assert.ok(await on(`${MV}.paused && OpenVibeMini.record().playing === false`), `${at0}: paused, and written down`);
            second = await pg.evaluate(`OpenVibeMini.record().t`);
            await follow(`${L}/down`);
            // No page of ours there to read the fragment; it holds only public addresses and goes stale in a minute.
            assert.ok(await on(`location.host === 'openvibe.live:${port}' && location.pathname === '/down' && document.readyState === 'complete'`), `${at0}: the other site is down`);
            await backAgain('down', false, second);

            // Only between the video's own site and the other one: OpenVibe.Live takes it (it names OpenVibe.Video and
            // OpenVibe.TV), but never passes OpenVibe.Video's video on to OpenVibe.TV, even though OpenVibe.TV names both.
            await pg.evaluate(`document.querySelector('.ovmini video').click()`);
            assert.ok(await on(`!${MV}.paused`));
            await follow(`${L}/?across=${encodeURIComponent('openvibe.video openvibe.tv')}`);
            assert.ok(await on(`location.host === 'openvibe.live:${port}' && !!${MV} && ${MV}.readyState >= 2 && !${MV}.paused`), `${at0}: OpenVibe.Live takes it`);
            await follow(`${TV}/?across=${encodeURIComponent('openvibe.live openvibe.video')}`);
            assert.ok(await loaded('openvibe.tv'), `${at0}: the link to a third site just opens`);
            assert.deepEqual(await pg.evaluate(nothing), none, `${at0}: OpenVibe.Video's video never reaches a site OpenVibe.Video did not name`);
            await pg.evaluate('history.back()');
            assert.ok(await on(`location.host === 'openvibe.live:${port}' && !!${MV} && ${MV}.readyState >= 1`), `${at0}: and OpenVibe.Live still has it`);

            // The way back to the video's own page keeps paused, the speed, the volume (and a page that starts by itself waits).
            await carried('?kind=auto');
            await pg.evaluate(`document.getElementById('go').click()`);
            assert.ok(await on(`location.host === 'openvibe.live:${port}' && !!${MV} && ${MV}.readyState >= 2 && !${MV}.paused`), `${at0}: on OpenVibe.Live`);
            await pg.evaluate(`(() => { const v = ${MV}; v.playbackRate = 1.5; v.volume = 0.4; document.querySelector('.ovmini video').click(); })()`);
            assert.ok(await on(`(() => { const r = OpenVibeMini.record(); return ${MV}.paused && r.playing === false && r.rate === 1.5 && Math.abs(r.vol - 0.4) < 0.001; })()`), `${at0}: paused at 1.5×, volume 0.4, written down`);
            second = await pg.evaluate(`OpenVibeMini.record().t`);
            assert.ok(await on(`!!document.querySelector('.ovmini [data-ovfu="open"]')`), `${at0}: the card has its way back`);
            await pg.evaluate(`document.querySelector('.ovmini [data-ovfu="open"]').click()`);
            assert.ok(await on(`location.href === '${V}/watch?kind=auto' && document.getElementById('v').readyState === 4`), `${at0}: its own page, loaded`);
            const own = await pg.evaluate(`(() => { const v = document.getElementById('v'); return { paused: v.paused, near: Math.abs(v.currentTime - ${second}) < 0.3, rate: v.playbackRate, vol: Math.round(v.volume * 100) / 100, mini: !!document.querySelector('.ovmini'), rec: OpenVibeMini.record() }; })()`);
            assert.deepEqual(own, { paused: true, near: true, rate: 1.5, vol: 0.4, mini: false, rec: null }, `${at0}: paused at its second, with its speed and volume`);

            // A broken clip, or a file at a third party's address, never goes on.
            for (const [label, src] of [['broken', `${V}/missing.webm`], ['third party', `http://elsewhere.test:${port}/clip.webm`]]) {
                await pg.goto(`${V}/`, { maxMs: 6000 });
                const from = media.length;
                await pg.evaluate(`OpenVibeMini.open({ page: '${V}/watch', src: '${src}', title: 'The harbour at night', by: 'Kim', t: 0, playing: true, pub: true })`);
                assert.ok(await on(label === 'broken' ? `document.querySelector('.ovmini').classList.contains('is-broken')` : `${MV}.readyState >= 2 && !${MV}.paused`), `${at0}: ${label}: drawn here`);
                await pg.evaluate(`document.getElementById('go').click()`);
                assert.ok(await loaded('openvibe.live'), `${at0}: ${label}: the link opens`);
                assert.deepEqual(await pg.evaluate(nothing), none, `${at0}: ${label}: nothing taken`);
                assert.deepEqual(media.slice(from).filter(([, , asker]) => asker === 'openvibe.live'), [], `${at0}: ${label}: the other site never asks for it`);
            }

            // A replaced player's late start, pause and error, in either order, never change the player that replaced it.
            await pg.goto(`${L}/`, { maxMs: 6000 });
            for (const order of ['retired first', 'replacement first']) {
                const late = await pg.evaluate(`(async () => {
                    const tick = () => new Promise((ok) => setTimeout(ok, 0));
                    const plays = [];
                    const last = () => [...document.querySelectorAll('.ovmini:not(.is-leaving) video')].pop();   // the one closed before may still be leaving
                    HTMLMediaElement.prototype.play = function () { let ok, no; const p = new Promise((a, b) => { ok = a; no = b; }); plays.push({ v: this, ok, no }); return p; };
                    OpenVibeMini.open({ page: '/a', src: '${V}/clip.webm', title: 'A', t: 0, playing: true, muted: false, pub: true });
                    const a = last(); a.dispatchEvent(new Event('loadedmetadata'));
                    const B = { page: '/b', src: '${L}/clip.webm', title: 'B', t: 0, playing: true, muted: false, pub: true, at: Date.now() };
                    sessionStorage.setItem('ov-mini', JSON.stringify(B));      // B's record, as resume() finds one
                    OpenVibeMini.open(B);
                    const b = last(); b.dispatchEvent(new Event('loadedmetadata'));
                    const no = () => plays[0].no(new DOMException('not allowed', 'NotAllowedError'));
                    if (${JSON.stringify(order)} === 'retired first') { no(); await tick(); plays[1].ok(); } else { plays[1].ok(); await tick(); no(); }
                    await tick(); await tick();
                    a.dispatchEvent(new Event('pause')); a.dispatchEvent(new Event('volumechange')); a.dispatchEvent(new Event('error'));
                    await tick();
                    const r = OpenVibeMini.record(), box = b.closest('.ovmini');
                    const out = { one: document.querySelectorAll('.ovmini:not(.is-leaving)').length, title: box.title, muted: b.muted, startsOnB: plays.filter((p) => p.v === b).length,
                        broken: box.classList.contains('is-broken'), said: /Press play|Open its page/.test(box.getAttribute('aria-label') + ' ' + ((box.querySelector('.ovfu-title') || {}).textContent || '')), page: r && r.page, recMuted: r && r.muted };
                    OpenVibeMini.close();
                    return out;
                })()`);
                assert.deepEqual(late, { one: 1, title: 'B', muted: false, startsOnB: 1, broken: false, said: false, page: '/b', recMuted: false }, `${at0}: ${order}: the replacement is its own`);
            }
            await pg.close();
        }
        console.log('mini-across-chrome: off by default; a public video goes on to a named site at its second, playing or paused, says where it came from, leaves no copy, hands the second back; private, signed, unnamed, made-up and old links take nothing; a refused start says so; at 390/1280 in Paper and Vibe: a site that names no other, or is down, takes nothing and Back brings it back as it was; broken and third-party files and third sites take nothing; the way back keeps paused, speed and volume; a replaced player\'s late start never changes its replacement');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
