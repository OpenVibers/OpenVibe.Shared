'use strict';
// The row of apps stands from the first frame as it will stay (12-30, OpenVibe.Live's home on a phone at 4x CPU: the row
// was a plain scroller for 1 to 1.7 s, then its script mounted it with the first app in the middle and larger: a layout
// shift of 0.041 at 390 px and 0.062 at 1280 px, nearly all of the page's). In a real headless Chrome, at 390 px (touch),
// 1280 and 1440 px (mouse), dark and light, with Auto, Calm and Off: before ov-app-row.js, a row the server marks data-pose
// already shows what the script then draws (every tile and name that can be seen in the same place, size and opacity, the
// first app's words and colour, the buttons), and when the script mounts it the browser counts no layout shift in the row.
// The page comes in two parts, so a frame is drawn before the row has all its links: the row stands from that frame on.
// Without scripting it stays a plain scroller (ov-app-row-chrome). Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { appRow } = require('../showcase');
const demoServer = require('./fixtures/app-row');

// The server marks a row of 15 apps or more, and lights its first app with that app's colour; a short row is left as it was.
const long = appRow({ service: 'live', extras: Array.from({ length: 8 }, (_, i) => ({ id: 'x' + i, name: 'X' + i, href: '/x' + i })) });
assert.match(long, /<nav class="ov-app-row" aria-label="OpenVibe apps" data-pose /);
assert.match(long, /<div class="ov-row-halo" aria-hidden="true" style="--row-color:#[0-9a-f]{6}">/);
assert.doesNotMatch(appRow({ service: 'live' }), /data-pose/);
// The last 7 are marked with their place left of the first app (7 is the farthest), so no selector waits for the row's end.
assert.deepEqual((long.match(/<a class="ov-row-app"[^>]*>/g)).map((a) => (a.match(/ data-left="(\d)"/) || [])[1] || '').slice(-8), ['', '7', '6', '5', '4', '3', '2', '1']);
assert.doesNotMatch(appRow({ service: 'live' }), /data-left/);

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('app-row-first-pose-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

// What can be seen of the row: each tile and name inside the view (by name, left to right), the words, the buttons, the light.
const LOOK = `(() => {
    const row = document.querySelector('.ov-app-row'), view = row.querySelector('.ov-row-view').getBoundingClientRect();
    const r = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 2) / 2); };
    const seen = (e) => { const b = e.getBoundingClientRect(); return b.right > view.left + 1 && b.left < view.right - 1; };
    const fade = (e) => Math.round(getComputedStyle(e).opacity * 100) / 100;
    const apps = [...row.querySelectorAll('.ov-row-app')].filter((a) => seen(a.querySelector('.ov-row-tile')))
        .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)
        .map((a) => [a.querySelector('.ov-row-name').textContent, r(a.querySelector('.ov-row-tile')), fade(a.querySelector('.ov-row-tile')), r(a.querySelector('.ov-row-name')), fade(a.querySelector('.ov-row-name'))]);
    const words = row.querySelector('.ov-row-copy[data-current]');
    const halo = row.querySelector('.ov-row-halo');
    const c = view.left + view.width / 2, mid = (a) => { const b = a.querySelector('.ov-row-tile').getBoundingClientRect(); return Math.abs(b.left + b.width / 2 - c); };
    const middle = [...row.querySelectorAll('.ov-row-app')].sort((a, b) => mid(a) - mid(b))[0];
    return { apps, middle: [middle.querySelector('.ov-row-name').textContent, Math.round(mid(middle))],
        words: [words.firstElementChild.textContent, getComputedStyle(words.firstElementChild).visibility, r(words.firstElementChild)],
        buttons: [...row.querySelectorAll('.ov-row-button')].map((b) => [getComputedStyle(b).display, r(b)]),
        light: [fade(halo), getComputedStyle(halo).getPropertyValue('--row-color').trim()], box: r(row), wide: document.documentElement.scrollWidth };
})()`;
// Pixels within 1, opacities (0 to 1) within .02: one tolerance for both let an opacity of 0 pass for 1.
const near = (a, b, label, within = 1) => {
    assert.equal(a.length, b.length, label + ': as many');
    a.forEach((x, i) => (Array.isArray(x) ? near(x, b[i], label, within) : typeof x === 'number' ? assert.ok(Math.abs(x - b[i]) <= within, `${label}: ${x} ≠ ${b[i]}`) : assert.equal(x, b[i], label)));
};
const pixels = (apps) => apps.map((a) => [a[1], a[3]]), opacities = (apps) => apps.map((a) => [a[2], a[4]]);

(async () => {
    const server = demoServer();
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-app-row-pose-')) });
    try {
        for (const [width, look, motions] of [[390, '/', ['auto', 'calm', 'off']], [1280, '/paper', ['auto', 'calm', 'off']], [1440, '/', ['auto']]]) {
            for (const motion of motions) {
                const label = `${width}px ${look === '/' ? 'dark' : 'light'} ${motion}`;
                const p = await h.openPage(browser, await browser.newContext(), { width, height: width < 700 ? 844 : 860, block: ['https://*', '*ov-app-row.js*'] });
                try {
                    if (motion === 'calm') await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
                    // A new document has no root yet when this runs: Off is set on the root as soon as the parser makes it.
                    if (motion === 'off') await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver((_, o) => { if (!document.documentElement) return;
                        document.documentElement.dataset.ovMotion = 'off'; o.disconnect(); }).observe(document, { childList: true })` });
                    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__shift = 0; new PerformanceObserver((l) => { for (const e of l.getEntries())
                        if (e.sources.some((s) => s.node && s.node.closest && s.node.closest('.ov-app-row'))) window.__shift += e.value; }).observe({ type: 'layout-shift' });` });
                    // The bad order, every time (01-01: red about every second run on a busy computer, 0.062 at 1280 light
                    // Calm): the browser draws a frame while the row has only part of its links, and then the rest comes.
                    // The page asks for the rest once that frame is drawn.
                    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__part = 0; (function f() {
                        const n = document.querySelectorAll('.ov-row-app').length;
                        if (n && !window.__part) { window.__part = n; requestAnimationFrame(() => fetch('/split-go')); } else requestAnimationFrame(f); })();` });
                    await p.goto(base + look + '?split');
                    await p.evaluate('document.fonts.ready.then(() => true)');
                    const part = await p.evaluate("[window.__part, document.querySelectorAll('.ov-row-app').length]");
                    assert.ok(part[0] > 0 && part[0] < part[1], label + ': a frame was drawn with ' + part[0] + ' of the row\'s ' + part[1] + ' apps');
                    // The motion asked for is the one the page has, before anything is sampled.
                    assert.deepEqual(await p.evaluate("[document.documentElement.dataset.ovMotion || 'auto', matchMedia('(prefers-reduced-motion: reduce)').matches]"),
                        [motion === 'off' ? 'off' : 'auto', motion === 'calm'], label + ': the motion it is sampled in');
                    assert.equal(await p.evaluate("document.querySelector('.ov-app-row').matches('[data-pose]:not([data-mounted])')"), true, label + ': a marked row, no script yet');
                    const before = await p.evaluate(LOOK);
                    const first = await p.evaluate("document.querySelector('.ov-row-app .ov-row-name').textContent");
                    assert.deepEqual(before.middle, [first, 0], label + ': the first app is in the middle');
                    assert.equal(before.words[0], first, label + ': with its name under it');
                    assert.equal(before.words[1], 'visible', label + ': its name is shown');
                    assert.equal(before.wide, width, label + ': nothing scrolls sideways');
                    await p.send('Network.setBlockedURLs', { urls: ['https://*'] });
                    await p.evaluate(`new Promise((ok) => { const s = document.createElement('script'); s.src = '/shared/ov-app-row.js?late'; s.onload = () => ok(true); document.head.append(s); })`);
                    assert.equal(await p.evaluate("document.querySelector('.ov-app-row').hasAttribute('data-mounted')"), true, label + ': mounted');
                    await p.evaluate('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))');
                    const after = await p.evaluate(LOOK);
                    assert.equal(await p.evaluate('window.__shift'), 0, label + ': no layout shift in the row');
                    near(pixels(before.apps), pixels(after.apps), label + ': the tiles stay where they stood');
                    near(opacities(before.apps), opacities(after.apps), label + ': as bright as they were', .02);
                    assert.deepEqual(before.apps.map((a) => a[0]), after.apps.map((a) => a[0]), label + ': the same apps in the same order');
                    near([before.words, before.buttons, before.box], [after.words, after.buttons, after.box], label + ': words, buttons and the row stay');
                    assert.deepEqual(before.light, after.light, label + ': the same light');
                } finally { await p.close(); }
            }
        }
        // What a plain scroller is: it scrolls natively, by touch too, in the server's order, and shows no buttons.
        const PLAIN = `(() => { const row = document.querySelector('.ov-app-row'), view = row.querySelector('.ov-row-view'), s = getComputedStyle(view);
            view.scrollLeft = 300; const moved = view.scrollLeft; view.scrollLeft = 0;
            return { overflow: s.overflowX, touch: s.touchAction, moved, buttons: getComputedStyle(row.querySelector('.ov-row-controls')).display,
                order: [...row.querySelectorAll('.ov-row-app')].map((a) => getComputedStyle(a).order).join(), mounted: row.hasAttribute('data-mounted') }; })()`;
        const plain = (look, label) => {
            assert.equal(look.mounted, false, label + ': not mounted');
            assert.equal(look.overflow, 'auto', label + ': it scrolls');
            assert.equal(look.touch, 'auto', label + ': by touch too');
            assert.equal(look.moved, 300, label + ': sideways, natively');
            assert.equal(look.buttons, 'none', label + ': no buttons that do nothing');
            assert.ok(/^(0,)*0$/.test(look.order), label + ': in the server\'s order');
        };
        const frames = 'new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))';
        for (const width of [390, 1280]) {
            // Released (the README: "returns a function that releases its listeners and restores native scrolling"), a
            // data-pose row is a plain scroller again, not its first pose with a clipped view and dead buttons.
            let p = await h.openPage(browser, await browser.newContext(), { width, height: 860, block: ['https://*'] });
            try {
                await p.goto(base + '/');
                await p.evaluate("new Promise((ok) => { const t = () => (document.querySelector('.ov-app-row[data-mounted]') ? ok(true) : requestAnimationFrame(t)); t(); })");
                await p.evaluate("window.OVAppRow.mount(document.querySelector('.ov-app-row'))(), true");
                await p.evaluate(frames);
                plain(await p.evaluate(PLAIN), `${width}px released`);
                // Mounted again and released again: the same.
                await p.evaluate("window.OVAppRow.mount(document.querySelector('.ov-app-row')), true");
                assert.equal(await p.evaluate("getComputedStyle(document.querySelector('.ov-row-view')).overflowX"), 'clip', `${width}px mounted again`);
                await p.evaluate("window.OVAppRow.mount(document.querySelector('.ov-app-row'))(), true");
                await p.evaluate(frames);
                plain(await p.evaluate(PLAIN), `${width}px released again`);
            } finally { await p.close(); }
            // The script never comes (blocked, a 5xx, a page that does not load it): the first pose holds for 8 s, then
            // the row is a plain scroller, every app reachable. The clock is moved on, not waited for.
            p = await h.openPage(browser, await browser.newContext(), { width, height: 860, block: ['https://*', '*ov-app-row.js*'] });
            try {
                await p.goto(base + '/');
                assert.equal(await p.evaluate("getComputedStyle(document.querySelector('.ov-row-view')).overflowX"), 'clip', `${width}px no script: posed first`);
                assert.equal(await p.evaluate("document.getAnimations().every((a) => a.currentTime < 8000)"), true, `${width}px no script: within its 8 s`);
                await p.evaluate("document.getAnimations().forEach((a) => { a.pause(); a.currentTime = 7990; }), true");
                await p.evaluate(frames);
                assert.equal(await p.evaluate("getComputedStyle(document.querySelector('.ov-row-view')).overflowX"), 'clip', `${width}px no script: still posed at 7.99 s`);
                await p.evaluate("document.getAnimations().forEach((a) => { a.currentTime = 8001; }), true");
                await p.evaluate(frames);
                plain(await p.evaluate(PLAIN), `${width}px no script after 8 s`);
                // The script comes after all: it mounts the plain scroller as it did before the first pose.
                await p.send('Network.setBlockedURLs', { urls: ['https://*'] });
                await p.evaluate(`new Promise((ok) => { const s = document.createElement('script'); s.src = '/shared/ov-app-row.js?late'; s.onload = () => ok(true); document.head.append(s); })`);
                await p.evaluate(frames);
                assert.deepEqual(await p.evaluate("[document.querySelector('.ov-app-row').hasAttribute('data-mounted'), getComputedStyle(document.querySelector('.ov-row-view')).overflowX, getComputedStyle(document.querySelector('.ov-row-controls')).display, document.getAnimations().filter((a) => a.animationName === 'ov-row-unpose').length]"),
                    [true, 'clip', 'grid', 0], `${width}px a late script mounts it, no fallback left`);
            } finally { await p.close(); }
        }
        // tab-before-mount (12-30 review): Tab through the apps before the script has come. The first pose gives way to
        // native focus scrolling, so each focused app stands exactly where it does on main's plain scroller (the control: the
        // same row without data-pose), in the view with its ring, never wholly clipped. The buttons, which do nothing until
        // the script wires them, are not in the Tab order. Focus gone, the first pose is back. Then the script mounts with an
        // app focused and centers it, and the buttons can be reached.
        let page = null;
        const tab = async (shift) => {
            for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 });
        };
        const FOCUS = `(() => { const row = document.querySelector('.ov-app-row'), a = document.activeElement, v = row.querySelector('.ov-row-view').getBoundingClientRect();
            if (!row.contains(a)) return { inRow: false };
            const app = a.closest('.ov-row-app');
            if (!app) return { inRow: true, other: a.getAttribute('aria-label') || a.tagName };
            const t = app.querySelector('.ov-row-tile'), b = t.getBoundingClientRect(), s = getComputedStyle(t);
            return { inRow: true, name: app.querySelector('.ov-row-name').textContent, left: b.left, right: b.right, viewLeft: v.left, viewRight: Math.min(v.right, innerWidth),
                ring: s.outlineStyle, mid: Math.round(Math.abs(b.left + b.width / 2 - (v.left + v.width / 2))) }; })()`;
        const shown = (f, label) => {
            assert.equal(f.inRow && !f.other, true, label + ': an app has the focus, not ' + JSON.stringify(f));
            assert.equal(f.ring, 'solid', label + ': with its ring');
            assert.ok(Math.min(f.right, f.viewRight) - Math.max(f.left, f.viewLeft) > 0, `${label}: ${f.name} is in the view (${f.left}–${f.right} in ${f.viewLeft}–${f.viewRight})`);
        };
        const walk = async (count) => {
            const out = [];
            for (let i = 0; i <= count + 3; i++) {
                await tab(false);
                const f = await page.evaluate(FOCUS);
                if (!f.inRow) break;
                out.push(f);
            }
            return out;
        };
        const open = async (width) => {
            page = await h.openPage(browser, await browser.newContext(), { width, height: 860, block: ['https://*', '*ov-app-row.js*'] });
            await page.goto(base + '/');
            await page.evaluate('document.fonts.ready.then(() => true)');
            return page.evaluate("[...document.querySelectorAll('.ov-row-app')].map((a) => a.querySelector('.ov-row-name').textContent)");
        };
        for (const width of [390, 1280]) {
            const label = `${width}px tab-before-mount`;
            let native;
            try {
                const names = await open(width);
                await page.evaluate("document.querySelector('.ov-app-row').removeAttribute('data-pose'), true");
                native = await walk(names.length);
                assert.deepEqual(native.map((f) => f.name), names, label + ': main\'s plain scroller, every app in order');
            } finally { await page.close(); }
            try {
                const names = await open(width);
                assert.ok(names.length >= 15, label + ': a posed row');
                // No focus: it stands in its first pose.
                assert.deepEqual((await page.evaluate(LOOK)).middle, [names[0], 0], label + ': no focus, the first pose');
                const focused = await walk(names.length);
                focused.forEach((f, i) => {
                    shown(f, `${label} Tab ${i + 1}`);
                    near([f.left, f.right], [native[i].left, native[i].right], `${label} Tab ${i + 1}: ${f.name} where main has it`);
                });
                assert.deepEqual(focused.map((f) => f.name), names, label + ': every app, in order, and nothing else of the row');
                await page.evaluate(frames);
                assert.deepEqual((await page.evaluate(LOOK)).middle, [names[0], 0], label + ': focus gone, the first pose again');
                await tab(true);
                const last = await page.evaluate(FOCUS);
                shown(last, label + ' Shift+Tab');
                assert.equal(last.name, names.at(-1), label + ': Shift+Tab, the last app');
                await page.send('Network.setBlockedURLs', { urls: ['https://*'] });
                await page.evaluate(`new Promise((ok) => { const s = document.createElement('script'); s.src = '/shared/ov-app-row.js?late'; s.onload = () => ok(true); document.head.append(s); })`);
                await page.evaluate(frames);
                assert.equal(await page.evaluate("document.querySelector('.ov-app-row').hasAttribute('data-mounted')"), true, label + ': mounted');
                const centered = await page.evaluate(FOCUS);
                shown(centered, label + ' mounted');
                assert.deepEqual([centered.name, centered.mid <= 1], [names.at(-1), true], label + ': mounted, the focused app is in the middle ' + JSON.stringify(centered));
                await tab(false);
                assert.deepEqual(await page.evaluate(FOCUS), { inRow: true, other: 'Previous app' }, label + ': mounted, the buttons are wired and in the Tab order');
            } finally { await page.close(); }
        }
        console.log('app-row-first-pose-chrome: the row stands as it will stay before its script, at 390, 1280 and 1440 px, Auto, Calm and Off; released or without its script it scrolls natively');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((error) => { console.error(error); process.exit(1); });
