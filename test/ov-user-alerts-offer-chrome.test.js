'use strict';
// Plan new 194, mounted: the alerts offer a Follow opens on the person card (ov-user.js with ov-user.css), in a real
// headless Chrome with the built-in themes' tokens.
//   • contrast: "Turn on alerts" (a 13.5 px label) reads at 4.5:1 on every built-in theme and on a page with no theme
//     tokens (or only half of the strong pair); "Not now" and the question read at 4.5:1 on the tinted box; the focus
//     ring reads at 3:1 against it. It wore --on-accent on --accent, which is only promised 3:1: 3.68:1 on Vibe (the
//     default) and below 4.5:1 on 8 of the 50 themes.
//   • focus: a pressed button that goes away hands focus on inside the card, and the answer is read out. "Turn on
//     alerts" that succeeds moves focus to the answer; one that fails moves it to Close; Close and Not now move it to the
//     card's actions. Each used to drop focus on the page's <body>, outside the card, with nothing announced.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-user-alerts-offer-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const { BUILTIN_THEMES } = require('../builtin-themes');
const ROOT = path.join(__dirname, '..');
const styleOf = (t) => Object.entries(t.variables).map(([k, v]) => `${k}:${v}`).join(';');
const THEMES = BUILTIN_THEMES.map((t) => ({ slug: t.slug, style: styleOf(t) }));
const vibe = BUILTIN_THEMES.find((t) => t.slug === 'vibe');
// No theme at all, and a site that sets only one half of the strong pair.
const BARE = [{ slug: '(no theme tokens)', style: '' }, { slug: '(only --accent-strong)', style: '--accent-strong:#bfe3ff;--bg-primary:#0b0d10' }];

const page = `<!doctype html><html lang="en" style="${styleOf(vibe)}"><head><meta charset="utf-8"><link rel="icon" href="data:,"></head>
<body style="margin:0;background:var(--bg-primary);font:16px system-ui"><button id="outside" type="button">Outside</button><div id="host" style="width:360px"></div>
<script>
const subject = 'usr_01JAB2C3D4E5F6G7H8J9K0MNPQ'; let following = false;
const card = () => ({ username: 'Example', display_name: 'Example', subject, identity_version: 1, profile_url: 'https://openvibe.network/@Example',
    actions: [following ? { id: 'unfollow', label: 'Unfollow', method: 'DELETE', path: '/api/v1/me/follows/channel/' + subject }
        : { id: 'follow', label: 'Follow', method: 'PUT', path: '/api/v1/me/follows/channel/' + subject }] });
window.fetchImpl = async (u, o) => { if (o && o.method === 'PUT') following = true; if (o && o.method === 'DELETE') following = false; return { ok: true, json: async () => card() }; };
window.failWith = null;
window.OpenVibeNotifications = { pushStatus: async () => ({ supported: true, permission: 'default', subscribed: false }),
    enablePush: async () => { if (window.failWith) throw new Error(window.failWith); return true; } };
</script><script src="/shared/ov-user.js"></script></body></html>`;

const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    const f = /^\/shared\/(ov-user\.(?:js|css))$/.exec(u.pathname);
    if (f) { res.writeHead(200, { 'content-type': f[1].endsWith('.css') ? 'text/css' : 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, f[1]))); }
    res.writeHead(404); return res.end();
});

