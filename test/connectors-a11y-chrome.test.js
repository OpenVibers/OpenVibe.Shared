'use strict';
const serveCss = require('./helpers/serve-css');
// OVConnectors, the 12-21 review: real keys and a real pointer in headless Chrome.
//   (1) the ⋯ menu works inside a native modal dialog and a Kit sheet (not inert, not clipped, Escape stops at it); a
//       redraw of its own list opens it again on the same item, another list's redraw leaves it alone; Tab and
//       Shift+Tab move on from its button the browser's way (never onto tabindex -1, hidden or inert controls); hiding,
//       making inert or removing the trigger, or closing its dialog, closes it.
//   (2) a redraw while a switch's call is out keeps the asked-for state busy (no second write) and shows the answer.
//   (3) ten actions at 390×430 stay inside the screen and every one is reachable.
//   Round 4: a redraw keeps the same card (connector and id) and the same action (its words) or gives focus to the ⋯
//       button, never to what now stands at its place (Retry gone, Enter ran Remove); a trigger hidden, inert or removed
//       closes its menu before the next frame and its items run nothing; a poll sent before a write succeeded does not
//       draw the old state back; ten actions in a Kit sheet without popovers stay reachable.
//   Round 5: a card without an id, or an action whose words another shares, is not "the same" after a redraw (focus on
//       its ⋯ button or the list); a trigger hidden by a style closes its menu without checkVisibility, with popovers and
//       without; a poll older than a write or than a drawn poll never draws, after an agreeing poll, ten seconds or a
//       refused write.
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
<script>if (/[?&]nopop(?:&|$)/.test(location.search)) { delete HTMLElement.prototype.showPopover; delete HTMLElement.prototype.hidePopover; }
if (/[?&]nocv(?:&|$)/.test(location.search)) delete Element.prototype.checkVisibility;</script>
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

