'use strict';
// Start the real Shared menu against the two Pulse wire versions and measure its rendered, accessible chip.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const assets = require('../serve');
const serve = assets.handler();

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-live-chip-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0);
}

const alpha = { name: 'Alpha', url: 'https://openvibe.live/@alpha', viewers: 0 };
const beta = { name: 'Beta', url: 'https://openvibe.live/@beta', viewers: 8 };
const pulse = (fields) => ({ live_now: 2, sites: 52, ...fields });
const complete = (channel) => ({ ...channel, viewers_complete: true });
const cases = {
    'legacy-zero': { payload: pulse({ watching: 0, live: [alpha] }), meta: 'Watch on Live', rows: ['Alpha:Live'] },
    'legacy-positive': { payload: pulse({ watching: 8, live: [beta] }), meta: 'Watch on Live', rows: ['Beta:Live'] },
    'verified-zero': { payload: pulse({ watching: 0, watching_complete: true, live: [complete(alpha)] }), meta: '0', count: 0, rows: ['Alpha:Live'] },
    'verified-positive': { payload: pulse({ watching: 8, watching_complete: true, live: [complete(alpha), complete(beta)] }), meta: '8', count: 8, rows: ['Alpha:Live', 'Beta:8 watching'] },
    'partial-zero': { payload: pulse({ watching: 0, watching_complete: false, live: [{...alpha, viewers_complete: false}] }), meta: 'Watch on Live', rows: ['Alpha:Live'] },
    'partial-positive': { payload: pulse({ watching: 8, watching_complete: false, live: [{...alpha, viewers_complete: false}, complete(beta)] }), meta: 'Watch on Live', rows: ['Alpha:Live', 'Beta:8 watching'] },
    'missing': { payload: pulse({ watching_complete: false, live: [] }), meta: 'Watch on Live', rows: [] },
    'null': { payload: pulse({ watching: null, watching_complete: true, live: [] }), meta: 'Watch on Live', rows: [] },
    'flag-not-boolean': { payload: pulse({ watching: 0, watching_complete: 'true', live: [alpha] }), meta: 'Watch on Live', rows: ['Alpha:Live'] },
    'number-not-number': { payload: pulse({ watching: '0', watching_complete: true, live: [] }), meta: 'Watch on Live', rows: [] },
    'no-live': { payload: { live_now: 0, watching: 0, watching_complete: true, live: [] } },
    'unavailable-list': { payload: { live_now: null, watching: null, watching_complete: null, live: null } },
    'invalid-list': { payload: pulse({ watching: 0, watching_complete: true, live: null }) },
    'network-error': { status: 503 },
};

const page = (theme) => {
    const t = BUILTIN_THEMES.find((x) => x.slug === theme);
    const vars = Object.entries(t.variables).map(([name, value]) => name + ':' + value).join(';');
    return '<!doctype html><html lang="en" data-theme="' + t.slug + '" data-theme-mode="' + t.mode +
        '" style="color-scheme:' + t.mode + ';' + vars + '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>' +
        '<body><div id="navbar-mount"></div><main><h1>Live home</h1><button type="button" id="open-feed" ' +
        'data-ov-menu="feed" aria-haspopup="dialog" aria-expanded="false">Open the feed</button>' +
        '<button type="button" id="open-here" data-ov-menu="here">Open this site menu</button></main>' +
        '<script src="/shared/navbar.js"></script><script src="/fixture.js"></script></body></html>';
};
const fixture = [
    "window.pulseCase = new URLSearchParams(location.search).get('case'); window.pulses = 0;",
    "const localFetch = window.fetch.bind(window);",
    "window.fetch = (u,o) => {",
    "  const url = new URL(String(u),location.href);",
    "  if (url.hostname === 'openvibe.network' && url.pathname === '/api/frame/pulse') {",
    "    return localFetch('/fixture/pulse?case=' + encodeURIComponent(window.pulseCase),o).then(async res => {",
    "      const body = await res.text(); window.pulses++;",
    "      return new Response(body, { status: res.status, headers: res.headers });",
    "    });",
    "  }",
    "  if (url.origin === location.origin) return localFetch(u,o);",
    "  return Promise.resolve(new Response('{}',{status:404,headers:{'content-type':'application/json'}}));",
    "};",
    "OpenVibeNavbar.init({service:'live', user:null, auth:'external', speculate:false, links:[{label:'Home',href:'/home'}]});",
    "window.menuFixtureReady = true;",
].join('\n');
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/home') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('theme'))); }
    if (u.pathname === '/fixture.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fixture); }
    if (u.pathname === '/fixture/pulse') {
        const f = cases[u.searchParams.get('case')];
        res.writeHead(f?.status || 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify(f?.payload || {}));
    }
    const missing = () => { res.writeHead(404); res.end(); };
    if (u.pathname.startsWith('/shared/')) { req.path = u.pathname.slice('/shared'.length); return serve(req, res, missing); }
    missing();
});

