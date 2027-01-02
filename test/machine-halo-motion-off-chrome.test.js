'use strict';
// The status halo is CSS only: use a fictional row, no machine picker script or service calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    if (process.env.OV_REQUIRE_BROWSER === '1') throw new Error('Chrome required');
    console.log('machine-halo-motion-off-chrome: skipped (no Chrome)');
    process.exit(0);
}
const css = ['kit.css', 'machines.css'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n');
const scene = (theme) => '<!doctype html><html data-theme="' + theme + '" data-ov-motion="off"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + css + '</style></head><body style="padding:16px;margin:0"><main class="ovmc"><div class="ovmc-row"><label><input type="checkbox"><span class="ovmc-ic">A</span><span class="ovk-row-main"><strong>Fixture</strong></span><span class="ovmc-state is-on" id="online">Online</span><span class="ovmc-tick"></span></label></div><span class="ovmc-state" id="offline">Offline</span></main></body></html>';
const state = (p) => p.evaluate(`(() => {
    const e = document.getElementById('online'), dot = getComputedStyle(e, '::before'), halo = getComputedStyle(e, '::after');
    return { animation: halo.animationName, opacity: halo.opacity, dot: dot.opacity, dotWidth: dot.width,
        online: e.textContent, offline: getComputedStyle(document.getElementById('offline'), '::after').animationName,
        overflow: document.documentElement.scrollWidth - innerWidth, target: document.querySelector('label').getBoundingClientRect().height };
})()`);
(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-halo-'));
    const browser = await h.launch({ tmpDir, args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
    let cases = 0;
    try {
        for (const width of [390, 1280]) for (const theme of ['paper', 'vibe']) {
            const p = await h.openPage(browser, await browser.newContext(), { width, height: 800, block: ['http://*', 'https://*'] });
            await p.goto('data:text/html;charset=utf-8,' + encodeURIComponent(scene(theme)), { maxMs: 5000 });
            const off = await state(p);
            assert.equal(off.animation, 'none', width + ' ' + theme + ': Off must not pulse');
            assert.equal(off.dot, '1');
            assert.equal(off.dotWidth, '7px');
            assert.equal(off.online, 'Online');
            assert.equal(off.offline, 'none');
            assert.ok(off.overflow <= 0 && off.target >= 44);
            for (const mode of ['full', 'reduced']) {
                await p.evaluate(`document.documentElement.dataset.ovMotion = '${mode}'`);
                assert.equal((await state(p)).animation, 'ov-ring', mode + ' keeps the halo');
            }
            await p.evaluate("document.documentElement.dataset.ovMotion = 'off'");
            const still = await state(p);
            assert.equal(still.animation, 'none', 'changing to Off stops the running halo');
            assert.equal(still.opacity, off.opacity, 'the halo returns to its still opacity');
            for (const [key, code, vk] of [['Tab', 'Tab', 9], [' ', 'Space', 32]]) {
                for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk });
            }
            assert.equal(await p.evaluate("document.querySelector('input').checked"), true, 'native keyboard control');
            const xy = await p.evaluate("(() => {const r=document.querySelector('label').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()");
            await p.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
            await p.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [xy] });
            await p.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await h.eventually(async () => assert.equal(await p.evaluate("document.querySelector('input').checked"), false), 2000);
            assert.equal((await state(p)).animation, 'none', 'still off after input');
            cases++;
        }
        console.log('machine-halo-motion-off-chrome: ' + cases + '/4 passed');
    } finally { await browser.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
