'use strict';
// Animated names move while somebody looks at them (12-28: in a chat dozens of name effects repainted 60 times a second).
// In a real headless Chrome, at 390 and 1280 px, a chat of 60 names wearing every effect (items.css's name-fx-*, the warp
// hat, the old card's rainbow and glitch):
//   - without name-motion.js every one stands still on its frame, and nothing runs;
//   - with it, nothing moves until somebody is there; then the newest twelve on the screen move, starting from the frame
//     they stood on, and the name under the pointer moves as well;
//   - left alone, each plays on to that same frame and stops; off the screen they stop at once;
//   - the chat grows: the new names are the newest twelve, found without a MutationObserver;
//   - a focused name scrolled off the screen stands still; a sign 25 ms before the deadline still ends (a page clock);
//   - Calm plays them slower, Off and a print keep them still; one IntersectionObserver and one listener for the page;
//   - 12-28 second review: under Calm, with the real theme-loader.js, an animation that starts around a moving name, or
//     another display change, does not slow it below Calm's rate; an OBS browser source with no navbar (items.js alone, as Live's OBS chat) moves its
//     newest names with nobody touching it; a page that sets Off when the device asks for less motion (Chat's room
//     embed, no theme-loader) stops them at once, while somebody is still there.
// Skipped (exit 0) without Chrome or with OV_SKIP_BROWSER=1.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const h = require('../browser-harness');
const serveCss = require('./helpers/serve-css');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('name-motion-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const FX = ['rainbow', 'golden', 'neon', 'fire', 'ice', 'galaxy', 'glitch', 'hologram', 'toxic', 'blood', 'divine', 'shadow', 'void', 'vegas', 'twofat'];
const row = (i) => {
    const k = i % (FX.length + 2);
    const name = k === FX.length ? `<b class="openvibe-name-fx-rainbow">Old card ${i}</b>` : k === FX.length + 1 ? `<b class="openvibe-name-fx-glitch">Old glitch ${i}</b>` : `<a href="#n${i}" class="ov-fx name-fx-${FX[k]}">Name ${i}</a>`;
    return `<p class="row">${i % 4 === 0 ? '<span class="ov-hat ov-hat-warp" aria-hidden="true">🎩</span>' : ''}${name}<span>: hello</span></p>`;
};
const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Names</title><link rel="icon" href="data:,">
<link rel="stylesheet" href="/theme-loader.css"><link rel="stylesheet" href="/items.css"><link rel="stylesheet" href="/user-card.css">
<style>body{margin:0;background:#0f1420;color:#eee;font:600 16px sans-serif}.row{display:flex;align-items:center;gap:4px;min-height:44px;margin:0;padding:0 12px}</style></head>
<body><main id="chat">${Array.from({ length: 60 }, (_, i) => row(i + 1)).join('')}</main>
<script>
// What the file makes: observers and listeners, counted from before it loads.
window.made = { io: 0, mo: 0, reports: 0, listeners: new Set() };
const IO = IntersectionObserver, MO = MutationObserver, add = EventTarget.prototype.addEventListener;
// Its reports are counted too: until the first one no name is known to be on the screen.
window.IntersectionObserver = class extends IO { constructor(cb, o) { super((...a) => { made.reports++; return cb(...a); }, o); made.io++; } };
window.MutationObserver = class extends MO { constructor(...a) { super(...a); made.mo++; } };
EventTarget.prototype.addEventListener = function (type, fn, o) { if (window.counting) made.listeners.add(fn); return add.call(this, type, fn, o); };
const OURS = /^(nameFx|ovHatWarp$|openvibe-rainbow$|openvibe-glitch$)/;
const runs = (el) => el.getAnimations({ subtree: true }).filter((a) => OURS.test(a.animationName));
window.rows = () => [...document.querySelectorAll('.row')];
window.moving = () => rows().filter((r) => runs(r).some((a) => a.playState === 'running')).map((r) => r.querySelector('a, b').textContent);
window.anyRunning = () => document.getAnimations().filter((a) => OURS.test(a.animationName || '') && a.playState === 'running').length;
// The newest twelve names that are on the screen, by their place in the chat (each came after the one above it).
window.newest = () => rows().filter((r) => { const b = r.querySelector('a, b').getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }).slice(-12).map((r) => r.querySelector('a, b').textContent);
// Every painted value an effect moves, of every name, its hat and its reels.
const PROPS = ['backgroundPosition', 'textShadow', 'filter', 'transform', 'color', 'opacity'];
window.snap = () => rows().map((r) => [...r.querySelectorAll('.ov-hat, a, b')].flatMap((el) => [null, '::before', '::after'].map((p) => { const s = getComputedStyle(el, p); return PROPS.map((k) => s[k]).join('|') + (p ? '|' + s.content : ''); })).join('\\n'));
const nums = (s) => (s.match(/-?\\d*\\.?\\d+(e-?\\d+)?/g) || []).map(Number);
window.same = (a, b) => a.map((x, i) => { const y = b[i], p = nums(x), q = nums(y); return x.replace(/-?\\d*\\.?\\d+(e-?\\d+)?/g, '#') === y.replace(/-?\\d*\\.?\\d+(e-?\\d+)?/g, '#') && p.every((v, j) => Math.abs(v - q[j]) < 0.02) ? '' : rows()[i].textContent + ': ' + x + ' / ' + y; }).filter(Boolean);
window.load = () => new Promise((ok, no) => { counting = true; const s = document.createElement('script'); s.src = '/shared/name-motion.js'; s.onload = () => { counting = false; ok(1); }; s.onerror = no; document.head.appendChild(s); });
</script></body></html>`;

// The same chat with something in the head and after the names.
const pageWith = (head, tail = '') => PAGE.replace('<link rel="icon" href="data:,">', `<link rel="icon" href="data:,">${head}`).replace('</body>', `${tail}</body>`);
const PAGES = {
    '/': PAGE,
    // Calm in this browser (theme-loader.js reads it before the first paint), and a box that can start an animation.
    '/calm': pageWith(`<script>localStorage.setItem('ov_display', JSON.stringify({ motion: 'reduced', at: 1 }));</script><script src="/shared/theme-loader.js"></script>
<style>.flash{animation:flash .4s ease-out}@keyframes flash{from{opacity:.8}to{opacity:1}}</style>`, `<script>window.flashed = 0; addEventListener('animationstart', (e) => { if (e.animationName === 'flash') flashed++; });</script>`),
    // Live's OBS chat: an OBS browser source, items.css and items.js, no navbar.
    '/obs': pageWith(`<script>window.obsstudio = { pluginVersion: '2.24.0' };</script>`, '<script src="/shared/items.js" defer></script>'),
    // Chat's room embed (room-embed-mode.js): Off when the device asks for less motion, followed as it changes.
    '/embed': pageWith(`<script>(function () { const html = document.documentElement, q = matchMedia('(prefers-reduced-motion: reduce)'); const apply = () => { if (q.matches) html.setAttribute('data-ov-motion', 'off'); else html.removeAttribute('data-ov-motion'); }; apply(); q.addEventListener('change', apply); })();</script>`),
};

// The legacy glitch is the only effect here. A page without a navbar must still discover it.
for (const theme of ['light', 'dark']) {
    PAGES['/glitch-' + theme] = pageWith(
        `<style>html body{background:${theme === 'light' ? '#fff' : '#101820'};color:${theme === 'light' ? '#222' : '#eee'}} .row a{display:inline-flex;align-items:center;min-width:44px;min-height:44px;color:inherit}</style>`,
        '<script src="/shared/items.js" defer></script>')
        .replace(/<main id="chat">[\s\S]*?<\/main>/, '<main id="chat"><p class="row"><a href="#name" id="name" class="openvibe-name-fx-glitch">Example</a></p></main>');
}

const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = req.url.split('?')[0];
    if (['/shared/name-motion.js', '/shared/items.js', '/shared/theme-loader.js'].includes(u)) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, u.slice('/shared/'.length)))); }
    if (PAGES[u]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGES[u]); }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-name-motion-')), args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        for (const width of [390, 1280]) {
            const label = `${width}px`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: width < 700 ? 844 : 860 });
            const ev = (js) => p.evaluate(js);
            const json = async (js) => JSON.parse(await ev(`JSON.stringify(${js})`));
            const point = (x, y) => p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(base + '/');
                await h.eventually(async () => assert.equal(await ev('document.getAnimations().length > 60'), true, `${label}: every effect has its run`), { timeout: 5000 });

                // Without the script: every name stands still on its frame.
                assert.equal(await ev('anyRunning()'), 0, `${label}: without name-motion.js no name moves`);
                const still = await json('snap()');
                await point(30, 30);
                assert.equal(await ev('anyRunning()'), 0, `${label}: without name-motion.js a pointer moves nothing either`);

                await ev('load()');
                assert.deepEqual(await json('[made.io, made.mo, made.listeners.size]'), [1, 0, 1], `${label}: one IntersectionObserver, no MutationObserver, one listener`);
                await h.eventually(async () => assert.equal(await ev('made.reports > 0'), true, `${label}: the observer has said which names are on the screen`), { timeout: 2000 });
                assert.equal(await ev('anyRunning()'), 0, `${label}: loaded, nothing moves while nobody is there`);

                // Somebody is there: the newest twelve on the screen move, from the frame they stood on.
                assert.deepEqual(await json(`(() => { const a = snap(); dispatchEvent(new MouseEvent('mousemove')); return same(a, snap()); })()`), [], `${label}: starting, no name jumps from its still frame`);
                const newest = await json('newest()');
                assert.equal(newest.length, 12, `${label}: more than twelve names are on the screen`);
                assert.deepEqual(await json('moving()'), newest, `${label}: the newest twelve on the screen move`);
                await h.eventually(async () => assert.notDeepEqual(await json('snap()'), still, `${label}: and they do move`), { timeout: 2000 });

                // The pointer on an older name: it moves as well.
                const older = await json(`(() => { const n = rows().find((r) => !moving().includes(r.querySelector('a, b').textContent) && r.getBoundingClientRect().top > 0).querySelector('a, b'); const b = n.getBoundingClientRect(); return [n.textContent, b.left + 4, b.top + b.height / 2]; })()`);
                await point(older[1], older[2]);
                await h.eventually(async () => assert.deepEqual((await json('moving()')).sort(), [...newest, older[0]].sort(), `${label}: the name under the pointer moves too`), { timeout: 2000 });

                // Left alone (the pointer on empty space): each plays on to its frame and stops there.
                await point(width - 4, 4);
                await h.eventually(async () => assert.equal(await ev('anyRunning()'), 0, `${label}: left alone, the names come to rest`), { timeout: 20000, every: 250 });
                assert.deepEqual(await json(`same(${JSON.stringify(still)}, snap())`), [], `${label}: each rests on the frame it started from`);

                // The chat grows at the bottom: the new names are the newest twelve.
                await ev(`(() => { scrollTo(0, document.documentElement.scrollHeight); document.getElementById('chat').insertAdjacentHTML('beforeend', ${JSON.stringify([61, 62, 63, 64].map(row).join(''))}); scrollTo(0, document.documentElement.scrollHeight); return 1; })()`);
                await point(width - 6, 6);
                await h.eventually(async () => assert.deepEqual(await json('moving()'), await json('newest()'), `${label}: after the chat grew, the newest twelve on the screen move`), { timeout: 3000 });
                assert.ok((await json('moving()')).includes('Name 64'), `${label}: the newest name moves`);
                assert.equal(await ev('made.mo'), 0, `${label}: new names are found without a MutationObserver`);

                // Off the screen: they stop at once, on their frame.
                await ev('scrollTo(0, 0); 1');
                await point(width - 4, 4);
                await h.eventually(async () => assert.deepEqual(await json('moving()'), await json('newest()'), `${label}: back at the top, only the names there move`), { timeout: 3000 });
                assert.equal(await ev(`runs(rows().at(-1)).every((a) => a.playState !== 'running')`), true, `${label}: a name off the screen stands still`);

                // 12-28 review C1: a name with the focus, scrolled wholly off the screen while it keeps it, stands still too.
                const kept = await ev(`(() => { const a = document.querySelector('a.ov-fx'); a.focus({ preventScroll: true }); return a.textContent; })()`);
                await point(width - 6, 6);
                await h.eventually(async () => assert.ok((await json('moving()')).includes(kept), `${label}: the focused name moves while it is on the screen`), { timeout: 3000 });
                await ev(`scrollTo(0, document.documentElement.scrollHeight); 1`);
                await point(width - 4, 4);
                assert.equal(await ev(`document.activeElement.textContent`), kept, `${label}: the name keeps the focus off the screen`);
                await h.eventually(async () => {
                    assert.equal(await ev(`runs(document.activeElement).some((a) => a.playState === 'running')`), false, `${label}: a focused name off the screen stands still`);
                    assert.deepEqual(await json('moving()'), await json('newest()'), `${label}: and only the names on the screen move`);
                }, { timeout: 3000 });
                await ev(`document.activeElement.blur(); scrollTo(0, 0); 1`);
                await point(width - 6, 6);

                // Calm plays them slower.
                await ev(`document.documentElement.setAttribute('data-ov-motion', 'reduced'); dispatchEvent(new CustomEvent('ov:display')); 1`);
                await h.eventually(async () => assert.deepEqual(await json(`[...new Set(document.getAnimations().filter((a) => a.playState === 'running' && OURS.test(a.animationName || '')).map((a) => a.playbackRate))]`), [0.6], `${label}: Calm plays them at 0.6`), { timeout: 2000 });

                // A print: every name on its still frame at once.
                await ev(`dispatchEvent(new Event('beforeprint')); 1`);
                assert.equal(await ev('anyRunning()'), 0, `${label}: a print stands still`);
                await ev(`dispatchEvent(new Event('afterprint')); 1`);
                await point(width - 6, 6);
                await h.eventually(async () => assert.equal(await ev('anyRunning() > 0'), true, `${label}: after the print they move again`), { timeout: 2000 });

                // Off: nothing moves, not even under the pointer.
                await ev(`document.documentElement.setAttribute('data-ov-motion', 'off'); dispatchEvent(new CustomEvent('ov:display')); 1`);
                assert.equal(await ev('anyRunning()'), 0, `${label}: Off stops every name`);
                await point(older[1], older[2]);
                assert.equal(await ev('anyRunning()'), 0, `${label}: Off keeps them still under the pointer`);
            } finally {
                await p.close();
            }
        }
        // 12-28 review C2: a sign a hair before the deadline still ends. On a page clock moved by hand (Date.now and
        // setTimeout, nothing waits): a sign at 0 and one at 25 ms; at 5000 ms the first timer finds 25 ms left, and the
        // names must still rest at 5025 ms with nobody there (the old cut-off kept them playing with no timer left).
        {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
            const ev = (js) => p.evaluate(js);
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(base + '/');
                await h.eventually(async () => assert.equal(await ev('document.getAnimations().length > 60'), true, 'clock: every effect has its run'), { timeout: 5000 });
                await ev(`(() => {
                    window.clock = { now: Date.now(), timers: [] };
                    Date.now = () => clock.now;
                    window.setTimeout = (fn, ms) => { clock.timers.push({ fn, at: clock.now + (ms || 0) }); return clock.timers.length; };
                    window.pending = () => clock.timers.filter((t) => !t.done).length;
                    window.advance = (ms) => { clock.now += ms; for (let due; (due = clock.timers.filter((t) => !t.done && t.at <= clock.now)).length;) for (const t of due) { t.done = true; t.fn(); } return pending(); };
                    return 1;
                })()`);
                await ev('load()');
                await h.eventually(async () => assert.equal(await ev('made.reports > 0'), true, 'clock: the observer has said which names are on the screen'), { timeout: 2000 });
                await ev(`dispatchEvent(new MouseEvent('mousemove')); 1`);
                assert.equal(await ev('anyRunning() > 0'), true, 'clock: somebody is there, names move');
                await ev(`advance(25); dispatchEvent(new MouseEvent('mousemove')); 1`);
                assert.equal(await ev('advance(4975)'), 1, 'clock: at the first deadline, 25 ms are left and a timer waits for them');
                assert.equal(await ev('anyRunning() > 0'), true, 'clock: 25 ms before the end they still move');
                await ev('advance(25)');
                await h.eventually(async () => assert.equal(await ev('anyRunning()'), 0, 'clock: 5000 ms after the last sign the names come to rest'), { timeout: 20000, every: 250 });
                assert.equal(await ev('pending()'), 0, 'clock: and no timer is left');
            } finally {
                await p.close();
            }
        }
        // 12-28 second review. Each on its own page at 390 px.
        const page = async (url, motion = 'no-preference') => {
            const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
            await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
            await p.goto(base + url);
            await h.eventually(async () => assert.equal(await p.evaluate('document.getAnimations().length > 60'), true, `${url}: every effect has its run`), { timeout: 5000 });
            return p;
        };
        const rates = `JSON.stringify([...new Set(document.getAnimations().filter((a) => a.playState === 'running' && OURS.test(a.animationName || '')).map((a) => a.playbackRate))])`;
        // Calm with theme-loader.js: an animation that starts on a box around moving names (theme-loader slows every
        // endless run under it) leaves them at Calm's 0.6, not 0.6 × 0.6.
        {
            const p = await page('/calm');
            const ev = (js) => p.evaluate(js);
            try {
                assert.equal(await ev(`document.documentElement.getAttribute('data-ov-motion')`), 'reduced', 'calm: theme-loader set Calm');
                await ev('load()');
                await h.eventually(async () => assert.equal(await ev('made.reports > 0'), true, 'calm: the observer has reported'), { timeout: 2000 });
                await ev(`dispatchEvent(new MouseEvent('mousemove')); 1`);
                assert.deepEqual(JSON.parse(await ev(rates)), [0.6], 'calm: the names play at 0.6');
                // Another display setting changes under Calm (theme-loader paces every endless run, then sends ov:display).
                await ev(`OpenVibeThemeLoader.display.set({ text: '112' }, { local: true }); dispatchEvent(new MouseEvent('mousemove')); 1`);
                await ev('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))');
                assert.deepEqual(JSON.parse(await ev(rates)), [0.6], 'calm: a text size change under Calm leaves them at 0.6');
                // Other names move (the bottom of the chat; theme-loader has not paced them yet), and the box around them
                // starts an animation.
                await ev(`scrollTo(0, document.documentElement.scrollHeight); 1`);
                await h.eventually(async () => assert.equal(await ev(`(dispatchEvent(new MouseEvent('mousemove')), runs(rows().at(-1)).some((a) => a.playState === 'running'))`), true, 'calm: the names at the bottom move'), { timeout: 3000 });
                assert.deepEqual(JSON.parse(await ev(rates)), [0.6], 'calm: at 0.6');
                await ev(`document.getElementById('chat').classList.add('flash'); 1`);
                await h.eventually(async () => assert.equal(await ev('flashed'), 1, 'calm: the box around them started its animation'), { timeout: 2000 });
                await ev('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))');
                assert.deepEqual(JSON.parse(await ev(rates)), [0.6], 'calm: an animation around a moving name does not slow it below 0.6');
            } finally { await p.close(); }
        }
        // Live's OBS chat: items.js loads name-motion.js (no navbar), and the stream's audience counts as somebody there.
        {
            const p = await page('/obs');
            const ev = (js) => p.evaluate(js);
            const json = async (js) => JSON.parse(await ev(`JSON.stringify(${js})`));
            try {
                await h.eventually(async () => assert.equal(await ev('window.__ovNameMotion === true'), true, 'obs: items.js loaded name-motion.js'), { timeout: 3000 });
                assert.equal(await ev(`document.querySelectorAll('script[src*="name-motion"]').length`), 1, 'obs: once');
                await h.eventually(async () => assert.deepEqual(await json('moving()'), await json('newest()'), 'obs: with nobody touching it, the newest twelve on the screen move'), { timeout: 3000 });
                assert.equal((await json('moving()')).length, 12, 'obs: twelve of them');
                assert.equal(await ev(`runs(rows().at(-1)).every((a) => a.playState !== 'running')`), true, 'obs: a name off the screen stands still');
            } finally { await p.close(); }
        }
        // Chat's room embed: the device asks for less motion while names move and somebody is there; the page sets Off
        // (no ov:display, no theme-loader) and the names stop at once.
        {
            const p = await page('/embed');
            const ev = (js) => p.evaluate(js);
            try {
                await ev('load()');
                await h.eventually(async () => assert.equal(await ev('made.reports > 0'), true, 'embed: the observer has reported'), { timeout: 2000 });
                await ev(`dispatchEvent(new MouseEvent('mousemove')); 1`);
                assert.equal(await ev('anyRunning() > 0'), true, 'embed: somebody is there, names move');
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
                await h.eventually(async () => {
                    assert.equal(await ev(`document.documentElement.getAttribute('data-ov-motion')`), 'off', 'embed: the page set Off');
                    assert.equal(await ev(`dispatchEvent(new MouseEvent('mousemove')), anyRunning()`), 0, 'embed: Off from the device stops every name while somebody is still there');
                }, { timeout: 2000 });
            } finally { await p.close(); }
        }
        // Old glitch alone: actual touch at phone width, Tab focus at desktop, both themes.
        for (const width of [390, 1280]) for (const theme of ['light', 'dark']) {
            const label = `legacy glitch ${width} ${theme}`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 844 });
            const ev = (js) => p.evaluate(js);
            try {
                await p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
                await p.goto(base + '/glitch-' + theme);
                await h.eventually(async () => assert.equal(await ev('window.__ovNameMotion === true'), true, label + ': sole effect loads its helper'));
                // Navigation can deliver the browser's initial pointer event on a freshly loaded page.
                await p.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width - 4, y: 4 });
                await h.eventually(async () => assert.equal(await ev('anyRunning()'), 0, label + ': still after the initial activity window expires'), { timeout: 8000, every: 100 });
                assert.equal(await ev('getComputedStyle(document.body).backgroundColor'), theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(16, 24, 32)', label + ': theme');
                assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'), true, label + ': no sideways scroll');
                assert.equal(await ev('document.getElementById("name").getBoundingClientRect().height >= 44'), true, label + ': touch target');
                if (width === 390) {
                    await p.send('Emulation.setTouchEmulationEnabled', { enabled: true });
                    await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 30, y: 22 }] });
                    await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
                } else {
                    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
                    assert.equal(await ev('document.activeElement.id'), 'name', label + ': keyboard focus');
                }
                await h.eventually(async () => assert.equal(await ev('anyRunning()'), 1, label + ': touch or key wakes it'));
                await ev('document.documentElement.setAttribute("data-ov-motion","off"); dispatchEvent(new Event("ov:display")); 1');
                assert.equal(await ev('anyRunning()'), 0, label + ': Off stops it');
                console.log(label + ': touch or keyboard wakes it, Off stops it');
            } finally { await p.close(); }
        }
        console.log('name-motion-chrome: animated names move only on the screen while somebody is there, the newest twelve, and rest on their frame, at 390 and 1280 px; a focused name off the screen and a sign at the deadline rest too; Calm keeps 0.6 beside theme-loader, an OBS chat moves its newest names, and Off from the device stops them at once');
    } finally {
        await browser.close();
        server.close();
    }
})().catch((err) => { console.error(err); process.exit(1); });
