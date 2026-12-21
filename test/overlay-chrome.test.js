'use strict';
const serveCss = require('./helpers/serve-css');
// Floating cards (overlay.js, 4.152.0; the owner, 11-08: a mini player you move and resize like YouTube on Android,
// with the room's chat, that works across OpenVibe sites; 12-21: "Why so different", so it moves with OVFloat and wears
// OVFloatUI like every floating player). In a real headless Chrome: a card opens in the bottom corner above the phone's
// app bar, with the shared controls; a slow drag lands it where it was dropped, back under the navbar when dropped over
// it, and never reloads its frame; a throw off the side closes it; its chat opens beside it; a link to
// another OpenVibe site carries it in #ovo=; the next page opens it again and takes the hash out of the address; a
// source that is not first-party is never opened; a reload brings it back. Skipped without Chrome.
const assert = require('assert');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('overlay-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Overlay</title><link rel="icon" href="data:,">
<style>body{margin:0;background:#0b0f19} .openvibe-navbar{position:sticky;top:0;height:56px;background:#111827} .ovnav-appbar{position:fixed;left:0;right:0;bottom:0;height:58px;background:#111827}</style>
</head><body><nav class="openvibe-navbar"></nav><p style="height:2000px"><a id="away" href="https://openvibe.games/achievements">Games</a> <a id="here" href="/b">here</a></p><div class="ovnav-appbar"></div>
<script src="/shared/surfaces.js"></script><script src="/shared/overlay.js"></script></body></html>`;
const FRAME = '<!doctype html><body style="margin:0;background:#2b6;color:#fff;font:20px sans-serif">LIVE</body>';
// Live's /embed/<name> when the channel is not live: it says so in its state message (channel-embed.js send())
const OFFLINE = '<!doctype html><body style="margin:0;background:#111;color:#fff">x is offline<script>parent.postMessage({ type: "ov-embed", event: "state", live: false, muted: true, playing: false, title: "" }, "*");</script></body>';
const ONLINE = '<!doctype html><body style="margin:0;background:#111;color:#fff">x is live<script>parent.postMessage({ type: "ov-embed", event: "state", live: true, muted: true, playing: true, title: "" }, "*");</script></body>';
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.js)$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(ROOT, m[1]))); }
    if (u.pathname === '/frameoff') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(OFFLINE); }
    if (u.pathname === '/frameon') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(ONLINE); }
    if (u.pathname.startsWith('/frame')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(FRAME); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(PAGE);
});
const RECT = `(() => { const c = document.querySelector('.ovo-card'); if (!c) return null; const r = c.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), ui: !!c.querySelector('.ovfu'), shell: c.classList.contains('ov-float') }; })()`;
// a drag the way a finger makes one: moves a frame apart, then still before it lifts (a quick slide is a throw)
const DRAG = (tx, ty, still = 140) => `(async () => { const c = document.querySelector('.ovo-card'); const r = c.getBoundingClientRect();
    const fire = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2; fire('pointerdown', x0, y0);
    for (let i = 1; i <= 12; i++) { await new Promise((ok) => setTimeout(ok, 20)); fire('pointermove', x0 + (${tx} - x0) * i / 12, y0 + (${ty} - y0) * i / 12); }
    await new Promise((ok) => setTimeout(ok, ${still})); fire('pointerup', ${tx}, ${ty}); return true; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-overlay-'));
    const browser = await h.launch({ tmpDir });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (p, expr, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await p.evaluate(expr); if (v || Date.now() > end) return v; await wait(50); } };
    try {
        const context = await browser.newContext();
        const p = await h.openPage(browser, context, { width: 390, height: 844 });
        await p.goto(`${base}/a`, { maxMs: 5000 });
        assert.ok(await until(p, `!!window.OVOverlay`), 'the host loads');
        // A card opened as live whose embed then says the channel is not live: the LIVE badge goes away (12-21: it stayed
        // on screen over "Alex is offline", hidden but displayed)
        // (the review of #965: the red dot, the accessible name and the hand-off must follow too, and an offline card must
        // turn live when its embed does)
        const LIVE_STATE = (id) => `(() => { const c = document.querySelector('#ovo-${id}'); if (!c) return null; const shown = (s) => { const e = c.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
            const d = OVOverlay.list().find((x) => x.id === '${id}'); const t = OVOverlay._travelling().find((x) => x.id === '${id}');
            const chip = c.querySelector('.ovfu-chip'); return [!!chip && !chip.hidden && chip.textContent === 'LIVE', shown('.ovo-dot'), / live,/.test(c.getAttribute('aria-label')), !!(d && d.live), !!(t && t.live)].join(','); })()`;
        await p.evaluate(`OVOverlay.open({ id: 'gone', src: '/frameoff', title: 'x', live: true, href: '/x' })`);
        assert.strictEqual(await until(p, `${LIVE_STATE('gone')} === 'false,false,false,false,false' && 'ok'`), 'ok',
            'offline: no LIVE text, no red dot, not announced as live, and not carried as live');
        await p.evaluate(`OVOverlay.close('gone'), true`);
        await p.evaluate(`OVOverlay.open({ id: 'back', src: '/frameon', title: 'y', live: false, href: '/y' })`);
        assert.strictEqual(await until(p, `${LIVE_STATE('back')} === 'true,true,true,true,true' && 'ok'`), 'ok',
            'opened offline, the embed goes live: the LIVE text, the red dot, the name and the hand-off all say live');
        await p.evaluate(`OVOverlay.close('back'), true`);
        await p.evaluate(`OVOverlay.open({ id: 'live', src: '/frame-a', title: 'maticus', live: true, href: '/a', side: { src: '/frame-chat', title: 'maticus · chat' } }), true`);
        await wait(500);
        await eventually(async () => { const r = await p.evaluate(RECT); assert.ok(r && r.ui && r.shell, `the shared shell and controls mount: ${JSON.stringify(r)}`); });
        const r0 = await p.evaluate(RECT);
        assert.ok(Math.abs(r0.y + r0.h - (844 - 58 - 10)) <= 1, `it opens right above the phone's app bar, never under it: ${JSON.stringify(r0)}`);
        assert.ok(Math.abs(r0.x + r0.w - (390 - 10)) <= 1, `in the bottom-right corner, a margin from the side: ${JSON.stringify(r0)}`);
        assert.deepStrictEqual(await p.evaluate(`[...document.querySelectorAll('.ovo-card .ovfu-btn')].map((b) => b.dataset.ovfu)`), ['close', 'chat', 'open'],
            'the shared controls: close, chat, open (sound only for a player that speaks the embed messages)');
        // the frame is never moved in the page (a moved iframe reloads: the stream would start again on every drag)
        await p.evaluate(`window.__loads = 0; document.querySelector('.ovo-card .ovo-frame').addEventListener('load', () => window.__loads++), true`);

        // A slow drag lands it where it was let go; dropped over the navbar, it comes back under it, at the edge it neared.
        await p.evaluate(DRAG(90, 60));
        await eventually(async () => { const r1 = await p.evaluate(RECT); assert.deepStrictEqual([r1.x, r1.y], [12, 56 + 8], `top-left, under the navbar: ${JSON.stringify(r1)}`); });
        await p.evaluate(DRAG(200, 400));
        await eventually(async () => { const r2 = await p.evaluate(RECT); assert.ok(Math.abs(r2.x + r2.w / 2 - 200) <= 2 && Math.abs(r2.y + r2.h / 2 - 400) <= 2, `where it was let go: ${JSON.stringify(r2)}`); });
        assert.strictEqual(await p.evaluate('window.__loads'), 0, 'two drags, and the frame never reloaded');
        // thrown off the side, a second card closes (the owner, 11-08: "like YouTube on Android"), and its kept place
        // does not come back tucked
        await p.evaluate(`OVOverlay.open({ id: 'toss', src: '/frame-t', title: 'toss' }), true`);
        await eventually(async () => assert.ok(await p.evaluate(`!!document.querySelector('#ovo-toss.ov-float')`), 'a second card mounts'));
        await p.evaluate(`(async () => { const c = document.querySelector('#ovo-toss'); const r = c.getBoundingClientRect();
            const fire = (type, x, y) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 9, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
            const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2; fire('pointerdown', x0, y0);
            for (let i = 1; i <= 4; i++) { await new Promise((ok) => setTimeout(ok, 16)); fire('pointermove', x0 + 60 * i, y0); }
            fire('pointerup', x0 + 240, y0); return true; })()`);
        await eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelectorAll('#ovo-toss').length + ':' + OVOverlay.list().map((d) => d.id).join(',')`), '0:live', 'thrown off the side: gone, from the page and the list'));
        // (both cards are from this host, so the second keeps its place under the kind's second key)
        assert.deepStrictEqual(await p.evaluate(`(() => { const g = JSON.parse(localStorage.getItem('ovo:0.1:1') || 'null'); return g && [typeof g.x, g.tuck]; })()`), ['number', null], 'its kept place is not tucked');

        // Its chat opens as a sheet above the app bar on a phone.
        await p.evaluate(`document.querySelector('[data-ovfu="chat"]').click(), true`);
        assert.ok(await until(p, `getComputedStyle(document.querySelector('.ovo-side')).transform === 'none'`), 'the sheet has finished opening');
        const side = await p.evaluate(`(() => { const s = document.querySelector('.ovo-side'); const r = s.getBoundingClientRect(); return { open: s.classList.contains('is-open'), bottom: Math.round(r.bottom), src: s.querySelector('iframe').getAttribute('src') }; })()`);
        assert.deepStrictEqual(side, { open: true, bottom: 844 - 58 - 10, src: `${base}/frame-chat` }, 'the chat sheet, above the app bar');
        await eventually(async () => assert.strictEqual(await p.evaluate('document.body.style.position'), 'fixed', 'the chat sheet locks the page'));
        assert.strictEqual(await p.evaluate(`document.querySelector('[data-ovfu="chat"]').getAttribute('aria-pressed')`), 'true', 'the chat button says it is on');
        const lifted = await p.evaluate(RECT);
        assert.ok(lifted.y + lifted.h <= side.bottom - (844 * 0.55) + 2 || lifted.y + lifted.h <= await p.evaluate(`Math.round(document.querySelector('.ovo-side').getBoundingClientRect().top)`), `the card stays in sight above the sheet: ${JSON.stringify(lifted)}`);
        await p.evaluate(`document.querySelector('[data-ovfu="chat"]').click(), true`);
        await eventually(async () => assert.strictEqual(await p.evaluate('document.body.style.position'), '', 'closing the chat sheet unlocks the page'));
        await eventually(async () => { const back = await p.evaluate(RECT); assert.ok(Math.abs(back.x + back.w / 2 - 200) <= 2 && Math.abs(back.y + back.h / 2 - 400) <= 2, `the card goes back to its place: ${JSON.stringify(back)}`); });

        // A link to another OpenVibe site carries it; one on this site does not.
        const away = await p.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements')`);
        assert.match(away, /^https:\/\/openvibe\.games\/achievements#ovo=[A-Za-z0-9_-]+$/);
        assert.strictEqual(await p.evaluate(`OVOverlay.current().href`), `${base}/a`, 'the active live card exposes its way back');
        assert.match(await p.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements#scores')`), /#scores&ovo=/, 'handoff keeps the destination section');
        // (the review of #965) one hand-off, the current one: an older ovo= in the link is replaced, never kept beside it
        const twice = await p.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements#scores&ovo=OLDSNAPSHOT')`);
        assert.ok(/#scores&ovo=[A-Za-z0-9_-]+$/.test(twice) && (twice.match(/ovo=/g) || []).length === 1 && !/OLDSNAPSHOT/.test(twice), `one current hand-off: ${twice}`);
        // a click that does not leave (a dropdown's first touch) leaves the link as it was
        const kept = await p.evaluate(`(() => { const a = document.getElementById('away'); const was = a.href;
            const stop = (e) => e.preventDefault(); a.addEventListener('click', stop, { once: true }); a.click();
            return new Promise((r) => setTimeout(() => r([was, a.href]), 30)); })()`);
        assert.strictEqual(kept[1], kept[0], 'a cancelled click keeps no snapshot in the link');
        // every byte of the destination's own fragment stays: first, reused, and replacing an older hand-off
        const odd = await p.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements#scores&&see&')`);
        assert.ok(/^https:\/\/openvibe\.games\/achievements#scores&&see&&ovo=[A-Za-z0-9_-]+$/.test(odd), `the fragment keeps every byte: ${odd}`);
        const again = await p.evaluate(`OVOverlay.handoffUrl(${JSON.stringify(odd)})`);
        assert.strictEqual(again, odd, 'a reused link gets the same one hand-off, not a second');
        const lead = await p.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements#ovo=OLDSNAPSHOT&scores&&see&')`);
        assert.ok(/#scores&&see&&ovo=[A-Za-z0-9_-]+$/.test(lead) && !/OLDSNAPSHOT/.test(lead), `an older hand-off in front goes, the rest stays: ${lead}`);
        const carried = JSON.parse(Buffer.from(away.split('#ovo=')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
        assert.deepStrictEqual(carried.map((d) => [d.id, d.title, d.live, d.src, d.side && d.side.src]), [['live', 'maticus', true, `${base}/frame-a`, `${base}/frame-chat`]]);
        await eventually(async () => assert.strictEqual(await p.evaluate(`OVOverlay.handoffUrl('${base}/b')`), `${base}/b`, 'the same site: no hash'));
        await eventually(async () => assert.strictEqual(await p.evaluate(`OVOverlay.handoffUrl('https://example.com/x')`), 'https://example.com/x', 'not an OpenVibe site: no hash'));

        // Arriving with the hash: the card opens and the hash leaves the address.
        const data = away.split('#ovo=')[1];
        const q = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await q.goto(`${base}/b#ovo=${data}`, { maxMs: 5000 });
        assert.ok(await until(q, `!!document.querySelector('.ovo-card')`), 'the carried card opens');
        await eventually(async () => assert.strictEqual(await q.evaluate(`location.hash`), '', 'the hash is gone from the address'));
        await eventually(async () => assert.strictEqual(await q.evaluate(`document.querySelector('.ovo-card .ovfu-title').textContent`), 'maticus'));
        // arriving with the destination's own fragment beside the hand-off: only the ovo= part leaves the address
        await q.goto(`${base}/c#scores&&see&&ovo=${data}`, { maxMs: 5000 });   // a new page (a fragment alone would not reload)
        await eventually(async () => assert.strictEqual(await q.evaluate(`location.hash`), '#scores&&see&', 'on arrival the fragment keeps every other byte'));
        // Reload: it comes back (this site's session).
        await q.goto(`${base}/b`, { maxMs: 5000 });
        assert.ok(await until(q, `!!document.querySelector('.ovo-card')`), 'a reload brings it back');
        await q.evaluate(`OVOverlay.close('live'), true`);
        await eventually(async () => assert.strictEqual(await q.evaluate(`sessionStorage.getItem('ov-overlay')`), null, 'closed: nothing kept'));
        // closed: a link that still holds an older hand-off loses it, and keeps its own section
        assert.strictEqual(await q.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements#scores&ovo=OLDSNAPSHOT')`),
            'https://openvibe.games/achievements#scores', 'after Close, no hand-off at all (the stale one goes, the section stays)');
        assert.strictEqual(await q.evaluate(`OVOverlay.handoffUrl('https://openvibe.games/achievements#scores&&see&&ovo=OLDSNAPSHOT')`),
            'https://openvibe.games/achievements#scores&&see&', 'after Close, every other byte of the fragment stays');

        // A source that is not first-party is never opened, from the hash or from a call.
        const evil = Buffer.from(JSON.stringify([{ id: 'x', src: 'https://evil.example/steal', title: 'x' }])).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        const e = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await e.goto(`${base}/c#ovo=${evil}`, { maxMs: 5000 });
        await until(e, `!!window.OVOverlay`);
        await wait(200);
        await eventually(async () => assert.strictEqual(await e.evaluate(`document.querySelectorAll('.ovo-card').length`), 0, 'a foreign source is refused'));
        await eventually(async () => assert.strictEqual(await e.evaluate(`OVOverlay.open({ src: 'javascript:alert(1)' })`), null));
        for (const host of ['portal--alex.openvibe.link', 'portal--alex.openvibe.website', 'nested.portal--alex.openvibe.link', 'unknown.openvibe.link']) {
            await eventually(async () => assert.strictEqual(await e.evaluate(`OVOverlay.safeSrc('https://${host}/')`), null, host));
            await eventually(async () => assert.strictEqual(await p.evaluate(`OVOverlay.handoffUrl('https://${host}/')`), `https://${host}/`, 'no card carried to a share'));
        }
        for (const host of ['openvibe.link', 'connect.openvibe.link']) assert.ok(await e.evaluate(`OVOverlay.safeSrc('https://${host}/')`), host);
        await eventually(async () => assert.strictEqual(await e.evaluate(`OVOverlay.open({ src: 'http://openvibe.live/embed/x' })`), null, 'plain http to another site is refused'));
        await eventually(async () => assert.ok(await e.evaluate(`!!OVOverlay.safeSrc('https://openvibe.live/embed/maticus')`), "Live's embed is first-party"));
        await e.evaluate(`OVOverlay.open({ id: 'portable-live', src: 'https://openvibe.live/embed/maticus', title: 'Maticus', live: true, sound: true, href: 'https://openvibe.live/@maticus' }), true`);
        assert.deepStrictEqual(await e.evaluate(`({ frame: document.querySelector('#ovo-portable-live iframe').src, source: OVOverlay.current().src, sound: OVOverlay.current().sound })`), {
            frame: `https://openvibe.network/frame/live/maticus?from=${encodeURIComponent(base)}`,
            source: 'https://openvibe.live/embed/maticus', sound: true,
        }, 'the portable player keeps its Live address and sound intent while using Network as the frame host');
        console.log('overlay-chrome: ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exit(1); });
