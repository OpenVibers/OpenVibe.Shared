'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');
const { appRow } = require('../showcase');
const { menuSites } = require('../search');
const demoServer = require('./fixtures/app-row');
const { parseHTML } = require('linkedom');
const { sites } = require('../crawl-sites.json');
const { hexToRgb, contrast } = require('../builtin-themes');

const html = appRow({ service: 'live', order: ['tools'], extras: [
    { id: 'unsafe', name: 'Unsafe', href: 'javascript:alert(1)' },
] });
assert.equal((html.match(/class="ov-row-app"/g) || []).length, menuSites().length - 1 + 3);
assert.match(html, /class="ov-row-app" href="https:\/\/openvibe.tools\//);
assert.doesNotMatch(html, /openvibe\.live\/|javascript:|aria-live=/);
// Check both menu sources, including the wrap from All apps to the first product.
for (const nav of [menuSites(), sites]) {
    const rendered = parseHTML(appRow({ frame: { nav } })).document.querySelectorAll('.ov-row-app');
    const known = { Video: '#ff8a5c', Games: '#ffb347', Live: '#ff4d6d', Community: '#4ade80' };
    const hues = Array.from(rendered, (link) => {
        const color = link.style.getPropertyValue('--row-color');
        if (known[link.textContent]) assert.equal(color, known[link.textContent], link.textContent);
        const rgb = hexToRgb(color);
        const ink = link.style.getPropertyValue('--row-ink');
        assert.equal(ink === '#ffffff', contrast(rgb, [255, 255, 255]) >= 3);
        assert.ok(contrast(rgb, hexToRgb(ink)) >= 3);
        const [r, g, b] = rgb;
        const peak = Math.max(...rgb), chroma = peak - Math.min(...rgb);
        if (!chroma) return 0;
        const sector = peak === r ? (g - b) / chroma : peak === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
        return (360 + sector * 60) % 360;
    });
    for (const [i, hue] of hues.entries()) {
        const gap = Math.abs(hue - hues[(i + 1) % hues.length]);
        assert.ok(Math.min(gap, 360 - gap) >= 25, rendered[i].textContent + ' has a distinct neighbour');
    }
}
// Brotli budgets from the one table (6000 and 3000 bytes), so `npm run size -- --budgets` checks them too.
const { BUDGETS } = require('../scripts/size-budgets');
const { brotli } = require('../scripts/size-report');
for (const file of ['ov-app-row.js', 'ov-app-row.css']) {
    const bytes = brotli(fs.readFileSync(path.join(__dirname, '..', file)));
    assert.ok(bytes <= BUDGETS[file], file + ' Brotli bytes ' + bytes + ', budget ' + BUDGETS[file]);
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
            window.pitch = () => line.querySelector('[data-current] > span').textContent;
            window.track = row.querySelector('.ov-row-track');
            window.center = () => row.getBoundingClientRect().x + row.clientWidth / 2;
            window.x = a => {const r = a.getBoundingClientRect(); return r.x + r.width/2};
            window.frames = n => new Promise(ok => {function next(){if (--n) requestAnimationFrame(next); else ok()} requestAnimationFrame(next)});
            window.mode = async v => {document.documentElement.dataset.ovMotion = v; await frames(2)};
            window.position = () => getComputedStyle(track).transform;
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
        // Auto follows the device (Calm: a smaller center app); Full and Calm chosen by the person stay what they are.
        const centerScale = () => evalPage(`(() => { const near = [...track.children].sort((a, b) => Math.abs(x(a) - center()) - Math.abs(x(b) - center()))[0];
            const d = (x(near) - center()) / near.offsetWidth;
            return (near.querySelector('.ov-row-tile').getBoundingClientRect().width / 64 - .9) / Math.exp(-d * d * 1.5); })()`);
        for (const [level, grown] of [['', .4], ['full', .64], ['reduced', .4]]) {
            await evalPage(level ? `mode('${level}')` : `delete document.documentElement.dataset.ovMotion; frames(3)`);
            assert.ok(Math.abs(await centerScale() - grown) < .015, (level || 'auto') + ' on a device that prefers less motion');
        }
        await evalPage(`delete document.documentElement.dataset.ovMotion; frames(2)`);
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
        assert.equal(await evalPage('pitch()'), 'Clips and past streams');
        assert.deepEqual(await evalPage('box()'), bounds);
        const size = await evalPage("links[0].querySelector('.ov-row-tile').getBoundingClientRect().width");
        assert.ok(Math.abs(size / 64 - 1.54) < .01);
        const neighbours = await evalPage("links.slice(1,3).map(a => a.firstElementChild.getBoundingClientRect().width / 64)");
        assert.ok(Math.abs(neighbours[0] - 1.04) < .015 && Math.abs(neighbours[1] - .9) < .015);
        assert.equal(await evalPage(`[...track.querySelectorAll('.ov-row-tile')].filter(tile => {
            const r = tile.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth;
        }).length`), 5);
        assert.ok(await evalPage("getComputedStyle(links[0].lastElementChild).opacity === '0'"));
        assert.equal(await evalPage("line.querySelector('[data-current] b').textContent"), 'Video');
        await evalPage("mode('reduced')");
        assert.ok(await evalPage("Math.abs(links[0].querySelector('.ov-row-tile').getBoundingClientRect().width / 64 - 1.3) < .01"));
        await evalPage("mode('full')");
        const glide = await evalPage(`(async () => {
            const visibleLast = () => [...track.children].filter(a => a.textContent === links.at(-1).textContent)
                .map(a => x(a) - center()).sort((a,b) => Math.abs(a) - Math.abs(b))[0];
            const start = visibleLast();
            links.at(-1).focus();
            const immediate = visibleLast();
            let previous = start, intermediate = false;
            for (let i = 0; i < 180 && Math.abs(previous) > .01; i++) {
                await frames(1);
                const next = visibleLast();
                if (next < previous - .01 || next > .01) throw Error('focus took the long way');
                if (Math.abs(next) > 1 && next > start + 1) intermediate = true;
                previous = next;
            }
            return { start, immediate, intermediate, final:previous };
        })()`);
        assert.ok(glide.start < -80 && glide.start === glide.immediate && glide.intermediate && Math.abs(glide.final) < .01, JSON.stringify(glide));
        await evalPage(`document.addEventListener('keydown', () => {
            window.arrowStartedAway = document.activeElement === links[0] && Math.abs(x(links[0])-center()) > 1;
        }, {once:true}); true`);
        await keys('ArrowRight');
        assert.ok(await evalPage('arrowStartedAway'));
        await h.eventually(async () => assert.ok(await evalPage('Math.abs(x(links[0])-center()) < .01')));
        await keys('ArrowLeft');
        await h.eventually(async () => assert.ok(await evalPage('Math.abs(x(links.at(-1))-center()) < .01')));

        // By itself (2026-12-26): it rests, glides to the next app across the seam without a step back, and rests again with
        // that one app in the middle, larger than every other and apart from its neighbours; never between two.
        const seam = await page.evaluate(`(async () => {
            document.activeElement.blur();
            const video = () => [...track.children].filter(a => a.textContent === 'Video').map(a => x(a) - center()).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
            const tiles = () => [...track.querySelectorAll('.ov-row-tile')].map(t => t.getBoundingClientRect()).filter(r => r.right > 0 && r.left < innerWidth).sort((a, b) => b.width - a.width);
            let previous = video(), back = 0;
            const start = performance.now();
            while (performance.now() - start < 14000) {
                await frames(1);
                const here = video();
                if (Math.abs(here) < 200 && Math.abs(previous) < 200) back = Math.max(back, here - previous);
                previous = here;
                if (Math.abs(here) > .5) continue;
                const elapsed = performance.now() - start;
                await new Promise(ok => setTimeout(ok, 700));
                const [mid, ...rest] = tiles();
                return { back, elapsed, still: Math.abs(video()) < .5, name: pitch(), times: mid.width / rest[0].width, gap: Math.min(...rest.map(r => Math.max(r.left - mid.right, mid.left - r.right))) };
            }
            throw Error('the row never came to the next app');
        })()`, 17000);
        assert.ok(seam.back < 1 && seam.still && seam.elapsed > 3800, JSON.stringify(seam));
        assert.ok(seam.times > 1.4 && seam.gap >= 14, 'one app in focus, with room around it: ' + JSON.stringify(seam));
        assert.equal(seam.name, 'Clips and past streams');
        // Under a mouse it stands still.
        await mouse('mouseMoved', 180, 100);
        const under = await evalPage('position()');
        assert.equal(await page.evaluate(`new Promise(ok => setTimeout(() => ok(position()), 3400))`, 6000), under, 'what one is about to press does not walk away');
        await mouse('mouseMoved', 180, 480);

        await evalPage("mode('off')");
        // A vertical gesture over the row belongs to the page, including a diagonal with mostly vertical travel.
        const wheelStart = await evalPage('position()');
        for (const deltaX of [0, 8]) {
            await mouse('mouseWheel', 180, 123, { deltaX, deltaY: 96 });
            await h.eventually(async () => assert.ok(await evalPage('scrollY > 0')));
            assert.equal(await evalPage('position()'), wheelStart);
            await evalPage('scrollTo(0,0); frames(3)');
        }
        // Horizontal and Shift+wheel navigate the row without moving the page.
        await mouse('mouseWheel', 180, 123, { deltaX: 104, deltaY: 0 });
        await h.eventually(async () => assert.ok(await evalPage('pitch() === links[1].dataset.desc && Math.abs(x(links[1])-center()) < 1')));
        await mouse('mouseWheel', 180, 123, { deltaX: 0, deltaY: -82, modifiers: 8 });
        await h.eventually(async () => assert.ok(await evalPage('pitch() === links[0].dataset.desc && Math.abs(x(links[0])-center()) < 1')));
        assert.equal(await evalPage('scrollY'), 0);
        // Use Chrome's real hit testing, pointer capture, generated click and default navigation.
        const point = await evalPage(`window.studio = links.find(a => a.textContent === 'Studio');
            studio.focus(); window.point = () => ({x:x(studio), y:studio.getBoundingClientRect().top+25});
            window.held = []; for (const type of ['gotpointercapture', 'pointerup', 'lostpointercapture']) studio.addEventListener(type, (e) => held.push(e.type));
            point()`);
        await mouse('mousePressed', point.x, point.y, { button: 'left', buttons: 1, clickCount: 1 });
        // A move with the button held names the button, as a real mouse does: without it Chrome reads the move as no button
        // down and drops the row's pointer capture, sometimes before the row sees the move (then the drag is lost).
        await mouse('mouseMoved', point.x - 75, point.y, { button: 'left', buttons: 1 });
        await mouse('mouseReleased', point.x - 75, point.y, { button: 'left', clickCount: 1 });
        assert.equal(await evalPage('location.pathname'), '/');
        await h.eventually(async () => assert.ok(await evalPage("pitch() !== studio.dataset.desc")));
        await h.eventually(async () => assert.deepEqual(await evalPage('held'), ['gotpointercapture', 'pointerup', 'lostpointercapture'],
            'the row keeps the press until the button comes up'));
        assert.deepEqual(await evalPage('box()'), bounds);
        const touch = (type, x, y) => page.send('Input.dispatchTouchEvent', {
            type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
        });
        await evalPage('studio.focus(); true');
        await touch('touchStart', point.x, point.y);
        await touch('touchMove', point.x + 85, point.y);
        await touch('touchEnd');
        assert.equal(await evalPage('location.pathname'), '/');
        await h.eventually(async () => assert.ok(await evalPage("pitch() !== studio.dataset.desc")));   // Chrome delivers a move with the next frame
        await evalPage('studio.focus(); true');
        await mouse('mousePressed', point.x, point.y, { button: 'middle', buttons: 4, clickCount: 1 });
        await mouse('mouseReleased', point.x, point.y, { button: 'middle', clickCount: 1 });
        const opened = await h.eventually(async () => {
            const { targetInfos } = await browser.send('Target.getTargets');
            const tab = targetInfos.find((t) => t.url === url + '/studio');
            assert.ok(tab);
            return tab.targetId;
        });
        assert.equal(await evalPage('location.pathname'), '/');
        await browser.send('Target.closeTarget', { targetId: opened });
        await page.send('Page.bringToFront');
        // Test a first tap on the row in its own navigation. Chrome can consume the
        // next tap when a previous touch fling or a tab switch is still settling.
        await page.goto(url);
        const tapPoint = await evalPage(`(async () => {
            const link = document.querySelector('.ov-row-app[href="/studio"]:not([aria-hidden])');
            link.focus();
            const midpoint = () => { const r = link.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 25 }; };
            while (Math.abs(midpoint().x - innerWidth / 2) > .1) await new Promise(requestAnimationFrame);
            return midpoint();
        })()`);
        await touch('touchStart', tapPoint.x, tapPoint.y);
        await touch('touchEnd');
        await h.eventually(async () => assert.equal(await evalPage('location.pathname'), '/studio'));
        assert.deepEqual(page.state.errors, []);
        // Fingers, buttons and Pause on a phone and a desktop, in a light and a dark theme.
        for (const width of [390, 1280]) for (const path of ['/', '/paper']) {
            const at = width + 'px ' + path;
            const p = await h.openPage(browser, context, { width, height: 700, block: ['https://*'] });
            await p.goto(url + path);
            await p.evaluate(`window.row = document.querySelector('.ov-app-row[data-mounted]'); window.track = row.querySelector('.ov-row-track');
                window.frames = n => new Promise(ok => { const next = () => --n > 0 ? requestAnimationFrame(next) : ok(); requestAnimationFrame(next); });
                window.press = act => row.querySelector('[data-row="' + act + '"]');
                window.title = () => row.querySelector('.ov-row-copy[data-current] b');
                window.place = () => getComputedStyle(track).transform;
                document.body.style.minHeight = '220vh'; document.documentElement.dataset.ovMotion = 'off'; frames(3)`);
            const names = await p.evaluate("[...track.querySelectorAll('a:not([aria-hidden])')].map(a => a.textContent)");
            const title = () => p.evaluate('title().textContent');
            const place = () => p.evaluate('frames(2).then(place)');   // Chrome delivers a move with the next frame
            const seen = await p.evaluate(`['back', 'next', 'pause'].map(act => {
                const b = press(act), r = b.getBoundingClientRect(), name = title().getBoundingClientRect();
                return { w: r.width, h: r.height, on: r.width ? b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) : null,
                    clear: !r.width || r.right <= name.left + 1 || r.left >= name.right - 1 };
            })`);
            assert.deepEqual(seen.slice(0, 2), [1, 2].map(() => ({ w: 44, h: 44, on: true, clear: true })), at + ': the buttons are there with motion Off');
            assert.equal(seen[2].w, 0, at + ': nothing moves, so there is nothing to pause');
            assert.ok(await p.evaluate("document.documentElement.scrollWidth") <= width, at);
            const click = async (act) => {
                const c = await p.evaluate(`(() => { const r = press('${act}').getBoundingClientRect(); return { x: r.x + 22, y: r.y + 22 }; })()`);
                await p.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...c, button: 'left', buttons: 1, clickCount: 1 });
                await p.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...c, button: 'left', clickCount: 1 });
            };
            assert.equal(await title(), names[0]);
            await click('next');
            assert.equal(await title(), names[1], at + ': next');
            await click('back');
            await click('back');
            assert.equal(await title(), names.at(-1), at + ': back goes round');

            const y = await p.evaluate("track.getBoundingClientRect().top + 60");
            const finger = (type, ...points) => p.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([px, py], id) => ({ x: px, y: py, id })) });
            // Straight up, a diagonal that is mostly up, and a slip sideways that then goes up: the page scrolls and the
            // row does not move by a pixel.
            await p.evaluate("document.body.style.minHeight = '300vh'; frames(3)");
            const ups = {
                straight: [[0, 4], [0, 8], [0, 14], [0, 24], [0, 60], [0, 90]],
                diagonal: [[3, 4], [6, 8], [10, 14], [17, 24], [40, 60], [60, 90]],
                'sideways first': [[6, 0], [10, 1], [10, 8], [10, 14], [11, 24], [12, 60], [12, 90]],
            };
            for (const [name, path] of Object.entries(ups)) {
                const before = await place();
                await finger('touchStart', [width / 2, y]);
                for (const [dx, dy] of path) {
                    await finger('touchMove', [width / 2 - dx, y - dy]);
                    assert.equal(await place(), before, at + ': ' + name + ' leaves the row alone at ' + dx + ', ' + dy);
                }
                await h.eventually(async () => assert.ok(await p.evaluate('scrollY') > 20, at + ': ' + name + ' scrolls the page'));
                await finger('touchEnd');
                assert.equal(await place(), before, at + ': ' + name + ' leaves the row alone when the finger lifts');
                await p.evaluate('scrollTo(0, 0); frames(3)');
            }
            // Across: the row follows the finger.
            const parked = await place();
            await finger('touchStart', [width / 2, y]);
            await finger('touchMove', [width / 2 - 45, y - 6]);
            await finger('touchMove', [width / 2 - 82, y - 8]);
            assert.notEqual(await place(), parked, at + ': a sideways finger moves the row');
            await finger('touchEnd');

            // Pause holds for good, and the buttons still work under it.
            await p.evaluate("document.documentElement.dataset.ovMotion = 'full'; frames(3)");
            await click('pause');
            assert.equal(await p.evaluate("press('pause').getAttribute('aria-pressed')"), 'true');
            await p.evaluate('frames(20)');
            const held = await place();
            await p.evaluate('new Promise(ok => setTimeout(ok, 4600))');   // longer than the rest after a touch
            assert.equal(await place(), held, at + ': paused stays paused');
            const from = names.indexOf(await title());
            await click('next');
            await h.eventually(async () => assert.equal(await title(), names[(from + 1) % names.length]));
            await p.evaluate("track.querySelector('a:not([aria-hidden])').focus(); press('pause').focus(); true");
            await click('pause');
            const playing = await place();
            await h.eventually(async () => assert.notEqual(await place(), playing, at + ': it goes on when asked'), { timeout: 8000 });
            // Last, a pinch, which leaves the page zoomed: the second finger lets go of the row.
            await p.evaluate("document.documentElement.dataset.ovMotion = 'off'; frames(3)");
            await finger('touchStart', [width / 2, y]);
            await finger('touchStart', [width / 2, y], [width / 2 + 60, y]);
            const pinched = await place();
            await finger('touchMove', [width / 2 - 40, y], [width / 2 + 100, y]);
            assert.equal(await place(), pinched, at + ': a pinch leaves the row alone');
            await finger('touchEnd');
            assert.deepEqual(p.state.errors, []);
            await p.close();
        }
        const plain = await h.openPage(browser, context, { width: 360, js: false, block: ['https://*'] });
        await plain.goto(url);
        const plainTree = await plain.send('Accessibility.getFullAXTree');
        assert.deepEqual(plainTree.nodes.filter((n) => !n.ignored && n.role.value === 'link').map((n) => n.name.value), names);
        assert.equal(await plain.evaluate("document.querySelector('.ov-app-row').hasAttribute('data-mounted')"), false);
        assert.equal(await plain.evaluate('document.documentElement.scrollWidth'), 360);
        assert.equal(await plain.evaluate("getComputedStyle(document.querySelector('.ov-row-controls')).display"), 'none');
        assert.equal(await plain.evaluate("getComputedStyle(document.querySelector('.ov-row-view')).overflowX"), 'auto');
        await plain.close();
        console.log('ov-app-row-chrome: SSR links, loop seam, center scale, captions, motion, wheel, focus, keys, drag, tap and middle click');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exitCode = 1; });
