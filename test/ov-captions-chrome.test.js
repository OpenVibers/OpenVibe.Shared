'use strict';
// ov-captions in real Chrome with the real player-prefs (M25): the rolling pair at a video
// moment (previous line dimmer above the current), a speaker name in its colour, a bracketed
// sound line, the CC menu switching language (and persisting it), captions off hiding the
// lines but not the CC button, size from prefs, and the choice surviving a reload. Plus a
// live attach fed by push().
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const h = require('../browser-harness');

if (process.env.OV_SKIP_BROWSER === '1' || !h.findChrome()) { console.log('ov-captions-chrome: skipped (no Chrome)'); process.exit(0); }
const root = path.join(__dirname, '..');

const TRACKS = [
    { lang: 'en', label: 'English', cues: [
        { from: 1000, to: 3000, text: 'Hello there.', speaker: 'Ana', sound: 'door slams' },
        { from: 3000, to: 6000, text: 'Welcome in.', speaker: 'Bruno' },
    ] },
    { lang: 'es', label: 'Español', cues: [
        { from: 1000, to: 3000, text: 'Hola.', speaker: 'Ana', sound: 'la puerta se cierra' },
        { from: 3000, to: 6000, text: 'Bienvenido.', speaker: 'Bruno' },
    ] },
];

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#0b1220">
<div id="box" style="position:relative;width:860px;height:320px;background:#16233c;margin:24px">
  <video id="v" muted playsinline style="width:100%;height:100%"></video>
