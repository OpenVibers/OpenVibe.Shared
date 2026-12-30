'use strict';
// agent-session.js in a real headless Chrome: an image attachment marked busy: true (its media host refused for now,
// for one a private Media proxy at its request limit) is a calm "Picture loading" spot instead of a skipped tile. The
// spot fetches nothing, is not a button, keeps the thumbnail's size, follows the page's theme tokens, and a later
// result of the same step with that URL ready puts the picture in its place. At 390 and 1280 px, nothing sideways.
// Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('agent-session-busy-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}
const ROOT = path.join(__dirname, '..');
const PIC = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="150"><rect width="240" height="150" fill="#4084d6"/></svg>';

// Light tokens on one page, the component's dark defaults on the other: the spot must follow whichever it is given.
const page = (light) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Busy</title><link rel="icon" href="data:,">
${light ? '<style>:root { --bg-tertiary: rgb(241, 245, 249); --text-muted: rgb(71, 85, 105); --text-primary: #0f172a; --border: #cbd5e1; } body { background: #fff; color: #0f172a; }</style>' : ''}</head>
<body style="margin:0;padding:0 16px"><div id="s"></div><script src="/agent-session.js"></script>
<script>window.v = OpenVibeAgentSession.mount(document.getElementById('s'), { title: 'Busy pictures', status: 'running' });</script></body></html>`;

const hits = new Map();
const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    hits.set(u, (hits.get(u) || 0) + 1);
    if (u === '/' || u === '/light') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u === '/light')); }
    if (u === '/agent-session.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'agent-session.js'))); }
    if (u === '/agent-session.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(ROOT, 'agent-session.css'))); }
    if (u === '/busy.svg' || u === '/later.svg' || u === '/twice.svg' || u === '/group.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(PIC); }
    res.writeHead(404); return res.end();
});
const busy = (url, name) => ({ url, name, mime: 'image/svg+xml', kind: 'image', role: 'output', busy: true });
const ready = (url, name) => ({ url, name, mime: 'image/svg+xml', kind: 'image', role: 'output' });
const wait = (p, ms) => p.evaluate(`new Promise((r) => setTimeout(r, ${ms})), 1`);

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-ovas-busy-'));
    const browser = await h.launch({ tmpDir });
    try {
        const context = await browser.newContext();
        for (const [width, route] of [[390, '/'], [1280, '/light']]) {
            hits.clear();
            const p = await h.openPage(browser, context, { width, height: 900 });
            await p.goto(base + route, { maxMs: 8000 });
            const push = (e) => p.evaluate(`window.v.push(${JSON.stringify(e)}), 1`);

            // A message's busy picture: a spot, not a skipped tile, and nothing is fetched for it.
            await push({ t: 'text', text: 'The screenshot is on its way.', attachments: [busy('/busy.svg', 'shot.png')] });
            await wait(p, 300);
            let v = await p.evaluate(`(() => { const m = [...document.querySelectorAll('.ovas-msg')].pop(); const t = m.querySelector('.ovas-att [data-kind="image"]');
                const r = t && t.getBoundingClientRect(); const spot = t && t.querySelector('.ovas-att-wait');
                return { there: !!t, hidden: t ? t.hidden : true, busy: t && t.classList.contains('is-busy'), tag: t && t.tagName,
                    aria: t && t.getAttribute('aria-busy'), label: t && t.getAttribute('aria-label'), imgs: t ? t.querySelectorAll('img').length : -1,
                    cap: t && t.querySelector('.ovas-att-cap').textContent, w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0,
                    bg: spot && getComputedStyle(spot).backgroundColor, color: spot && getComputedStyle(spot).color } })()`);
            assert.ok(v.there && !v.hidden, `${width}: a busy picture shows a spot instead of being skipped`);
            assert.ok(v.busy && v.aria === 'true', `${width}: the spot says it is loading`);
            assert.strictEqual(v.cap, 'Picture loading', `${width}: in plain words`);
            assert.ok(/^Picture loading: shot\.png/.test(v.label), `${width}: and names the picture to a screen reader (${v.label})`);
            assert.notStrictEqual(v.tag, 'BUTTON', `${width}: there is nothing to open yet, so it is not a button`);
            assert.strictEqual(v.imgs, 0, `${width}: no image is asked for`);
            assert.strictEqual(hits.get('/busy.svg') || 0, 0, `${width}: the busy host is not asked again`);
            assert.ok(v.w >= 136 && v.h >= 92, `${width}: the spot keeps the thumbnail's size (${v.w}×${v.h})`);
            if (route === '/light') {
                assert.strictEqual(v.bg, 'rgb(241, 245, 249)', 'light: the spot takes the page\'s tertiary background token');
                assert.strictEqual(v.color, 'rgb(71, 85, 105)', 'light: and its muted text token');
            }

            // A step's busy picture fills in when the step's result brings the same URL ready.
            await push({ t: 'tool', id: 'r1', name: 'Bash', input: { command: 'npm run shot' }, attachments: [busy('/later.svg', 'page.png')] });
            v = await p.evaluate(`(() => { const t = [...document.querySelectorAll('.ovas-group .ovas-att [data-kind="image"]')].pop();
                return { busy: !!(t && t.classList.contains('is-busy')), img: !!(t && t.querySelector('img')) } })()`);
            assert.ok(v.busy && !v.img, `${width}: a step's busy picture is a spot too`);
            assert.strictEqual(hits.get('/later.svg') || 0, 0, `${width}: and is not fetched`);
            await push({ t: 'tool_result', id: 'r1', ok: true, output: 'saved', attachments: [ready('/later.svg', 'page.png')] });
            v = await p.evaluate(`(() => { const ts = [...document.querySelectorAll('.ovas-group .ovas-att [data-kind="image"]')]; const t = ts.pop(); const img = t && t.querySelector('img');
                if (img) img.loading = 'eager';
                return { n: ts.length + 1, busy: !!(t && t.classList.contains('is-busy')), tag: t && t.tagName, src: img && img.getAttribute('src'), busyLeft: document.querySelectorAll('.ovas-group .is-busy').length } })()`);
            assert.ok(!v.busy && v.tag === 'BUTTON', `${width}: once ready the spot becomes the usual tile`);
            assert.strictEqual(v.src, '/later.svg', `${width}: showing the picture`);
            assert.strictEqual(v.busyLeft, 0, `${width}: and no busy spot is left beside it`);
            let fetched = false;
            for (let i = 0; i < 40 && !fetched; i++) { await wait(p, 50); fetched = (hits.get('/later.svg') || 0) > 0; }
            assert.ok(fetched, `${width}: the ready picture is fetched`);

            // A busy flag never wakes a non-image: a file marked busy stays the chip it was.
            await push({ t: 'text', text: 'Notes', attachments: [{ url: '/notes.md', name: 'notes.md', kind: 'text', role: 'wrote', busy: true }] });
            v = await p.evaluate(`(() => { const m = [...document.querySelectorAll('.ovas-msg')].pop(); return { chip: !!m.querySelector('button.ovas-att-chip'), busy: !!m.querySelector('.is-busy') } })()`);
            assert.ok(v.chip && !v.busy, `${width}: only an image becomes a loading spot`);

            // One line that lists the same picture busy and then ready: the ready copy wins, not the first one.
            await push({ t: 'text', text: 'Both copies', attachments: [busy('/twice.svg', 'twice.png'), ready('/twice.svg', 'twice.png')] });
            v = await p.evaluate(`(() => { const m = [...document.querySelectorAll('.ovas-msg')].pop(); const ts = m.querySelectorAll('.ovas-att [data-kind="image"]');
                const img = m.querySelector('.ovas-att img'); return { n: ts.length, busy: m.querySelectorAll('.is-busy').length, src: img && img.getAttribute('src') } })()`);
            assert.deepStrictEqual(v, { n: 1, busy: 0, src: '/twice.svg' }, `${width}: a ready copy in the same line puts the picture in the busy one's place`);

            // Two steps of one group, the first saw the picture busy and the second ready: the group's header shows it.
            await push({ t: 'tool', id: 'g1', name: 'Bash', input: { command: 'npm run shot -- a' }, attachments: [busy('/group.svg', 'group.png')] });
            await push({ t: 'tool', id: 'g2', name: 'Bash', input: { command: 'npm run shot -- b' }, attachments: [ready('/group.svg', 'group.png')] });
            v = await p.evaluate(`(() => { const g = [...document.querySelectorAll('details.ovas-group')].pop(); const slot = g.querySelector(':scope > summary > .ovas-att-slot');
                const img = slot.querySelector('img'); return { steps: g.querySelectorAll(':scope > ol > *').length, n: slot.querySelectorAll('[data-kind="image"]').length,
                    busy: slot.querySelectorAll('.is-busy').length, src: img && img.getAttribute('src') } })()`);
            assert.deepStrictEqual(v, { steps: 2, n: 1, busy: 0, src: '/group.svg' }, `${width}: a group's header shows the picture once a step of it has it ready`);

            const wide = await p.evaluate('document.documentElement.scrollWidth');
            assert.ok(wide <= width, `${width}: nothing scrolls sideways (${wide})`);
            await p.close();
        }
        console.log('agent-session-busy-chrome: a busy picture is a calm loading spot, then the picture');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((e) => { console.error(e && e.stack || e); process.exit(1); });