function measure() {
    const root = document.querySelector('.ovs.is-open');
    const chip = root?.querySelector('.ovs-live.is-count');
    if (!chip) return null;
    const rect = chip.getBoundingClientRect();
    const elem = chip.querySelector('small [data-icon="watch"]');
    const text = chip.textContent.trim();
    return {
        title: chip.querySelector('.ovs-livename').textContent,
        meta: chip.querySelector('small').textContent.trim(),
        label: chip.getAttribute('aria-label'), role: chip.getAttribute('role'),
        decorative: elem?.getAttribute('aria-hidden') || null, eye: !!elem,
        painted: !!elem?.querySelector('svg'),
        link: chip.href, oldWords: /streams live now|watching/.test(text),
        fits: rect.left >= -1 && rect.right <= innerWidth + 1, pillOk: rect.height > 0 && rect.height <= 40,
        overflow: document.documentElement.scrollWidth <= innerWidth + 1,
        rows: [...root.querySelectorAll('.ovs-live:not(.is-count)')].map(a => ({
            text: a.querySelector('.ovs-livename').textContent + ':' + a.querySelector('small').textContent.trim(),
            link: a.href,
        })),
    };
}
const invoke = fn => '(' + fn.toString() + ')()';

(async () => {
    // The browser still loads the menu lazily. Build the exact served bytes before it opens, rather than charging
    // first-use JS/CSS minification on a shared CPU to the button or the Pulse service.
    for (const name of ['navbar.js', 'navbar.css', 'search.js', 'search.css']) await assets._bodyFor(name);
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-live-chip-'));
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    const selected = process.env.OV_MENU_LIVE_FIXTURE;
    let total = 0;
    try {
        const layouts = [[390, 'vibe'], [390, 'paper'], [1280, 'vibe'], [1280, 'paper']];
        const matrix = layouts.flatMap(([width, theme]) => [
            [width, theme, 'verified-zero', 'feed'],
            [width, theme, 'verified-positive', 'here'],
            [width, theme, 'partial-zero', 'feed'],
        ]);
        const extras = Object.keys(cases).filter(k => !['verified-zero','verified-positive','partial-zero'].includes(k));
        matrix.push(...extras.map(k => [390, 'vibe', k, 'feed']));
        const use = selected ? [[390,'vibe',selected,'feed']] : matrix;
        for (const [width, theme, key, tab] of use) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 844 });
            const open = async () => {
                const pt = await h.eventually(async () => {
                    const hit = await p.evaluate(`(() => {
                        const b = document.getElementById('open-${tab}');
                        if (!window.menuFixtureReady || !b || !document.querySelector('#openvibe-navbar-styles')?.sheet ||
                            document.querySelector('.ovs.is-open') || history.state?.ovsMenu) return null;
                        const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
                        return b.contains(document.elementFromPoint(x, y)) ? {x, y} : null;
                    })()`);
                    assert.ok(hit, `${width} ${theme} ${tab}: initialized, visible menu opener`);
                    return hit;
                });
                await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
                await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
            };
            const check = async (which, load) => {
                const f = cases[which];
                const detail = which + ' at ' + width + ' ' + theme + ' ' + tab;
                await h.eventually(async () => assert.ok(await p.evaluate('!!document.querySelector(".ovs.is-open")'),
                    detail + ': the single pointer click opened the menu'));
                await h.eventually(async () => assert.ok(await p.evaluate('window.pulses >= ' + load),
                    detail + ': the requested Pulse body was received'));
                if (!f.meta) {
                    // The fixture has consumed the whole response; cross two paint boundaries for the menu to apply it.
                    await p.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))');
                    assert.equal(await p.evaluate(invoke(measure)), null, detail + ': no chip');
                    assert.equal(await p.evaluate('!!document.querySelector(".ovs.is-open .ovs-tabdot")'), false, detail + ': no live dot');
                } else {
                    await h.eventually(async () => {
                        const result = await p.evaluate(invoke(measure));
                        assert.ok(result, detail + ': summary exists');
                        assert.deepStrictEqual(result, {
                            title: '2 Live', meta: f.meta, label: '2 Live, ' + (f.count == null ? f.meta : f.count + ' watching'),
                            role: 'option', decorative: f.count == null ? null : 'true', eye: f.count != null, painted: f.count != null,
                            link: 'https://openvibe.live/', oldWords: false, fits: true, pillOk: true, overflow: true,
                            rows: f.rows.map(text => ({ text, link: 'https://openvibe.live/@' + text.split(':')[0].toLowerCase() })),
                        }, detail);
                    }, { timeout: 3500 });
                    const { root } = await p.send('DOM.getDocument', { depth: 0 });
                    const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.ovs.is-open .ovs-live.is-count' });
                    const { nodes } = await p.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false });
                    assert.equal(nodes[0]?.name?.value, '2 Live, ' + (f.count == null ? f.meta : f.count + ' watching'), detail + ': Chromium accessible name');
                }
                total++;
            };
            await p.goto('http://127.0.0.1:' + server.address().port + '/home?theme=' + theme + '&case=' + key, { maxMs: 10000 });
            await open();
            await check(key, 1);
            if (width === 390 && key === 'verified-zero' && theme === 'vibe' && !selected) {
                for (const [i, next] of ['partial-positive','verified-positive','network-error','no-live','verified-zero'].entries()) {
                    await p.evaluate('OpenVibeSearch.close();');
                    await h.eventually(async () => assert.ok(await p.evaluate('!document.querySelector(".ovs.is-open")')));
                    await p.evaluate('sessionStorage.removeItem("ov_pulse"); window.pulseCase = ' + JSON.stringify(next) + ';');
                    await open(); await check(next, i + 2);
                }
            }
            assert.deepStrictEqual(p.state.errors.filter((error) => error.source === 'exception'), []);
            await context.dispose();
        }
        console.log('menu-live-chip-chrome: ' + total + ' mounted Pulse, theme, link, accessibility and refresh checks');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