</div>
<div id="livebox" style="position:relative;width:860px;height:180px;background:#101826;margin:24px"></div>
<script src="/player-prefs.js"></script>
<script src="/ov-captions.js"></script>
<script>
window.__t = 0;
const video = document.getElementById('v');
Object.defineProperty(video, 'currentTime', { get: () => window.__t, configurable: true });
window.__cap = OVCaptions.attach(document.getElementById('box'), { video, tracks: ${JSON.stringify(TRACKS)} });
window.__live = OVCaptions.attach(document.getElementById('livebox'), { live: true });
window.__ready = true;
window.__state = () => {
    const lines = document.querySelector('#box .ovc-lines');
    const cards = [...document.querySelectorAll('#box .ovc-card')].map((c) => ({ cls: c.className, text: c.textContent, whoColor: (c.querySelector('.ovc-who') || {}).style ? c.querySelector('.ovc-who').style.color : '' }));
    return {
        off: lines.classList.contains('is-off'),
        ccShown: !!document.querySelector('#box .ovc-cc') && document.querySelector('#box .ovc-cc').offsetParent !== null,
        size: document.querySelector('#box .ovc').dataset.size,
        cards,
        menuItems: [...document.querySelectorAll('#box .ovc-mi')].map((b) => b.textContent.trim()),
        liveCards: document.querySelectorAll('#livebox .ovc-card').length,
        liveText: (document.querySelector('#livebox .ovc-card.is-cur') || {}).textContent || '',
    };
};
</script></body>`;

const server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (p === '/player-prefs.js' || p === '/ov-captions.js') { res.writeHead(200, { 'content-type': 'application/javascript' }); return res.end(fs.readFileSync(path.join(root, p.slice(1)))); }
    if (p === '/ov-captions.css') { res.writeHead(200, { 'content-type': 'text/css' }); return res.end(fs.readFileSync(path.join(root, 'ov-captions.css'))); }
    res.writeHead(200, { 'content-type': 'text/html' }); res.end(page);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const browser = await h.launch({ tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ovc-')) });
    try {
        const ctx = await browser.newContext();
        const p = await h.openPage(browser, ctx, { width: 1000, height: 760 });
        await p.goto(base, { maxMs: 8000 });
        const until = async (expr) => { const end = Date.now() + 8000; while (Date.now() < end) { const v = await p.evaluate(expr); if (v) return v; await wait(60); } return false; };
        assert.ok(await until(`!!window.__ready`), 'captions attach');

        // Cue 1 at 1.5 s: sound line bracketed, speaker coloured, words present.
        await p.evaluate(`window.__t = 1.5`);
        assert.ok(await until(`document.querySelectorAll('#box .ovc-card.is-cur').length === 1`), 'the current card draws');
        let st = await p.evaluate(`window.__state()`);
        assert.strictEqual(st.cards.length, 1, 'one card inside the first cue (no previous yet)');
        assert.ok(st.cards[0].text.includes('[door slams]'), `the sound renders bracketed (${st.cards[0].text})`);
        assert.ok(st.cards[0].text.includes('Ana:') && st.cards[0].text.includes('Hello there.'), 'speaker and words draw');
        assert.ok(st.cards[0].whoColor, 'the speaker name is coloured');

        // 3.5 s: cue 2 current (Bruno), cue 1 rolling above it dimmer.
        await p.evaluate(`window.__t = 3.5`);
        assert.ok(await until(`document.querySelectorAll('#box .ovc-card.is-cur').length === 1 && document.querySelectorAll('#box .ovc-card').length === 2`), 'the rolling pair draws');
        st = await p.evaluate(`window.__state()`);
        assert.ok(st.cards[0].cls.includes('is-prev') && st.cards[0].text.includes('Hello there.'), 'the previous line rolls above');
        assert.ok(st.cards[1].cls.includes('is-cur') && st.cards[1].text.includes('Welcome in.'), 'the current line is Bruno\u2019s');

        // The CC menu: languages listed; choosing Español switches the words and persists it.
        await p.evaluate(`document.querySelector('#box .ovc-cc').click()`);
        await wait(300);
        st = await p.evaluate(`window.__state()`);
        assert.ok(st.menuItems.some((t) => t.includes('Español')) && st.menuItems.some((t) => t.includes('Captions off')), `the menu lists languages and off (${st.menuItems})`);
        await p.evaluate(`[...document.querySelectorAll('#box .ovc-mi')].find((b) => b.textContent.includes('Español')).click()`);
        await wait(400);
        st = await p.evaluate(`window.__state()`);
        assert.ok(st.cards[1].text.includes('Bienvenido.'), `the Spanish cue draws (${st.cards[1].text})`);
        const langNow = await p.evaluate(`OVPlayerPrefs.get('captionLang')`);
        assert.strictEqual(langNow, 'es', 'the language choice persisted to prefs');

        // Captions off: lines hide, the CC button stays (the way back on).
        await p.evaluate(`OVPlayerPrefs.set('captions', false)`);
        await wait(300);
        st = await p.evaluate(`window.__state()`);
        assert.ok(st.off && st.ccShown, 'off hides the lines but keeps the CC button');

        // Size from prefs.
        await p.evaluate(`OVPlayerPrefs.set('captions', true); OVPlayerPrefs.set('captionSize', 'large')`);
        await wait(300);
        st = await p.evaluate(`window.__state()`);
        assert.strictEqual(st.size, 'large', 'the size follows prefs');

        // Reload: captions OFF persists across the reload (set it, reload, still off + Spanish off-state).
        await p.evaluate(`OVPlayerPrefs.set('captions', false)`);
        await wait(300);
        await p.goto(base, { maxMs: 8000 });
        assert.ok(await until(`!!window.__ready`), 'captions reattach after reload');
        await p.evaluate(`window.__t = 3.5`);
        await wait(400);
        st = await p.evaluate(`window.__state()`);
        assert.ok(st.off, 'captions stay off after reload (the persisted choice, no flash on)');

        // Live: pushed cues roll without any video time.
        await p.evaluate(`OVPlayerPrefs.set('captions', true); window.__live.push({ text: 'Live words.', speaker: 'Ana' })`);
        assert.ok(await until(`document.querySelectorAll('#livebox .ovc-card.is-cur').length === 1`), 'the live card draws');
        st = await p.evaluate(`window.__state()`);
        assert.ok(st.liveText.includes('Live words.'), `the pushed live cue draws (${st.liveText})`);

        console.log('ov-captions-chrome: rolling pair, speaker colour, sound line, language menu + persistence, off state, live push');
    } finally {
        await browser.close().catch(() => {});
        server.close();
    }
})().catch((e) => { console.error(e); process.exit(1); });
