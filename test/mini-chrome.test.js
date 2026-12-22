'use strict';
const serveCss = require('./helpers/serve-css');
// The video that comes with you (mini.js) in a real headless Chrome: the shared player's picture-in-picture button on
// a video that may come along takes the person to the front page, where the small card goes on from the same second
// through OVFloat and the shared OVFloatUI chrome (VOD time chip, sound, Open and Close); a tap on the video plays and
// pauses; the way back hands the second to the page's own player and draws nothing there; Close stops and forgets;
// on a phone it is a floating card clear of the bottom bar; a page's own video starting closes it. Then the mounted
// card matrix at 390/1280 in Paper and Vibe with phone touch and a computer mouse: theme border, 44 px controls,
// controls shown by touch/mouse, sound and Space play/pause; paused/playing through drag, keyboard Float and a
// remembered float; the phone keyboard lift; the 150 px broken card keeping Open; and either helper script failing
// leaving Close, Open and mute.
const assert = require('node:assert/strict');
const { eventually } = require('../browser-harness');   // a check retries until the page is there (5 s ceiling)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('mini-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }
const root = path.join(__dirname, '..');
const file = (res, name, type) => { res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }); res.end(fs.readFileSync(path.join(root, name))); };
const sharedFile = (res, name, type) => { res.writeHead(200, { 'content-type': type }); res.end(fs.readFileSync(path.join(require.resolve('openvibe-shared/files'), '..', name))); };
const page0 = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test</title><body style="margin:0;min-height:900px;background:#0b1120;color:#fff">${body}`;
let failHelper = null;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (u === '/mini.js' || u === '/player.js') return file(res, u.slice(1), 'application/javascript');
    if (u === '/ov-float.js' || u === '/ov-float-ui.js') {
        const which = u === '/ov-float.js' ? 'float' : 'ui';
        if (failHelper === which || failHelper === 'both') { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('helper failed'); return; }
        return sharedFile(res, u.slice(1), 'application/javascript');
    }
    if (u === '/player.css') return file(res, 'player.css', 'text/css');
    if (u === '/clip.webm') return file(res, 'test/fixtures/ov-sync-clock.webm', 'video/webm');
    res.writeHead(200, { 'content-type': 'text/html' });
    if (u === '/watch') return res.end(page0(`<link rel="stylesheet" href="/player.css"><div style="width:640px"><video id="v" data-ov-player data-ov-mini data-ov-mini-title="The harbour at night" data-ov-mini-by="Kim" controls muted playsinline preload="auto" src="/clip.webm"></video></div><script src="/player.js"></script><script src="/mini.js"></script>`));
    if (u === '/second') return res.end(page0(`<video id="other" data-ov-player muted playsinline preload="auto" src="/clip.webm" style="width:320px"></video><script src="/mini.js"></script>`));
    return res.end(page0('<h1>Front page</h1><script src="/mini.js"></script>'));
});
(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-mini-'));
    const browser = await h.launch({ tmpDir });
    try {
        const pageCtx = await browser.newContext();
        const page = await h.openPage(browser, pageCtx, { width: 1100, height: 800 });
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const until = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { let v = false; try { v = await page.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
        const take = async () => {
            await page.goto(`${base}/watch`, { maxMs: 6000 });
            assert.ok(await until(`!!document.querySelector('.ov-player-pip') && document.getElementById('v').readyState >= 1`), 'the watch page has its player');
            const dur = await page.evaluate(`document.getElementById('v').duration`);
            const at = Math.min(1.2, dur / 2);
            await page.evaluate(`(() => { const v = document.getElementById('v'); v.currentTime = ${at}; return v.play().catch(() => {}); })()`);
            assert.ok(await until(`document.getElementById('v').currentTime >= ${at}`), 'it plays');
            return at;
        };

        // The player's button, on a video that may come along: its label says what it does, and it leaves for the front page.
        let at = await take();
        const label = await page.evaluate(`(() => { const b = document.querySelector('.ov-player-pip'); return { hidden: b.hidden, label: b.getAttribute('aria-label') }; })()`);
        assert.deepEqual(label, { hidden: false, label: 'Keep watching while you browse' }, 'the button says what it does');
        await page.evaluate(`document.querySelector('.ov-player-pip').click()`);
        assert.ok(await until(`location.pathname === '/' && !!document.querySelector('.ovmini.ov-float .ovfu') && !!document.querySelector('.ovmini video')`), 'the front page, with the small floating card and its chrome');
        const same = await until(`document.querySelector('.ovmini video').readyState >= 2 && document.querySelector('.ovmini video').currentTime >= ${at - 0.05}`);
        if (!same) console.error('mini video:', await page.evaluate(`(() => { const v = document.querySelector('.ovmini video'); return JSON.stringify({ ready: v.readyState, t: v.currentTime, dur: v.duration, paused: v.paused, err: v.error && v.error.code, rec: OpenVibeMini.record() && OpenVibeMini.record().t, at: ${at} }); })()`));
        assert.ok(same, 'it goes on from the same second');
        await wait(450);      // its entrance is over: it is measured where it rests
        const m = await page.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = e.getBoundingClientRect(), v = e.querySelector('video'), f = document.querySelector('.ovmini-frame'), fr = f.getBoundingClientRect();
            return { title: e.querySelector('.ovfu-title').textContent, chip: e.querySelector('.ovfu-chip').textContent, chipState: e.querySelector('.ovfu-chip').dataset.state,
                left: r.left, bottom: innerHeight - r.bottom, width: r.width, label: e.getAttribute('aria-label'), playing: !v.paused,
                rec: !!OpenVibeMini.record(), frameFixed: getComputedStyle(f).position, inFrame: r.left >= fr.left - 1 && r.right <= fr.right + 1 && r.bottom <= fr.bottom + 1,
                open: !!e.querySelector('[data-ovfu="open"]'), close: !!e.querySelector('[data-ovfu="close"]'), sound: !!e.querySelector('[data-ovfu="sound"]'), floatClass: e.classList.contains('ov-float') }; })()`);
        assert.equal(m.title, 'The harbour at night');
        assert.equal(m.chipState, 'vod'); assert.match(m.chip, /^\d+:\d\d$/);
        assert.ok(m.floatClass && m.frameFixed === 'fixed' && m.inFrame && m.rec);
        assert.match(m.label, /^Still playing: The harbour at night by Kim/);
        assert.ok(m.left >= 16 && m.left <= 24 && m.bottom >= 8 && m.bottom <= 24 && Math.round(m.width) === 340, `bottom left on a computer, 340 wide (${JSON.stringify([m.left, m.bottom, m.width])})`);
        assert.deepEqual([m.playing, m.open, m.close, m.sound], [true, true, true, true], 'it was playing, so it plays; shared chrome has Open, Close and sound');
        // A tap on the video pauses; the record keeps the second.
        await page.evaluate(`document.querySelector('.ovmini video').click()`);
        assert.ok(await until(`document.querySelector('.ovmini video').paused && OpenVibeMini.record().playing === false`), 'paused, and written down');

        // Another page of the site: it is there again, still paused, at its second.
        const second0 = await page.evaluate(`OpenVibeMini.record().t`);
        await page.goto(`${base}/second`, { maxMs: 6000 });
        assert.ok(await until(`!!document.querySelector('.ovmini.ov-float .ovfu') && !!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 1`), 'it follows to the next page');
        assert.ok(await until(`Math.abs(document.querySelector('.ovmini video').currentTime - ${second0}) < 0.3 && document.querySelector('.ovmini video').paused`), 'at its second, paused as it was left');
        // That page's own video starting closes it: one sound at a time.
        await page.evaluate(`document.getElementById('other').play().catch(() => {})`);
        assert.ok(await until(`!document.querySelector('.ovmini:not(.is-leaving)') && OpenVibeMini.record() === null`), "the page's own video starting closes the small player and forgets it");

        // The way back: the video's own page takes the second, and draws no small player.
        at = await take();
        await page.evaluate(`OpenVibeMini.carry(document.getElementById('v'))`);
        assert.ok(await until(`location.pathname === '/' && !!document.querySelector('.ovmini.ov-float .ovfu') && !!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 2`));
        await page.evaluate(`document.querySelector('.ovmini [data-ovfu="open"]').click()`);
        assert.ok(await until(`location.pathname === '/watch' && !!document.getElementById('v') && document.getElementById('v').readyState >= 1`), 'back on its page');
        assert.ok(await until(`document.getElementById('v').currentTime >= ${at - 0.05}`), 'the page takes the second back');
        await eventually(async () => assert.deepEqual(await page.evaluate(`[!!document.querySelector('.ovmini'), OpenVibeMini.record()]`), [false, null], 'no small player on the video\'s own page, and nothing left written down'));

        // Close stops and forgets.
        await take();
        await page.evaluate(`OpenVibeMini.carry(document.getElementById('v'))`);
        assert.ok(await until(`location.pathname === '/' && !!document.querySelector('.ovmini.ov-float .ovfu')`));
        await page.evaluate(`document.querySelector('.ovmini [data-ovfu="close"]').click()`);
        assert.ok(await until(`!document.querySelector('.ovmini') && OpenVibeMini.record() === null`), 'closed and forgotten');
        await page.goto(`${base}/second`, { maxMs: 6000 }); await wait(300);
        await eventually(async () => assert.equal(await page.evaluate(`!!document.querySelector('.ovmini')`), false, 'and it does not come back on the next page'));

        // A file that cannot be played here: the card says so and keeps the way back; nothing follows to the next page.
        await page.goto(`${base}/second`, { maxMs: 6000 });
        await page.evaluate(`OpenVibeMini.open({ page: '/watch', src: '/no-such-file.webm', title: 'The harbour at night', by: 'Kim', t: 3, playing: true })`);
        assert.ok(await until(`!!document.querySelector('.ovmini.is-broken .ovfu')`), 'a file that cannot play is said, not hidden');
        await eventually(async () => assert.deepEqual(await page.evaluate(`(() => { const e = document.querySelector('.ovmini'); return [e.querySelector('.ovfu-title').textContent, !!e.querySelector('[data-ovfu="open"]'), OpenVibeMini.record()]; })()`), ['Open its page to keep watching', true, null]));
        await page.evaluate(`OpenVibeMini.close()`);
        await page.close(); await pageCtx.dispose();

        // A phone: one bar across the bottom, the picture at its left, 44 px buttons.
        const phoneCtx = await browser.newContext();
        const phone = await h.openPage(browser, phoneCtx, { width: 390, height: 780 });
        const untilP = async (expr) => { const end = Date.now() + 6000; while (Date.now() < end) { let v = false; try { v = await phone.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
        await phone.goto(`${base}/watch`, { maxMs: 6000 });
        assert.ok(await untilP(`document.getElementById('v').readyState >= 1`));
        await phone.evaluate(`OpenVibeMini.carry(document.getElementById('v'))`);
        assert.ok(await untilP(`location.pathname === '/' && !!document.querySelector('.ovmini.ov-float .ovfu') && !!document.querySelector('.ovmini video')`));
        await wait(450);
        const p = await phone.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = e.getBoundingClientRect(), f = document.querySelector('.ovmini-frame').getBoundingClientRect(), btns = ['close', 'sound', 'open'].map((k) => { const b = e.querySelector('[data-ovfu="' + k + '"]'); const br = b && b.getBoundingClientRect(); return b ? [Math.round(br.width), Math.round(br.height), b.getClientRects().length > 0] : null; });
            return { left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom, width: r.width, height: r.height, inFrame: r.left >= f.left - 1 && r.right <= f.right + 1 && r.bottom <= f.bottom + 1, btns, over: document.documentElement.scrollWidth - innerWidth, title: e.querySelector('.ovfu-title').textContent, chip: e.querySelector('.ovfu-chip').textContent }; })()`);
        assert.ok(p.left >= 7 && p.left <= 10 && p.right >= 90 && p.height > 100 && p.height < 220 && p.inFrame, `a floating card at the phone's bottom-left, clear of the bottom bar (${JSON.stringify(p)})`);
        assert.equal(p.title, 'The harbour at night'); assert.match(p.chip, /^\d+:\d\d$/);
        assert.ok(p.btns.every((b) => b && b[0] === 44 && b[1] === 44 && b[2]), 'buttons a thumb can press: ' + JSON.stringify(p.btns));
        assert.equal(p.over, 0, 'the page does not scroll sideways');
        await phone.close(); await phoneCtx.dispose();

        // The same card mounted at 390 and 1280, Paper and Vibe, with phone touch and a computer mouse.
        const rgb = (hex) => { const n = hex.replace('#', ''); return `rgb(${parseInt(n.slice(0, 2), 16)}, ${parseInt(n.slice(2, 4), 16)}, ${parseInt(n.slice(4, 6), 16)})`; };
        const pressKey = async (page, key, code, vk) => {
            await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
            await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
        };
        for (const width of [390, 1280]) {
            const height = width === 390 ? 844 : 900;
            for (const themeName of ['paper', 'vibe']) {
                const theme = BUILTIN_THEMES.find((t) => t.id === themeName);
                const mCtx = await browser.newContext();
                const m = await h.openPage(browser, mCtx, { width, height });
                const untilM = async (expr) => { const end = Date.now() + 6000; while (Date.now() < end) { let v = false; try { v = await m.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
                const controlsShown = () => untilM(`(() => { const o = document.querySelector('.ovfu'); return !!o && o.classList.contains('is-shown') && parseFloat(getComputedStyle(o).opacity) === 1; })()`);
                try {
                    await m.goto(`${base}/`, { maxMs: 6000 });
                    await m.evaluate(`(() => { document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme.id)}); document.documentElement.setAttribute('data-theme-mode', ${JSON.stringify(theme.mode)});
                        const vars = ${JSON.stringify(theme.variables)}; for (const k of Object.keys(vars)) document.documentElement.style.setProperty(k, vars[k]); })()`);
                    await m.evaluate(`OpenVibeMini.open({ page: '/watch', src: '/clip.webm', title: 'The harbour at night', by: 'Kim', t: 0.4, dur: 4, rate: 1, vol: 0, muted: true, playing: true })`);
                    assert.ok(await untilM(`!!document.querySelector('.ovmini.ov-float .ovfu') && !!document.querySelector('.ovmini video') && document.querySelector('.ovmini video').readyState >= 1`), `${width}/${themeName}: the shared card mounts`);
                    assert.ok(await untilM(`!!document.querySelector('.ovmini [data-ovfu="open"]') && !!document.querySelector('.ovmini [data-ovfu="sound"]')`), `${width}/${themeName}: chrome drawn`);
                    assert.ok(await untilM(`!!OpenVibeMini.record() && !document.querySelector('.ovmini video').paused`), `${width}/${themeName}: it plays and records its state`);
                    await wait(450);
                    const box = await m.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = e.getBoundingClientRect(), f = document.querySelector('.ovmini-frame'), fr = f.getBoundingClientRect();
                        const btns = ['close', 'sound', 'open'].map((k) => { const b = e.querySelector('[data-ovfu="' + k + '"]'); if (!b) return null; const br = b.getBoundingClientRect();
                            return [k, Math.round(br.width), Math.round(br.height), getComputedStyle(b).display !== 'none' && br.width > 0, br.left >= r.left - 1 && br.right <= r.right + 1 && br.top >= r.top - 1 && br.bottom <= r.bottom + 1]; });
                        const s = e.querySelector('[data-ovfu="sound"]').getBoundingClientRect();
                        return { x: r.left, y: r.top, w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(innerHeight - r.bottom), right: Math.round(innerWidth - r.right),
                            inFrame: r.left >= fr.left - 1 && r.right <= fr.right + 1 && r.top >= fr.top - 1 && r.bottom <= fr.bottom + 1,
                            inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
                            framePos: getComputedStyle(f).position, border: getComputedStyle(e).borderTopColor, title: e.querySelector('.ovfu-title').textContent,
                            chipState: e.querySelector('.ovfu-chip').dataset.state, chip: e.querySelector('.ovfu-chip').textContent,
                            btns, sound: { x: s.left + s.width / 2, y: s.top + s.height / 2 }, over: document.documentElement.scrollWidth - innerWidth,
                            tabbable: e.tabIndex === 0, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() }; })()`);
                    assert.deepEqual([box.title, box.chipState, box.framePos, box.tabbable], ['The harbour at night', 'vod', 'fixed', true], `${width}/${themeName}: VOD title, time chip and floating frame`);
                    assert.match(box.chip, /^\d+:\d\d$/);
                    assert.equal(box.border, rgb(theme.variables['--border']), `${width}/${themeName}: the card takes the theme's border`);
                    assert.equal(box.accent.toLowerCase(), theme.variables['--accent'].toLowerCase(), `${width}/${themeName}: palette mounted`);
                    assert.deepEqual(box.btns, [['close', 44, 44, true, true], ['sound', 44, 44, true, true], ['open', 44, 44, true, true]], `${width}/${themeName}: Close, sound and Open are whole 44 px targets`);
                    assert.ok(box.inFrame && box.inView && box.over <= 0, `${width}/${themeName}: in frame and view, no sideways scroll (${JSON.stringify(box)})`);
                    if (width === 390) assert.ok(box.x >= 7 && box.x <= 10 && box.bottom >= 7 && box.bottom <= 10 && box.w === 280, `phone bottom-left card (${JSON.stringify([box.x, box.bottom, box.w])})`);
                    else assert.ok(box.x >= 14 && box.x <= 18 && box.bottom >= 14 && box.bottom <= 18 && box.w === 340, `computer bottom-left card (${JSON.stringify([box.x, box.bottom, box.w])})`);
                    const cx = box.x + 40, cy = box.y + box.h / 2;
                    if (width === 1280) {
                        await m.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cx, y: cy });
                        assert.ok(await controlsShown(), 'mouse over shows the controls');
                        await wait(150);
                        await m.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.sound.x, y: box.sound.y, button: 'left', buttons: 1, clickCount: 1 });
                        await m.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.sound.x, y: box.sound.y, button: 'left', buttons: 0, clickCount: 1 });
                    } else {
                        await m.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy, id: 1 }] });
                        await m.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                        assert.ok(await controlsShown(), 'touch shows the controls');
                        await wait(150);
                        await m.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.sound.x, y: box.sound.y, id: 2 }] });
                        await m.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    }
                    assert.ok(await untilM(`!document.querySelector('.ovmini video').muted && OpenVibeMini.record() && OpenVibeMini.record().muted === false`), `${width}/${themeName}: sound toggles by ${width === 1280 ? 'mouse' : 'touch'}`);
                    await m.evaluate(`document.querySelector('.ovmini').focus()`);
                    const wasPaused = await m.evaluate(`document.querySelector('.ovmini video').paused`);
                    await m.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
                    await m.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
                    assert.ok(await untilM(`document.querySelector('.ovmini video').paused !== ${wasPaused}`), `${width}/${themeName}: Space plays or pauses the card`);

                    // Paused video with sound stays paused through keyboard lift, keyboard Float/dock, drag/dock and a remembered float.
                    await m.evaluate(`(() => { const v = document.querySelector('.ovmini video'); v.pause(); v.muted = false; document.documentElement.style.setProperty('--ovb-lift', '0px'); return true; })()`);
                    assert.ok(await untilM(`document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: starts paused with sound`);
                    const low = await m.evaluate(`document.querySelector('.ovmini').getBoundingClientRect().toJSON()`);
                    await m.evaluate(`document.documentElement.style.setProperty('--ovb-lift', '120px')`);
                    assert.ok(await untilM(`Math.abs(document.querySelector('.ovmini').getBoundingClientRect().top - (${low.top} - 120)) < 1.5 && document.querySelector('.ovmini').getBoundingClientRect().bottom <= innerHeight - 120 + 1`), `${width}/${themeName}: the phone keyboard lift carries the docked card above the keys`);
                    await m.evaluate(`document.documentElement.style.setProperty('--ovb-lift', '0px')`);
                    assert.ok(await untilM(`Math.abs(document.querySelector('.ovmini').getBoundingClientRect().top - ${low.top}) < 1.5`), `${width}/${themeName}: the keyboard lift resets`);
                    await m.evaluate(`document.querySelector('.ovmini').focus()`);
                    await pressKey(m, 'f', 'KeyF', 70);
                    assert.ok(await untilM(`document.querySelector('.ovmini').classList.contains('is-floating') && document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: keyboard Float keeps a paused video paused and unmuted`);
                    await m.evaluate(`document.querySelector('.ovmini').focus()`);
                    await pressKey(m, 'f', 'KeyF', 70);
                    assert.ok(await untilM(`!document.querySelector('.ovmini').classList.contains('is-floating') && document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: keyboard dock keeps paused state`);
                    const beforeDrag = await m.evaluate(`document.querySelector('.ovmini').getBoundingClientRect().toJSON()`);
                    const sx = beforeDrag.left + beforeDrag.width / 2, sy = beforeDrag.top + beforeDrag.height / 2;
                    if (width === 1280) {
                        await m.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy });
                        await m.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', buttons: 1, clickCount: 1 });
                        await m.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx + 28, y: sy + 14, button: 'left', buttons: 1 });
                        await m.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: sx + 28, y: sy + 14, button: 'left', buttons: 0, clickCount: 1 });
                    } else {
                        await m.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: sx, y: sy, id: 3 }] });
                        await m.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: sx + 24, y: sy + 12, id: 3 }] });
                        await m.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                    }
                    assert.ok(await untilM(`!document.querySelector('.ovmini').classList.contains('is-lifted') && document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: drag and dock keep a paused video paused and unmuted`);
                    const afterDrag = await m.evaluate(`document.querySelector('.ovmini').getBoundingClientRect().toJSON()`);
                    assert.ok(Math.abs(afterDrag.left - beforeDrag.left) > 3 || Math.abs(afterDrag.top - beforeDrag.top) > 3, `${width}/${themeName}: the drag moved the docked card`);
                    await m.evaluate(`(() => { const v = document.querySelector('.ovmini video'); v.muted = true; return v.play().catch(() => {}); })()`);
                    assert.ok(await untilM(`!document.querySelector('.ovmini video').paused`), `${width}/${themeName}: plays for the movement check`);
                    await m.evaluate(`document.querySelector('.ovmini video').muted = false; document.querySelector('.ovmini').focus()`);
                    await pressKey(m, 'f', 'KeyF', 70);
                    assert.ok(await untilM(`document.querySelector('.ovmini').classList.contains('is-floating') && !document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: keyboard Float keeps a playing video playing`);
                    await m.evaluate(`document.querySelector('.ovmini').focus()`);
                    await pressKey(m, 'f', 'KeyF', 70);
                    assert.ok(await untilM(`!document.querySelector('.ovmini').classList.contains('is-floating') && !document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: keyboard dock keeps playing state`);
                    await m.evaluate(`(() => { localStorage.setItem('ov-mini-place', JSON.stringify({ x: 0.1, y: 0.1, w: 0.3, mode: 'float', at: Date.now() })); OpenVibeMini.close(); return true; })()`);
                    assert.ok(await untilM(`!document.querySelector('.ovmini')`));
                    await m.evaluate(`OpenVibeMini.open({ page: '/watch', src: '/clip.webm', title: 'The harbour at night', by: 'Kim', t: 0.4, dur: 4, rate: 1, vol: 0, muted: false, playing: false })`);
                    assert.ok(await untilM(`!!document.querySelector('.ovmini.ov-float.is-floating .ovfu') && document.querySelector('.ovmini video').readyState >= 1`), `${width}/${themeName}: remembered float opens floating`);
                    await wait(500);
                    assert.ok(await untilM(`document.querySelector('.ovmini video').paused && !document.querySelector('.ovmini video').muted`), `${width}/${themeName}: remembered float leaves a paused video paused and unmuted`);
                    await m.evaluate(`localStorage.removeItem('ov-mini-place'); OpenVibeMini.close(); true`);
                    assert.ok(await untilM(`!document.querySelector('.ovmini')`));

                    // Broken media on the supported 150 px card still shows Open so the viewer can reach its page.
                    await m.evaluate(`OpenVibeMini.open({ page: '/watch', src: '/no-such-file.webm', title: 'The harbour at night', by: 'Kim', t: 3, playing: true })`);
                    assert.ok(await untilM(`!!document.querySelector('.ovmini.is-broken .ovfu')`), `${width}/${themeName}: broken media is said`);
                    assert.equal(await m.evaluate(`document.querySelector('.ovfu-title').textContent`), 'Open its page to keep watching');
                    await m.evaluate(`document.querySelector('.ovmini').focus()`);
                    let tinyWidth = 0;
                    for (let i = 0; i < 16; i++) {
                        await pressKey(m, '-', 'Minus', 189);
                        await wait(40);
                        tinyWidth = await m.evaluate(`document.querySelector('.ovmini') ? document.querySelector('.ovmini').getBoundingClientRect().width : 0`);
                        if (tinyWidth <= 155) break;
                    }
                    assert.ok(tinyWidth >= 149 && tinyWidth <= 155, `${width}/${themeName}: card reaches the supported ~150 px size (width ${tinyWidth})`);
                    await wait(250);
                    const tiny = await m.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = e.getBoundingClientRect(); const info = (sel) => { const b = e.querySelector(sel); if (!b) return null; const br = b.getBoundingClientRect(); return { w: Math.round(br.width), h: Math.round(br.height), display: getComputedStyle(b).display, dropped: b.classList.contains('is-dropped'), inside: br.left >= r.left - 1 && br.right <= r.right + 1 && br.top >= r.top - 1 && br.bottom <= r.bottom + 1, label: b.getAttribute('aria-label') }; }; return { w: Math.round(r.width), open: info('[data-ovfu="open"]'), close: info('[data-ovfu="close"]'), sound: info('[data-ovfu="sound"]') }; })()`);
                    assert.ok(tiny.open && tiny.open.w === 44 && tiny.open.h === 44 && tiny.open.display !== 'none' && !tiny.open.dropped && tiny.open.inside && tiny.open.label === 'Open the full page', `${width}/${themeName}: the 150 px broken card keeps Open (${JSON.stringify(tiny)})`);
                    assert.ok(tiny.close && tiny.close.w === 44 && tiny.close.h === 44 && tiny.close.display !== 'none' && tiny.close.inside, `${width}/${themeName}: the 150 px broken card keeps Close`);
                    assert.equal(tiny.sound, null, `${width}/${themeName}: the broken card drops the dead sound action`);
                    await m.evaluate(`document.querySelector('.ovmini [data-ovfu="open"]').click()`);
                    assert.ok(await untilM(`location.pathname === '/watch' && !!document.getElementById('v')`), `${width}/${themeName}: Open reaches the video page`);

                    // Either helper script failing still leaves Close, Open and mute (swap the failing helper across the matrix).
                    const which = (width === 390) === (themeName === 'paper') ? 'ui' : 'float';
                    failHelper = which;
                    const fCtx = await browser.newContext();
                    const fp = await h.openPage(browser, fCtx, { width, height });
                    const untilF = async (expr) => { const end = Date.now() + 6000; while (Date.now() < end) { let v = false; try { v = await fp.evaluate(expr); } catch { v = false; } if (v) return v; await wait(60); } return false; };
                    try {
                        await fp.goto(`${base}/`, { maxMs: 6000 });
                        await fp.evaluate(`(() => { document.documentElement.setAttribute('data-theme', ${JSON.stringify(theme.id)}); document.documentElement.setAttribute('data-theme-mode', ${JSON.stringify(theme.mode)}); const vars = ${JSON.stringify(theme.variables)}; for (const k of Object.keys(vars)) document.documentElement.style.setProperty(k, vars[k]); })()`);
                        await fp.evaluate(`OpenVibeMini.open({ page: '/watch', src: '/clip.webm', title: 'The harbour at night', by: 'Kim', t: 0.4, dur: 4, rate: 1, vol: 0, muted: true, playing: true })`);
                        if (which === 'ui') {
                            assert.ok(await untilF(`!!document.querySelector('.ovmini .ovmini-fallback') && !document.querySelector('.ovfu')`), `${width}/${themeName}: UI helper failure shows fallback controls`);
                            assert.ok(await untilF(`!!OpenVibeMini.record() && !document.querySelector('.ovmini video').paused`), `${width}/${themeName}: playing card with fallback records state`);
                            const fb = await fp.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = e.getBoundingClientRect(); const out = {}; for (const k of ['sound', 'open', 'close']) { const b = e.querySelector('[data-ov-mini-fallback="' + k + '"]'); const br = b && b.getBoundingClientRect(); out[k] = b ? [Math.round(br.width), Math.round(br.height), getComputedStyle(b).display !== 'none', br.left >= r.left - 1 && br.right <= r.right + 1 && br.top >= r.top - 1 && br.bottom <= r.bottom + 1, b.getAttribute('aria-label')] : null; } return out; })()`);
                            for (const k of ['sound', 'open', 'close']) assert.deepEqual(fb[k] && fb[k].slice(0, 4), [44, 44, true, true], `${width}/${themeName}: fallback ${k} is a whole button (${JSON.stringify(fb)})`);
                            await fp.evaluate(`document.querySelector('.ovmini [data-ov-mini-fallback="sound"]').click()`);
                            assert.ok(await untilF(`!document.querySelector('.ovmini video').muted`), `${width}/${themeName}: fallback mute works`);
                            if (width === 390 && themeName === 'paper') {
                                await fp.evaluate(`document.querySelector('.ovmini [data-ov-mini-fallback="close"]').click()`);
                                assert.ok(await untilF(`!document.querySelector('.ovmini') && OpenVibeMini.record() === null`), `${width}/${themeName}: fallback Close works`);
                            } else {
                                await fp.evaluate(`document.querySelector('.ovmini [data-ov-mini-fallback="open"]').click()`);
                                assert.ok(await untilF(`location.pathname === '/watch' && !!document.getElementById('v')`), `${width}/${themeName}: fallback Open reaches the page`);
                            }
                        } else {
                            assert.ok(await untilF(`!!document.querySelector('.ovmini .ovfu') && !document.querySelector('.ovmini.ov-float')`), `${width}/${themeName}: Float helper failure still shows the shared chrome`);
                            assert.ok(await untilF(`!!OpenVibeMini.record() && !document.querySelector('.ovmini video').paused`), `${width}/${themeName}: playing card with chrome records state`);
                            const ch = await fp.evaluate(`(() => { const e = document.querySelector('.ovmini'), r = e.getBoundingClientRect(); const out = {}; for (const k of ['sound', 'open', 'close']) { const b = e.querySelector('[data-ovfu="' + k + '"]'); const br = b && b.getBoundingClientRect(); out[k] = b ? [Math.round(br.width), Math.round(br.height), getComputedStyle(b).display !== 'none', br.left >= r.left - 1 && br.right <= r.right + 1 && br.top >= r.top - 1 && br.bottom <= r.bottom + 1] : null; } return out; })()`);
                            for (const k of ['sound', 'open', 'close']) assert.deepEqual(ch[k], [44, 44, true, true], `${width}/${themeName}: chrome ${k} present without Float (${JSON.stringify(ch)})`);
                            await fp.evaluate(`document.querySelector('.ovmini [data-ovfu="sound"]').click()`);
                            assert.ok(await untilF(`!document.querySelector('.ovmini video').muted`), `${width}/${themeName}: chrome mute works without Float`);
                            if (width === 1280 && themeName === 'paper') {
                                await fp.evaluate(`document.querySelector('.ovmini [data-ovfu="close"]').click()`);
                                assert.ok(await untilF(`!document.querySelector('.ovmini') && OpenVibeMini.record() === null`), `${width}/${themeName}: chrome Close works without Float`);
                            } else {
                                await fp.evaluate(`document.querySelector('.ovmini [data-ovfu="open"]').click()`);
                                assert.ok(await untilF(`location.pathname === '/watch' && !!document.getElementById('v')`), `${width}/${themeName}: chrome Open reaches the page without Float`);
                            }
                        }
                    } finally { await fp.close(); await fCtx.dispose(); failHelper = null; }

                    await m.evaluate(`OpenVibeMini.close()`);
                    assert.ok(await untilM(`!document.querySelector('.ovmini')`));
                } finally { await m.close(); await mCtx.dispose(); }
            }
        }
        console.log('mini-chrome: comes along from the player\'s button, same second, OVFloat card and shared VOD chrome, tap pause kept across pages, closes for the page\'s own video, hands the second back, Close forgets, a floating phone card, and the mounted 390/1280 Paper/Vibe touch/mouse matrix');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
