'use strict';
const serveCss = require('./helpers/serve-css');
// OVConnectors (12-20; the owner on Live's Restreams list: "show user name, live below … redesign, ugly, skinny", then
// "a standardized system and layout for … third-party accounts or connectors … modular and universal"): one card per
// linked place with its mark, name, account and state; the switch calls back and goes back when the call fails; the
// ⋯ menu opens, moves with the arrows, closes on Escape and runs its action; every field is text; a near-black brand
// takes the accent; nothing spills past a 390 px phone, targets are 44 px, type is 12 px or more; motion Off has no
// entrance. Real headless Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('connectors-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const page = (motion) => `<!doctype html><html lang="en" data-theme-mode="dark"${motion ? ` data-ov-motion="${motion}"` : ''}><head><meta charset="utf-8"><title>Connectors</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>:root{--bg-primary:#0b0f19;--bg-secondary:#131c2e;--bg-tertiary:#182238;--bg-card:#131c2e;--text-primary:#e6edf7;--text-secondary:#96a7c2;--border:#26344d;--accent:#2dd4bf}</style></head>
<body style="margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font:14px system-ui"><div id="list"></div>
<script src="/ov-connectors.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/' || u.pathname === '/off') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.pathname === '/off' ? 'off' : '')); }
    if (u.pathname === '/ov-connectors.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-connectors.js'))); }
    res.writeHead(404); return res.end();
});

const SETUP = `(async () => {
    const C = window.OVConnectors;
    window.calls = [];
    const items = [
        { id: 11, connector: 'twitch', title: 'Main channel', account: '@OpenVibeLive', state: { tone: 'live', text: 'Live · 1h 12m · 40 watching' }, on: true,
          chips: [{ text: 'Chat', glyph: 'chat', title: 'Chat comes into your chat' }, { text: '1080p' }],
          actions: [{ label: 'Edit', glyph: 'pencil', run: (it) => calls.push('edit:' + it.id) }, { label: 'Remove', glyph: 'trash', danger: true, run: (it) => calls.push('remove:' + it.id) }] },
        { id: 12, connector: 'kick', account: 'Kick · key ••••IC2A', state: 'ready', on: false, actions: [{ label: 'Edit', run: () => {} }] },
        { id: 13, connector: 'youtube', title: 'A <img src=x onerror="window.pwned=1"> name', account: '@<b>someone</b>', state: { tone: 'bad', text: 'Needs a look' }, on: true,
          note: { tone: 'bad', text: 'YouTube has not enabled live streaming on this channel yet.', action: { label: 'Retry', run: (it) => calls.push('retry:' + it.id) } } },
        { id: 14, connector: 'github', account: '@openvibers', state: 'linked' },
        { id: 15, connector: 'robotstreamer', title: 'IRL (E-Biking)', account: '@Goosely · RobotStreamer', state: 'ready', on: true },
        { id: 16, connector: 'some-new-place', title: 'Somewhere new', state: 'off', on: false },
    ];
    const n = C.render(document.getElementById('list'), items, {
        add: { label: 'Add a platform', hint: 'and any RTMP or SRT address', connectors: ['twitch', 'youtube', 'kick', 'robotstreamer'], run: () => calls.push('add') },
        onToggle: (on, it) => { calls.push('toggle:' + it.id + ':' + on); if (it.id === 12) return Promise.reject(new Error('refused')); return Promise.resolve(); },
    });
    for (let i = 0; i < 200 && !document.getElementById('ov-connectors-css')?.sheet; i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 450));
    return n;
})()`;

