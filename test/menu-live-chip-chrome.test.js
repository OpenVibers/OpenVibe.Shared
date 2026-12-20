'use strict';
// Polish L8 (owner, 12-20): the menu's live chip reads small: "2 Live" then an eye glyph and the watching
// count. Open Feed with a stubbed pulse and check the pill at phone and desktop widths.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { BUILTIN_THEMES } = require('../builtin-themes');
const serveCss = require('./helpers/serve-css');
const ROOT = path.join(__dirname, '..');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('menu-live-chip-chrome: skipped (no Chrome; set CHROME_BIN)'); process.exit(0);
}

const page = (mode) => {
    const t = BUILTIN_THEMES.find((x) => x.mode === mode);
    const vars = Object.entries(t.variables).map(([name, value]) => name + ':' + value).join(';');
    return '<!doctype html><html lang="en" data-theme="' + t.slug + '" data-theme-mode="' + mode + '"' +
        ' style="color-scheme:' + mode + ';' + vars + '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>' +
        '<body><div id="navbar-mount"></div><main><h1>Live home</h1><button type="button" id="open-feed" ' +
        'data-ov-menu="feed" aria-haspopup="dialog" aria-expanded="false">Open the feed</button></main>' +
        '<script src="/navbar.js"></script><script src="/fixture.js"></script></body></html>';
};
const fixture = `
const watching = JSON.parse(new URLSearchParams(location.search).get('watching'));
const localFetch = window.fetch.bind(window);
window.fetch = (u,o) => {
    const url = String(u);
    if (url.includes('/api/frame/pulse')) return Promise.resolve(new Response(JSON.stringify({live_now: 2, watching, live: []}),{status:200,headers:{'content-type':'application/json'}}));
    if (new URL(url,location.href).origin === location.origin) return localFetch(u,o);
    return Promise.resolve(new Response(JSON.stringify({}),{status:404,headers:{'content-type':'application/json'}}));
};
OpenVibeNavbar.init({service:'live', user:null, links:[{label:'Home',href:'/home'}]});
`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname.startsWith('/home')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page(u.searchParams.get('theme') === 'light' ? 'light' : 'dark')); }
    if (u.pathname === '/fixture.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(fixture); }
    const file = u.pathname.slice(1);
    if (/^[a-z0-9-]+\.(?:js|woff2)$/.test(file) && fs.existsSync(path.join(ROOT, file))) {
        res.writeHead(200, { 'content-type': file.endsWith('.woff2') ? 'font/woff2' : 'text/javascript' });
        return res.end(fs.readFileSync(path.join(ROOT, file)));
    }
    res.writeHead(404); res.end();
});

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-live-chip-'));
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        for (const [width, theme, watching] of [
            [390, 'dark', 8],
            [390, 'dark', 0],
            [390, 'light', 0],
            [1280, 'dark', 0],
            [1280, 'light', 0],
            [1280, 'light', null],
        ]) {
            const context = await browser.newContext();
            const p = await h.openPage(browser, context, { width, height: 844 });
            await p.goto(`http://127.0.0.1:${server.address().port}/home?theme=${theme}&watching=${watching}`, { maxMs: 8000 });
            const pt = await p.evaluate(`(() => { const r = document.getElementById('open-feed').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
            let chip = null;
            await h.eventually(async () => {
                chip = await p.evaluate(`(() => { const c = document.querySelector('.ovs.is-open .ovs-live.is-count'); if (!c) return null;
                    const r = c.getBoundingClientRect();
                    return { text: c.textContent.replace(/\\s+/g, ' ').trim(), title: c.querySelector('.ovs-livename')?.textContent || '',
                        meta: c.querySelector('small')?.textContent.trim() || '', label: c.getAttribute('aria-label'), eye: !!c.querySelector('small [data-icon="watch"]'),
                        painted: (() => { const s = c.querySelector('small svg'); return !!s && !s.outerHTML.includes('M3.5 4.4L12'); })(),
                        svg: (c.querySelector('small svg')?.outerHTML || '').slice(0, 140),
                        w: r.width, h: r.height, right: r.right, vw: innerWidth }; })()`);
                assert.ok(chip, 'the live count chip shows in the opened Feed');
            });
            assert.deepStrictEqual(
                { title: chip.title, meta: chip.meta, label: chip.label, eye: chip.eye, painted: chip.painted, oldWords: /streams live now|watching/.test(chip.text), fits: chip.right <= chip.vw + 1, pillOk: chip.h <= 40 },
                { title: '2 Live', meta: watching === null ? 'Watch on Live' : String(watching),
                    label: watching === null ? null : `2 Live, ${watching} watching`,
                    eye: watching !== null, painted: watching !== null, oldWords: false, fits: true, pillOk: true },
                `live chip at ${width}px in ${theme} with watching=${watching}: ${JSON.stringify(chip)}`);
            assert.deepStrictEqual(p.state.errors.filter((error) => error.source === 'exception'), []);
            await context.dispose();
        }
        console.log('menu-live-chip-chrome: compact viewer count and accessible label at phone and desktop widths');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
