'use strict';
const serveCss = require('./helpers/serve-css');
// M8-PIPCHAT: the shared mini-player's Chat button must open OpenVibe.Chat's embeddable channel room
// (GET /channel/:username in Chat), signed in silently with the token this site already has, beside a
// picture that keeps playing — and never frame Live's own page (openvibe.live refuses framing in Firefox).
// Here Chat is a stand-in on another origin that answers like embed-app.js does (hello, token, ov-chat-ready,
// then the room; a browser that keeps no frame sign-in stops at the bootstrap), and the framing site stands in
// for any OpenVibe site the player followed the person to. Each scenario serves overlay.js under /s/<name>/, so
// the helper it loads from beside itself (ov-chat-embed.js) can fail the way that scenario needs.
//   - 390 and 1280 px, Paper and Vibe: the real room (its own content, not the bootstrap), its Sign in reaching the
//     host's, the theme's look sent to Chat, a picture that keeps playing, both on screen and apart;
//   - a sign-in the frame cannot keep: the room stays, read-only, with a line that opens the chat on its own;
//   - the helper by its content hash; a failed download tried again at once; a load that still fails gives the link,
//     and reopening the chat fetches it again;
//   - a channel that never arrives after the bootstrap's hello reaches the link when the deadline set at mount fires
//     (main's rule since #990: the sign-in step's hello neither stops nor restarts that clock).
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { hashAsset } = require('../assets');
const { BUILTIN_THEMES } = require('../builtin-themes');
const ROOT = path.join(__dirname, '..');
assert.doesNotThrow(() => require('../overlay'), 'overlay.js loads (browser-only: Node takes the early return)');
// The helper's hash in overlay.js's CSS_REV row: a release writes it (node scripts/sibling-revs.js), a pull request leaves
// it alone (main's rule since 2026-12-22, test/sibling-revs.test.js), so between releases it may name an older copy; the
// page must still load the helper by the hash the row names, and a release must carry the current one.
const EMBED_REV = (/^ *const CSS_REV = \{[^\n]*'ov-chat-embed\.js': '([0-9a-f]{12})'[^\n]*\};$/m.exec(fs.readFileSync(path.join(ROOT, 'overlay.js'), 'utf8')) || [])[1];
assert.ok(EMBED_REV, "overlay.js's CSS_REV names the helper with a hash (scripts/sibling-revs.js OWN)");
if (process.env.OV_RELEASE || /^release-/.test(process.env.GITHUB_HEAD_REF || '')) assert.strictEqual(EMBED_REV, hashAsset(fs.readFileSync(path.join(ROOT, 'ov-chat-embed.js'))), 'a release names the helper by its current hash: run node scripts/sibling-revs.js');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('overlay-chat-embed-chrome: skipped (no Chrome)'); process.exit(0); }

let hostPort = 0, chatPort = 0;
const chatHits = [];
// Stand-in Chat. /embed/app says hello, echoes what it is sent and, at the token, answers ov-chat-ready and opens the
// path asked; for /channel/kept this "browser" keeps no partitioned cookie, so a real token stops at the bootstrap (as
// embed-app.js does) and only a guest ({ token: null }) goes on to the room. /channel/ghost does not exist.
const chat = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    chatHits.push(u.pathname);
    const host = `http://127.0.0.1:${hostPort}`;
    if (u.pathname === '/channel/ghost') { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('No such channel'); }
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u.pathname === '/embed/app') {
        const to = u.searchParams.get('path') || '/';
        return res.end(`<!doctype html><script>
window.addEventListener('message', (e) => {
    parent.postMessage({ type: 'echo', got: e.data, origin: e.origin }, '${host}');
    if (!e.data || e.data.type !== 'ov-chat-token') return;
    const signedIn = !!e.data.token && ${JSON.stringify(to !== '/channel/kept')};
    parent.postMessage({ type: 'ov-chat-ready', signed_in: signedIn }, '${host}');
    if (e.data.token && !signedIn) return;
    location.replace(${JSON.stringify(to)});
});
parent.postMessage({ type: 'ov-chat-hello', path: '/embed/app' }, '${host}');
</script>`);
    }
    return res.end(`<!doctype html><body style="background:transparent"><div id="room-marker">ROOM-FIXTURE ${u.pathname.replace(/[^a-z/]/g, '')}</div><button id="room-signin" type="button">Sign in</button><script>
parent.postMessage({ type: 'ov-chat-hello', path: location.pathname }, '${host}');
parent.postMessage({ type: 'echo', got: { type: 'room-marker', text: document.getElementById('room-marker').textContent, path: location.pathname } }, '${host}');
document.getElementById('room-signin').addEventListener('click', () => parent.postMessage({ type: 'ov-chat-signin' }, '${host}'));
document.getElementById('room-signin').click();
</script>`);
});

