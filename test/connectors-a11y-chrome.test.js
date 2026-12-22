'use strict';
const serveCss = require('./helpers/serve-css');
// OVConnectors, the 12-21 review: real keys and a real pointer in headless Chrome.
//   (1) the ⋯ menu works inside a native modal dialog and a Kit sheet (not inert, not clipped, Escape stops at it); a
//       redraw of its own list opens it again on the same item, another list's redraw leaves it alone; Tab and
//       Shift+Tab move on from its button the browser's way (never onto tabindex -1, hidden or inert controls); hiding,
//       making inert or removing the trigger, or closing its dialog, closes it.
//   (2) a redraw while a switch's call is out keeps the asked-for state busy (no second write) and shows the answer.
//   (3) ten actions at 390×430 stay inside the screen and every one is reachable.
//   (4) Paper and Vibe at 390 and 1280: the bad state's words are 4.5:1 on the card (under its brand tint), the
//       switch's edge 3:1 on the card and its knob 3:1 on its track, on and off, for every registered connector.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('connectors-a11y-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const page = () => `<!doctype html><html lang="en" data-theme-mode="dark"><head><meta charset="utf-8"><title>Connectors</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<script src="/shared/theme-loader.js"></script><link rel="stylesheet" href="/shared/kit.css"></head>
<body style="margin:0;padding:16px;background:var(--bg-primary);color:var(--text-primary);font:14px system-ui">
<button id="t-prev">Before</button>
<button id="neg1" tabindex="-1">Not in the Tab order</button>
<span style="visibility:hidden"><button id="vh">Invisible</button></span>
<div id="tabhost"></div>
<button id="neg2" tabindex="-1">Not in the Tab order</button>
<a href="#x" id="neg3" tabindex="-1">Not in the Tab order</a>
<span style="visibility:hidden"><button id="vh2">Invisible</button></span>
<div inert><button id="inert-b">Inert</button></div>
<button id="t-next">After</button>
<div id="l1"></div><div id="l2"></div>
<dialog id="native"><p>A native dialog</p><div id="nhost"></div><button id="n-after">After in the dialog</button></dialog>
<button id="kit-open" data-ovk-sheet="#kit">Open the sheet</button>
<dialog class="ovk-sheet" id="kit" aria-labelledby="kit-t"><div class="ovk-sheet-head"><h2 id="kit-t">Kit</h2><button type="button" data-ovk-close aria-label="Close">×</button></div><div class="ovk-sheet-body"><div id="khost"></div></div></dialog>
<div id="theme"></div>
<div style="height:1200px"></div><div id="tall"></div>
<script src="/shared/kit-web.js"></script><script src="/shared/ov-connectors.js"></script></body></html>`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([a-z0-9-]+\.(?:js|woff2))$/.exec(u.pathname);
    if (m) {
        if (!fs.existsSync(path.join(ROOT, m[1]))) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.js') ? 'application/javascript' : 'application/octet-stream' }); return res.end(fs.readFileSync(path.join(ROOT, m[1])));
    }
    if (u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page()); }
    res.writeHead(404); return res.end();
});

const KEYS = { Tab: 9, Escape: 27, ArrowDown: 40, End: 35 };
async function press(p, key, shift) {
    const base = { key, code: key, windowsVirtualKeyCode: KEYS[key], nativeVirtualKeyCode: KEYS[key], modifiers: shift ? 8 : 0 };
    await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
/** A real pointer press and release at the centre of the element `expr` names. */
async function tap(p, expr) {
    const at = await p.evaluate(`(() => { const e = ${expr}; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
        await p.send('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, pointerType: 'mouse' });
    }
}
const frames = (p) => p.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))))');
const ACTS = (tag) => `[{ label: 'Edit', run: (it) => calls.push('${tag}:Edit:' + it.id) }, { label: 'Rename', run: (it) => calls.push('${tag}:Rename:' + it.id) }, { label: 'Remove', danger: true, run: (it) => calls.push('${tag}:Remove:' + it.id) }]`;
const SETUP = `(async () => {
    window.calls = [];
    // the menu of a card: in it, or (an open menu that lives elsewhere while open) the one on screen
    window.menuOf = (scope) => document.querySelector(scope + ' .ovcx-menu') || (document.querySelector(scope + ' .ovcx-more[aria-expanded="true"]') ? document.querySelector('.ovcx-menu:not([hidden])') : null);
    const C = window.OVConnectors;
    C.render(document.getElementById('tabhost'), [{ id: 'tab', connector: 'github', title: 'Tab card', state: 'linked', actions: ${ACTS('tab')} }]);
    window.L1 = [{ id: 1, connector: 'twitch', title: 'First', state: 'ready', on: true, actions: ${ACTS('l1')} }, { id: 2, connector: 'kick', title: 'Second', state: 'ready' }];
    for (let i = 0; i < 200 && !document.getElementById('ov-connectors-css')?.sheet; i++) await new Promise((r) => setTimeout(r, 25));
    return !!window.OpenVibeKitWeb;
})()`;
const open = (scope) => `(() => { const m = menuOf('${scope}'); const b = document.querySelector('${scope} .ovcx-more'); return { open: !!m && !m.hidden && b.getAttribute('aria-expanded') === 'true', focus: document.activeElement && document.activeElement.textContent, inMenu: !!m && m.contains(document.activeElement) }; })()`;

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-connectors-a11y-')) });
    try {
        // each part on its own page, every failing part reported
        const failed = [];
        const section = async (name, size, query, fn) => {
            const p = await h.openPage(browser, await browser.newContext(), size);
            try {
                await p.goto(`${base}/${query}`, { maxMs: 6000 });
                assert.ok(await p.evaluate(SETUP), 'the Kit runtime is on the page');
                await fn(p);
                console.log('  ok   ' + name);
            } catch (e) {
                failed.push(name + ': ' + String(e && e.message || e).split('\n')[0]);
                console.log('  FAIL ' + name + ': ' + String(e && e.message || e).split('\n')[0]);
            } finally { await p.close(); }
        };
        const PHONE = { width: 390, height: 844 };

        await section('(1) Tab and Shift+Tab', PHONE, '', async (p) => {
            let st;
            // Tab and Shift+Tab from the menu: the browser's own order from the menu's button
            await tap(p, `document.querySelector('#tabhost .ovcx-more')`);
            assert.ok((await p.evaluate(open('#tabhost'))).inMenu, 'the menu opens with focus on its first item');
            await press(p, 'Tab');
            assert.deepStrictEqual(await p.evaluate(`[document.activeElement.id, menuOf('#tabhost').hidden]`), ['t-next', true],
                'Tab from the menu closes it and lands on the next control in the Tab order (not tabindex -1, invisible or inert ones)');
            await tap(p, `document.querySelector('#tabhost .ovcx-more')`);
            await press(p, 'Tab', true);
            assert.deepStrictEqual(await p.evaluate(`[document.activeElement.id, menuOf('#tabhost').hidden]`), ['t-prev', true],
                'Shift+Tab from the menu lands on the control before its button in the Tab order');

        });
        await section('(1) a native modal dialog', PHONE, '', async (p) => {
            let st;
            // a native modal dialog: the menu is live inside it, Escape stops at it, Tab stays in the dialog
            await p.evaluate(`(() => { document.getElementById('native').showModal(); OVConnectors.render(document.getElementById('nhost'), [{ id: 'n1', connector: 'twitch', title: 'In a dialog', state: 'ready', actions: ${ACTS('native')} }]); })()`);
            await tap(p, `document.querySelector('#nhost .ovcx-more')`);
            st = await p.evaluate(open('#nhost'));
            assert.ok(st.open && st.inMenu && st.focus === 'Edit', `in a native dialog the menu opens with focus on its first item (${JSON.stringify(st)})`);
            await press(p, 'ArrowDown');
            assert.strictEqual(await p.evaluate('document.activeElement.textContent'), 'Rename', 'the arrows move inside a native dialog');
            await tap(p, `menuOf('#nhost').querySelectorAll('button')[2]`);
            assert.deepStrictEqual(await p.evaluate(`[calls.slice(-1)[0], document.getElementById('native').open]`), ['native:Remove:n1', true], 'a real tap on an item runs it inside a native dialog');
            await tap(p, `document.querySelector('#nhost .ovcx-more')`);
            await press(p, 'Escape');
            assert.deepStrictEqual(await p.evaluate(`[menuOf('#nhost').hidden, document.getElementById('native').open, document.activeElement === document.querySelector('#nhost .ovcx-more')]`), [true, true, true],
                'Escape closes the menu, not the native dialog, and gives focus back to its button');
            await tap(p, `document.querySelector('#nhost .ovcx-more')`);
            await press(p, 'Tab');
            assert.strictEqual(await p.evaluate('document.activeElement.id'), 'n-after', 'Tab from the menu in a dialog moves on inside the dialog');
            await tap(p, `document.querySelector('#nhost .ovcx-more')`);
            await p.evaluate(`document.getElementById('native').close()`);
            await frames(p);
            assert.ok(!(await p.evaluate(open('#nhost'))).open, 'closing the dialog closes its menu');

        });
        await section('(1) a Kit sheet', PHONE, '', async (p) => {
            let st;
            // a Kit sheet (overflow hidden, a backdrop filter): the menu is above it and reachable, Escape stops at it
            await tap(p, `document.getElementById('kit-open')`);
            assert.ok(await p.evaluate(`document.getElementById('kit').open`), 'the Kit sheet opens');
            await p.evaluate(`OVConnectors.render(document.getElementById('khost'), [{ id: 'k1', connector: 'youtube', title: 'In a sheet', state: 'ready', actions: ${ACTS('kit')} }])`);
            await tap(p, `document.querySelector('#khost .ovcx-more')`);
            st = await p.evaluate(open('#khost'));
            assert.ok(st.open && st.inMenu, `in a Kit sheet the menu opens with focus inside it (${JSON.stringify(st)})`);
            const hit = await p.evaluate(`(() => { const b = menuOf('#khost').querySelectorAll('button')[2]; const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); })()`);
            assert.ok(hit, 'the last item of a menu in a Kit sheet is on top, not clipped by the sheet');
            await tap(p, `menuOf('#khost').querySelectorAll('button')[1]`);
            assert.deepStrictEqual(await p.evaluate(`[calls.slice(-1)[0], document.getElementById('kit').open]`), ['kit:Rename:k1', true], 'a real tap on an item runs it and leaves the sheet open');
            await tap(p, `document.querySelector('#khost .ovcx-more')`);
            await press(p, 'Escape');
            assert.deepStrictEqual(await p.evaluate(`[menuOf('#khost').hidden, document.getElementById('kit').open]`), [true, true], 'Escape closes the menu, not the Kit sheet');
            await p.evaluate(`document.getElementById('kit').close()`);

        });
        await section('(1) redraws', PHONE, '', async (p) => {
            let st;
            // redraws: its own list opens it again on the same item; another list's leaves it alone
            await p.evaluate(`(() => {
                window.L1 = [{ id: 1, connector: 'twitch', title: 'First', state: 'ready', on: true, actions: ${ACTS('l1')} }, { id: 2, connector: 'kick', title: 'Second', state: 'ready' }];
                OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() });
                OVConnectors.render(document.getElementById('l2'), [{ id: 3, connector: 'kick', title: 'Elsewhere', state: 'ready' }]);
            })()`);
            await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
            await press(p, 'ArrowDown');
            await p.evaluate(`OVConnectors.render(document.getElementById('l2'), [{ id: 3, connector: 'kick', title: 'Elsewhere, again', state: 'live' }])`);
            st = await p.evaluate(open('#l1 [data-ovcx-id="1"]'));
            assert.ok(st.open && st.inMenu && st.focus === 'Rename', `another list's redraw leaves an open menu and its focus alone (${JSON.stringify(st)})`);
            await p.evaluate(`OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() })`);
            st = await p.evaluate(open('#l1 [data-ovcx-id="1"]'));
            assert.ok(st.open && st.inMenu && st.focus === 'Rename', `its own list's redraw opens the menu again on the same item (${JSON.stringify(st)})`);
            await press(p, 'ArrowDown');
            assert.strictEqual(await p.evaluate('document.activeElement.textContent'), 'Remove', 'the redrawn menu still moves with the arrows');
            await p.evaluate(`OVConnectors.render(document.getElementById('l1'), [{ id: 1, connector: 'twitch', title: 'First', state: 'ready', on: true }, L1[1]], { onToggle: () => Promise.resolve() })`);
            assert.ok(await p.evaluate(`document.activeElement === document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-switch')`), 'a card redrawn without its menu keeps the focus on that card');

        });
        await section('(1) the trigger hidden or removed', PHONE, '', async (p) => {
            let st;
            // the trigger hidden, made inert or removed: the menu goes with it
            for (const [how, hide, show] of [
                ['visibility hidden', `l1.style.visibility = 'hidden'`, `l1.style.visibility = ''`],
                ['hidden', `l1.hidden = true`, `l1.hidden = false`],
                ['inert', `l1.inert = true`, `l1.inert = false`],
                ['a hidden button', `l1.querySelector('[data-ovcx-id="1"] .ovcx-more').hidden = true`, ''],
                ['a hidden card', `l1.querySelector('[data-ovcx-id="1"]').hidden = true`, ''],
            ]) {
                await p.evaluate(`OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() })`);
                await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
                assert.ok((await p.evaluate(open('#l1 [data-ovcx-id="1"]'))).open, `${how}: the menu is open first`);
                await p.evaluate(`(() => { const l1 = document.getElementById('l1'); ${hide}; })()`);
                await frames(p);
                assert.ok(!(await p.evaluate(open('#l1 [data-ovcx-id="1"]'))).open, `a trigger made ${how} closes its menu`);
                await p.evaluate(`(() => { const l1 = document.getElementById('l1'); ${show}; })()`);
            }
            await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
            await p.evaluate(`window.lostMenu = menuOf('#l1 [data-ovcx-id="1"]'); document.querySelector('#l1 [data-ovcx-id="1"]').remove()`);
            await frames(p);
            assert.ok(await p.evaluate(`lostMenu.hidden && !lostMenu.isConnected`), 'a removed trigger takes its menu away');

        });
        await section('(2) a redraw during a switch call', PHONE, '', async (p) => {
            let st;
            // (2) a redraw while the switch's call is out
            const sw = await p.evaluate(`(async () => {
                const tick = () => new Promise((r) => setTimeout(r, 0));
                const host = document.getElementById('l2');
                const writes = [];
                const opts = { onToggle: (on, it) => { writes.push(it.id + ':' + on); return new Promise((ok, no) => { window.answer = { ok, no }; }); } };
                const stale = [{ id: 'p', connector: 'kick', title: 'Pending', state: 'off', on: false }];
                const q = () => host.querySelector('.ovcx-switch');
                const look = () => ({ checked: q().getAttribute('aria-checked'), busy: q().getAttribute('aria-busy'), text: host.querySelector('.ovcx-st-text').textContent });
                OVConnectors.render(host, stale, opts);
                q().focus(); q().click(); await tick();
                OVConnectors.render(host, stale, opts);   // a status poll that has not seen the write yet
                const during = look();
                const focusKept = document.activeElement === q();
                q().click(); await tick();
                const writesDuring = writes.slice();
                answer.ok(); await tick(); await tick();
                const after = look();
                // and a refused call, redrawn meanwhile, goes back
                q().click(); await tick();
                OVConnectors.render(host, [{ id: 'p', connector: 'kick', title: 'Pending', state: 'ready', on: true }], opts);
                const during2 = look();
                answer.no(new Error('refused')); await tick(); await tick();
                const refused = look();
                return { during, focusKept, writesDuring, after, during2, refused, writes };
            })()`);
            assert.deepStrictEqual(sw.during, { checked: 'true', busy: 'true', text: 'On' }, `a redraw during the call shows the asked-for state, busy (${JSON.stringify(sw)})`);
            assert.ok(sw.focusKept, 'the redrawn switch keeps the focus');
            assert.deepStrictEqual(sw.writesDuring, ['p:true'], 'a tap on the redrawn switch during the call writes nothing more');
            assert.deepStrictEqual(sw.after, { checked: 'true', busy: null, text: 'On' }, 'the answer shows on the redrawn card: On after the enable succeeded');
            assert.deepStrictEqual(sw.during2, { checked: 'false', busy: 'true', text: 'Off' }, 'turning it off, redrawn meanwhile: Off and busy');
            assert.deepStrictEqual(sw.refused, { checked: 'true', busy: null, text: 'Ready' }, 'a refused call puts the redrawn switch back');
            assert.deepStrictEqual(sw.writes, ['p:true', 'p:false'], 'one write per tap');
        });

        // ── (3) ten actions on a short screen ──
        for (const width of [390, 1280]) await section(`(3) ten actions at ${width}×430`, { width, height: 430 }, '', async (p) => {
            await p.evaluate(`(() => {
                OVConnectors.render(document.getElementById('tall'), [{ id: 'ten', connector: 'github', title: 'Ten actions', state: 'linked', actions: Array.from({ length: 10 }, (_, i) => ({ label: 'Action ' + (i + 1), run: () => calls.push('ten:' + (i + 1)) })) }]);
                document.getElementById('tall').scrollIntoView({ block: 'end' });
            })()`);
            await tap(p, `document.querySelector('#tall .ovcx-more')`);
            const r = await p.evaluate(`(() => { const m = menuOf('#tall'); m.getAnimations().forEach((a) => a.finish()); const b = m.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, vh: innerHeight, scrolls: m.scrollHeight > m.clientHeight }; })()`);
            assert.ok(r.top >= 0 && r.bottom <= r.vh, `${width}×430: ten actions stay inside the screen (${JSON.stringify(r)})`);
            await press(p, 'End');
            const last = await p.evaluate(`(() => { menuOf('#tall').getAnimations().forEach((a) => a.finish()); const m = menuOf('#tall').getBoundingClientRect(); const e = document.activeElement; const b = e.getBoundingClientRect(); return { text: e.textContent, inside: b.top >= m.top - 0.5 && b.bottom <= m.bottom + 0.5 && b.bottom <= innerHeight }; })()`);
            assert.deepStrictEqual(last, { text: 'Action 10', inside: true }, `${width}×430: the tenth action is reachable and shown whole`);
            await tap(p, 'document.activeElement');
            assert.strictEqual(await p.evaluate('calls.slice(-1)[0]'), 'ten:10', `${width}×430: a tap on the tenth action runs it`);
        });

        // ── (4) contrast in Paper and Vibe ──
        const CONTRAST = `(async () => {
            const host = document.getElementById('theme');
            const ids = OVConnectors.list();
            const items = [];
            for (const id of ids) for (const on of [true, false]) items.push({ id: id + ':' + on, connector: id, title: id, state: { tone: 'bad', text: 'Needs a look' }, on });
            OVConnectors.render(host, items, { onToggle: () => Promise.resolve() });
            for (let i = 0; i < 200 && !document.getElementById('ov-connectors-css')?.sheet; i++) await new Promise((r) => setTimeout(r, 25));
            const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
            const rgba = (s) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = s; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
            const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
            const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
            const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
            const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
            const shadow = (s) => { const m = /^((?:rgba?|color|lab|lch|oklab|oklch|hsla?)\\([^)]*\\))[^,]*inset/.exec(s || ''); return m ? m[1] : null; };
            const low = { text: [], edge: [], knob: [] };
            for (const card of host.querySelectorAll('.ovcx-card')) {
                const plain = rgba(getComputedStyle(card).backgroundColor);
                // the brand tint at its strongest (the card's top-left corner): the worst ground under its words
                const probe = document.createElement('i');
                probe.style.cssText = 'position:absolute;width:1px;height:1px;background:color-mix(in srgb, var(--ovcx-c, var(--accent)) 11%, var(--bg-tertiary))';
                card.append(probe);
                const tinted = over(rgba(getComputedStyle(probe).backgroundColor), plain);
                probe.remove();
                const who = card.dataset.ovcxId;
                const words = over(rgba(getComputedStyle(card.querySelector('.ovcx-st-text')).color), tinted);
                const t = Math.min(ratio(words, tinted), ratio(words, plain));
                if (t < 4.5) low.text.push(who + ' ' + t.toFixed(2));
                const span = card.querySelector('.ovcx-switch span');
                const cs = getComputedStyle(span);
                const fill = over(rgba(cs.backgroundColor), plain);
                const edge = shadow(cs.boxShadow) ? over(rgba(shadow(cs.boxShadow)), plain) : fill;
                const e = Math.min(ratio(edge, plain), ratio(edge, tinted));
                if (e < 3) low.edge.push(who + ' ' + e.toFixed(2));
                const knob = over(rgba(getComputedStyle(span, '::after').backgroundColor), fill);
                const k = ratio(knob, fill);
                if (k < 3) low.knob.push(who + ' ' + k.toFixed(2));
            }
            return { n: host.querySelectorAll('.ovcx-card').length, low };
        })()`;
        for (const width of [390, 1280]) {
            for (const theme of ['paper', 'vibe']) {
                await section(`(4) contrast, ${theme} at ${width}`, { width, height: 844 }, `?ov-try=${theme}`, async (p) => {
                assert.strictEqual(await p.evaluate(`document.documentElement.getAttribute('data-ov-trying')`), theme, `${theme} is applied`);
                const c = await p.evaluate(CONTRAST);
                assert.ok(c.n >= 40, 'every registered connector, on and off');
                assert.deepStrictEqual(c.low.text, [], `${width} ${theme}: the bad state's words are 4.5:1 on the card`);
                assert.deepStrictEqual(c.low.edge, [], `${width} ${theme}: the switch's edge is 3:1 on the card`);
                assert.deepStrictEqual(c.low.knob, [], `${width} ${theme}: the switch's knob is 3:1 on its track`);
                });
            }
        }
        if (failed.length) { console.error('connectors-a11y-chrome: failed\n' + failed.join('\n')); process.exitCode = 1; return; }
        console.log('connectors-a11y-chrome: passed');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
