'use strict';
// The footer a server prints is the footer the script keeps: at 390 and 1280 px, dark and light, full and compact, the
// page is first shown with the printed footer alone (no footer.js), then footer.js starts it. Nothing moves or changes
// height when it does. Before any script a phone shows the network as folded groups (short, each heading a 44 px row
// that opens on a tap) and a computer shows every site's link.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const h = require('../browser-harness'), footer = require('../footer-server');
const { sites } = require('../crawl-sites.json');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw Error('required Chrome missing');
    console.log('footer-ssr-takeover-chrome: skipped (no Chrome)');
    process.exit(0);
}
const root = path.resolve(__dirname, '..');
const CFG = {
    full: { service: 'chat', variant: 'full', updates: '/updates', pulse: false, shipped: false, structuredData: false },
    compact: { service: 'chat', variant: 'compact', updates: '/updates', pulse: false, shipped: false, structuredData: false },
    // A site's own column with the same heading as a network group: two folds, each opened and closed on its own.
    same: { service: 'chat', variant: 'full', updates: '/updates', pulse: false, shipped: false, structuredData: false, links: [{ heading: 'Make with AI', items: [{ name: 'Studio', url: '/studio' }, { name: 'Prompts', url: '/prompts' }] }] },
};
const THEMES = {
    light: 'background:#fafafa;color:#202020;--bg-secondary:#eee;--text-primary:#202020;--text-secondary:#343434;--text-muted:#505050',
    dark: 'background:#10131b;color:#eee;--bg-secondary:#171a22;--text-primary:#eee;--text-secondary:#bcc8de;--text-muted:#a7b0c2',
};
const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://fixture');
    if (u.pathname.startsWith('/shared/')) {
        const f = path.basename(u.pathname);
        if (/^[a-z0-9-]+\.(js|css)$/.test(f) && fs.existsSync(path.join(root, f))) { res.setHeader('Content-Type', f.endsWith('.css') ? 'text/css' : 'text/javascript'); return res.end(fs.readFileSync(path.join(root, f))); }
        res.statusCode = 404; return res.end();
    }
    const cfg = CFG[u.searchParams.get('variant')], theme = u.searchParams.get('theme');
    res.setHeader('Content-Type', 'text/html');
    // The main part is taller than the window, so the footer's floor (a short page's footer at the window's bottom) stays out of it.
    res.end(`<!doctype html><html data-ov-motion="off" data-theme-mode="${theme}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;${THEMES[theme]};font:16px system-ui}main{height:1000px}</style></head><body><main>Fixture</main>${footer.ssr(cfg)}<script>window.__shifts=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>{if(!e.hadRecentInput)__shifts.push(e.value)})).observe({type:'layout-shift',buffered:true});window.fetch=()=>Promise.resolve({ok:false});</script></body></html>`);
});
function measure() {
    const f = document.querySelector('#ov-footer'), r = f.getBoundingClientRect();
    const box = (e) => { const b = e.getBoundingClientRect(); return { top: b.top, left: b.left, h: b.height, w: b.width }; };
    const seen = (e) => e.checkVisibility() && e.getBoundingClientRect().height > 0;
    return {
        height: Math.round(r.height),
        heads: [...f.querySelectorAll('.ovf-site-group summary')].map(box),
        shown: [...f.querySelectorAll('[data-ovf-site]')].filter(seen).length,
        firstLink: box(f.querySelector('[data-ovf-site]')),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
        shift: __shifts.reduce((a, b) => a + b, 0),
    };
}
const wait = (page, expr) => h.eventually(async () => assert.ok(await page.evaluate(expr), expr), { timeout: 12000, every: 50 });
const frames = 'new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,100))))';
// Within a pixel: an opened compact footer can land a fraction of a pixel apart, which nobody sees and no shift counts.
const near = (a, b) => a.length === b.length && a.every((x, i) => ['top', 'left', 'h', 'w'].every((k) => Math.abs(x[k] - b[i][k]) <= 1));