// How many downloads of the helper fail (503) before it is served, per scenario.
const FAIL_FIRST = { ok: 0, flaky: 1, reopen: 2, none: Infinity };
const helperHits = {};
const THEMES = BUILTIN_THEMES.filter(({ id }) => id === 'paper' || id === 'vibe');
const page = (q) => {
    const theme = THEMES.find((t) => t.id === q.get('theme'));
    const mode = theme ? theme.mode : 'dark';
    const vars = theme ? Object.entries(theme.variables).filter(([k, v]) => /^--[a-z0-9-]+$/.test(k) && typeof v === 'string' && !/[<>{};]/.test(v)).map(([k, v]) => `${k}:${v}`).join(';') : '';
    const ch = /^[a-z]+$/.test(q.get('ch') || '') ? q.get('ch') : 'bob';
    return `<!doctype html><html data-theme-mode="${mode}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>:root{color-scheme:${mode};${vars}}body{margin:0;min-height:100vh;background:var(--bg-primary,#0b1220);color:var(--text-primary,#e6edf7);font-family:sans-serif}</style><body>
<a id="openvibe-login-btn" href="https://openvibe.network/login">Sign in</a>
<script>window.__echo = []; window.__hellos = []; window.__loginClicks = 0; window.__fellBack = 0; window.__mounted = 0; window.__wasReady = false;
document.getElementById('openvibe-login-btn').addEventListener('click', (e) => { e.preventDefault(); window.__loginClicks++; });
window.OpenVibeNavbar = { token: () => 'tok.test' }; window.OpenVibeChatBase = 'http://127.0.0.1:${chatPort}';
window.addEventListener('message', (e) => { if (!e.data) return; if (e.data.type === 'echo') window.__echo.push(e.data); if (e.data.type === 'ov-chat-hello') window.__hellos.push({ path: e.data.path, at: performance.now() }); });
new MutationObserver(() => {
    if (document.querySelector('.ovo-side .ov-chat-embed') && !window.__mounted) window.__mounted = performance.now();
    if (!window.__firstFrame) window.__firstFrame = document.querySelector('.ovo-side .ov-chat-embed iframe');
    if (document.querySelector('.ovo-side-fallback') && !window.__fellBack) window.__fellBack = performance.now();
    if (document.querySelector('.ovo-side .ov-chat-embed.is-ready')) window.__wasReady = true;
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });</script>
<script src="overlay.js"></script>
<script>window.__card = OVOverlay.open({ id: 'live-${ch}', src: ${q.get('pic') ? "new URL('picture-fixture', location.href).href" : `'https://openvibe.live/embed/${ch}'`}, title: '${ch}', live: true, side: { src: 'https://openvibe.live/popout/${ch}', title: '${ch} chat' } });</script>`;
};
// A picture that really plays: a canvas drawn every frame, streamed into a muted <video>.
const PICTURE = `<!doctype html><body style="margin:0;background:#123"><canvas id="c" width="160" height="90" style="display:none"></canvas><video id="v" muted autoplay playsinline style="width:100%;height:100%;display:block"></video><script>
const c = document.getElementById('c'), x = c.getContext('2d'); let n = 0;
(function draw() { x.fillStyle = 'hsl(' + (n++ % 360) + ',70%,50%)'; x.fillRect(0, 0, 160, 90); requestAnimationFrame(draw); })();
const v = document.getElementById('v'); v.srcObject = c.captureStream(30); v.play().catch(() => {});
</script>`;
const host = http.createServer((req, res) => {
    const m = /^\/s\/([a-z]+)(\/.*)$/.exec(req.url);
    const scenario = m ? m[1] : 'ok';
    const rest = m ? m[2] : req.url;
    const file = rest.split('?')[0];
    if (serveCss({ url: rest }, res)) return;
    if (file === '/overlay.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'overlay.js'))); }
    if (file === '/ov-chat-embed.js') {
        const hits = (helperHits[scenario] = helperHits[scenario] || []);
        hits.push(rest);
        if (hits.length <= (FAIL_FIRST[scenario] || 0)) { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('busy'); }
        res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-chat-embed.js')));
    }
    if (file === '/picture-fixture') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PICTURE); }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(page(new URL(rest, 'http://x').searchParams));
});
const tick = () => new Promise((ok) => setTimeout(ok, 50));