const RUN = `(async () => {
    const rgb = (s) => { let m = s.match(/^rgba?\\(([^)]+)\\)/); if (m) { const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] == null ? 1 : p[3]]; }
        m = s.match(/^color\\(srgb ([^)]+)\\)/); if (m) { const p = m[1].split(/[ \\/]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] == null ? 1 : p[3]]; } return null; };
    const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1);
    const bgOf = (el) => { const st = []; for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) st.push(c); if (c && c[3] === 1) break; }
        let b = [255, 255, 255, 1]; for (let i = st.length - 1; i >= 0; i--) b = over(st[i], b); return b; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const fg = (el) => over(rgb(getComputedStyle(el).color), bgOf(el));
    const settle = () => new Promise((r) => setTimeout(r, 30));
    const host = document.getElementById('host');
    const active = () => { const a = document.activeElement; return { tag: a ? a.tagName : null, text: a ? a.textContent.trim().slice(0, 40) : '', inCard: host.contains(a), inBox: !!(a && a.closest && a.closest('.ovu-offer')) }; };
    const follow = async () => {
        const m = OVUser.card(host, { username: 'Example', fetchImpl, token: () => 'tok_viewer' });
        await m.ready; await settle();
        [...host.querySelectorAll('.ovu-more button')].find((b) => b.textContent === 'Follow').click();
        await settle(); await m.ready; await m.offer; await settle();
        return { m, box: host.querySelector('.ovu-offer') };
    };
    const out = {};
    // Contrast, on every theme
    {
        const { m, box } = await follow();
        if (!box) return { error: 'no offer after a Follow' };
        const [later, on] = box.querySelectorAll('button'), p = box.querySelector('p'), html = document.documentElement;
        const ring = () => { on.focus(); const c = rgb(getComputedStyle(on).outlineColor); return ratio(over(c, bgOf(box)), bgOf(box)); };
        out.contrast = ${JSON.stringify(THEMES.concat(BARE))}.map((t) => { html.setAttribute('style', t.style);
            return { slug: t.slug, main: ratio(fg(on), bgOf(on)), quiet: ratio(fg(later), bgOf(later)), text: ratio(fg(p), bgOf(p)), ring: ring() }; });
        html.setAttribute('style', ${JSON.stringify(styleOf(vibe))});
        m.destroy();
    }
    // Turn on alerts, pressed from the keyboard's focus, succeeds
    {
        following = false; window.failWith = null;
        const { m, box } = await follow();
        const on = box.querySelectorAll('button')[1]; on.focus(); on.click(); await settle();
        out.success = { active: active(), text: box.querySelector('p').textContent, live: box.querySelector('p').getAttribute('aria-live') };
        m.destroy();
    }
    // It fails, then Close
    {
        following = false; window.failWith = 'Notifications are blocked for this site in your browser settings';
        const { m, box } = await follow();
        const on = box.querySelectorAll('button')[1]; on.focus(); on.click(); await settle();
        out.failure = { active: active(), text: box.querySelector('p').textContent };
        document.activeElement.click(); await settle();
        out.close = { active: active(), gone: !host.querySelector('.ovu-offer') };
        localStorage.removeItem('ov_live_alerts_declined_at');
        m.destroy();
    }
    // Not now
    {
        following = false; window.failWith = null;
        const { m, box } = await follow();
        const later = box.querySelector('button'); later.focus(); later.click(); await settle();
        out.notNow = { active: active(), gone: !host.querySelector('.ovu-offer') };
        localStorage.removeItem('ov_live_alerts_declined_at');
        m.destroy();
    }
    // Focus elsewhere on the page is never taken: the person pressed with the mouse, then moved on before the answer.
    {
        following = false; window.failWith = null;
        let release; window.OpenVibeNotifications.enablePush = () => new Promise((r) => { release = r; });
        const { m, box } = await follow();
        const on = box.querySelectorAll('button')[1]; on.focus(); on.click(); await settle();
        document.getElementById('outside').focus(); release(true); await settle();
        out.elsewhere = { active: active(), text: box.querySelector('p').textContent };
        m.destroy();
    }
    return out;
})().then(JSON.stringify)`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-user-offer-'));
    const browser = await h.launch({ tmpDir: tmp });
    try {
        const ctx = await browser.newContext();
        const pg = await h.openPage(browser, ctx, { width: 1280, height: 900 });
        await pg.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 10000 });
        const r = JSON.parse(await pg.evaluate(RUN, 30000));
        assert.ok(!r.error, r.error);
        assert.equal(r.contrast.length, THEMES.length + BARE.length, 'every theme measured');
        assert.ok(THEMES.length >= 40, `the built-in themes (${THEMES.length})`);
        for (const c of r.contrast) {
            assert.ok(c.main >= 4.5, `${c.slug}: "Turn on alerts" reads at 4.5:1 or better (${c.main.toFixed(2)})`);
            if (BARE.some((x) => x.slug === c.slug)) continue;   // the button's own pair; the rest of the card follows the page
            assert.ok(c.quiet >= 4.5, `${c.slug}: "Not now" reads at 4.5:1 or better on the box (${c.quiet.toFixed(2)})`);
            assert.ok(c.text >= 4.5, `${c.slug}: the question reads at 4.5:1 or better on the box (${c.text.toFixed(2)})`);
            assert.ok(c.ring >= 3, `${c.slug}: the focus ring reads at 3:1 or better against the box (${c.ring.toFixed(2)})`);
        }
        assert.ok(r.success.text.startsWith('Alerts are on for this device'), r.success.text);
        assert.equal(r.success.live, 'polite', 'the answer is read out where it appears');
        assert.ok(r.success.active.inBox, `after "Turn on alerts" succeeds, focus is on the answer, not ${r.success.active.tag}`);
        assert.ok(r.failure.text.includes('blocked'), r.failure.text);
        assert.ok(r.failure.active.inBox && r.failure.active.tag === 'BUTTON' && r.failure.active.text === 'Close', `after a failure, focus is on Close (${JSON.stringify(r.failure.active)})`);
        assert.ok(r.close.gone && r.close.active.inCard, `after Close, focus stays in the card (${JSON.stringify(r.close.active)})`);
        assert.ok(r.notNow.gone && r.notNow.active.inCard && r.notNow.active.tag === 'BUTTON', `after Not now, focus is on the card's actions (${JSON.stringify(r.notNow.active)})`);
        assert.ok(r.elsewhere.text.startsWith('Alerts are on'), r.elsewhere.text);
        assert.equal(r.elsewhere.active.text, 'Outside', 'focus the person moved elsewhere is left there');
        console.log(`ov-user-alerts-offer-chrome: the offer reads at 4.5:1 on ${THEMES.length} themes and without tokens; focus stays in the card after each answer`);
    } finally { await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exit(1); });
