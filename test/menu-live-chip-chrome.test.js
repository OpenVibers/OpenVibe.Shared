'use strict';
// Polish L8 (owner, 12-20): the menu's live chip reads small: "2 Live" then an eye glyph and the watching
// count - not "2 streams live now" / "8 watching". Opens Feed from a page button at phone width with a stubbed
// pulse (2 live, 8 watching) and reads the count pill.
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

const page = () => {
    const t = BUILTIN_THEMES.find((x) => x.mode === 'dark');
    const vars = Object.entries(t.variables).map(([name, value]) => name + ':' + value).join(';');
    return '<!doctype html><html lang="en" data-theme="' + t.slug + '" data-theme-mode="dark"' +
        ' style="color-scheme:dark;' + vars + '"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"></head>' +
        '<body><div id="navbar-mount"></div><main><h1>Live home</h1><button type="button" id="open-feed" ' +
        'data-ov-menu="feed" aria-haspopup="dialog" aria-expanded="false">Open the feed</button></main>' +
        '<script src="/navbar.js"></script><script src="/fixture.js"></script></body></html>';
};
const fixture = `
const localFetch = window.fetch.bind(window);
window.__pulseFail = false;
window.fetch = (u,o) => {
    const url = String(u);
    if (url.includes('/api/frame/pulse')) {
        if (window.__pulseFail) return Promise.reject(new TypeError('network down'));
        const wp = new URLSearchParams(location.search).get('watching');
        const body = { live_now: 2, live: [] };
        if (wp === null) body.watching = 8; else if (wp !== 'absent') body.watching = Number(wp);
        return Promise.resolve(new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}}));
    }
    if (new URL(url,location.href).origin === location.origin) return localFetch(u,o);
    return Promise.resolve(new Response(JSON.stringify({}),{status:404,headers:{'content-type':'application/json'}}));
};
OpenVibeNavbar.init({service:'live', user:null, links:[{label:'Home',href:'/home'}]});
`;
const server = http.createServer((req, res) => {
    if (serveCss(req, res)) return;
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname.startsWith('/home')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page()); }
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
    const browser = await h.launch({ tmpDir });
    try {
        const p = await h.openPage(browser, await browser.newContext(), { width: 390, height: 844 });
        const errors = [];
        p.on && p.on('pageerror', (e) => errors.push(String(e && e.message || e)));
        await p.goto(`http://127.0.0.1:${server.address().port}/home`, { maxMs: 8000 });
        const pt = await p.evaluate(`(() => { const r = document.getElementById('open-feed').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
        let chip = null;
        await h.eventually(async () => {
            chip = await p.evaluate(`(() => { const c = document.querySelector('.ovs.is-open .ovs-live.is-count'); if (!c) return null;
                const r = c.getBoundingClientRect();
                return { text: c.textContent.replace(/\\s+/g, ' ').trim(), title: c.querySelector('.ovs-livename')?.textContent || '',
                    meta: c.querySelector('small')?.textContent.trim() || '', eye: !!c.querySelector('small [data-icon="watch"]'),
                    painted: (() => { const s = c.querySelector('small svg'); return !!s && !s.outerHTML.includes('M3.5 4.4L12'); })(),
                    svg: (c.querySelector('small svg')?.outerHTML || '').slice(0, 140),
                    w: r.width, h: r.height, right: r.right, vw: innerWidth }; })()`);
            assert.ok(chip, 'the live count chip shows in the opened Feed');
        });
        assert.deepStrictEqual(
            { title: chip.title, meta: chip.meta, eye: chip.eye, painted: chip.painted, oldWords: /streams live now|watching/.test(chip.text), fits: chip.right <= chip.vw + 1, pillOk: chip.h <= 40 },
            { title: '2 Live', meta: '8', eye: true, painted: true, oldWords: false, fits: true, pillOk: true },
            `short chip with eye + count: ${JSON.stringify(chip)}`);
        assert.deepStrictEqual(errors, []);
        console.log('menu-live-chip-chrome: "2 Live" + eye icon + watching count, in one 36px pill at phone width');

        // Follow-up (dot, 12-20): known zero is not unknown, and a failed refresh clears a stale count.
        const openChip = async (suffix) => {
            await p.goto(`http://127.0.0.1:${server.address().port}/home${suffix}`, { maxMs: 8000 });
            await p.evaluate(`sessionStorage.removeItem('ov_pulse')`);
            const b = await p.evaluate(`(() => { const r = document.getElementById('open-feed').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
            await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: b.x, y: b.y, button: 'left', clickCount: 1 });
            await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 });
            let got = null;
            await h.eventually(async () => {
                got = await p.evaluate(`(() => { const c = document.querySelector('.ovs.is-open .ovs-live.is-count'); if (!c) return null;
                    return { title: c.querySelector('.ovs-livename')?.textContent || '', meta: c.querySelector('small')?.textContent.trim() || '',
                        eye: !!c.querySelector('small [data-icon="watch"]') }; })()`);
                assert.ok(got, 'chip shows');
            });
            return got;
        };
        assert.deepStrictEqual(await openChip('?watching=0'), { title: '2 Live', meta: '0', eye: true }, 'known zero watchers: eye + 0, not the words');
        assert.deepStrictEqual(await openChip('?watching=absent'), { title: '2 Live', meta: 'Watch on Live', eye: false }, 'unknown watchers: the words, no count');
        // Stale: a good pulse shows the chip; the cache is dropped and the next refresh fails - the chip must clear, not advertise the expired count.
        const shown = await openChip('');
        assert.strictEqual(shown.meta, '8');
        await p.evaluate(`window.__pulseFail = true; sessionStorage.removeItem('ov_pulse')`);
        await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await h.eventually(async () => { assert.ok(!(await p.evaluate(`!!document.querySelector('.ovs.is-open')`)), 'Escape closed the menu'); });
        const b2 = await p.evaluate(`(() => { const r = document.getElementById('open-feed').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: b2.x, y: b2.y, button: 'left', clickCount: 1 });
        await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b2.x, y: b2.y, button: 'left', clickCount: 1 });
        await h.eventually(async () => {
            const state = await p.evaluate(`({ open: !!document.querySelector('.ovs.is-open'), chip: !!document.querySelector('.ovs.is-open .ovs-live.is-count') })`);
            assert.deepStrictEqual(state, { open: true, chip: false }, 'failed refresh clears the stale count while the menu stays open');
        });
        console.log('menu-live-chip-chrome follow-up: zero is not unknown; failed refresh clears the chip');
    } finally { await browser.close(); server.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((err) => { console.error(err); process.exit(1); });
