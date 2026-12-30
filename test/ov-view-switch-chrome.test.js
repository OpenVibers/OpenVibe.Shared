'use strict';
const serveCss = require('./helpers/serve-css');
// The view switcher remembered per place (R1220-0803-2): one thread of content shown as channel,
// forum, media grid or feed (renderers: ov-thread views, #912); this is only the switch. In real Chrome:
//   - a [data-ov-view-switch] builds its radiogroup; the remembered view for its place wins on load;
//   - choosing writes the place's memory, sets data-view, fires ov-view-change and calls onChange;
//   - arrow keys move and choose; a pre-rendered set of buttons is adopted, not duplicated;
//   - another place remembers its own view; detach puts the element back; late-added switches attach.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

const ROOT = path.join(__dirname, '..');
assert.ok(require('../files').isBrowserFile('ov-view-switch.js') && require('../files').isBrowserFile('ov-view-switch.css'), 'sites serve the switcher and its sheet');
assert.strictEqual(require('../package.json').exports['./ov-view-switch'], './ov-view-switch.js', 'the package exports it');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-view-switch-chrome: source checks passed; browser part skipped (no Chrome)'); process.exit(0); }

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">
<style>:root{color-scheme:dark;--text-primary:#f0f2f6;--text-secondary:#a7b3c9;--accent:#2dd4bf;--on-accent:#06251f;--bg-card:#151923;--border:#26314d}body{margin:0;padding:20px;background:#0b1220;color:#f0f2f6;font:15px system-ui}</style>
<div id="sw-a" data-ov-view-switch data-ov-place="media:forum:42"></div>
<div id="sw-b" data-ov-view-switch data-ov-place="live:channel:alex" data-ov-view="forum">
  <button type="button" data-ov-view-value="channel">Channel</button><span id="b-mid">·</span>
  <button type="button" data-ov-view-value="forum">Forum</button>
</div>
<div id="sw-c"></div>
<div id="sw-d" data-ov-view-switch data-ov-place="empty:1"><span class="ov-vs-group" data-ov-vs-group></span></div>
<div id="sw-e" data-ov-view-switch data-ov-place="dis:1">
  <button type="button" data-ov-view-value="channel" disabled>Channel</button>
  <button type="button" data-ov-view-value="forum">Forum</button>
  <button type="button" data-ov-view-value="media" disabled>Media grid</button>
  <button type="button" data-ov-view-value="feed">Feed</button>
</div>
<div id="sw-f" data-ov-view-switch data-ov-place="broken:1"></div>
<div id="sw-g"></div>
<div id="sw-h" data-ov-view-switch data-ov-place="h:1" data-ov-views="channel,go">
  <div data-ov-vs-group role="radiogroup" aria-label="Authored"><button type="button" data-ov-view-value="channel">Channel</button><button type="button" data-ov-view-value="go">Go</button></div>
</div>
<div id="sw-i" data-ov-view-switch data-ov-place="i:1" data-ov-views="channel,forum,feed">
  <div id="i-group" data-ov-vs-group><button type="button" data-ov-view-value="channel">Channel</button><button type="button" class="keep" tabindex="0" data-ov-view-value="forum">Forum</button><button type="button" data-ov-view-value="feed">Feed</button></div>
</div>
<div id="sw-j" data-ov-view-switch data-ov-place="j:1" data-ov-views="channel,feed">
  <button type="button" data-ov-view-value="channel">Channel</button><button type="button" id="j-extra" data-ov-view-value="forum">Forum</button><button type="button" data-ov-view-value="feed">Feed</button>
</div>
<div id="sw-k"></div>
<div id="sw-l" data-ov-view-switch data-ov-place="l:1" data-ov-views="channel,forum,feed">
  <fieldset id="l-on"><div data-ov-vs-group role="radiogroup" aria-label="L"><button type="button" data-ov-view-value="channel">Channel</button><button type="button" data-ov-view-value="forum">Forum</button><button type="button" data-ov-view-value="feed">Feed</button></div></fieldset>
  <fieldset id="l-off" disabled></fieldset>
</div>
<script>
localStorage.setItem('ov-view:media:forum:42', 'feed');
localStorage.setItem('ov-view:dis:1', 'channel');
window.__ev = [];
document.addEventListener('ov-view-change', (e) => window.__ev.push({ place: e.detail.place, view: e.detail.view }));
window.__handleA = null;
</script>
<script src="/ov-view-switch.js"></script>
<script>
window.__handleA = OpenVibeViewSwitch.attach(document.getElementById('sw-c'), { place: 'media:forum:99', views: ['channel', 'feed'], value: 'feed' });
</script>`;

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    if (req.url === '/ov-view-switch.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, 'ov-view-switch.js'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const state = (sel) => `(() => { const el = document.querySelector('${sel}'); if (!el) return null;
    const btns = [...el.querySelectorAll('[data-ov-view-value]')];
    return { n: btns.length, values: btns.map((b) => b.getAttribute('data-ov-view-value')),
        checked: btns.find((b) => b.getAttribute('aria-checked') === 'true')?.getAttribute('data-ov-view-value') ?? null,
        view: el.dataset.view || null, groupRole: el.querySelector('[role="radiogroup"]')?.getAttribute('role') || null,
        focused: document.activeElement?.getAttribute?.('data-ov-view-value') || null }; })()`;

// Independent moves need not share the mount's document/shadow tree. Use real focus events,
// a real pointer click and untracked destinations; keep one failed check from hiding the rest.
async function crossRootMatrix(p, width, label) {
    const failures = [];
    for (const mode of ['document', 'open', 'closed']) {
        const eq = (actual, expected, detail) => {
            try { assert.deepStrictEqual(actual, expected, label + ' ' + mode + ': ' + detail); }
            catch (err) { failures.push(err.message); }
        };
        await p.evaluate(`(() => {
            const shell = document.createElement('div'); document.body.append(shell);
            const destHost = document.createElement('div'); document.body.append(destHost);
            const laterHost = document.createElement('div'); document.body.append(laterHost);
            const initial = ${JSON.stringify(mode)} === 'document' ? shell : shell.attachShadow({ mode: ${JSON.stringify(mode)} });
            const dest = destHost.attachShadow({ mode: ${JSON.stringify(mode)} === 'open' ? 'closed' : 'open' });
            const later = laterHost.attachShadow({ mode: 'closed' });
            initial.innerHTML = '<div id=mount><button type=button id=a data-ov-view-value=channel>Channel</button><button type=button id=b data-ov-view-value=forum>Forum</button></div><fieldset id=disabled disabled></fieldset><button id=outside>Outside</button><div id=blank style="position:fixed;right:0;bottom:0;width:50px;height:40px;z-index:9999"></div>';
            dest.innerHTML = '<fieldset id=field></fieldset><div id=other-mount></div><button id=next>Next</button>';
            const q = (root, id) => root.querySelector('#' + id);
            const mount = q(initial, 'mount'), a = q(initial, 'a'), b = q(initial, 'b');
            const field = q(dest, 'field'), disabled = q(initial, 'disabled');
            const outside = q(initial, 'outside'), blank = q(initial, 'blank'), next = q(dest, 'next');
            const savedBlur = { value: function () { return HTMLElement.prototype.blur.call(this); }, configurable: true, writable: false, enumerable: true };
            Object.defineProperty(a, 'blur', savedBlur);
            const handle = OpenVibeViewSwitch.attach(mount, { views: ['channel', 'forum'] });
            window.__cross = { shell, destHost, laterHost, later, initial, dest, mount, a, b, field, disabled,
                outside, blank, next, savedBlur, handle,
                reset() { initial.append(mount); mount.prepend(a); a.disabled = field.disabled = false;
                    a.removeAttribute('aria-disabled'); handle.select('channel'); a.focus(); },
                snap() { const focus = [a, b, outside, next].find(n => n.getRootNode().activeElement === n);
                    return [handle.value, focus?.id || null, a.tabIndex, b.tabIndex, a.getAttribute('aria-checked')]; }
            };
            __cross.reset();
        })()`);
        const run = (body) => p.evaluate(`(() => { const x = __cross; ${body} })()`);
        const snap = () => p.evaluate('new Promise(done => setTimeout(() => done(__cross.snap()), 0))');

        await run('x.a.blur(); x.disabled.append(x.a);');
        eq(await snap(), ['forum', null, -1, 0, 'false'], 'explicit blur plus same-task disabling move does not refocus');
        await run('x.reset(); x.a.blur(); x.a.disabled = true;');
        eq(await snap(), ['forum', null, -1, 0, 'false'], 'explicit blur plus same-task direct disable does not refocus');
        await run('x.reset(); x.a.blur();');
        await run('x.a.disabled = true;');
        eq(await snap(), ['forum', null, -1, 0, 'false'], 'explicit blur plus later direct disable does not refocus');
        await run('x.reset(); x.a.blur();');
        await run('x.disabled.append(x.a);');
        eq(await snap(), ['forum', null, -1, 0, 'false'], 'explicit blur plus later disabling move does not refocus');
        await run('x.reset(); x.outside.focus(); x.disabled.append(x.a);');
        eq(await snap(), ['forum', 'outside', -1, 0, 'false'], 'focus on an authored sibling survives a disabling move');
        await run('x.reset(); x.next.focus(); x.disabled.append(x.a);');
        eq(await snap(), ['forum', 'next', -1, 0, 'false'], 'focus in the other root survives a disabling move');
        await run("x.reset(); x.blank.addEventListener('click', () => x.disabled.append(x.a), { once: true });");
        const point = { x: width - 20, y: 780, button: 'left', clickCount: 1 };
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });
        eq(await snap(), ['forum', null, -1, 0, 'false'], 'a real blank click with a disabling click handler does not refocus');
        await run("x.reset(); x.shell.append(document.createElement('i')); x.disabled.append(x.a);");
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'a genuine same-task disabling move still hands off focus');

        const pressBlank = async () => {
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });
        };
        const focusOnFallback = ['forum', 'b', -1, 0, 'false'];
        const focusGivenUp = ['forum', null, -1, 0, 'false'];
        for (const press of ['pointerdown', 'mousedown']) {
            const listen = (body) => `x.blank.addEventListener('${press}', (e) => { ${body} }, { once: true });`;
            const cancel = listen('e.preventDefault();');
            for (const [mutation, disable] of [['move', 'x.disabled.append(x.a);'], ['direct', 'x.a.disabled = true;']]) {
                for (const [order, listeners, expected] of [
                    ['early cancel', cancel + listen(disable), focusOnFallback],
                    ['late cancel', listen(disable) + cancel, focusOnFallback],
                    ['not cancelled', listen(disable), focusGivenUp],
                ]) {
                    // Two separate listeners are essential: Chromium can deliver both focusout
                    // and mutation callbacks before the later listener cancels a native press.
                    await run('x.reset(); ' + listeners);
                    await pressBlank();
                    eq(await snap(), expected, `same-turn ${mutation}, ${press}, ${order}`);
                }

                for (const cancelled of [true, false]) {
                    await run('x.reset(); ' + (cancelled ? cancel : ''));
                    await pressBlank();
                    eq(await snap(), ['channel', cancelled ? 'a' : null, 0, -1, 'true'],
                        `before later ${mutation}, ${press}, ${cancelled ? 'cancelled' : 'not cancelled'}`);
                    await run(disable);
                    eq(await snap(), cancelled ? focusOnFallback : focusGivenUp,
                        `later ${mutation}, ${press}, ${cancelled ? 'cancelled' : 'not cancelled'}`);
                }
            }

            await run('x.reset(); ' + listen('x.a.blur(); x.disabled.append(x.a);') + cancel);
            await pressBlank();
            eq(await snap(), focusGivenUp, `intentional blur before move still wins after late ${press} cancel`);

            await run('x.reset(); ' + listen('x.disabled.append(x.a);') + listen('e.preventDefault(); x.outside.focus();'));
            await pressBlank();
            eq(await snap(), ['forum', 'outside', -1, 0, 'false'], `late ${press} cancel must not steal newer outside focus`);
        }

        await run(`x.reset(); x.writes = x.redraws = 0;
            x.observer = new MutationObserver((records) => {
                x.writes += records.length;
                // A reactive page may respond to a view mutation with another DOM update.
                if (++x.redraws <= 6) x.initial.append(document.createElement('i'));
            });
            x.observer.observe(x.mount, { attributes: true, subtree: true,
                attributeFilter: ['data-view', 'aria-checked', 'tabindex'] });
            x.initial.append(document.createElement('i'));`);
        await snap();
        eq(await run('x.observer.disconnect(); return [x.writes, x.redraws];'), [0, 0],
            'unrelated DOM updates do not rewrite switch state or cause redraws');

        await run("x.reset(); x.field.append(x.a); x.a.focus(); x.a.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true, cancelable: true }));");
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'an independently moved radio keeps arrow navigation');
        await run('x.handle.select(\'channel\'); x.a.focus(); x.a.disabled = true;');
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'a direct disable in the second root repairs checked, Tab and focus');
        await run('x.a.disabled = false; x.handle.select(\'channel\'); x.a.focus(); x.field.disabled = true;');
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'an ancestor toggle in the second root repairs checked, Tab and focus');
        await run('x.field.disabled = false; x.handle.select(\'channel\'); x.a.focus(); x.a.remove();');
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'removing the selected radio leaves a usable Tab stop');
        await run('x.a.tabIndex = 2; x.later.append(x.a);');
        try {
            await h.eventually(async () => assert.strictEqual(await run("return x.a.tabIndex;"), -1), { timeout: 1200 });
        } catch (err) { failures.push(label + ' ' + mode + ': delayed insertion preserves ownership: ' + err.message); }
        await run("x.handle.select('channel'); x.a.focus(); x.a.setAttribute('aria-disabled', 'true');");
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'a delayed insertion into an unseen closed root observes later changes');
        await run("x.a.removeAttribute('aria-disabled'); x.dest.querySelector('#other-mount').append(x.mount); x.a.focus(); x.a.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, composed: true, cancelable: true }));");
        eq(await snap(), ['forum', 'b', -1, 0, 'false'], 'whole-switch move keeps navigation from the separately owned radio');
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
        eq(await snap(), ['forum', 'next', -1, 0, 'false'], 'native Tab continues from the moved mount');
        eq(await run(`x.handle.detach(); const d = Object.getOwnPropertyDescriptor(x.a, 'blur');
            const restored = [d.value === x.savedBlur.value, d.configurable, d.writable, d.enumerable,
                x.a.hasAttribute('role'), x.a.hasAttribute('tabindex'), Object.hasOwn(x.b, 'blur')];
            x.shell.remove(); x.destHost.remove(); x.laterHost.remove(); delete window.__cross;
            return restored;`), [true, true, false, true, false, false, false], 'detach restores the authored method and radio attributes');
    }
    return failures;
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-view-switch-'));
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 900, height: 700 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/`, { maxMs: 6000 });
        await pause(400);

        // A: remembered feed wins over the default first view; four choices built.
        let a = await p.evaluate(state('#sw-a'));
        assert.deepStrictEqual(a.values, ['channel', 'forum', 'media', 'feed'], `A builds the four views (${JSON.stringify(a.values)})`);
        assert.strictEqual(a.checked, 'feed', 'A opens on the remembered view');
        assert.strictEqual(a.view, 'feed');
        assert.strictEqual(a.groupRole, 'radiogroup');

        // B: pre-rendered buttons adopted (still two), data-ov-view honoured.
        let b = await p.evaluate(state('#sw-b'));
        assert.strictEqual(b.n, 2, `B keeps its two buttons (${b.n})`);
        assert.strictEqual(b.checked, 'forum', 'B opens on its data-ov-view');

        // C: explicit attach with options.
        let c = await p.evaluate(state('#sw-c'));
        assert.deepStrictEqual(c.values, ['channel', 'feed']);
        assert.strictEqual(c.checked, 'feed', 'C honours the attach value');

        // Choose Forum on A by click: memory, dataset, event.
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="forum"]').click()`);
        await pause(150);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.checked, 'forum');
        assert.strictEqual(a.view, 'forum', 'data-view follows the choice');
        const stored = await p.evaluate(`localStorage.getItem('ov-view:media:forum:42')`);
        assert.strictEqual(stored, 'forum', 'the choice is remembered for the place');
        const evs = await p.evaluate(`window.__ev`);
        assert.deepStrictEqual(evs.filter((e) => e.place === 'media:forum:42'), [{ place: 'media:forum:42', view: 'forum' }], `ov-view-change fired once with the place (${JSON.stringify(evs)})`);

        // A real double click, or pressing the current view again, is not a second change:
        // a page that rebuilds its thread on ov-view-change must not rebuild it twice.
        const fz = await p.evaluate(`(() => { const r = document.querySelector('#sw-a [data-ov-view-value="forum"]').getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
        for (const clickCount of [1, 2]) {
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fz.x, y: fz.y, button: 'left', clickCount });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fz.x, y: fz.y, button: 'left', clickCount });
        }
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="forum"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))`);
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="channel"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))`);
        await pause(150);
        assert.deepStrictEqual((await p.evaluate(`window.__ev`)).filter((e) => e.place === 'media:forum:42').map((e) => e.view), ['forum', 'channel'],
            'a double click on the current view and a repeated Home each change nothing and fire nothing');
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="forum"]').click()`);
        // A silent move (the shown choice was disabled) still lets the page hear the next press of the new choice.
        const silent = await p.evaluate(`(async () => {
            const box = document.createElement('div'); box.innerHTML = '<button type="button" data-ov-view-value="channel">C</button><button type="button" data-ov-view-value="forum">F</button>';
            document.body.append(box); const seen = [];
            const hd = OpenVibeViewSwitch.attach(box, { views: ['channel', 'forum'], value: 'forum', onChange: (v) => seen.push(v) });
            box.querySelector('[data-ov-view-value="forum"]').disabled = true;
            await new Promise((ok) => setTimeout(ok, 50));
            const moved = hd.value;
            box.querySelector('[data-ov-view-value="channel"]').click();
            box.querySelector('[data-ov-view-value="channel"]').click();
            hd.detach(); box.remove();
            return { moved, seen };
        })()`);
        assert.deepStrictEqual(silent, { moved: 'channel', seen: ['channel'] }, 'after a silent move the first press of the new view is announced once');

        // Arrow keys move and choose (radiogroup pattern), focus follows.
        await p.evaluate(`document.querySelector('#sw-a [data-ov-view-value="forum"]').focus()`);
        await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`);
        await pause(150);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.checked, 'media', 'ArrowRight chooses the next view');
        assert.strictEqual(a.focused, 'media', 'focus moved with the choice');

        // Places remember independently.
        assert.strictEqual(await p.evaluate(`localStorage.getItem('ov-view:live:channel:alex')`), null, 'B untouched by A\'s choices');
        assert.strictEqual(await p.evaluate(`OpenVibeViewSwitch.remembered('media:forum:42')`), 'media', 'remembered() reads the place (the keyboard choice)');

        // Detach A: built buttons go, the element is back as it was; re-attach finds the memory again.
        await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-a')).detach()`);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.n, 0, 'detach removes the built group');
        assert.strictEqual(a.view, null, 'detach clears data-view');
        await p.evaluate(`OpenVibeViewSwitch.scan(document)`);
        a = await p.evaluate(state('#sw-a'));
        assert.strictEqual(a.checked, 'media', 're-attach restores the remembered view');

        // A switch added later attaches itself (the observer), with its own memory.
        await p.evaluate(`localStorage.setItem('ov-view:late:1', 'feed');
            const d = document.createElement('div'); d.id = 'sw-late'; d.setAttribute('data-ov-view-switch', ''); d.setAttribute('data-ov-place', 'late:1');
            document.body.appendChild(d)`);
        await pause(500);
        const d = await p.evaluate(state('#sw-late'));
        assert.strictEqual(d.checked, 'feed', 'a late-added switch attaches on its remembered view');

        // Round 2: adopted controls are themed like built ones (coarse pointers get 44px), and
        // detach puts them back exactly as found — parent, order, roles, tabindex.
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await h.eventually(async () => assert.ok(await p.evaluate(`matchMedia('(pointer: coarse)').matches`), 'a touch screen'), { timeout: 6000, every: 50 });
        const adoptedSize = await p.evaluate(`(() => { const b = document.querySelector('#sw-b [data-ov-view-value="forum"]'); const r = b.getBoundingClientRect();
            return { h: r.height, bg: getComputedStyle(b).backgroundColor }; })()`);
        assert.ok(adoptedSize.h >= 44, `adopted button is a 44px touch target (${adoptedSize.h}px)`);
        if (await p.evaluate("CSS.supports('color', 'contrast-color(black)')")) {
            assert.strictEqual(adoptedSize.bg, 'rgb(45, 212, 191)', 'the checked adopted button wears the accent theme');
        }
        await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-b')).detach()`);
        const bBack = await p.evaluate(`(() => { const el = document.getElementById('sw-b');
            return { kids: [...el.children].map((c) => c.id || c.getAttribute('data-ov-view-value') || c.tagName),
                roles: [...el.querySelectorAll('[data-ov-view-value]')].map((x) => x.getAttribute('role')),
                tabs: [...el.querySelectorAll('[data-ov-view-value]')].map((x) => x.getAttribute('tabindex')),
                grp: !!el.querySelector('[data-ov-vs-group]') }; })()`);
        assert.deepStrictEqual(bBack.kids, ['channel', 'b-mid', 'forum'], `adopted buttons restored in order (${JSON.stringify(bBack.kids)})`);
        assert.deepStrictEqual(bBack.roles, [null, null], 'roles removed again');
        assert.deepStrictEqual(bBack.tabs, [null, null], 'tabindex removed again');
        assert.strictEqual(bBack.grp, false, 'the made group is gone');

        // Round 2: an authored but empty group does not retain generated controls after detach.
        assert.ok(await p.evaluate(`document.querySelectorAll('#sw-d [data-ov-view-value]').length`) >= 4, 'D generated into the authored group');
        await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-d')).detach()`);
        assert.strictEqual(await p.evaluate(`document.querySelectorAll('#sw-d [data-ov-view-value]').length`), 0, 'detach clears generated controls from the authored group');
        assert.ok(await p.evaluate(`!!document.querySelector('#sw-d [data-ov-vs-group]')`), 'the authored group itself stays');

        // Round 2: disabled choices are skipped on restore, by the API and by keyboard; the
        // tab stop lands on the first usable choice, never a disabled one.
        let e = await p.evaluate(state('#sw-e'));
        assert.strictEqual(e.checked, 'forum', `remembered-but-disabled falls through to the first usable choice (${e.checked})`);
        const evBefore = (await p.evaluate(`window.__ev`)).length;
        assert.strictEqual(await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-e')).select('channel')`), false, 'the API refuses a disabled choice');
        assert.strictEqual((await p.evaluate(`window.__ev`)).length, evBefore, 'and fires nothing for it');
        await p.evaluate(`document.querySelector('#sw-e [data-ov-view-value="forum"]').focus()`);
        await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`);
        await pause(150);
        e = await p.evaluate(state('#sw-e'));
        assert.strictEqual(e.checked, 'feed', 'ArrowRight skips the disabled media choice');
        await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }))`);
        await pause(150);
        e = await p.evaluate(state('#sw-e'));
        assert.strictEqual(e.checked, 'forum', 'Home lands on the first enabled choice, not the disabled first button');
        assert.strictEqual(e.focused, 'forum', 'the tab stop is usable');

        // Round 2: storage that reads but refuses writes still keeps the visit's latest choice.
        await p.evaluate(`window.__realSet = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) { if (String(k) === 'ov-view:broken:1') throw new Error('quota'); return window.__realSet.call(this, k, v); }`);
        await p.evaluate(`document.querySelector('#sw-f [data-ov-view-value="forum"]').click()`);
        await pause(150);
        assert.strictEqual(await p.evaluate(`OpenVibeViewSwitch.remembered('broken:1')`), 'forum', 'the latest choice survives a refusing write');
        await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-f')).detach();
            OpenVibeViewSwitch.scan(document);
            Storage.prototype.setItem = window.__realSet`);
        const f = await p.evaluate(state('#sw-f'));
        assert.strictEqual(f.checked, 'forum', 're-attach restores from the visit memory');

        // Round 2: detach is idempotent, and detaching from inside onChange does not throw.
        const nested = await p.evaluate(`(() => { try {
            const h = OpenVibeViewSwitch.attach(document.getElementById('sw-g'), { place: 'nest:1', onChange: () => h.detach() });
            document.querySelector('#sw-g [data-ov-view-value="forum"]').click();
            h.detach();
            return { ok: true, left: document.querySelectorAll('#sw-g [data-ov-view-value]').length };
        } catch (err) { return { ok: false, err: String(err) }; } })()`);
        assert.deepStrictEqual(nested, { ok: true, left: 0 }, `nested + repeated detach is safe (${JSON.stringify(nested)})`);

        // Round 3: an authored group without our class is still styled (44px both dimensions on
        // coarse, short labels included), and checked text keeps ≥4.5:1 under raw Vibe tokens
        // (no --on-accent / --accent-strong derived yet).
        const hSizes = await p.evaluate(`[...document.querySelectorAll('#sw-h [data-ov-view-value]')].map((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; })`);
        for (const s of hSizes) assert.ok(s.w >= 44 && s.h >= 44, `authored-group control is 44px both ways (${JSON.stringify(s)})`);
        const vibeRatio = await p.evaluate(`(() => { const host = document.getElementById('sw-h');
            host.style.setProperty('--accent', '#3b82f6'); host.style.setProperty('--accent-dark', '#1d4ed8');
            host.style.removeProperty('--on-accent'); host.style.removeProperty('--accent-strong'); host.style.removeProperty('--on-accent-strong');
            const b = host.querySelector('[aria-checked="true"]'); const cs = getComputedStyle(b);
            const lum = (c) => { const m = c.match(/[\\d.]+/g).slice(0, 3).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
            const L1 = lum(cs.color), L2 = lum(cs.backgroundColor);
            return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); })()`);
        assert.ok(vibeRatio >= 4.5, `checked text contrast under raw Vibe tokens (${vibeRatio.toFixed(2)}:1)`);

        // Round 3: detach restores the authored group and buttons exactly — group ARIA/class,
        // adjacent order, pre-existing class and tabindex.
        await p.evaluate(`OpenVibeViewSwitch.attach(document.getElementById('sw-i')).detach()`);
        const iBack = await p.evaluate(`(() => { const g = document.getElementById('i-group');
            return { role: g.getAttribute('role'), aria: g.getAttribute('aria-label'), cls: g.className,
                kids: [...g.children].map((c) => c.getAttribute('data-ov-view-value')),
                forum: (() => { const b = g.querySelector('[data-ov-view-value="forum"]'); return { cls: b.className, tab: b.getAttribute('tabindex'), role: b.getAttribute('role'), checked: b.getAttribute('aria-checked') }; })() }; })()`);
        assert.strictEqual(iBack.role, null, 'group role removed again');
        assert.strictEqual(iBack.aria, null, 'group aria-label removed again');
        assert.strictEqual(iBack.cls, '', 'group class restored');
        assert.deepStrictEqual(iBack.kids, ['channel', 'forum', 'feed'], 'adjacent authored buttons keep their order');
        assert.deepStrictEqual(iBack.forum, { cls: 'keep', tab: '0', role: null, checked: null }, 'button class/tabindex restored, injected attrs removed');

        // Round 3: authored buttons outside the configured views are not adopted as radios.
        const jExtra = await p.evaluate(`(() => { const b = document.getElementById('j-extra');
            return { role: b.getAttribute('role'), checked: b.getAttribute('aria-checked'), inGroup: !!b.closest('[data-ov-vs-group]') }; })()`);
        assert.deepStrictEqual(jExtra, { role: null, checked: null, inGroup: false }, `unlisted authored button untouched (${JSON.stringify(jExtra)})`);

        // Round 3: disabling the selected choice after attach moves selection, tab stop and focus
        // to an allowed usable choice; re-enabling does not steal selection back.
        await p.evaluate(`window.__handleK = OpenVibeViewSwitch.attach(document.getElementById('sw-k'), { place: 'k:1', views: ['channel', 'forum', 'feed'] });
            document.querySelector('#sw-k [data-ov-view-value="forum"]').focus();
            window.__handleK.select('forum');
            document.querySelector('#sw-k [data-ov-view-value="forum"]').focus();`);
        await pause(150);
        await p.evaluate(`document.querySelector('#sw-k [data-ov-view-value="forum"]').disabled = true`);
        await pause(300);
        const k = await p.evaluate(`(() => { const el = document.getElementById('sw-k');
            const btns = [...el.querySelectorAll('[data-ov-view-value]')];
            return { checked: btns.find((b) => b.getAttribute('aria-checked') === 'true')?.getAttribute('data-ov-view-value') ?? null,
                tabs: btns.map((b) => b.tabIndex), focused: document.activeElement?.getAttribute?.('data-ov-view-value') || null, view: el.dataset.view || null }; })()`);
        assert.strictEqual(k.checked, 'channel', `selection moves off the disabled choice (${k.checked})`);
        assert.deepStrictEqual(k.tabs, [0, -1, -1], 'the usable choice holds the tab stop');
        assert.strictEqual(k.focused, 'channel', 'focus follows to the usable choice');
        await p.evaluate(`document.querySelector('#sw-k [data-ov-view-value="forum"]').disabled = false`);
        await pause(200);
        const k2 = await p.evaluate(`document.querySelector('#sw-k [data-ov-view-value]') && document.getElementById('sw-k').dataset.view`);
        assert.strictEqual(k2, 'channel', 're-enabling does not steal the selection back');

        // Dot follow-up on #937: moving an existing switch between fieldsets refreshes its
        // disabled state — selection and tab stop leave a now-disabled choice, and the new
        // fieldset's own disabled toggle is watched from then on.
        const lState = () => p.evaluate(`(() => { const el = document.getElementById('sw-l');
            const btns = [...el.querySelectorAll('[data-ov-view-value]')];
            return { checked: btns.find((b) => b.getAttribute('aria-checked') === 'true')?.getAttribute('data-ov-view-value') ?? null,
                tabs: btns.map((b) => b.tabIndex), view: el.dataset.view || null }; })()`);
        assert.deepStrictEqual(await lState(), { checked: 'channel', tabs: [0, -1, -1], view: 'channel' }, 'starts usable in the enabled fieldset');
        await p.evaluate(`document.getElementById('l-off').appendChild(document.querySelector('#l-on [data-ov-vs-group]'))`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: null, tabs: [-1, -1, -1], view: 'channel' }, 'moved into a disabled fieldset: nothing checked, no tab stop');
        await p.evaluate(`document.getElementById('l-on').appendChild(document.querySelector('#l-off [data-ov-vs-group]'))`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: 'channel', tabs: [0, -1, -1], view: 'channel' }, 'moved back: first usable choice restored with its tab stop');
        await p.evaluate(`document.getElementById('l-on').disabled = true`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: null, tabs: [-1, -1, -1], view: 'channel' }, 'the destination fieldset\u2019s own toggle refreshes the switch');
        await p.evaluate(`document.getElementById('l-on').disabled = false`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: 'channel', tabs: [0, -1, -1], view: 'channel' }, 'and re-enabling it restores the first usable choice');

        // Round on #943: enclosing moves (the switch's own parent never changes), first-legend
        // reordering, a focused radio moved into a disabled fieldset, and arrows after a radio
        // leaves its authored group.
        await p.evaluate(`document.getElementById('l-off').appendChild(document.getElementById('l-on'))`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: null, tabs: [-1, -1, -1], view: 'channel' }, 'enclosing move into a disabled fieldset refreshes: nothing checked, no tab stop');
        await p.evaluate(`document.getElementById('sw-l').appendChild(document.getElementById('l-on'))`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: 'channel', tabs: [0, -1, -1], view: 'channel' }, 'enclosing move back restores the first usable choice');
        // A form turns its fieldset off while it saves: the person's chosen view stays the view
        // (the page still shows it) and is the one checked again afterwards, not the first.
        await p.evaluate(`document.querySelector('#sw-l [data-ov-view-value="forum"]').click()`);
        await p.evaluate(`document.getElementById('l-on').disabled = true`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: null, tabs: [-1, -1, -1], view: 'forum' }, 'saving: nothing to press, the chosen view kept');
        await p.evaluate(`document.getElementById('l-on').disabled = false`);
        await pause(300);
        assert.deepStrictEqual(await lState(), { checked: 'forum', tabs: [-1, 0, -1], view: 'forum' }, 'saved: the chosen view comes back, not the first');

        await p.evaluate(`(() => {
            const wrap = document.createElement('div'); wrap.id = 'sw-lg';
            wrap.innerHTML = '<fieldset id="lg-fs" disabled><legend id="lg-a"><button type="button" data-ov-view-value="forum" id="lg-forum">Forum</button></legend><legend id="lg-b">B</legend><div><button type="button" data-ov-view-value="channel" id="lg-channel">Channel</button></div></fieldset>';
            wrap.setAttribute('data-ov-view-switch', ''); wrap.setAttribute('data-ov-place', 'lg:1'); wrap.setAttribute('data-ov-views', 'channel,forum');
            document.body.appendChild(wrap);
        })()`);
        await pause(300);
        const lgState = () => p.evaluate(`(() => { const el = document.getElementById('sw-lg');
            const btns = [...el.querySelectorAll('[data-ov-view-value]')];
            return { checked: btns.find((b) => b.getAttribute('aria-checked') === 'true')?.getAttribute('data-ov-view-value') ?? null,
                tabs: btns.map((b) => b.tabIndex), view: el.dataset.view || null,
                forumNativeDisabled: document.getElementById('lg-forum').matches(':disabled') }; })()`);
        assert.deepStrictEqual(await lgState(), { checked: 'forum', tabs: [0, -1], view: 'forum', forumNativeDisabled: false }, 'first-legend radio is exempt from its fieldset and usable');
        await p.evaluate(`document.getElementById('lg-fs').appendChild(document.getElementById('lg-a'))`);
        await pause(300);
        assert.deepStrictEqual(await lgState(), { checked: null, tabs: [-1, -1], view: 'forum', forumNativeDisabled: true }, 'legend reordered behind another legend: the radio becomes disabled and refreshes out');
        await p.evaluate(`document.getElementById('lg-fs').insertBefore(document.getElementById('lg-a'), document.getElementById('lg-b'))`);
        await pause(300);
        assert.deepStrictEqual(await lgState(), { checked: 'forum', tabs: [0, -1], view: 'forum', forumNativeDisabled: false }, 'legend restored first: the radio is usable again');

        await p.evaluate(`document.querySelector('#sw-l [data-ov-view-value="channel"]').focus()`);
        await p.evaluate(`(() => { const fs = document.createElement('fieldset'); fs.id = 'l-box'; fs.disabled = true; document.body.appendChild(fs);
            fs.appendChild(document.querySelector('#sw-l [data-ov-view-value="channel"]')); })()`);
        await h.eventually(async () => assert.deepStrictEqual(
            await p.evaluate(`[document.activeElement && document.activeElement.getAttribute('data-ov-view-value'), document.getElementById('sw-l').dataset.view]`), ['forum', 'forum'],
            'focused radio moved into a disabled fieldset hands focus and selection to the first usable choice'));
        await p.evaluate(`document.querySelector('#sw-l [data-ov-vs-group]').appendChild(document.querySelector('#l-box [data-ov-view-value="channel"]'))`);
        await pause(300);
        assert.strictEqual((await lState()).checked, 'forum', 'moving it back enabled does not steal the selection back');

        await p.evaluate(`(() => { const el = document.getElementById('sw-l');
            el.appendChild(el.querySelector('[data-ov-view-value="feed"]'));
            el.querySelector('[data-ov-view-value="forum"]').focus(); })()`);
        await p.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`);
        await pause(200);
        assert.deepStrictEqual(await p.evaluate(`[document.getElementById('sw-l').dataset.view, document.activeElement.getAttribute('data-ov-view-value')]`), ['feed', 'feed'], 'arrow navigation still works for a radio moved outside its authored group');

        // Round on #943 (round 3): a focused radio moved into a disabled fieldset AFTER
        // unrelated DOM work still hands off; a voluntary blur (clicking blank space) followed
        // by a later disable must not steal focus back.
        await p.evaluate(`(() => {
            const wrap = document.createElement('div'); wrap.id = 'sw-z';
            wrap.innerHTML = '<div data-ov-vs-group><button type="button" data-ov-view-value="channel" id="z-channel">Channel</button><fieldset id="z-fs"><button type="button" data-ov-view-value="forum" id="z-forum">Forum</button></fieldset><button type="button" data-ov-view-value="feed" id="z-feed">Feed</button></div>';
            wrap.setAttribute('data-ov-view-switch', ''); wrap.setAttribute('data-ov-place', 'z:1'); wrap.setAttribute('data-ov-views', 'channel,forum,feed');
            document.body.appendChild(wrap);
        })()`);
        await pause(300);
        await p.evaluate(`document.getElementById('z-channel').focus()`);
        await p.evaluate(`(() => { for (let i = 0; i < 3; i++) { const d = document.createElement('div'); d.textContent = 'unrelated ' + i; document.body.appendChild(d); } })()`);
        await pause(300);
        await p.evaluate(`(() => { const fs = document.createElement('fieldset'); fs.id = 'z-box'; fs.disabled = true; document.body.appendChild(fs);
            fs.appendChild(document.getElementById('z-channel')); })()`);
        await h.eventually(async () => assert.deepStrictEqual(
            await p.evaluate(`[document.activeElement && document.activeElement.getAttribute('data-ov-view-value'), document.getElementById('sw-z').dataset.view]`), ['forum', 'forum'],
            'delayed move after unrelated DOM work still hands focus and selection off'));
        await p.evaluate(`document.getElementById('z-forum').blur()`);
        await pause(150);
        await p.evaluate(`document.getElementById('z-fs').disabled = true`);
        await pause(300);
        assert.deepStrictEqual(await p.evaluate(`[document.activeElement === document.body, document.getElementById('sw-z').dataset.view]`), [true, 'feed'],
            'voluntary blur then a later disable moves selection but never steals focus back');
        await p.evaluate(`document.getElementById('z-fs').disabled = false`);
        await pause(200);

        // Explicit mounts: disabled changes before insertion, and inside a shadow root, resync.
        await p.evaluate(`(() => {
            const host = document.createElement('div'); host.id = 'z-shadow-host';
            const sh = host.attachShadow({ mode: 'open' });
            sh.innerHTML = '<div id="z-sh-sw" data-ov-view-switch data-ov-place="zsh:1" data-ov-views="channel,forum"><button type="button" data-ov-view-value="channel" id="zsh-channel">Channel</button><button type="button" data-ov-view-value="forum" id="zsh-forum">Forum</button></div><fieldset id="zsh-fs"></fieldset>';
            window.__zsh = { host, sh, sw: sh.getElementById('z-sh-sw') };
            OpenVibeViewSwitch.attach(window.__zsh.sw);
            sh.getElementById('zsh-channel').disabled = true; // before insertion
        })()`);
        await pause(200);
        await p.evaluate(`document.body.appendChild(window.__zsh.host)`);
        await pause(300);
        const zshState = () => p.evaluate(`(() => { const sw = window.__zsh.sw;
            const btns = [...sw.querySelectorAll('[data-ov-view-value]')];
            return { checked: btns.find((b) => b.getAttribute('aria-checked') === 'true')?.getAttribute('data-ov-view-value') ?? null, view: sw.dataset.view || null }; })()`);
        assert.deepStrictEqual(await zshState(), { checked: 'forum', view: 'forum' }, 'shadow mount: pre-insertion disable is reflected on insertion');
        await p.evaluate(`(() => { const fs = window.__zsh.sh.getElementById('zsh-fs'); fs.appendChild(window.__zsh.sw); fs.disabled = true; })()`);
        await pause(300);
        assert.deepStrictEqual(await zshState(), { checked: null, view: 'forum' }, 'shadow mount: enclosing fieldset toggle inside the shadow root resyncs');
        await p.evaluate(`window.__zsh.sh.getElementById('zsh-fs').disabled = false`);
        await pause(300);
        assert.deepStrictEqual(await zshState(), { checked: 'forum', view: 'forum' }, 'shadow mount: re-enable restores');


        // Round 4: actual nested markup; theme fill and inherited ink do not always form a pair.
        // Re-run the same ownership, keyboard and focus cases with both palettes and widths.
        const { BUILTIN_THEMES } = require('../builtin-themes');
        await p.evaluate("document.documentElement.dataset.ovMotion = 'off'");
        const rootFailures = [];
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            await p.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
            const vars = { ...BUILTIN_THEMES.find((t) => t.id === theme).variables };
            delete vars['--on-accent'];
            delete vars['--on-accent-strong'];
            delete vars['--accent-strong'];
            const label = `${width}px ${theme}`;
            await p.evaluate(`(() => {
                const box = document.createElement('form'); box.id = 'sw-matrix';
                for (const [key, value] of Object.entries(${JSON.stringify(vars)})) box.style.setProperty(key, value);
                box.innerHTML = '<div id="sw-owned"><div id="sw-authored" data-ov-vs-group><button id="sw-first" type="button" data-ov-view-value="channel">C</button><button id="sw-unlisted" type="button" data-ov-view-value="extra" class="authored" tabindex="0" style="padding:2px;font:11px system-ui">Other control</button><fieldset id="sw-field" disabled><legend><button id="sw-legend" type="button" data-ov-view-value="legend">Legend</button></legend><button id="sw-inside" type="button" data-ov-view-value="forum">Forum</button></fieldset><button id="sw-last" type="button" data-ov-view-value="feed">Feed</button></div></div><button id="sw-outside" type="button">Outside</button>';
                document.body.append(box);
                const owned = document.getElementById('sw-owned'), unlisted = document.getElementById('sw-unlisted');
                window.__matrix = {
                    oldKids: [...document.getElementById('sw-authored').children].map((b) => b.id),
                    oldOther: [unlisted.outerHTML, getComputedStyle(unlisted).fontSize, unlisted.getBoundingClientRect().height],
                    handle: OpenVibeViewSwitch.attach(owned, { place: 'matrix:${width}:${theme}', views: ['channel', 'forum', 'legend', 'feed'], value: 'forum' })
                };
            })()`);
            const first = await p.evaluate(`(() => {
                const box = document.querySelector('#sw-owned'), g = document.querySelector('#sw-authored'),
                    other = document.querySelector('#sw-unlisted'), b = document.querySelector('#sw-first');
                const paint = getComputedStyle(b), rgb = (s) => {
                    const ctx = document.createElement('canvas').getContext('2d'); ctx.fillStyle = s;
                    ctx.fillRect(0, 0, 1, 1); return Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3);
                };
                const lum = (c) => rgb(c).map((x) => { const s = x / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; })
                    .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
                const foreground = lum(paint.color), background = lum(paint.backgroundColor), r = b.getBoundingClientRect();
                return { contrast: (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05),
                    paint: [paint.backgroundColor, paint.color], size: [r.width, r.height], viewport: innerWidth, view: box.dataset.view,
                    inField: document.querySelector('#sw-inside').parentElement.id === 'sw-field',
                    nativeDisabled: document.querySelector('#sw-inside').matches(':disabled'), legendEnabled: !document.querySelector('#sw-legend').matches(':disabled'),
                    untouched: JSON.stringify(window.__matrix.oldOther) === JSON.stringify([other.outerHTML, getComputedStyle(other).fontSize, other.getBoundingClientRect().height]),
                    order: JSON.stringify(window.__matrix.oldKids) === JSON.stringify([...g.children].map((x) => x.id))
                };
            })()`);
            assert.ok(first.contrast >= 4.5, `${label}: inherited ink contrast is ${first.contrast.toFixed(2)}:1`);
            assert.ok(first.size.every((v) => v >= 44), `${label}: 44px switch target`);
            assert.strictEqual(first.viewport, width);
            assert.strictEqual(first.view, 'channel', `${label}: disabled authored default is skipped`);
            assert.ok(first.inField && first.nativeDisabled && first.legendEnabled, `${label}: native fieldset ownership and first legend exemption`);
            assert.ok(first.untouched && first.order, `${label}: preserve unlisted controls and the group's authored order`);
            const unlistedEvent = await p.evaluate(`(() => {
                const b = document.getElementById('sw-unlisted'); b.focus();
                const e = new KeyboardEvent('keydown', { key:'ArrowRight', bubbles:true, cancelable:true }); b.dispatchEvent(e);
                return [e.defaultPrevented, document.activeElement.id, window.__matrix.handle.value];
            })()`);
            assert.deepStrictEqual(unlistedEvent, [false, 'sw-unlisted', 'channel'], `${label}: leave authored keys alone`);
            assert.strictEqual(await p.evaluate("window.__matrix.handle.select('forum')"), false, `${label}: API refuses fieldset-disabled option`);
            await p.evaluate("document.getElementById('sw-first').focus()");
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
            assert.deepStrictEqual(await p.evaluate("[window.__matrix.handle.value, document.activeElement.id]"), ['legend', 'sw-legend']);
            await p.evaluate(`document.getElementById('sw-field').disabled = false;
                window.__matrix.handle.select('forum'); document.getElementById('sw-inside').focus();
                document.getElementById('sw-outside').focus(); window.__matrix.eventCount = window.__ev.length;
                document.getElementById('sw-field').disabled = true;`);
            await h.eventually(async () => assert.deepStrictEqual(
                await p.evaluate(`[window.__matrix.handle.value, document.activeElement.id, window.__ev.length === window.__matrix.eventCount,
                    localStorage.getItem('ov-view:matrix:${width}:${theme}')]`),
                ['channel', 'sw-outside', true, 'forum'], `${label}: disable after leaving does not take focus/write a choice`));
            await p.evaluate(`document.getElementById('sw-field').disabled = false;
                window.__matrix.handle.select('forum'); document.getElementById('sw-inside').focus();
                document.getElementById('sw-field').disabled = true;`);
            await h.eventually(async () => assert.deepStrictEqual(
                await p.evaluate("[window.__matrix.handle.value, document.activeElement.id]"), ['channel', 'sw-first'],
                `${label}: genuinely focused choice hands off through native fieldset disable`));
            await p.evaluate(`document.getElementById('sw-field').disabled = false;
                window.__matrix.handle.select('forum'); document.getElementById('sw-inside').focus();
                document.getElementById('sw-field').disabled = true;
                document.getElementById('sw-outside').focus(); document.getElementById('sw-outside').blur();`);
            await h.eventually(async () => assert.deepStrictEqual(
                await p.evaluate("[window.__matrix.handle.value, document.activeElement === document.body]"), ['channel', true],
                `${label}: a later external focus and blur cancels the handoff even after returning to body`));
            await p.evaluate("for (const id of ['sw-first','sw-legend','sw-last']) document.getElementById(id).disabled = true");
            await h.eventually(async () => assert.deepStrictEqual(
                await p.evaluate("[window.__matrix.handle.value, document.querySelectorAll('#sw-owned [aria-checked=true], #sw-owned .ov-vs-btn[tabindex=\"0\"]').length]"), ['channel', 0]));
            await p.evaluate("document.getElementById('sw-last').disabled = false");
            await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(
                "[window.__matrix.handle.value, document.getElementById('sw-last').getAttribute('aria-checked'), document.getElementById('sw-last').tabIndex]"),
                ['feed', 'true', 0], `${label}: re-enable from all disabled restores a coherent choice and tab stop`));
            assert.deepStrictEqual(await p.evaluate(`(() => {
                window.__matrix.handle.detach();
                const g = document.querySelector('#sw-authored'), b = document.querySelector('#sw-inside'), x = document.querySelector('#sw-unlisted');
                const result = [g.getAttribute('role'), g.getAttribute('class'), b.parentElement.id,
                    x.outerHTML === window.__matrix.oldOther[0], document.querySelector('#sw-owned').hasAttribute('data-view')];
                document.querySelector('#sw-matrix').remove(); return result;
            })()`), [null, null, 'sw-field', true, false]);

            // An actual blank click relinquishes focus before the formerly focused option moves.
            // Keep the expected focus contract in both document and shadow roots.
            await p.evaluate("(() => { const box = document.createElement('div'); box.id = 'vs-roots';"
                + "box.innerHTML = '<div id=vs-doc><button type=button data-ov-view-value=channel>Channel</button><button type=button data-ov-view-value=forum>Forum</button></div><fieldset id=vs-disabled disabled></fieldset><div id=vs-host></div><div id=vs-blank style=\"position:fixed;right:0;bottom:0;width:50px;height:40px;z-index:9999\"></div>';"
                + "document.body.append(box); const docMount = box.querySelector('#vs-doc');"
                + "const sh = box.querySelector('#vs-host').attachShadow({mode:" + JSON.stringify(theme === 'paper' ? 'open' : 'closed') + "});"
                + "sh.innerHTML = '<fieldset id=destination disabled></fieldset><button id=other type=button>Other</button>';"
                + "window.__roots = {box, sh, docMount, docHandle:OpenVibeViewSwitch.attach(docMount, {views:['channel','forum']}),"
                + "state(el,handle){ const buttons = [...el.querySelectorAll('[data-ov-view-value]')];"
                + "return [handle.value,buttons.map(b=>b.tabIndex),buttons.map(b=>b.getAttribute('aria-checked'))]; }};"
                + "docMount.firstElementChild.focus(); })()");
            const point = { x: width - 20, y: 780, button: 'left', clickCount: 1 };
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });
            assert.strictEqual(await p.evaluate('document.activeElement === document.body'), true, label + ': a blank click moves focus away');
            await p.evaluate("document.querySelector('#vs-disabled').append(__roots.docMount.firstElementChild)");
            await h.eventually(async () => assert.deepStrictEqual(
                await p.evaluate('[document.activeElement === document.body, __roots.docHandle.value]'), [true, 'forum'],
                label + ': a later disabling move must not reclaim a blank click'));

            // A detached mount can acquire a parent/root that neither it nor the document
            // could observe at attach. No unrelated mutation is used to wake these moves.
            await p.evaluate("(() => { const el = document.createElement('div');"
                + "el.innerHTML = '<fieldset id=inside><button id=ra type=button data-ov-view-value=channel>Channel</button></fieldset><button id=rb type=button data-ov-view-value=forum>Forum</button>';"
                + "__roots.el = el; __roots.handle = OpenVibeViewSwitch.attach(el, {views:['channel','forum']});"
                + "const outer = document.createElement('fieldset'); outer.disabled = true;"
                + "__roots.outer = outer; __roots.a = el.querySelector('#ra'); __roots.b = el.querySelector('#rb'); })()");
            await p.evaluate('__roots.outer.append(__roots.el)');
            const rootState = () => p.evaluate('__roots.state(__roots.el,__roots.handle)');
            await h.eventually(async () => assert.deepStrictEqual(await rootState(), ['channel', [-1, -1], ['false', 'false']],
                label + ': a new private detached fieldset settles disabled without unrelated DOM work'));
            await p.evaluate('__roots.outer.disabled=false');
            await h.eventually(async () => assert.deepStrictEqual(await rootState(), ['channel', [0, -1], ['true', 'false']],
                label + ': observe the new detached ancestor after a move'));

            await p.evaluate("(() => { const q = __roots; window.__oldRoot = new WeakRef(q.outer);"
                + "q.sh.getElementById('destination').append(q.el); delete q.outer; })()");
            await h.eventually(async () => assert.deepStrictEqual(await rootState(), ['channel', [-1, -1], ['false', 'false']],
                label + ': moving into a connected, previously unobserved shadow settles disabled'));
            await p.evaluate("__roots.sh.getElementById('destination').disabled=false");
            await h.eventually(async () => assert.deepStrictEqual(await rootState(), ['channel', [0, -1], ['true', 'false']],
                label + ': connected shadow destination toggle restores one tab stop'));
            await p.evaluate('__roots.a.focus(); __roots.a.disabled = true');
            const shadowState = () => p.evaluate("[__roots.handle.value,__roots.sh.activeElement?.id || null]");
            await h.eventually(async () => assert.deepStrictEqual(await shadowState(), ['forum', 'rb'],
                label + ': direct native disable of focused shadow radio hands off'));
            await p.evaluate("__roots.a.disabled=false; __roots.handle.select('channel'); __roots.a.focus();"
                + "document.querySelector('#vs-roots').append(document.createElement('i'))");
            await p.evaluate("__roots.el.querySelector('#inside').disabled=true");
            await h.eventually(async () => assert.deepStrictEqual(await shadowState(), ['forum', 'rb'],
                label + ': disabling a focused radio via its shadow fieldset after unrelated DOM work hands off'));
            await p.evaluate("__roots.el.querySelector('#inside').disabled=false; __roots.handle.select('channel'); __roots.a.focus();"
                + "__roots.sh.getElementById('other').focus(); __roots.a.setAttribute('aria-disabled','true')");
            await h.eventually(async () => assert.deepStrictEqual(await shadowState(), ['forum', 'other'],
                label + ': another shadow control keeps its focus'));
            await p.evaluate("__roots.a.removeAttribute('aria-disabled'); __roots.a.focus(); __roots.a.blur()");
            await p.evaluate("__roots.el.querySelector('#inside').disabled=true");
            await h.eventually(async () => assert.deepStrictEqual(await shadowState(), ['forum', null],
                label + ': a voluntary shadow blur is not reclaimed'));

            // The old root must not be held and a never-inserted handle can die too.
            await p.evaluate("(() => { const spare = document.createElement('div');"
                + "const spareHandle = OpenVibeViewSwitch.attach(spare, {views:['channel','forum']});"
                + "window.__releasedMount = [new WeakRef(spare), new WeakRef(spareHandle)]; })()");
            await h.eventually(async () => {
                await p.send('HeapProfiler.collectGarbage');
                assert.deepStrictEqual(await p.evaluate('[!!__oldRoot.deref(),...__releasedMount.map(ref=>!!ref.deref())]'),
                    [false, false, false], label + ': former detached root and never-inserted mount are collectible');
            });
            await p.evaluate("__roots.sh.getElementById('destination').remove()");
            await h.eventually(async () => assert.deepStrictEqual(await p.evaluate(
                "[__roots.handle.select('forum'),__roots.el.hasAttribute('data-ov-vs-mounted'),__roots.b.hasAttribute('role')]"),
            [false, false, false], label + ': removal from the newly observed shadow tears down'));
            await p.evaluate('__roots.docHandle.detach(); __roots.box.remove(); delete window.__roots; delete window.__oldRoot; delete window.__releasedMount;');
            const crossFailures = await crossRootMatrix(p, width, label);
            rootFailures.push(...crossFailures);
            if (!crossFailures.length) console.log(`ov-view-switch: ${label}, contrast ${first.contrast.toFixed(2)}:1 (${first.paint.join(' / ')}), doc/open/closed keyboard and focus matrix passed`);
        }

        assert.ok(!rootFailures.length, rootFailures.join('\n'));

        await p.evaluate(`(() => {
            const mount = document.createElement('div'); document.body.append(mount);
            const handle = OpenVibeViewSwitch.attach(mount, { views: ['channel', 'forum'] });
            const removed = mount.querySelector('button');
            window.__radioGc = { mount, handle, ref: new WeakRef(removed) };
            removed.remove();
        })()`);
        await h.eventually(async () => {
            await p.send('HeapProfiler.collectGarbage');
            assert.deepStrictEqual(await p.evaluate('[!!__radioGc.ref.deref(), __radioGc.handle.value]'), [false, 'forum'],
                'the live switch keeps its remaining Tab stop without retaining a removed radio');
        });
        await p.evaluate('__radioGc.handle.detach(); __radioGc.mount.remove(); delete window.__radioGc;');
        assert.deepStrictEqual(errors, [], `no page errors (${errors.join('; ')})`);
        console.log('ov-view-switch-chrome: remembered-per-place choices, adoption without duplication, keyboard radiogroup, detach/reattach, late attach: passed');
    } finally {
        await browser.close().catch(() => {});
        server.close();
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* */ }
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
