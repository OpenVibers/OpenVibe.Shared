'use strict';
// The one slim row (ov-player-row.js) with a host's own timeline box, in real Chrome (OpenVibe.Video, 12-29: its own box
// in the bar put the seek bar beside the buttons, 51 px wide at 390, and its row had two ⋯ buttons, its own and More).
// On the demo page (docs/player-demo.html &box=1, a host shaped like Video's: the track with a line of text in a box of
// its own in the bar, the timeline's buttons in its own ⋯ menu in the row), at 320, 390, 520, 521 and 1280, fine and
// coarse pointer, dark and light:
//   - on a phone-wide player the track takes at least 90 % of the player's width, above every button, and there is one
//     More: the host's menu, left empty, steps out; Back 10 s comes to the row; the rest is in More, the same elements,
//     each a 44 px target on touch, uncovered, pressed for real (their handlers and disabled states stay); every action is
//     reached by Tab; Escape in More closes it and goes back to More, the host's own Escape handler untouched;
//   - a player turned wide and back keeps the focus (the host's menu opener, then More) and gives the host its menu back
//     with every button in it;
//   - from 521 px up the host's bar is exactly as it was (no one row, no More, its menu with its buttons).
// And for every host (the shared box of a recording, the live bar in place, the host's own box): no track is ever
// narrower than half of its player.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const files = require('../files');
const root = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-player-row-hosts-chrome: skipped (no Chrome)'); process.exit(0); }

const SERVED = new Set([...files.BROWSER, ...files.STYLES]);
const HOUR = 3600000;
const FRAMES = { status: 'ready', max_distance_ms: 60000, recent: [], sheets: [{ url: '/frames/s0.svg', from_ms: 0, to_ms: HOUR, cols: 10, rows: 10, tile_w: 160, tile_h: 90,
    tiles: Array.from({ length: 100 }, (_, i) => ({ index: i, at_ms: i * 36000 })) }] };
// Before the demo's own script: a <video> that plays without a file (an hour long, or live).
const STUB = `<script>
(() => {
    const live = /preset=live/.test(location.search), v = document.querySelector('.box video');
    let playing = false, t = 0;
    Object.defineProperty(v, 'paused', { get: () => !playing });
    Object.defineProperty(v, 'ended', { get: () => false });
    Object.defineProperty(v, 'duration', { get: () => (live ? Infinity : 3600) });
    Object.defineProperty(v, 'readyState', { get: () => 4 });
    Object.defineProperty(v, 'currentTime', { get: () => t, set: (x) => { t = +x; for (const e of ['seeking', 'timeupdate', 'seeked']) v.dispatchEvent(new Event(e)); } });
    v.play = () => { playing = true; v.dispatchEvent(new Event('play')); return Promise.resolve(); };
    v.pause = () => { playing = false; v.dispatchEvent(new Event('pause')); };
})();
</script>`;

const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/docs/player-demo.html') {
        const html = fs.readFileSync(path.join(root, 'docs/player-demo.html'), 'utf8').replace('<script src="../ov-player-core.js">', `${STUB}\n<script src="../ov-player-core.js">`);
        res.writeHead(200, { 'content-type': 'text/html' }); return res.end(html);
    }
    if (p === '/v1/timelines/med_demo') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ frames: FRAMES, ranges: [{ from_ms: 0, to_ms: HOUR }] })); }
    if (p.startsWith('/frames/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#456"/></svg>'); }
    const f = p.slice(1);
    if (SERVED.has(f)) { res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, f))); }
    res.writeHead(404); res.end();
});

const HOSTS = {
    shared: '?preset=recording&edge=1&frames=/v1/timelines/med_demo&captions=1',
    live: '?preset=live&host=1&bar=1',
    box: '?preset=recording&edge=1&box=1&captions=1',
};

async function open(browser, base, host, { width, touch, mode }) {
    const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
    await p.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
    await p.goto(`${base}/docs/player-demo.html${HOSTS[host]}`, { maxMs: 8000 });
    await p.evaluate(`document.documentElement.style.colorScheme = '${mode}'`);
    await p.evaluate('window.demoPlayer.ready.then(() => true)');
    // The track is in the bar with its sheet applied, and the row has laid it out.
    await h.eventually(async () => assert.ok(await p.evaluate(`(() => { const t = document.querySelector('.ov-player-bar .ovtl-track'); return !!t && parseFloat(getComputedStyle(t).height) > 0; })()`), `${host} at ${width}: the track is in the bar`), { timeout: 8000 });
    await new Promise((ok) => setTimeout(ok, 150));
    return p;
}

