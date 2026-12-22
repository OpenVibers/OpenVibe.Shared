'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { brotliCompressSync } = require('node:zlib');
const h = require('../browser-harness');
const { appRow } = require('../showcase');
const { menuSites } = require('../search');
const demoServer = require('./fixtures/app-row');

const html = appRow({ service: 'live', order: ['tools'], extras: [
    { id: 'unsafe', name: 'Unsafe', href: 'javascript:alert(1)' },
] });
assert.equal((html.match(/class="ov-row-app"/g) || []).length, menuSites().length - 1 + 3);
assert.match(html, /class="ov-row-app" href="https:\/\/openvibe.tools\//);
assert.doesNotMatch(html, /openvibe\.live\/|javascript:|aria-live=/);
for (const [file, budget] of [['ov-app-row.js', 6000], ['ov-app-row.css', 3000]]) {
    const bytes = brotliCompressSync(fs.readFileSync(path.join(__dirname, '..', file))).length;
    assert.ok(bytes < budget, file + ' Brotli bytes ' + bytes);
}
if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('ov-app-row-chrome: skipped (no Chrome)');
    process.exit(0);
}

(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-app-row-'));
    const server = demoServer();
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await h.launch({ tmpDir });
    try {
        const url = 'http://127.0.0.1:' + server.address().port;
        const context = await browser.newContext();
        const page = await h.openPage(browser, context, { width: 360, height: 500, block: ['https://*'] });
        await page.goto(url);
        await page.evaluate(`window.row = document.querySelector('.ov-app-row[data-mounted]');
            window.links = [...row.querySelectorAll('a:not([aria-hidden])')];
            window.line = row.querySelector('.ov-row-description');
            window.track = row.querySelector('.ov-row-track');
            window.center = () => row.getBoundingClientRect().x + row.clientWidth / 2;
            window.x = a => {const r = a.getBoundingClientRect(); return r.x + r.width/2};
            window.frames = n => new Promise(ok => {function next(){if (--n) requestAnimationFrame(next); else ok()} requestAnimationFrame(next)});
            window.mode = async v => {document.documentElement.dataset.ovMotion = v; await frames(2)};
            window.position = () => track.style.transform;
            window.box = () => [row.offsetHeight, line.offsetTop, line.offsetHeight];
            true`);
        const evalPage = (code) => page.evaluate(code);
        const keys = (key) => page.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key });
        const mouse = (type, x, y, params = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, ...params });
        const names = await evalPage('links.map(a => a.textContent)');
        const tree = await page.send('Accessibility.getFullAXTree');
        assert.deepEqual(tree.nodes.filter((n) => !n.ignored && n.role.value === 'link').map((n) => n.name.value), names);
        assert.ok(await evalPage("row.querySelectorAll('[aria-hidden=true][tabindex=\"-1\"]').length > 0"));
        assert.equal(await evalPage('document.documentElement.scrollWidth'), 360);
        assert.ok(await evalPage('links.every(a => a.offsetWidth >= 44 && a.offsetHeight >= 44)'));

        await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await evalPage('frames(3)');
        const systemStill = await evalPage('position()');
        await evalPage('frames(6)');
        assert.equal(await evalPage('position()'), systemStill);
        await page.send('Emulation.setEmulatedMedia', { features: [] });

        await evalPage(`document.body.style.minHeight = '220vh'; scrollTo(0,innerHeight); frames(5)`);
        const away = await evalPage('position()');
        await evalPage('frames(6)');
        assert.equal(await evalPage('position()'), away, 'offscreen strip sleeps');
        await evalPage('scrollTo(0,0); frames(2)');
        await h.eventually(async () => assert.notEqual(await evalPage('position()'), away, 'onscreen strip wakes'));

        await evalPage("mode('off')");
        const still = await evalPage('position()');
        await evalPage('frames(6)');
        assert.equal(await evalPage('position()'), still);
        const bounds = await evalPage("links[0].focus(); box()");
        await keys('ArrowLeft');
        assert.ok(await evalPage('document.activeElement === links.at(-1) && Math.abs(x(document.activeElement)-center()) < 1'));
        await keys('ArrowRight');
        assert.equal(await evalPage('document.activeElement.textContent'), 'Video');
        assert.equal(await evalPage('line.textContent'), 'Clips and past streams');
        assert.deepEqual(await evalPage('box()'), bounds);
        const size = await evalPage("links[0].querySelector('.ov-row-tile').getBoundingClientRect().width");
        assert.ok(Math.abs(size / 64 - 1.28) < .01);
        await evalPage("mode('reduced')");
        assert.ok(await evalPage("Math.abs(links[0].querySelector('.ov-row-tile').getBoundingClientRect().width / 64 - 1.12) < .01"));
        await evalPage("mode('full')");
        await evalPage("links.at(-1).focus(); frames(5)");
        assert.ok(await evalPage('Math.abs(x(links.at(-1)) - center()) < .01'));

        // Follow the same visible app through the automatic handoff from the tail copy to the original.
        const seam = await page.evaluate(`(async () => {
            document.activeElement.blur();
            let previous, previousTrack, maxDelta = 0, maxSizeDelta = 0, previousSize;
            const start = performance.now();
            while (performance.now() - start < 14000) {
                await frames(1);
                const tiles = [...track.children].filter(a => a.textContent === 'Video');
                const nearest = tiles.sort((a,b) => Math.abs(x(a)-center()) - Math.abs(x(b)-center()))[0];
                const here = x(nearest), w = nearest.querySelector('.ov-row-tile').getBoundingClientRect().width;
                const tx = track.getBoundingClientRect().x;
                if (previous !== undefined) {
                    maxDelta = Math.max(maxDelta, Math.abs(here-previous));
                    maxSizeDelta = Math.max(maxSizeDelta, Math.abs(w-previousSize));
                    if (tx-previousTrack > 500) return { maxDelta, maxSizeDelta, elapsed:performance.now()-start, name:line.textContent };
                }
                previous = here; previousSize = w; previousTrack = tx;
            }
            throw Error('drift never crossed its seam');
        })()`, 17000);
        assert.ok(seam.maxDelta < 3 && seam.maxSizeDelta < 1, JSON.stringify(seam));
        assert.ok(seam.elapsed > 7900, 'four seconds of rest followed by a full tile of drift');
        assert.equal(seam.name, 'Clips and past streams');

        await evalPage("mode('off')");
        // Wheel still works with motion off. Its snap keeps the caption and the largest app together.
        await mouse('mouseWheel', 180, 123, { deltaX: 104, deltaY: 0 });
        await h.eventually(async () => assert.ok(await evalPage('line.textContent === links[1].dataset.desc && Math.abs(x(links[1])-center()) < 1')));
        // Use Chrome's real hit testing, pointer capture, generated click and default navigation.
        const point = await evalPage(`window.studio = links.find(a => a.textContent === 'Studio');
            studio.focus(); window.point = () => ({x:x(studio), y:studio.getBoundingClientRect().top+25}); point()`);
        await mouse('mousePressed', point.x, point.y, { button: 'left', buttons: 1, clickCount: 1 });
        await mouse('mouseMoved', point.x - 75, point.y, { buttons: 1 });
        await mouse('mouseReleased', point.x - 75, point.y, { button: 'left', clickCount: 1 });
        assert.equal(await evalPage('location.pathname'), '/');
        assert.ok(await evalPage("line.textContent !== studio.dataset.desc"));
        assert.deepEqual(await evalPage('box()'), bounds);
        const touch = (type, x, y) => page.send('Input.dispatchTouchEvent', {
            type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
        });
        await evalPage('studio.focus(); true');
        await touch('touchStart', point.x, point.y);
        await touch('touchMove', point.x + 85, point.y);
        await touch('touchEnd');
        assert.equal(await evalPage('location.pathname'), '/');
        assert.ok(await evalPage("line.textContent !== studio.dataset.desc"));
        await evalPage('studio.focus(); true');
        await mouse('mousePressed', point.x, point.y, { button: 'middle', buttons: 4, clickCount: 1 });
        await mouse('mouseReleased', point.x, point.y, { button: 'middle', clickCount: 1 });
        await h.eventually(async () => {
            const { targetInfos } = await browser.send('Target.getTargets');
            assert.ok(targetInfos.some((t) => t.url === url + '/studio'));
        });
        assert.equal(await evalPage('location.pathname'), '/');
        await touch('touchStart', point.x, point.y);
        await touch('touchEnd');
        await h.eventually(async () => assert.equal(await evalPage('location.pathname'), '/studio'));
        assert.deepEqual(page.state.errors, []);
        const plain = await h.openPage(browser, context, { width: 360, js: false, block: ['https://*'] });
        await plain.goto(url);
        const plainTree = await plain.send('Accessibility.getFullAXTree');
        assert.deepEqual(plainTree.nodes.filter((n) => !n.ignored && n.role.value === 'link').map((n) => n.name.value), names);
        assert.equal(await plain.evaluate("document.querySelector('.ov-app-row').hasAttribute('data-mounted')"), false);
        assert.equal(await plain.evaluate('document.documentElement.scrollWidth'), 360);
        await plain.close();
        console.log('ov-app-row-chrome: SSR links, loop seam, center scale, captions, motion, wheel, focus, keys, drag, tap and middle click');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exitCode = 1; });
