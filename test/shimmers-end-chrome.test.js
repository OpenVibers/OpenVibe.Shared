'use strict';
const serveCss = require('./helpers/serve-css');
// Loading shimmers move a light band instead of repainting, and always end (12-28, the second half of #1348). In a real
// headless Chrome with theme-loader.js (the real Motion setting), at 390 and 1280 px: every shimmer of this library, in
// its own classes, runs one animation, the shared ov-band on its ::after, and it moves the band only (transform); nothing
// is painted while they run; Calm keeps their tempo and Off stands them still. Then the ones that did not
// end: a data-fx="shimmer" whose word was taken away, the loader's sweep once it is done, the computer picker whose
// token call failed, and the menu's search light after the menu closed or Back left its results. Skipped without Chrome.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');
const { eventually } = h;

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('shimmers-end-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const SHEETS = ['kit', 'loading', 'machines', 'ov-combo', 'ov-forms', 'ov-fx', 'ov-home', 'ov-session', 'search'].map((n) => `<link rel="stylesheet" href="/${n}.css">`).join('');
// Each shimmer as its script draws it, with how long one pass takes.
const HOSTS = [
    ['kit skeleton', '.ovk-skel', 1600], ['loader rows', '.ovld-skel-line', 1300], ['loader marks', '.ovld-skel-mark', 1300],
    ['loader sweep', '.ovld-line', 1400], ['computers', '.ovmc-wait i', 1400], ['combo rows', '.ovcombo-skel b', 1100],
    ['busy button', 'button[aria-busy]', 1150], ['fx placeholder', '.ovfx-shimmer', 1400], ['feed cards', '.ovfd-skel', 1400],
    ['session rows', '.ovse-row.is-ghost', 1400], ['search rows', '.ovs-skel', 1300], ['search field', '.ovs-bar', 1000],
];
const SHIMMERS = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shimmers</title>
<link rel="icon" href="data:,"><script src="/theme-loader.js"></script>${SHEETS}
<style>body{margin:0;padding:12px;display:grid;gap:12px;font:16px system-ui}</style></head><body>
<div class="ovk-skels"><span class="ovk-skel ovk-skel-l1"></span></div>
<div class="ovld-skel"><div class="ovld-skel-row"><div class="ovld-skel-mark"></div><div class="ovld-skel-lines"><div class="ovld-skel-line"></div><div class="ovld-skel-line"></div></div></div></div>
<div style="position:relative;height:90px"><div class="ovld is-unknown"><div class="ovld-line"><i></i></div></div></div>
<p class="ovmc-wait" role="status"><span>Loading your Link computers…</span><i></i><i></i></p>
<div class="ovcombo-skel"><i></i><b></b></div>
<button type="button" aria-busy="true">Saving</button>
<p class="ovfx-shimmer" data-fx="shimmer">The words that are coming</p>
<span class="ovfd-skel"></span>
<div class="ovse"><div class="ovse-row is-ghost"></div></div>
<div class="ovs-busy"><div class="ovs-bar"><input class="ovs-input" aria-label="Search"></div><div class="ovs-skels"><span class="ovs-skel"></span></div></div>
<script>
  window.motion = (m) => OpenVibeThemeLoader.display.set({ motion: m }, { local: true });
  window.HOSTS = ${JSON.stringify(HOSTS)};
  // What runs: per host, every running animation on it or its pseudo-elements, with the properties it moves.
  window.running = () => HOSTS.map(([name, sel]) => {
    const el = document.querySelector(sel);
    const own = document.getAnimations().filter((a) => a.effect && a.effect.target === el && a.playState === 'running');
    return { name, anims: own.map((a) => ({ name: a.animationName, on: a.effect.pseudoElement || 'self', ms: a.effect.getTiming().duration,
      props: [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p))))] })) };
  });
  window.frames = (n) => new Promise((done) => { let i = 0; const f = () => (++i >= n ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); });
</script></body></html>`;

// A page using the computer picker with its own token call, which fails.
const MACHINES = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Computers</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/kit.css"></head>
<body><form><div id="pick" data-needs="models" data-name="machine"></div></form><script src="/machines.js"></script>
<script>OpenVibeMachines.mount(document.getElementById('pick'), { getToken: () => Promise.reject(new Error('the session did not answer')) });</script></body></html>`;

