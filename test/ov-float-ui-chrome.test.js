'use strict';
// The one look of every floating player (ov-float-ui.js; the owner, 12-21: "Why so different", and a card that said LIVE
// over "Alex is offline"). In real headless Chrome, the files served the way every site serves them (files.js, the
// /shared/<file> mount), ov-float-ui.js loaded BEFORE ov-float.js, the look mounted BEFORE the mover attaches:
//   - the move engine loads, its float and dock modes keep their own positioning, and taking the look off leaves it;
//   - the header (title, state chip, close) and the row (sound, chat, open) are there with their names, 44 px each;
//   - the chip follows the state (LIVE, OFFLINE, a VOD's time, nothing), LIVE at 4.5:1, the title on 55 % black or more;
//   - on touch, a press on a hidden button only shows the controls: that press and its own click do nothing; a press that
//     made no click leaves nothing behind; the next tap works; Enter works; with motion Off a tap works the moment they show;
//   - at 150 x 84 and at 84 x 150 every visible button is a whole 44 px target the resize grip never covers;
//   - the device asking for less motion makes the fade a blink; with a mouse, leaving keeps controls the keyboard is in;
//   - a mouse over the box keeps them through a rejected press and a blur, a move inside brings them back, leaving hides.
// (the reviews of #966.) Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const h = require('../browser-harness');
const shared = require('../files');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-float-ui-chrome: skipped (no Chrome)'); process.exit(0); }