// The check for every host: a track is never narrower than half of its player.
const TRACK = `(() => { const t = document.querySelector('.ov-player-bar .ovtl-track').getBoundingClientRect(), p = document.querySelector('.ov-player').getBoundingClientRect();
    return { track: t.width, player: p.width, t: t.top, b: t.bottom }; })()`;
async function half(p, label) {
    const g = await p.evaluate(TRACK);
    assert.ok(g.track >= g.player / 2, `${label}: the track is ${Math.round(g.track)} px of a ${Math.round(g.player)} px player, not less than half`);
    return g;
}

async function checkHost(browser, base, host, { width, touch, mode }) {
    const label = `${host} at ${width}, ${touch ? 'coarse' : 'fine'}, ${mode}`;
    const p = await open(browser, base, host, { width, touch, mode });
    try {
        await half(p, label);
        if (host === 'shared' && width <= 520) {
            // The shared box as before: Back 10 s where the timeline keeps it, nothing stepped out.
            assert.deepStrictEqual(await p.evaluate(`[!!document.querySelector('.ov-player.is-phone-row'), !!document.querySelector('.ovp-timeline .ovtl-back') || !!document.querySelector('.ov-player-more-menu .ovtl-back'), document.querySelectorAll('.ov-player-emptied').length]`),
                [true, true, 0], `${label}: the shared box is as it was`);
        }
        assert.ok(await p.evaluate('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

async function checkBox(browser, base, { width, touch, mode, turn }) {
    const label = `the host's own box at ${width}, ${touch ? 'coarse' : 'fine'}, ${mode}`;
    const phone = width <= 520;
    const p = await open(browser, base, 'box', { width, touch, mode });
    const ev = (js) => p.evaluate(js);
    const press = async (x, y) => {
        if (touch) {
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } else for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    };
    const key = async (k, code, vk, shift) => {
        // Enter carries its text, so a focused button is pressed as by a keyboard.
        for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: shift ? 8 : 0, ...(type === 'keyDown' && k === 'Enter' ? { text: '\r' } : {}) });
    };
    const awake = () => ev(`document.querySelector('.ov-player').classList.remove('is-idle')`);
    // The controls that show: where each is, and what is on top at its centre.
    const shown = (scope) => ev(`(() => { const v = document.querySelector('video').getBoundingClientRect();
        const list = [...document.querySelectorAll(${JSON.stringify(scope)})].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })
            .map((e) => { const r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                return { name: e.getAttribute('aria-label') || String(e.className), cls: String(e.className), l: r.left, t: r.top, r: r.right, b: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2, top: !!at && (at === e || e.contains(at)) }; });
        return { pic: { l: v.left, t: v.top, r: v.right, b: v.bottom }, list }; })()`);
    const fits = ({ pic, list }, where) => {
        for (const c of list) {
            assert.ok(c.l >= pic.l - 0.5 && c.r <= pic.r + 0.5 && c.t >= pic.t - 0.5 && c.b <= pic.b + 0.5, `${label}: ${c.name} lies whole on the picture${where}`);
            assert.ok(c.top, `${label}: nothing covers ${c.name}${where}`);
            if (touch) assert.ok(c.b - c.t >= 44 - 0.5 && c.r - c.l >= 44 - 0.5, `${label}: ${c.name} is a 44 px target on touch${where} (${c.r - c.l}×${c.b - c.t})`);
        }
    };
    const host = `(() => { const m = document.querySelector('.demo-tlmenu'); return { shown: m.getClientRects().length > 0, buttons: [...m.querySelectorAll('.ovtl-btn')].filter((b) => b.style.display !== 'none').length, open: m.open }; })()`;
    try {
        const g = await half(p, label);
        if (!phone) {
            assert.deepStrictEqual(await ev(`[!!document.querySelector('.ov-player.is-one-row, .ov-player-more, .ov-player-emptied'), document.querySelector('.ov-player-bar > .demo-tlbox') !== null]`), [false, true],
                `${label}: wider than 520 px the host's bar is as it was`);
            assert.deepStrictEqual(await ev(host), { shown: true, buttons: 5, open: false }, `${label}: the host's menu holds all its buttons`);
            assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);
            return;
        }
        assert.ok(g.track >= g.player * 0.9, `${label}: the track is ${Math.round(g.track)} px of a ${Math.round(g.player)} px player, at least 90 %`);
        await awake();
        const row = await h.eventually(async () => {
            const r = await shown('.ov-player-bar button:not(.ov-player-more-menu *), .ov-player-bar summary, .ov-player-volume-slider');
            fits(r, '');
            return r;
        });
        // One More: the host's ⋯ steps out, its buttons are in the one menu or the row.
        assert.deepStrictEqual(row.list.filter((c) => c.name === 'More' || c.name === 'Timeline options').map((c) => c.name), ['More'], `${label}: one More (${row.list.map((c) => c.name).join(', ')})`);
        assert.deepStrictEqual(await ev(host), { shown: false, buttons: 0, open: false }, `${label}: the host's emptied menu steps out`);
        // The track has the line above the buttons: no button beside it.
        for (const c of row.list) assert.ok(c.t >= g.b - 0.5, `${label}: ${c.name} is under the track, not beside it`);
        const folded = await ev(`[...document.querySelectorAll('.ov-player-more-menu button')].map((b) => b.getAttribute('aria-label'))`);
        for (const n of ['Share at this moment', 'Start from the beginning', 'Previous moment', 'Next moment', 'Playback speed: 1×']) assert.ok(folded.includes(n), `${label}: ${n} is in More (${folded.join(', ')})`);
        const backIn = row.list.some((c) => c.name === 'Back 10 seconds');
        assert.ok(backIn || folded.includes('Back 10 seconds'), `${label}: Back 10 s is in the row or in More`);
        if (touch) assert.ok(backIn, `${label}: Back 10 s fits the row on a touch screen`);
        assert.ok(await ev('document.documentElement.scrollWidth <= innerWidth'), `${label}: no sideways scroll`);

        // Pressed for real: the same buttons with their own handlers and disabled states.
        await ev(`(() => { document.querySelector('video').currentTime = 600; return true; })()`);
        if (backIn) {
            const b = row.list.find((c) => c.name === 'Back 10 seconds');
            await awake();
            await press(b.x, b.y);
            await h.eventually(async () => assert.strictEqual(await ev('document.querySelector("video").currentTime'), 590, `${label}: Back 10 s in the row goes back 10 s`));
        }
        const more = row.list.find((c) => c.name === 'More');
        const openMore = async () => {
            await awake();
            await press(more.x, more.y);
            await h.eventually(async () => assert.ok(await ev(`!document.querySelector('.ov-player-more-menu').hidden`), `${label}: More opens its menu`));
        };
        await openMore();
        const menu = await shown('.ov-player-more-menu button');
        fits(menu, ' in More');
        const start = menu.list.find((c) => c.name === 'Start from the beginning');
        await press(start.x, start.y);
        await h.eventually(async () => assert.deepStrictEqual(await ev(`[document.querySelector('video').currentTime, window.demoHost.actions.includes('start'), document.querySelector('.ovtl-start').disabled]`), [0, true, true],
            `${label}: Start in More goes to the start, the host hears it, and the button is now disabled where it is`));
        await openMore();
        const share = (await shown('.ov-player-more-menu .ovtl-share')).list[0];
        await press(share.x, share.y);
        await h.eventually(async () => assert.ok(await ev(`window.demoHost.actions.includes('share')`), `${label}: Share in More shares`));

        // Escape from a button in More: the menu closes and More has the focus; the host's own menu is not touched.
        await ev(`document.querySelector('video').currentTime = 600`);
        await openMore();
        assert.ok(await ev(`document.querySelector('.ov-player-more-menu').contains(document.activeElement)`), `${label}: the focus goes into More`);
        await key('Escape', 'Escape', 27);
        await h.eventually(async () => assert.ok(await ev(`document.querySelector('.ov-player-more-menu').hidden && document.activeElement === document.querySelector('.ov-player-more')`), `${label}: Escape closes More and goes back to it`));
        assert.deepStrictEqual(await ev(host), { shown: false, buttons: 0, open: false }, `${label}: the host's menu stays out`);

        // Tab reaches every action: the row, then More opened with Enter and its buttons.
        const tabs = async (n) => {
            const seen = [];
            for (let i = 0; i < n; i++) {
                await key('Tab', 'Tab', 9);
                const a = await ev(`(() => { const a = document.activeElement; return a && document.querySelector('.ov-player').contains(a) ? a.getAttribute('aria-label') || a.className : null; })()`);
                if (!a) break;
                seen.push(a);
            }
            return seen;
        };
        await awake();
        await ev(`document.querySelector('.ov-player-play').focus()`);
        const inRow = await tabs(12);
        for (const n of ['More', 'Fullscreen (f)', ...(backIn ? ['Back 10 seconds'] : [])]) assert.ok(inRow.includes(n), `${label}: Tab reaches ${n} (${inRow.join(', ')})`);
        await awake();
        await ev(`document.querySelector('.ov-player-more').focus()`);
        await key('Enter', 'Enter', 13);
        await h.eventually(async () => assert.ok(await ev(`!document.querySelector('.ov-player-more-menu').hidden`), `${label}: Enter on More opens it`));
        const first = await ev(`document.activeElement.getAttribute('aria-label')`);
        const inMenu = [first, ...(await tabs(12))];
        const want = await ev(`[...document.querySelectorAll('.ov-player-more-menu button:not([disabled])')].map((b) => b.getAttribute('aria-label'))`);
        for (const n of want) assert.ok(inMenu.includes(n), `${label}: Tab reaches ${n} in More (${inMenu.join(', ')})`);
        // Tab went on past the menu: More closes it.
        await ev(`document.querySelector('.ov-player-more-menu').hidden || document.querySelector('.ov-player-more').click()`);

        if (turn) {
            // Turned wide with the focus on Share in More: Share is back in the host's closed menu, the focus on its opener;
            // narrow again, that opener steps out and the focus goes to More.
            const size = (w) => p.send('Emulation.setDeviceMetricsOverride', { width: w, height: w > 700 ? 800 : 844, deviceScaleFactor: 1, mobile: false });
            await ev(`(() => { window.__share = document.querySelector('.ovtl-share'); document.querySelector('.ov-player').classList.remove('is-idle'); if (document.querySelector('.ov-player-more-menu').hidden) document.querySelector('.ov-player-more').click(); window.__share.focus(); return true; })()`);
            assert.strictEqual(await ev(`document.activeElement === window.__share`), true, `${label}: Share in More has the focus`);
            await size(1280);
            await h.eventually(async () => assert.ok(await ev(`!document.querySelector('.ov-player.is-one-row')`), `${label}: at 1280 the full bar is back`), { timeout: 8000 });
            assert.deepStrictEqual(await ev(host), { shown: true, buttons: 5, open: false }, `${label}: turned wide, the host's menu is back with all its buttons`);
            assert.deepStrictEqual(await ev(`[document.querySelector('.demo-tlmenu').contains(window.__share), document.activeElement.getAttribute('aria-label'), !!document.querySelector('.ov-player-more, .ov-player-emptied')]`),
                [true, 'Timeline options', false], `${label}: Share, the same button, is in the host's menu again, and the focus on its opener`);
            await half(p, `${label}, turned wide`);
            await size(390);
            await h.eventually(async () => assert.ok(await ev(`!!document.querySelector('.ov-player.is-phone-row')`), `${label}: at 390 again the one row comes`), { timeout: 8000 });
            assert.strictEqual(await ev(`document.activeElement === document.querySelector('.ov-player-more')`), true, `${label}: the opener stepped out, the focus is on More`);
            const again = await half(p, `${label}, narrow again`);
            assert.ok(again.track >= again.player * 0.9, `${label}: narrow again, the track is at least 90 % of the player`);
        }
        assert.deepStrictEqual(p.state.errors.filter((e) => e.source === 'exception').map((e) => e.text), [], `${label}: no page errors`);
    } finally {
        await p.close();
    }
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovrowhosts-')) });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
        for (const [width, touch, mode, turn] of [[320, true, 'dark'], [320, false, 'light'], [390, true, 'light', true], [390, false, 'dark'], [520, true, 'dark'], [520, false, 'light'],
            [521, true, 'light'], [521, false, 'dark'], [1280, false, 'light'], [1280, true, 'dark']]) await checkBox(browser, base, { width, touch, mode, turn });
        let i = 0;
        for (const host of ['shared', 'live']) for (const width of [320, 390, 520, 521, 1280]) await checkHost(browser, base, host, { width, touch: width <= 520, mode: i++ % 2 ? 'light' : 'dark' });
        console.log('ov-player-row-hosts-chrome: a host\'s own timeline box (Video\'s shape) at 320, 390, 520, 521 and 1280, fine and coarse: on a phone the track is 90 % of the player above one row with one More (the host\'s emptied menu steps out), Back 10 s in the row, every action pressed by touch and reached by Tab, the focus kept over a turn; wide, the bar as it was; and no track of any host narrower than half of its player');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