(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-fssr-'));
    const browser = await h.launch({ tmpDir, args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
    try {
        for (const width of [390, 1280]) for (const theme of ['light', 'dark']) for (const variant of ['full', 'compact']) {
            const label = `${width} ${theme} ${variant}`;
            const page = await h.openPage(browser, await browser.newContext(), { width, height: 900 });
            if (width < 768) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
            await page.goto(`http://127.0.0.1:${server.address().port}/?variant=${variant}&theme=${theme}`, { maxMs: 8000 });
            await wait(page, 'document.querySelector("#ovf-css").sheet');
            await page.evaluate('document.querySelector("#ov-footer").scrollIntoView({block:"end"})');
            if (variant === 'compact') await page.evaluate('document.querySelector(".ovf-expand").open=true');
            await page.evaluate(frames);
            const before = await page.evaluate(`(${measure})()`);
            assert.equal(before.overflow, false, `${label}: no sideways scroll before the script`);
            if (width === 390) {
                assert.equal(before.shown, 0, `${label}: a phone shows the groups folded before any script`);
                assert.ok(before.height < 900, `${label}: the footer is shorter than one phone screen (${before.height} px)`);
                assert.ok(before.heads.every((s) => s.h >= 44 && s.w >= 44), `${label}: each group heading is a 44 px target ${JSON.stringify(before.heads)}`);
            } else assert.equal(before.shown, sites.length, `${label}: a computer shows every site's link before any script (${before.shown})`);

            await page.evaluate('window.__shifts=[];new Promise((ok,no)=>{const s=document.createElement("script");s.src="/shared/footer.js";s.onload=ok;s.onerror=no;document.head.append(s)})');
            await page.evaluate(`OpenVibeFooter.init(${JSON.stringify({ ...CFG[variant], _open: undefined })});${variant === 'compact' ? 'document.querySelector(".ovf-expand").open=true;' : ''}`);
            await wait(page, 'document.querySelector("#ov-footer").hasAttribute("data-ovf-live")');
            await page.evaluate(frames);
            const after = await page.evaluate(`(${measure})()`);
            assert.equal(after.overflow, false, `${label}: no sideways scroll after the script`);
            assert.ok(Math.abs(after.height - before.height) <= 1, `${label}: the footer keeps its height ${before.height} -> ${after.height}`);
            assert.ok(near(after.heads, before.heads), `${label}: every group heading stays where it was ${JSON.stringify({ before: before.heads, after: after.heads })}`);
            assert.ok(near([after.firstLink], [before.firstLink]), `${label}: the first site's link stays where it was ${JSON.stringify([before.firstLink, after.firstLink])}`);
            assert.equal(after.shown, before.shown, `${label}: the same links are shown`);
            assert.ok(after.shift <= 0.001, `${label}: no layout shift when the script takes over (${after.shift})`);

            if (width === 390) {
                await page.evaluate('document.querySelector(".ovf-site-group summary").click()');
                await page.evaluate(frames);
                assert.ok(await page.evaluate('[...document.querySelector(".ovf-site-group").querySelectorAll("[data-ovf-site]")].every(a=>a.checkVisibility())'), `${label}: a tap opens a group`);
            }
            console.log(label, JSON.stringify({ height: before.height, shown: before.shown, shift: after.shift }));
            await page.close();
        }
        // Without any script, a phone's tap on a heading opens its group.
        const plain = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900, js: false });
        await plain.goto(`http://127.0.0.1:${server.address().port}/?variant=full&theme=dark`, { maxMs: 8000 });
        await wait(plain, 'document.querySelector("#ovf-css").sheet');
        const summary = await plain.evaluate('(()=>{const s=document.querySelector(".ovf-site-group summary");s.scrollIntoView({block:"center"});const b=s.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()');
        for (const type of ['mousePressed', 'mouseReleased']) await plain.send('Input.dispatchMouseEvent', { type, x: summary.x, y: summary.y, button: 'left', clickCount: 1 });
        await wait(plain, 'document.querySelector(".ovf-site-group details").open');
        console.log('390 without script: a tap opens a group');
        await plain.close();
        // A group opened before the script arrived is still open after it takes over, and nothing moves.
        const early = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await early.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await early.goto(`http://127.0.0.1:${server.address().port}/?variant=full&theme=light`, { maxMs: 8000 });
        await wait(early, 'document.querySelector("#ovf-css").sheet');
        await early.evaluate(`document.querySelectorAll('.ovf-site-group details')[1].open=true;document.querySelector('#ov-footer').scrollIntoView({block:'end'});${frames}`);
        const opened = await early.evaluate(`(${measure})()`);
        await early.evaluate(`window.__shifts=[];new Promise((ok,no)=>{const s=document.createElement('script');s.src='/shared/footer.js';s.onload=ok;s.onerror=no;document.head.append(s)}).then(()=>{OpenVibeFooter.init(${JSON.stringify(CFG.full)})})`);
        await wait(early, 'document.querySelector("#ov-footer").hasAttribute("data-ovf-live")');
        await early.evaluate(frames);
        const kept = await early.evaluate(`(${measure})()`);
        assert.deepEqual(await early.evaluate("[...document.querySelectorAll('.ovf-site-group details')].map(d=>d.open)"), [false, true, false, false, false, false, false, false], 'the group opened before the script stays open, the others stay folded');
        assert.ok(Math.abs(kept.height - opened.height) <= 1 && kept.shown === opened.shown && kept.shift <= 0.001, `nothing moves: ${JSON.stringify({ opened: [opened.height, opened.shown], kept: [kept.height, kept.shown, kept.shift] })}`);
        console.log('390: a group opened before the script stays open');
        await early.close();
        // same-heading-distinct-folds: the network's "Make with AI" and the site's own "Make with AI" are two folds. The one
        // opened before the script stays the only one open, and a fold the person closes stays closed through later renders.
        const same = await h.openPage(browser, await browser.newContext(), { width: 390, height: 900 });
        await same.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await same.goto(`http://127.0.0.1:${server.address().port}/?variant=same&theme=dark`, { maxMs: 8000 });
        await wait(same, 'document.querySelector("#ovf-css").sheet');
        const NET = '.ovf-network nav[aria-label="Make with AI"] details', OWN = '.ovf-own nav[aria-label="Make with AI"] details';
        const state = () => same.evaluate(`[${JSON.stringify(NET)},${JSON.stringify(OWN)}].map(q=>document.querySelector(q).open)`);
        const tap = (q) => same.evaluate(`document.querySelector(${JSON.stringify(q + ' > summary')}).click();${frames}`);
        const rerender = () => same.evaluate(`OpenVibeFooter.render();${frames}`);
        assert.deepEqual(await state(), [false, false], 'both folds are printed folded');
        await same.evaluate(`document.querySelector(${JSON.stringify(NET)}).open=true;${frames}`);
        await same.evaluate(`new Promise((ok,no)=>{const s=document.createElement('script');s.src='/shared/footer.js';s.onload=ok;s.onerror=no;document.head.append(s)}).then(()=>{OpenVibeFooter.init(${JSON.stringify(CFG.same)})})`);
        await wait(same, 'document.querySelector("#ov-footer").hasAttribute("data-ovf-live")');
        await same.evaluate(frames);
        assert.deepEqual(await state(), [true, false], 'the network group opened before the script stays open, the own column of the same heading stays folded');
        await rerender();
        assert.deepEqual(await state(), [true, false], 'a render keeps the early state');
        await tap(NET);
        assert.deepEqual(await state(), [false, false], 'a tap closes the network group');
        await rerender();
        assert.deepEqual(await state(), [false, false], 'the closed network group stays closed through a render');
        await tap(OWN);
        await rerender();
        assert.deepEqual(await state(), [false, true], 'the own column opens on its own and stays open through a render');
        await tap(OWN);
        await rerender();
        assert.deepEqual(await state(), [false, false], 'closed again, both stay closed through a render');
        assert.equal(await same.evaluate('new Set([...document.querySelectorAll("#ov-footer nav[data-ovf-fold]")].map(n=>n.dataset.ovfFold)).size === document.querySelectorAll("#ov-footer nav[data-ovf-fold]").length'), true, 'every fold has its own key');
        console.log('390: a column and a network group of the same heading open and close apart');
        await same.close();
    } finally { await browser.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => server.close());