const page = (w, hgt) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#0b0f19;height:1600px"><div id="box" style="width:${w}px;height:${hgt}px;background:#fff;border-radius:14px;overflow:hidden"></div>
<script src="/shared/ov-float-ui.js"></script><script src="/shared/ov-float.js"></script>
<script>
window.calls = [];
const box = document.getElementById('box');
window.ui = OVFloatUI(box, {
  title: 'alex', state: 'live',
  sound: { muted: true, onToggle: () => calls.push('sound') },
  chat: { pressed: false, onToggle: () => calls.push('chat') },
  open: { href: '/back' },
  close: { onClose: () => calls.push('close') },
});
window.mover = window.OVFloat && OVFloat.attach ? OVFloat.attach(box, { key: 'test-ovfu-${w}x${hgt}', aspect: null }) : null;
if (window.mover) window.mover.sizeTo(${w});   // the engine's own default is a quarter of the window
</script></body></html>`;
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const m = /^\/shared\/([^/]+)$/.exec(u.pathname);
    if (m) {   // the real mount: only what files.js lists, from where it says
        if (!shared.isBrowserFile(m[1])) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'content-type': m[1].endsWith('.css') ? 'text/css' : 'application/javascript' });
        return res.end(fs.readFileSync(shared.path(m[1])));
    }
    const s = /^\/(\d+)x(\d+)$/.exec(u.pathname);
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(s ? page(+s[1], +s[2]) : page(320, 180));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const lum = (rgb) => {
    const c = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const LOADED = "!!document.querySelector('.ovfu') && getComputedStyle(document.querySelector('.ovfu')).position === 'absolute' && !!window.ui";
// every visible button: 44 x 44, inside the box, and the middle of each edge hits the button itself (not the grip)
const WHOLE = `(() => { const b = document.querySelector('#box').getBoundingClientRect();
    return [...document.querySelectorAll('.ovfu-btn')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => { const r = x.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;   // the middle of each edge (its corners are rounded off)
        const pts = [[cx, r.top + 2], [cx, r.bottom - 2], [r.left + 2, cy], [r.right - 2, cy], [cx, cy]];
        const hit = pts.every(([px, py]) => { const at = document.elementFromPoint(px, py); return at === x || x.contains(at); });
        return [x.dataset.ovfu, Math.round(r.width), Math.round(r.height), r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5, hit]; }); })()`;

// A check retries until the page shows what it looks for: the ceiling is wide, for a busy machine.
const eventually = (check) => h.eventually(check, { timeout: 30000 });
// The controls' fade has ended (its transition finished, in the page's own time), then a frame is drawn.
const FADED = `(async () => { const el = document.querySelector('.ovfu');
    await Promise.all(el.getAnimations().map((a) => a.finished.catch(() => {})));
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    return getComputedStyle(el).opacity; })()`;
// When the controls began to show and when the next press landed, by the page's own clock: "a press while they fade in"
// is only that when it landed inside the fade, whatever the machine did between the two input commands.
const FADE_CLOCK = `(() => { const el = document.querySelector('.ovfu'); window.__fade = { shown: 0, down: 0 };
    new MutationObserver(() => { if (!__fade.shown && el.classList.contains('is-shown')) __fade.shown = performance.now(); }).observe(el, { attributes: true, attributeFilter: ['class'] });
    addEventListener('pointerdown', () => { if (!__fade.down) __fade.down = performance.now(); }, true);
    return true; })()`;
const FADE_READ = `(() => { const d = getComputedStyle(document.querySelector('.ovfu')).transitionDuration;
    return { after: __fade.down - __fade.shown, fade: Math.max(0, ...d.split(',').map((v) => (parseFloat(v) || 0) * (/ms$/.test(v.trim()) ? 1 : 1000))) }; })()`;
// A fresh page, the mouse onto its sound button and pressed there at once. Tried again (a fresh page) while the press
// landed after the fade by the page's clock: a slow machine, not the controls. Returns the page and the button's place.
async function pressWhileFading(browser, url, touch) {
    let last = null;
    for (let i = 0; i < 5; i++) {
        const pg = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        if (touch) await pg.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });   // the primary pointer becomes touch
        await pg.goto(url);
        await eventually(async () => assert.ok(await pg.evaluate(LOADED), 'a fresh desktop page loads'));
        const pt = await pg.evaluate("(() => { const r = document.querySelector('[data-ovfu=\"sound\"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
        await pg.evaluate(FADE_CLOCK);
        // sent together, not each after the other's answer: the page gets them as close together as it can
        await Promise.all([
            pg.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y }),
            pg.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', buttons: 1, clickCount: 1 }),
            pg.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', buttons: 0, clickCount: 1 }),
        ]);
        last = await pg.evaluate(FADE_READ);
        if (last.after < last.fade) return { pg, pt };
        await pg.close();
    }
    return assert.fail(`the press never landed inside the fade (${Math.round(last.after)} ms after they began to show; the fade is ${last.fade} ms)`);
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-float-ui-')) });
    try {
        // ── touch, 390 px ──
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await p.goto(base + '/');
        await eventually(async () => assert.ok(await p.evaluate(LOADED), 'its stylesheet loads through the real mount'));

        // the mover keeps its own positioning in both modes, and taking the look off leaves it
        const pos = () => p.evaluate("getComputedStyle(box).position");
        const modes = { attached: !!(await p.evaluate("!!(window.OVFloat && OVFloat.attach && window.mover)")), first: await pos() };
        await p.evaluate('mover.toggleMode(), true');
        modes.second = await pos();
        await p.evaluate('mover.toggleMode(), true');
        modes.back = await pos();
        assert.ok(modes.attached && modes.first !== 'relative' && modes.second !== 'relative' && modes.first === modes.back, `the mover's modes keep their own positioning: ${JSON.stringify(modes)}`);

        const look = await p.evaluate(`(() => {
            const q = (s) => document.querySelector(s);
            const btns = [...document.querySelectorAll('.ovfu-btn')].map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label'), Math.round(r.width), Math.round(r.height)]; });
            return { title: q('.ovfu-title').textContent, chip: q('.ovfu-chip').textContent, label: q('#box').getAttribute('aria-label'), btns };
        })()`);
        assert.deepStrictEqual(look, {
            title: 'alex', chip: 'LIVE', label: 'alex, live, floating',
            btns: [['Close', 44, 44], ['Turn the sound on', 44, 44], ['Chat', 44, 44], ['Open the full page', 44, 44]],
        }, 'one header and one row, each button a named 44 px target');
        const stable = await p.evaluate(`(() => { const b = document.querySelector('[data-ovfu="sound"]'), svg = b.querySelector('svg');
            ui.update({ time: '0:05', muted: true }); ui.update({ title: 'alex', time: '0:06', state: 'live', muted: true });
            return [b.querySelector('svg') === svg, b.getAttribute('aria-label')]; })()`);
        assert.deepStrictEqual(stable, [true, 'Turn the sound on'], 'updates while the time ticks keep the sound glyph node (a press in progress still clicks)');
        const chipColors = await p.evaluate("(() => { const c = getComputedStyle(document.querySelector('.ovfu-chip')); return [c.backgroundColor, c.color]; })()");
        const ratio = (Math.max(lum(chipColors[0]), lum(chipColors[1])) + 0.05) / (Math.min(lum(chipColors[0]), lum(chipColors[1])) + 0.05);
        assert.ok(ratio >= 4.5, `the LIVE label reads at 4.5:1 or better (${ratio.toFixed(2)}:1)`);
        // the title sits within the top 40 px, where the band is at least 55 % black: white on it over a white frame is 4.7:1
        const band = await p.evaluate(`(() => { const t = document.querySelector('.ovfu-title').getBoundingClientRect(), b = box.getBoundingClientRect();
            const bg = getComputedStyle(document.querySelector('.ovfu')).backgroundImage; const m = /rgba\\(0, 0, 0, (0?\\.\\d+)\\) 40px/.exec(bg);
            return [Math.round(t.bottom - b.top), m ? +m[1] : 0]; })()`);
        assert.ok(band[0] <= 40 && band[1] >= 0.55, `the title reads at 4.5:1 over a white picture (bottom ${band[0]} px, band ${band[1]})`);
        await eventually(async () => {   // once the mode change has settled (the box glides)
            const w320 = await p.evaluate(WHOLE);
            assert.deepStrictEqual(w320.filter((b) => !(b[1] === 44 && b[2] === 44 && b[3] && b[4])), [], 'at 320 x 180 every button is whole and clear of the grip: ' + JSON.stringify(w320));
        });

        const chip = () => p.evaluate("(() => { const c = document.querySelector('.ovfu-chip'); return [c.textContent, getComputedStyle(c).display === 'none'] })()");
        await p.evaluate("ui.update({ state: 'offline' })");
        assert.deepStrictEqual(await chip(), ['OFFLINE', false], 'offline says so (never LIVE over an offline picture)');
        await p.evaluate("ui.update({ state: 'vod', time: '1:02' })");
        assert.deepStrictEqual(await chip(), ['1:02', false], 'a VOD shows its time');
        await p.evaluate("ui.update({ state: '' })");
        assert.deepStrictEqual(await chip(), ['', true], 'no state, no chip');

        const center = async (sel) => p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        const tap = async (pt) => {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        };
        const opacity = () => p.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        assert.strictEqual(await opacity(), '0', 'hidden at rest');
        const x = await center('[data-ovfu="close"]');
        await tap(x);
        const soundAt = await center('[data-ovfu="sound"]');
        assert.strictEqual(await p.evaluate(FADED), '1', 'the tap shows the controls');   // past the 0.2 s fade, in the page's time
        const afterFirst = await p.evaluate('calls');
        assert.deepStrictEqual(afterFirst, [], 'a tap on the hidden Close does not close');
        await tap(soundAt);   // at once: the controls a tap showed stay 3 s
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound'], 'the next tap works'));
        await p.evaluate('ui.update({ muted: false })');
        const label = await p.evaluate("document.querySelector('[data-ovfu=\"sound\"]').getAttribute('aria-label')");
        assert.strictEqual(label, 'Mute', 'its name follows the sound');

        // Enter right after a rejected tap
        const chatAt = await center('[data-ovfu="chat"]');
        await p.evaluate('ui.hide()');
        await eventually(async () => assert.strictEqual(await opacity(), '0', 'hidden again'));
        await tap(chatAt);
        await p.evaluate("document.querySelector('[data-ovfu=\"chat\"]').focus()");
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound', 'chat'], 'Enter works right after a rejected tap'));

        // motion Off: there is no fade, so a tap works the moment the controls show
        await p.evaluate("document.activeElement.blur(); document.documentElement.setAttribute('data-ov-motion', 'off'); ui.hide(); true");
        await eventually(async () => assert.strictEqual(await opacity(), '0', 'hidden again'));
        await tap(x);
        await tap(await center('[data-ovfu="sound"]'));
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound', 'chat', 'sound'], 'motion Off: the tap right after they show works'));
        // a rejected press that slides away makes no click: nothing is left behind, so the next tap works (no fade with
        // motion Off; the old code kept dropping clicks for 400 ms after that release)
        await p.evaluate('ui.hide(), true');
        await eventually(async () => assert.strictEqual(await opacity(), '0', 'hidden again'));
        const cpt = await center('[data-ovfu="chat"]');
        await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cpt.x, y: cpt.y }] });
        // a slow drag that comes to rest before it lifts (a quick slide is a fling, and a tap during a fling only stops it)
        for (let i = 1; i <= 6; i++) await p.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cpt.x + i * 10, y: cpt.y - i * 10 }] });
        await wait(150);
        await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await wait(330);   // past a double tap's window, inside the 400 ms the old code dropped clicks for
        await tap(cpt);
        await eventually(async () => assert.deepStrictEqual(await p.evaluate('calls'), ['sound', 'chat', 'sound', 'chat'], 'after a press that made no click, the next tap works'));
        await p.evaluate("document.documentElement.removeAttribute('data-ov-motion'), true");

        // the look comes off and leaves the mover's positioning
        const beforeOff = await pos();
        await p.evaluate('ui.destroy(), true');
        assert.strictEqual(await pos(), beforeOff, 'taking the look off leaves the box where the mover put it');

        // ── small cards: whole 44 px targets the grip never covers ──
        for (const size of ['150x84', '84x150']) {
            await p.goto(`${base}/${size}`);
            await eventually(async () => assert.ok(await p.evaluate(LOADED), `the ${size} card loads`));
            const whole = await p.evaluate(WHOLE);
            assert.ok(whole.length >= 1 && whole.every(([, w, hh, inside, hit]) => w === 44 && hh === 44 && inside && hit) && whole[0][0] === 'close',
                `at ${size} close stays, every visible button is whole and clear of the grip: ${JSON.stringify(whole)}`);
        }

        // ── the device asking for less motion: the fade is a blink ──
        await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await p.goto(base + '/');
        await eventually(async () => assert.ok(await p.evaluate(LOADED), 'loads with less motion'));
        const blink = await p.evaluate("getComputedStyle(document.querySelector('.ovfu')).transitionDuration");
        assert.ok(parseFloat(blink) <= 0.08, `less motion: the fade is a blink (${blink})`);

        // ── a mouse, 1280 px: leaving does not hide controls the keyboard is in ──
        const d = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 900 });
        await d.goto(base + '/');
        await eventually(async () => assert.ok(await d.evaluate(LOADED), 'desktop loads'));
        const r = await d.evaluate("(() => { const b = document.querySelector('#box').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
        await d.evaluate("document.querySelector('[data-ovfu=\"close\"]').focus()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
        await wait(900);   // past the 600 ms the mouse leaving would take
        const kept = await d.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        assert.strictEqual(kept, '1', 'the mouse leaving does not hide controls the keyboard is in');

        // ── over a bright picture (the test box is white): plain and pressed glyphs keep their contrast, focus shows ──
        // (the review of #966: a pressed Chat glyph fell to 1.6:1 and the focus ring to 1.45:1 over bright video)
        await d.evaluate("ui.update({ chatPressed: true }), document.querySelector('[data-ovfu=\"chat\"]').focus(), true");
        const bright = await d.evaluate(`(() => {
            const over = (c) => { const m = c.match(/[\\d.]+/g).map(Number); const a = m.length > 3 ? m[3] : 1; return m.slice(0, 3).map((v) => Math.round(v * a + 255 * (1 - a))); };
            const s = (sel) => getComputedStyle(document.querySelector(sel));
            return { plain: over(s('[data-ovfu="sound"]').backgroundColor), pressed: over(s('[data-ovfu="chat"]').backgroundColor),
                     ring: s('[data-ovfu="chat"]').boxShadow, outline: s('[data-ovfu="chat"]').outlineColor };
        })()`);
        const lumOf = (rgb) => lum(`rgb(${rgb.join(',')})`);
        const vsWhite = (rgb) => 1.05 / (lumOf(rgb) + 0.05);
        assert.ok(vsWhite(bright.plain) >= 4.5, `a plain glyph over a white picture reads at 4.5:1 or better (${vsWhite(bright.plain).toFixed(2)}:1)`);
        assert.ok(vsWhite(bright.pressed) >= 4.5, `a pressed glyph over a white picture reads at 4.5:1 or better (${vsWhite(bright.pressed).toFixed(2)}:1)`);
        assert.ok(/rgb\(17, 17, 17\)/.test(bright.ring) && /rgb\(255, 255, 255\)/.test(bright.outline), `the focus ring is white with a dark halo (${bright.outline} / ${bright.ring})`);

        // ── motion Off: a pressed button keeps its 44 px, and the press still acts ──
        await d.evaluate("document.activeElement.blur(), document.documentElement.setAttribute('data-ov-motion', 'off'), true");
        const sp = await d.evaluate("(() => { const r = document.querySelector('[data-ovfu=\"sound\"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sp.x, y: sp.y });
        await eventually(async () => assert.strictEqual(await d.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity"), '1', 'shown under the pointer'));
        const before = await d.evaluate('calls.length');
        await d.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sp.x, y: sp.y, button: 'left', buttons: 1, clickCount: 1 });
        const held = await d.evaluate("Math.round(document.querySelector('[data-ovfu=\"sound\"]').getBoundingClientRect().width)");
        await d.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sp.x, y: sp.y, button: 'left', buttons: 0, clickCount: 1 });
        assert.strictEqual(held, 44, 'motion Off: a pressed button does not shrink');
        await eventually(async () => assert.strictEqual(await d.evaluate('calls.length'), before + 1, 'and the press acts'));

        // ── a mouse that stays: a press while they fade in, a blur, hide() — hover keeps them, a move brings them back ──
        // (the review of #966: the rejected press swapped the hover hold for the 3 s touch timer, so the controls went
        // away under a still pointer, and moving inside did not bring them back)
        const { pg: m, pt: mp } = await pressWhileFading(browser, base + '/', false);
        const mop = () => m.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        assert.deepStrictEqual(await m.evaluate('calls'), [], 'a press while they fade in only shows them');
        await wait(3400);   // past the 3 s a touch keeps them
        assert.strictEqual(await mop(), '1', 'the mouse still over them keeps them after a rejected press');
        await m.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mp.x, y: mp.y, button: 'left', buttons: 1, clickCount: 1 });
        await m.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mp.x, y: mp.y, button: 'left', buttons: 0, clickCount: 1 });
        await eventually(async () => assert.deepStrictEqual(await m.evaluate('calls'), ['sound'], 'the next click acts'));
        // a playing video updates the time several times a second: one landing between press and release must not eat the
        // click (the recheck of #966: the sound glyph was redrawn under the held mouse button, and the click went nowhere)
        await m.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: mp.x, y: mp.y, button: 'left', buttons: 1, clickCount: 1 });
        await m.evaluate("ui.update({ state: 'vod', time: '0:07' }), true");
        await m.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: mp.x, y: mp.y, button: 'left', buttons: 0, clickCount: 1 });
        await eventually(async () => assert.deepStrictEqual(await m.evaluate('calls'), ['sound', 'sound'], 'a click acts even when the time ticks during it'));
        await m.evaluate("document.querySelector('[data-ovfu=\"close\"]').focus(), document.activeElement.blur(), true");
        await wait(1800);   // past the 1.5 s a blur takes
        assert.strictEqual(await mop(), '1', 'a blur does not hide them under the mouse');
        await m.evaluate('ui.hide(), true');
        await eventually(async () => assert.strictEqual(await mop(), '0', 'the host can still hide them'));
        await m.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: mp.x + 4, y: mp.y + 2 });
        await eventually(async () => assert.strictEqual(await mop(), '1', 'moving inside brings them back'));
        await m.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1270, y: 890 });
        await eventually(async () => assert.strictEqual(await mop(), '0', 'the mouse leaving hides them'));

        // ── a real mouse on a device whose primary pointer is touch (the review of f9140b9e): the event's input type decides ──
        const { pg: hy, pt: hp } = await pressWhileFading(browser, base + '/', true);
        assert.strictEqual(await hy.evaluate("matchMedia('(hover: hover) and (pointer: fine)').matches"), false, 'the device says its primary pointer is touch');
        const hop = () => hy.evaluate("getComputedStyle(document.querySelector('.ovfu')).opacity");
        assert.deepStrictEqual(await hy.evaluate('calls'), [], 'the press while they fade in only shows them');
        await wait(3400);   // past the 3 s a touch keeps them
        assert.strictEqual(await hop(), '1', 'a real mouse holds them through the rejected press, whatever the device reports');
        await hy.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: hp.x, y: hp.y, button: 'left', buttons: 1, clickCount: 1 });
        await hy.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hp.x, y: hp.y, button: 'left', buttons: 0, clickCount: 1 });
        await eventually(async () => assert.deepStrictEqual(await hy.evaluate('calls'), ['sound'], 'and its next click acts'));
        await hy.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1270, y: 890 });
        await eventually(async () => assert.strictEqual(await hop(), '0', 'leaving hides them'));

        // ── taken off, the box gets its own accessible name back ──
        await d.evaluate("box.setAttribute('aria-label', 'x'), ui.update({ title: 'alex' }), true");
        const named = await d.evaluate("ui.destroy(), box.getAttribute('aria-label')");
        assert.strictEqual(named, null, 'destroy gives back the label the box had (none here)');
        console.log('ov-float-ui-chrome: real mount; the mover keeps its positioning; one look; only the rejected press is dropped; small cards keep whole 44 px targets; contrast over bright frames; motion Off');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e); process.exit(1); });