(async () => {
    await new Promise((ok) => chat.listen(0, '127.0.0.1', ok));
    await new Promise((ok) => host.listen(0, '127.0.0.1', ok));
    chatPort = chat.address().port; hostPort = host.address().port;
    const base = `http://127.0.0.1:${hostPort}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-chat-'));
    const browser = await h.launch({ tmpDir });
    const pages = [];
    const open = async (url, width = 390) => {
        const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
        pages.push(p);
        await p.goto(url, { maxMs: 6000 });
        p.until = async (expr, ms = 8000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr).catch(() => false); if (v || Date.now() > end) return v; await tick(); } };
        return p;
    };
    const openSide = (p) => p.evaluate(`document.querySelector('[data-ovo="side"]').click(), true`);
    const sideFrames = (p) => p.evaluate(`[...document.querySelectorAll('.ovo-side iframe')].map((f) => f.src)`);
    try {
        assert.deepStrictEqual(THEMES.map(({ id }) => id).sort(), ['paper', 'vibe'], 'both review themes are available');

        // The ghost goes first and runs beside the rest: its deadline is 12 s from the embed's mount.
        const ghost = await open(`${base}/s/ok/?ch=ghost`);
        assert.ok(await ghost.until(`!!window.__card`), 'the ghost card opens');
        await openSide(ghost);

        for (const width of [390, 1280]) {
            for (const theme of THEMES) {
                const label = `${width}px ${theme.id}`;
                const p = await open(`${base}/s/ok/?ch=bob&pic=1&theme=${theme.id}`, width);
                assert.ok(await p.until(`!!window.__card`), `${label}: the carried live card opens`);
                assert.ok(await p.until(`(() => { const f = [...document.querySelectorAll('iframe')].find((x) => x.src.includes('/picture-fixture')); const v = f && f.contentDocument && f.contentDocument.getElementById('v'); return !!(v && !v.paused && v.currentTime > 0.2); })()`), `${label}: the picture plays`);
                await openSide(p);
                assert.ok(await p.until(`!!document.querySelector('.ovo-side .ov-chat-embed.is-ready')`), `${label}: the room (not the bootstrap) marks the embed ready`);
                assert.ok(await p.until(`window.__echo.some((x) => x.got && x.got.type === 'room-marker' && x.got.path === '/channel/bob')`), `${label}: the room's own content announced itself`);
                assert.ok(await p.until(`window.__loginClicks === 1`), `${label}: the room's Sign in clicks the host's login button`);
                const t0 = await p.evaluate(`[...document.querySelectorAll('iframe')].find((x) => x.src.includes('/picture-fixture')).contentDocument.getElementById('v').currentTime`);
                assert.ok(await p.until(`(() => { const v = [...document.querySelectorAll('iframe')].find((x) => x.src.includes('/picture-fixture')).contentDocument.getElementById('v'); return !v.paused && v.currentTime > ${t0} + 0.3; })()`), `${label}: the picture keeps playing with chat open`);
                const r = await p.evaluate(`(() => {
                    const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
                    const look = (window.__echo.find((x) => x.got.type === 'ov-chat-theme') || {}).got || {};
                    return { card: box(document.querySelector('.ovo-card')), side: box(document.querySelector('.ovo-side')), vw: innerWidth, vh: innerHeight,
                        sideOpen: document.querySelector('.ovo-side').classList.contains('is-open'), scroll: document.documentElement.scrollWidth,
                        frames: [...document.querySelectorAll('.ovo-side iframe')].map((f) => f.src), fellBack: window.__fellBack,
                        token: (window.__echo.find((x) => x.got.type === 'ov-chat-token') || {}).got, bg: (look.vars || {})['--bg-primary'], scheme: look.scheme }; })()`);
                assert.ok(r.sideOpen, `${label}: the side is open`);
                assert.ok(r.frames.length === 1 && r.frames[0] === `http://127.0.0.1:${chatPort}/embed/app?path=%2Fchannel%2Fbob`, `${label}: the side frames Chat's channel room (${JSON.stringify(r.frames)})`);
                assert.deepStrictEqual(r.token, { type: 'ov-chat-token', token: 'tok.test' }, `${label}: signed in silently with this site's token`);
                assert.strictEqual(r.bg, theme.variables['--bg-primary'], `${label}: Chat takes the theme's colours`);
                assert.strictEqual(r.scheme, theme.mode, `${label}: and its light or dark`);
                for (const [name, b] of [['card', r.card], ['side', r.side]]) {
                    assert.ok(b.w > 100 && b.h > 60 && b.l >= -0.5 && b.t >= -0.5 && b.r <= r.vw + 0.5 && b.b <= r.vh + 0.5, `${label}: the ${name} is on screen (${JSON.stringify(b)})`);
                }
                assert.ok(r.card.r <= r.side.l + 0.5 || r.side.r <= r.card.l + 0.5 || r.card.b <= r.side.t + 0.5 || r.side.b <= r.card.t + 0.5, `${label}: the chat does not cover the picture (${JSON.stringify([r.card, r.side])})`);
                assert.ok(r.scroll <= r.vw, `${label}: no sideways scroll`);
                assert.strictEqual(r.fellBack, 0, `${label}: never fell back`);
                // Closing the side takes the embed with it.
                await p.evaluate(`document.querySelector('.ovo-side-h button').click(), true`);
                assert.ok(await p.until(`!document.querySelector('.ovo-side .ov-chat-embed')`), `${label}: closing the side destroys the embed`);
                console.log(`  ok  ${label}: room, sign-in, theme, playing picture`);
            }
        }
        assert.ok(helperHits.ok.length >= 1 && helperHits.ok.every((u) => u === `/ov-chat-embed.js?v=${EMBED_REV}`), `the helper loads by its content hash (${JSON.stringify(helperHits.ok)})`);

        // A sign-in this browser cannot keep in the frame: the room stays, read-only, never swapped for the link.
        const kept = await open(`${base}/s/ok/?ch=kept`);
        assert.ok(await kept.until(`!!window.__card`), 'the kept card opens');
        await openSide(kept);
        assert.ok(await kept.until(`!!document.querySelector('.ovo-side .ov-chat-embed.is-ready.is-guest')`), 'the room opens for a guest');
        assert.ok(await kept.until(`window.__echo.some((x) => x.got && x.got.type === 'room-marker' && x.got.path === '/channel/kept')`), 'the read-only room itself loaded');
        assert.ok(await kept.until(`document.activeElement === document.querySelector('.ovo-side-note a')`), 'the room\'s Sign in goes to the link that opens the chat on its own');
        const k = await kept.evaluate(`(() => ({ note: document.querySelector('.ovo-side-note a').href, fellBack: window.__fellBack, login: window.__loginClicks,
            tokens: window.__echo.filter((x) => x.got.type === 'ov-chat-token').map((x) => x.got.token),
            frames: [...document.querySelectorAll('.ovo-side iframe')].map((f) => f.src), main: document.querySelector('.ovo-frame').src }))()`);
        assert.strictEqual(k.fellBack, 0, 'the room was never replaced by the fallback');
        // The guest's page is a fresh frame (main's rule since #990: every page asked for has its own window, so a late
        // message of the signed-in attempt cannot count for it), shown and no longer inert.
        assert.ok(await kept.evaluate(`(() => { const f = document.querySelector('.ovo-side .ov-chat-embed iframe'); return !!window.__firstFrame && !window.__firstFrame.isConnected && f !== window.__firstFrame && !f.hasAttribute('inert'); })()`),
            'the guest room is a fresh, focusable frame, not the signed-in attempt\u2019s');
        assert.strictEqual(k.note, `http://127.0.0.1:${chatPort}/channel/kept`, 'the note opens Chat\'s room');
        assert.deepStrictEqual(k.tokens.slice(0, 2), ['tok.test', null], 'the token once, then the frame opens again signed out');
        assert.strictEqual(k.login, 0, 'no host sign-in that the frame could not keep');
        assert.ok(k.frames.length === 1 && !k.frames.some((s) => s.includes('openvibe.live')), 'Live\u2019s own page is never framed for chat');
        assert.ok(k.main.includes('openvibe.network/frame/live/kept'), 'the picture keeps its bridge frame');

        // One failed download of the helper is tried again at once: the room opens, no link in between.
        const flaky = await open(`${base}/s/flaky/?ch=bob`);
        assert.ok(await flaky.until(`!!window.__card`), 'the flaky card opens');
        await openSide(flaky);
        assert.ok(await flaky.until(`!!document.querySelector('.ovo-side .ov-chat-embed.is-ready')`), 'a transient download failure still reaches the room');
        assert.strictEqual(await flaky.evaluate(`window.__fellBack`), 0, 'without falling back first');
        assert.deepStrictEqual(helperHits.flaky, [`/ov-chat-embed.js?v=${EMBED_REV}`, `/ov-chat-embed.js?v=${EMBED_REV}`], 'two downloads: the failure and the retry');

        // Both tries fail: the link to Chat; closing and opening the chat again fetches the helper again.
        const reopen = await open(`${base}/s/reopen/?ch=bob`);
        assert.ok(await reopen.until(`!!window.__card`), 'the reopen card opens');
        await openSide(reopen);
        assert.ok(await reopen.until(`!!document.querySelector('.ovo-side-fallback a')`), 'the side falls back to a link');
        assert.strictEqual(await reopen.evaluate(`document.querySelector('.ovo-side-fallback a').href`), `http://127.0.0.1:${chatPort}/channel/bob`, 'the link opens Chat\u2019s room');
        assert.deepStrictEqual(await sideFrames(reopen), [], 'no frame (and never Live\u2019s page)');
        await reopen.evaluate(`document.querySelector('.ovo-side-h button').click(), true`);
        assert.ok(await reopen.until(`!document.querySelector('.ovo-side.is-open')`), 'the side closes');
        await openSide(reopen);
        assert.ok(await reopen.until(`!!document.querySelector('.ovo-side .ov-chat-embed.is-ready')`), 'reopened, the room loads');
        assert.strictEqual(helperHits.reopen.length, 3, 'the helper was fetched again on reopening');

        // No helper at all: a plain link to Chat itself, still never Live's page.
        const none = await open(`${base}/s/none/?ch=bob`);
        assert.ok(await none.until(`!!window.__card`), 'the card opens without the helper');
        await openSide(none);
        assert.ok(await none.until(`!!document.querySelector('.ovo-side-fallback a')`), 'the side falls back to a link');
        assert.deepStrictEqual(await sideFrames(none), [], 'and frames nothing');

        // The ghost: the bootstrap said hello, the token went, Chat was asked for the room and never answered. The link
        // comes from the deadline set when the embed mounted, a full timeout after the mount; the hello did not stop it.
        assert.ok(await ghost.until(`!!document.querySelector('.ovo-side-fallback a')`, 30000), 'a channel that never arrives falls back to the link');
        const g = await ghost.evaluate(`(() => ({ href: document.querySelector('.ovo-side-fallback a').href, wasReady: window.__wasReady, fellBack: window.__fellBack,
            hellos: window.__hellos, mounted: window.__mounted, tokens: window.__echo.filter((x) => x.got.type === 'ov-chat-token').map((x) => x.got.token) }))()`);
        assert.deepStrictEqual(g.hellos.map((x) => x.path), ['/embed/app'], 'only the bootstrap ever said hello');
        assert.deepStrictEqual(g.tokens, ['tok.test'], 'the token went to the bootstrap');
        assert.ok(chatHits.includes('/channel/ghost'), 'Chat was asked for the room after the bootstrap');
        assert.ok(g.mounted > 0 && g.mounted <= g.hellos[0].at, 'the embed mounted before the bootstrap said hello');
        assert.ok(g.fellBack - g.mounted >= 11500, `the deadline ran its full time from the mount (${Math.round(g.fellBack - g.mounted)} ms)`);
        assert.strictEqual(g.wasReady, false, 'the ghost room never claimed ready');
        assert.strictEqual(g.href, `http://127.0.0.1:${chatPort}/channel/ghost`, 'the link opens Chat\u2019s room');

        const errors = pages.flatMap((p) => p.state.errors.filter((e) => e.source === 'exception'));
        assert.deepStrictEqual(errors, [], 'no page errors');
        console.log('overlay-chat-embed-chrome: room, sign-in, theme and playing picture at 390/1280 in Paper and Vibe; a guest keeps the room; the helper by hash, retried and refetched on reopen; the ghost falls back on the deadline set at mount; Live never framed');
    } finally {
        for (const p of pages) await p.close().catch(() => {});
        await browser.close(); host.close(); chat.close(); fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