const KEYS = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, End: 35 };
async function press(p, key, shift) {
    const base = { key, code: key, windowsVirtualKeyCode: KEYS[key], nativeVirtualKeyCode: KEYS[key], modifiers: shift ? 8 : 0 };
    await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
/** A real pointer press and release at the centre of the element `expr` names, once it stands still: an arrow key pressed
 *  before scrolls the page smoothly, and on a busy machine the press landed where the button had been. */
async function tap(p, expr) {
    const at = await p.evaluate(`(async () => {
        const e = ${expr}; e.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const place = () => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
        let was = place(), still = 0;
        for (let i = 0; i < 120 && still < 3; i++) {
            await new Promise((r) => requestAnimationFrame(r));
            const now = place(); still = now[0] === was[0] && now[1] === was[1] ? still + 1 : 0; was = now;
        }
        return was;
    })()`);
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
            assert.ok(await p.evaluate(`document.activeElement === document.querySelector('#l1 [data-ovcx-id="1"]')`), 'a card redrawn without its menu keeps the focus on that card (the card itself: Enter on its switch would write)');

        });
        await section('(1) round 4: a redraw keeps the same card and action', PHONE, '', async (p) => {
            const ACT = (tag, labels) => '[' + labels.map((l) => `{ label: '${l}', danger: ${l === 'Remove'}, run: (it) => calls.push('${tag}:${l}:' + it.connector + ':' + it.id) }`).join(',') + ']';
            const draw = (items) => p.evaluate(`OVConnectors.render(document.getElementById('l1'), ${items}, { onToggle: () => { calls.push('toggle'); return Promise.resolve(); } })`);
            const focused = `(() => { const e = document.activeElement; const c = e && e.closest('.ovcx-card'); return { text: e.classList.contains('ovcx-more') ? 'more' : e.classList.contains('ovcx-card') ? 'card' : e === document.getElementById('l1') ? 'list' : e.textContent, card: c ? c.dataset.ovcxConnector + ':' + c.dataset.ovcxId : null, inMenu: !!e.closest('.ovcx-menu') }; })()`;
            // Retry gone from the menu: focus goes to the ⋯ button, and Enter there runs nothing
            await draw(`[{ id: 1, connector: 'twitch', title: 'First', state: 'bad', actions: ${ACT('a', ['Retry', 'Remove'])} }]`);
            await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
            assert.strictEqual(await p.evaluate('document.activeElement.textContent'), 'Retry', 'the menu opens on Retry');
            await draw(`[{ id: 1, connector: 'twitch', title: 'First', state: 'ready', actions: ${ACT('a', ['Remove'])} }]`);
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'more', card: 'twitch:1', inMenu: false }, 'Retry redrawn away: focus on the card\'s ⋯ button, not on Remove');
            await p.evaluate('calls.length = 0');
            await press(p, 'Enter');
            assert.deepStrictEqual(await p.evaluate('calls.slice()'), [], 'Enter after the redraw runs no action');
            await press(p, 'Escape');
            // the actions reordered: focus follows Retry, not its old place
            await draw(`[{ id: 1, connector: 'twitch', title: 'First', state: 'bad', actions: ${ACT('a', ['Edit', 'Retry', 'Remove'])} }]`);
            await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
            await press(p, 'ArrowDown');
            await draw(`[{ id: 1, connector: 'twitch', title: 'First', state: 'bad', actions: ${ACT('a', ['Retry', 'Remove', 'Edit'])} }]`);
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'Retry', card: 'twitch:1', inMenu: true }, 'reordered actions: focus stays on Retry');
            await press(p, 'Escape');
            // two connectors share an id: the menu opens again on its own connector's card
            const two = (a, b) => `[{ id: 1, connector: 'twitch', title: 'Twitch one', state: 'ready', actions: ${ACT('tw', a)} }, { id: 1, connector: 'youtube', title: 'YouTube one', state: 'ready', actions: ${ACT('yt', b)} }]`;
            await draw(two(['Edit', 'Remove'], ['Edit', 'Remove']));
            await tap(p, `document.querySelector('#l1 [data-ovcx-connector="youtube"] .ovcx-more')`);
            await draw(two(['Edit', 'Remove'], ['Edit', 'Remove']));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'Edit', card: 'youtube:1', inMenu: true }, 'the same id on another connector does not take the menu');
            await press(p, 'Escape');
            // the card gone: focus goes to the list, not to another card's switch or action
            await draw(`[{ id: 1, connector: 'twitch', title: 'Twitch one', state: 'ready', actions: ${ACT('tw', ['Edit'])} }, { id: 2, connector: 'kick', title: 'Kick', state: 'ready', on: true, actions: ${ACT('k', ['Remove'])} }]`);
            await tap(p, `document.querySelector('#l1 [data-ovcx-connector="twitch"] .ovcx-more')`);
            await draw(`[{ id: 2, connector: 'kick', title: 'Kick', state: 'ready', on: true, actions: ${ACT('k', ['Remove'])} }]`);
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'list', card: null, inMenu: false }, 'its card gone: focus on the list');
            await p.evaluate('calls.length = 0');
            await press(p, 'Enter');
            assert.deepStrictEqual(await p.evaluate('calls.slice()'), [], 'Enter on the list runs nothing');
            // a note's action: Retry redrawn as another action is not focused
            const noted = (label) => `[{ id: 1, connector: 'twitch', title: 'First', state: 'bad', note: { tone: 'bad', text: 'Needs a look', action: { label: '${label}', run: () => calls.push('note:${label}') } }, actions: ${ACT('a', ['Edit'])} }]`;
            await draw(noted('Retry'));
            await p.evaluate(`document.querySelector('#l1 .ovcx-note-act').focus()`);
            await draw(noted('Retry'));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'Retry', card: 'twitch:1', inMenu: false }, 'the note\'s Retry keeps its focus');
            await draw(noted('Remove'));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'more', card: 'twitch:1', inMenu: false }, 'the note\'s action now Remove: focus on the ⋯ button');
            await p.evaluate('calls.length = 0');
            await press(p, 'Enter');
            assert.ok(!(await p.evaluate('calls.slice()')).includes('note:Remove'), 'Enter after the redraw does not run the note\'s Remove');
        });
        await section('(1) round 4: a trigger gone closes its menu at once', PHONE, '', async (p) => {
            for (const [how, hide, show] of [
                ['visibility hidden', `l1.style.visibility = 'hidden'`, `l1.style.visibility = ''`],
                ['hidden', `l1.hidden = true`, `l1.hidden = false`],
                ['inert', `l1.inert = true`, `l1.inert = false`],
                ['a hidden button', `l1.querySelector('[data-ovcx-id="1"] .ovcx-more').hidden = true`, ''],
                ['removed', `l1.querySelector('[data-ovcx-id="1"]').remove()`, ''],
            ]) {
                await p.evaluate(`OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() })`);
                await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
                // before any frame: a microtask after the change, then a click on the item that had focus
                const st = await p.evaluate(`(async () => {
                    calls.length = 0;
                    const l1 = document.getElementById('l1');
                    const menu = menuOf('#l1 [data-ovcx-id="1"]');
                    const item = document.activeElement;
                    const wasIn = menu.contains(item);
                    let frame = false; requestAnimationFrame(() => { frame = true; });
                    ${hide};
                    await Promise.resolve();
                    const r = { wasIn, frame, closed: menu.hidden, focusInMenu: menu.contains(document.activeElement) };
                    item.click();
                    r.calls = calls.slice();
                    return r;
                })()`);
                assert.deepStrictEqual(st, { wasIn: true, frame: false, closed: true, focusInMenu: false, calls: [] }, `${how}: the menu closes before the next frame, keeps no focus and runs nothing (${JSON.stringify(st)})`);
                // the keys are the page's again: an arrow does not move inside the closed menu
                await press(p, 'ArrowDown');
                assert.ok(!(await p.evaluate(`!!document.activeElement.closest('.ovcx-menu')`)), `${how}: the keys no longer go to the menu`);
                await p.evaluate(`(() => { const l1 = document.getElementById('l1'); ${show}; })()`);
            }
            // Enter on a focused item, the trigger hidden by the key's own handler: nothing runs
            await p.evaluate(`OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() })`);
            await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
            await p.evaluate(`(() => { calls.length = 0; document.getElementById('l1').hidden = true; })()`);
            await press(p, 'Enter');
            assert.deepStrictEqual(await p.evaluate('calls.slice()'), [], 'Enter after the trigger is hidden runs nothing');
            await p.evaluate(`document.getElementById('l1').hidden = false`);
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
                // round 4: a poll sent before the write succeeded comes back after it: superseded, it does not draw Off
                OVConnectors.render(host, stale, opts);
                const afterStale = look();
                OVConnectors.render(host, stale, Object.assign({ asOf: Date.now() - 60000 }, opts));
                const olderStamp = look();
                q().click(); await tick();
                const writesStale = writes.slice();
                answer.ok(); await tick(); await tick();
                // a poll stamped after the write draws what it says
                const on = [{ id: 'p', connector: 'kick', title: 'Pending', state: 'ready', on: true }];
                OVConnectors.render(host, on, Object.assign({ asOf: Date.now() }, opts));
                const fresh = look();
                // round 5: a poll without a stamp cannot be ordered: held for ten seconds after the write, agreeing or not,
                // then drawn as it says (the clock moved on, no waiting)
                OVConnectors.render(host, stale, opts);
                const freshThenOff = look();
                const realNow = Date.now; const t = realNow.call(Date); Date.now = () => t + 11000;
                try { OVConnectors.render(host, stale, opts); } finally { Date.now = realNow; }
                const heldThenOff = look();
                OVConnectors.render(host, on, opts);
                // and a refused call, redrawn meanwhile, goes back
                q().click(); await tick();
                OVConnectors.render(host, [{ id: 'p', connector: 'kick', title: 'Pending', state: 'ready', on: true }], opts);
                const during2 = look();
                answer.no(new Error('refused')); await tick(); await tick();
                const refused = look();
                return { during, focusKept, writesDuring, after, afterStale, olderStamp, writesStale, fresh, freshThenOff, heldThenOff, during2, refused, writes };
            })()`);
            assert.deepStrictEqual(sw.during, { checked: 'true', busy: 'true', text: 'On' }, `a redraw during the call shows the asked-for state, busy (${JSON.stringify(sw)})`);
            assert.ok(sw.focusKept, 'the redrawn switch keeps the focus');
            assert.deepStrictEqual(sw.writesDuring, ['p:true'], 'a tap on the redrawn switch during the call writes nothing more');
            assert.deepStrictEqual(sw.after, { checked: 'true', busy: null, text: 'On' }, 'the answer shows on the redrawn card: On after the enable succeeded');
            assert.deepStrictEqual(sw.afterStale, { checked: 'true', busy: null, text: 'On' }, 'a stale poll after the enable succeeded does not flip it back to Off');
            assert.deepStrictEqual(sw.olderStamp, { checked: 'true', busy: null, text: 'On' }, 'a poll stamped before the write is superseded');
            assert.deepStrictEqual(sw.writesStale, ['p:true', 'p:false'], 'a tap after the stale poll turns it off; it does not write the enable twice');
            assert.deepStrictEqual(sw.fresh, { checked: 'true', busy: null, text: 'Ready' }, 'a poll stamped after the write draws what it says');
            assert.deepStrictEqual(sw.freshThenOff, { checked: 'true', busy: null, text: 'On' }, 'an unstamped poll right after a write is still held (it may be older than an agreeing one)');
            assert.deepStrictEqual(sw.heldThenOff, { checked: 'false', busy: null, text: 'Off' }, 'ten seconds after the write an unstamped poll draws what it says');
            assert.deepStrictEqual(sw.during2, { checked: 'false', busy: 'true', text: 'Off' }, 'turning it off, redrawn meanwhile: Off and busy');
            assert.deepStrictEqual(sw.refused, { checked: 'true', busy: null, text: 'Ready' }, 'a refused call puts the redrawn switch back');
            assert.deepStrictEqual(sw.writes, ['p:true', 'p:false', 'p:false'], 'one write per tap');
        });

        await section('(1) round 5: a card without an id, two actions with the same words', PHONE, '', async (p) => {
            const ACT = (tag, labels) => '[' + labels.map((l) => `{ label: '${l}', danger: ${l === 'Remove'}, run: () => calls.push('${tag}:${l}') }`).join(',') + ']';
            const draw = (items) => p.evaluate(`OVConnectors.render(document.getElementById('l1'), ${items}, { onToggle: (on, it) => { calls.push('toggle:' + it.title); return Promise.resolve(); } })`);
            const focused = `(() => { const e = document.activeElement; const c = e && e.closest('.ovcx-card'); return { text: e.classList.contains('ovcx-more') ? 'more' : e.classList.contains('ovcx-card') ? 'card' : e === document.getElementById('l1') ? 'list' : e.textContent, card: c ? c.querySelector('.ovcx-name').textContent : null, inMenu: !!e.closest('.ovcx-menu') }; })()`;
            const enter = async () => { await p.evaluate('calls.length = 0'); await press(p, 'Enter'); const c = await p.evaluate('calls.slice()'); await press(p, 'Escape'); return c; };
            // two RTMP places without ids, reordered while the first one's menu is on Remove: focus goes to its ⋯ button,
            // never to the other place's Remove now standing where it was
            const rt = (a, b, on) => `[{ connector: 'rtmp', title: '${a}', account: 'rtmp://${a}', state: 'ready', ${on ? `on: ${on[0]},` : ''} actions: ${ACT(a, ['Edit', 'Remove'])} }, { connector: 'rtmp', title: '${b}', account: 'rtmp://${b}', state: 'ready', ${on ? `on: ${on[1]},` : ''} actions: ${ACT(b, ['Edit', 'Remove'])} }]`;
            await draw(rt('A', 'B'));
            await tap(p, `document.querySelectorAll('#l1 .ovcx-more')[0]`);
            await press(p, 'End');
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'Remove', card: 'A', inMenu: true }, 'the menu is on A\'s Remove');
            await draw(rt('B', 'A'));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'more', card: 'A', inMenu: false }, `reordered without ids: focus on A's ⋯ button, not on B's Remove (${JSON.stringify(await p.evaluate(focused))})`);
            assert.deepStrictEqual(await enter(), [], 'Enter after the reorder runs no action');
            // two cards that look the same: neither is surely the one, focus goes to the list
            await draw(rt('A', 'A'));
            await tap(p, `document.querySelectorAll('#l1 .ovcx-more')[0]`);
            await press(p, 'End');
            await draw(rt('A', 'A'));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'list', card: null, inMenu: false }, 'two cards alike without ids: focus on the list');
            assert.deepStrictEqual(await enter(), [], 'Enter on the list runs nothing');
            // a switch of a card without an id, the list reordered: focus on that card's ⋯ button, not the other's switch
            await draw(rt('A', 'B', [true, false]));
            await p.evaluate(`document.querySelectorAll('#l1 .ovcx-switch')[0].focus()`);
            await draw(rt('B', 'A', [false, true]));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'more', card: 'A', inMenu: false }, 'reordered without ids: the switch\'s focus goes to its own card\'s ⋯ button');
            assert.ok(!(await enter()).some((c) => c.startsWith('toggle')), 'Enter after the reorder switches nothing');
            // two actions named Remove; the focused one redrawn away: focus on ⋯, not on the other Remove
            const two = (acts) => `[{ id: 1, connector: 'twitch', title: 'First', state: 'ready', actions: [${acts}] }]`;
            const RS = `{ label: 'Remove', danger: true, run: () => calls.push('remove:stream') }`;
            const RA = `{ label: 'Remove', danger: true, run: () => calls.push('remove:account') }`;
            await draw(two([RS, RA].join(',')));
            await tap(p, `document.querySelector('#l1 .ovcx-more')`);
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'Remove', card: 'First', inMenu: true }, 'the menu opens on the first Remove');
            await draw(two(RA));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'more', card: 'First', inMenu: false }, 'one of two Removes redrawn away: focus on the ⋯ button, not the other Remove');
            assert.deepStrictEqual(await enter(), [], 'Enter after the redraw removes nothing');
            // with action ids the focus stays on its own action through a reorder, and leaves when it goes
            const RSi = `{ id: 'stream', label: 'Remove', danger: true, run: () => calls.push('remove:stream') }`;
            const RAi = `{ id: 'account', label: 'Remove', danger: true, run: () => calls.push('remove:account') }`;
            await draw(two([RSi, RAi].join(',')));
            await tap(p, `document.querySelector('#l1 .ovcx-more')`);
            await press(p, 'ArrowDown');
            await draw(two([RAi, RSi].join(',')));
            assert.deepStrictEqual(await p.evaluate(`[document.activeElement.dataset.ovcxAction, !!document.activeElement.closest('.ovcx-menu')]`), ['account', true], 'an action with an id keeps the focus through a reorder');
            await draw(two(RSi));
            assert.deepStrictEqual(await p.evaluate(focused), { text: 'more', card: 'First', inMenu: false }, 'its id gone: focus on the ⋯ button, not the Remove with the same words');
            assert.deepStrictEqual(await enter(), [], 'Enter after the redraw removes nothing');
        });
        // round 5: a browser without checkVisibility (?nocv), with popovers and without (?nopop)
        for (const query of ['?nocv', '?nopop&nocv']) await section(`(1) round 5: a trigger hidden by a style without checkVisibility (${query})`, PHONE, query, async (p) => {
            assert.ok(await p.evaluate(`typeof Element.prototype.checkVisibility === 'undefined' && (${query.includes('nopop')} ? typeof HTMLElement.prototype.showPopover === 'undefined' : true)`), 'the page has no checkVisibility');
            for (const [how, hide, show] of [
                ['visibility hidden', `l1.style.visibility = 'hidden'`, `l1.style.visibility = ''`],
                ['a class that hides', `l1.classList.add('r5-gone')`, `l1.classList.remove('r5-gone')`],
                ['the button\'s own visibility', `l1.querySelector('[data-ovcx-id="1"] .ovcx-more').style.visibility = 'hidden'`, ''],
                ['content-visibility hidden', `l1.style.contentVisibility = 'hidden'`, `l1.style.contentVisibility = ''`],
            ]) {
                await p.evaluate(`(() => { if (!document.getElementById('r5-style')) { const s = document.createElement('style'); s.id = 'r5-style'; s.textContent = '.r5-gone { visibility: hidden }'; document.head.append(s); } OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() }); })()`);
                await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
                const st = await p.evaluate(`(async () => {
                    calls.length = 0;
                    const l1 = document.getElementById('l1');
                    const menu = menuOf('#l1 [data-ovcx-id="1"]');
                    const item = document.activeElement;
                    const wasIn = menu.contains(item);
                    ${hide};
                    await Promise.resolve();
                    const r = { wasIn, closed: menu.hidden, focusInMenu: menu.contains(document.activeElement) };
                    item.click();
                    r.calls = calls.slice();
                    return r;
                })()`);
                assert.deepStrictEqual(st, { wasIn: true, closed: true, focusInMenu: false, calls: [] }, `${how}: the menu closes, keeps no focus and runs nothing (${JSON.stringify(st)})`);
                await p.evaluate(`(() => { const l1 = document.getElementById('l1'); ${show}; })()`);
                // a real Enter on the focused item, the trigger hidden just before: nothing runs
                await p.evaluate(`OVConnectors.render(document.getElementById('l1'), L1, { onToggle: () => Promise.resolve() })`);
                await tap(p, `document.querySelector('#l1 [data-ovcx-id="1"] .ovcx-more')`);
                await p.evaluate(`(() => { calls.length = 0; const l1 = document.getElementById('l1'); ${hide}; })()`);
                await press(p, 'Enter');
                assert.deepStrictEqual(await p.evaluate('calls.slice()'), [], `${how}: Enter after the trigger is hidden runs nothing`);
                await p.evaluate(`(() => { const l1 = document.getElementById('l1'); ${show}; })()`);
            }
        });
        await section('(2) round 5: an older poll never undoes a write', PHONE, '', async (p) => {
            const r = await p.evaluate(`(async () => {
                const tick = () => new Promise((r) => setTimeout(r, 0));
                const realNow = Date.now; let skew = 0; Date.now = () => realNow.call(Date) + skew;
                try {
                    const host = document.getElementById('l2');
                    const writes = [];
                    const opts = (asOf) => ({ asOf, onToggle: (on, it) => { writes.push(it.id + ':' + on); return new Promise((ok, no) => { window.answer = { ok, no }; }); } });
                    const item = (id, on) => [{ id, connector: 'kick', title: id, state: on ? 'ready' : 'off', on }];
                    const q = () => host.querySelector('.ovcx-switch');
                    const look = () => q().getAttribute('aria-checked');
                    const tapOk = async () => { q().click(); await tick(); answer.ok(); await tick(); await tick(); };
                    const out = {};
                    // a: a newer poll confirmed the enable, then the Off poll sent before it comes back
                    let sent = Date.now();
                    OVConnectors.render(host, item('a', false), opts(sent));
                    skew += 5; await tapOk();
                    skew += 5; OVConnectors.render(host, item('a', true), opts(Date.now()));
                    OVConnectors.render(host, item('a', false), opts(sent));
                    out.confirmedThenOlder = look();
                    await tapOk();
                    // b: the older Off poll comes back after more than ten seconds
                    sent = Date.now();
                    OVConnectors.render(host, item('b', false), opts(sent));
                    skew += 5; await tapOk();
                    skew += 11000; OVConnectors.render(host, item('b', false), opts(sent));
                    out.afterTenSeconds = look();
                    await tapOk();
                    // c: a later write failed, then the older Off poll comes back
                    sent = Date.now();
                    OVConnectors.render(host, item('c', false), opts(sent));
                    skew += 5; await tapOk();
                    skew += 5; q().click(); await tick(); answer.no(new Error('refused')); await tick(); await tick();
                    out.refused = look();
                    OVConnectors.render(host, item('c', false), opts(sent));
                    out.failedThenOlder = look();
                    await tapOk();
                    // d: without stamps, a poll that agreed does not end the hold; ten seconds do
                    OVConnectors.render(host, item('d', false), opts());
                    skew += 5; await tapOk();
                    OVConnectors.render(host, item('d', true), opts());
                    OVConnectors.render(host, item('d', false), opts());
                    out.agreedThenUnstamped = look();
                    skew += 11000; OVConnectors.render(host, item('d', false), opts());
                    out.unstampedAfterHold = look();
                    // e: two polls answered out of order, no write between: the newer one stands
                    const t1 = Date.now(); skew += 5; const t2 = Date.now();
                    OVConnectors.render(host, item('e', true), opts(t2));
                    OVConnectors.render(host, item('e', false), opts(t1));
                    out.outOfOrder = look();
                    // a poll sent after the write still draws what it says
                    skew += 5; OVConnectors.render(host, item('a', true), opts(Date.now()));
                    out.newerStands = look();
                    out.writes = writes;
                    return out;
                } finally { Date.now = realNow; }
            })()`);
            assert.strictEqual(r.confirmedThenOlder, 'true', `an Off poll older than the enable, answered after a newer one agreed, does not draw Off (${JSON.stringify(r)})`);
            assert.strictEqual(r.afterTenSeconds, 'true', 'an Off poll older than the enable, answered ten seconds later, does not draw Off');
            assert.strictEqual(r.refused, 'true', 'a refused turn-off puts the switch back on');
            assert.strictEqual(r.failedThenOlder, 'true', 'after a refused write, an Off poll older than the enable does not draw Off');
            assert.strictEqual(r.agreedThenUnstamped, 'true', 'an unstamped Off right after the enable is held even after an agreeing one');
            assert.strictEqual(r.unstampedAfterHold, 'false', 'ten seconds after the write an unstamped poll draws what it says');
            assert.strictEqual(r.outOfOrder, 'true', 'a poll older than one already drawn does not undo it');
            assert.strictEqual(r.newerStands, 'true', 'a poll newer than everything draws what it says');
            assert.deepStrictEqual(r.writes, ['a:true', 'a:false', 'b:true', 'b:false', 'c:true', 'c:false', 'c:false', 'd:true'], 'the tap after each stale poll turns it off: never a second enable');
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

        // round 4: a browser without popovers puts the menu in the open dialog; in a Kit sheet (overflow hidden, at most
        // 85% of the screen, its backdrop filter the menu's fixed box) all ten actions stay reachable
        await section('(3) round 4: ten actions in a Kit sheet without popovers at 390×430', { width: 390, height: 430 }, '?nopop', async (p) => {
            assert.strictEqual(await p.evaluate(`typeof HTMLElement.prototype.showPopover`), 'undefined', 'the page has no popovers');
            await tap(p, `document.getElementById('kit-open')`);
            await p.evaluate(`OVConnectors.render(document.getElementById('khost'), [{ id: 'ten', connector: 'github', title: 'Ten actions', state: 'linked', actions: Array.from({ length: 10 }, (_, i) => ({ label: 'Action ' + (i + 1), run: () => calls.push('kit-ten:' + (i + 1)) })) }])`);
            await tap(p, `document.querySelector('#khost .ovcx-more')`);
            const fit = `(() => { const m = menuOf('#khost'); m.getAnimations().forEach((a) => a.finish()); const b = m.getBoundingClientRect(); const s = document.getElementById('kit').getBoundingClientRect(); const e = document.activeElement; const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { inDialog: m.parentNode === document.getElementById('kit'), inSheet: b.top >= s.top - 0.5 && b.bottom <= s.bottom + 0.5 && b.left >= s.left - 0.5 && b.right <= s.right + 0.5, text: e.textContent, onTop: !!hit && e.contains(hit), dbg: [b.top, b.bottom, s.top, s.bottom, innerHeight] }; })()`;
            let st = await p.evaluate(fit);
            assert.ok(st.inDialog && st.inSheet && st.text === 'Action 1' && st.onTop, `the menu sits inside the sheet with its first action on top (${JSON.stringify(st)})`);
            await press(p, 'End');
            st = await p.evaluate(fit);
            assert.ok(st.inSheet && st.text === 'Action 10' && st.onTop, `the tenth action is reachable and on top (${JSON.stringify(st)})`);
            await tap(p, 'document.activeElement');
            assert.strictEqual(await p.evaluate('calls.slice(-1)[0]'), 'kit-ten:10', 'a tap on the tenth action runs it');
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
