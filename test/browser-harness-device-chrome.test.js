'use strict';
// GitHub's macOS runner has Reduce motion and Reduce transparency on ("Disable graphic effects" in its image); Linux has
// neither, so the same page was Calm and solid on one leg and moving glass on the other (glass, phone deck, card previews,
// offscreen loops, 12-29). A page from openPage starts as Linux does whatever the machine says, keeps that through a test's
// own Emulation.setEmulatedMedia, and still gets what a test asks for. A phone width is an Android phone in
// navigator.platform too: "MacIntel" with touch points reads as an iPad (surfaces.js locks the page the iOS way).
// Chrome's --force-prefers-reduced-motion plays the Mac's setting here, on any machine. The colour scheme stays the
// machine's (a test that wants one names it), and --force-dark-mode plays a developer's dark-mode Mac, so no field
// here is read from the machine the test runs on.
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) {
    console.log('browser-harness-device-chrome: skipped (no Chrome; set CHROME_BIN)');
    process.exit(0);
}

const READ = `JSON.stringify({ motion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    glass: matchMedia('(prefers-reduced-transparency: reduce)').matches,
    dark: matchMedia('(prefers-color-scheme: dark)').matches, platform: navigator.platform })`;

// A page on one site with a frame from another: site isolation runs the frame in a renderer of its own. The frame posts
// what it reads to the page as it starts, and again when asked.
const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    if (req.url.startsWith('/frame')) {
        return res.end(`<script>const say = () => parent.postMessage(${READ}, '*'); say(); addEventListener('message', say);</script>`);
    }
    res.end(`<script>window.__said = [];addEventListener('message', (e) => __said.push(JSON.parse(e.data)));</script>
        <iframe src="http://frame.test:${server.address().port}/frame"></iframe>`);
});

(async () => {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-device-'));
    const browser = await h.launch({ tmpDir, args: ['--force-prefers-reduced-motion', '--force-dark-mode', '--no-proxy-server',
        '--host-resolver-rules=MAP *.test 127.0.0.1'] });
    try {
        const context = await browser.newContext();
        // The machine as it is, without the harness: the switch is on, so this proves the rest proves something.
        const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId: context.id });
        const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
        const machine = JSON.parse((await browser.send('Runtime.evaluate', { expression: READ, returnByValue: true }, sessionId)).result.value);
        await browser.send('Target.closeTarget', { targetId });
        assert.equal(machine.motion, true, 'the machine asks for reduced motion (as the macOS runner does)');
        assert.equal(machine.dark, true, 'the machine is in dark mode (as a developer\'s Mac may be)');

        const phone = await h.openPage(browser, context, { width: 390, height: 844 });
        await phone.goto('data:text/html,<p>x', { minMs: 50, quietMs: 50, maxMs: 3000 });
        const read = async () => JSON.parse(await phone.evaluate(READ));
        assert.deepEqual(await read(), { motion: false, glass: false, dark: machine.dark, platform: 'Linux armv8l' },
            'a page starts with full motion and glass, and a phone is an Android phone in its platform too');
        await phone.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
        assert.deepEqual(await read(), { motion: false, glass: false, dark: false, platform: 'Linux armv8l' },
            'a test that sets only the colour scheme keeps full motion and glass');
        await phone.send('Emulation.setEmulatedMedia', { media: 'print' });
        assert.equal((await read()).motion, false, 'a media type alone keeps them too');
        await phone.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        assert.deepEqual(await read(), { motion: true, glass: false, dark: machine.dark, platform: 'Linux armv8l' }, 'a test that asks for reduced motion gets it');
        await phone.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
        assert.deepEqual(await read(), { motion: false, glass: true, dark: machine.dark, platform: 'Linux armv8l' }, 'and one that asks for solid surfaces gets that');
        await phone.close();

        const desk = await h.openPage(browser, context, { width: 1280, height: 900 });
        await desk.goto('data:text/html,<p>x', { minMs: 50, quietMs: 50, maxMs: 3000 });
        assert.deepEqual(JSON.parse(await desk.evaluate(READ)), { motion: false, glass: false, dark: machine.dark, platform: machine.platform },
            'a computer width keeps the machine\'s own platform and colour scheme, with full motion and glass');
        await desk.close();

        // A frame from another site starts as the page does, and a test's own setting reaches it too.
        const host = await h.openPage(browser, context, { width: 1280, height: 900 });
        await host.goto(`http://page.test:${server.address().port}/`, { minMs: 50, quietMs: 100, maxMs: 5000 });
        const said = async (n) => {
            await h.eventually(async () => assert.ok(await host.evaluate(`__said.length >= ${n}`), 'the frame answered'), { timeout: 5000, every: 25 });
            return host.evaluate(`(({ motion, glass }) => ({ motion, glass }))(__said[${n - 1}])`);
        };
        const ask = (n) => host.evaluate("document.querySelector('iframe').contentWindow.postMessage('read', '*'), true").then(() => said(n));
        assert.deepEqual(await said(1), { motion: false, glass: false }, 'a frame from another site starts with full motion and glass too');
        await host.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
        assert.deepEqual(await ask(2), { motion: false, glass: true }, 'a test that asks for solid surfaces gets them in the frame too');
        await host.close();
        console.log('browser-harness-device-chrome: the machine\'s reduced motion and transparency stay out of a page; a phone is Android: ok');
    } finally {
        await browser.close();
        server.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
})().catch((error) => { console.error(error); process.exit(1); });