const MEASURE = `(() => {
    const cards = [...document.querySelectorAll('.ovcx-card')];
    const small = [...document.querySelectorAll('.ovcx-list *')].filter((e) => e.childNodes.length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))
        .map((e) => [e.className || e.tagName, parseFloat(getComputedStyle(e).fontSize)]).filter(([, s]) => s < 12);
    const targets = [...document.querySelectorAll('.ovcx-switch, .ovcx-more, .ovcx-add, .ovcx-note-act')].map((b) => b.getBoundingClientRect()).filter((r) => r.width && (r.height < 36 || r.width < 36));
    const switches = [...document.querySelectorAll('.ovcx-switch, .ovcx-more')].map((b) => b.getBoundingClientRect().height);
    return {
        docW: document.documentElement.scrollWidth, vw: innerWidth, count: cards.length,
        names: cards.map((c) => c.querySelector('.ovcx-name').textContent),
        accts: cards.map((c) => (c.querySelector('.ovcx-acct') || {}).textContent || ''),
        tones: cards.map((c) => [...c.classList].find((k) => /^ovcx-(live|busy|bad|off|ready|linked)$/.test(k))),
        tint: cards.map((c) => c.style.getPropertyValue('--ovcx-c')),
        brand: cards.map((c) => { const i = c.querySelector('.ovcx-mark [data-ov-brand], .ovcx-mark [data-ov-icon], .ovcx-mark .ovcx-initial'); return i ? (i.dataset.ovBrand || i.dataset.ovIcon || 'initial:' + i.textContent) : null; }),
        overflow: cards.filter((c) => c.getBoundingClientRect().right > innerWidth + 0.5).length,
        small, targets: targets.length, minSide: Math.min(...switches),
        anim: getComputedStyle(cards[0]).animationName,
        injected: document.querySelectorAll('.ovcx-list img, .ovcx-list b:not(.ovcx-initial):not(.ovcx-add-text > b)').length, pwned: !!window.pwned,
        sw12: document.querySelector('[data-ovcx-id="12"] .ovcx-switch').getAttribute('aria-checked'),
    };
})()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-connectors-')) });
    try {
        for (const width of [390, 1280]) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            await p.goto(`${base}/`, { maxMs: 6000 });
            assert.strictEqual(await p.evaluate(SETUP), 6, 'render returns the count of cards');
            const m = await p.evaluate(MEASURE);
            assert.strictEqual(m.docW, m.vw, `${width}: no sideways scroll`);
            assert.strictEqual(m.overflow, 0, `${width}: every card inside the screen`);
            assert.strictEqual(m.count, 6);
            assert.deepStrictEqual(m.names.slice(0, 2), ['Main channel', 'Kick'], 'the title, else the connector\'s name');
            assert.strictEqual(m.names[5], 'Somewhere new');
            assert.strictEqual(m.accts[0], '@OpenVibeLive', 'the account under the name');
            assert.deepStrictEqual(m.tones, ['ovcx-live', 'ovcx-ready', 'ovcx-bad', 'ovcx-linked', 'ovcx-ready', 'ovcx-off']);
            assert.deepStrictEqual(m.brand, ['twitch', 'kick', 'youtube', 'github', 'robot', 'plug'], 'brand logos by slug, glyphs for the rest');
            assert.strictEqual(m.tint[0], '#9146ff', 'a connector\'s colour tints its card');
            assert.strictEqual(m.tint[3], '', 'a near-black brand (GitHub) takes the accent');
            assert.ok(!m.pwned && m.injected === 0 && m.names[2].includes('<img'), 'every field is text');
            assert.deepStrictEqual(m.small, [], `${width}: no text under 12 px: ${JSON.stringify(m.small)}`);
            assert.strictEqual(m.targets, 0, `${width}: no small targets`);
            assert.ok(m.minSide >= 44, `${width}: the switch and the ⋯ button are 44 px tall (${m.minSide})`);
            assert.strictEqual(m.anim, 'ovcx-in', 'cards enter');

            if (width === 390) {
                // the switch: on → calls back; a refused call puts it back
                await p.evaluate(`document.querySelector('[data-ovcx-id="11"] .ovcx-switch').click()`);
                await p.evaluate(`document.querySelector('[data-ovcx-id="12"] .ovcx-switch').click()`);
                await h.eventually(async () => assert.strictEqual(await p.evaluate(`document.querySelector('[data-ovcx-id="12"] .ovcx-switch').getAttribute('aria-checked')`), 'false'), { timeout: 2000 });
                const sw = await p.evaluate(`({ a: document.querySelector('[data-ovcx-id="11"] .ovcx-switch').getAttribute('aria-checked'), off: document.querySelector('[data-ovcx-id="11"]').classList.contains('is-off'), calls: calls.slice() })`);
                assert.strictEqual(sw.a, 'false', 'the switch turns off');
                assert.ok(sw.off, 'an off card dims');
                assert.deepStrictEqual(sw.calls, ['toggle:11:false', 'toggle:12:true'], 'each switch calls back once');

                // the menu: opens, arrows move, Escape closes, an action runs and closes it
                const menu = await p.evaluate(`(async () => {
                    const more = document.querySelector('[data-ovcx-id="11"] .ovcx-more');
                    const menu = document.querySelector('[data-ovcx-id="11"] .ovcx-menu');
                    more.click(); await new Promise((r) => setTimeout(r, 30));
                    const open = !menu.hidden && more.getAttribute('aria-expanded') === 'true';
                    const r = menu.getBoundingClientRect();
                    const inside = r.right <= innerWidth && r.left >= 0;
                    const first = document.activeElement.textContent;
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
                    const second = document.activeElement.textContent;
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                    const closed = menu.hidden && document.activeElement === more;
                    more.click(); await new Promise((r) => setTimeout(r, 30));
                    menu.querySelectorAll('button')[1].click();
                    return { open, inside, first, second, closed, after: menu.hidden, calls: calls.slice(-1) };
                })()`);
                assert.ok(menu.open && menu.inside, 'the ⋯ menu opens inside the screen');
                assert.deepStrictEqual([menu.first, menu.second], ['Edit', 'Remove'], 'focus starts on the first item, the arrow moves it');
                assert.ok(menu.closed, 'Escape closes it and gives focus back');
                assert.ok(menu.after && menu.calls[0] === 'remove:11', 'an item runs with its place and closes the menu');

                const note = await p.evaluate(`(() => { document.querySelector('[data-ovcx-id="13"] .ovcx-note-act').click(); document.querySelector('.ovcx-add').click(); return calls.slice(-2); })()`);
                assert.deepStrictEqual(note, ['retry:13', 'add'], 'the note\'s action and the add tile call back');
            }
            await p.close();
        }
        // motion Off: no entrance
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await p.goto(`${base}/off`, { maxMs: 6000 });
        await p.evaluate(SETUP);
        assert.strictEqual(await p.evaluate(`getComputedStyle(document.querySelector('.ovcx-card')).animationName`), 'none', 'motion Off: no entrance');
        await p.close();
        console.log('connectors-chrome: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
