'use strict';
// ov-captions inside OpenVibe's player (4.466.0, after the dot's review of #838, 12-18): exactly one CC button shows,
// whether the player's own CC is shown (the video has a <track>) or hidden (captions come from this overlay alone), and
// after the overlay is destroyed and attached again the player's CC opens the new overlay's menu, not the old one's.
// The actual Shared player and a local native text track also exercise Enter, C, Off, Escape and native hand-back.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('captions-player-cc-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');
const TRACKS = [{ lang: 'en', label: 'English', cues: [{ from: 0, to: 9000, text: 'Hello there.' }] }];

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/player.css">
<body style="margin:0;background:#0b1220">
<div id="box" style="position:relative;width:860px;height:320px;background:#16233c;margin:24px">
  <video id="v" muted playsinline style="width:100%;height:100%"></video>
  <div class="ov-player-bar" style="position:absolute;left:0;right:0;bottom:0;height:44px"><button type="button" class="ov-player-cc" hidden>CC</button></div>
</div>
<div id="real-box" style="width:350px;height:190px;margin:8px">
  <video id="real-video" muted playsinline></video>
</div>
<script src="/player-prefs.js"></script>
<script src="/player.js"></script>
<script src="/ov-captions.js"></script>
<script>
const box = document.getElementById('box'), video = document.getElementById('v');
const shown = (el) => !!el && !el.hidden && el.getClientRects().length > 0;
window.__attach = () => { window.__cap = OVCaptions.attach(box, { video, tracks: ${JSON.stringify(TRACKS)} }); };
window.__state = () => {
    const ours = box.querySelector('.ovc-cc'), theirs = box.querySelector('.ov-player-cc'), menu = box.querySelector('.ovc-menu');
    return JSON.stringify({ ours: shown(ours), theirs: shown(theirs), menus: box.querySelectorAll('.ovc-menu').length,
        menuOpen: !!menu && !menu.hidden, expanded: theirs.getAttribute('aria-expanded') });
};
window.__attach();
const realVideo = document.getElementById('real-video');
const nativeTrack = realVideo.addTextTrack('captions', 'Native audio', 'en');
nativeTrack.addCue(new VTTCue(0, 60, 'A native-caption fixture'));
nativeTrack.mode = 'hidden';
OpenVibePlayer.enhance(realVideo);
const realPlayer = realVideo.closest('.ov-player'), realCC = realPlayer.querySelector('.ov-player-cc');
window.__realAttach = () => { window.__realCap = OVCaptions.attach(realPlayer, { video: realVideo, tracks: ${JSON.stringify(TRACKS)} }); };
window.__realState = () => {
    const menu = realPlayer.querySelector('.ovc-menu');
    return {
        native: nativeTrack.mode, enabled: OVPlayerPrefs.get('captions') !== false,
        popup: !!menu && !menu.hidden, controls: !!menu && realCC.getAttribute('aria-controls') === menu.id,
        expanded: realCC.getAttribute('aria-expanded'), focused: document.activeElement === realCC ? 'cc' : document.activeElement.textContent,
        ownership: realCC.hasAttribute('data-ov-caption-options'),
    };
};
window.__ready = true;
</script>`;
const FILES = { '/player-prefs.js': 'player-prefs.js', '/player.js': 'player.js', '/player.css': 'player.css',
    '/ov-captions.js': 'ov-captions.js', '/ov-captions.css': 'ov-captions.css' };
const server = http.createServer((req, res) => {
    if (req.url === '/') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(page); }
    const f = FILES[req.url.split('?')[0]], onDisk = f && path.join(root, f);
    if (onDisk && fs.existsSync(onDisk)) {
        res.writeHead(200, { 'content-type': f.endsWith('.css') ? 'text/css' : 'text/javascript' });
        return res.end(fs.readFileSync(onDisk));
    }
    res.writeHead(404); res.end();
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovcc-')) });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 1000, height: 600 });
        await p.goto(base, { maxMs: 8000 });
        // Poll a condition on the page (never a fixed wait).
        const until = async (expr) => { const end = Date.now() + 8000; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await wait(60); } return false; };
        const state = async () => JSON.parse(await p.evaluate('window.__state()'));
        assert.ok(await until('!!window.__ready'), 'captions attach');

        // The video has no <track>: the player keeps its CC hidden, so the overlay's own CC must show.
        let st = await state();
        assert.deepStrictEqual([st.ours, st.theirs], [true, false], `overlay-only captions keep one CC (${JSON.stringify(st)})`);

        // The player shows its CC (a track arrived): the overlay stands its own down.
        await p.evaluate("document.querySelector('.ov-player-cc').hidden = false");
        assert.ok(await until("(() => { const s = JSON.parse(window.__state()); return s.theirs && !s.ours; })()"), 'with the player\'s CC shown, only it shows');
        await p.evaluate("document.querySelector('.ov-player-cc').click()");
        st = await state();
        assert.ok(st.menuOpen && st.expanded === 'true', `the player's CC opens the captions menu (${JSON.stringify(st)})`);
        await p.evaluate("document.querySelector('.ov-player-cc').click()");
        assert.strictEqual((await state()).menuOpen, false, 'and closes it');

        // And hidden again: the overlay's CC comes back.
        await p.evaluate("document.querySelector('.ov-player-cc').hidden = true");
        assert.ok(await until("(() => { const s = JSON.parse(window.__state()); return s.ours && !s.theirs; })()"), 'the overlay\'s CC returns when the player hides its own');

        // A remount: destroy, attach again, show the player's CC, and its click opens the NEW overlay's menu.
        await p.evaluate("window.__cap.destroy(); document.querySelector('.ov-player-cc').hidden = false; window.__attach()");
        assert.ok(await until("(() => { const s = JSON.parse(window.__state()); return s.theirs && !s.ours && s.menus === 1; })()"), 'one overlay after the remount');
        await p.evaluate("document.querySelector('.ov-player-cc').click()");
        st = await state();
        assert.ok(st.menuOpen, `after a remount the player's CC opens the new overlay's menu (${JSON.stringify(st)})`);

        // Destroyed for good: the player's CC is the player's again (no menu attributes, its own click handler runs).
        await p.evaluate("window.__cap.destroy()");
        const left = await p.evaluate("JSON.stringify({ popup: document.querySelector('.ov-player-cc').getAttribute('aria-haspopup'), menus: document.querySelectorAll('.ovc-menu').length })");
        assert.deepStrictEqual(JSON.parse(left), { popup: null, menus: 0 }, 'destroy hands the player\'s CC back');

        // Real player: the native track never switches to showing when Off is selected and the viewer presses C.
        const press = async (key, code, windowsVirtualKeyCode) => {
            const ev = { key, code, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
            const text = key === 'Enter' ? '\r' : key.length === 1 ? key : '';
            await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...ev, ...(text ? { text } : {}) });
            await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...ev });
        };
        const realState = () => p.evaluate('window.__realState()');
        await p.evaluate('window.__realAttach(); realCC.focus()');
        assert.equal((await realState()).focused, 'cc', 'the real player caption control is keyboard-focusable');
        await press('Enter', 'Enter', 13);
        assert.ok((await realState()).popup, 'Enter opens choices on the actual caption button');
        await p.evaluate("realPlayer.querySelector('.ovc-menu button').click()");
        let actual = await realState();
        assert.deepStrictEqual([actual.native, actual.enabled, actual.focused], ['hidden', false, 'cc']);
        await press('c', 'KeyC', 67);
        actual = await realState();
        assert.deepStrictEqual([actual.native, actual.enabled, actual.popup, actual.controls, actual.expanded],
            ['hidden', false, true, true, 'true'], 'C opens the same choices without re-enabling native cues under Off');
        assert.match(actual.focused, /Captions off/, 'focus moves to the current caption choice');
        await press('Escape', 'Escape', 27);
        actual = await realState();
        assert.deepStrictEqual([actual.popup, actual.focused], [false, 'cc'], 'Escape closes choices and restores keyboard focus');
        await p.evaluate('window.__realCap.destroy()');
        actual = await realState();
        assert.deepStrictEqual([actual.ownership, actual.controls, actual.expanded], [false, false, null], 'destroy restores native attributes');
        await press('c', 'KeyC', 67);
        assert.equal((await realState()).native, 'showing', 'without the attachment the player again owns the C shortcut');

        console.log('captions-player-cc-chrome: one CC, Enter and C share its caption choices, Off stays off, Escape restores focus, remount and destroy keep their ownership');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
