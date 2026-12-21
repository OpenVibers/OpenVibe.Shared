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
// both names resolve (./connectors and ./ov-connectors), the script and its stylesheet
const exp = require(path.join(ROOT, 'package.json')).exports || {};
assert.strictEqual(exp['./ov-connectors'], './ov-connectors.js');
assert.strictEqual(exp['./connectors'], './ov-connectors.js');
assert.strictEqual(exp['./ov-connectors.css'], './ov-connectors.css');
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
        { id: 17, connector: 'kick', title: 'Long one', account: '@someone', state: { tone: 'busy', text: 'Connecting to the ingest server in Frankfurt after the third retry, still waiting for a keyframe from the encoder' }, on: true,
          chips: [{ text: 'A-very-long-chip-label-that-goes-on' }, { text: 'and another long chip' }], actions: [{ label: 'Edit', run: () => {} }] },
    ];
    const n = C.render(document.getElementById('list'), items, {
        add: { label: 'Add a platform', hint: 'and any RTMP or SRT address', connectors: ['twitch', 'youtube', 'kick', 'robotstreamer'], run: () => calls.push('add') },
        onToggle: (on, it) => { calls.push('toggle:' + it.id + ':' + on); if (it.id === 12) return Promise.reject(new Error('refused')); return Promise.resolve(); },
    });
    const ro = document.createElement('div'); ro.id = 'ro'; document.body.append(ro);
    ro.append(C.card({ id: 'ro1', connector: 'twitch', title: 'Read only', state: 'ready', on: true }));
    const panel = document.createElement('div'); panel.id = 'panel'; panel.style.cssText = 'height:120px;overflow:auto;border:1px solid #333';
    document.body.append(panel);
    C.render(panel, [{ id: 'p1', connector: 'youtube', title: 'In a panel', state: 'ready', on: true, actions: [{ label: 'Edit', run: () => {} }, { label: 'Remove', danger: true, run: () => {} }, { label: 'Third', run: () => {} }] }]);
    window.escSeen = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.escSeen++; });
    window.escCapture = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.escCapture++; }, true);
    const more = document.createElement('div'); more.id = 'more-host'; document.body.append(more);
    C.render(more, [
        { id: 'ten', connector: 'github', title: 'Ten actions', state: 'linked', actions: Array.from({ length: 10 }, (_, i) => ({ label: 'Action ' + (i + 1), run: () => {} })) },
        { id: 'longnote', connector: 'youtube', title: 'Long note', state: 'bad', on: true, note: { tone: 'bad', text: 'https://studio.youtube.com/' + 'x'.repeat(320), action: { label: 'Retry', run: () => {} } } },
    ], { onToggle: () => Promise.resolve() });
    for (let i = 0; i < 200 && !document.getElementById('ov-connectors-css')?.sheet; i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 450));
    return n;
})()`;

const MEASURE = `(() => {
    const cards = [...document.querySelectorAll('#list .ovcx-card')];
    const small = [...document.querySelectorAll('.ovcx-list *')].filter((e) => e.childNodes.length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()))
        .map((e) => [e.className || e.tagName, parseFloat(getComputedStyle(e).fontSize)]).filter(([, s]) => s < 12);
    const targets = [...document.querySelectorAll('.ovcx-switch, .ovcx-more, .ovcx-add, .ovcx-note-act')].map((b) => b.getBoundingClientRect()).filter((r) => r.width && (r.height < 36 || r.width < 36));
    const switches = [...document.querySelectorAll('.ovcx-switch, .ovcx-more')].map((b) => b.getBoundingClientRect().height);
    return {
        docW: document.documentElement.scrollWidth, vw: innerWidth, cw: document.documentElement.clientWidth, count: cards.length, wide: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map((e) => e.tagName + '.' + e.className + '@' + Math.round(e.getBoundingClientRect().right)),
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
        moreSize: (() => { const r = document.querySelector('.ovcx-more').getBoundingClientRect(); return [r.width, r.height]; })(),
        retryH: document.querySelector('.ovcx-note-act').getBoundingClientRect().height,
        longChipClear: (() => { const c = document.querySelector('[data-ovcx-id="17"]'); const side = c.querySelector('.ovcx-side').getBoundingClientRect(); return [...c.querySelectorAll('.ovcx-chip, .ovcx-st')].every((x) => x.getBoundingClientRect().right <= side.left + 0.5); })(),
        offName: (() => { const c = document.querySelector('[data-ovcx-id="16"]'); return getComputedStyle(c.querySelector('.ovcx-body')).opacity; })(),
        fallback: [getComputedStyle(document.querySelector('[data-ovcx-id="11"] .ovcx-mark i'), '::before').content, getComputedStyle(document.querySelector('.ovcx-more i'), '::before').content],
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
            assert.strictEqual(await p.evaluate(SETUP), 7, 'render returns the count of cards');
            const m = await p.evaluate(MEASURE);
            assert.ok(m.docW <= m.cw, `${width}: no sideways scroll (${m.docW} > ${m.cw}) ${JSON.stringify(m.wide)}`);
            assert.strictEqual(m.overflow, 0, `${width}: every card inside the screen`);
            assert.strictEqual(m.count, 7);
            assert.deepStrictEqual(m.names.slice(0, 2), ['Main channel', 'Kick'], 'the title, else the connector\'s name');
            assert.strictEqual(m.names[5], 'Somewhere new');
            assert.strictEqual(m.accts[0], '@OpenVibeLive', 'the account under the name');
            assert.deepStrictEqual(m.tones.slice(0, 6), ['ovcx-live', 'ovcx-off', 'ovcx-bad', 'ovcx-linked', 'ovcx-ready', 'ovcx-off'], 'a place whose switch is off says Off');
            assert.deepStrictEqual(m.brand.slice(0, 6), ['twitch', 'kick', 'youtube', 'github', 'robot', 'plug'], 'brand logos by slug, glyphs for the rest');
            assert.strictEqual(m.tint[0], '#9146ff', 'a connector\'s colour tints its card');
            assert.strictEqual(m.tint[3], '', 'a near-black brand (GitHub) takes the accent');
            assert.ok(!m.pwned && m.injected === 0 && m.names[2].includes('<img'), 'every field is text');
            assert.deepStrictEqual(m.small, [], `${width}: no text under 12 px: ${JSON.stringify(m.small)}`);
            assert.strictEqual(m.targets, 0, `${width}: no small targets`);
            assert.ok(m.minSide >= 43.5, `${width}: the switch and the ⋯ button are 44 px tall (${m.minSide})`);
            assert.strictEqual(m.anim, 'ovcx-in', 'cards enter');
            assert.ok(m.moreSize[0] >= 43.5 && m.moreSize[1] >= 43.5 && m.retryH >= 43.5, `${width}: More and Retry are 44 px (${m.moreSize}, ${m.retryH})`);
            assert.ok(m.longChipClear, `${width}: a long status and long chips stay clear of the switch and the menu button`);
            assert.strictEqual(m.offName, '1', `${width}: an off card's words are not dimmed (contrast)`);
            assert.deepStrictEqual(m.fallback, ['"T"', '"⋯"'], `${width}: without the glyph runtime the mark shows its initial and More shows ⋯`);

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
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
                    const second = document.activeElement.textContent;
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                    const closed = menu.hidden && document.activeElement === more;
                    more.click(); await new Promise((r) => setTimeout(r, 30));
                    menu.querySelectorAll('button')[1].click();
                    return { open, inside, first, second, closed, after: menu.hidden, calls: calls.slice(-1) };
                })()`);
                assert.ok(menu.open && menu.inside, 'the ⋯ menu opens inside the screen');
                assert.deepStrictEqual([menu.first, menu.second], ['Edit', 'Remove'], 'focus starts on the first item, the arrow moves it');
                assert.ok(menu.closed, 'Escape closes it and gives focus back');
                assert.ok(menu.after && menu.calls[0] === 'remove:11', 'an item runs with its place and closes the menu');

                const keys = await p.evaluate(`(async () => {
                    const tick = () => new Promise((r) => setTimeout(r, 30));
                    const more = document.querySelector('[data-ovcx-id="11"] .ovcx-more');
                    const menu = document.querySelector('[data-ovcx-id="11"] .ovcx-menu');
                    const key = (k) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
                    more.click(); await tick();
                    key('Escape'); await tick();
                    const escape = { closed: menu.hidden, focusBack: document.activeElement === more, parentSaw: window.escSeen };
                    more.click(); await tick();
                    key('Tab'); await tick();
                    const tab = menu.hidden;
                    document.querySelector('#ro .ovcx-switch').focus();
                    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
                    const arrowsOutside = document.activeElement === document.querySelector('#ro .ovcx-switch');
                    more.click(); await tick();
                    menu.querySelectorAll('button')[0].click(); await tick();
                    const afterPick = document.activeElement === more;
                    // the switch keeps focus through a refused and an accepted change
                    const sw12 = document.querySelector('[data-ovcx-id="12"] .ovcx-switch'); sw12.focus(); sw12.click(); await tick(); await tick();
                    const keptRefused = document.activeElement === sw12;
                    const sw15 = document.querySelector('[data-ovcx-id="15"] .ovcx-switch'); sw15.focus(); sw15.click(); await tick();
                    const keptOk = document.activeElement === sw15;
                    // no onToggle: shows the state, does not pretend to change it
                    const ro = document.querySelector('#ro .ovcx-switch'); ro.click(); await tick();
                    const readOnly = ro.getAttribute('aria-checked') === 'true' && ro.getAttribute('aria-disabled') === 'true';
                    // in a scrolling panel the menu is not clipped
                    const pmenu = document.querySelector('#panel .ovcx-menu'); const pm = document.querySelector('#panel .ovcx-more'); document.getElementById('panel').scrollIntoView({ block: 'start' }); await tick(); pm.click(); await tick();
                    const pr = pmenu.getBoundingClientRect();
                    const panelR = document.getElementById('panel').getBoundingClientRect();
                    const third = pmenu.querySelectorAll('button')[2];
                    const hit = document.elementFromPoint(third.getBoundingClientRect().left + 10, third.getBoundingClientRect().top + 10);
                    return { dbg: JSON.stringify({ pr: [pr.top, pr.bottom, pr.left, pr.right], panel: [panelR.top, panelR.bottom], btn: [pm.getBoundingClientRect().top, pm.getBoundingClientRect().bottom], vh: innerHeight, cardT: getComputedStyle(pm.closest('.ovcx-card')).transform, cardAnim: getComputedStyle(pm.closest('.ovcx-card')).animationName, hit: hit ? hit.tagName + '.' + hit.className : null }), escape, tab, arrowsOutside, afterPick, keptRefused, keptOk, readOnly, fixed: getComputedStyle(pmenu).position, outside: pr.bottom > panelR.bottom, thirdReachable: third.contains(hit) };
                })()`);
                assert.ok(keys.escape.closed && keys.escape.focusBack, 'Escape closes the menu and gives focus back to its button');
                assert.strictEqual(keys.escape.parentSaw, 0, 'Escape stops at the menu (a dialog around it stays open)');
                assert.ok(keys.tab, 'Tab out of the menu closes it');
                assert.ok(keys.arrowsOutside, 'arrows outside the menu are left alone');
                assert.ok(keys.afterPick, 'picking an item gives focus back to the menu button, not the page');
                assert.ok(keys.keptRefused && keys.keptOk, 'the switch keeps focus through a refused and an accepted change');
                assert.ok(keys.readOnly, 'without onToggle the switch shows its state and does not change');
                assert.ok(keys.fixed === 'fixed' && keys.thirdReachable, `a menu in a scrolling panel is not clipped (${JSON.stringify(keys)})`);
                const note = await p.evaluate(`(() => { document.querySelector('[data-ovcx-id="13"] .ovcx-note-act').click(); document.querySelector('.ovcx-add').click(); return calls.slice(-2); })()`);
                assert.deepStrictEqual(note, ['retry:13', 'add'], 'the note\'s action and the add tile call back');
                const r2 = await p.evaluate(`(async () => {
                    const tick = () => new Promise((r) => setTimeout(r, 40));
                    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                    const out = {};
                    // Tab and Shift+Tab from the menu move on from its button, as if the menu were beside it
                    const card11 = document.querySelector('#list [data-ovcx-id="11"]');
                    const more11 = card11.querySelector('.ovcx-more');
                    more11.click(); await tick();
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
                    await tick();
                    const all = [...document.querySelectorAll('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])')].filter((e) => e.getClientRects().length);
                    out.tabNext = document.activeElement === all[all.indexOf(more11) + 1];
                    more11.click(); await tick();
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
                    await tick();
                    out.tabPrev = document.activeElement === card11.querySelector('.ovcx-switch');
                    // Escape: a dialog listening in the capture phase never sees the menu's Escape
                    more11.click(); await tick();
                    const before = window.escCapture;
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                    await tick();
                    out.escCapture = window.escCapture - before;
                    // a redraw keeps the focus on the same control of the same card
                    card11.querySelector('.ovcx-switch').focus();
                    window.OVConnectors.render(document.getElementById('list'), [{ id: 11, connector: 'twitch', title: 'Main channel', state: 'live', on: true }], { onToggle: () => Promise.resolve() });
                    out.redrawFocus = document.activeElement && document.activeElement.classList.contains('ovcx-switch') && document.activeElement.closest('[data-ovcx-id="11"]') !== null;
                    // the trigger removed: its menu goes with it
                    const ten = document.querySelector('#more-host [data-ovcx-id="ten"]');
                    const tenMenu = ten.querySelector('.ovcx-menu');
                    ten.scrollIntoView({ block: 'end' }); await tick();
                    ten.querySelector('.ovcx-more').click(); await tick();
                    const mr = tenMenu.getBoundingClientRect();
                    out.tenInside = mr.top >= 0 && mr.bottom <= innerHeight + 1;
                    out.tenScrolls = tenMenu.scrollHeight > tenMenu.clientHeight || mr.bottom <= innerHeight + 1;
                    ten.remove(); await frame();
                    out.menuGone = !tenMenu.isConnected || tenMenu.hidden;
                    // the switch: a fixed name, and an Off place turned on says On
                    const c16 = document.querySelector('#ro .ovcx-card') && null;
                    const off = window.OVConnectors.card({ id: 'offcard', connector: 'kick', title: 'Off place', state: 'off', on: false }, { onToggle: () => Promise.resolve() });
                    document.body.append(off);
                    const sw = off.querySelector('.ovcx-switch');
                    const name0 = sw.getAttribute('aria-label');
                    sw.click(); await tick();
                    out.nameStable = name0 === 'Off place' && sw.getAttribute('aria-label') === 'Off place';
                    out.saysOn = off.querySelector('.ovcx-st-text').textContent === 'On' && off.classList.contains('ovcx-ready') && !off.classList.contains('ovcx-off');
                    sw.click(); await tick();
                    out.saysOff = off.querySelector('.ovcx-st-text').textContent === 'Off' && off.classList.contains('ovcx-off');
                    // a long unbroken note stays inside the card and the screen
                    const ln = document.querySelector('#more-host [data-ovcx-id="longnote"]');
                    out.noteInside = ln.querySelector('.ovcx-note').getBoundingClientRect().right <= ln.getBoundingClientRect().right + 0.5 && ln.getBoundingClientRect().right <= innerWidth;
                    return out;
                })()`);
                assert.ok(r2.tabNext && r2.tabPrev, `Tab and Shift+Tab move on from the menu's button (${JSON.stringify(r2)})`);
                assert.strictEqual(r2.escCapture, 0, 'a capturing dialog never sees the menu\'s Escape');
                assert.ok(r2.redrawFocus, 'a redraw keeps the focus on the same switch');
                assert.ok(r2.tenInside, 'a ten-item menu stays inside the screen');
                assert.ok(r2.menuGone, 'removing the trigger takes its menu away');
                assert.ok(r2.nameStable, 'the switch keeps its name; aria-checked says on or off');
                assert.ok(r2.saysOn && r2.saysOff, 'turning an Off place on says On, and off again says Off');
                assert.ok(r2.noteInside, 'a long unbroken note wraps inside the card');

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