// The menu's search, whose questions are never answered: the light can only end by what the person does.
const MENU = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Rooms · OpenVibe.Chat</title><link rel="icon" href="data:,"></head>
<body><div id="navbar-mount"></div><main><p>Rooms</p></main><script src="/navbar.js"></script>
<script>
  window.__realFetch = window.fetch;
  window.fetch = async (u, init) => {
    const url = new URL(String(u), location.href);
    if (url.hostname === 'openvibe.network' && /^\\/api\\/frame\\/(suggest|query)$/.test(url.pathname)) return window.__realFetch('/held' + url.search, init);
    if (url.hostname !== location.hostname) return new Response('{}', { status: 404 });
    return window.__realFetch(u, init);
  };
  OpenVibeNavbar.init({ service: 'chat', user: null, links: [{ label: 'Rooms', href: '/rooms' }], search: { label: 'OpenVibe.Chat', page: '/search' } });
</script></body></html>`;

const held = [];
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://x');
    const page = { '/': SHIMMERS, '/machines': MACHINES, '/menu': MENU }[u.pathname];
    if (page) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (u.pathname === '/held') { held.push(res); return; }
    const name = u.pathname.slice(1);
    if (/^[a-z-]+\.js$/.test(name) && fs.existsSync(path.join(ROOT, name))) { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(ROOT, name))); }
    res.writeHead(404); res.end();
});

/** Paint events in a trace of n frames of the page. */
async function paints(p, n) {
    const events = [];
    p.on('Tracing.dataCollected', (d) => events.push(...d.value));
    const complete = new Promise((ok) => p.on('Tracing.tracingComplete', ok));
    await p.evaluate('frames(5)');
    await p.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
    await p.evaluate(`frames(${n})`);
    await p.send('Tracing.end');
    await complete;
    return events.filter((e) => e.name === 'Paint' && (e.ph === 'X' || e.ph === 'B')).length;
}

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ov-shimmers-')) });
    try {
        for (const width of [390, 1280]) {
            const at = `${width} px`;
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            await p.goto(`${base}/`, { maxMs: 6000 });
            await p.evaluate('motion("full"); 1');
            // Each one runs the shared band on its ::after, moving it only, at its own tempo.
            for (const { name, anims } of await p.evaluate('running()')) {
                const ms = HOSTS.find(([n]) => n === name)[2];
                assert.deepStrictEqual(anims, [{ name: 'ov-band', on: '::after', ms, props: ['transform'] }], `${at}: ${name} moves a band drawn once`);
            }
            // While they run nothing is painted again: the bands are moved as drawn (a moving background painted every
            // frame, 2 paints a frame for one shimmer on main). Counted in a trace of 40 frames.
            assert.strictEqual(await paints(p, 40), 0, `${at}: 40 frames of shimmering paint nothing`);
            assert.strictEqual(await p.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), 0, `${at}: a band wider than its box never scrolls the page sideways`);
            // Calm keeps the tempo; Off stands each one still, with its band out of sight.
            await p.evaluate('motion("reduced"); 1');
            assert.deepStrictEqual((await p.evaluate('running()')).map((r) => r.anims.map((x) => x.ms)), HOSTS.map(([, , ms]) => [ms]), `${at}: Calm plays them as they were`);
            await p.evaluate('motion("off"); 1');
            await eventually(async () => assert.deepStrictEqual((await p.evaluate('running()')).filter((r) => r.anims.length).map((r) => r.name), [], `${at}: Off stops them`));
            const still = await p.evaluate(`HOSTS.map(([name, sel]) => { const el = document.querySelector(sel);
                const m = new DOMMatrix(getComputedStyle(el, '::after').transform); return [name, Math.round(m.m41 / Math.max(1, el.clientWidth) * 100)]; })`);
            // The loader's bar rests at the start of its line, as it did; every other band waits left of its box (the
            // session's two-pass wave is twice as wide, the field's edge light a short one).
            const REST = { 'loader sweep': -35, 'search field': -54, 'session rows': -200 };
            for (const [name, x] of still) assert.strictEqual(x, REST[name] || -100, `${at}: ${name} rests out of the way (${x} %)`);
            await p.evaluate('motion("full"); 1');

            // data-fx="shimmer" until the page takes the word away: then its words show and the light stops (it stayed).
            await p.evaluate(`document.querySelector('.ovfx-shimmer').removeAttribute('data-fx'); 1`);
            await eventually(async () => assert.deepStrictEqual(await p.evaluate(`(() => { const el = document.querySelector('.ovfx-shimmer');
                return [getComputedStyle(el).color !== 'rgba(0, 0, 0, 0)', document.getAnimations().filter((x) => x.effect.target === el).length]; })()`), [true, 0], `${at}: the placeholder's words show and its light ends`));
            // The loader, done: the line fills and stops sweeping while the tick shows (it swept on under the tick).
            await p.evaluate(`(() => { const host = document.createElement('div'); host.id = 'lh'; host.style.cssText = 'position:relative;height:90px'; document.body.append(host);
                const s = document.createElement('script'); s.src = '/loading.js'; s.onload = () => { window.ld = OpenVibeLoading.mount(host, { label: 'Connecting' }); }; document.head.append(s); return 1; })()`);
            await eventually(async () => assert.ok(await p.evaluate(`!!window.ld && document.getAnimations().some((x) => x.animationName === 'ov-band' && x.effect.target.closest('#lh'))`), `${at}: the loader sweeps while the progress is unknown`));
            await p.evaluate('ld.done(); 1');
            assert.deepStrictEqual(await p.evaluate(`document.getAnimations().filter((x) => x instanceof CSSAnimation && x.effect.target.closest('#lh .ovld-line') && x.playState === 'running').map((x) => x.animationName)`), [], `${at}: done, the line stops sweeping`);
            await p.close();
        }

        // The computer picker whose page's token call fails says Link could not be reached, never "Loading" for good.
        const m = await h.openPage(browser, await browser.newContext(), { width: 390, height: 700 });
        await m.goto(`${base}/machines`, { maxMs: 6000 });
        await eventually(async () => assert.deepStrictEqual(await m.evaluate(`[document.getElementById('pick').dataset.state, !!document.querySelector('.ovmc-wait')]`), ['unreachable', false], 'a failed token call ends the wait'));
        assert.ok(await m.evaluate(`document.getElementById('pick').textContent.includes('Link could not be reached')`), 'and says so');
        await m.close();

        // The menu's search light: closed with a question on its way, the menu keeps no light (it ran on when reopened).
        const s = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        await s.goto(`${base}/menu`, { maxMs: 6000 });
        const openMenu = async (page) => {
            await page.evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true })); 1');
            await eventually(async () => assert.ok(await page.evaluate('!!document.querySelector(".ovs.is-open .ovs-input")'), 'the menu opens'), { timeout: 8000 });
        };
        const type = (page, q) => page.evaluate(`(() => { const i = document.querySelector('.ovs-input'); i.value = ${JSON.stringify(q)}; i.dispatchEvent(new Event('input')); return 1; })()`);
        const busy = (page) => page.evaluate('document.querySelector(".ovs").classList.contains("ovs-busy")');
        await openMenu(s);
        await type(s, 'night');
        await eventually(async () => assert.strictEqual(await busy(s), true, 'it looks while the question is out'));
        // Closed with the words still in the box (the bar's button, a tap outside, a site's own close): Escape empties it first.
        await s.evaluate('OpenVibeSearch.close(); 1');
        await eventually(async () => assert.strictEqual(await s.evaluate('!!document.querySelector(".ovs.is-open")'), false, 'the menu closes'));
        assert.strictEqual(await busy(s), false, 'closed, the menu keeps no search light');
        await s.close();

        // Results on their way, and Back leaves them: the menu stays open, and so did the light.
        const r = await h.openPage(browser, await browser.newContext(), { width: 1280, height: 860 });
        await r.goto(`${base}/menu`, { maxMs: 6000 });
        await openMenu(r);
        await r.evaluate('(() => { const i = document.querySelector(".ovs-input"); i.blur(); i.focus(); return 1; })()');
        await eventually(async () => assert.strictEqual(await r.evaluate('!!(history.state && history.state.ovsLayer === "search")'), true, 'the search is a step Back takes'));
        await type(r, 'night owls');
        await r.evaluate('document.querySelector(".ovs-input").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); 1');
        await eventually(async () => assert.deepStrictEqual(await r.evaluate('[document.querySelector(".ovs").classList.contains("ovs-results-on"), document.querySelector(".ovs").classList.contains("ovs-busy")]'), [true, true], 'results are on their way'));
        await r.evaluate('history.back(); 1');
        await eventually(async () => assert.strictEqual(await r.evaluate('document.querySelector(".ovs").classList.contains("ovs-results-on")'), false, 'Back leaves the results'));
        assert.deepStrictEqual(await r.evaluate('[!!document.querySelector(".ovs.is-open"), document.querySelector(".ovs").classList.contains("ovs-busy")]'), [true, false], 'the menu stays, without the light');
        await r.close();
        console.log('shimmers-end-chrome: 12 shimmers move one band each, paint nothing while they run, keep Calm and Off; four that ran on now end');
    } finally {
        held.forEach((res) => { try { res.destroy(); } catch { /* */ } });
        await browser.close();
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
